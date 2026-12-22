//! Order book depth: the dollars bid and asked within 1%, 2.5% and 5% of the
//! price on each exchange, once a minute, for BTC, ETH and SOL. The OB Depth
//! indicator adds up the exchanges a reader ticks (web/src/engine/served.ts).
//!
//! An exchange counts at a depth only where the book it publishes reaches that
//! far on both sides: half a book would tip the balance towards nothing real.
//! Most answer one request with enough of it. Binance's perpetuals give 1,000
//! levels, a third of a percent, so theirs is the book the heatmap keeps from
//! its stream (heatmap.rs), once that has been kept long enough to have filled.
//!
//! Closed days go to the metric files (archive.rs); the open ones stay in
//! `depth_minute`.

use std::sync::Arc;
use std::time::Duration;

use axum::extract::{Query, State};
use axum::Json;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::api::{ApiError, ApiResult, AppState};
use crate::archive::{self, Fold, DEPTH, MINUTE};
use crate::heatmap::Heatmap;
use crate::liquidations::now_ms;
use crate::open_interest::{Http, MAX_BUCKETS, STEPS};

pub const COINS: [&str; 3] = ["BTC", "ETH", "SOL"];
/// The depths kept: how a reader names each, and its share of the price.
pub const BANDS: [(&str, f64); 3] = [("1", 0.01), ("2.5", 0.025), ("5", 0.05)];
/// The exchanges, in the order their columns are kept: new ones go at the end.
pub const VENUES: [&str; 15] = [
    "binance-perp",
    "binance-spot",
    "okx-perp",
    "okx-spot",
    "coinbase-spot",
    "kraken-perp",
    "kraken-spot",
    "bitstamp-spot",
    "bitfinex-spot",
    "deribit-perp",
    "kucoin-perp",
    "bingx-perp",
    "mexc-perp",
    "aster-perp",
    "hyperliquid-perp",
];
/// A bid and an ask for every depth of every exchange.
pub const WIDTH: usize = VENUES.len() * BANDS.len() * 2;
/// Into each minute the books are read, so its row is the book near its close.
const AT_MS: i64 = 40_000;
/// An exchange that did not answer stands at its last reading this long.
const CARRY_MS: i64 = 5 * MINUTE;

/// Dollars bid and asked at each depth, none where the book ends short of it.
pub type Bands = [Option<(f64, f64)>; BANDS.len()];

/// One side of a book: price, and dollars resting there.
type Side = Vec<(f64, f64)>;

#[derive(Debug, Default)]
pub struct Book {
    pub bids: Side,
    pub asks: Side,
}

/// How an exchange counts size.
#[derive(Clone, Copy)]
enum Size {
    /// Coins, or contracts of this many.
    Coins(f64),
    Dollars,
}

fn num(v: &Value) -> Option<f64> {
    v.as_str().and_then(|s| s.parse().ok()).or_else(|| v.as_f64()).filter(|n: &f64| n.is_finite())
}

/// Levels as `[price, size, …]`, or Hyperliquid's `{px, sz}`.
fn side(levels: &Value, size: Size) -> Side {
    let level = |l: &Value| {
        let (price, n) = if l.is_object() { (num(&l["px"])?, num(&l["sz"])?) } else { (num(&l[0])?, num(&l[1])?) };
        let dollars = match size {
            Size::Coins(each) => price * n * each,
            Size::Dollars => n,
        };
        (price > 0.0 && dollars > 0.0).then_some((price, dollars))
    };
    levels.as_array().into_iter().flatten().filter_map(level).collect()
}

/// Bitfinex's rows are `[price, orders, amount]` in one list, asks below zero.
fn bitfinex(v: &Value) -> Book {
    let mut book = Book::default();
    for l in v.as_array().into_iter().flatten() {
        let (Some(price), Some(amount)) = (num(&l[0]), num(&l[2])) else { continue };
        if amount > 0.0 {
            book.bids.push((price, price * amount));
        } else if amount < 0.0 {
            book.asks.push((price, price * -amount));
        }
    }
    book
}

/// Each depth from the first of `books` that reaches it, finest first; the
/// price is the middle of the finest one's best bid and ask.
pub fn bands(books: &[Book]) -> Bands {
    let edge = |s: &Side, max: bool| s.iter().map(|l| l.0).reduce(|a, b| if max == (b > a) { b } else { a });
    let mut out = Bands::default();
    let Some(first) = books.first() else { return out };
    let (Some(bid), Some(ask)) = (edge(&first.bids, true), edge(&first.asks, false)) else { return out };
    // Crossed by more than a rounded price can be: not a book to count.
    if bid > ask * 1.001 {
        return out;
    }
    let mid = (bid + ask) / 2.0;
    for (slot, (_, share)) in out.iter_mut().zip(BANDS) {
        let (lo, hi) = (mid * (1.0 - share), mid * (1.0 + share));
        let reaches = |b: &&Book| edge(&b.bids, false).is_some_and(|p| p <= lo) && edge(&b.asks, true).is_some_and(|p| p >= hi);
        *slot = books.iter().find(reaches).map(|b| (b.bids.iter().filter(|l| l.0 >= lo).map(|l| l.1).sum(), b.asks.iter().filter(|l| l.0 <= hi).map(|l| l.1).sum()));
    }
    out
}

/// What an exchange publishes of a coin's book, finest first. Contract sizes read from
/// each exchange 2026-12-22.
async fn read(http: &Http, venue: &str, coin: &str) -> Result<Vec<Book>, String> {
    let per = |btc: f64, eth: f64, sol: f64| match coin {
        "BTC" => btc,
        "ETH" => eth,
        _ => sol,
    };
    let coins = Size::Coins(1.0);
    let plain = |v: &Value, size: Size| Book { bids: side(&v["bids"], size), asks: side(&v["asks"], size) };
    let one = match venue {
        "binance-spot" => plain(&http.get(&format!("https://api.binance.com/api/v3/depth?symbol={coin}USDT&limit=5000")).await?, coins),
        "okx-perp" => plain(&http.get(&format!("https://www.okx.com/api/v5/market/books-full?instId={coin}-USDT-SWAP&sz=5000")).await?["data"][0], Size::Coins(per(0.01, 0.1, 1.0))),
        "okx-spot" => plain(&http.get(&format!("https://www.okx.com/api/v5/market/books-full?instId={coin}-USDT&sz=5000")).await?["data"][0], coins),
        "coinbase-spot" => plain(&http.get(&format!("https://api.exchange.coinbase.com/products/{coin}-USD/book?level=2")).await?, coins),
        "kraken-perp" => {
            let base = if coin == "BTC" { "XBT" } else { coin };
            plain(&http.get(&format!("https://futures.kraken.com/derivatives/api/v3/orderbook?symbol=PF_{base}USD")).await?["orderBook"], coins)
        }
        "kraken-spot" => {
            let v = http.get(&format!("https://api.kraken.com/0/public/Depth?pair={}USD&count=500", if coin == "BTC" { "XBT" } else { coin })).await?;
            // Under the pair's own name, which is not the one asked for.
            plain(v["result"].as_object().and_then(|r| r.values().next()).unwrap_or(&Value::Null), coins)
        }
        "bitstamp-spot" => plain(&http.get(&format!("https://www.bitstamp.net/api/v2/order_book/{}usd/", coin.to_lowercase())).await?, coins),
        "deribit-perp" => {
            // Bitcoin's and ether's are coin-margined, counted in dollars.
            let (name, size) = if coin == "SOL" { ("SOL_USDC-PERPETUAL".to_string(), coins) } else { (format!("{coin}-PERPETUAL"), Size::Dollars) };
            plain(&http.get(&format!("https://www.deribit.com/api/v2/public/get_order_book?instrument_name={name}&depth=10000")).await?["result"], size)
        }
        "kucoin-perp" => {
            let base = if coin == "BTC" { "XBT" } else { coin };
            plain(&http.get(&format!("https://api-futures.kucoin.com/api/v1/level2/snapshot?symbol={base}USDTM")).await?["data"], Size::Coins(per(0.001, 0.01, 0.1)))
        }
        "bingx-perp" => plain(&http.get(&format!("https://open-api.bingx.com/openApi/swap/v2/quote/depth?symbol={coin}-USDT&limit=1000")).await?["data"], coins),
        "mexc-perp" => plain(&http.get(&format!("https://contract.mexc.com/api/v1/contract/depth/{coin}_USDT?limit=1000")).await?["data"], Size::Coins(per(0.0001, 0.01, 0.1))),
        "aster-perp" => plain(&http.get(&format!("https://fapi.asterdex.com/fapi/v1/depth?symbol={coin}USDT&limit=1000")).await?, coins),
        // Both of these sum their levels into rounder prices: a finer book, then one that reaches further.
        "bitfinex-spot" => {
            let mut books = Vec::new();
            for precision in ["P1", "P2"] {
                books.push(bitfinex(&http.get(&format!("https://api-pub.bitfinex.com/v2/book/t{coin}USD/{precision}?len=250")).await?));
                if bands(&books).iter().all(Option::is_some) {
                    break;
                }
            }
            return Ok(books);
        }
        "hyperliquid-perp" => {
            let mut books = Vec::new();
            for figures in [4, 3] {
                let v = http.post("https://api.hyperliquid.xyz/info", &json!({ "type": "l2Book", "coin": coin, "nSigFigs": figures })).await?;
                books.push(Book { bids: side(&v["levels"][0], coins), asks: side(&v["levels"][1], coins) });
            }
            return Ok(books);
        }
        _ => return Err(format!("{venue} is not read here")),
    };
    Ok(vec![one])
}

pub struct Recorder {
    pool: deadpool_postgres::Pool,
    http: Http,
    heatmap: Arc<Heatmap>,
}

impl Recorder {
    pub fn start(pool: deadpool_postgres::Pool, heatmap: Arc<Heatmap>, doh: &Arc<crate::dns::Doh>) -> anyhow::Result<()> {
        let recorder = Arc::new(Self { pool, http: Http::new(doh)?, heatmap });
        tokio::spawn(async move {
            loop {
                let now = now_ms();
                let next = (now - AT_MS).div_euclid(MINUTE) * MINUTE + MINUTE + AT_MS;
                tokio::time::sleep(Duration::from_millis((next - now) as u64)).await;
                recorder.sample(next - AT_MS).await;
            }
        });
        tracing::info!(coins = ?COINS, venues = VENUES.len(), "recording order book depth");
        Ok(())
    }

    /// Every exchange's books at once, a coin at a time on each, into the rows of `minute`.
    async fn sample(self: &Arc<Self>, minute: i64) {
        let mut asked = tokio::task::JoinSet::new();
        for (v, venue) in VENUES.into_iter().enumerate() {
            let it = self.clone();
            asked.spawn(async move {
                let mut got = Vec::new();
                for (c, coin) in COINS.into_iter().enumerate() {
                    if venue == "binance-perp" {
                        got.push((c, v, it.heatmap.depth(coin)));
                        continue;
                    }
                    match read(&it.http, venue, coin).await {
                        Ok(books) => got.push((c, v, bands(&books))),
                        Err(e) => tracing::debug!(venue, coin, error = %e, "order book not read"),
                    }
                }
                got
            });
        }
        let mut rows = vec![vec![f64::NAN; WIDTH]; COINS.len()];
        // Before the next minute's reading, whoever is still being waited for.
        let deadline = tokio::time::Instant::now() + Duration::from_secs(45);
        while let Ok(Some(done)) = tokio::time::timeout_at(deadline, asked.join_next()).await {
            for (c, v, bands) in done.unwrap_or_default() {
                for (b, band) in bands.into_iter().enumerate() {
                    if let Some((bid, ask)) = band {
                        let at = column(v, b);
                        (rows[c][at], rows[c][at + 1]) = (bid.round(), ask.round());
                    }
                }
            }
        }
        for (coin, row) in COINS.iter().zip(&rows) {
            if row.iter().all(|v| v.is_nan()) {
                continue;
            }
            if let Err(e) = self.write(coin, minute, row).await {
                tracing::error!(coin, error = %e, "writing order book depth");
            }
        }
    }

    async fn write(&self, coin: &str, minute: i64, row: &[f64]) -> anyhow::Result<()> {
        self.pool.get().await?.execute("INSERT INTO depth_minute (coin, time, data) VALUES ($1, $2, $3) ON CONFLICT (coin, time) DO UPDATE SET data = EXCLUDED.data", &[&coin, &minute, &row]).await?;
        Ok(())
    }
}

/// Where an exchange's bid at a depth is kept, its ask after it.
fn column(venue: usize, band: usize) -> usize {
    (venue * BANDS.len() + band) * 2
}

/// The exchanges `venues` added up at a depth: a row for each step any of them has a
/// reading in and how many do, one that missed a minute or two standing at its last.
pub fn total(rows: &[(i64, Vec<f64>)], step: i64, venues: &[usize], band: usize) -> Vec<(i64, f64, f64, i64)> {
    let carry = CARRY_MS.max(step);
    let mut held: Vec<Option<(i64, f64, f64)>> = vec![None; venues.len()];
    let mut out = Vec::new();
    for (t, row) in rows {
        for (slot, v) in held.iter_mut().zip(venues) {
            let at = column(*v, band);
            if row[at].is_finite() && row[at + 1].is_finite() {
                *slot = Some((*t, row[at], row[at + 1]));
            }
        }
        let standing = held.iter().flatten().filter(|(since, _, _)| t - since < carry);
        let (n, bid, ask) = standing.fold((0, 0.0, 0.0), |(n, b, a), s| (n + 1, b + s.1, a + s.2));
        if n > 0 {
            out.push((*t, bid, ask, n));
        }
    }
    out
}

#[derive(Deserialize)]
pub struct Params {
    coin: String,
    step: i64,
    from: i64,
    to: Option<i64>,
    /// What a script calls it: see `named`.
    of: String,
}

/// What a script names: `depth-1` every exchange within 1%, `depth-2.5-coinbase-spot`
/// one, `depth-5+okx-spot+okx-perp` some. The plus signs of a query arrive as spaces.
fn named(of: &str) -> Option<(usize, Vec<usize>)> {
    let rest = of.strip_prefix("depth-")?;
    let (band, rest) = rest.split_at(rest.find(['-', '+', ' ']).unwrap_or(rest.len()));
    let band = BANDS.iter().position(|b| b.0 == band)?;
    if rest.is_empty() {
        return Some((band, (0..VENUES.len()).collect()));
    }
    let mut venues = rest[1..].split(['+', ' ']).map(|n| VENUES.iter().position(|v| *v == n)).collect::<Option<Vec<_>>>()?;
    venues.sort_unstable();
    venues.dedup();
    Some((band, venues))
}

/// `GET /api/depth?coin=BTC&of=depth-1&step=60000&from=…`: how the book leans that
/// near the price as each step closed, oldest first, as a script's columns: `close`
/// the bids less the asks over the two together, `volume` the dollars of both, `buy`
/// the bids', `open` how many exchanges are counted.
pub async fn history(State(state): State<AppState>, Query(p): Query<Params>) -> ApiResult<Json<Value>> {
    if !COINS.contains(&p.coin.as_str()) {
        return Err(ApiError::not_found(format!("order book depth is kept for {}", COINS.join(", "))));
    }
    let (band, venues) = named(&p.of).ok_or_else(|| ApiError::bad_request(format!("of is depth-1, depth-2.5 or depth-5, and exchanges after it: {}", VENUES.join(", "))))?;
    if !STEPS.contains(&p.step) {
        return Err(ApiError::bad_request("step is one of 60000, 300000, 900000, 1800000, 3600000 or 86400000 ms"));
    }
    let Some((from, to)) = crate::span::span(p.from, p.to.unwrap_or_else(now_ms), p.step, MAX_BUCKETS).filter(|(from, to)| to > from) else {
        return Err(ApiError::bad_request(format!("from..to must span 1 to {MAX_BUCKETS} steps")));
    };
    // Closed days from the files, the rest from the database.
    let closed = state.archive.closed(&DEPTH).unwrap_or(i64::MIN);
    let mut rows = if from < closed { state.archive.read(&DEPTH, &p.coin, from, to.min(closed), p.step) } else { Vec::new() };
    if to > closed {
        let open = state.pool.get().await?.query("SELECT time, data FROM depth_minute WHERE coin = $1 AND time >= $2 AND time < $3 ORDER BY time", &[&p.coin, &from.max(closed), &to]).await?;
        rows.extend(open.iter().map(|r| (r.get(0), MINUTE, r.get::<_, Vec<f64>>(1))).filter(|r| r.2.len() == WIDTH));
    }
    let out = total(&archive::buckets(&rows, p.step, WIDTH, Fold::Last), p.step, &venues, band);
    Ok(Json(json!({
        "coin": p.coin,
        "step": p.step,
        "time": out.iter().map(|r| r.0).collect::<Vec<_>>(),
        "open": out.iter().map(|r| r.3).collect::<Vec<_>>(),
        // To four places: a ten-thousandth of a book is nothing to see.
        "close": out.iter().map(|r| ((r.1 - r.2) / (r.1 + r.2) * 1e4).round() / 1e4).collect::<Vec<_>>(),
        "volume": out.iter().map(|r| (r.1 + r.2) as i64).collect::<Vec<_>>(),
        "buy": out.iter().map(|r| r.1 as i64).collect::<Vec<_>>(),
    })))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(s: &str) -> Value {
        serde_json::from_str(s).unwrap()
    }

    // Shapes captured 2026-12-22.
    #[test]
    fn levels_read_as_dollars_whatever_the_exchange_counts() {
        let okx = side(&v(r#"[["45370.9","200","0","5"]]"#), Size::Coins(0.01));
        assert!((okx[0].1 - 90_741.8).abs() < 1e-6, "contracts of a hundredth of a coin");
        assert_eq!(side(&v("[[45370.5, 9000.0]]"), Size::Dollars), [(45370.5, 9000.0)], "a coin-margined book is in dollars already");
        assert_eq!(side(&v(r#"[{"px":"45300","sz":"2","n":9}]"#), Size::Coins(1.0)), [(45300.0, 90600.0)]);
        let b = bitfinex(&v("[[100,11,1.5],[99,2,1],[101,3,-2]]"));
        assert_eq!((b.bids, b.asks), (vec![(100.0, 150.0), (99.0, 99.0)], vec![(101.0, 202.0)]));
        assert!(side(&v("null"), Size::Coins(1.0)).is_empty());
    }

    #[test]
    fn a_depth_counts_only_where_both_sides_reach_it() {
        // Kraken gives its bids from the bottom up: the order does not matter.
        let near = Book { bids: vec![(98.0, 5.0), (99.5, 10.0), (99.9, 20.0)], asks: vec![(100.1, 30.0), (100.9, 1.0), (102.0, 7.0)] };
        assert_eq!(bands(std::slice::from_ref(&near)), [Some((30.0, 31.0)), None, None]);
        let far = Book { bids: vec![(99.0, 40.0), (94.0, 9.0)], asks: vec![(101.0, 50.0), (106.0, 9.0)] };
        assert_eq!(bands(&[near, far]), [Some((30.0, 31.0)), Some((40.0, 50.0)), Some((40.0, 50.0))], "the finer book where it reaches, the rounder past it");
        assert_eq!(bands(&[]), [None; 3]);
        assert_eq!(bands(&[Book { bids: vec![(90.0, 1.0)], asks: Vec::new() }]), [None; 3]);
    }

    #[test]
    fn a_script_names_every_exchange_one_or_some() {
        assert_eq!(named("depth-2.5"), Some((1, (0..VENUES.len()).collect())));
        assert_eq!(named("depth-1-coinbase-spot"), Some((0, vec![4])));
        assert_eq!(named("depth-5 okx-spot okx-perp okx-spot"), Some((2, vec![2, 3])));
        assert_eq!([named("depth-3"), named("depth-1-nowhere-spot"), named("oi"), named("depth-1 ")], [None, None, None, None]);
    }

    #[test]
    fn exchanges_add_up_and_one_that_missed_a_minute_stands_a_while() {
        let row = |a: Option<(f64, f64)>, b: Option<(f64, f64)>| {
            let mut r = vec![f64::NAN; WIDTH];
            for (venue, x) in [(4, a), (3, b)] {
                if let Some((bid, ask)) = x {
                    (r[column(venue, 1)], r[column(venue, 1) + 1]) = (bid, ask);
                }
            }
            r
        };
        let mut rows = vec![(0, row(Some((10.0, 5.0)), Some((1.0, 2.0)))), (MINUTE, row(None, Some((3.0, 4.0))))];
        rows.push((6 * MINUTE, row(None, Some((3.0, 4.0)))));
        rows.push((20 * MINUTE, row(None, None)));
        assert_eq!(total(&rows, MINUTE, &[3, 4], 1), [(0, 11.0, 7.0, 2), (MINUTE, 13.0, 9.0, 2), (6 * MINUTE, 3.0, 4.0, 1)]);
        assert_eq!(total(&rows, MINUTE, &[4], 1), [(0, 10.0, 5.0, 1), (MINUTE, 10.0, 5.0, 1)]);
        assert!(total(&rows, MINUTE, &[3, 4], 0).is_empty());
    }

    /// How far each exchange's book reaches now: `cargo test -p tradoor-server depth_reach -- --ignored --nocapture`.
    #[tokio::test]
    #[ignore = "asks the exchanges"]
    async fn depth_reach() {
        let http = Http::new(&crate::dns::Doh::new().unwrap()).unwrap();
        for coin in COINS {
            for venue in VENUES.into_iter().skip(1) {
                match read(&http, venue, coin).await {
                    Ok(books) => {
                        let shown = bands(&books).map(|b| b.map_or("-".to_string(), |(b, a)| format!("{:.2}M/{:.2}M", b / 1e6, a / 1e6)));
                        println!("{coin} {venue:18} {:>18} {:>18} {:>18}", shown[0], shown[1], shown[2]);
                    }
                    Err(e) => println!("{coin} {venue:18} {e}"),
                }
            }
        }
    }
}

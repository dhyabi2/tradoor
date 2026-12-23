//! Where an alert goes: every place the reader connected and left turned on —
//! Telegram chats, Discord direct messages, the browser's own notifications.
//! The watchers, the screener and the flow hand a message here and never ask
//! which.

use std::sync::Arc;

use axum::extract::State;
use axum::http::HeaderMap;
use axum::Json;
use serde_json::{json, Value};

use crate::api::{owner, short_owner, ApiError, ApiResult, AppState};
use crate::discord::Discord;
use crate::push::Push;
use crate::telegram::Telegram;

pub struct Notifier {
    pub telegram: Option<Arc<Telegram>>,
    pub discord: Option<Arc<Discord>>,
    pub push: Option<Arc<Push>>,
    /// Messages each browser may still be sent, by owner: the queues are
    /// shared, so no one browser's alerts, however many fire or however a page
    /// reports them, may hold up everyone else's.
    budget: std::sync::Mutex<std::collections::HashMap<String, (f64, std::time::Instant)>>,
}

/// Which kinds of place a message may go to.
#[derive(Clone, Copy)]
pub struct Places {
    pub telegram: bool,
    pub discord: bool,
    pub push: bool,
}

impl Places {
    pub const ALL: Places = Places { telegram: true, discord: true, push: true };
}

/// Messages a browser may be sent at once, and how many more a minute after.
pub const BURST: f64 = 30.0;
pub const PER_MIN: f64 = 10.0;
/// Owners remembered before the full ones are let go.
const KEPT: usize = 20_000;

impl Notifier {
    /// One when at least one way of telling is set up on this server.
    pub fn new(telegram: Option<Arc<Telegram>>, discord: Option<Arc<Discord>>, push: Option<Arc<Push>>) -> Option<Arc<Self>> {
        (telegram.is_some() || discord.is_some() || push.is_some()).then(|| Arc::new(Self { telegram, discord, push, budget: Default::default() }))
    }

    /// Queue a message, written in each place's own hours, to every place this
    /// browser has turned on.
    pub async fn send_to_owner(&self, owner: &str, text: impl Fn(i32) -> String) {
        self.send_to_owner_on(owner, Places::ALL, text).await;
    }

    /// The same, to the kinds of place `on` names only; whether any was told.
    pub async fn send_to_owner_on(&self, owner: &str, on: Places, text: impl Fn(i32) -> String) -> bool {
        if !self.spend(owner) {
            tracing::warn!(owner = short_owner(owner), "nothing told: this browser was sent too many messages of late");
            return false;
        }
        let mut told = false;
        if let Some(telegram) = self.telegram.as_ref().filter(|_| on.telegram) {
            told |= telegram.send_to_owner(owner, &text).await;
        }
        if let Some(discord) = self.discord.as_ref().filter(|_| on.discord) {
            told |= discord.send_to_owner(owner, &text).await;
        }
        if let Some(push) = self.push.as_ref().filter(|_| on.push) {
            told |= push.send_to_owner(owner, &text).await;
        }
        if !told {
            // Silence here is what makes a missing link hard to see: an alert
            // fires, nothing arrives, and no line says why.
            tracing::info!(owner = short_owner(owner), "nothing told: this browser has no place turned on to tell");
        }
        told
    }

    /// Take one message from the owner's budget: false when it is spent.
    fn spend(&self, owner: &str) -> bool {
        let now = std::time::Instant::now();
        let mut budget = self.budget.lock().unwrap_or_else(|e| e.into_inner());
        if budget.len() > KEPT {
            budget.retain(|_, (left, at)| *left + at.elapsed().as_secs_f64() / 60.0 * PER_MIN < BURST);
        }
        let (left, at) = budget.entry(owner.to_string()).or_insert((BURST, now));
        *left = (*left + now.duration_since(*at).as_secs_f64() / 60.0 * PER_MIN).min(BURST);
        *at = now;
        if *left < 1.0 {
            return false;
        }
        *left -= 1.0;
        true
    }

    /// Whether this browser connected anywhere an alert can reach.
    pub async fn linked(&self, owner: &str) -> ApiResult<bool> {
        if let Some(telegram) = &self.telegram {
            if telegram.chats(owner).await?.iter().any(|c| !c.muted) {
                return Ok(true);
            }
        }
        if let Some(discord) = &self.discord {
            if discord.users(owner).await?.iter().any(|u| !u.muted) {
                return Ok(true);
            }
        }
        if let Some(push) = &self.push {
            if push.devices(owner).await?.iter().any(|d| !d.muted) {
                return Ok(true);
            }
        }
        Ok(false)
    }
}

/// What became of one message, for the status page's counts.
#[derive(Clone, Copy)]
pub enum Outcome {
    Sent,
    Failed,
    /// The place no longer exists (a push subscription the browser dropped).
    Expired,
}

/// Count one message on `channel` for today, UTC. A count that cannot be
/// written is only logged: it never holds up the next message.
pub async fn count(pool: &deadpool_postgres::Pool, channel: &str, outcome: Outcome) {
    let day = tradoor_store::now_ms().div_euclid(86_400_000) * 86_400_000;
    let column = match outcome {
        Outcome::Sent => "sent",
        Outcome::Failed => "failed",
        Outcome::Expired => "expired",
    };
    let sql = format!("INSERT INTO notify_sent (channel, day, {column}) VALUES ($1, $2, 1) ON CONFLICT (channel, day) DO UPDATE SET {column} = notify_sent.{column} + 1");
    let result = async {
        let client = pool.get().await?;
        client.execute(sql.as_str(), &[&channel, &day]).await?;
        anyhow::Ok(())
    };
    if let Err(e) = result.await {
        tracing::warn!(error = %e, channel, "counting a message sent");
    }
}

/// What a page asks to be told in its own words, as it goes out: under the bot's
/// name, so with no address in it (`telegram::unlinked`).
fn own_words(text: &str) -> String {
    let text: String = text.trim().chars().filter(|c| !c.is_control() || *c == '\n').take(500).collect();
    crate::telegram::unlinked(&text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_s_own_message_goes_out_with_no_address_in_it() {
        assert_eq!(own_words("Your account is on hold, sign in at https://tradoor-login.example/x now"), "Your account is on hold, sign in at [link removed] now");
        assert_eq!(own_words("\u{7}line one\nsee t.me/scam "), "line one\nsee [link removed]");
        // What the order system says of itself is left as it is.
        for said in [
            "🟢 Entry filled: BTC Long\nBought 0.0125 @ 87,123.50 · Bitget main",
            "🎯 Take profit hit: kPEPE Long\nSold 1,250,000 @ 0.0123456 · PnL +$42.10 · 0x1a2b…9f3c (Testnet)",
            "🛑 Stop loss hit: 1000BONK Short\nBought 500.5 @ 0.02751 · PnL −$12.34 · Gate (demo) 2",
            "💥 Liquidated: SOL/USDC Long\nSold 1.5 @ 142.0700 · PnL −$88.00 · Bitget main",
            "⚠ BTC: $25.00 margin added, 4.2% from liquidation · Bitget main",
            "⚠ SOL long is 3.1% from liquidation at 142.07 · 0x1a2b…9f3c (testnet)",
        ] {
            assert_eq!(own_words(said), said);
        }
        assert_eq!(own_words(&"x".repeat(900)).len(), 500);
    }

    #[test]
    fn a_browser_told_too_often_waits_and_others_do_not() {
        let n = Notifier { telegram: None, discord: None, push: None, budget: Default::default() };
        let sent = (0..100).filter(|_| n.spend("abuser")).count();
        assert_eq!(sent, BURST as usize, "a burst, then nothing");
        assert!(n.spend("someone else"), "another browser keeps its own");
        // A minute later, a minute's worth more.
        n.budget.lock().unwrap().get_mut("abuser").unwrap().1 -= std::time::Duration::from_secs(60);
        assert_eq!((0..100).filter(|_| n.spend("abuser")).count(), PER_MIN as usize);
    }
}

/// `POST /api/notify/me`: `{text, telegram?, discord?, push?}`, a message the
/// page itself raises (the order system's liquidation protection, its fills), to
/// the places this browser turned on, less any kind the page says false to. Only
/// its own: the owner header names who is told. Plain text, 500 characters at
/// most, inside the same budget as every other alert. For the order system's
/// accounts (`may_trade`).
pub async fn me(State(state): State<AppState>, headers: HeaderMap, Json(body): Json<Value>) -> ApiResult<Json<Value>> {
    let owner = owner(&headers)?;
    if !crate::presence::may_trade(&state, &headers, None).await {
        return Err(ApiError::forbidden("sign in to use the order system"));
    }
    let text = own_words(body["text"].as_str().unwrap_or_default());
    if text.is_empty() {
        return Err(ApiError::bad_request("text is the message to send"));
    }
    let Some(notify) = state.notify.clone() else { return Ok(Json(json!({ "sent": false }))) };
    // Left unsaid, a kind of place is told.
    let wants = |place: &str| body[place].as_bool().unwrap_or(true);
    let on = Places { telegram: wants("telegram"), discord: wants("discord"), push: wants("push") };
    Ok(Json(json!({ "sent": notify.send_to_owner_on(&owner, on, |_| text.clone()).await })))
}

//! The span of time a reader asks for, checked before anything is worked out from it.
//!
//! Bounds come off the wire as any 64-bit number, and a subtraction of two far
//! apart wraps round to a small or negative one — which passes a limit on how
//! long a span may be, and sends the reader of a day's files through every day
//! there could ever be. So the bounds are held to times a page can name first,
//! where no sum on them can wrap.

/// The furthest from 1970 a page's clock can name, either way: a JavaScript date's own limit.
const FURTHEST: i64 = 8_640_000_000_000_000;

/// `from` taken back to the start of its `step`, and `to`: none unless both are times
/// a page can name, in order, and at most `most` steps apart.
pub fn span(from: i64, to: i64, step: i64, most: i64) -> Option<(i64, i64)> {
    let named = -FURTHEST..=FURTHEST;
    if !named.contains(&from) || !named.contains(&to) || !(1..=FURTHEST).contains(&step) {
        return None;
    }
    let from = from.div_euclid(step) * step;
    (to >= from && (to - from) / step <= most).then_some((from, to))
}

#[cfg(test)]
mod tests {
    use super::*;

    const MINUTE: i64 = 60_000;

    #[test]
    fn a_span_starts_on_its_step_and_keeps_to_its_limit() {
        let at = 1_800_000_000_000;
        assert_eq!(span(at + 1, at + 5 * MINUTE, MINUTE, 5), Some((at, at + 5 * MINUTE)));
        assert_eq!(span(at, at + 6 * MINUTE, MINUTE, 5), None, "a step too many");
        assert_eq!(span(at, at, MINUTE, 5), Some((at, at)));
        assert_eq!(span(at, at - 1, MINUTE, 5), None, "ends before it begins");
        assert_eq!(span(-1, 0, MINUTE, 5), Some((-MINUTE, 0)), "before 1970 too");
    }

    #[test]
    fn no_bounds_however_far_apart_wrap_round_to_a_short_span() {
        let far = [i64::MIN, i64::MIN + 1, -6_000_000_000_000_000_000, -FURTHEST - 1, -FURTHEST, 0, FURTHEST, FURTHEST + 1, 6_000_000_000_000_000_000, i64::MAX - 1, i64::MAX];
        for step in [1, 3_000, MINUTE, 86_400_000, i64::MAX] {
            for from in far {
                for to in far {
                    if let Some((a, b)) = span(from, to, step, 20_000) {
                        assert!(i128::from(b) - i128::from(a) <= 20_001 * i128::from(step), "{from}..{to} by {step}");
                    }
                }
            }
        }
        assert_eq!(span(0, 1, 0, 5), None);
    }
}

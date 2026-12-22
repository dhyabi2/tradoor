//! `ta.crossover` / `ta.crossunder`. The previous bar must hold the strictly
//! opposite relationship, so two series that touch and separate produce nothing.
//! Two values a rounding apart are taken as touching: three equal bars of %K
//! average to a %D a hair off %K, and that hair must not move or hide a cross.
//! Warm-up yields `None` — "not judgeable" is not "no cross".

pub fn cross_over(a: &[Option<f64>], b: &[Option<f64>]) -> Vec<Option<bool>> {
    detect(a, b, true)
}

pub fn cross_under(a: &[Option<f64>], b: &[Option<f64>]) -> Vec<Option<bool>> {
    detect(a, b, false)
}

fn detect(a: &[Option<f64>], b: &[Option<f64>], up: bool) -> Vec<Option<bool>> {
    let n = a.len().max(b.len());
    let mut out = vec![None; n];
    for i in 1..n {
        let Some((prev, now)) = sides(a, b, i) else { continue };
        out[i] = Some(if up { prev <= 0 && now > 0 } else { prev >= 0 && now < 0 });
    }
    out
}

/// Which side of `b` `a` is on at `i - 1` and at `i`, where all four are there.
fn sides(a: &[Option<f64>], b: &[Option<f64>], i: usize) -> Option<(i8, i8)> {
    let side = |i: usize| Some(side(a.get(i).copied()??, b.get(i).copied()??));
    Some((side(i.checked_sub(1)?)?, side(i)?))
}

/// The cross at `i` by the same definition: `true` up, `false` down, none if there is none.
pub fn cross_at(a: &[Option<f64>], b: &[Option<f64>], i: usize) -> Option<bool> {
    let (prev, now) = sides(a, b, i)?;
    if prev <= 0 && now > 0 {
        return Some(true);
    }
    (prev >= 0 && now < 0).then_some(false)
}

/// 1 above, -1 below, 0 touching: within a few parts in a billion of each other.
fn side(a: f64, b: f64) -> i8 {
    let tol = 1e-9 * a.abs().max(b.abs());
    if a - b > tol {
        1
    } else if b - a > tol {
        -1
    } else {
        0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_rounding_apart_is_touching_so_the_cross_lands_where_the_lines_part() {
        let k = 99.944_984_091_595_12;
        let d = k + 1e-13;
        // %K flat for two bars with %D caught up a hair above, then %K drops.
        let a = [Some(99.9), Some(k), Some(98.17)];
        let b = [Some(97.6), Some(d), Some(99.35)];
        assert_eq!(cross_under(&a, &b), [None, Some(false), Some(true)]);
        let (a, b) = ([Some(4.5), Some(0.0)], [Some(4.5 + 1e-15), Some(3.0)]);
        assert_eq!(cross_under(&a, &b), [None, Some(true)], "a hair below on the bar before still crosses");
        assert_eq!(cross_over(&[Some(1.0), Some(2.0)], &[Some(1.0), Some(1.0)]), [None, Some(true)]);
    }
}

//! The date and time parsers networknt's formats use: `LocalDate.parse` (ISO_LOCAL_DATE), ethlo's
//! `ITU.parseDateTime` (RFC 3339 with its leap-second table) and `TimeFormat`'s `DateTimeFormatter`.

/// `LocalDate.parse(value)`: `(year, month, day)` of an ISO local date (a four-digit year, or a signed longer one).
pub fn local_date(value: &str) -> Option<(i64, u32, u32)> {
    let (year_text, rest) = split_year(value)?;
    let year: i64 = year_text.parse().ok()?;
    let rest = rest.strip_prefix('-')?;
    let (month, rest) = two_digits(rest)?;
    let rest = rest.strip_prefix('-')?;
    let (day, rest) = two_digits(rest)?;
    if !rest.is_empty() || !valid_date(year, month, day) {
        return None;
    }
    Some((year, month, day))
}

/// `SignStyle.EXCEEDS_PAD` for a 4-digit year: four digits unsigned, more only with a sign.
fn split_year(value: &str) -> Option<(&str, &str)> {
    let signed = value.starts_with(['+', '-']);
    let start = usize::from(signed);
    let digits = value[start..].chars().take_while(char::is_ascii_digit).count();
    if !(4..=10).contains(&digits) || (!signed && digits > 4) || (value.starts_with('+') && digits == 4) {
        return None;
    }
    Some((&value[..start + digits], &value[start + digits..]))
}

fn two_digits(s: &str) -> Option<(u32, &str)> {
    let d = s.get(..2)?;
    if !d.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    Some((d.parse().ok()?, &s[2..]))
}

fn leap(year: i64) -> bool {
    (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
}

fn valid_date(year: i64, month: u32, day: u32) -> bool {
    let days = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap(year) => 29,
        2 => 28,
        _ => return false,
    };
    (1..=days).contains(&day)
}

/// The months ethlo's `leap_second_dates.csv` lists (`DefaultLeapSecondHandler`).
const LEAP_SECOND_MONTHS: &[(i64, u32)] = &[
    (1971, 12), (1972, 6), (1972, 12), (1973, 12), (1974, 12), (1975, 12), (1976, 12), (1977, 12), (1978, 12), (1989, 12),
    (1981, 6), (1982, 6), (1983, 6), (1985, 6), (1988, 12), (1989, 12), (1990, 12), (1992, 6), (1993, 6), (1994, 6),
    (1995, 12), (1997, 6), (1998, 12), (2005, 12), (2008, 12), (2012, 6), (2015, 6), (2016, 12),
];

/// `DateTimeFormat.Ethlo.isValid`: a `full-date`, `T` or `t`, then a `full-time` (`TimeFormat.parse`); a leap second
/// also has to fall on a June 30 or December 31 in UTC that ethlo's table lists.
pub fn itu_date_time(s: &str) -> bool {
    let chars: Vec<char> = s.chars().collect();
    // `DATE_LENGTH`: the date is the first ten characters, the separator the eleventh.
    if chars.len() <= 10 || !matches!(chars[10], 'T' | 't') {
        return false;
    }
    let date_text: String = chars[..10].iter().collect();
    let Some((year, month, day)) = local_date(&date_text).filter(|(y, _, _)| (0..=9999).contains(y)) else { return false };
    let time_text: String = chars[11..].iter().collect();
    let Some(time) = full_time(&time_text) else { return false };
    if time.second != 60 {
        return true;
    }
    // `TimeFormat.parse` checked 23:59:60 UTC; the date that instant falls on.
    let (utc_year, utc_month, utc_day) = plus_days(year, month, day, time.minutes_in_utc().div_euclid(24 * 60));
    let possible = (utc_month == 6 && utc_day == 30) || (utc_month == 12 && utc_day == 31);
    possible && (0..=9999).contains(&utc_year) && LEAP_SECOND_MONTHS.contains(&(utc_year, utc_month))
}

/// `LocalDate.plusDays` for a shift of at most one day either way.
fn plus_days(year: i64, month: u32, day: u32, days: i64) -> (i64, u32, u32) {
    let (mut y, mut m, mut d) = (year, month, i64::from(day) + days);
    let length = |y: i64, m: u32| match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap(y) => 29,
        _ => 28,
    };
    if d < 1 {
        if m == 1 {
            y -= 1;
            m = 12;
        } else {
            m -= 1;
        }
        d = i64::from(length(y, m));
    } else if d > i64::from(length(y, m)) {
        d = 1;
        if m == 12 {
            y += 1;
            m = 1;
        } else {
            m += 1;
        }
    }
    (y, m, d as u32)
}

/// `TimeFormat.FullTime`: a valid full-time's fields as written.
pub struct FullTime {
    pub hour: i64,
    pub minute: i64,
    pub second: i64,
    pub offset_minutes: i64,
}

impl FullTime {
    /// Minutes from the start of the written date to this time in UTC.
    fn minutes_in_utc(&self) -> i64 {
        self.hour * 60 + self.minute - self.offset_minutes
    }
}

/// `TimeFormat.matches`.
pub fn time(value: &str) -> bool {
    full_time(value).is_some()
}

/// `TimeFormat.parse`: `HH:mm:ss[.fraction]` then `Z` or `+HH:MM` (case-insensitive), with a leap second allowed
/// only at 23:59:60 UTC. A fraction may be longer than nine digits. Trailing text after a complete time is not
/// accepted.
pub fn full_time(value: &str) -> Option<FullTime> {
    if let Some(pos) = value.find('Z')
        && pos != value.len() - 1
    {
        return None;
    }
    let b: Vec<char> = value.chars().collect();
    let digits = |from: usize| -> Option<i64> {
        let (a, c) = (b.get(from)?.to_digit(10)?, b.get(from + 1)?.to_digit(10)?);
        Some(i64::from(a * 10 + c))
    };
    let (hour, minute) = (digits(0)?, digits(3)?);
    if b.get(2) != Some(&':') || b.get(5) != Some(&':') {
        return None;
    }
    let second = digits(6)?;
    let mut idx = 8;
    if b.get(idx) == Some(&'.') {
        idx += 1;
        let start = idx;
        while b.get(idx).is_some_and(char::is_ascii_digit) {
            idx += 1;
        }
        if idx == start {
            return None;
        }
    }
    let (offset, end) = match b.get(idx) {
        Some('Z' | 'z') => (0, idx + 1),
        Some(sign @ ('+' | '-')) => {
            let (h, m) = (digits(idx + 1)?, digits(idx + 4)?);
            if b.get(idx + 3) != Some(&':') || h > 23 || m > 59 {
                return None;
            }
            (if *sign == '-' { -(h * 60 + m) } else { h * 60 + m }, idx + 6)
        }
        _ => return None,
    };
    if end != b.len() || !(-1439..=1439).contains(&offset) || hour > 23 || minute > 59 || second > 60 {
        return None;
    }
    let time = FullTime { hour, minute, second, offset_minutes: offset };
    if second <= 59 {
        return Some(time);
    }
    // The remaining second is 60; it must be at 23:59 in UTC.
    (time.minutes_in_utc().rem_euclid(24 * 60) == 23 * 60 + 59).then_some(time)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ethlo_date_times() {
        for ok in ["2020-01-01T00:00:00Z", "2020-01-01t00:00:00z", "2016-12-31T23:59:60Z", "2020-01-01T00:00:00.1234567891Z", "2020-01-01T00:00:00+01:00", "2015-06-30T23:59:60Z", "1990-12-31T15:59:60-08:00"] {
            assert!(itu_date_time(ok), "{ok}");
        }
        for bad in ["2020-02-30T00:00:00Z", "2020-01-01 00:00:00Z", "2020-01-01T00:00:00", "2020-01-01T24:00:00Z", "2020-06-30T23:59:60Z", "2020-01-01T00:00:00.Z", "20200101T000000Z", "2020-1-01T00:00:00Z"] {
            assert!(!itu_date_time(bad), "{bad}");
        }
    }

    #[test]
    fn local_times() {
        for ok in ["12:00:00Z", "23:59:60Z", "12:00:00.123+01:00", "15:59:60-08:00", "12:00:00z"] {
            assert!(time(ok), "{ok}");
        }
        for bad in ["12:00:00", "12:00:00+25:00", "12:00Z", "23:59:60+01:00", "1:00:00Z", "12:00:00Zx"] {
            assert!(!time(bad), "{bad}");
        }
    }
}

//! Arithmetic modulo an odd number known only at run time, for the values that must not show in the timing: DSA's
//! private key and nonce (`dsa.rs`) and the exponent of an ffdhe agreement (`dsa.rs`, `tls13.rs`).
//!
//! It is crypto-bigint's Montgomery arithmetic: no branch and no memory index depends on a value, the exponentiation
//! reads its whole window table each time. What is public shows: the modulus, the lengths, and the number of exponent
//! bits the caller names.

use crypto_bigint::modular::{BoxedMontyForm, BoxedMontyParams};
use crypto_bigint::{BoxedUint, Odd};
use rustls::ffdhe_groups::FfdheGroup;
use std::sync::OnceLock;

/// An odd modulus above one with its Montgomery constants.
#[derive(Clone, Debug)]
pub(crate) struct Modulus(BoxedMontyParams);

impl Modulus {
    /// `None` for an even number, zero or one. The modulus is public.
    pub(crate) fn new(be: &[u8]) -> Option<Modulus> {
        let be = significant(be);
        if be.last().is_none_or(|low| low & 1 == 0) || be == [1] {
            return None;
        }
        let bits = u32::try_from(be.len()).ok()?.checked_mul(8)?;
        let modulus = Odd::new(BoxedUint::from_be_slice(be, bits).ok()?).into_option()?;
        Some(Modulus(BoxedMontyParams::new_vartime(modulus)))
    }

    /// A number of the modulus' width, not reduced; `None` when it does not fit. Only the count of leading zero
    /// bytes shows in the time.
    pub(crate) fn uint(&self, be: &[u8]) -> Option<BoxedUint> {
        BoxedUint::from_be_slice(significant(be), self.0.bits_precision()).ok()
    }

    /// The modulus' width in bytes (its length rounded up to a whole limb).
    fn width(&self) -> usize {
        self.0.bits_precision() as usize / 8
    }

    /// `value` (of the modulus' width, not necessarily below it) in Montgomery form.
    pub(crate) fn element(&self, value: BoxedUint) -> BoxedMontyForm {
        BoxedMontyForm::new(value, &self.0)
    }

    /// `base ^ exponent` for an exponent below `2 ^ exponent_bits`, in time that depends on `exponent_bits` only.
    pub(crate) fn pow(&self, base: &BoxedUint, exponent: &BoxedUint, exponent_bits: u32) -> BoxedUint {
        self.element(base.clone()).pow_bounded_exp(exponent, exponent_bits).retrieve()
    }
}

/// `be` without its leading zero bytes.
pub(crate) fn significant(be: &[u8]) -> &[u8] {
    &be[be.iter().position(|b| *b != 0).unwrap_or(be.len())..]
}

/// `base ^ exponent` modulo an RFC 7919 group's prime, as many bytes as the prime has. `base` must be below the
/// prime; every bit of `exponent`'s bytes is worked through, so the time depends on its length only.
pub(crate) fn ffdhe_power(group: &FfdheGroup<'static>, base: &[u8], exponent: &[u8]) -> Option<Vec<u8>> {
    static PRIMES: [OnceLock<Option<Modulus>>; 5] = [const { OnceLock::new() }; 5];
    let slot = match group.p.len() {
        256 => 0,
        384 => 1,
        512 => 2,
        768 => 3,
        1024 => 4,
        _ => return None,
    };
    let p = PRIMES[slot].get_or_init(|| Modulus::new(group.p)).as_ref()?;
    let exponent_bits = u32::try_from(exponent.len()).ok()?.checked_mul(8)?;
    let exponent = BoxedUint::from_be_slice(exponent, exponent_bits).ok()?;
    let power = p.pow(&p.uint(base)?, &exponent, exponent_bits).to_be_bytes();
    // the primes are whole limbs long, so this is the prime's length
    Some(power[p.width() - group.p.len()..].to_vec())
}

#[cfg(test)]
mod tests {
    use super::*;
    use num_bigint::BigUint;

    fn random(len: usize) -> Vec<u8> {
        let mut out = vec![0u8; len];
        rustls::crypto::ring::default_provider().secure_random.fill(&mut out).unwrap();
        out
    }

    fn padded(n: &BigUint, len: usize) -> Vec<u8> {
        let bytes = n.to_bytes_be();
        let mut out = vec![0u8; len - bytes.len()];
        out.extend(bytes);
        out
    }

    #[test]
    fn ffdhe_power_matches_num_bigint() {
        use rustls::ffdhe_groups::{FFDHE2048, FFDHE3072, FFDHE4096};
        for group in [FFDHE2048, FFDHE3072, FFDHE4096] {
            let p = BigUint::from_bytes_be(group.p);
            let bases = [
                vec![2],
                // leading zeros, longer than the prime
                [vec![0; 2 * group.p.len()], random(8)].concat(),
                padded(&(&p - 1u8), group.p.len()),
                padded(&(&p - 2u8), group.p.len()),
                [vec![0], random(group.p.len() - 1)].concat(),
            ];
            let exponents = [vec![0; 40], padded(&BigUint::from(1u8), 40), vec![0xff; 64], random(40), random(64)];
            for base in &bases {
                for exponent in &exponents {
                    let expected = BigUint::from_bytes_be(base).modpow(&BigUint::from_bytes_be(exponent), &p);
                    assert_eq!(ffdhe_power(&group, base, exponent).unwrap(), padded(&expected, group.p.len()));
                }
            }
        }
    }

    #[test]
    fn moduli_that_montgomery_cannot_take_are_refused() {
        for be in [&[][..], &[0], &[1], &[0, 1], &[4], &[1, 0]] {
            assert!(Modulus::new(be).is_none(), "{be:?}");
        }
        assert!(Modulus::new(&[0, 3]).is_some());
    }
}

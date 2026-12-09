//! Stubb's HTLC lock on CKB L1, as pure rules. It holds two kinds of cell:
//! * a ticket (a Spore) the organizer minted for a buyer: claim = the buyer, refund = the organizer;
//! * a buyer's CKB payment for an entry: claim = Stubb's hub, refund = the buyer.
//! Lock args (104 bytes):
//!
//! | bytes   | field             | meaning                                                      |
//! |---------|-------------------|--------------------------------------------------------------|
//! | 0..32   | `payment_hash`    | sha256 of the buyer's secret (the same hash as the Fiber hold invoice) |
//! | 32..64  | `claim_lock_hash` | the buyer's lock script hash                                 |
//! | 64..96  | `refund_lock_hash`| the organizer's lock script hash                             |
//! | 96..104 | `timeout_since`   | a CKB `since` value (u64 LE) after which the organizer may refund |
//!
//! Two ways to unlock:
//! * **Claim**: the witness lock field is the 32-byte secret, sha256(secret) == payment_hash, and
//!   every locked input's ticket goes to `claim_lock_hash` at the same output index with the same type.
//!   Binding the recipient matters: once the buyer reveals the secret to settle on Fiber, the
//!   organizer and route nodes know it too, and must not be able to take the ticket with it.
//! * **Refund**: the witness lock field is empty and the cell goes back to `refund_lock_hash` at the
//!   same index with the same type. Either the input's `since` equals `timeout_since` (consensus then
//!   refuses the transaction before the timeout), or the claimer consents at once by spending a cell
//!   of its own lock in the same transaction (a losing entry's CKB goes back in seconds).
//!
//! Both ways, the paired output must carry the input's capacity, less at most `MAX_FEE` for the
//! transaction fee. Without this, anyone who learned the secret (route nodes see it when the Fiber
//! payment settles) could send the recipient a minimal cell and take the rest of the capacity.
#![no_std]

use sha2::{Digest, Sha256};

pub const ARGS_LEN: usize = 104;
pub const SECRET_LEN: usize = 32;
/// Most a claim or refund may take from the cell's capacity as fee: 0.001 CKB.
pub const MAX_FEE: u64 = 100_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(i8)]
pub enum Error {
    BadArgsLength = 5,
    BadWitness = 6,
    WrongSecret = 7,
    MissingOutput = 8,
    WrongRecipient = 9,
    TypeChanged = 10,
    WrongSince = 11,
    CapacityTaken = 12,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Args {
    pub payment_hash: [u8; 32],
    pub claim_lock_hash: [u8; 32],
    pub refund_lock_hash: [u8; 32],
    pub timeout_since: u64,
}

impl Args {
    pub fn parse(raw: &[u8]) -> Result<Args, Error> {
        if raw.len() != ARGS_LEN {
            return Err(Error::BadArgsLength);
        }
        let mut a = Args { payment_hash: [0; 32], claim_lock_hash: [0; 32], refund_lock_hash: [0; 32], timeout_since: 0 };
        a.payment_hash.copy_from_slice(&raw[0..32]);
        a.claim_lock_hash.copy_from_slice(&raw[32..64]);
        a.refund_lock_hash.copy_from_slice(&raw[64..96]);
        let mut since = [0u8; 8];
        since.copy_from_slice(&raw[96..104]);
        a.timeout_since = u64::from_le_bytes(since);
        Ok(a)
    }

    pub fn encode(&self) -> [u8; ARGS_LEN] {
        let mut out = [0u8; ARGS_LEN];
        out[0..32].copy_from_slice(&self.payment_hash);
        out[32..64].copy_from_slice(&self.claim_lock_hash);
        out[64..96].copy_from_slice(&self.refund_lock_hash);
        out[96..104].copy_from_slice(&self.timeout_since.to_le_bytes());
        out
    }
}

pub fn sha256(data: &[u8]) -> [u8; 32] {
    let mut out = [0u8; 32];
    out.copy_from_slice(&Sha256::digest(data));
    out
}

/// One input locked by this script, and what the transaction does with it.
#[derive(Debug, Clone, Copy)]
pub struct LockedInput {
    /// The input's type script hash (None if it has no type).
    pub input_type_hash: Option<[u8; 32]>,
    /// The input's `since` field.
    pub since: u64,
    /// The input's capacity in shannons.
    pub capacity: u64,
    /// The output at the same index: (lock hash, type hash, capacity), or None if there is no such output.
    pub paired_output: Option<([u8; 32], Option<[u8; 32]>, u64)>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Path {
    Claim,
    Refund,
}

/// Decides whether the transaction may unlock these inputs. `witness_lock` is the
/// lock field of the first witness in the script group (empty for a refund). `claimer_consents` is
/// true when some input of the transaction is locked by `claim_lock_hash` (that lock then signs).
pub fn verify(args: &Args, witness_lock: &[u8], inputs: &[LockedInput], claimer_consents: bool) -> Result<Path, Error> {
    let (path, recipient) = match witness_lock.len() {
        SECRET_LEN => {
            if sha256(witness_lock) != args.payment_hash {
                return Err(Error::WrongSecret);
            }
            (Path::Claim, args.claim_lock_hash)
        }
        0 => (Path::Refund, args.refund_lock_hash),
        _ => return Err(Error::BadWitness),
    };
    for input in inputs {
        if path == Path::Refund && input.since != args.timeout_since && !claimer_consents {
            return Err(Error::WrongSince);
        }
        let (lock_hash, type_hash, capacity) = input.paired_output.ok_or(Error::MissingOutput)?;
        if lock_hash != recipient {
            return Err(Error::WrongRecipient);
        }
        if type_hash != input.input_type_hash {
            return Err(Error::TypeChanged);
        }
        if capacity < input.capacity.saturating_sub(MAX_FEE) {
            return Err(Error::CapacityTaken);
        }
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    extern crate std;
    use super::*;

    const SECRET: [u8; 32] = [7u8; 32];
    const BUYER: [u8; 32] = [0xb0; 32];
    const ORGANIZER: [u8; 32] = [0x0c; 32];
    const SPORE: [u8; 32] = [0x5f; 32];
    const TIMEOUT: u64 = 0x4000_0000_0000_1000; // a relative-epoch style since value

    fn args() -> Args {
        Args { payment_hash: sha256(&SECRET), claim_lock_hash: BUYER, refund_lock_hash: ORGANIZER, timeout_since: TIMEOUT }
    }
    const CAP: u64 = 36_300_000_000;
    fn to(lock: [u8; 32]) -> LockedInput {
        LockedInput { input_type_hash: Some(SPORE), since: 0, capacity: CAP, paired_output: Some((lock, Some(SPORE), CAP - MAX_FEE)) }
    }
    fn v(w: &[u8], inputs: &[LockedInput]) -> Result<Path, Error> {
        verify(&args(), w, inputs, false)
    }

    #[test]
    fn args_round_trip() {
        let a = args();
        assert_eq!(Args::parse(&a.encode()), Ok(a));
    }
    #[test]
    fn args_wrong_length_refused() {
        assert_eq!(Args::parse(&[0u8; 103]), Err(Error::BadArgsLength));
        assert_eq!(Args::parse(&[0u8; 105]), Err(Error::BadArgsLength));
    }
    #[test]
    fn sha256_known_vector() {
        // sha256 of 32 zero bytes; also checked in test/secret.test.ts so both sides agree.
        let h = sha256(&[0u8; 32]);
        assert_eq!(h[0..4], [0x66, 0x68, 0x7a, 0xad]);
    }
    #[test]
    fn buyer_claims_with_secret() {
        assert_eq!(v(&SECRET, &[to(BUYER)]), Ok(Path::Claim));
    }
    #[test]
    fn wrong_secret_refused() {
        assert_eq!(v(&[8u8; 32], &[to(BUYER)]), Err(Error::WrongSecret));
    }
    #[test]
    fn someone_with_the_secret_cannot_redirect_the_ticket() {
        assert_eq!(v(&SECRET, &[to([0xee; 32])]), Err(Error::WrongRecipient));
        assert_eq!(v(&SECRET, &[to(ORGANIZER)]), Err(Error::WrongRecipient));
    }
    #[test]
    fn claim_must_keep_the_spore_type() {
        let mut i = to(BUYER);
        i.paired_output = Some((BUYER, None, CAP));
        assert_eq!(v(&SECRET, &[i]), Err(Error::TypeChanged));
        i.paired_output = Some((BUYER, Some([1; 32]), CAP));
        assert_eq!(v(&SECRET, &[i]), Err(Error::TypeChanged));
    }
    #[test]
    fn claim_without_a_paired_output_refused() {
        let mut i = to(BUYER);
        i.paired_output = None;
        assert_eq!(v(&SECRET, &[i]), Err(Error::MissingOutput));
    }
    #[test]
    fn every_locked_input_is_checked() {
        assert_eq!(v(&SECRET, &[to(BUYER), to(BUYER)]), Ok(Path::Claim));
        assert_eq!(v(&SECRET, &[to(BUYER), to([0xee; 32])]), Err(Error::WrongRecipient));
    }
    #[test]
    fn organizer_refunds_after_timeout() {
        let mut i = to(ORGANIZER);
        i.since = TIMEOUT;
        assert_eq!(v(&[], &[i]), Ok(Path::Refund));
    }
    #[test]
    fn refund_needs_the_exact_since() {
        let mut i = to(ORGANIZER);
        i.since = 0;
        assert_eq!(v(&[], &[i]), Err(Error::WrongSince));
        i.since = TIMEOUT - 1;
        assert_eq!(v(&[], &[i]), Err(Error::WrongSince));
    }
    #[test]
    fn refund_must_go_to_the_organizer() {
        let mut i = to(BUYER);
        i.since = TIMEOUT;
        assert_eq!(v(&[], &[i]), Err(Error::WrongRecipient));
    }
    #[test]
    fn odd_witness_lengths_refused() {
        for n in [1usize, 31, 33, 64] {
            let w = std::vec![7u8; n];
            assert_eq!(v(&w, &[to(BUYER)]), Err(Error::BadWitness));
        }
    }
    // A buyer's CKB payment: no type, claim = the hub, refund = the buyer.
    const HUB: [u8; 32] = [0x4b; 32];
    fn pay_args() -> Args {
        Args { payment_hash: sha256(&SECRET), claim_lock_hash: HUB, refund_lock_hash: BUYER, timeout_since: TIMEOUT }
    }
    fn paid(to: [u8; 32], out: u64) -> LockedInput {
        LockedInput { input_type_hash: None, since: 0, capacity: 500_000_000_000, paired_output: Some((to, None, out)) }
    }
    #[test]
    fn hub_claims_the_whole_payment_with_the_secret() {
        assert_eq!(verify(&pay_args(), &SECRET, &[paid(HUB, 500_000_000_000 - MAX_FEE)], false), Ok(Path::Claim));
    }
    #[test]
    fn someone_with_the_secret_cannot_skim_the_payment() {
        // Route nodes learn the secret when the Fiber payment settles: they must not be able to send
        // the hub a minimal cell and keep the rest.
        assert_eq!(verify(&pay_args(), &SECRET, &[paid(HUB, 6_100_000_000)], false), Err(Error::CapacityTaken));
        assert_eq!(verify(&pay_args(), &SECRET, &[paid(HUB, 500_000_000_000 - MAX_FEE - 1)], false), Err(Error::CapacityTaken));
    }
    #[test]
    fn a_ticket_claim_cannot_skim_capacity_either() {
        let mut i = to(BUYER);
        i.paired_output = Some((BUYER, Some(SPORE), 6_100_000_000));
        assert_eq!(v(&SECRET, &[i]), Err(Error::CapacityTaken));
    }
    #[test]
    fn hub_consent_refunds_a_loser_at_once() {
        assert_eq!(verify(&pay_args(), &[], &[paid(BUYER, 500_000_000_000 - MAX_FEE)], true), Ok(Path::Refund));
    }
    #[test]
    fn without_consent_a_refund_waits_for_the_timeout() {
        assert_eq!(verify(&pay_args(), &[], &[paid(BUYER, 500_000_000_000)], false), Err(Error::WrongSince));
        let mut i = paid(BUYER, 500_000_000_000);
        i.since = TIMEOUT;
        assert_eq!(verify(&pay_args(), &[], &[i], false), Ok(Path::Refund));
    }
    #[test]
    fn a_consented_refund_still_goes_to_the_buyer_in_full() {
        assert_eq!(verify(&pay_args(), &[], &[paid(HUB, 500_000_000_000)], true), Err(Error::WrongRecipient));
        assert_eq!(verify(&pay_args(), &[], &[paid(BUYER, 1_000)], true), Err(Error::CapacityTaken));
    }
}

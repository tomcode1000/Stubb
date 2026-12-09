//! Stubb's HTLC lock (tickets and CKB payments): loads the transaction, then applies the rules in `htlc-logic`.
#![cfg_attr(not(test), no_std)]
#![cfg_attr(not(test), no_main)]

#[cfg(not(test))]
ckb_std::entry!(program_entry);
#[cfg(not(test))]
ckb_std::default_alloc!();

#[cfg(test)]
extern crate alloc;

use alloc::vec::Vec;
use ckb_std::{
    ckb_constants::Source,
    error::SysError,
    high_level::{load_cell_capacity, load_cell_lock_hash, load_cell_type_hash, load_input_since, load_script, load_script_hash, load_witness_args},
};
use htlc_logic::{verify, Args, Error, LockedInput};

pub fn program_entry() -> i8 {
    match run() {
        Ok(()) => 0,
        Err(e) => e as i8,
    }
}

fn run() -> Result<(), Error> {
    let script = load_script().map_err(|_| Error::BadArgsLength)?;
    let raw_args: Vec<u8> = script.args().raw_data().to_vec();
    let args = Args::parse(&raw_args)?;

    // The first witness of the script group carries the secret (claim) or nothing (refund).
    let witness_lock: Vec<u8> = match load_witness_args(0, Source::GroupInput) {
        Ok(w) => w.lock().to_opt().map(|b| b.raw_data().to_vec()).unwrap_or_default(),
        Err(SysError::IndexOutOfBound) => Vec::new(),
        Err(_) => return Err(Error::BadWitness),
    };

    // Find every input locked by this exact script (same args), by absolute index, so each
    // can be paired with the output at the same index.
    let me = load_script_hash().map_err(|_| Error::BadArgsLength)?;
    let mut inputs = Vec::new();
    let mut claimer_consents = false;
    let mut i = 0;
    loop {
        match load_cell_lock_hash(i, Source::Input) {
            Ok(lock) if lock == me => {
                let since = load_input_since(i, Source::Input).map_err(|_| Error::WrongSince)?;
                let input_type_hash = load_cell_type_hash(i, Source::Input).map_err(|_| Error::TypeChanged)?;
                let capacity = load_cell_capacity(i, Source::Input).map_err(|_| Error::CapacityTaken)?;
                let paired_output = match load_cell_lock_hash(i, Source::Output) {
                    Ok(out_lock) => Some((
                        out_lock,
                        load_cell_type_hash(i, Source::Output).map_err(|_| Error::TypeChanged)?,
                        load_cell_capacity(i, Source::Output).map_err(|_| Error::CapacityTaken)?,
                    )),
                    Err(SysError::IndexOutOfBound) => None,
                    Err(_) => return Err(Error::MissingOutput),
                };
                inputs.push(LockedInput { input_type_hash, since, capacity, paired_output });
            }
            // A cell of the claimer's own lock in the same transaction: its lock signs, so the claimer consents.
            Ok(lock) if lock == args.claim_lock_hash => claimer_consents = true,
            Ok(_) => {}
            Err(SysError::IndexOutOfBound) => break,
            Err(_) => return Err(Error::MissingOutput),
        }
        i += 1;
    }

    verify(&args, &witness_lock, &inputs, claimer_consents).map(|_| ())
}

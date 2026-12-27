//! On-chain keeper registration and harvest performance statistics.
use soroban_sdk::{Address, Env, Vec};

use crate::{errors::VaultError, storage::{DataKey, KeeperRecord}};

const MAX_REGISTERED_KEEPERS: u32 = 256;
const MAX_LEADERBOARD_LIMIT: u32 = 20;

fn registered(env: &Env) -> Vec<Address> {
    #[cfg(test)]
    tests::READS.with(|reads| reads.set(reads.get() + 1));
    env.storage().instance().get(&DataKey::KeeperList).unwrap_or(Vec::new(env))
}

fn store_record(env: &Env, record: &KeeperRecord) {
    env.storage()
        .persistent()
        .set(&DataKey::KeeperRecord(record.address.clone()), record);
    env.storage()
        .persistent()
        .extend_ttl(&DataKey::KeeperRecord(record.address.clone()), 30 * 17_280, 60 * 17_280);
}

pub fn register(env: &Env, address: Address) -> Result<KeeperRecord, VaultError> {
    address.require_auth();
    let key = DataKey::KeeperRecord(address.clone());
    if let Some(record) = env.storage().persistent().get::<_, KeeperRecord>(&key) {
        return Ok(record);
    }

    let mut list = registered(env);
    if !list.iter().any(|existing| existing == address) {
        if list.len() >= MAX_REGISTERED_KEEPERS {
            return Err(VaultError::InvalidAddress);
        }
        list.push_back(address.clone());
        env.storage().instance().set(&DataKey::KeeperList, &list);
    }
    let record = KeeperRecord {
        address: address.clone(),
        harvest_count: 0,
        total_yield_harvested: 0,
        last_harvest_ledger: 0,
        registered_at: env.ledger().timestamp(),
    };
    store_record(env, &record);
    Ok(record)
}

pub fn stats(env: &Env, address: Address) -> Option<KeeperRecord> {
    #[cfg(test)]
    tests::READS.with(|reads| reads.set(reads.get() + 1));
    let key = DataKey::KeeperRecord(address);
    let result = env.storage().persistent().get(&key);
    if result.is_some() {
        env.storage().persistent().extend_ttl(&key, 30 * 17_280, 60 * 17_280);
    }
    result
}

pub fn record_harvest(env: &Env, address: &Address, amount: i128) -> Result<(), VaultError> {
    let key = DataKey::KeeperRecord(address.clone());
    let mut record = match env.storage().persistent().get::<_, KeeperRecord>(&key) {
        Some(record) => record,
        None => {
            let mut list = registered(env);
            if !list.iter().any(|existing| existing == *address)
                && list.len() < MAX_REGISTERED_KEEPERS
            {
                list.push_back(address.clone());
                env.storage().instance().set(&DataKey::KeeperList, &list);
            }
            KeeperRecord {
                address: address.clone(),
                harvest_count: 0,
                total_yield_harvested: 0,
                last_harvest_ledger: 0,
                registered_at: env.ledger().timestamp(),
            }
        }
    };
    record.harvest_count = record
        .harvest_count
        .checked_add(1)
        .ok_or(VaultError::MathOverflow)?;
    record.total_yield_harvested = record
        .total_yield_harvested
        .checked_add(amount)
        .ok_or(VaultError::MathOverflow)?;
    record.last_harvest_ledger = env.ledger().sequence();
    store_record(env, &record);
    env.events().publish(
        (soroban_sdk::Symbol::new(env, "keeper_harvest_recorded"), address.clone()),
        (record.harvest_count, record.total_yield_harvested, record.last_harvest_ledger),
    );
    Ok(())
}

/// Rank by descending cumulative yield. Earlier registrations win ties,
/// including when only some tied keepers fit within the limit.
pub fn top(env: &Env, limit: u32) -> Vec<KeeperRecord> {
    let limit = core::cmp::min(limit, MAX_LEADERBOARD_LIMIT);
    let mut result: Vec<KeeperRecord> = Vec::new(env);
    if limit == 0 {
        return result;
    }
    for address in registered(env).iter() {
        let Some(record) = stats(env, address) else { continue };
        let mut index = 0;
        while index < result.len() {
            if result.get(index).unwrap().total_yield_harvested < record.total_yield_harvested {
                break;
            }
            index += 1;
        }
        if index < limit {
            result.insert(index, record);
            if result.len() > limit {
                result.pop_back();
            }
        }
    }
    result
}

#[cfg(test)]
mod tests {
    extern crate std;

    use super::*;
    use core::cell::Cell;
    use soroban_sdk::testutils::Address as _;

    // Count logical registry and record reads, including instance storage.
    std::thread_local! {
        pub(super) static READS: Cell<u32> = const { Cell::new(0) };
    }

    #[test]
    fn leaderboard_read_budget() {
        let env = Env::default();
        let contract = env.register(crate::AuraVault, ());
        env.as_contract(&contract, || {
            let mut empty_cost = None;
            let mut records = Vec::new(&env);
            for size in [0, 1, MAX_LEADERBOARD_LIMIT + 1] {
                while records.len() < size {
                    let address = Address::generate(&env);
                    record_harvest(&env, &address, i128::from(records.len() + 1)).unwrap();
                    records.push_back(stats(&env, address).unwrap());
                }
                for limit in [0, 1, u32::MAX] {
                    READS.with(|reads| reads.set(0));
                    env.cost_estimate().budget().reset_default();
                    let result = top(&env, limit);
                    let cpu = env.cost_estimate().budget().cpu_instruction_cost();
                    let memory = env.cost_estimate().budget().memory_bytes_cost();
                    let reads = READS.with(Cell::get);
                    if limit == 0 {
                        assert_eq!(reads, 0);
                        assert_eq!(*empty_cost.get_or_insert((cpu, memory)), (cpu, memory));
                    } else {
                        assert_eq!(reads, 1 + size);
                    }
                    assert_eq!(result.len(), size.min(limit).min(MAX_LEADERBOARD_LIMIT));
                    for i in 0..result.len() {
                        assert_eq!(result.get(i), records.get(size - i - 1));
                    }
                }
            }
        });
    }
}

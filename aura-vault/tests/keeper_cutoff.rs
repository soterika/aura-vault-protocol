// The vault does not yet export keeper storage or its registration entry point.
#[path = "../src/errors.rs"]
mod errors;
#[path = "../src/keeper.rs"]
mod keeper;

mod storage {
    use soroban_sdk::{contracttype, Address};

    #[contracttype]
    pub enum DataKey {
        KeeperList,
        KeeperRecord(Address),
    }

    #[contracttype]
    #[derive(Clone, Debug, PartialEq)]
    pub struct KeeperRecord {
        pub address: Address,
        pub harvest_count: u32,
        pub total_yield_harvested: i128,
        pub last_harvest_ledger: u32,
        pub registered_at: u64,
    }
}

use soroban_sdk::{contract, contractimpl, testutils::Address as _, Address, Env, Vec};
use storage::DataKey;

#[contract]
struct KeeperHarness;

#[contractimpl]
impl KeeperHarness {
    pub fn enroll(env: Env, address: Address) {
        keeper::register(&env, address).unwrap();
    }
}

#[test]
fn registration_order_breaks_ties_at_cutoff() {
    let env = Env::default();
    env.mock_all_auths();
    let id = env.register(KeeperHarness, ());
    let client = KeeperHarnessClient::new(&env, &id);
    let addresses: [Address; 4] = core::array::from_fn(|_| Address::generate(&env));
    // Register out of address order so sorting by address cannot pass by accident.
    let [a, b, c, d] = addresses;
    let order = [c, a, d, b];
    for address in &order {
        client.enroll(address);
    }

    env.as_contract(&id, || {
        let mut model = order.clone().map(|address| keeper::stats(&env, address).unwrap());
        let harvest = |record: &mut storage::KeeperRecord, amount| {
            keeper::record_harvest(&env, &record.address, amount).unwrap();
            record.total_yield_harvested += amount;
            record.harvest_count += 1;
            record.last_harvest_ledger = env.ledger().sequence();
        };
        for (record, amount) in model.iter_mut().zip([10, 30, 10, 10]) {
            harvest(record, amount);
        }

        let check = |records: &[storage::KeeperRecord; 4], limit: usize| {
            let mut ranked = (*records).clone();
            ranked.sort_by_key(|r| core::cmp::Reverse(r.total_yield_harvested));
            assert_eq!(
                keeper::top(&env, limit as u32),
                Vec::from_slice(&env, &ranked[..limit])
            );
            let stored: Vec<Address> = env.storage().instance().get(&DataKey::KeeperList).unwrap();
            assert_eq!(stored, Vec::from_slice(&env, &order));
        };
        check(&model, 3);
        check(&model, 3);
        harvest(&mut model[3], 25);
        check(&model, 3);
        check(&model, 4);
    });
}

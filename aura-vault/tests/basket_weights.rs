#[path = "../src/errors.rs"]
mod errors;
#[path = "../src/multi_asset.rs"]
mod multi_asset;

// The vault storage module does not yet expose the basket accessors.
// Keep the fixture limited to key/value reads and writes in Soroban storage.
mod storage {
    use soroban_sdk::{symbol_short, Address, Env, Vec};

    pub fn get_basket_assets(env: &Env) -> Vec<Address> {
        env.storage().instance().get(&symbol_short!("assets")).unwrap_or_else(|| Vec::new(env))
    }

    pub fn set_basket_assets(env: &Env, assets: &Vec<Address>) {
        env.storage().instance().set(&symbol_short!("assets"), assets);
    }

    pub fn get_asset_weight(env: &Env, token: &Address) -> u32 {
        env.storage().instance().get(&(symbol_short!("weight"), token.clone())).unwrap_or(0)
    }

    pub fn set_asset_weight(env: &Env, token: &Address, weight: u32) {
        env.storage().instance().set(&(symbol_short!("weight"), token.clone()), &weight);
    }

    pub fn get_asset_balance(env: &Env, token: &Address) -> i128 {
        env.storage().instance().get(&(symbol_short!("balance"), token.clone())).unwrap_or(0)
    }

    pub fn set_asset_balance(env: &Env, token: &Address, balance: i128) {
        env.storage().instance().set(&(symbol_short!("balance"), token.clone()), &balance);
    }
}

use errors::VaultError;
use multi_asset::*;
use soroban_sdk::{testutils::Address as _, Address, Env};
use std::collections::{BTreeMap, BTreeSet};

#[test]
fn basket_weights_after_removal_and_readdition() {
    let env = Env::default();
    let admin = Address::generate(&env);
    let id = env.register_stellar_asset_contract_v2(admin.clone()).address();
    let tokens: [Address; 3] = core::array::from_fn(|_| Address::generate(&env));
    let [a, b, c] = &tokens;

    env.as_contract(&id, || {
        let mut model = BTreeMap::new();
        let check = |expected: &BTreeMap<Address, u32>| {
            let listed = basket_assets(&env);
            assert_eq!(listed.len() as usize, expected.len());
            assert_eq!(
                listed.iter().collect::<BTreeSet<_>>(),
                expected.keys().cloned().collect::<BTreeSet<_>>()
            );
            for token in &tokens {
                assert_eq!(asset_weight(&env, token), expected.get(token).copied().unwrap_or(0));
            }
            let valid = expected.is_empty() || expected.values().sum::<u32>() == TOTAL_BPS;
            assert_eq!(validate_weights(&env), valid.then_some(()).ok_or(VaultError::ZeroAmount));
        };

        check(&model);
        for (token, weight) in [(a, 5000), (b, 3000), (c, 2000)] {
            add_asset(&env, &admin, token, weight).unwrap();
            model.insert(token.clone(), weight);
            check(&model);
        }
        add_asset(&env, &admin, b, 3000).unwrap();
        check(&model);
        remove_asset(&env, &admin, b).unwrap();
        model.remove(b);
        check(&model);
        assert_eq!(remove_asset(&env, &admin, b), Err(VaultError::InvalidAddress));
        check(&model);

        // Restore b at a different weight, then update a to balance the basket.
        for (token, weight) in [(b, 4000), (a, 4000)] {
            add_asset(&env, &admin, token, weight).unwrap();
            model.insert(token.clone(), weight);
            check(&model);
        }
    });
}

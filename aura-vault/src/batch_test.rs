#![cfg(test)]

use soroban_sdk::{testutils::Address as _, token::{Client, StellarAssetClient}, vec, Address, Env, Vec};

use crate::{AuraVault, AuraVaultClient};

fn setup() -> (Env, AuraVaultClient<'static>, Address, Address, Address) {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let token = env.register_stellar_asset_contract_v2(admin.clone()).address();
    let vault_id = env.register(AuraVault, ());
    let vault = AuraVaultClient::new(&env, &vault_id);
    vault.initialize(
        &admin,
        &token,
        &Vec::<Address>::new(&env),
        &7,
    );
    vault.set_fees(&admin, &0, &0);
    vault.set_min_deposit(&admin, &1);
    let user = Address::generate(&env);
    (env, vault, admin, token, user)
}

#[test]
fn batch_deposit_and_withdraw_apply_all_amounts_atomically() {
    let (env, vault, admin, token, user) = setup();
    StellarAssetClient::new(&env, &token).mint(&user, &300);

    let minted = vault.batch_deposit(&user, &vec![&env, (user.clone(), 100), (user.clone(), 200)]);
    assert_eq!(minted, vec![&env, 100, 200]);
    assert_eq!(vault.total_assets(), 300);
    assert_eq!(vault.balance_of(&user), 300);

    let redeemed = vault.batch_withdraw(&user, &vec![&env, 100, 200]);
    assert_eq!(redeemed, vec![&env, 100, 200]);
    assert_eq!(vault.total_assets(), 0);
    assert_eq!(vault.balance_of(&user), 0);
    assert_eq!(Client::new(&env, &token).balance(&user), 300);
    let _ = admin;
}

#[test]
fn batch_deposit_rejects_above_public_limit() {
    let (env, vault, _admin, _token, user) = setup();
    let mut amounts = Vec::new(&env);
    for _ in 0..=crate::MAX_BATCH_SIZE {
        amounts.push_back((user.clone(), 1_i128));
    }
    assert!(vault.try_batch_deposit(&user, &amounts).is_err());
    assert_eq!(vault.total_assets(), 0);
}

fn compare_orders(amounts: &mut [i128], seed: u64) {
    for _ in 0..2 {
        let (env, batch, admin, token, user) = setup();
        let single = AuraVaultClient::new(&env, &env.register(AuraVault, ()));
        single.initialize(&admin, &token, &Vec::new(&env), &7);
        single.set_fees(&admin, &0, &0);
        single.set_min_deposit(&admin, &1);

        // Fully vested 3:2 price, with no pending yield or epoch changes.
        let issuer = StellarAssetClient::new(&env, &token);
        let asset = Client::new(&env, &token);
        for vault in [&batch, &single] {
            issuer.mint(&vault.address, &3);
            env.as_contract(&vault.address, || {
                crate::storage::set_total_deposited(&env, 3);
                crate::storage::set_total_shares(&env, 2);
                crate::storage::set_balance(&env, &admin, 2);
            });
        }
        let total = amounts.iter().sum::<i128>();
        issuer.mint(&user, &(2 * total));
        let mut recipients = Vec::new(&env);
        for &amount in amounts.iter() {
            recipients.push_back((user.clone(), amount));
        }
        // Batch aggregates transfers and emits a summary. Each mint must
        // still use the totals left by its predecessor.
        let minted = batch.batch_deposit(&user, &recipients);
        assert_eq!(asset.balance(&user), total);
        assert_eq!(minted.len() as usize, amounts.len());
        for (i, amount) in amounts.iter().enumerate() {
            let shares = single.deposit(&user, amount, &single.get_nonce(&user));
            assert_eq!(
                minted.get(i as u32).unwrap(), shares,
                "seed={seed} amounts={amounts:?} item={i}"
            );
        }
        assert_eq!(asset.balance(&user), 0);
        assert_eq!(batch.total_shares(), single.total_shares());
        assert_eq!(batch.balance_of(&user), single.balance_of(&user));
        assert_eq!(batch.total_assets(), single.total_assets());
        assert_eq!(asset.balance(&batch.address), asset.balance(&single.address));
        assert_eq!(asset.balance(&batch.address), 3 + total);
        amounts.reverse();
    }
}

#[test]
fn ordered_rounding_minimal_pair() {
    // A frozen price would mint [1, 2] instead of [1, 1].
    compare_orders(&mut [2, 3], 0);
}

#[test]
fn ordered_rounding_generated() {
    for seed in 1..=32_u64 {
        let mut state = seed;
        let mut amounts = [0_i128; 8];
        for amount in &mut amounts {
            state = state.wrapping_mul(6364136223846793005).wrapping_add(1);
            *amount = 2 + i128::from((state >> 32) % 31);
        }
        compare_orders(&mut amounts[..2 + seed as usize % 7], seed);
    }
}

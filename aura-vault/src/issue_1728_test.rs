#![cfg(test)]

extern crate std;

use soroban_sdk::{
    contract, contractimpl, token, token::StellarAssetClient, testutils::Address as _, vec, Address,
    Env, Vec,
};

use crate::{AuraVault, AuraVaultClient};

const SHARES: i128 = 1_000;
const YIELD: i128 = 100;

fn setup() -> (Env, AuraVaultClient<'static>, Address, Address, Address, Address, Address) {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let underlying = env.register_stellar_asset_contract_v2(admin.clone()).address();
    let input = env.register_stellar_asset_contract_v2(admin.clone()).address();
    let vault_id = env.register_contract(None, AuraVault);
    let vault = AuraVaultClient::new(&env, &vault_id);
    vault.initialize(&admin, &underlying, &Vec::<Address>::new(&env), &7_u32);
    vault.set_fees(&admin, &0_u32, &0_u32);

    let user = Address::generate(&env);
    StellarAssetClient::new(&env, &underlying).mint(&user, &(SHARES * 20));
    vault.deposit(&user, &SHARES, &vault.get_nonce(&user));
    StellarAssetClient::new(&env, &underlying).mint(&admin, &YIELD);
    vault.distribute_yield(&admin, &YIELD);
    (env, vault, vault_id, admin, underlying, input, user)
}

fn assert_yield_claimable(vault: &AuraVaultClient, user: &Address) {
    assert_eq!(vault.pending_yield(user), YIELD);
    assert_eq!(vault.collect_pending_yield(user), YIELD);
    assert_eq!(vault.pending_yield(user), 0);
}

#[contract]
struct Issue1728Router;

#[contractimpl]
impl Issue1728Router {
    fn swap_exact_tokens_for_tokens(
        env: Env,
        caller: Address,
        recipient: Address,
        input_token: Address,
        output_token: Address,
        amount_in: i128,
        min_amount_out: i128,
    ) -> i128 {
        token::Client::new(&env, &input_token).transfer(
            &caller,
            &env.current_contract_address(),
            &amount_in,
        );
        let amount_out = amount_in;
        if amount_out < min_amount_out {
            return 0;
        }
        token::Client::new(&env, &output_token).transfer(
            &env.current_contract_address(),
            &recipient,
            &amount_out,
        );
        amount_out
    }

    fn swap_exact_input(
        env: Env,
        _token_in: Address,
        token_out: Address,
        amount_in: i128,
        min_amount_out: i128,
        recipient: Address,
    ) -> i128 {
        if amount_in < min_amount_out {
            return 0;
        }
        token::Client::new(&env, &token_out).transfer(
            &env.current_contract_address(),
            &recipient,
            &amount_in,
        );
        amount_in
    }
}

#[contract]
struct Issue1728Oracle;

#[contractimpl]
impl Issue1728Oracle {
    fn price(env: Env, _token: Address) -> (i128, u64) {
        (1, env.ledger().timestamp())
    }

    fn twap_price(env: Env, _token: Address, _lookback_secs: u64) -> (i128, u64) {
        (1, env.ledger().timestamp())
    }
}

#[test]
fn deposit_settles_yield_from_the_prior_share_balance() {
    let (env, vault, _vault_id, _admin, underlying, _input, user) = setup();
    StellarAssetClient::new(&env, &underlying).mint(&user, &100);
    vault.deposit(&user, &100, &vault.get_nonce(&user));
    assert_yield_claimable(&vault, &user);
}

#[test]
fn withdraw_preserves_yield_accrued_before_burning_shares() {
    let (_env, vault, _vault_id, _admin, _underlying, _input, user) = setup();
    vault.withdraw(&user, &100);
    assert_yield_claimable(&vault, &user);
}

#[test]
fn emergency_withdraw_preserves_yield_accrued_before_burning_shares() {
    let (_env, vault, _vault_id, admin, _underlying, _input, user) = setup();
    vault.pause(&admin);
    vault.emergency_withdraw(&user, &100);
    vault.unpause(&admin);
    assert_yield_claimable(&vault, &user);
}

#[test]
fn inline_swap_deposit_preserves_existing_yield() {
    let (env, vault, _vault_id, admin, underlying, input, user) = setup();
    let router_id = env.register(Issue1728Router, ());
    StellarAssetClient::new(&env, &underlying).mint(&router_id, &100);
    StellarAssetClient::new(&env, &input).mint(&user, &100);
    vault.set_dex_router(&admin, &Some(router_id));
    vault.deposit_with_swap(&user, &input, &100, &1);
    assert_yield_claimable(&vault, &user);
}

#[test]
fn batch_deposit_preserves_each_recipient_yield() {
    let (env, vault, _vault_id, _admin, underlying, _input, user) = setup();
    StellarAssetClient::new(&env, &underlying).mint(&user, &100);
    vault.batch_deposit(&user, &vec![&env, (user.clone(), 100_i128)]);
    assert_yield_claimable(&vault, &user);
}

#[test]
fn batch_withdraw_preserves_yield_accrued_before_burning_shares() {
    let (env, vault, _vault_id, _admin, _underlying, _input, user) = setup();
    vault.batch_withdraw(&user, &vec![&env, 100_i128]);
    assert_yield_claimable(&vault, &user);
}

#[test]
fn batch_module_deposit_preserves_existing_yield() {
    let (env, vault, vault_id, _admin, underlying, _input, user) = setup();
    StellarAssetClient::new(&env, &underlying).mint(&user, &100);

    env.as_contract(&vault_id, || {
        crate::batch::deposit(&env, &user, vec![&env, 100_i128]).unwrap();
    });
    assert_yield_claimable(&vault, &user);
}

#[test]
fn batch_module_withdraw_preserves_existing_yield() {
    let (env, vault, vault_id, _admin, _underlying, _input, user) = setup();
    env.as_contract(&vault_id, || {
        crate::batch::withdraw(&env, &user, vec![&env, 100_i128]).unwrap();
    });
    assert_yield_claimable(&vault, &user);
}

#[test]
fn swap_module_deposit_preserves_existing_yield() {
    let (env, vault, vault_id, _admin, underlying, input, user) = setup();
    let oracle_id = env.register(Issue1728Oracle, ());
    let router_id = env.register(Issue1728Router, ());
    StellarAssetClient::new(&env, &underlying).mint(&router_id, &100);
    StellarAssetClient::new(&env, &input).mint(&user, &100);
    env.as_contract(&vault_id, || {
        crate::storage::set_swap_router(&env, &router_id);
        crate::storage::set_oracle_address(&env, &oracle_id);
        crate::storage::set_twap_window_secs(&env, 60);
        crate::storage::set_oracle_max_age(&env, 3_600);
        crate::storage::set_max_swap_slippage_bps(&env, 0);
        crate::storage::set_max_oracle_deviation_bps(&env, 100);
        crate::swap::deposit_with_swap(&env, &user, &input, 100, 1).unwrap();
    });
    assert_yield_claimable(&vault, &user);
}

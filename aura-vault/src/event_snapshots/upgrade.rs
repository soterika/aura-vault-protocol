//! Keep old decoders intact. Register a new fixture and matching migration
//! note when indexers must switch schemas.
use crate::{AuraVault, AuraVaultClient};
use soroban_sdk::{
    testutils::{Address as _, Events, Ledger},
    token::StellarAssetClient,
    xdr::{ContractEventBody, ContractEventV0},
    Address, Env, Vec,
};

macro_rules! schema {
    ($version:ident) => {
        mod $version;
        const MIGRATION: &str = include_str!(concat!(stringify!($version), ".md"));
        use $version as prior;
    };
}
schema!(v1);

fn last(env: &Env, id: &Address) -> ContractEventV0 {
    let events = env.events().all().filter_by_contract(id);
    let ContractEventBody::V0(body) = &events.events().last().expect("missing vault event").body;
    body.clone()
}

fn upgraded() -> (Env, AuraVaultClient<'static>, Address, Address) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_sequence_number(10_000);
    env.ledger().set_timestamp(1_700_000_000);
    // The test address generator is deterministic in a fresh environment.
    let admin = Address::generate(&env);
    let user = Address::generate(&env);
    let token = env.register_stellar_asset_contract_v2(admin.clone()).address();
    let issuer = StellarAssetClient::new(&env, &token);
    issuer.mint(&user, &12_000_000);
    issuer.mint(&admin, &1_000_000);
    let id = env.register(AuraVault, ());
    let vault = AuraVaultClient::new(&env, &id);
    vault.initialize(&admin, &token, &Vec::new(&env), &7);
    vault.set_fees(&admin, &0, &0);
    vault.deposit(&user, &2_000_000, &0);
    vault.upgrade(&env.upload(AuraVault));
    assert_eq!(env.as_contract(&id, || crate::storage::get_version(&env)), 2);
    assert_eq!(vault.balance_of(&user), 2_000_000);
    env.ledger().set_sequence_number(10_001);
    env.ledger().set_timestamp(1_700_000_005);
    (env, vault, admin, user)
}

#[test]
fn decode_after_upgrade() {
    assert!(!MIGRATION.trim().is_empty(), "missing event migration note");
    let (env, vault, admin, user) = upgraded();
    vault.deposit(&user, &10_000_000, &vault.get_nonce(&user));
    prior::deposit(&env, &last(&env, &vault.address), &user);
    vault.withdraw(&user, &3_000_000);
    prior::withdraw(&env, &last(&env, &vault.address), &user);
    vault.harvest(&admin, &1_000_000);
    prior::harvest(&env, &last(&env, &vault.address), &admin);
}

#[test]
#[should_panic(expected = "v1 deposit topic[1] expected Address")]
fn swapped_topics_are_rejected() {
    let (env, vault, _, user) = upgraded();
    vault.deposit(&user, &10_000_000, &vault.get_nonce(&user));
    let mut event = last(&env, &vault.address);
    let mut topics = event.topics.to_vec();
    topics.swap(1, 2);
    event.topics = topics.try_into().unwrap();
    prior::deposit(&env, &event, &user);
}

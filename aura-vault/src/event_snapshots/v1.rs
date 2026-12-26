use soroban_sdk::{xdr::ContractEventV0, Address, Env, Symbol, TryFromVal, Val};

fn topics(env: &Env, event: &ContractEventV0, name: &str, actor: &Address, amount: i128) {
    let t = &event.topics;
    assert_eq!(t.len(), 3, "v1 {name} topic count");
    assert_eq!(Symbol::try_from_val(env, &t[0]).unwrap(), Symbol::new(env, name));
    let address = Address::try_from_val(env, &t[1])
        .unwrap_or_else(|_| panic!("v1 {name} topic[1] expected Address, got {:?}", t[1]));
    assert_eq!(&address, actor, "v1 {name} topic[1]");
    let value = Val::try_from_val(env, &t[2]).unwrap();
    let decoded = i128::try_from_val(env, &value)
        .unwrap_or_else(|_| panic!("v1 {name} topic[2] expected i128, got {:?}", t[2]));
    assert_eq!(decoded, amount, "v1 {name} topic[2]");
}

type Settlement = (i128, i128, i128, i128, u64);

fn settlement(env: &Env, event: &ContractEventV0, name: &str) -> Settlement {
    let data = Val::try_from_val(env, &event.data).unwrap();
    Settlement::try_from_val(env, &data).unwrap_or_else(|_| {
        panic!("v1 {name} expected (i128,i128,i128,i128,u64), got {:?}", event.data)
    })
}

pub fn deposit(env: &Env, event: &ContractEventV0, user: &Address) {
    topics(env, event, "deposit", user, 10_000_000);
    assert_eq!(
        settlement(env, event, "deposit"),
        (10_000_000, 12_000_000, 12_000_000, 10_000_000, 1_700_000_005)
    );
}

pub fn withdraw(env: &Env, event: &ContractEventV0, user: &Address) {
    topics(env, event, "withdraw", user, 3_000_000);
    assert_eq!(
        settlement(env, event, "withdraw"),
        (3_000_000, 9_000_000, 9_000_000, 10_000_000, 1_700_000_005)
    );
}

pub fn harvest(env: &Env, event: &ContractEventV0, admin: &Address) {
    topics(env, event, "harvest", admin, 1_000_000);
    let data = Val::try_from_val(env, &event.data).unwrap();
    let decoded = <(i128, i128, i128)>::try_from_val(env, &data)
        .unwrap_or_else(|_| panic!("v1 harvest expected three i128 values, got {:?}", event.data));
    assert_eq!(decoded, (1_000_000, 0, 10_000_000));
}

//! Strategy helpers for AuraVault.
//!
//! # Balance invariant
//!
//!   vault_token_balance + strategy_deployed == total_deposited + total_fee_collected
//!
//! Raw `token.balance(&vault)` only covers funds held directly by the vault.
//! Funds forwarded to an active yield strategy are absent from that figure.
//! `assert_managed_balance` checks the full invariant so harvest-accrued fees
//! and strategy-deployed amounts do not trigger a false `BalanceMismatch`.
//!
//! # Liquidity
//!
//! Before any outgoing transfer the vault must confirm enough tokens are
//! available locally.  `ensure_liquidity` checks whether `amount` can be
//! satisfied from the vault's own balance; if not, it withdraws the shortfall
//! from the active strategy.

use soroban_sdk::{token, Env, IntoVal, Symbol, Val, Vec, vec};

use crate::errors::VaultError;
use crate::storage::{
    get_strategy, get_strategy_deployed, get_total_deposited, get_total_fee_collected,
    set_strategy_deployed,
};

/// Verifies the full managed-balance invariant:
///
///   vault_on_chain_balance + strategy_deployed
///       == total_deposited + total_fee_collected
///
/// Replaces every raw `token.balance(&vault) != total_deposited` guard so that
/// performance fees accrued into `total_fee_collected` and funds currently
/// deployed to a yield strategy do not cause spurious `BalanceMismatch` errors.
pub fn assert_managed_balance(env: &Env, token: &token::Client) -> Result<(), VaultError> {
    let vault = env.current_contract_address();
    let vault_balance = token.balance(&vault);
    let strategy_deployed = get_strategy_deployed(env);
    let total_deposited = get_total_deposited(env);
    let total_fees = get_total_fee_collected(env);

    let managed = vault_balance
        .checked_add(strategy_deployed)
        .ok_or(VaultError::MathOverflow)?;
    let expected = total_deposited
        .checked_add(total_fees)
        .ok_or(VaultError::MathOverflow)?;

    if managed != expected {
        env.events().publish(
            (Symbol::new(env, "suspicious"),),
            (
                Symbol::new(env, "balance_mismatch"),
                vault_balance,
                strategy_deployed,
                total_deposited,
                total_fees,
            ),
        );
        return Err(VaultError::BalanceMismatch);
    }
    Ok(())
}

/// Ensures at least `amount` tokens are available in the vault for an
/// outgoing transfer.
///
/// If the vault's current on-chain balance already covers `amount` this is a
/// no-op.  Otherwise the shortfall is pulled from the active strategy via a
/// cross-contract call to `withdraw_to_vault(shortfall: i128)`.
/// Returns `InsufficientLiquidity` when no strategy is registered or the
/// strategy's deployed balance is too small.
pub fn ensure_liquidity(env: &Env, token: &token::Client, amount: i128) -> Result<(), VaultError> {
    let vault = env.current_contract_address();
    let vault_balance = token.balance(&vault);

    if vault_balance >= amount {
        return Ok(());
    }

    let shortfall = amount
        .checked_sub(vault_balance)
        .ok_or(VaultError::MathOverflow)?;

    let strategy_addr: Address = get_strategy(env).ok_or(VaultError::InsufficientLiquidity)?;
    let deployed = get_strategy_deployed(env);

    if deployed < shortfall {
        return Err(VaultError::InsufficientLiquidity);
    }

    // Cross-contract call: strategy.withdraw_to_vault(shortfall)
    // The strategy must transfer `shortfall` tokens back to the vault.
    let args: Vec<Val> = vec![env, shortfall.into_val(env)];
    env.invoke_contract::<()>(&strategy_addr, &Symbol::new(env, "withdraw_to_vault"), args);

    let new_deployed = deployed
        .checked_sub(shortfall)
        .ok_or(VaultError::MathOverflow)?;
    set_strategy_deployed(env, new_deployed);

    Ok(())
}

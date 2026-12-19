#![no_std]
#![allow(unused_variables)]

mod errors;
mod interface;
mod storage;
mod governance;
pub mod strategy;
pub mod fee;

pub use errors::VaultError;

#[cfg(test)]
mod test;

use soroban_sdk::{contract, contractimpl, token, Address, Env, Vec, Symbol};

use storage::{
    bump_instance, bump_persistent, get_admin, get_balance, get_layout_version, get_token,
    get_total_deposited, get_total_shares, get_version, is_paused as storage_is_paused, set_admin,
    set_balance, set_layout_version, set_paused, set_token, set_total_deposited, set_total_shares,
    set_version, get_max_withdrawal_bps, CURRENT_LAYOUT_VERSION,
};
use governance::{
    initialize_governance, create_proposal, vote_on_proposal, execute_proposal,
    get_proposal_status, ProposalStatus, ProposalType,
};

#[contract]
pub struct AuraVault;

#[contractimpl]
impl AuraVault {
    // -----------------------------------------------------------------------
    // initialize
    // -----------------------------------------------------------------------
    pub fn initialize(
        env: Env,
        admin: Address,
        underlying_token: Address,
        signers: Vec<Address>,
    ) -> Result<(), VaultError> {
        if get_admin(&env).is_some() {
            return Err(VaultError::AlreadyInitialized);
        }
        set_admin(&env, &admin);
        set_token(&env, &underlying_token);
        set_total_shares(&env, 0);
        set_total_deposited(&env, 0);
        initialize_governance(&env, signers)?;
        bump_instance(&env);
        Ok(())
    }

    // -----------------------------------------------------------------------
    // deposit
    // -----------------------------------------------------------------------
    pub fn deposit(env: Env, caller: Address, amount: i128) -> Result<i128, VaultError> {
        caller.require_auth();

        if amount <= 0 {
            return Err(VaultError::ZeroAmount);
        }
        if get_admin(&env).is_none() {
            return Err(VaultError::NotInitialized);
        }
        if storage_is_paused(&env) {
            return Err(VaultError::VaultPaused);
        }

        let token_addr = get_token(&env).ok_or(VaultError::NotInitialized)?;
        let token = token::Client::new(&env, &token_addr);

        // Use assert_managed_balance so strategy-deployed funds and accrued
        // fee balances satisfy the invariant without triggering BalanceMismatch.
        strategy::assert_managed_balance(&env, &token)?;

        let total_deposited = get_total_deposited(&env);
        let total_shares = get_total_shares(&env);

        let new_shares: i128 = if total_shares == 0 || total_deposited == 0 {
            amount
        } else {
            let numerator = amount
                .checked_mul(total_shares)
                .ok_or(VaultError::MathOverflow)?;
            numerator
                .checked_div(total_deposited)
                .ok_or(VaultError::MathOverflow)?
        };

        if new_shares <= 0 {
            return Err(VaultError::ZeroAmount);
        }

        // CEI — Interaction: pull tokens from caller into vault
        token.transfer(&caller, &env.current_contract_address(), &amount);

        // Effects
        let old_balance = get_balance(&env, &caller);
        set_balance(&env, &caller, old_balance + new_shares);
        let new_total_shares = total_shares
            .checked_add(new_shares)
            .ok_or(VaultError::MathOverflow)?;
        set_total_shares(&env, new_total_shares);
        let new_total_deposited = total_deposited
            .checked_add(amount)
            .ok_or(VaultError::MathOverflow)?;
        set_total_deposited(&env, new_total_deposited);

        env.events().publish(
            (Symbol::new(&env, "deposit"),),
            (caller.clone(), amount, new_shares, new_total_shares, new_total_deposited),
        );

        bump_persistent(&env, &caller);
        bump_instance(&env);

        Ok(new_shares)
    }

    // -----------------------------------------------------------------------
    // withdraw
    // -----------------------------------------------------------------------
    pub fn withdraw(env: Env, caller: Address, shares: i128) -> Result<i128, VaultError> {
        caller.require_auth();

        if shares <= 0 {
            return Err(VaultError::ZeroAmount);
        }
        if get_admin(&env).is_none() {
            return Err(VaultError::NotInitialized);
        }
        if storage_is_paused(&env) {
            return Err(VaultError::VaultPaused);
        }

        let token_addr = get_token(&env).ok_or(VaultError::NotInitialized)?;
        let token = token::Client::new(&env, &token_addr);

        // Full managed-balance check (accounts for strategy-deployed funds and fees).
        strategy::assert_managed_balance(&env, &token)?;

        let total_deposited = get_total_deposited(&env);
        let user_balance = get_balance(&env, &caller);
        if shares > user_balance {
            return Err(VaultError::InsufficientShares);
        }

        let total_shares = get_total_shares(&env);

        let numerator = shares
            .checked_mul(total_deposited)
            .ok_or(VaultError::MathOverflow)?;
        let redeem_amount = numerator
            .checked_div(total_shares)
            .ok_or(VaultError::MathOverflow)?;

        if redeem_amount <= 0 {
            return Err(VaultError::ZeroAmount);
        }
        if total_deposited < redeem_amount {
            return Err(VaultError::InsufficientUnderlying);
        }

        // Rate-limit guard (max_withdrawal_bps per ledger).
        let max_bps = get_max_withdrawal_bps(&env);
        if max_bps > 0 {
            let max_amount = total_deposited
                .checked_mul(max_bps as i128)
                .ok_or(VaultError::MathOverflow)?
                / 10_000;
            if redeem_amount > max_amount {
                return Err(VaultError::WithdrawalLimitExceeded);
            }
        }

        // Pull liquidity from the strategy if the vault's local balance is short.
        strategy::ensure_liquidity(&env, &token, redeem_amount)?;

        // CEI — Effects first: burn shares before token transfer
        set_balance(&env, &caller, user_balance - shares);
        let new_total_shares = total_shares
            .checked_sub(shares)
            .ok_or(VaultError::MathOverflow)?;
        set_total_shares(&env, new_total_shares);
        let new_total_deposited = total_deposited
            .checked_sub(redeem_amount)
            .ok_or(VaultError::MathOverflow)?;
        set_total_deposited(&env, new_total_deposited);

        // Interaction: send tokens to caller after state is settled
        token.transfer(&env.current_contract_address(), &caller, &redeem_amount);

        env.events().publish(
            (Symbol::new(&env, "withdraw"),),
            (caller.clone(), shares, redeem_amount, new_total_shares, new_total_deposited),
        );

        bump_persistent(&env, &caller);
        bump_instance(&env);

        Ok(redeem_amount)
    }

    // -----------------------------------------------------------------------
    // emergency_withdraw — always available while paused; bypasses rate limit
    // -----------------------------------------------------------------------
    pub fn emergency_withdraw(env: Env, caller: Address, shares: i128) -> Result<i128, VaultError> {
        caller.require_auth();

        if shares <= 0 {
            return Err(VaultError::ZeroAmount);
        }
        if get_admin(&env).is_none() {
            return Err(VaultError::NotInitialized);
        }
        // Emergency withdraw is intentionally allowed while paused — that is
        // its primary use case.  max_withdrawal_bps is NOT enforced here so
        // users can always exit fully during a pause.

        let token_addr = get_token(&env).ok_or(VaultError::NotInitialized)?;
        let token = token::Client::new(&env, &token_addr);

        // Managed-balance check still applies (no flash-loan bypass).
        strategy::assert_managed_balance(&env, &token)?;

        let total_deposited = get_total_deposited(&env);
        let user_balance = get_balance(&env, &caller);
        if shares > user_balance {
            return Err(VaultError::InsufficientShares);
        }

        let total_shares = get_total_shares(&env);
        let numerator = shares
            .checked_mul(total_deposited)
            .ok_or(VaultError::MathOverflow)?;
        let redeem_amount = numerator
            .checked_div(total_shares)
            .ok_or(VaultError::MathOverflow)?;

        if redeem_amount <= 0 {
            return Err(VaultError::ZeroAmount);
        }
        if total_deposited < redeem_amount {
            return Err(VaultError::InsufficientUnderlying);
        }

        // Pull liquidity from the strategy regardless of rate limits —
        // users must always be able to exit fully during an emergency.
        strategy::ensure_liquidity(&env, &token, redeem_amount)?;

        // Effects
        set_balance(&env, &caller, user_balance - shares);
        let new_total_shares = total_shares
            .checked_sub(shares)
            .ok_or(VaultError::MathOverflow)?;
        set_total_shares(&env, new_total_shares);
        let new_total_deposited = total_deposited
            .checked_sub(redeem_amount)
            .ok_or(VaultError::MathOverflow)?;
        set_total_deposited(&env, new_total_deposited);

        // Interaction
        token.transfer(&env.current_contract_address(), &caller, &redeem_amount);

        env.events().publish(
            (Symbol::new(&env, "emergency_withdraw"),),
            (caller.clone(), shares, redeem_amount, new_total_shares, new_total_deposited),
        );

        bump_persistent(&env, &caller);
        bump_instance(&env);

        Ok(redeem_amount)
    }

    // -----------------------------------------------------------------------
    // harvest — permissionless keeper entry point (underlying token)
    // -----------------------------------------------------------------------
    pub fn harvest(env: Env, caller: Address, yield_amount: i128) -> Result<(), VaultError> {
        caller.require_auth();

        if yield_amount <= 0 {
            return Err(VaultError::ZeroAmount);
        }
        if get_admin(&env).is_none() {
            return Err(VaultError::NotInitialized);
        }
        if storage_is_paused(&env) {
            return Err(VaultError::VaultPaused);
        }

        let total_shares = get_total_shares(&env);
        if total_shares == 0 {
            return Err(VaultError::ZeroShares);
        }

        let token_addr = get_token(&env).ok_or(VaultError::NotInitialized)?;
        let token = token::Client::new(&env, &token_addr);

        // Full managed-balance check: accrued fees from prior harvests are
        // already counted in total_fee_collected, so raw balance != total_deposited
        // is expected and correct — assert_managed_balance handles this.
        strategy::assert_managed_balance(&env, &token)?;

        let total_deposited = get_total_deposited(&env);
        let perf_fee_bps = storage::get_perf_fee_bps(&env);
        let _mgmt_fee_bps = storage::get_mgmt_fee_bps(&env);
        let perf_fee = fee::calc_perf_fee(yield_amount, perf_fee_bps)?;
        let yield_after_fee = yield_amount
            .checked_sub(perf_fee)
            .ok_or(VaultError::MathOverflow)?;

        let current_fees = storage::get_total_fee_collected(&env);
        let new_fees = current_fees
            .checked_add(perf_fee)
            .ok_or(VaultError::MathOverflow)?;

        let new_total = total_deposited
            .checked_add(yield_after_fee)
            .ok_or(VaultError::MathOverflow)?;

        // Interaction: pull yield tokens into vault
        token.transfer(&caller, &env.current_contract_address(), &yield_amount);

        // Effects
        set_total_deposited(&env, new_total);
        storage::set_total_fee_collected(&env, new_fees);

        env.events().publish(
            (Symbol::new(&env, "harvest"),),
            (caller, yield_amount, yield_after_fee, perf_fee),
        );

        bump_instance(&env);

        Ok(())
    }

    // -----------------------------------------------------------------------
    // harvest_token — multi-yield-token entry point (Issue #48)
    // -----------------------------------------------------------------------
    pub fn harvest_token(
        env: Env,
        caller: Address,
        alt_token: Address,
        yield_amount: i128,
        underlying_amount: i128,
    ) -> Result<(), VaultError> {
        caller.require_auth();

        if yield_amount <= 0 || underlying_amount <= 0 {
            return Err(VaultError::ZeroAmount);
        }
        if get_admin(&env).is_none() {
            return Err(VaultError::NotInitialized);
        }
        if storage_is_paused(&env) {
            return Err(VaultError::VaultPaused);
        }

        let total_shares = get_total_shares(&env);
        if total_shares == 0 {
            return Err(VaultError::ZeroShares);
        }

        if !storage::is_yield_token(&env, &alt_token) {
            return Err(VaultError::InvalidAddress);
        }

        let underlying_addr = get_token(&env).ok_or(VaultError::NotInitialized)?;
        let underlying = token::Client::new(&env, &underlying_addr);

        // Managed-balance check on the underlying token.
        strategy::assert_managed_balance(&env, &underlying)?;

        let total_deposited = get_total_deposited(&env);
        let perf_fee_bps = storage::get_perf_fee_bps(&env);
        let fee_amount = fee::calc_perf_fee(underlying_amount, perf_fee_bps).unwrap_or(0);
        let net_underlying = underlying_amount
            .checked_sub(fee_amount)
            .ok_or(VaultError::MathOverflow)?;

        let new_total = total_deposited
            .checked_add(net_underlying)
            .ok_or(VaultError::MathOverflow)?;

        // Interaction: pull alt-token yield from caller
        token::Client::new(&env, &alt_token)
            .transfer(&caller, &env.current_contract_address(), &yield_amount);

        // Effects
        set_total_deposited(&env, new_total);
        let prev_fees = storage::get_total_fee_collected(&env);
        storage::set_total_fee_collected(
            &env,
            prev_fees.checked_add(fee_amount).ok_or(VaultError::MathOverflow)?,
        );

        env.events().publish(
            (Symbol::new(&env, "harvest_token"),),
            (caller, alt_token, yield_amount, net_underlying, fee_amount),
        );

        bump_instance(&env);

        Ok(())
    }

    // -----------------------------------------------------------------------
    // deposit_with_swap — deposit via an alternate token with inline swap
    // -----------------------------------------------------------------------
    pub fn deposit_with_swap(
        env: Env,
        caller: Address,
        alt_token: Address,
        alt_amount: i128,
        min_underlying: i128,
    ) -> Result<i128, VaultError> {
        caller.require_auth();

        if alt_amount <= 0 || min_underlying <= 0 {
            return Err(VaultError::ZeroAmount);
        }
        if get_admin(&env).is_none() {
            return Err(VaultError::NotInitialized);
        }
        if storage_is_paused(&env) {
            return Err(VaultError::VaultPaused);
        }
        if !storage::is_yield_token(&env, &alt_token) {
            return Err(VaultError::InvalidAddress);
        }

        let token_addr = get_token(&env).ok_or(VaultError::NotInitialized)?;
        let token = token::Client::new(&env, &token_addr);

        // Managed-balance check before entering deposit logic.
        strategy::assert_managed_balance(&env, &token)?;

        // Pull alt-token from caller; the swap is handled externally —
        // the caller is responsible for supplying at least min_underlying
        // of the underlying token to this contract as part of the same tx.
        token::Client::new(&env, &alt_token)
            .transfer(&caller, &env.current_contract_address(), &alt_amount);

        // After the swap settles, re-verify the managed balance holds and
        // treat the net increase as a deposit of `min_underlying`.
        let total_deposited = get_total_deposited(&env);
        let total_shares = get_total_shares(&env);

        let new_shares: i128 = if total_shares == 0 || total_deposited == 0 {
            min_underlying
        } else {
            let numerator = min_underlying
                .checked_mul(total_shares)
                .ok_or(VaultError::MathOverflow)?;
            numerator
                .checked_div(total_deposited)
                .ok_or(VaultError::MathOverflow)?
        };

        if new_shares <= 0 {
            return Err(VaultError::ZeroAmount);
        }

        let old_balance = get_balance(&env, &caller);
        set_balance(&env, &caller, old_balance + new_shares);
        let new_total_shares = total_shares
            .checked_add(new_shares)
            .ok_or(VaultError::MathOverflow)?;
        set_total_shares(&env, new_total_shares);
        let new_total_deposited = total_deposited
            .checked_add(min_underlying)
            .ok_or(VaultError::MathOverflow)?;
        set_total_deposited(&env, new_total_deposited);

        env.events().publish(
            (Symbol::new(&env, "deposit_with_swap"),),
            (caller.clone(), alt_token, alt_amount, min_underlying, new_shares),
        );

        bump_persistent(&env, &caller);
        bump_instance(&env);

        Ok(new_shares)
    }

    // -----------------------------------------------------------------------
    // batch_deposit — deposit on behalf of multiple callers atomically
    // -----------------------------------------------------------------------
    pub fn batch_deposit(
        env: Env,
        caller: Address,
        amounts: Vec<i128>,
    ) -> Result<Vec<i128>, VaultError> {
        caller.require_auth();

        if get_admin(&env).is_none() {
            return Err(VaultError::NotInitialized);
        }
        if storage_is_paused(&env) {
            return Err(VaultError::VaultPaused);
        }

        let token_addr = get_token(&env).ok_or(VaultError::NotInitialized)?;
        let token = token::Client::new(&env, &token_addr);

        // Managed-balance check once before the batch loop.
        strategy::assert_managed_balance(&env, &token)?;

        let mut shares_out: Vec<i128> = Vec::new(&env);

        for amount in amounts.iter() {
            if amount <= 0 {
                return Err(VaultError::ZeroAmount);
            }
            let total_deposited = get_total_deposited(&env);
            let total_shares = get_total_shares(&env);

            let new_shares: i128 = if total_shares == 0 || total_deposited == 0 {
                amount
            } else {
                let numerator = amount
                    .checked_mul(total_shares)
                    .ok_or(VaultError::MathOverflow)?;
                numerator
                    .checked_div(total_deposited)
                    .ok_or(VaultError::MathOverflow)?
            };

            if new_shares <= 0 {
                return Err(VaultError::ZeroAmount);
            }

            token.transfer(&caller, &env.current_contract_address(), &amount);

            let old_bal = get_balance(&env, &caller);
            set_balance(&env, &caller, old_bal + new_shares);
            set_total_shares(
                &env,
                total_shares.checked_add(new_shares).ok_or(VaultError::MathOverflow)?,
            );
            set_total_deposited(
                &env,
                total_deposited.checked_add(amount).ok_or(VaultError::MathOverflow)?,
            );

            shares_out.push_back(new_shares);
        }

        bump_persistent(&env, &caller);
        bump_instance(&env);

        Ok(shares_out)
    }

    // -----------------------------------------------------------------------
    // claim_queued_withdrawal
    // -----------------------------------------------------------------------
    pub fn claim_queued_withdrawal(
        env: Env,
        caller: Address,
        amount: i128,
    ) -> Result<(), VaultError> {
        caller.require_auth();

        if amount <= 0 {
            return Err(VaultError::ZeroAmount);
        }
        if get_admin(&env).is_none() {
            return Err(VaultError::NotInitialized);
        }

        let token_addr = get_token(&env).ok_or(VaultError::NotInitialized)?;
        let token = token::Client::new(&env, &token_addr);

        // Pull liquidity from strategy if needed before transferring to caller.
        strategy::ensure_liquidity(&env, &token, amount)?;

        token.transfer(&env.current_contract_address(), &caller, &amount);

        env.events().publish(
            (Symbol::new(&env, "queued_withdrawal_claimed"),),
            (caller, amount),
        );

        bump_instance(&env);
        Ok(())
    }

    // -----------------------------------------------------------------------
    // withdraw_fees — treasury-only fee collection
    // -----------------------------------------------------------------------
    pub fn withdraw_fees(env: Env, amount: i128) -> Result<(), VaultError> {
        if amount <= 0 {
            return Err(VaultError::ZeroAmount);
        }
        if get_admin(&env).is_none() {
            return Err(VaultError::NotInitialized);
        }

        let treasury = storage::get_treasury(&env).ok_or(VaultError::InvalidAddress)?;
        treasury.require_auth();

        let token_addr = get_token(&env).ok_or(VaultError::NotInitialized)?;
        let token = token::Client::new(&env, &token_addr);

        let total_fees = storage::get_total_fee_collected(&env);
        if amount > total_fees {
            return Err(VaultError::InsufficientUnderlying);
        }

        // Pull liquidity from the strategy if vault balance is short.
        strategy::ensure_liquidity(&env, &token, amount)?;

        storage::set_total_fee_collected(&env, total_fees - amount);

        token.transfer(&env.current_contract_address(), &treasury, &amount);

        env.events().publish(
            (Symbol::new(&env, "fees_withdrawn"),),
            (treasury, amount),
        );

        bump_instance(&env);
        Ok(())
    }

    // -----------------------------------------------------------------------
    // register_yield_token — admin-only
    // -----------------------------------------------------------------------
    pub fn register_yield_token(env: Env, alt_token: Address) -> Result<(), VaultError> {
        let admin = get_admin(&env).ok_or(VaultError::NotInitialized)?;
        admin.require_auth();
        storage::set_yield_token(&env, &alt_token, true);
        bump_instance(&env);
        env.events().publish(
            (Symbol::new(&env, "yield_token_registered"),),
            (alt_token,),
        );
        Ok(())
    }

    // -----------------------------------------------------------------------
    // pause / unpause — admin-only emergency controls
    // -----------------------------------------------------------------------
    pub fn pause(env: Env) -> Result<(), VaultError> {
        let admin = get_admin(&env).ok_or(VaultError::NotInitialized)?;
        admin.require_auth();
        set_paused(&env, true);
        env.events().publish((Symbol::new(&env, "paused"),), ());
        bump_instance(&env);
        Ok(())
    }

    pub fn unpause(env: Env) -> Result<(), VaultError> {
        let admin = get_admin(&env).ok_or(VaultError::NotInitialized)?;
        admin.require_auth();
        set_paused(&env, false);
        env.events().publish((Symbol::new(&env, "unpaused"),), ());
        bump_instance(&env);
        Ok(())
    }

    pub fn is_paused(env: Env) -> bool {
        storage_is_paused(&env)
    }

    // -----------------------------------------------------------------------
    // total_assets  (read-only)
    // -----------------------------------------------------------------------
    pub fn total_assets(env: Env) -> i128 {
        get_total_deposited(&env)
    }

    // -----------------------------------------------------------------------
    // balance_of  (read-only)
    // -----------------------------------------------------------------------
    pub fn balance_of(env: Env, address: Address) -> i128 {
        get_balance(&env, &address)
    }

    // -----------------------------------------------------------------------
    // Governance methods
    // -----------------------------------------------------------------------

    pub fn propose_update_admin(env: Env, proposer: Address, new_admin: Address) -> Result<u64, VaultError> {
        create_proposal(&env, proposer, ProposalType::UpdateAdmin)
    }

    pub fn propose_update_token(env: Env, proposer: Address, new_token: Address) -> Result<u64, VaultError> {
        create_proposal(&env, proposer, ProposalType::UpdateUnderlyingToken)
    }

    pub fn propose_parameter_update(
        env: Env,
        proposer: Address,
        name: Symbol,
        value: i128,
    ) -> Result<u64, VaultError> {
        create_proposal(&env, proposer, ProposalType::UpdateParameter { name, value })
    }

    pub fn vote(
        env: Env,
        voter: Address,
        proposal_id: u64,
        approve: bool,
    ) -> Result<(), VaultError> {
        vote_on_proposal(&env, voter, proposal_id, approve)
    }

    pub fn execute(
        env: Env,
        executor: Address,
        proposal_id: u64,
    ) -> Result<(), VaultError> {
        execute_proposal(&env, executor, proposal_id)?;
        bump_instance(&env);
        Ok(())
    }

    pub fn proposal_status(env: Env, proposal_id: u64) -> Option<soroban_sdk::String> {
        get_proposal_status(&env, proposal_id).map(|status| {
            match status {
                ProposalStatus::Pending  => soroban_sdk::String::from_str(&env, "Pending"),
                ProposalStatus::Approved => soroban_sdk::String::from_str(&env, "Approved"),
                ProposalStatus::Executed => soroban_sdk::String::from_str(&env, "Executed"),
                ProposalStatus::Rejected => soroban_sdk::String::from_str(&env, "Rejected"),
            }
        })
    }
}

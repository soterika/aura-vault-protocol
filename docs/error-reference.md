# Error Code Reference — Aura Vault Protocol

This document lists every error the Aura Vault contract can return, explains what it means, why it happens, and how to resolve it.

> **Programmatic lookup:** A machine-readable version of this data is available at [`/docs/error-codes.json`](./error-codes.json).

---

## Quick Reference Table

### VaultError (codes 1–44)

| Code | Name | Summary |
|------|------|---------|
| 1 | `NotInitialized` | The vault has not been set up yet |
| 2 | `AlreadyInitialized` | The vault was already set up |
| 3 | `InsufficientShares` | You are trying to withdraw more shares than you hold |
| 4 | `InsufficientUnderlying` | The vault does not have enough tokens to pay you |
| 5 | `ZeroAmount` | You passed a zero or negative amount |
| 6 | `MathOverflow` | Your number is too large to process safely |
| 7 | `InvalidAddress` | The address or token is not permitted |
| 8 | `ZeroShares` | Harvest was called when no one has deposited |
| 9 | `UpgradeUnauthorized` | Only the admin can perform this action |
| 10 | `StorageLayoutMismatch` | The upgrade target has an incompatible storage layout |
| 11 | `VaultPaused` | The vault is temporarily halted by the admin |
| 12 | `BalanceMismatch` | A flash-loan or balance manipulation was detected |
| 13 | `TimelockNotExpired` | Governance timelock has not elapsed yet |
| 14 | `NotApproved` | Address not on KYC allowlist, or proposal lacks signatures |
| 15 | `AlreadyVoted` | This signer already voted on this proposal |
| 16 | `TvlCapExceeded` | Deposit would exceed the TVL cap |
| 17 | `YieldTooSmall` | Yield rounds to zero per share |
| 18 | `DistributionAccuracyError` | Yield rounding error exceeds the 0.01% guard |
| 19 | `InvalidNonce` | Deposit nonce does not match — replay protection |
| 20 | `WithdrawalQueued` | Withdrawal queued; claim after unbonding |
| 21 | `QueueEntryNotFound` | Queue entry not found or already claimed |
| 22 | `QueueUnbondingPending` | Queue entry is still unbonding |
| 23 | `InvalidWithdrawalFee` | Withdrawal fee exceeds 5% maximum |
| 24 | `TransferFailed` | Token transfer delivered fewer tokens than expected |
| 25 | `OraclePriceZero` | Oracle returned a zero price |
| 26 | `OraclePriceTooHigh` | Oracle price exceeds the sanity cap |
| 27 | `OraclePriceStale` | Oracle price is older than max_age_secs |
| 28 | `NotWhitelisted` | Caller is not on the deposit whitelist |
| 29 | `BelowMinDeposit` | Deposit is below the configured minimum |
| 30 | `Reentrancy` | Reentrant call detected and blocked |
| 31 | `NoPendingAdmin` | No admin transfer is currently pending |
| 32 | `PendingAdminExpired` | Pending admin transfer has expired |
| 33 | `Unauthorized` | Caller does not hold the required role |
| 34 | `CircuitBreakerTripped` | Share price moved beyond the circuit breaker limit |
| 35 | `NotASigner` | Caller is not a registered governance signer |
| 36 | `OperationNotFound` | Multi-sig operation does not exist |
| 37 | `OperationAlreadyExecuted` | Operation was already executed |
| 38 | `OperationExpired` | Operation expired before execution |
| 39 | `OperationAlreadySigned` | Signer already signed this operation |
| 40 | `ThresholdNotMet` | Signature threshold has not been met |
| 41 | `InvalidThreshold` | Threshold value is invalid for the signer set |
| 42 | `DexSlippageExceeded` | DEX swap output below the required minimum |
| 43 | `DexNotConfigured` | No DEX router has been configured |
| 44 | `WithdrawalLimitExceeded` | Withdrawal exceeds the per-ledger rate limit |

### FactoryError (codes 1–8)

| Code | Name | Summary |
|------|------|---------|
| 1 | `NotInitialized` | Factory has not been initialized |
| 2 | `AlreadyInitialized` | Factory was already initialized |
| 3 | `Unauthorized` | Caller is not the factory admin |
| 4 | `TokenNotWhitelisted` | Token is not approved for vault deployment |
| 5 | `DeploymentFeeTooLow` | Deployment fee sent is below the required amount |
| 6 | `InvalidFeeAmount` | Negative fee amount provided to set_deployment_fee |
| 7 | `InvalidPage` | Pagination arguments out of range |
| 8 | `VaultAlreadyRegistered` | Vault address already in the factory registry |

### MigrationError (codes 1–7)

| Code | Name | Summary |
|------|------|---------|
| 1 | `NotInitialized` | Migrator has not been initialized |
| 2 | `AlreadyInitialized` | Migrator was already initialized |
| 3 | `Expired` | The 30-day migration window has closed |
| 4 | `ZeroShares` | user_shares must be greater than zero |
| 5 | `SlippageExceeded` | Output fell below the caller's minimum |
| 6 | `MathOverflow` | Arithmetic overflow in slippage comparison |
| 7 | `InvalidAddress` | old_vault and new_vault are the same address |

---

## Detailed Error Entries

---

### Error 1 — `NotInitialized`

**What it means**

The vault contract has been deployed but `initialize` has never been called. No operations are possible until the vault is set up with an admin address, an underlying token, and governance signers.

**Common triggers**

- Calling `deposit`, `withdraw`, or `harvest` against a freshly deployed contract before initialization.
- Pointing your client at the wrong contract address (e.g., a staging deployment instead of mainnet).
- The `initialize` transaction was submitted but failed silently and was never retried.

**How to resolve**

1. Confirm you are using the correct contract ID in your configuration.
2. Check on-chain state: `stellar contract invoke --id <CONTRACT_ID> -- is_paused` — if this also fails with `NotInitialized`, the vault definitely needs to be set up.
3. If you are the deployer, call `initialize` with the admin address, underlying token contract ID, and at least one governance signer.
4. If you are a user, contact the protocol admin — the vault is not yet ready for use.

**Related docs:** [Getting Started](/docs/getting-started.md) · [Deployment Guide](/docs/DEPLOYMENT.md)

---

### Error 2 — `AlreadyInitialized`

**What it means**

`initialize` was called on a vault that has already been set up. This is a one-time operation and cannot be repeated.

**Common triggers**

- Running an initialization script twice by mistake.
- A deployment automation tool that does not check existing state before calling `initialize`.
- Attempting to re-initialize after an upgrade (upgrades do not require re-initialization).

**How to resolve**

1. This is almost always a scripting bug. Add a guard to your deployment scripts: check whether `total_assets()` or `balance_of()` returns without error before calling `initialize`.
2. If you need to change the admin or token address, use the governance proposal functions (`propose_update_admin`, `propose_update_token`) rather than reinitializing.
3. If you are testing, deploy a fresh contract instance instead of reusing an existing one.

---

### Error 3 — `InsufficientShares`

**What it means**

You tried to withdraw more shares than your account currently holds. The vault checks your share balance before processing any withdrawal.

**Common triggers**

- Typing the wrong number of shares — for example, entering a raw token amount instead of a share count.
- Your shares were already redeemed in a previous transaction that you did not track.
- Multiple automated calls racing to withdraw the same balance.
- Querying the wrong address for share balance.

**How to resolve**

1. Call `balance_of(<your_address>)` to confirm your current share balance.
2. Make sure you are not confusing shares with underlying tokens. Shares and underlying amounts are related by the exchange rate (`total_assets / total_shares`), but they are not equal unless no yield has ever been harvested.
3. If you have an automated system, add a `balance_of` check before each withdrawal call to prevent over-withdrawal.
4. Check your transaction history to see if a prior withdrawal already consumed those shares.

**Related docs:** [Integration Guide](/docs/integration-rust.md#withdraw)

---

### Error 4 — `InsufficientUnderlying`

**What it means**

The vault does not hold enough underlying tokens to pay out the amount your shares entitle you to. This should be extremely rare under normal operation, as the vault tracks `total_deposited` in sync with its actual token balance.

**Common triggers**

- The underlying token contract suffered a separate bug or exploit that drained vault funds.
- A misconfigured fee withdrawal removed more tokens than intended.
- `total_deposited` state drifted from actual balance due to a contract bug (in which case `BalanceMismatch (12)` would typically fire first).

**How to resolve**

1. This error is a red flag. Check `total_assets()` and compare it with the actual on-chain token balance by querying the SEP-41 token contract directly.
2. If amounts diverge significantly, do not interact with the vault and alert the protocol admin immediately.
3. If amounts are close (within rounding), this may be a temporary state — try again in a few ledgers.
4. Monitor the `suspicious` event emitted alongside `BalanceMismatch` for evidence of an active attack.

**Related docs:** [Security](/SECURITY.md) · [Incident Response](/INCIDENT_RESPONSE.md)

---

### Error 5 — `ZeroAmount`

**What it means**

You passed a zero or negative value to a function that requires a positive amount. This also fires when your deposit is so small that the share formula rounds down to zero shares.

**Common triggers**

- Submitting a form without filling in the amount field (the UI should prevent this, but contract-level validation is the last line of defense).
- Passing `0` as `amount` to `deposit`, or `0` as `shares` to `withdraw`, or `0` as `yield_amount` to `harvest`.
- Depositing a very small amount of tokens when the vault already has a large `total_assets` balance, causing the share calculation to floor to zero.

**How to resolve**

1. Ensure your amount is strictly positive.
2. If your deposit amount is small relative to vault size, try a larger amount. The minimum viable deposit equals `ceil(total_assets / total_shares)` underlying tokens to guarantee at least 1 share.
3. For UI integrations, validate input on the client side before submitting the transaction to avoid wasting gas fees.

---

### Error 6 — `MathOverflow`

**What it means**

An intermediate arithmetic value during the share or fee calculation exceeded the maximum representable `i128` value (2¹²⁷ − 1, approximately 1.7 × 10³⁸). The contract uses `checked_mul` and `checked_div` throughout to detect this safely.

**Common triggers**

- Passing an astronomically large `amount` or `yield_amount` value.
- Very large `total_assets` combined with a large new deposit — the intermediate product `amount × total_shares` overflows before division.
- A programming error in an automated bot that passes raw floating-point values instead of properly scaled integers.

**How to resolve**

1. Use `i128`-safe arithmetic throughout your client. All amounts are in the smallest indivisible unit of the underlying token (analogous to stroops for XLM).
2. If you are building a keeper bot or integration, cap amounts at a reasonable maximum (e.g., `i64::MAX`) to stay well within safe range.
3. The contract uses 7-decimal-place precision. Amounts exceeding ~10²⁴ (one quadrillion tokens with 9 decimal places) are practically unreachable in normal operation.

---

### Error 7 — `InvalidAddress`

**What it means**

An address argument failed validation, or a fee parameter was out of the permitted range. Currently used as a combined sentinel for invalid addresses and out-of-range fee values.

**Common triggers**

- Passing `perf_fee_bps > 2000` (more than 20%) to `set_fees`.
- Passing `mgmt_fee_bps > 100` (more than 1% annually) to `set_fees`.
- Passing a whitelisted yield-token address that has not been registered by the admin.
- Future: malformed Stellar address strings (currently caught at the SDK layer before reaching the contract).

**How to resolve**

1. For fee parameters: ensure `perf_fee_bps` is between 0 and 2000 and `mgmt_fee_bps` is between 0 and 100.
2. For yield token operations: verify the alternate yield token address has been whitelisted by the admin via `register_yield_token`.
3. Validate all address strings against the Stellar address format before passing them to the contract.

---

### Error 8 — `ZeroShares`

**What it means**

`harvest` (or `harvest_token`) was called when no vault shares exist — i.e., no one has ever deposited into the vault (or everyone has withdrawn). There is no valid way to distribute yield when the depositor pool is empty.

**Common triggers**

- An automated keeper bot calling `harvest` before any deposits have been made.
- All depositors withdrew and the keeper continued calling `harvest` without checking share count first.
- Harvesting against a newly deployed and initialized vault that has not yet received its first deposit.

**How to resolve**

1. Check `total_assets()` before calling `harvest`. If it returns 0, there are no depositors.
2. In your keeper bot, add a guard: only call `harvest` when `total_assets() > 0`.
3. Wait for at least one depositor to fund the vault before setting up automated yield harvesting.

**Related docs:** [Keeper Guide](/docs/keeper-guide.md)

---

### Error 9 — `UpgradeUnauthorized`

**What it means**

A non-admin address tried to call `upgrade`. Contract Wasm upgrades are restricted exclusively to the configured admin address.

**Common triggers**

- Calling `upgrade` with a user keypair instead of the admin keypair.
- The admin key has been rotated via a governance proposal and the old key is still being used.
- A governance proposal to update the admin completed successfully but the upgrade scripts were not updated to use the new admin key.

**How to resolve**

1. Confirm which address is the current admin by checking the governance proposal history or the contract's instance storage.
2. Sign the `upgrade` transaction with the admin keypair.
3. If admin access has been lost, follow the governance process to propose a new admin through the multi-sig signers.

**Related docs:** [Governance Guide](/GOVERNANCE.md)

---

### Error 10 — `StorageLayoutMismatch`

**What it means**

The new Wasm being uploaded during an upgrade has a different `CURRENT_LAYOUT_VERSION` constant than what is recorded on-chain. This prevents silent state corruption when a migration script is required before upgrading.

**Common triggers**

- Deploying a contract version that adds or changes storage keys without first running the appropriate data migration.
- Building the new Wasm from a branch that bumped `CURRENT_LAYOUT_VERSION` but deploying it without reading the migration guide.
- Accidentally uploading the wrong `.wasm` file.

**How to resolve**

1. Check the `CURRENT_LAYOUT_VERSION` constant in `aura-vault/src/storage.rs` for both the current on-chain version (stored at `DataKey::LayoutVersion`) and the new Wasm you are uploading.
2. Follow the migration checklist in the release notes for the version you are upgrading to.
3. If no migration is needed and the version bump was unintentional, rebuild the contract from the correct source revision.

**Related docs:** [Deployment Guide](/docs/DEPLOYMENT.md)

---

### Error 11 — `VaultPaused`

**What it means**

The admin has activated the emergency pause. All state-changing operations (`deposit`, `withdraw`, `harvest`) are blocked until the admin calls `unpause`. Read-only queries (`total_assets`, `balance_of`, `is_paused`) continue to work.

**Common triggers**

- The admin detected suspicious activity and manually paused to prevent further damage.
- Scheduled maintenance requiring vault operations to be halted temporarily.
- An automated circuit breaker triggered the pause.

**How to resolve**

1. Call `is_paused()` to confirm the vault is actually paused (rather than having a different error).
2. Your funds are safe — the vault is in a read-only protective state, not compromised.
3. Monitor the protocol's official communication channels for an announcement about when operations will resume.
4. If you are the admin, call `unpause` once the issue has been resolved.

**Related docs:** [Operations Runbook](/docs/OPERATIONS_RUNBOOK.md) · [Incident Response](/INCIDENT_RESPONSE.md)

---

### Error 12 — `BalanceMismatch`

**What it means**

The vault's recorded `total_deposited` state does not match the actual on-chain token balance at the start of a mutating operation. This is the flash-loan guard. Whenever a discrepancy is detected, the contract emits a `suspicious` event and rejects the transaction.

**Common triggers**

- A flash-loan attack attempting to inflate or deflate the vault's apparent balance.
- A direct transfer of underlying tokens to the vault address outside of the normal `deposit` flow (tokens sent without calling `deposit` will cause a discrepancy).
- A bug in a wrapper contract or strategy that interacts with vault token accounts incorrectly.
- Extremely rare: a race condition between two simultaneous transactions that both pass pre-checks but interfere on execution (Soroban's atomic ledger model makes this effectively impossible in practice).

**How to resolve**

1. **If you are a regular user:** This error is almost never caused by normal user activity. Retry your transaction. If it persists, the vault may be under active attack — stop interacting with it and check the protocol's status page.
2. **If you are a developer or integration:** Never send underlying tokens directly to the vault contract address. Always use the `deposit` function, which is the only legitimate way to increase vault balance.
3. **If you are the admin:** Check the `suspicious` event data, which includes both the observed balance and the expected `total_deposited`. A persistent mismatch is grounds for pausing the vault and conducting a security audit.

**Related docs:** [Security](/SECURITY.md) · [Incident Response](/INCIDENT_RESPONSE.md)

---

### Error 13 — `TimelockNotExpired`

**What it means**

A governance proposal cannot be executed because the mandatory 24-hour waiting period after approval has not yet elapsed.

**How to resolve**

Wait for the timelock period to expire, then retry `execute(proposal_id)`.

---

### Error 14 — `NotApproved`

**What it means**

Either a deposit was attempted by an address not on the KYC allowlist (when allowlist mode is enabled), or a governance proposal has not reached its required signature threshold.

**How to resolve**

Obtain allowlist approval or collect more governance signatures, as applicable.

---

### Error 15 — `AlreadyVoted`

**What it means**

This governance signer has already cast a vote on the proposal in question.

**How to resolve**

Each signer may only vote once per proposal. No further action is needed if the vote was already recorded.

---

### Error 16 — `TvlCapExceeded`

**What it means**

The deposit would push the vault's total assets above the configured TVL cap.

**How to resolve**

Deposit a smaller amount, or wait for other users to withdraw. Admins can raise or remove the cap with `set_tvl_cap`.

---

### Error 17 — `YieldTooSmall`

**What it means**

The yield amount is so small that it rounds to zero when distributed per share.

**How to resolve**

Accumulate more yield before distributing, or wait for the vault to grow in share count.

---

### Error 18 — `DistributionAccuracyError`

**What it means**

After computing the per-share yield increment, the re-derived total distributed amount differs from the net yield by more than 0.01%.

**How to resolve**

Adjust the yield amount slightly or contact the vault admin if it persists.

---

### Error 19 — `InvalidNonce`

**What it means**

The nonce passed to `deposit()` does not match the per-address replay-protection counter stored on-chain. This guard prevents a signed deposit transaction from being submitted more than once.

**Common triggers**

- Nonce not fetched with `get_nonce(caller)` before submitting the deposit.
- Stale nonce cached from a previous session.
- Two concurrent deposits from the same address racing each other.

**How to resolve**

Fetch the current nonce with `get_nonce(address)` immediately before building the deposit transaction and pass the returned value.

---

### Error 20 — `WithdrawalQueued`

**What it means**

The withdrawal amount meets or exceeds the configured queue threshold, so shares are burned but tokens are held pending an unbonding period.

**How to resolve**

Wait for the unbonding period to elapse, then call `claim_queued_withdrawal(entry_id)` using the entry ID from the `withdraw_queued` event.

---

### Error 21 — `QueueEntryNotFound`

**What it means**

The withdrawal queue entry referenced by the given ID does not exist or has already been processed.

**How to resolve**

Verify the `entry_id` from the `withdraw_queued` event. Check whether the entry was already claimed with `get_withdrawal_entry(entry_id)`.

---

### Error 22 — `QueueUnbondingPending`

**What it means**

The queue entry exists but the unbonding period has not yet elapsed.

**How to resolve**

Wait until the `claimable_after` timestamp from the `withdraw_queued` event has passed, then retry `claim_queued_withdrawal`.

---

### Error 23 — `InvalidWithdrawalFee`

**What it means**

The withdrawal fee passed to `set_withdrawal_fee()` exceeds the allowed maximum of 500 bps (5%).

**How to resolve**

Keep the withdrawal fee at or below 500 bps.

---

### Error 24 — `TransferFailed`

**What it means**

A token transfer did not deliver the expected number of tokens (post-transfer balance assertion failed). This catches fee-on-transfer or deflationary tokens.

**How to resolve**

Only use standard SEP-41 tokens without hidden transfer taxes. Contact the protocol admin if this error appears with a standard token.

---

### Error 25 — `OraclePriceZero`

**What it means**

The oracle feed returned a price of zero, indicating a dead or misconfigured feed.

**How to resolve**

Check the oracle feed status and contact the protocol admin to update the oracle configuration.

---

### Error 26 — `OraclePriceTooHigh`

**What it means**

The oracle price exceeds the sanity cap (`ORACLE_PRICE_SANITY_CAP = 1e24`), indicating a possible manipulation attempt or badly misconfigured feed.

**How to resolve**

Investigate the oracle feed for anomalies. Do not interact with the vault until the feed is verified.

---

### Error 27 — `OraclePriceStale`

**What it means**

The oracle price's `updated_at` timestamp is older than the configured `max_age_secs`.

**How to resolve**

Wait for the oracle keeper to update the price feed, or contact the oracle operator.

---

### Error 28 — `NotWhitelisted`

**What it means**

Whitelist-only mode is enabled and the caller's address has not been approved for deposits.

**How to resolve**

Contact the vault admin to be added to the whitelist via `add_to_whitelist`, or check whether whitelist mode is enabled with `is_whitelisted()`.

---

### Error 29 — `BelowMinDeposit`

**What it means**

The deposit amount is below the admin-configured minimum deposit threshold.

**How to resolve**

Call `min_deposit()` to get the current minimum and deposit at least that amount.

---

### Error 30 — `Reentrancy`

**What it means**

An explicit reentrancy guard detected and blocked a reentrant call. The guard is set at the start of every mutating function and cleared on exit.

**Common triggers**

- A cross-contract callback attempting to re-enter `deposit`, `withdraw`, or `harvest` during execution.
- A malicious contract designing a reentrancy attack.

**How to resolve**

Do not design contracts that re-enter AuraVault during a callback. This guard is defence-in-depth and should never fire under legitimate usage.

**Related docs:** [§21 Reentrancy Protection](/docs/smart-contract-api.md#21-reentrancy-protection-defence-in-depth)

---

### Error 31 — `NoPendingAdmin`

**What it means**

`accept_admin()` or `cancel_admin()` was called when no two-step admin transfer is in progress.

**How to resolve**

Call `propose_admin(admin, new_admin)` first to initiate the transfer.

---

### Error 32 — `PendingAdminExpired`

**What it means**

The pending admin transfer expired before the new admin called `accept_admin()`.

**How to resolve**

Call `propose_admin()` again to restart the two-step transfer.

---

### Error 33 — `Unauthorized`

**What it means**

The caller does not hold the required role mask for this operation (e.g., `ROLE_KEEPER` for strategy harvest, `ROLE_GUARDIAN` for emergency functions).

**How to resolve**

Contact the vault admin to grant the required role with `grant_role`, or verify you are using the correct keypair.

---

### Error 34 — `CircuitBreakerTripped`

**What it means**

A harvest caused the share price to move beyond the configured `price_movement_limit`, triggering the circuit breaker.

**Common triggers**

- An abnormally large harvest inflating the share price beyond the allowed percentage.
- A price movement limit set too conservatively.

**How to resolve**

Investigate the cause of the large price movement. The admin can adjust `set_price_movement_limit()` or manually `pause()`/`unpause()`.

---

### Error 35 — `NotASigner`

**What it means**

The caller is not a registered governance signatory and cannot create proposals or cast votes.

**How to resolve**

Only addresses registered in the governance signer list at `initialize()` time can propose or vote.

---

### Error 36 — `OperationNotFound`

**What it means**

The multi-sig operation (proposal) referenced by the given ID does not exist.

**How to resolve**

Verify the `proposal_id` from the original proposal creation response.

---

### Error 37 — `OperationAlreadyExecuted`

**What it means**

`execute()` was called on a proposal that has already been executed.

**How to resolve**

Check `proposal_status(proposal_id)` — if it returns `"Executed"`, no further action is needed.

---

### Error 38 — `OperationExpired`

**What it means**

The governance operation expired before `execute()` was called.

**How to resolve**

Create a new proposal, collect approvals again, and execute within the valid window.

---

### Error 39 — `OperationAlreadySigned`

**What it means**

This signer has already signed (voted on) the multi-sig operation.

**How to resolve**

Each signer may only vote once per proposal.

---

### Error 40 — `ThresholdNotMet`

**What it means**

`execute()` was called before enough signers approved the proposal to meet the threshold.

**How to resolve**

Collect more approvals from governance signers before executing.

---

### Error 41 — `InvalidThreshold`

**What it means**

The proposed signer threshold is invalid — either zero, or higher than the total number of registered signers.

**How to resolve**

Ensure the threshold is between 1 and the total number of signers.

---

### Error 42 — `DexSlippageExceeded`

**What it means**

`deposit_with_swap` received fewer underlying tokens from the DEX router than the computed minimum acceptable amount.

**How to resolve**

Increase slippage tolerance by reducing `min_shares`, or retry during lower volatility.

---

### Error 43 — `DexNotConfigured`

**What it means**

`deposit_with_swap` was called but no DEX router address has been configured by the admin.

**How to resolve**

Contact the vault admin to configure a DEX router with `set_dex_router()`.

---

### Error 44 — `WithdrawalLimitExceeded`

**What it means**

The withdrawal would push the per-ledger total withdrawals above the configured rate limit (expressed in basis points of `total_deposited`).

**How to resolve**

Split the withdrawal across multiple ledgers, or contact the admin to review the rate limit configuration (`set_max_withdrawal_bps`).

---

## FactoryError Codes

These errors are returned by `AuraFactory` (`aura-factory/src/lib.rs`).

### FactoryError 1 — `NotInitialized`

Factory has not been initialized. Call `initialize(admin, deployment_fee)` first.

### FactoryError 2 — `AlreadyInitialized`

`initialize()` was called more than once on this factory instance.

### FactoryError 3 — `Unauthorized`

Caller is not the factory admin. Use the factory admin keypair for administrative operations.

### FactoryError 4 — `TokenNotWhitelisted`

The underlying token supplied to `deploy_vault` has not been approved. Call `whitelist_token(admin, token, true)` first.

### FactoryError 5 — `DeploymentFeeTooLow`

The XLM fee attached to the `deploy_vault` call is below the required amount. Check `get_deployment_fee()`.

### FactoryError 6 — `InvalidFeeAmount`

A negative fee amount was passed to `set_deployment_fee`. Pass `0` for free deployments or a positive integer.

### FactoryError 7 — `InvalidPage`

Pagination arguments are out of range. `page_size` must be ≥ 1. Past-the-end pages return an empty list.

### FactoryError 8 — `VaultAlreadyRegistered`

The vault address being registered is already in the factory registry. Each vault can only be registered once.

---

## MigrationError Codes

These errors are returned by `VaultMigrator` (`aura-migration/src/lib.rs`).

### MigrationError 1 — `NotInitialized`

`migrate()` was called before `initialize()`. Call `initialize(old_vault, new_vault, expiry_timestamp)` first.

### MigrationError 2 — `AlreadyInitialized`

`initialize()` was called more than once on this migrator instance.

### MigrationError 3 — `Expired`

The 30-day migration window has closed (`current_timestamp > expiry_timestamp`). Deploy a new `VaultMigrator` with a fresh window.

### MigrationError 4 — `ZeroShares`

`user_shares` passed to `migrate()` is zero or negative. Provide a positive share count.

### MigrationError 5 — `SlippageExceeded`

Either the underlying tokens redeemed from the old vault fell below `min_underlying_out`, or the new vault shares were below `min_new_shares_out`. Widen slippage tolerance or migrate a smaller quantity.

### MigrationError 6 — `MathOverflow`

Arithmetic overflow in the slippage comparison. Migrate a smaller share quantity.

### MigrationError 7 — `InvalidAddress`

`old_vault` and `new_vault` supplied to `initialize()` are identical. Supply two distinct vault contract addresses.

Import the [error-codes.json](./error-codes.json) file in any environment that supports JSON parsing.

```javascript
// JavaScript / Node.js
import errors from './error-codes.json' assert { type: 'json' };
const info = errors.find(e => e.code === 11);
console.log(info.name);        // "VaultPaused"
console.log(info.description); // "The vault is paused..."
```

```python
# Python
import json
with open('docs/error-codes.json') as f:
    errors = {e['code']: e for e in json.load(f)}
print(errors[11]['resolution'])
```

```rust
// Rust — match on the VaultError discriminant returned in the contract result
// VaultError is defined in aura-vault/src/errors.rs
use aura_vault::VaultError;
match result {
    Err(VaultError::VaultPaused) => println!("vault is paused (code 11)"),
    Err(e) => println!("error: {:?}", e),
    Ok(_) => {}
}
```

---

## See Also

- [Rust Integration Guide](/docs/integration-rust.md) — typed error enum and mapping helper
- [Smart Contract API](/docs/smart-contract-api.md) — full on-chain ABI reference
- [Keeper Guide](/docs/keeper-guide.md) — keeper-specific errors and best practices
- [Security Policy](/SECURITY.md) — responsible disclosure and audit history

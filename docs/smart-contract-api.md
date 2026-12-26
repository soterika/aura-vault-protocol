# Smart Contract API Reference

This document covers every public function of the `AuraVault` Soroban contract: signatures, parameter descriptions, return types, possible errors, and example invocations using the Stellar CLI.

All token amounts are expressed in **stroops** (the smallest indivisible unit). For a token with 7 decimal places (e.g., XLM, USDC on Stellar), 1 token = 10,000,000 stroops.

---

## Table of Contents

1. [Error Codes](#1-error-codes)
2. [initialize](#2-initialize)
3. [deposit](#3-deposit)
4. [withdraw](#4-withdraw)
5. [harvest](#5-harvest)
6. [harvest_token](#6-harvest_token)
7. [register_yield_token](#7-register_yield_token)
8. [pause](#8-pause)
9. [unpause](#9-unpause)
10. [is_paused](#10-is_paused)
11. [set_fees](#11-set_fees)
12. [set_treasury](#12-set_treasury)
13. [withdraw_fees](#13-withdraw_fees)
14. [total_fees_collected](#14-total_fees_collected)
15. [total_assets](#15-total_assets)
    - [Share accounting views](#151-share-accounting-views)
16. [balance_of](#16-balance_of)
17. [upgrade](#17-upgrade)
18. [Governance Functions](#18-governance-functions)
    - [propose_update_admin](#181-propose_update_admin)
    - [propose_update_token](#182-propose_update_token)
    - [propose_parameter_update](#183-propose_parameter_update)
    - [vote](#184-vote)
    - [execute](#185-execute)
    - [proposal_status](#186-proposal_status)
19. [Events Reference](#19-events-reference)
20. [Storage Layout](#20-storage-layout)
21. [Reentrancy Protection](#21-reentrancy-protection-defence-in-depth)
22. [Additional Public Methods and ABI Status](#22-additional-public-methods-and-abi-status)

---

## 1. Error Codes

All mutating functions return `Result<_, VaultError>`. The following error codes can be returned:

| Code | Variant | Description |
|---|---|---|
| 1 | `NotInitialized` | Vault has not been initialized yet |
| 2 | `AlreadyInitialized` | `initialize` was called more than once |
| 3 | `InsufficientShares` | Caller's share balance is less than the requested withdrawal amount |
| 4 | `InsufficientUnderlying` | Vault's token balance cannot cover the redemption |
| 5 | `ZeroAmount` | Input is zero, negative, or computed shares/tokens round to zero |
| 6 | `MathOverflow` | Integer overflow during share/token arithmetic |
| 7 | `InvalidAddress` | Address is not in the governance signers list, or token is not whitelisted |
| 8 | `ZeroShares` | `harvest` called when `total_shares == 0` (nobody has deposited yet) |
| 9 | `UpgradeUnauthorized` | Caller is not the stored admin |
| 10 | `StorageLayoutMismatch` | On-chain layout version does not match `CURRENT_LAYOUT_VERSION` |
| 11 | `VaultPaused` | Mutating operation called while the vault is paused |
| 12 | `BalanceMismatch` | Flash loan guard: actual token balance ≠ `total_deposited` |
| 13 | `TimelockNotExpired` | Governance timelock has not elapsed |
| 14 | `NotApproved` | Proposal has not reached required signature threshold, or address not on KYC allowlist |
| 15 | `AlreadyVoted` | Signer already voted on this proposal |
| 16 | `TvlCapExceeded` | Deposit would exceed the configured TVL cap |
| 17 | `YieldTooSmall` | Yield rounds to zero per share — accumulate more before distributing |
| 18 | `DistributionAccuracyError` | Rounding error exceeds 0.01% accuracy threshold |
| 19 | `InvalidNonce` | Supplied nonce does not match per-address replay-protection counter |
| 20 | `WithdrawalQueued` | Withdrawal queued; call `claim_queued_withdrawal` after unbonding |
| 21 | `QueueEntryNotFound` | Queue entry does not exist or was already claimed |
| 22 | `QueueUnbondingPending` | Queue entry is still within the unbonding period |
| 23 | `InvalidWithdrawalFee` | Withdrawal fee exceeds the 5% maximum |
| 24 | `TransferFailed` | Token transfer amount assertion failed (fee-on-transfer guard) |
| 25 | `OraclePriceZero` | Oracle returned a zero price |
| 26 | `OraclePriceTooHigh` | Oracle price exceeds sanity cap (possible manipulation) |
| 27 | `OraclePriceStale` | Oracle price is older than the configured `max_age_secs` |
| 28 | `NotWhitelisted` | Deposit attempted by an address not on the whitelist |
| 29 | `BelowMinDeposit` | Deposit amount is below the configured minimum |
| 30 | `Reentrancy` | Reentrant call detected and blocked by the reentrancy guard |
| 31 | `NoPendingAdmin` | No admin transfer is currently pending |
| 32 | `PendingAdminExpired` | Pending admin transfer expired before acceptance |
| 33 | `Unauthorized` | Caller does not hold the required role |
| 34 | `CircuitBreakerTripped` | Share price moved more than the configured limit |
| 35 | `NotASigner` | Caller is not a registered governance signer |
| 36 | `OperationNotFound` | Multi-sig operation does not exist |
| 37 | `OperationAlreadyExecuted` | Multi-sig operation was already executed |
| 38 | `OperationExpired` | Multi-sig operation expired before execution |
| 39 | `OperationAlreadySigned` | Signer already signed this operation |
| 40 | `ThresholdNotMet` | Operation signature threshold has not been met |
| 41 | `InvalidThreshold` | Provided signer threshold is invalid for the current signer set |
| 42 | `DexSlippageExceeded` | DEX swap output is below the required minimum |
| 43 | `DexNotConfigured` | No DEX router has been configured by the admin |
| 44 | `WithdrawalLimitExceeded` | Withdrawal exceeds the per-ledger rate limit |

---

## 2. initialize

One-time setup. Stores the admin address, underlying token address, initial version metadata, governance signers, and share decimal precision. Reverts if called more than once.

### Signature

```rust
fn initialize(
    env: Env,
    admin: Address,
    underlying_token: Address,
    signers: Vec<Address>,
    decimals: u32,
) -> Result<(), VaultError>
```

### Parameters

| Parameter | Type | Description |
|---|---|---|
| `admin` | `Address` | The privileged account that can pause, set fees, upgrade, and manage the vault |
| `underlying_token` | `Address` | The SEP-41-compatible token contract address that the vault holds |
| `signers` | `Vec<Address>` | List of multi-sig governance signers; 3-of-N approval required for governance proposals |
| `decimals` | `u32` | Number of decimal places for vault shares (pass `0` to default to `7`) |

### Returns

`Ok(())` on success.

### Errors

| Error | Condition |
|---|---|
| `AlreadyInitialized` | `initialize` has already been called |

### Side effects

- Sets `admin`, `underlying_token`, `total_shares = 0`, `total_deposited = 0`, `version = 1`, `layout_version = 1`, `decimals`
- Grants `ROLE_ADMIN` to `admin`
- Initializes governance signer list
- Bumps instance TTL (30-day lifetime)

### Example

```bash
stellar contract invoke \
  --id CONTRACT_ID \
  --source admin-keypair \
  --network testnet \
  -- initialize \
  --admin GADMIN_ADDRESS \
  --underlying_token GTOKEN_ADDRESS \
  --signers '["GSIGNER1","GSIGNER2","GSIGNER3"]' \
  --decimals 7
```

---

## 3. deposit

Transfer underlying tokens into the vault and receive vault shares proportional to the deposit. Requires caller authorization and a valid per-address replay-protection nonce.

### Signature

```rust
fn deposit(
    env: Env,
    caller: Address,
    amount: i128,
    nonce: u64,
) -> Result<i128, VaultError>
```

### Parameters

| Parameter | Type | Description |
|---|---|---|
| `caller` | `Address` | The depositing account; must authorize this transaction |
| `amount` | `i128` | Amount of underlying tokens to deposit, in stroops (must be > 0) |
| `nonce` | `u64` | Per-address replay-protection counter. Must equal `get_nonce(caller)`. Incremented on success. |

### Returns

`Ok(new_shares)` — the number of vault shares minted to the caller.

### Share formula

```
// First deposit (or when vault is empty):
new_shares = amount

// Subsequent deposits:
new_shares = floor(amount × total_shares / total_assets)
```

### Getting the nonce

Before calling `deposit`, fetch the current nonce for your address:

```bash
stellar contract invoke \
  --id CONTRACT_ID \
  --network testnet \
  -- get_nonce \
  --address GDEPOSITOR_ADDRESS
```

### Errors

| Error | Condition |
|---|---|
| `ZeroAmount` | `amount ≤ 0`, or computed shares round to 0 |
| `NotInitialized` | Vault not yet initialized |
| `VaultPaused` | Vault is paused |
| `BalanceMismatch` | Flash loan guard triggered |
| `MathOverflow` | Arithmetic overflow in share computation |
| `InvalidNonce` | `nonce` does not match `get_nonce(caller)` |
| `BelowMinDeposit` | Amount is below the configured minimum deposit |
| `TvlCapExceeded` | Deposit would push total assets above the TVL cap |
| `NotWhitelisted` | Caller is not on the deposit whitelist (when whitelist mode is enabled) |
| `NotApproved` | Caller is not on the KYC allowlist (when allowlist mode is enabled) |

### Events emitted

```
topics: ("deposit", caller: Address, amount: i128)
data:   (new_shares: i128, new_total_shares: i128, new_total_deposited: i128, share_price: i128, timestamp: u64)
```

### Example

```bash
stellar contract invoke \
  --id CONTRACT_ID \
  --source depositor-keypair \
  --network testnet \
  -- deposit \
  --caller GDEPOSITOR_ADDRESS \
  --amount 1000000000 \
  --nonce 0
```

The above deposits 100 tokens (1,000,000,000 stroops for a 7-decimal token) using nonce `0` (first deposit for this address).

---

## 4. withdraw

Burn vault shares and redeem the proportional amount of underlying tokens. Requires caller authorization.

### Signature

```rust
fn withdraw(
    env: Env,
    caller: Address,
    shares: i128,
) -> Result<i128, VaultError>
```

### Parameters

| Parameter | Type | Description |
|---|---|---|
| `caller` | `Address` | The withdrawing account; must authorize this transaction |
| `shares` | `i128` | Number of vault shares to burn (must be > 0 and ≤ caller's share balance) |

### Returns

`Ok(redeem_amount)` — the number of underlying token stroops transferred to the caller on the instant path. Returns `Err(WithdrawalQueued)` and an entry ID when the amount meets the queue threshold.

### Redeem formula

```
redeem_amount = floor(shares × total_assets / total_shares)
```

### Errors

| Error | Condition |
|---|---|
| `ZeroAmount` | `shares ≤ 0`, or computed redeem amount rounds to 0 |
| `NotInitialized` | Vault not yet initialized |
| `VaultPaused` | Vault is paused |
| `BalanceMismatch` | Flash loan guard triggered |
| `InsufficientShares` | `shares > caller's balance` |
| `InsufficientUnderlying` | Vault balance cannot cover `redeem_amount` |
| `MathOverflow` | Arithmetic overflow in redemption computation |
| `WithdrawalQueued` | Redemption meets the queue threshold; call `claim_queued_withdrawal` after unbonding |
| `WithdrawalLimitExceeded` | Withdrawal exceeds the per-ledger rate limit |

### Events emitted

```
topics: ("withdraw", caller: Address, shares: i128)
data:   (redeem_amount: i128, new_total_shares: i128, new_total_deposited: i128, share_price: i128, timestamp: u64)
```

### Example

```bash
stellar contract invoke \
  --id CONTRACT_ID \
  --source depositor-keypair \
  --network testnet \
  -- withdraw \
  --caller GDEPOSITOR_ADDRESS \
  --shares 500000000
```

---

## 5. harvest

Keeper entry point. Injects underlying yield and applies the configured performance fee. Net yield is tracked for the balance invariant immediately, then becomes visible to share pricing linearly over the configured vesting period (default seven days / 120,960 ledgers). `total_assets` and deposit/withdraw pricing include only the vested portion. A new harvest restarts the schedule for the still-unvested remainder plus the new net yield.

### Signature

```rust
fn harvest(
    env: Env,
    caller: Address,
    yield_amount: i128,
) -> Result<(), VaultError>
```

### Parameters

| Parameter | Type | Description |
|---|---|---|
| `caller` | `Address` | The keeper account injecting yield; must authorize and hold sufficient tokens |
| `yield_amount` | `i128` | Amount of underlying tokens to inject as yield, in stroops (must be > 0) |

### Returns

`Ok(())` on success.

### Fee deduction

```
fee_amount   = floor(yield_amount × perf_fee_bps / 10000)
yield_net    = yield_amount - fee_amount
tracked_assets += yield_net
visible_assets += vested portion of yield_net over the vesting period
fees_collected += fee_amount
```

Default `perf_fee_bps` = 1000 (10%).

### Errors

| Error | Condition |
|---|---|
| `ZeroAmount` | `yield_amount ≤ 0` |
| `NotInitialized` | Vault not yet initialized |
| `VaultPaused` | Vault is paused |
| `ZeroShares` | `total_shares == 0` (no depositors yet) |
| `BalanceMismatch` | Flash loan guard triggered |
| `MathOverflow` | Arithmetic overflow |

The admin can change the duration with `set_yield_vesting_period`; a zero
duration is rejected. `get_yield_vesting_period` returns the current value.

### Events emitted

```
topics: ("harvest", caller: Address, yield_amount: i128)
data:   (yield_net: i128, fee_amount: i128, new_total_assets: i128)
```

### Example

```bash
stellar contract invoke \
  --id CONTRACT_ID \
  --source keeper-keypair \
  --network testnet \
  -- harvest \
  --caller GKEEPER_ADDRESS \
  --yield_amount 10000000
```

---

## 6. harvest_token

Permissionless keeper entry point for whitelisted alternative yield tokens. The keeper provides an alt-token yield amount and the vault's admin-provided equivalent value in the underlying token. Requires caller authorization.

### Signature

```rust
fn harvest_token(
    env: Env,
    caller: Address,
    alt_token: Address,
    yield_amount: i128,
    underlying_amount: i128,
) -> Result<(), VaultError>
```

### Parameters

| Parameter | Type | Description |
|---|---|---|
| `caller` | `Address` | Keeper account; must authorize |
| `alt_token` | `Address` | Address of the alternative yield token (must be whitelisted via `register_yield_token`) |
| `yield_amount` | `i128` | Amount of the alt token to transfer from caller to vault, in that token's stroops |
| `underlying_amount` | `i128` | Equivalent value in underlying token stroops; used for exchange rate calculation |

### Returns

`Ok(())` on success.

### Errors

| Error | Condition |
|---|---|
| `ZeroAmount` | Either `yield_amount ≤ 0` or `underlying_amount ≤ 0` |
| `NotInitialized` | Vault not yet initialized |
| `VaultPaused` | Vault is paused |
| `ZeroShares` | `total_shares == 0` |
| `InvalidAddress` | `alt_token` is not whitelisted |
| `BalanceMismatch` | Flash loan guard on underlying token triggered |
| `MathOverflow` | Arithmetic overflow |

### Events emitted

```
topics: ("harvest_token", caller: Address, alt_token: Address)
data:   (yield_amount: i128, net_underlying: i128, fee_amount: i128)
```

### Example

```bash
stellar contract invoke \
  --id CONTRACT_ID \
  --source keeper-keypair \
  --network testnet \
  -- harvest_token \
  --caller GKEEPER_ADDRESS \
  --alt_token GALT_TOKEN_ADDRESS \
  --yield_amount 5000000 \
  --underlying_amount 4800000
```

---

## 7. register_yield_token

Admin-only. Whitelist an alternative yield token so it can be used with `harvest_token`. Requires admin authorization.

### Signature

```rust
fn register_yield_token(
    env: Env,
    alt_token: Address,
) -> Result<(), VaultError>
```

### Parameters

| Parameter | Type | Description |
|---|---|---|
| `alt_token` | `Address` | Token contract address to whitelist |

### Returns

`Ok(())` on success.

### Errors

| Error | Condition |
|---|---|
| `NotInitialized` | Vault not yet initialized |
| `UpgradeUnauthorized` | Caller is not the stored admin |

### Events emitted

```
topics: ("yield_token_registered",)
data:   (alt_token: Address,)
```

### Example

```bash
stellar contract invoke \
  --id CONTRACT_ID \
  --source admin-keypair \
  --network testnet \
  -- register_yield_token \
  --alt_token GALT_TOKEN_ADDRESS
```

---

## 8. pause

Admin-only emergency control. Blocks all mutating operations (`deposit`, `withdraw`, `harvest`). Requires admin authorization.

### Signature

```rust
fn pause(
    env: Env,
    admin: Address,
) -> Result<(), VaultError>
```

### Parameters

| Parameter | Type | Description |
|---|---|---|
| `admin` | `Address` | Must match the stored admin address; must authorize this transaction |

### Returns

`Ok(())` on success.

### Errors

| Error | Condition |
|---|---|
| `NotInitialized` | Vault not yet initialized |
| `UpgradeUnauthorized` | `admin` does not match stored admin |

### Events emitted

```
topics: ("paused",)
data:   ()
```

### Example

```bash
stellar contract invoke \
  --id CONTRACT_ID \
  --source admin-keypair \
  --network testnet \
  -- pause \
  --admin GADMIN_ADDRESS
```

---

## 9. unpause

Admin-only. Resumes operations after a pause. Requires admin authorization.

### Signature

```rust
fn unpause(
    env: Env,
    admin: Address,
) -> Result<(), VaultError>
```

### Parameters

| Parameter | Type | Description |
|---|---|---|
| `admin` | `Address` | Must match the stored admin address; must authorize this transaction |

### Returns

`Ok(())` on success.

### Errors

| Error | Condition |
|---|---|
| `NotInitialized` | Vault not yet initialized |
| `UpgradeUnauthorized` | `admin` does not match stored admin |

### Events emitted

```
topics: ("unpaused",)
data:   ()
```

### Example

```bash
stellar contract invoke \
  --id CONTRACT_ID \
  --source admin-keypair \
  --network testnet \
  -- unpause \
  --admin GADMIN_ADDRESS
```

---

## 10. is_paused

Read-only. Returns the current pause state.

### Signature

```rust
fn is_paused(env: Env) -> bool
```

### Returns

`true` if the vault is currently paused, `false` otherwise.

### Errors

None. This is a pure read-only call.

### Example

```bash
stellar contract invoke \
  --id CONTRACT_ID \
  --network testnet \
  -- is_paused
```

---

## 11. set_fees

Admin-only. Update the performance fee and management fee rates. Requires admin authorization.

### Signature

```rust
fn set_fees(
    env: Env,
    admin: Address,
    perf_fee_bps: u32,
    mgmt_fee_bps: u32,
) -> Result<(), VaultError>
```

### Parameters

| Parameter | Type | Description |
|---|---|---|
| `admin` | `Address` | Must match the stored admin address; must authorize |
| `perf_fee_bps` | `u32` | Performance fee in basis points. Default: 1000 (= 10%). Applied to each harvest. |
| `mgmt_fee_bps` | `u32` | Management fee in basis points. Default: 0. Reserved for future time-based fee logic. |

**Basis points:** 100 bps = 1%. Valid range is 0–10000 (0%–100%). Setting above 10000 will result in fee amounts exceeding yield, which is invalid — ensure sensible values.

### Returns

`Ok(())` on success.

### Errors

| Error | Condition |
|---|---|
| `NotInitialized` | Vault not yet initialized |
| `UpgradeUnauthorized` | `admin` does not match stored admin |

### Example

```bash
# Set performance fee to 5% (500 bps), management fee to 0
stellar contract invoke \
  --id CONTRACT_ID \
  --source admin-keypair \
  --network testnet \
  -- set_fees \
  --admin GADMIN_ADDRESS \
  --perf_fee_bps 500 \
  --mgmt_fee_bps 0
```

---

## 12. set_treasury

Admin-only. Set the treasury address where fees are transferred when `withdraw_fees` is called. Requires admin authorization.

### Signature

```rust
fn set_treasury(
    env: Env,
    admin: Address,
    treasury: Address,
) -> Result<(), VaultError>
```

### Parameters

| Parameter | Type | Description |
|---|---|---|
| `admin` | `Address` | Must match the stored admin address; must authorize |
| `treasury` | `Address` | The Stellar address that will receive accumulated fees |

### Returns

`Ok(())` on success.

### Errors

| Error | Condition |
|---|---|
| `NotInitialized` | Vault not yet initialized |
| `UpgradeUnauthorized` | `admin` does not match stored admin |

### Example

```bash
stellar contract invoke \
  --id CONTRACT_ID \
  --source admin-keypair \
  --network testnet \
  -- set_treasury \
  --admin GADMIN_ADDRESS \
  --treasury GTREASURY_ADDRESS
```

---

## 13. withdraw_fees

Admin-only. Transfer all accumulated fees from the vault to the treasury address. Requires admin authorization.

### Signature

```rust
fn withdraw_fees(
    env: Env,
    admin: Address,
) -> Result<i128, VaultError>
```

### Parameters

| Parameter | Type | Description |
|---|---|---|
| `admin` | `Address` | Must match the stored admin address; must authorize |

### Returns

`Ok(fees_transferred)` — the amount of underlying token stroops sent to the treasury. Returns `0` if there are no fees accumulated.

### Errors

| Error | Condition |
|---|---|
| `NotInitialized` | Vault not initialized, or treasury address not set |
| `UpgradeUnauthorized` | `admin` does not match stored admin |

### Events emitted

```
topics: ("fees_withdrawn", admin: Address)
data:   (fees: i128, treasury: Address)
```

### Example

```bash
stellar contract invoke \
  --id CONTRACT_ID \
  --source admin-keypair \
  --network testnet \
  -- withdraw_fees \
  --admin GADMIN_ADDRESS
```

---

## 14. total_fees_collected

Read-only. Returns the total accumulated (unwithdrawn) performance fees held in the vault.

### Signature

```rust
fn total_fees_collected(env: Env) -> i128
```

### Returns

Total accumulated fees in underlying token stroops.

### Example

```bash
stellar contract invoke \
  --id CONTRACT_ID \
  --network testnet \
  -- total_fees_collected
```

---

## 15. total_assets

Read-only. Returns underlying assets used for share pricing: deposits plus vested yield, minus withdrawals. Harvested yield is included linearly over its configured ledger period.

### Signature

```rust
fn total_assets(env: Env) -> i128
```

### Returns

Vested underlying asset value in stroops. Internal tracked token balance can be higher while harvested yield is unvested; mutating calls still compare the actual token balance with that internal tracked balance.

### Example

```bash
stellar contract invoke \
  --id CONTRACT_ID \
  --network testnet \
  -- total_assets
```

---

## 15.1 Share accounting views

These read-only functions expose the vault's current asset-to-share ratio for
integrators. Calculations round down, matching the vault's deposit and
withdrawal accounting. On an empty vault, `preview_deposit` and
`convert_to_shares` use a 1:1 ratio; a withdrawal preview on an empty vault
returns 0.

### Signatures

```rust
fn preview_deposit(env: Env, assets: i128) -> Result<i128, VaultError>
fn preview_withdraw(env: Env, shares: i128) -> Result<i128, VaultError>
fn convert_to_shares(env: Env, assets: i128) -> Result<i128, VaultError>
fn convert_to_assets(env: Env, shares: i128) -> Result<i128, VaultError>
fn max_deposit(env: Env, caller: Address) -> i128
fn max_withdraw(env: Env, caller: Address) -> Result<i128, VaultError>
```

`preview_deposit` and `convert_to_shares` return the shares represented by an
asset amount. `preview_withdraw` and `convert_to_assets` return the underlying
asset value of a share amount. Negative amounts return `ZeroAmount`; checked
arithmetic failures return `MathOverflow`. Conversion functions use the same
current accounting ratio as their corresponding previews.

`max_deposit` reports the largest deposit accepted for the supplied caller,
accounting for the TVL cap, minimum deposit, deposit whitelist, and pause
status. A TVL cap of 0 means there is no configured cap. It returns 0 when the
caller cannot deposit or the vault is paused. `max_withdraw` returns the
underlying asset value of the caller's shares, or 0 when the vault is
uninitialized, paused, or the caller has no shares.

These functions are read-only and do not require authorization.

### Examples

```bash
stellar contract invoke --id CONTRACT_ID --network testnet -- preview_deposit --assets 10000000
stellar contract invoke --id CONTRACT_ID --network testnet -- convert_to_assets --shares 10000000
stellar contract invoke --id CONTRACT_ID --network testnet -- max_deposit --caller GDEPOSITOR_ADDRESS
stellar contract invoke --id CONTRACT_ID --network testnet -- max_withdraw --caller GDEPOSITOR_ADDRESS
```

---

## 16. balance_of

Read-only. Returns the vault share balance for a specific address.

### Signature

```rust
fn balance_of(env: Env, address: Address) -> i128
```

### Parameters

| Parameter | Type | Description |
|---|---|---|
| `address` | `Address` | The account to query |

### Returns

Number of vault shares held by `address`. Returns 0 if no balance exists.

### Example

```bash
stellar contract invoke \
  --id CONTRACT_ID \
  --network testnet \
  -- balance_of \
  --address GDEPOSITOR_ADDRESS
```

---

## 16.1 decimals

Read-only. Returns the number of decimal places used by vault shares (e.g. 7 for Stellar standard). Set during `initialize` and immutable thereafter.

### Signature

```rust
fn decimals(env: Env) -> u32
```

### Returns

Vault share precision as `u32` (e.g. `7`).

### Example

```bash
stellar contract invoke \
  --id CONTRACT_ID \
  --network testnet \
  -- decimals
```

---

## 17. upgrade

Admin-only. Upgrade the contract's Wasm bytecode to a new version. Requires admin authorization. Fails if the on-chain storage layout version does not match `CURRENT_LAYOUT_VERSION`.

### Signature

```rust
fn upgrade(
    env: Env,
    new_wasm_hash: BytesN<32>,
) -> Result<(), VaultError>
```

### Parameters

| Parameter | Type | Description |
|---|---|---|
| `new_wasm_hash` | `BytesN<32>` | The 32-byte hash of the new Wasm binary, obtained from `stellar contract upload` |

### Returns

`Ok(())` on success. The contract version counter is incremented.

### Errors

| Error | Condition |
|---|---|
| `NotInitialized` | Vault not yet initialized |
| `UpgradeUnauthorized` | Caller is not the stored admin |
| `StorageLayoutMismatch` | On-chain `layout_version` does not equal `CURRENT_LAYOUT_VERSION` (1) |

### Events emitted

```
topics: ("upgrade", admin: Address)
data:   (old_version: u32, new_version: u32)
```

### Example

```bash
# 1. Upload new Wasm
NEW_HASH=$(stellar contract upload \
  --wasm target/wasm32-unknown-unknown/release/aura_vault.wasm \
  --source admin-keypair \
  --network testnet)

# 2. Invoke upgrade
stellar contract invoke \
  --id CONTRACT_ID \
  --source admin-keypair \
  --network testnet \
  -- upgrade \
  --new_wasm_hash "$NEW_HASH"
```

---

## 18. Governance Functions

Aura Vault uses a multi-sig governance model. Changes to critical parameters (admin address, underlying token, vault parameters) require:

- A proposal created by a governance **signer**.
- **3-of-N approvals** from the signer set (`REQUIRED_SIGNATURES = 3`).
- A **24-hour timelock** (`TIMELOCK_DURATION = 86400 seconds`) after approval before execution.

### 18.1 propose_update_admin

Propose changing the vault admin. Proposer must be a governance signer.

#### Signature

```rust
fn propose_update_admin(
    env: Env,
    proposer: Address,
    new_admin: Address,
) -> Result<u64, VaultError>
```

#### Parameters

| Parameter | Type | Description |
|---|---|---|
| `proposer` | `Address` | Must be in the governance signer list; must authorize |
| `new_admin` | `Address` | The proposed new admin address |

#### Returns

`Ok(proposal_id)` — the numeric ID of the created proposal.

#### Errors

| Error | Condition |
|---|---|
| `InvalidAddress` | `proposer` is not in the signer list |

#### Example

```bash
stellar contract invoke \
  --id CONTRACT_ID \
  --source signer1-keypair \
  --network testnet \
  -- propose_update_admin \
  --proposer GSIGNER1_ADDRESS \
  --new_admin GNEW_ADMIN_ADDRESS
```

---

### 18.2 propose_update_token

Propose changing the underlying token. Proposer must be a governance signer.

#### Signature

```rust
fn propose_update_token(
    env: Env,
    proposer: Address,
    new_token: Address,
) -> Result<u64, VaultError>
```

#### Parameters

| Parameter | Type | Description |
|---|---|---|
| `proposer` | `Address` | Must be in the governance signer list; must authorize |
| `new_token` | `Address` | The proposed new underlying token contract address |

#### Returns

`Ok(proposal_id)`

#### Example

```bash
stellar contract invoke \
  --id CONTRACT_ID \
  --source signer1-keypair \
  --network testnet \
  -- propose_update_token \
  --proposer GSIGNER1_ADDRESS \
  --new_token GNEW_TOKEN_ADDRESS
```

---

### 18.3 propose_parameter_update

Propose updating a named vault parameter. Proposer must be a governance signer.

#### Signature

```rust
fn propose_parameter_update(
    env: Env,
    proposer: Address,
    name: Symbol,
    value: i128,
) -> Result<u64, VaultError>
```

#### Parameters

| Parameter | Type | Description |
|---|---|---|
| `proposer` | `Address` | Must be in the governance signer list; must authorize |
| `name` | `Symbol` | Name of the parameter to update (e.g., `"perf_fee_bps"`) |
| `value` | `i128` | Proposed new value for the parameter |

#### Returns

`Ok(proposal_id)`

#### Example

```bash
stellar contract invoke \
  --id CONTRACT_ID \
  --source signer1-keypair \
  --network testnet \
  -- propose_parameter_update \
  --proposer GSIGNER1_ADDRESS \
  --name perf_fee_bps \
  --value 500
```

---

### 18.4 vote

Cast a vote on a pending proposal. Voter must be a governance signer and must not have already voted on this proposal.

#### Signature

```rust
fn vote(
    env: Env,
    voter: Address,
    proposal_id: u64,
    approve: bool,
) -> Result<(), VaultError>
```

#### Parameters

| Parameter | Type | Description |
|---|---|---|
| `voter` | `Address` | Must be in the governance signer list; must authorize |
| `proposal_id` | `u64` | ID of the proposal to vote on |
| `approve` | `bool` | `true` to vote in favor, `false` to vote against |

#### Returns

`Ok(())`. If the proposal accumulates ≥ 3 approvals, its status changes to `Approved`.

#### Errors

| Error | Condition |
|---|---|
| `InvalidAddress` | Voter is not a signer, or has already voted |
| `NotInitialized` | Proposal ID does not exist |

#### Example

```bash
stellar contract invoke \
  --id CONTRACT_ID \
  --source signer2-keypair \
  --network testnet \
  -- vote \
  --voter GSIGNER2_ADDRESS \
  --proposal_id 1 \
  --approve true
```

---

### 18.5 execute

Execute an approved proposal after the timelock has expired. Any account can call execute (it is permissionless once the proposal is approved and the timelock passed).

#### Signature

```rust
fn execute(
    env: Env,
    executor: Address,
    proposal_id: u64,
) -> Result<(), VaultError>
```

#### Parameters

| Parameter | Type | Description |
|---|---|---|
| `executor` | `Address` | The account executing the proposal; must authorize |
| `proposal_id` | `u64` | ID of the approved proposal to execute |

#### Returns

`Ok(())`. Proposal status changes to `Executed`.

#### Errors

| Error | Condition |
|---|---|
| `InvalidAddress` | Proposal is not in `Approved` state, or timelock has not expired |
| `NotInitialized` | Proposal ID does not exist |

#### Example

```bash
stellar contract invoke \
  --id CONTRACT_ID \
  --source executor-keypair \
  --network testnet \
  -- execute \
  --executor GEXECUTOR_ADDRESS \
  --proposal_id 1
```

---

### 18.6 proposal_status

Read-only. Returns the current status of a proposal as a human-readable string.

#### Signature

```rust
fn proposal_status(env: Env, proposal_id: u64) -> Option<String>
```

#### Returns

One of: `"Pending"`, `"Approved"`, `"Executed"`, `"Rejected"`. Returns `None` if the proposal ID does not exist.

#### Example

```bash
stellar contract invoke \
  --id CONTRACT_ID \
  --network testnet \
  -- proposal_status \
  --proposal_id 1
```

---

## 19. Events Reference

The following table lists all events emitted by the contract with their topics and data payloads.

> **5-tuple deposit/withdraw data:** Both `deposit` and `withdraw` events carry a **5-element** data tuple including `share_price` and `timestamp` in addition to the three accounting fields. Indexers must decode five values from the data payload.

| Event name | Emitted by | Topics | Data |
|---|---|---|---|
| `deposit` | `deposit`, `deposit_with_swap`, `batch_deposit` | `("deposit", caller, amount)` | `(new_shares, new_total_shares, new_total_deposited, share_price, timestamp)` |
| `withdraw` | `withdraw`, `batch_withdraw` | `("withdraw", caller, shares)` | `(redeem_amount, new_total_shares, new_total_deposited, share_price, timestamp)` |
| `harvest` | `harvest` | `("harvest", caller, yield_amount)` | `(yield_net, fee_amount, new_total_assets)` |
| `harvest_token` | `harvest_token` | `("harvest_token", caller, alt_token)` | `(yield_amount, net_underlying, fee_amount)` |
| `yield_token_registered` | `register_yield_token` | `("yield_token_registered",)` | `(alt_token,)` |
| `paused` | `pause` | `("paused",)` | `()` |
| `unpaused` | `unpause` | `("unpaused",)` | `()` |
| `fees_withdrawn` | `withdraw_fees` | `("fees_withdrawn", admin)` | `(fees, treasury)` |
| `upgrade` | `upgrade` | `("upgrade", admin)` | `(old_version, new_version)` |
| `suspicious` | `deposit`/`withdraw`/`harvest` | `("suspicious",)` | `("balance_mismatch", actual_balance, tracked_deposited)` |
| `share_price_snapshot` | `harvest` | `("share_price_snapshot", caller)` | `(share_price, total_assets, total_shares, timestamp)` |
| `fee_collected` | `harvest`, `harvest_token` | `("fee_collected", admin)` | `(fee_amount, treasury)` |
| `emergency_withdrawal` | `emergency_withdraw` | `("emergency_withdrawal", caller)` | `(shares_burned, tokens_out, timestamp)` |
| `withdraw_queued` | `withdraw` | `("withdraw_queued", caller)` | `(entry_id, shares, claimable_after)` |
| `withdrawal_claimed` | `claim_queued_withdrawal` | `("withdrawal_claimed", caller)` | `(entry_id, tokens_out)` |
| `deposit_with_swap` | `deposit_with_swap` (swap module) | `("deposit_with_swap", caller, token_in)` | `(amount_in, actual_out, shares, input_price, output_price)` |
| `batch_deposit_completed` | `batch_deposit` | `("batch_deposit_completed", caller)` | `(total_amount, recipient_count)` |
| `batch_withdraw` | `batch_withdraw` (batch module) | `("batch_withdraw", caller)` | `(shares_vec, redeemed_vec, total_burned, total_redeemed, new_total_shares, new_total_assets)` |
| `vault_deployed` | `AuraFactory::deploy_vault` | `("vault_deployed",)` | `(caller, vault, underlying_token)` |
| `migrated` | `VaultMigrator::migrate` | `("migrated", user)` | `(user_shares_burned, underlying_out, new_shares_minted, old_vault, new_vault)` |

Topics are indexed on-chain for efficient filtering by event name, caller, or amount. Data fields are contextual payloads included in the event body.

---

## 20. Storage Layout

| Key | Storage type | Type | Description |
|---|---|---|---|
| `Admin` | Instance | `Address` | Vault admin |
| `UnderlyingToken` | Instance | `Address` | Underlying token contract |
| `TotalShares` | Instance | `i128` | Outstanding shares |
| `TotalDeposited` | Instance | `i128` | Net tracked underlying tokens |
| `Version` | Instance | `u32` | Contract version counter (incremented on upgrade) |
| `LayoutVersion` | Instance | `u32` | Storage layout version (must equal `CURRENT_LAYOUT_VERSION = 1`) |
| `Paused` | Instance | `bool` | Emergency pause flag |
| `Treasury` | Instance | `Address` | Fee destination |
| `PerfFeeBps` | Instance | `u32` | Performance fee rate (default: 1000) |
| `MgmtFeeBps` | Instance | `u32` | Management fee rate (default: 0) |
| `TotalFeeCollected` | Instance | `i128` | Accumulated unwithdrawn fees |
| `LastMgmtFeeTime` | Instance | `u64` | Last management fee timestamp (reserved) |
| `YieldToken(addr)` | Instance | `bool` | Yield token whitelist |
| `Balance(addr)` | Persistent | `i128` | Per-user share balance |
| `Decimals` | Instance | `u32` | Number of decimal places used by vault shares (immutable; default: 7) |
| `ReentrancyGuard` | Instance | `bool` | Transient lock preventing reentrant contract calls (cleared on exit) |

**TTL constants:**  
- Instance and persistent storage: 30-day bump amount (517,200 ledgers), 7-day threshold (120,960 ledgers).
- Every mutating call bumps the instance TTL. `deposit` and `withdraw` also bump the caller's persistent balance entry.

---

## 21. Reentrancy Protection (Defence-in-Depth)

Although Soroban's single-invocation execution model provides strong baseline protection against classical EVM reentrancy, AuraVault implements an explicit reentrancy lock on all state-mutating functions for **defence-in-depth**:

1. On entry, `DataKey::ReentrancyGuard` is checked; if `true`, call reverts with `VaultError::Reentrancy` (code 30).
2. `DataKey::ReentrancyGuard` is set to `true`.
3. The function body executes.
4. On exit (including error paths), `DataKey::ReentrancyGuard` is reset to `false`.

### Gas Overhead
The reentrancy guard adds approximately:
- **~1,850 CPU instructions** per mutating call (1 storage read + 2 instance storage writes).
- Negligible ledger footprint since `ReentrancyGuard` is stored in the already-accessed instance storage map.

---

*Issues: [#345](https://github.com/soterika/aura-vault-protocol/issues/345), [#347](https://github.com/soterika/aura-vault-protocol/issues/347), [#385](https://github.com/soterika/aura-vault-protocol/issues/385)*

---

## 22. Additional Public Methods and ABI Status

The current Rust contract exports the following methods in addition to the
core methods above. `aura-vault/src/lib.rs` is the ABI source of truth.

### Swap entrypoints

| Signature | Return type | Purpose |
|---|---|---|
| `deposit_with_swap(Env, Address, Address, i128, i128)` | `Result<i128, VaultError>` | Swap an arbitrary SEP-41 token through the configured DEX router and deposit the resulting underlying in one atomic operation. Parameters: `caller`, `input_token`, `input_amount`, `min_shares`. |
| `set_dex_router(Env, Address, Address)` | `Result<(), VaultError>` | Admin sets the DEX router contract address used by `deposit_with_swap`. |

### SEP-41 share token entrypoints

| Signature | Return type | Purpose |
|---|---|---|
| `transfer(Env, Address, Address, i128)` | `Result<(), VaultError>` | Transfer vault shares from `from` to `to`; settles accrued yield before moving ownership. |
| `approve(Env, Address, Address, i128, u32)` | `Result<(), VaultError>` | Approve a spender to transfer shares on behalf of the caller. |
| `allowance(Env, Address, Address)` | `i128` | Return the approved share allowance for `(owner, spender)`. |
| `transfer_from(Env, Address, Address, Address, i128)` | `Result<(), VaultError>` | Transfer shares using a previously approved allowance. |

### Batch entrypoints

| Signature | Return type | Purpose |
|---|---|---|
| `batch_deposit(Env, Address, Vec<(Address, i128)>)` | `Result<Vec<i128>, VaultError>` | Deposit tokens on behalf of up to 50 recipients in a single transaction. Caller transfers the total sum; shares are minted per recipient. Emits a per-recipient `deposit` event and a summary `batch_deposit_completed` event. |
| `batch_withdraw(Env, Address, Vec<i128>)` | `Result<Vec<i128>, VaultError>` | Burn multiple share amounts for a single caller in one call (batch module). Max 20 entries per call. |

### Emergency withdrawal entrypoint

| Signature | Return type | Purpose |
|---|---|---|
| `emergency_withdraw(Env, Address)` | `Result<i128, VaultError>` | Allows a depositor to withdraw all their shares during an emergency pause, bypassing normal queue logic. Only available when the vault is paused. |

### Strategy harvest entrypoints

| Signature | Return type | Purpose |
|---|---|---|
| `strategy_harvest(Env, Address)` | `Result<i128, VaultError>` | Trigger a harvest from the configured yield strategy contract (e.g., lending protocol). Returns net yield credited to the vault. Keeper-permissioned. |
| `set_strategy(Env, Address, Address)` | `Result<(), VaultError>` | Admin sets the external yield strategy contract address. |
| `get_strategy(Env)` | `Option<Address>` | Return the configured strategy address, or `None`. |

### Withdrawal queue and fee configuration

| Signature | Return type | Purpose |
|---|---|---|
| `set_withdrawal_queue_threshold(Env, Address, i128)` | `Result<(), VaultError>` | Admin configures the minimum queued withdrawal amount. |
| `set_withdrawal_unbonding_secs(Env, Address, u64)` | `Result<(), VaultError>` | Admin configures queue unbonding duration. |
| `set_withdrawal_fee(Env, Address, u32)` | `Result<(), VaultError>` | Admin sets fee bps; values above 500 fail. |
| `get_withdrawal_queue_threshold(Env)` / `get_withdrawal_unbonding_secs(Env)` / `get_withdrawal_fee_bps(Env)` | `i128` / `u64` / `u32` | Read withdrawal queue and fee configuration. |
| `claim_queued_withdrawal(Env, Address, u64)` | `Result<i128, VaultError>` | Claim a mature queued withdrawal; fails if missing or still unbonding. |
| `get_withdrawal_entry(Env, u64)` | `Option<WithdrawalEntry>` | Read a queued withdrawal entry. |

### Yield distribution

| Signature | Return type | Purpose |
|---|---|---|
| `distribute_yield(Env, Address, i128)` / `collect_yield(Env, Address, i128)` | `Result<(), VaultError>` | Distribute underlying yield; `collect_yield` is an alias. |
| `distribute_yield_token(Env, Address, Address, i128, i128)` | `Result<(), VaultError>` | Distribute a whitelisted alternative token against an underlying value. |
| `preview_distribution(Env, i128)` | `Result<(i128, i128, i128, bool), VaultError>` | Preview net yield, fee, per-share increment, and representability. |
| `collect_pending_yield(Env, Address)` / `pending_yield(Env, Address)` | `Result<i128, VaultError>` / `i128` | Collect or read a user's accrued yield. |
| `distribution_epoch(Env)` | `u64` | Read the distribution counter. |

### Admin transfer (two-step)

| Signature | Return type | Purpose |
|---|---|---|
| `pending_admin(Env)` / `propose_admin(Env, Address, Address)` / `accept_admin(Env, Address)` / `cancel_admin(Env, Address)` | `Option<Address>` / `Result<(), VaultError>` | Inspect and execute two-step admin transfer. |

### Role-based access control

| Signature | Return type | Purpose |
|---|---|---|
| `get_roles(Env, Address)` / `has_role_query(Env, Address, u32)` | `u32` / `bool` | Read an address's roles. |
| `grant_role(Env, Address, u32, Address)` / `revoke_role(Env, Address, u32, Address)` | `Result<(), VaultError>` | Admin changes an address's role mask. |

### TVL and harvest configuration

| Signature | Return type | Purpose |
|---|---|---|
| `set_tvl_cap(Env, Address, i128)` / `get_tvl_cap(Env)` | `Result<(), VaultError>` / `i128` | Configure/read the TVL cap; zero disables the cap. |
| `set_harvest_cooldown(Env, Address, u64)` / `reset_harvest_cooldown(Env, Address)` / `last_harvest_time(Env)` | `Result<(), VaultError>` / `u64` | Configure and inspect harvest cooldown state. |
| `set_yield_vesting_period(Env, Address, u32)` / `get_yield_vesting_period(Env)` | `Result<(), VaultError>` / `u32` | Configure/read linear yield vesting in ledgers; default is 120,960 (seven days). |
| `set_price_movement_limit(Env, Address, u32)` / `get_price_movement_limit(Env)` | `Result<(), VaultError>` / `u32` | Configure/read the share-price circuit breaker. |

### Whitelist and deposit controls

| Signature | Return type | Purpose |
|---|---|---|
| `enable_whitelist(Env, Address)` / `disable_whitelist(Env, Address)` | `Result<(), VaultError>` | Toggle whitelist-only deposits. |
| `add_to_whitelist(Env, Address, Address)` / `remove_from_whitelist(Env, Address, Address)` / `is_whitelisted(Env, Address)` | `Result<(), VaultError>` / `bool` | Manage and read depositor whitelist status. |
| `set_min_deposit(Env, Address, i128)` / `min_deposit(Env)` | `Result<(), VaultError>` / `i128` | Configure/read the minimum deposit. |
| `get_nonce(Env, Address)` | `u64` | Read the current replay-protection nonce for an address. Must be passed as `nonce` in `deposit`. |

### Metadata and utilities

| Signature | Return type | Purpose |
|---|---|---|
| `name(Env)` / `symbol(Env)` / `version(Env)` / `decimals(Env)` | `Option<String>` / `u32` | Read share metadata and contract version. |
| `get_vault_error_message(Env, u32)` | `Option<String>` | Return a human-readable message for a known error code. |

---

## Method and Event Parity Checklist

The following table cross-references each exported entry point and event against the source files. All items verified against `aura-vault/src/lib.rs`, `aura-vault/src/batch.rs`, `aura-vault/src/swap.rs`, `aura-factory/src/lib.rs`, and `aura-migration/src/lib.rs`.

### Methods

| Method | Source file | Documented section |
|---|---|---|
| `initialize` | `lib.rs` | §2 |
| `deposit` | `lib.rs` | §3 |
| `withdraw` | `lib.rs` | §4 |
| `harvest` | `lib.rs` | §5 |
| `harvest_token` | `lib.rs` | §6 |
| `register_yield_token` | `lib.rs` | §7 |
| `pause` / `unpause` / `is_paused` | `lib.rs` | §8–10 |
| `set_fees` / `set_treasury` / `withdraw_fees` / `total_fees_collected` | `lib.rs` | §11–14 |
| `total_assets` / `preview_deposit` / `preview_withdraw` / `convert_to_shares` / `convert_to_assets` / `max_deposit` / `max_withdraw` | `lib.rs` | §15–15.1 |
| `balance_of` / `decimals` | `lib.rs` | §16–16.1 |
| `upgrade` | `lib.rs` | §17 |
| `propose_update_admin` / `propose_update_token` / `propose_parameter_update` / `vote` / `execute` / `proposal_status` | `lib.rs` | §18 |
| `deposit_with_swap` (lib) | `lib.rs` | §22 — Swap entrypoints |
| `deposit_with_swap` (swap module) | `swap.rs` | §22 — Swap entrypoints |
| `set_dex_router` | `lib.rs` | §22 — Swap entrypoints |
| `transfer` / `approve` / `allowance` / `transfer_from` | `lib.rs` | §22 — SEP-41 share token |
| `batch_deposit` | `lib.rs` | §22 — Batch entrypoints |
| `batch_deposit` (batch module) | `batch.rs` | §22 — Batch entrypoints |
| `batch_withdraw` (batch module) | `batch.rs` | §22 — Batch entrypoints |
| `emergency_withdraw` | `lib.rs` | §22 — Emergency withdrawal |
| `strategy_harvest` / `set_strategy` / `get_strategy` | `lib.rs` | §22 — Strategy harvest |
| `claim_queued_withdrawal` / withdrawal queue setters/getters | `lib.rs` | §22 — Withdrawal queue |
| `distribute_yield` / `distribute_yield_token` / `collect_pending_yield` / `pending_yield` / `preview_distribution` | `lib.rs` | §22 — Yield distribution |
| `propose_admin` / `accept_admin` / `cancel_admin` / `pending_admin` | `lib.rs` | §22 — Admin transfer |
| `grant_role` / `revoke_role` / `get_roles` / `has_role_query` | `lib.rs` | §22 — RBAC |
| `set_tvl_cap` / `get_tvl_cap` | `lib.rs` | §22 — TVL and harvest |
| `set_harvest_cooldown` / `reset_harvest_cooldown` / `last_harvest_time` | `lib.rs` | §22 — TVL and harvest |
| `set_yield_vesting_period` / `get_yield_vesting_period` | `lib.rs` | §22 — TVL and harvest |
| `set_price_movement_limit` / `get_price_movement_limit` | `lib.rs` | §22 — TVL and harvest |
| `enable_whitelist` / `disable_whitelist` / `add_to_whitelist` / `remove_from_whitelist` / `is_whitelisted` | `lib.rs` | §22 — Whitelist |
| `set_min_deposit` / `min_deposit` / `get_nonce` | `lib.rs` | §22 — Deposit controls |
| `name` / `symbol` / `version` / `decimals` / `get_vault_error_message` | `lib.rs` | §22 — Metadata |
| `AuraFactory::initialize` / `whitelist_token` / `set_deployment_fee` / `deploy_vault` / `list_vaults` / `vault_count` / `get_deployment_fee` / `is_token_whitelisted` | `aura-factory/src/lib.rs` | §22 — vault_deployed event |
| `VaultMigrator::initialize` / `migrate` / `is_expired` / `expiry_timestamp` / `old_vault` / `new_vault` | `aura-migration/src/lib.rs` | §22 — migrated event |

### Events

| Event | Source file | Documented in §19 |
|---|---|---|
| `deposit` | `lib.rs` | ✓ |
| `withdraw` | `lib.rs` | ✓ |
| `harvest` | `lib.rs` | ✓ |
| `harvest_token` | `lib.rs` | ✓ |
| `yield_token_registered` | `lib.rs` | ✓ |
| `paused` / `unpaused` | `lib.rs` | ✓ |
| `fees_withdrawn` | `lib.rs` | ✓ |
| `upgrade` | `lib.rs` | ✓ |
| `suspicious` | `lib.rs` | ✓ |
| `share_price_snapshot` | `lib.rs` | ✓ |
| `fee_collected` | `lib.rs` | ✓ |
| `emergency_withdrawal` | `lib.rs` | ✓ |
| `withdraw_queued` | `lib.rs` | ✓ |
| `withdrawal_claimed` | `lib.rs` | ✓ |
| `deposit_with_swap` | `swap.rs` | ✓ |
| `batch_deposit_completed` | `lib.rs` | ✓ |
| `batch_withdraw` | `batch.rs` | ✓ |
| `vault_deployed` | `aura-factory/src/lib.rs` | ✓ |
| `migrated` | `aura-migration/src/lib.rs` | ✓ |

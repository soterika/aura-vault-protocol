# Aura Vault upgrade playbook

## Preconditions

1. Build the proposed Wasm from the exact reviewed commit and record its SHA-256 hash.
2. Record the deployed contract address, contract version, storage layout version, admin, underlying token, total shares, total deposits, and representative account balances.
3. Confirm that the new Wasm expects the same storage layout version as the deployed contract. The `upgrade` entry point checks `LayoutVersion` against `CURRENT_LAYOUT_VERSION` before it changes the Wasm hash. A mismatch returns `StorageLayoutMismatch` (error 10) and leaves the upgrade unapplied.
4. Pause deposits and withdrawals if the release changes accounting behavior. Coordinate this with users and operators before proceeding.

## Same-layout code upgrade

1. Upload the reviewed Wasm and verify the uploaded hash.
2. Submit the governance upgrade proposal with that hash and collect the configured signer threshold.
3. Call `upgrade` as an authorized governance signer. Do not bypass the contract's layout-version guard.
4. Read back the contract version and the recorded state from the pre-upgrade checklist. Compare total shares, total deposits, and representative balances before unpausing.
5. Resume deposits and withdrawals only after those reads match the expected values.

## Reconciliation before reopening

Copy this table into the release record. Attach the network passphrase, release commit,
approved Wasm hash, upgrade transaction hash, operator and independent reviewer.
Take the first snapshot after any planned pause and the second after finality,
before unpausing. Record the ledger returned by each RPC read. Repeat inconsistent
reads or reconstruct the two boundaries from archived ledger changes.
Use read-only simulations for vault methods. For storage keys below, decode the
contract instance from Stellar RPC `getLedgerEntries` using the deployed layout.

| Field and read source | Before | After | Expected change | Observed difference / evidence |
| --- | --- | --- | --- | --- |
| Ledger sequence (RPC latestLedger, integer) | | | Nondecreasing, brackets upgrade | |
| Contract ID, UnderlyingToken and executable Wasm hash (instance) | | | Same addresses, approved hash | |
| `version()`, `storage_layout_version()` | | | +1, unchanged | |
| `total_assets()`, TotalDeposited (raw underlying units) | | | Reconcile both, exclude unvested yield from assets | |
| `total_shares()`, `balance_of(address)` per sampled holder (raw shares) | | | Same supply and balances | |
| `is_paused()` (boolean) | | | Unchanged | |
| PerfFeeBps, MgmtFeeBps, `get_withdrawal_fee_bps()` (100 bps = 1%) | | | All unchanged | |
| `total_fees_collected()` (raw underlying units) | | | Unchanged | |
| Admin, `pending_admin()`, `get_roles(address)` for each operator (u32 mask) | | | Same addresses and masks | |
| MultiSigSigners, MultiSigThreshold (addresses, count) | | | Same signer set and quorum | |

### Worked example

These are expected values derived from the [three-depositor fixture](aura-vault/tests/upgrade_test.rs).
The host reuses the registered code and does not advance the ledger. Symbols stand
for generated identities and the host sequence. Replace them with actual values in production.

| Field | Before | After |
| --- | --- | --- |
| Sequence, vault, token, code | L, contract_id, token, registered hash | L, contract_id, token, registered hash |
| Version, layout | 1, 1 | 2, 1 |
| Total deposited, available assets | 6,900,000 / 6,000,000 | 6,900,000 / 6,000,000 |
| Supply and holder balances | 6,000,000 (1,000,000 + 2,000,000 + 3,000,000) | 6,000,000 (1,000,000 + 2,000,000 + 3,000,000) |
| Paused | true | true |
| Performance, management, withdrawal fees and collected amount | 0 / 0 / 0 bps, 0 units | 0 / 0 / 0 bps, 0 units |
| Admin, pending, role, signers, threshold | admin, none, ROLE_ADMIN, [], 1 | admin, none, ROLE_ADMIN, [], 1 |

At seven decimals the deposits sum to 0.6 tokens. The 900,000-unit harvest is
still unvested at the same ledger under [the vault accounting rules](aura-vault/src/lib.rs).
The later 500,000-unit deposit follows unpause and falls outside this comparison.

For each difference, list successful transactions in ledger and operation order
between snapshots, including other operations in the upgrade ledger. Attach hashes
and events. Add deposits and net harvests, subtract withdrawals, account for
vesting and fee movements, and reconcile minted and burned shares separately.
Transfers change individual balances without changing supply. Compare raw integers
after applying contract rounding. Require independent approval evidence for any role
or configuration change.

**Example failure** — A withdrawal rate of 25 bps after the upgrade against 0 bps
before leaves an unexplained +25 bps even if all balances match. Mark the row
failed, keep the vault paused, preserve both snapshots and transaction metadata,
and escalate to governance and the incident lead. Resume only after the cause
is documented, any corrective action is approved, and a reviewer signs off on a
fresh reconciliation.

## Storage-layout changes

The current `upgrade` method is a same-layout guard. It does not snapshot storage, invoke a post-upgrade migration hook, or run the `aura-migration` contract. Do not label a layout-changing Wasm as compatible or use the vault-to-vault migrator as an in-place storage migration: `aura-migration` moves user positions between two vault instances.

For a schema change, deploy and review a dedicated migration path before upgrading. The path must define an explicit source version, destination version, bounded/idempotent transformations, and read-back invariants for every affected key. Until an on-chain migration hook is implemented and reviewed, use a new vault instance with the audited vault-to-vault migration flow instead of upgrading the existing instance across layouts.

## Rollback

Soroban Wasm replacement is not a data rollback. Keep the previous Wasm hash and the pre-upgrade state record. If the new code is faulty but the layout is unchanged, submit a governed upgrade back to the previous Wasm and repeat the read-back checks. If state has changed incompatibly, pause the vault and follow the incident response process; do not assume restoring the old Wasm restores prior state.

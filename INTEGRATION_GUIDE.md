# Aura Vault Protocol - Technical Integration Guide

## Portfolio reads and public history

Use the signed-in subject for positions and an explicit Stellar account
for public activity. [API mounts](backend/src/index.ts) attach the same
[public router](backend/src/routes/portfolioHistoryRoutes.ts) twice.

| Method | Full path | Authentication | Pagination | Response units |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/user/portfolio` | Bearer token or X-API-Key | page, pageSize | Share and underlying integer strings, numeric APY |
| GET | `/api/portfolio/:address/history` | Public | page, pageSize | Event amount and shares as raw integer strings |
| GET | `/api/users/transactions/:address/history` (alias) | Public | page, pageSize | Same event units |
| GET | `/api/users/transactions?address=G…` | Public | page, pageSize | Same event units |
| GET | `/api/portfolio?address=G…` (export alias) | Public | page, pageSize | Same event units |
| GET | `/api/portfolio/:address/totals` | Public | None | Deposit and withdrawal sums in raw amount units |
| GET | `/api/users/transactions/:address/totals` (alias) | Public | None | Same sums |

Pages start at 1 and default to 20 rows. The [positions handler](backend/src/portfolio.ts)
caps pageSize at 100. Public lists reject sizes outside 1–100 with 400.
Filter either list form by `type` (deposit, withdraw, harvest) and inclusive
ISO dates `dateFrom` and `dateTo`. Aliases `from` and `to` take precedence.
Paired dates must be ordered and at most 366 days apart. Totals ignore filters.
Keep strings intact until applying the asset's decimals. The handlers supply
no decimal scale. Positions currently use a fixed example and sum only the
returned page. Seeding [history](backend/src/services/portfolioHistoryService.ts)
does not change positions.

### Local example

Start the API with a disposable migrated PostgreSQL database (including
`backend/migrations/012_create_vault_events_history.sql`). Use the same
database for reads and writes. Replace the token with a local access token.

```sh
base=http://localhost:3001
token='REPLACE_WITH_ACCESS_TOKEN'
address=GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "INSERT INTO vault_events_history
  (address,type,amount,shares,tx_hash,timestamp)
  VALUES ('$address','deposit',10000000,9000000,'guide-1692','2026-01-01T00:00:00Z')"
curl -i -H "Authorization: Bearer $token" "$base/api/v1/user/portfolio?page=1&pageSize=20"
curl -i "$base/api/v1/user/portfolio"
curl -i "$base/api/portfolio/$address/history?page=1&pageSize=20"
curl -i "$base/api/users/transactions?address=$address&type=withdraw"
curl -i "$base/api/portfolio/$address/totals"
psql "$DATABASE_URL" -c "DELETE FROM vault_events_history WHERE address='$address' AND tx_hash='guide-1692'"
```

Expected responses in request order on a fresh database follow. IDs,
subject, contract and timestamps can vary. PostgreSQL BIGSERIAL IDs may
arrive as strings. The error middleware adds the correlation ID.

```json
{"userId":"alice","totalBalance":"1050","positions":[{"contractId":"CAURA_VAULT_TESTNET","shares":"1000","underlyingBalance":"1050","apy":8.5,"yieldEarned":"50"}],"pagination":{"page":1,"pageSize":20,"total":1}}
```

A missing token returns HTTP 401. All other examples expect HTTP 200.

```json
{"error":"Missing token","meta":{"correlationId":"example-id"}}
```

History returns one deposit.

```json
{"success":true,"data":[{"id":"1","address":"GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF","type":"deposit","amount":"10000000","shares":"9000000","tx_hash":"guide-1692","timestamp":"2026-01-01T00:00:00.000Z"}],"pagination":{"page":1,"pageSize":20,"total":1,"totalPages":1,"hasNext":false,"hasPrev":false},"meta":{"timestamp":"2026-01-02T00:00:00.000Z"}}
```

The withdrawal filter returns an empty page.

```json
{"success":true,"data":[],"pagination":{"page":1,"pageSize":20,"total":0,"totalPages":0,"hasNext":false,"hasPrev":false},"meta":{"timestamp":"2026-01-02T00:00:00.000Z"}}
```

Totals exclude harvest events and default each missing sum to "0".

```json
{"totalDeposited":"10000000","totalWithdrawn":"0"}
```


## Table of Contents
1. [API Overview](#api-overview)
2. [Smart Contract Interaction](#smart-contract-interaction)
3. [Integration Examples](#integration-examples)
4. [Webhook Setup](#webhook-setup)
5. [Testing Checklist](#testing-checklist)
6. [Deployment Guidance](#deployment-guidance)
7. [Support](#support)

---

## API Overview

### Contract Address Format
All Aura Vault instances are deployed as Soroban smart contracts on the Stellar network:
- **Testnet**: Contract ID provided after deployment
- **Mainnet**: Contract ID provided after mainnet deployment

### Function Signatures

| Function | Parameters | Returns | Auth Required |
|----------|-----------|---------|----------------|
| `initialize` | `admin: Address`, `underlying_token: Address` | `Result<(), VaultError>` | Admin |
| `deposit` | `caller: Address`, `amount: i128` | `Result<i128, VaultError>` (shares minted) | Yes |
| `withdraw` | `caller: Address`, `shares: i128` | `Result<i128, VaultError>` (tokens redeemed) | Yes |
| `harvest` | `caller: Address`, `yield_amount: i128` | `Result<(), VaultError>` | Yes |
| `total_assets` | - | `i128` (total underlying tokens) | No |
| `balance_of` | `address: Address` | `i128` (share balance) | No |
| `upgrade` | `new_wasm_hash: BytesN<32>` | `Result<(), VaultError>` | Admin only |
| `version` | - | `u32` | No |

### Error Codes

| Code | Variant | Meaning |
|------|---------|---------|
| 1 | `NotInitialized` | Vault not yet initialized |
| 2 | `AlreadyInitialized` | Initialize called more than once |
| 3 | `InsufficientShares` | Withdrawal amount exceeds caller's share balance |
| 4 | `InsufficientUnderlying` | Vault cannot cover redemption |
| 5 | `ZeroAmount` | Zero or negative input |
| 6 | `MathOverflow` | Arithmetic overflow in calculations |
| 7 | `InvalidAddress` | Reserved for future address validation |
| 8 | `ZeroShares` | Harvest called when total shares is zero |
| 9 | `UpgradeUnauthorized` | Caller is not the admin |
| 10 | `StorageLayoutMismatch` | On-chain layout version mismatch |

---

## Smart Contract Interaction

### Prerequisites
- Stellar account with test/main net funds
- Soroban CLI installed: `stellar contract`
- SEP-41 token contract address
- Aura Vault contract ID (after deployment)

### Core Workflows

#### 1. Initialize Vault
Initialize the vault once with admin and underlying token:

```bash
stellar contract invoke \
  --id <CONTRACT_ID> \
  --source <ADMIN_KEYPAIR> \
  --network testnet \
  -- initialize \
  --admin <ADMIN_ADDRESS> \
  --underlying_token <TOKEN_CONTRACT_ID>
```

#### 2. Deposit into Vault
Deposit underlying tokens and receive shares:

```bash
stellar contract invoke \
  --id <CONTRACT_ID> \
  --source <USER_KEYPAIR> \
  --network testnet \
  -- deposit \
  --caller <USER_ADDRESS> \
  --amount 1000000
```

**Response**: Returns number of shares minted (i128)

#### 3. Withdraw from Vault
Burn shares to redeem underlying tokens:

```bash
stellar contract invoke \
  --id <CONTRACT_ID> \
  --source <USER_KEYPAIR> \
  --network testnet \
  -- withdraw \
  --caller <USER_ADDRESS> \
  --shares 500000
```

**Response**: Returns underlying tokens redeemed (i128)

#### 4. Harvest Yield
Inject yield tokens (increases exchange rate for all shareholders):

```bash
stellar contract invoke \
  --id <CONTRACT_ID> \
  --source <KEEPER_KEYPAIR> \
  --network testnet \
  -- harvest \
  --caller <KEEPER_ADDRESS> \
  --yield_amount 100000
```

#### 5. Read Total Assets
Query total underlying tokens in vault (gas-free):

```bash
stellar contract invoke \
  --id <CONTRACT_ID> \
  --network testnet \
  -- total_assets
```

**Response**: i128 total underlying tokens

#### 6. Read Share Balance
Query vault shares for any address (gas-free):

```bash
stellar contract invoke \
  --id <CONTRACT_ID> \
  --network testnet \
  -- balance_of \
  --address <USER_ADDRESS>
```

**Response**: i128 share balance

---

## Integration Examples

See separate files:
- [JavaScript/TypeScript Integration](./INTEGRATION_JAVASCRIPT.md)
- [Python Integration](./INTEGRATION_PYTHON.md)
- [Rust Integration](./INTEGRATION_RUST.md)

---

## Webhook Setup

See [Webhook Documentation](./WEBHOOK_SETUP.md)

---

## Testing Checklist

See [Testing Procedures](./TESTING_CHECKLIST.md)

---

## Deployment Guidance

See [Deployment Steps](./DEPLOYMENT_GUIDE.md)

---

## Support

**Documentation**: https://github.com/aura-vault/aura-vault-protocol
**Issues**: Report bugs at https://github.com/aura-vault/aura-vault-protocol/issues
**Discord**: (to be added)
**Email**: support@aura-vault.dev

### Common Integration Issues

#### Issue: Contract not initialized
**Solution**: Call `initialize` with admin and token address before any operations

#### Issue: Insufficient shares
**Solution**: Ensure user has deposited tokens first; check `balance_of` before withdrawing

#### Issue: MathOverflow error
**Solution**: Amounts too large; use smaller increments or check vault capacity

#### Issue: ZeroShares error
**Solution**: Cannot harvest when total shares = 0; ensure at least one deposit exists

---

## Key Integration Points

1. **Authentication**: All mutating functions require `require_auth()` from caller
2. **Token Transfers**: Vault uses SEP-41 token contract for deposits/withdrawals
3. **Share Exchange Rate**: Calculated as `shares × total_assets ÷ total_shares`
4. **TTL Management**: All mutating calls auto-extend archival TTL (30-day lifetime)
5. **Atomic Operations**: Checks-Effects-Interactions ordering prevents reentrancy

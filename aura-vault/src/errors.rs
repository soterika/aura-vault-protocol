#![allow(unused)]

use soroban_sdk::contracterror;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum VaultError {
    NotInitialized         = 1,
    AlreadyInitialized     = 2,
    InsufficientShares     = 3,
    InsufficientUnderlying = 4,
    ZeroAmount             = 5,
    MathOverflow           = 6,
    InvalidAddress         = 7,
    ZeroShares             = 8,
    TimelockNotExpired     = 9,
    NotApproved            = 10,
    AlreadyVoted           = 11,
    /// Actual on-chain token balance diverges from the internally tracked
    /// total_deposited + total_fee_collected after accounting for
    /// strategy-deployed funds.  Raised by assert_managed_balance.
    BalanceMismatch        = 12,
    /// Withdrawal rate limit exceeded (max_withdrawal_bps per ledger).
    WithdrawalLimitExceeded = 13,
    /// Strategy could not return sufficient liquidity for a withdrawal.
    InsufficientLiquidity  = 14,
    /// Vault is paused; most operations are blocked.
    VaultPaused            = 15,
}

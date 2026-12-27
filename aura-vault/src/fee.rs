use crate::VaultError;

/// Performance fee in basis points (0-20%, i.e., 0-2000 bps)
pub const MIN_PERF_FEE_BPS: u32 = 0; // 0%
pub const MAX_PERF_FEE_BPS: u32 = 2000; // 20%

/// Management fee in basis points annually (0-1%, i.e., 0-100 bps)
pub const MIN_MGMT_FEE_BPS: u32 = 0; // 0%
pub const MAX_MGMT_FEE_BPS: u32 = 100; // 1%

const BASIS_POINTS: i128 = 10_000;

/// Calculate performance fee on yield
pub fn calc_perf_fee(yield_amount: i128, perf_fee_bps: u32) -> Result<i128, VaultError> {
    if yield_amount < 0 || !(MIN_PERF_FEE_BPS..=MAX_PERF_FEE_BPS).contains(&perf_fee_bps) {
        return Err(VaultError::InvalidAddress);
    }
    let fee_i128 = (perf_fee_bps as i128)
        .checked_mul(yield_amount)
        .ok_or(VaultError::MathOverflow)?
        / BASIS_POINTS;
    Ok(fee_i128)
}

/// Calculate management fee (daily accrual from annual %)
/// Floor the annual fee, then divide by 365 whole days (FEE_SYSTEM.md).
/// Return MathOverflow if the pre-division product exceeds i128.
pub fn calc_mgmt_fee_daily(total_assets: i128, mgmt_fee_bps: u32) -> Result<i128, VaultError> {
    let annual_fee = total_assets
        .checked_mul(i128::from(mgmt_fee_bps))
        .ok_or(VaultError::MathOverflow)?
        / BASIS_POINTS;
    let daily_fee = annual_fee / 365;
    Ok(daily_fee)
}

/// Validate fee percentages
pub fn validate_fees(perf_fee_bps: u32, mgmt_fee_bps: u32) -> Result<(), VaultError> {
    if perf_fee_bps < MIN_PERF_FEE_BPS || perf_fee_bps > MAX_PERF_FEE_BPS {
        return Err(VaultError::InvalidFee);
    }
    if mgmt_fee_bps < MIN_MGMT_FEE_BPS || mgmt_fee_bps > MAX_MGMT_FEE_BPS {
        return Err(VaultError::InvalidFee);
    }
    Ok(())
}

/// Ensure fee collection maintains precision
pub fn validate_fee_accuracy(collected: i128, calculated: i128) -> Result<(), VaultError> {
    let diff = (collected - calculated).abs();
    let tolerance = calculated / 10_000; // 0.01% tolerance
    if diff > tolerance {
        return Err(VaultError::MathOverflow);
    }
    Ok(())
}

#[cfg(test)]
mod daily_reference {
    use super::*;
    use soroban_sdk::{Env, I256};

    fn check(env: &Env, assets: i128, rate: u32) {
        // For nonnegative integers two successive floors equal a single
        // floor by the combined denominator. Keep the product wide so the
        // contract's intermediate overflow boundary is independently visible.
        let product = I256::from_i128(env, assets).mul(&I256::from_i128(env, rate.into()));
        let expected = if product > I256::from_i128(env, i128::MAX) {
            Err(VaultError::MathOverflow)
        } else {
            Ok(product.div(&I256::from_i128(env, 3_650_000)).to_i128().unwrap())
        };
        let actual = calc_mgmt_fee_daily(assets, rate);
        assert_eq!(
            actual, expected,
            "assets={assets} rate={rate} expected fee={expected:?} actual={actual:?}"
        );
    }

    #[test]
    fn thresholds_and_overflow() {
        let env = Env::default();
        for rate in [0, 1, 3, 50, 99, MAX_MGMT_FEE_BPS] {
            check(&env, 0, rate);
            check(&env, i128::MAX, rate);
            if rate == 0 {
                continue;
            }
            let r = i128::from(rate);
            for numerator in [10_000, 3_650_000, 7_300_000, 365_000_000] {
                let threshold = (numerator + r - 1) / r;
                for assets in [threshold - 1, threshold, threshold + 1] {
                    check(&env, assets, rate);
                }
            }
            check(&env, i128::MAX / r, rate);
            if rate > 1 {
                check(&env, i128::MAX / r + 1, rate);
            }
        }
    }

    #[test]
    fn seeded_daily_fees() {
        let env = Env::default();
        let mut seed = 1681_u128;
        for _ in 0..512 {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
            let rate = (seed % 101) as u32;
            let assets = (seed >> 1) as i128;
            check(&env, assets, rate);
            check(&env, assets / 100, rate);
            check(&env, assets % 10_000_000, rate);
        }
    }
}

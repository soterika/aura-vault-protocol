/**
 * Calculate shares received for a deposit amount:
 * floor(amount * totalShares / totalAssets)
 *
 * When totalAssets is 0 (initial deposit), shares equal amount 1:1.
 * Returns 0 for non-positive or non-finite inputs.
 */
export function calculateDepositShares(
  amount: number,
  totalShares: number,
  totalAssets: number
): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  if (!Number.isFinite(totalShares) || !Number.isFinite(totalAssets)) return 0;
  if (totalAssets <= 0) return Math.floor(amount);
  if (totalShares <= 0) return 0;
  return Math.floor((amount * totalShares) / totalAssets);
}

/**
 * Calculate assets received for a withdrawal share amount:
 * floor(shares * totalAssets / totalShares)
 *
 * Returns 0 for non-positive, non-finite, or zero-totalShares inputs.
 */
export function calculateWithdrawAssets(
  shares: number,
  totalShares: number,
  totalAssets: number
): number {
  if (!Number.isFinite(shares) || shares <= 0) return 0;
  if (!Number.isFinite(totalShares) || !Number.isFinite(totalAssets)) return 0;
  if (totalShares <= 0 || totalAssets <= 0) return 0;
  return Math.floor((shares * totalAssets) / totalShares);
}

/**
 * Calculate the maximum usable balance after reserving gas.
 */
export function calculateMaxBalance(
  balance: number,
  gasReserve: number = 0
): number {
  if (!Number.isFinite(balance) || balance <= 0) return 0;
  const reserve = Number.isFinite(gasReserve) && gasReserve > 0 ? gasReserve : 0;
  return Math.max(0, balance - reserve);
}

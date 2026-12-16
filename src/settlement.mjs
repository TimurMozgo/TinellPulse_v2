export const PAYOUT_NUMERATOR = 185n;
export const PAYOUT_DENOMINATOR = 100n;

// In the shared demo, 95% of the round pool is split among winning stakes.
// The five automated participants are included in both pools.
export function settleDemoBet(bet, startPrice, closePrice, pools) {
  if (!startPrice || !closePrice || closePrice === startPrice) {
    return { outcome: 'refund', payout: bet.amount };
  }
  const winningSide = closePrice > startPrice ? 0 : 1;
  if (bet.side !== winningSide) return { outcome: 'loss', payout: 0 };
  const winningPool = BigInt(pools[winningSide]);
  if (winningPool <= 0n) return { outcome: 'refund', payout: bet.amount };
  const total = BigInt(pools[0]) + BigInt(pools[1]);
  return {
    outcome: 'win',
    payout: Number(BigInt(bet.amount) * total * 95n / (winningPool * 100n)),
  };
}

export function settleBet(bet, startPrice, closePrice) {
  if (!startPrice || !closePrice || closePrice === startPrice) {
    return { outcome: 'refund', payout: bet.amount };
  }

  const winningSide = closePrice > startPrice ? 0 : 1;
  if (bet.side !== winningSide) return { outcome: 'loss', payout: 0 };

  return {
    outcome: 'win',
    payout: Number(BigInt(bet.amount) * PAYOUT_NUMERATOR / PAYOUT_DENOMINATOR),
  };
}

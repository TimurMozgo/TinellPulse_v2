export const PAYOUT_NUMERATOR = 185n;
export const PAYOUT_DENOMINATOR = 100n;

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

export const LEADERBOARD_SQL = `
  SELECT u.id,u.name,u.username,u.avatar_token,u.balance,
    COUNT(*) AS games,
    SUM(CASE WHEN b.outcome='win' THEN 1 ELSE 0 END) AS wins,
    SUM(CASE WHEN b.outcome='loss' THEN 1 ELSE 0 END) AS losses,
    SUM(CASE WHEN b.outcome='refund' THEN 1 ELSE 0 END) AS refunds,
    SUM(CASE WHEN b.outcome IS NULL THEN 1 ELSE 0 END) AS active,
    SUM(CASE WHEN b.outcome IN ('win','loss') THEN COALESCE(b.payout,0)-b.amount ELSE 0 END) AS profit,
    MAX(b.placed) AS lastPlayed
  FROM bets b JOIN users u ON u.id=b.uid
  GROUP BY u.id`;

export function buildLeaderboard(rows, viewerId, now = Date.now()) {
  const ranked = [...rows]
    .sort((a, b) => b.profit - a.profit || b.wins - a.wins || b.games - a.games || b.lastPlayed - a.lastPlayed || a.id - b.id)
    .map((row, index) => ({
      rank: index + 1,
      name: row.name,
      username: row.username || '',
      avatarToken: row.avatar_token,
      balance: row.balance,
      games: row.games,
      wins: row.wins,
      losses: row.losses,
      refunds: row.refunds,
      active: row.active,
      profit: row.profit,
      mine: row.id === viewerId,
    }));

  return {
    updatedAt: now,
    participants: ranked.length,
    activePlayers: ranked.filter(row => row.active > 0).length,
    leaders: ranked.slice(0, 50),
    mine: ranked.find(row => row.mine) || null,
  };
}

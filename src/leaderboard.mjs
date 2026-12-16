export const BACKFILL_STATS_SQL = `
  INSERT INTO player_stats(uid,games,wins,losses,refunds,active,profit,last_played)
  SELECT b.uid,COUNT(*),
    SUM(CASE WHEN b.outcome='win' THEN 1 ELSE 0 END),
    SUM(CASE WHEN b.outcome='loss' THEN 1 ELSE 0 END),
    SUM(CASE WHEN b.outcome='refund' THEN 1 ELSE 0 END),
    SUM(CASE WHEN b.outcome IS NULL THEN 1 ELSE 0 END),
    SUM(CASE WHEN b.outcome IN ('win','loss') THEN COALESCE(b.payout,0)-b.amount ELSE 0 END),
    MAX(b.placed)
  FROM bets b GROUP BY b.uid`;

export const LEADERBOARD_SQL = `
  SELECT u.id,u.name,u.username,u.avatar_token,u.balance,
    s.games,s.wins,s.losses,s.refunds,s.active,s.profit,s.last_played AS lastPlayed
  FROM player_stats s JOIN users u ON u.id=s.uid`;

export const RECORD_BET_SQL = `
  INSERT INTO player_stats(uid,games,active,last_played) VALUES(?,1,1,?)
  ON CONFLICT(uid) DO UPDATE SET games=games+1,active=active+1,last_played=excluded.last_played`;

export const SETTLE_BET_SQL = `
  UPDATE player_stats SET active=MAX(active-1,0),wins=wins+?,losses=losses+?,
    refunds=refunds+?,profit=profit+? WHERE uid=?`;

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

import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {buildLeaderboard,LEADERBOARD_SQL} from '../src/leaderboard.mjs';

test('ranks players by net game profit, not purchased or bonus balance', () => {
  const rows = [
    {id:1,name:'A',username:'a',avatar_token:'token-a',balance:100000,games:4,wins:1,losses:3,refunds:0,active:0,profit:-500,lastPlayed:100},
    {id:2,name:'B',username:'b',avatar_token:'token-b',balance:1000,games:2,wins:2,losses:0,refunds:0,active:1,profit:1700,lastPlayed:200},
  ];
  const result=buildLeaderboard(rows,1,300);
  assert.equal(result.leaders[0].name,'B');
  assert.equal(result.leaders[0].profit,1700);
  assert.equal(result.mine.rank,2);
  assert.equal(result.participants,2);
  assert.equal(result.activePlayers,1);
  assert.equal('id' in result.leaders[0],false);
});

test('empty ranking stays empty', () => {
  assert.deepEqual(buildLeaderboard([],99,123),{updatedAt:123,participants:0,activePlayers:0,leaders:[],mine:null});
});

test('SQL counts real wins, losses and returns without counting bonuses as profit', () => {
  const db=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT,username TEXT,avatar_token TEXT,balance INTEGER); CREATE TABLE bets(uid INTEGER,amount INTEGER,payout INTEGER,outcome TEXT,placed INTEGER)');
  db.exec("INSERT INTO users VALUES(1,'Игрок','test','avatar',5000)");
  db.exec("INSERT INTO bets VALUES(1,1000,1850,'win',1),(1,1000,0,'loss',2),(1,1000,1000,'refund',3),(1,1000,NULL,NULL,4)");
  const result=buildLeaderboard(db.prepare(LEADERBOARD_SQL).all(),1,5);
  assert.equal(result.leaders[0].games,4);
  assert.equal(result.leaders[0].wins,1);
  assert.equal(result.leaders[0].losses,1);
  assert.equal(result.leaders[0].refunds,1);
  assert.equal(result.leaders[0].active,1);
  assert.equal(result.leaders[0].profit,-150);
  db.close();
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {settleBet,settleDemoBet} from '../src/settlement.mjs';

test('a lone winning bet receives 1.85 times its stake', () => {
  assert.deepEqual(settleBet({side:0,amount:1000},100_00,101_00),{outcome:'win',payout:1850});
  assert.deepEqual(settleBet({side:1,amount:1000},100_00,99_00),{outcome:'win',payout:1850});
});

test('a lone losing bet loses its stake', () => {
  assert.deepEqual(settleBet({side:0,amount:1000},100_00,99_00),{outcome:'loss',payout:0});
  assert.deepEqual(settleBet({side:1,amount:1000},100_00,101_00),{outcome:'loss',payout:0});
});

test('a tie or missing confirmed price returns the stake', () => {
  for(const close of [100_00,undefined])assert.deepEqual(settleBet({side:0,amount:1000},100_00,close),{outcome:'refund',payout:1000});
  assert.deepEqual(settleBet({side:1,amount:1000},undefined,99_00),{outcome:'refund',payout:1000});
});

test('payout rounds down to a hundredth of Tinerex', () => {
  assert.deepEqual(settleBet({side:0,amount:1001},100_00,101_00),{outcome:'win',payout:1851});
});

test('shared demo splits its pool while the ordinary game keeps 1.85×', () => {
  const pools=[5000,4000];
  assert.deepEqual(settleDemoBet({side:0,amount:1000},100_00,101_00,pools),{outcome:'win',payout:1710});
  assert.deepEqual(settleDemoBet({side:1,amount:1000},100_00,101_00,pools),{outcome:'loss',payout:0});
  assert.deepEqual(settleDemoBet({side:0,amount:1000},100_00,100_00,pools),{outcome:'refund',payout:1000});
  assert.deepEqual(settleBet({side:0,amount:1000},100_00,101_00),{outcome:'win',payout:1850});
});

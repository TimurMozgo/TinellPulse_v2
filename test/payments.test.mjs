import test from 'node:test';
import assert from 'node:assert/strict';
import {starsPrice,verifyStarsPayment,starsCreditAction} from '../src/payments.mjs';

test('Stars price rounds up for odd quantities and rejects invalid amounts',()=>{
  assert.equal(starsPrice(10),5);
  assert.equal(starsPrice(11),6);
  for(const amount of [0,-1,1.5,20001,Number.NaN])assert.throws(()=>starsPrice(amount));
});

test('only the matching Telegram player, currency and amount may fulfill an order',()=>{
  const order={uid:123,stars:5,charge:null};
  const payment={currency:'XTR',total_amount:5};
  assert.equal(verifyStarsPayment(order,payment,123),order);
  assert.throws(()=>verifyStarsPayment(order,payment,456));
  assert.throws(()=>verifyStarsPayment(order,{...payment,currency:'USD'},123));
  assert.throws(()=>verifyStarsPayment(order,{...payment,total_amount:4},123));
  assert.throws(()=>verifyStarsPayment(undefined,payment,123));
});

test('a repeated charge cannot credit the same order twice',()=>{
  const order={charge:null};
  assert.equal(starsCreditAction(order,'charge-1'),'credit');
  order.charge='charge-1';
  assert.equal(starsCreditAction(order,'charge-1'),'duplicate');
  assert.throws(()=>starsCreditAction(order,'charge-2'));
  assert.throws(()=>starsCreditAction({charge:null},''));
});

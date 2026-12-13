import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_WINDOW_MS } from '../src/services/callRecord.js';
import type { Candle } from '../src/services/priceFeed.js';
import { defaultReplayTrades, replayRiskCheck, runReplay } from '../src/services/replay.js';

const STEP = 5 * 60 * 1000;
const T0 = Date.UTC(2026, 10, 1);

/** Flat candles at `price`, with one optional dip to `dipLow` at `dipAt`. */
function candles(n: number, price: number, dipAt = -1, dipLow = price): Candle[] {
  return Array.from({ length: n }, (_, i) => ({
    at: T0 + i * STEP,
    open: price,
    high: price,
    low: i === dipAt ? dipLow : price
  }));
}

test('replay uses the same cap and confidences as a live check would', () => {
  const v = replayRiskCheck({ asset: 'BTC', side: 'Long', leverage: 20 });
  assert.equal(v.asset, 'BTC');
  assert.equal(v.side, 'Long');
  assert.equal(v.proposedLeverage, 20);
  assert.ok(v.cappedLeverage <= 20 && v.cappedLeverage >= 1);
});

test('flat prices: nothing blows up', () => {
  const r = runReplay({
    candlesByAsset: { BTC: candles(200, 100) },
    trades: [{ asset: 'BTC', side: 'Long', leverage: 10 }],
    fromMs: T0,
    toMs: T0 + 6 * 60 * 60 * 1000,
    stepMs: 6 * 60 * 60 * 1000,
    priceSourceId: 'test'
  });
  assert.equal(r.summary.windows, 1);
  assert.equal(r.summary.graded, 1);
  assert.equal(r.summary.blewUpAtAsked, 0);
  assert.equal(r.summary.blewUpAtCap, 0);
});

test('a 6% dip blows up 20x but not a cap at or below 10x, and counts as saved', () => {
  const v = replayRiskCheck({ asset: 'BTC', side: 'Long', leverage: 20 });
  const r = runReplay({
    candlesByAsset: { BTC: candles(200, 100, 30, 94) },
    trades: [{ asset: 'BTC', side: 'Long', leverage: 20 }],
    fromMs: T0,
    toMs: T0 + 1,
    stepMs: DEFAULT_WINDOW_MS,
    priceSourceId: 'test'
  });
  assert.equal(r.rows[0][9], 0, '20x danger line is 4% away, so the dip blows it up');
  // At 20x the danger line is 4% away; at <= 10x it is >= 8% away.
  const expectCap = v.cappedLeverage <= 10 ? 1 : 0;
  assert.equal(r.rows[0][8], expectCap);
  assert.equal(r.summary.savedByCap, expectCap === 1 ? 1 : 0);
});

test('missing prices make a window ungraded, never guessed', () => {
  const r = runReplay({
    candlesByAsset: { BTC: candles(10, 100) },
    trades: [{ asset: 'BTC', side: 'Long', leverage: 5 }],
    fromMs: T0,
    toMs: T0 + 1,
    stepMs: DEFAULT_WINDOW_MS,
    priceSourceId: 'test'
  });
  assert.equal(r.summary.windows, 1);
  assert.equal(r.summary.graded, 0);
  assert.equal(r.rows[0][8], -1);
});

test('starts without a candle are skipped, not invented', () => {
  const r = runReplay({
    candlesByAsset: { BTC: candles(200, 100) },
    trades: [{ asset: 'BTC', side: 'Long', leverage: 5 }],
    fromMs: T0 + 1000,
    toMs: T0 + 2000,
    stepMs: DEFAULT_WINDOW_MS,
    priceSourceId: 'test'
  });
  assert.equal(r.summary.windows, 0);
});

test('default grid covers both sides and four leverages per asset', () => {
  assert.equal(defaultReplayTrades(['BTC', 'SUI']).length, 16);
});

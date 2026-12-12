import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CANDLE_MS,
  fetchSpotPrice,
  fetchWindowSamples,
  klinesToSamples,
  PriceFeedError,
  symbolFor
} from '../src/services/priceFeed.js';

function fakeFetch(handler: (url: string) => { status?: number; body: unknown } | Error) {
  const calls: string[] = [];
  const impl = async (url: string) => {
    calls.push(url);
    const out = handler(url);
    if (out instanceof Error) throw out;
    return { ok: (out.status ?? 200) < 400, status: out.status ?? 200, json: async () => out.body };
  };
  return { impl, calls };
}

function kline(at: number, low: number, high: number) {
  return [at, '1.0', String(high), String(low), '1.0', '100', at + CANDLE_MS - 1];
}

test('symbolFor maps supported assets and refuses others', () => {
  assert.equal(symbolFor('sui'), 'SUIUSDT');
  assert.equal(symbolFor('SUI/USDC'), 'SUIUSDT');
  assert.throws(() => symbolFor('PEPE'), PriceFeedError);
});

test('klinesToSamples uses lows for longs and highs for shorts', () => {
  const rows = [kline(0, 0.9, 1.1), kline(CANDLE_MS, 0.8, 1.3)];
  assert.deepEqual(klinesToSamples(rows, 'Long'), [
    { at: 0, price: 0.9 },
    { at: CANDLE_MS, price: 0.8 }
  ]);
  assert.deepEqual(
    klinesToSamples(rows, 'Short').map((s) => s.price),
    [1.1, 1.3]
  );
  assert.throws(() => klinesToSamples({}, 'Long'), PriceFeedError);
  assert.throws(() => klinesToSamples([[1, 2]], 'Long'), PriceFeedError);
  assert.throws(() => klinesToSamples([kline(0, 0, 1)], 'Long'), PriceFeedError);
});

test('fetchSpotPrice reads the ticker and fails loudly', async () => {
  const ok = fakeFetch(() => ({ body: { symbol: 'SUIUSDT', price: '0.8123' } }));
  assert.equal(await fetchSpotPrice('SUI', ok.impl), 0.8123);
  assert.match(ok.calls[0], /ticker\/price\?symbol=SUIUSDT$/);

  const bad = fakeFetch(() => ({ status: 451, body: {} }));
  await assert.rejects(fetchSpotPrice('SUI', bad.impl), /HTTP 451/);

  const down = fakeFetch(() => new Error('ECONNRESET'));
  await assert.rejects(fetchSpotPrice('SUI', down.impl), /unreachable: ECONNRESET/);

  const junk = fakeFetch(() => ({ body: { price: 'nope' } }));
  await assert.rejects(fetchSpotPrice('SUI', junk.impl), PriceFeedError);
});

test('fetchWindowSamples pages until the window is covered', async () => {
  const start = 1_765_000_000_000;
  const end = start + 1100 * CANDLE_MS; // needs two pages
  const f = fakeFetch((url) => {
    const from = Number(new URL(url).searchParams.get('startTime'));
    const rows = [];
    for (let t = from, n = 0; t <= end && n < 1000; t += CANDLE_MS, n++) rows.push(kline(t, 1, 1));
    return { body: rows };
  });
  const samples = await fetchWindowSamples('SUI', 'Long', start, end, f.impl);
  assert.equal(f.calls.length, 2);
  assert.equal(samples.length, 1101);
  assert.equal(samples[0].at, start);
  assert.equal(samples[samples.length - 1].at, end);
});

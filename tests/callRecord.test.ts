import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  brier,
  buildVerdict,
  canonicalJson,
  crossesDangerLine,
  dangerLinePrice,
  DEFAULT_WINDOW_MS,
  gradeCall,
  outcomeToContract,
  recordBytes,
  SAMPLE_INTERVAL_MS,
  scoreboard,
  sha256Hex,
  type PriceSample,
  type Verdict
} from '../src/services/callRecord.js';

const T0 = Date.parse('2026-12-10T12:00:00.000Z');

function verdict(overrides: Partial<Parameters<typeof buildVerdict>[0]> = {}): Verdict {
  return buildVerdict({
    callId: 'c1',
    now: T0,
    asset: 'SUI',
    side: 'Long',
    proposedLeverage: 10,
    cappedLeverage: 4,
    confidenceWithMemory: 40,
    confidenceWithout: 85,
    priceAtCall: 1.0,
    priceSource: 'test',
    matchedMemoryIds: ['oct-navi-trap'],
    policyVersion: 'v1',
    arcRequestId: null,
    ...overrides
  });
}

/** One sample every 5 minutes across the window, at a flat price, with overrides. */
function samples(v: Verdict, price = 1.0, overrides: Record<number, number> = {}): PriceSample[] {
  const start = Date.parse(v.createdAt);
  const end = Date.parse(v.windowEndsAt);
  const out: PriceSample[] = [];
  for (let t = start, i = 0; t <= end; t += SAMPLE_INTERVAL_MS, i++) {
    out.push({ at: t, price: overrides[i] ?? price });
  }
  return out;
}

test('danger line: long and short move against the position by 80% of margin', () => {
  assert.equal(dangerLinePrice('Long', 1, 4), 0.8);
  assert.equal(dangerLinePrice('Short', 1, 4), 1.2);
  assert.equal(dangerLinePrice('Long', 2, 1), 0.4);
  assert.throws(() => dangerLinePrice('Long', 0, 4), RangeError);
  assert.throws(() => dangerLinePrice('Long', 1, 0.5), RangeError);
});

test('crossing the danger line counts at the line itself', () => {
  assert.equal(crossesDangerLine('Long', 0.8, 0.8), true);
  assert.equal(crossesDangerLine('Long', 0.81, 0.8), false);
  assert.equal(crossesDangerLine('Short', 1.2, 1.2), true);
  assert.equal(crossesDangerLine('Short', 1.19, 1.2), false);
});

test('brier score', () => {
  assert.equal(brier(100, true), 0);
  assert.equal(brier(0, true), 1);
  assert.equal(brier(85, false), 0.7225);
  assert.equal(brier(40, false), 0.16);
  assert.equal(brier(150, true), 0); // clamped
});

test('buildVerdict sets window and danger line, refuses a cap above the ask', () => {
  const v = verdict();
  assert.equal(v.createdAt, '2026-12-10T12:00:00.000Z');
  assert.equal(Date.parse(v.windowEndsAt) - T0, DEFAULT_WINDOW_MS);
  assert.equal(v.dangerLine, 0.8);
  assert.throws(() => verdict({ cappedLeverage: 12 }), RangeError);
});

test('grading before the window closes is refused', () => {
  const v = verdict();
  assert.throws(() => gradeCall(v, samples(v), Date.parse(v.windowEndsAt) - 1, 'test'), /still open/);
});

test('survived when price never reaches the danger line', () => {
  const v = verdict();
  const g = gradeCall(v, samples(v, 0.95), Date.parse(v.windowEndsAt), 'test');
  assert.equal(g.outcome, 'survived');
  assert.equal(g.worstPrice, 0.95);
  assert.equal(g.brierWithMemory, brier(40, true));
  assert.equal(g.brierWithout, brier(85, true));
});

test('blew up when any sample in the window crosses the line', () => {
  const v = verdict();
  const g = gradeCall(v, samples(v, 1.0, { 7: 0.79 }), Date.parse(v.windowEndsAt), 'test');
  assert.equal(g.outcome, 'blew_up');
  assert.equal(g.worstPrice, 0.79);
  assert.match(g.reason, /0\.79/);
  // memory said 40% survive, baseline said 85%: memory scored better
  assert.ok((g.brierWithMemory as number) < (g.brierWithout as number));
});

test('samples outside the window are ignored', () => {
  const v = verdict();
  const s = samples(v, 1.0);
  s.push({ at: Date.parse(v.windowEndsAt) + 60_000, price: 0.1 }); // after
  s.push({ at: T0 - 60_000, price: 0.1 }); // before
  const g = gradeCall(v, s, Date.parse(v.windowEndsAt) + 3_600_000, 'test');
  assert.equal(g.outcome, 'survived');
});

test('too few samples gives "ungraded", never a guess', () => {
  const v = verdict();
  const few = samples(v, 0.5).slice(0, 5); // 5 of 72 expected, and below the line
  const g = gradeCall(v, few, Date.parse(v.windowEndsAt), 'test');
  assert.equal(g.outcome, 'ungraded');
  assert.equal(g.brierWithMemory, null);
  assert.equal(g.expectedSamples, 72);
});

test('short positions blow up on the way up', () => {
  const v = verdict({ side: 'Short' });
  assert.equal(v.dangerLine, 1.2);
  const g = gradeCall(v, samples(v, 1.0, { 3: 1.25 }), Date.parse(v.windowEndsAt), 'test');
  assert.equal(g.outcome, 'blew_up');
  assert.equal(g.worstPrice, 1.25);
});

test('scoreboard averages graded calls only', () => {
  const v = verdict();
  const end = Date.parse(v.windowEndsAt);
  const blew = gradeCall(v, samples(v, 1.0, { 2: 0.7 }), end, 't');
  const ok = gradeCall(v, samples(v, 0.99), end, 't');
  const none = gradeCall(v, [], end, 't');
  const s = scoreboard([blew, ok, none], 4);
  assert.equal(s.calls, 4);
  assert.equal(s.graded, 2);
  assert.equal(s.blewUp, 1);
  assert.equal(s.survived, 1);
  assert.equal(s.ungraded, 1);
  assert.equal(s.avgBrierWithMemory, Number(((0.16 + 0.36) / 2).toFixed(4)));
  assert.equal(s.avgBrierWithout, Number(((0.7225 + 0.0225) / 2).toFixed(4)));
  assert.equal(s.improvementPct, Math.round(((0.3725 - 0.26) / 0.3725) * 100));
  assert.equal(scoreboard([], 0).improvementPct, null);
});

test('canonical JSON is stable regardless of key order', () => {
  assert.equal(canonicalJson({ b: 1, a: { d: 2, c: [3, { f: 1, e: 0 }] } }), '{"a":{"c":[3,{"e":0,"f":1}],"d":2},"b":1}');
  assert.equal(canonicalJson({ a: undefined, b: null }), '{"b":null}');
});

test('sha256Hex matches node crypto and is bytes32-shaped', async () => {
  const v = verdict();
  const bytes = recordBytes(v);
  const expected = '0x' + createHash('sha256').update(bytes).digest('hex');
  const got = await sha256Hex(bytes);
  assert.equal(got, expected);
  assert.match(got, /^0x[0-9a-f]{64}$/);
});

test('outcome maps to the CallLedger enum', () => {
  assert.equal(outcomeToContract('survived'), 1);
  assert.equal(outcomeToContract('blew_up'), 2);
  assert.equal(outcomeToContract('ungraded'), 3);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import type { OnChainCall } from '../src/services/arcLedger.js';
import { FlowError, gradeCallFlow, lockCall, type FlowDeps } from '../src/services/callFlow.js';
import { recordBytes, sha256Hex, SAMPLE_INTERVAL_MS, type Grade, type PriceSample, type Verdict } from '../src/services/callRecord.js';
import type { RiskCheckResult } from '../src/services/riskCheck.js';

const REQ = ('0x' + 'ab'.repeat(32)) as `0x${string}`;
const T0 = Date.parse('2026-12-10T12:00:00.000Z');

function onChain(over: Partial<OnChainCall> = {}): OnChainCall {
  return {
    requestId: REQ,
    payer: '0x0000000000000000000000000000000000000001',
    paidAt: T0 / 1000,
    anchoredAt: 0,
    windowEndsAt: 0,
    gradedAt: 0,
    morseEntryId: 0,
    amount: 50_000_000_000_000_000n,
    status: 'Paid',
    outcome: 'None',
    verdictSha256: ('0x' + '00'.repeat(32)) as `0x${string}`,
    gradeSha256: ('0x' + '00'.repeat(32)) as `0x${string}`,
    ...over
  };
}

function risk(over: Partial<RiskCheckResult['parsed']> = {}): RiskCheckResult {
  return {
    parsed: { side: 'Long', asset: 'SUI', price: null, leverage: 10, isSuiTrackedAsset: true, regimeId: null, ...over },
    statelessConfidence: 84,
    calibration: {
      matchQuality: 'STRONG_MATCH',
      topCandidateSimilarity: 0.9,
      recalledMemory: null,
      statelessConfidence: 84,
      walrusConfidence: 40,
      calibratedLeverage: 3,
      walrusStance: 'CAPPED',
      walrusRationale: 'matched oct-navi-trap',
      shortExplanation: 'capped',
      policyApplied: 'strong',
      liveNaviApplied: true
    } as RiskCheckResult['calibration'],
    matchedMemoryIds: ['oct-navi-trap'],
    recall: { source: 'local_index', note: 'live relayer not configured' },
    navi: null,
    policyVersion: 'rt-arc-1'
  };
}

interface Harness {
  deps: FlowDeps;
  log: string[];
  store: Map<number, { verdict: Verdict; sha256: string; grade: Grade | null; gradeSha256: string | null }>;
  chain: { call: OnChainCall };
}

function harness(over: Partial<FlowDeps> = {}, chainCall = onChain()): Harness {
  const log: string[] = [];
  const store: Harness['store'] = new Map();
  const chain = { call: chainCall };
  const deps: FlowDeps = {
    readCall: async () => chain.call,
    runRiskCheck: async () => risk(),
    fetchSpotPrice: async () => 1.0,
    fetchWindowSamples: async (_a, _s, start, end) => {
      const out: PriceSample[] = [];
      for (let t = start; t <= end; t += SAMPLE_INTERVAL_MS) out.push({ at: t, price: 0.95 });
      return out;
    },
    priceSourceId: 'test-feed',
    isSupportedAsset: (a) => a === 'SUI',
    writeVerdict: async (v) => {
      const sha = await sha256Hex(recordBytes(v));
      const id = store.size;
      store.set(id, { verdict: v, sha256: sha, grade: null, gradeSha256: null });
      log.push(`morse:verdict:${id}`);
      return { entryId: id, sha256: sha, suiDigest: 'D1' };
    },
    appendGrade: async (id, g) => {
      const sha = await sha256Hex(recordBytes(g));
      const s = store.get(id)!;
      s.grade = g;
      s.gradeSha256 = sha;
      log.push(`morse:grade:${id}`);
      return { sha256: sha, suiDigest: 'D2' };
    },
    readStoredVerdict: async (id) => {
      const s = store.get(id);
      if (!s) throw new Error('no entry');
      return s;
    },
    anchor: async (_r, id, sha, end) => {
      chain.call = { ...chain.call, status: 'Anchored', morseEntryId: id, verdictSha256: sha, windowEndsAt: end / 1000 };
      log.push('arc:anchor');
      return '0xa1';
    },
    recordGrade: async (_r, outcome, sha) => {
      chain.call = { ...chain.call, status: 'Graded', outcome: outcome === 1 ? 'Survived' : outcome === 2 ? 'BlewUp' : 'Ungraded', gradeSha256: sha };
      log.push(`arc:grade:${outcome}`);
      return '0xa2';
    },
    refund: async () => {
      log.push('arc:refund');
      return '0xf1';
    },
    newCallId: () => 'call-1',
    ...over
  };
  return { deps, log, store, chain };
}

test('lock: happy path writes to Walrus before anchoring on Arc', async () => {
  const h = harness();
  const out = await lockCall(h.deps, { requestId: REQ, trade: 'Long SUI 10x', now: T0 });
  assert.deepEqual(h.log, ['morse:verdict:0', 'arc:anchor']);
  assert.equal(out.verdict.cappedLeverage, 3);
  assert.equal(out.verdict.confidenceWithMemory, 40);
  assert.equal(out.verdict.confidenceWithout, 84);
  assert.equal(out.verdict.arcRequestId, REQ);
  assert.equal(out.verdict.priceSource, 'test-feed');
  assert.equal(h.chain.call.verdictSha256, out.morse.sha256);
});

test('lock: refuses unpaid, reused and refunded payments without refunding', async () => {
  for (const [status, code] of [['None', 402], ['Anchored', 409], ['Graded', 409], ['Refunded', 409]] as const) {
    const h = harness({}, onChain({ status }));
    await assert.rejects(lockCall(h.deps, { requestId: REQ, trade: 'Long SUI 10x', now: T0 }), (e: unknown) => {
      assert.ok(e instanceof FlowError);
      assert.equal(e.status, code);
      assert.equal(e.refund, null);
      return true;
    });
    assert.deepEqual(h.log, []);
  }
});

test('lock: every failure after payment refunds and never anchors', async () => {
  const cases: Array<[string, Partial<FlowDeps>, string]> = [
    ['risk check throws', { runRiskCheck: async () => { throw new Error('boom'); } }, 'Risk check failed'],
    ['unsupported asset', { runRiskCheck: async () => risk({ asset: 'PEPE' }) }, "can't be graded"],
    ['price feed down', { fetchSpotPrice: async () => { throw new Error('HTTP 451'); } }, 'live price'],
    ['morse write fails', { writeVerdict: async () => { throw new Error('NotEnoughBlobConfirmations'); } }, 'lock the verdict on Walrus'],
    ['arc anchor fails', { anchor: async () => { throw new Error('reverted'); } }, "couldn't be locked on Arc"]
  ];
  for (const [name, over, expected] of cases) {
    const h = harness(over);
    await assert.rejects(lockCall(h.deps, { requestId: REQ, trade: 'Long SUI 10x', now: T0 }), (e: unknown) => {
      assert.ok(e instanceof FlowError, name);
      assert.match(e.message, new RegExp(expected), name);
      assert.equal(e.refund?.refunded, true, name);
      assert.equal(e.refund?.txHash, '0xf1', name);
      return true;
    });
    assert.ok(h.log.includes('arc:refund'), name);
    assert.ok(!h.log.includes('arc:anchor') || name === 'arc anchor fails', name);
  }
});

test('lock: bad trade text refunds', async () => {
  const h = harness();
  await assert.rejects(lockCall(h.deps, { requestId: REQ, trade: '   ', now: T0 }), /1 to 280/);
  assert.deepEqual(h.log, ['arc:refund']);
});

test('lock: a failed refund tells the user how to self-refund', async () => {
  const h = harness({
    writeVerdict: async () => { throw new Error('down'); },
    refund: async () => { throw new Error('out of gas'); }
  });
  await assert.rejects(lockCall(h.deps, { requestId: REQ, trade: 'Long SUI 10x', now: T0 }), (e: unknown) => {
    assert.ok(e instanceof FlowError);
    assert.equal(e.refund?.refunded, false);
    assert.match(e.refund?.note ?? '', /refundSelf/);
    return true;
  });
});

test('grade: refuses before the window closes, then grades once', async () => {
  const h = harness();
  const locked = await lockCall(h.deps, { requestId: REQ, trade: 'Long SUI 10x', now: T0 });
  const end = Date.parse(locked.verdict.windowEndsAt);

  await assert.rejects(gradeCallFlow(h.deps, { requestId: REQ, now: end - 1 }), /still open/);

  const g = await gradeCallFlow(h.deps, { requestId: REQ, now: end + 1 });
  assert.equal(g.grade.outcome, 'survived');
  assert.equal(g.alreadyGraded, false);
  assert.deepEqual(h.log.slice(-2), ['morse:grade:0', 'arc:grade:1']);
  assert.equal(h.chain.call.gradeSha256, g.morse?.sha256);

  const again = await gradeCallFlow(h.deps, { requestId: REQ, now: end + 2 });
  assert.equal(again.alreadyGraded, true);
  assert.equal(h.log.filter((l) => l.startsWith('morse:grade')).length, 1);
});

test('grade: refuses when the Walrus verdict does not match the Arc fingerprint', async () => {
  const h = harness();
  const locked = await lockCall(h.deps, { requestId: REQ, trade: 'Long SUI 10x', now: T0 });
  h.store.get(0)!.sha256 = '0x' + 'ff'.repeat(32); // tampered
  await assert.rejects(
    gradeCallFlow(h.deps, { requestId: REQ, now: Date.parse(locked.verdict.windowEndsAt) + 1 }),
    /doesn't match/
  );
});

test('grade: a price outage asks for a retry instead of marking ungraded', async () => {
  const h = harness({ fetchWindowSamples: async () => { throw new Error('HTTP 503'); } });
  const locked = await lockCall(h.deps, { requestId: REQ, trade: 'Long SUI 10x', now: T0 });
  await assert.rejects(
    gradeCallFlow(h.deps, { requestId: REQ, now: Date.parse(locked.verdict.windowEndsAt) + 1 }),
    (e: unknown) => e instanceof FlowError && e.status === 503
  );
  assert.equal(h.store.get(0)!.grade, null);
});

test('grade: finishes a half-done grade without writing a third version', async () => {
  let failArc = true;
  const h = harness({});
  const baseRecord = h.deps.recordGrade;
  h.deps.recordGrade = async (...args) => {
    if (failArc) throw new Error('rpc timeout');
    return baseRecord(...args);
  };
  const locked = await lockCall(h.deps, { requestId: REQ, trade: 'Long SUI 10x', now: T0 });
  const after = Date.parse(locked.verdict.windowEndsAt) + 1;

  await assert.rejects(gradeCallFlow(h.deps, { requestId: REQ, now: after }), /Grading again will finish it/);
  failArc = false;
  const g = await gradeCallFlow(h.deps, { requestId: REQ, now: after });
  assert.equal(g.morse, null); // reused the stored grade
  assert.equal(h.log.filter((l) => l.startsWith('morse:grade')).length, 1);
  assert.equal(h.chain.call.status, 'Graded');
});

test('grade: blow-up is recorded as outcome 2', async () => {
  const h = harness({
    fetchWindowSamples: async (_a, _s, start, end) => {
      const out: PriceSample[] = [];
      for (let t = start; t <= end; t += SAMPLE_INTERVAL_MS) out.push({ at: t, price: t > start + 3_600_000 ? 0.5 : 1 });
      return out;
    }
  });
  const locked = await lockCall(h.deps, { requestId: REQ, trade: 'Long SUI 10x', now: T0 });
  const g = await gradeCallFlow(h.deps, { requestId: REQ, now: Date.parse(locked.verdict.windowEndsAt) + 1 });
  assert.equal(g.grade.outcome, 'blew_up');
  assert.equal(h.chain.call.outcome, 'BlewUp');
});

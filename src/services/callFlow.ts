/**
 * The two server flows, with every outside system passed in, so the rules can
 * be tested without a network:
 *
 *   lockCall   paid check -> risk check -> verdict written to Morse -> anchored on Arc
 *              Any failure before the anchor refunds the payer at once.
 *
 *   gradeCall  window closed -> verdict re-read and matched to the Arc fingerprint
 *              -> real price candles -> grade appended to Morse -> recorded on Arc
 */

import type { Hex } from 'viem';
import type { OnChainCall } from './arcLedger.js';
import { buildVerdict, gradeCall as gradeVerdict, outcomeToContract, type Grade, type PriceSample, type Side, type Verdict } from './callRecord.js';
import type { RiskCheckResult } from './riskCheck.js';

export interface FlowDeps {
  readCall(requestId: Hex): Promise<OnChainCall>;
  runRiskCheck(trade: string): Promise<RiskCheckResult>;
  fetchSpotPrice(asset: string): Promise<number>;
  fetchWindowSamples(asset: string, side: Side, startMs: number, endMs: number): Promise<PriceSample[]>;
  priceSourceId: string;
  isSupportedAsset(asset: string): boolean;
  writeVerdict(v: Verdict): Promise<{ entryId: number; sha256: string; suiDigest: string }>;
  appendGrade(entryId: number, g: Grade): Promise<{ sha256: string; suiDigest: string }>;
  readStoredVerdict(entryId: number): Promise<{ verdict: Verdict; sha256: string; grade: Grade | null; gradeSha256: string | null }>;
  anchor(requestId: Hex, entryId: number, sha: Hex, windowEndsAtMs: number): Promise<Hex>;
  recordGrade(requestId: Hex, outcome: 1 | 2 | 3, sha: Hex): Promise<Hex>;
  refund(requestId: Hex): Promise<Hex>;
  newCallId(): string;
}

/** A failure the user should see, with the HTTP status to send. */
export class FlowError extends Error {
  readonly status: number;
  readonly refund: { refunded: boolean; txHash: Hex | null; note: string } | null;
  constructor(status: number, message: string, refund: FlowError['refund'] = null) {
    super(message);
    this.name = 'FlowError';
    this.status = status;
    this.refund = refund;
  }
}

function msg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// ------------------------------------------------------------------ lock

export interface LockedCall {
  requestId: Hex;
  verdict: Verdict;
  risk: RiskCheckResult;
  morse: { entryId: number; sha256: string; suiDigest: string };
  arcAnchorTx: Hex;
}

export async function lockCall(
  deps: FlowDeps,
  input: { requestId: Hex; trade: string; now: number }
): Promise<LockedCall> {
  const { requestId, trade } = input;
  const trimmed = trade.trim();

  const onChain = await deps.readCall(requestId);
  if (onChain.status === 'None') {
    throw new FlowError(402, 'No payment found for this request ID. Pay first, then send the same ID.');
  }
  if (onChain.status === 'Anchored' || onChain.status === 'Graded') {
    throw new FlowError(409, 'This payment already has a locked verdict. Open its verify page instead.');
  }
  if (onChain.status === 'Refunded') {
    throw new FlowError(409, 'This payment was refunded. Pay again with a new request ID.');
  }

  // From here the user has paid and nothing is locked: every failure refunds.
  const refundWith = async (status: number, reason: string): Promise<never> => {
    try {
      const tx = await deps.refund(requestId);
      throw new FlowError(status, reason, { refunded: true, txHash: tx, note: 'Your fee was sent back.' });
    } catch (err) {
      if (err instanceof FlowError) throw err;
      throw new FlowError(status, reason, {
        refunded: false,
        txHash: null,
        note: `Automatic refund failed (${msg(err)}). You can take the fee back yourself 15 minutes after paying with refundSelf on the contract.`
      });
    }
  };

  if (trimmed.length === 0 || trimmed.length > 280) {
    return refundWith(400, 'Describe the trade in 1 to 280 characters, e.g. "Long SUI 5x".');
  }

  let risk: RiskCheckResult;
  try {
    risk = await deps.runRiskCheck(trimmed);
  } catch (err) {
    return refundWith(502, `Risk check failed: ${msg(err)}`);
  }
  if (!deps.isSupportedAsset(risk.parsed.asset)) {
    return refundWith(400, `${risk.parsed.asset} can't be graded yet, so it can't be checked.`);
  }

  let price: number;
  try {
    price = await deps.fetchSpotPrice(risk.parsed.asset);
  } catch (err) {
    return refundWith(502, `Couldn't get a live price: ${msg(err)}`);
  }

  const verdict = buildVerdict({
    callId: deps.newCallId(),
    now: input.now,
    asset: risk.parsed.asset,
    side: risk.parsed.side,
    proposedLeverage: risk.parsed.leverage,
    cappedLeverage: Math.min(risk.parsed.leverage, risk.calibration.calibratedLeverage),
    confidenceWithMemory: risk.calibration.walrusConfidence,
    confidenceWithout: risk.statelessConfidence,
    priceAtCall: price,
    priceSource: deps.priceSourceId,
    matchedMemoryIds: risk.matchedMemoryIds,
    policyVersion: risk.policyVersion,
    arcRequestId: requestId
  });

  let morse: LockedCall['morse'];
  try {
    morse = await deps.writeVerdict(verdict);
  } catch (err) {
    return refundWith(502, `Couldn't lock the verdict on Walrus: ${msg(err)}`);
  }

  let arcAnchorTx: Hex;
  try {
    arcAnchorTx = await deps.anchor(requestId, morse.entryId, morse.sha256 as Hex, Date.parse(verdict.windowEndsAt));
  } catch (err) {
    return refundWith(
      502,
      `The verdict was saved to Walrus (entry ${morse.entryId}) but couldn't be locked on Arc: ${msg(err)}. It won't count.`
    );
  }

  return { requestId, verdict, risk, morse, arcAnchorTx };
}

// ------------------------------------------------------------------ grade

export interface GradedCall {
  requestId: Hex;
  verdict: Verdict;
  grade: Grade;
  morse: { sha256: string; suiDigest: string } | null; // null when the grade already existed
  arcGradeTx: Hex | null;
  alreadyGraded: boolean;
}

export async function gradeCallFlow(
  deps: FlowDeps,
  input: { requestId: Hex; now: number }
): Promise<GradedCall> {
  const { requestId, now } = input;
  const onChain = await deps.readCall(requestId);

  if (onChain.status === 'None' || onChain.status === 'Paid' || onChain.status === 'Refunded') {
    throw new FlowError(404, 'There is no locked verdict for this request ID.');
  }
  if (now < onChain.windowEndsAt * 1000) {
    throw new FlowError(
      409,
      `The window is still open until ${new Date(onChain.windowEndsAt * 1000).toISOString()}. It can't be graded early.`
    );
  }

  const stored = await deps.readStoredVerdict(onChain.morseEntryId);
  if (stored.sha256.toLowerCase() !== onChain.verdictSha256.toLowerCase()) {
    throw new FlowError(
      500,
      `The verdict on Walrus doesn't match the fingerprint locked on Arc (${stored.sha256} vs ${onChain.verdictSha256}). Refusing to grade.`
    );
  }

  if (onChain.status === 'Graded') {
    if (!stored.grade) {
      throw new FlowError(500, 'Arc says this call is graded but Walrus has no grade for it.');
    }
    return { requestId, verdict: stored.verdict, grade: stored.grade, morse: null, arcGradeTx: null, alreadyGraded: true };
  }

  // A grade on Walrus without one on Arc means an earlier run stopped halfway: finish it, don't add a third version.
  let grade: Grade;
  let gradeSha: string;
  let morse: GradedCall['morse'] = null;
  if (stored.grade && stored.gradeSha256) {
    grade = stored.grade;
    gradeSha = stored.gradeSha256;
  } else {
    const start = Date.parse(stored.verdict.createdAt);
    const end = Date.parse(stored.verdict.windowEndsAt);
    let samples: PriceSample[];
    try {
      samples = await deps.fetchWindowSamples(stored.verdict.asset, stored.verdict.side, start, end);
    } catch (err) {
      // A price outage is temporary: don't burn the call as "ungraded", ask for a retry.
      throw new FlowError(503, `Price source unavailable, try grading again shortly: ${msg(err)}`);
    }
    grade = gradeVerdict(stored.verdict, samples, now, deps.priceSourceId);
    try {
      morse = await deps.appendGrade(onChain.morseEntryId, grade);
    } catch (err) {
      throw new FlowError(502, `Couldn't append the grade on Walrus: ${msg(err)}`);
    }
    gradeSha = morse.sha256;
  }

  let arcGradeTx: Hex;
  try {
    arcGradeTx = await deps.recordGrade(requestId, outcomeToContract(grade.outcome), gradeSha as Hex);
  } catch (err) {
    throw new FlowError(502, `Grade saved on Walrus but not recorded on Arc yet: ${msg(err)}. Grading again will finish it.`);
  }

  return { requestId, verdict: stored.verdict, grade, morse, arcGradeTx, alreadyGraded: false };
}

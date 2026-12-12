/**
 * Reads the public track record: every call on Walrus, joined with its Arc
 * state. Used by the scoreboard and the "grade everything that's due" job.
 */

import type { Hex } from 'viem';
import { readCall, type OnChainCall } from './arcLedger.js';
import { scoreboard, type Grade, type Scoreboard, type Verdict } from './callRecord.js';
import { listCallEntryIds, morseReadContext, readStoredCall, type MorseReadContext } from './morseRead.js';

export interface IndexedCall {
  entryId: number;
  requestId: Hex | null;
  verdict: Verdict;
  grade: Grade | null;
  arc: OnChainCall | null;
  /** Fingerprints match between Walrus and Arc. */
  verdictMatches: boolean | null;
  gradeMatches: boolean | null;
  dueForGrading: boolean;
  problem: string | null;
}

export async function indexCalls(
  opts: { limit?: number; now?: number; ctx?: MorseReadContext } = {}
): Promise<{ calls: IndexedCall[]; scoreboard: Scoreboard }> {
  const ctx = opts.ctx ?? morseReadContext();
  const now = opts.now ?? Date.now();
  const ids = await listCallEntryIds(ctx);
  const recent = ids.slice(-(opts.limit ?? 50)).reverse(); // newest first

  const calls = await Promise.all(
    recent.map(async (entryId): Promise<IndexedCall> => {
      const stored = await readStoredCall(ctx, entryId);
      const requestId = (stored.verdict.arcRequestId as Hex | null) ?? null;
      let arc: OnChainCall | null = null;
      let problem: string | null = null;
      if (requestId) {
        try {
          arc = await readCall(requestId);
        } catch (err) {
          problem = `Arc read failed: ${err instanceof Error ? err.message : String(err)}`;
        }
      } else {
        problem = 'Verdict has no Arc request ID';
      }
      const anchored = arc && (arc.status === 'Anchored' || arc.status === 'Graded');
      const verdictMatches = anchored ? arc!.verdictSha256.toLowerCase() === stored.verdictSha256.toLowerCase() : null;
      const gradeMatches =
        arc?.status === 'Graded' && stored.gradeSha256
          ? arc.gradeSha256.toLowerCase() === stored.gradeSha256.toLowerCase()
          : null;
      if (anchored && arc!.morseEntryId !== entryId) problem = `Arc points at entry ${arc!.morseEntryId}, not ${entryId}`;
      if (verdictMatches === false) problem = 'Verdict on Walrus does not match the fingerprint on Arc';
      if (stored.versionCount > 2) problem = `Entry has ${stored.versionCount} versions (expected at most 2)`;
      return {
        entryId,
        requestId,
        verdict: stored.verdict,
        grade: stored.grade,
        arc,
        verdictMatches,
        gradeMatches,
        dueForGrading: !!arc && arc.status === 'Anchored' && now >= arc.windowEndsAt * 1000,
        problem
      };
    })
  );

  // Only calls that were really anchored on Arc count toward the record.
  const counted = calls.filter((c) => c.verdictMatches === true);
  const grades = counted.map((c) => c.grade).filter((g): g is Grade => g !== null);
  return { calls, scoreboard: scoreboard(grades, counted.length) };
}

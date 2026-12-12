/**
 * Read side of the call records on Walrus (via Morse). Safe for the browser:
 * the Verify page uses this to read records itself, without our server.
 *
 * Each call is one entry in the "calls" collection:
 *   version 0  the verdict
 *   version 1  the grade (once graded)
 */

import {
  HttpAggregatorReadAdapter,
  morseConfig,
  RpcPublicationReader
} from '@arcadiasystems/morse-sdk';
import type { Entry, PublicationId } from '@arcadiasystems/morse-sdk';
import { SuiGrpcClient } from '@mysten/sui/grpc';

import type { Grade, Verdict } from './callRecord.js';
import { sha256Hex } from './callRecord.js';
import { readEnv } from './env.js';

/** Walrus/Sui network for the call records. Set MORSE_NETWORK (and VITE_MORSE_NETWORK) to "mainnet" to switch. */
export const MORSE_NETWORK: 'testnet' | 'mainnet' = readEnv('MORSE_NETWORK') === 'mainnet' ? 'mainnet' : 'testnet';
export const WALRUS_NETWORK_LABEL = MORSE_NETWORK === 'mainnet' ? 'Walrus Mainnet' : 'Walrus Testnet';

export function suiscanUrl(kind: 'tx' | 'object', id: string): string {
  return `https://suiscan.xyz/${MORSE_NETWORK}/${kind}/${id}`;
}
export const CALLS_COLLECTION = 'calls';

export class MorseCallsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MorseCallsError';
  }
}

export function morseEnv(name: string): string {
  const v = readEnv(name);
  if (!v) throw new MorseCallsError(`${name} is not set`);
  return v;
}

export function describeError(err: unknown): string {
  return err instanceof Error ? `${err.name}: ${err.message}` : String(err);
}

// ------------------------------------------------------------------ reads

export interface MorseReadContext {
  config: ReturnType<typeof morseConfig>;
  reader: RpcPublicationReader;
  aggregator: HttpAggregatorReadAdapter;
  publicationId: PublicationId;
}

export function morseReadContext(): MorseReadContext {
  const config = morseConfig({ network: MORSE_NETWORK });
  const client = new SuiGrpcClient({ network: MORSE_NETWORK, baseUrl: config.rpcUrl });
  return {
    config,
    reader: RpcPublicationReader.fromMorseConfig(config, client),
    aggregator: HttpAggregatorReadAdapter.fromMorseConfig(config, client),
    publicationId: morseEnv('MORSE_PUBLICATION_ID') as PublicationId
  };
}

export interface StoredCall {
  entryId: number;
  verdict: Verdict;
  verdictSha256: string;
  grade: Grade | null;
  gradeSha256: string | null;
  /** More than two versions would mean someone appended extra data. Shown on the verify page. */
  versionCount: number;
}

async function readJson<T>(ctx: MorseReadContext, entry: Entry, index: number): Promise<{ value: T; sha: string }> {
  const rev = entry.revisions[index];
  if (!rev) throw new MorseCallsError(`entry ${entry.id} has no version ${index}`);
  if (rev.encrypted) throw new MorseCallsError(`entry ${entry.id} version ${index} is encrypted`);
  const bytes = await ctx.aggregator.readBlobRef(rev.blobRef);
  const sha = await sha256Hex(bytes);
  try {
    return { value: JSON.parse(new TextDecoder().decode(bytes)) as T, sha };
  } catch {
    throw new MorseCallsError(`entry ${entry.id} version ${index} is not valid JSON`);
  }
}

export async function readStoredCall(ctx: MorseReadContext, entryId: number): Promise<StoredCall> {
  let entry: Entry;
  try {
    entry = await ctx.reader.getEntry(ctx.publicationId, CALLS_COLLECTION, entryId);
  } catch (err) {
    throw new MorseCallsError(`could not read Morse entry ${entryId}: ${describeError(err)}`);
  }
  const v = await readJson<Verdict>(ctx, entry, 0);
  if (v.value?.kind !== 'roguetrader.verdict') {
    throw new MorseCallsError(`entry ${entryId} version 0 is not a RogueTrader verdict`);
  }
  let grade: Grade | null = null;
  let gradeSha: string | null = null;
  if (entry.revisions.length > 1) {
    const g = await readJson<Grade>(ctx, entry, 1);
    if (g.value?.kind !== 'roguetrader.grade') {
      throw new MorseCallsError(`entry ${entryId} version 1 is not a RogueTrader grade`);
    }
    grade = g.value;
    gradeSha = g.sha;
  }
  return {
    entryId,
    verdict: v.value,
    verdictSha256: v.sha,
    grade,
    gradeSha256: gradeSha,
    versionCount: entry.revisions.length
  };
}

/** Every entry ID in the calls collection, oldest first (listEntries is not time-ordered). */
export async function listCallEntryIds(ctx: MorseReadContext): Promise<number[]> {
  const ids: number[] = [];
  for await (const entry of ctx.reader.scanEntries(ctx.publicationId, CALLS_COLLECTION)) {
    ids.push(Number(entry.id));
  }
  return ids.sort((a, b) => a - b);
}


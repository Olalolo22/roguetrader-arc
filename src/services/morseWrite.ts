/**
 * Write side of the call records on Walrus (via Morse). Server-only: it holds
 * SERVER_SUI_PRIVATE_KEY, which carries a PublisherCap issued by the
 * publication owner (see spikes/morse/setup.ts).
 */

import {
  addEntryFromBytes,
  DefaultWalrusWriteAdapter,
  KeypairAdapter,
  morseConfig,
  publishDirect
} from '@arcadiasystems/morse-sdk';
import type { PublicationId, PublisherCapId } from '@arcadiasystems/morse-sdk';
import { SuiGrpcClient } from '@mysten/sui/grpc';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';

import type { Grade, Verdict } from './callRecord.js';
import { recordBytes, sha256Hex } from './callRecord.js';
import { readEnv } from './env.js';
import { CALLS_COLLECTION, describeError, MORSE_NETWORK, MorseCallsError, morseEnv } from './morseRead.js';

const CONTENT_TYPE = 'application/json';
// Keep each record readable for about a month: testnet epochs are 1 day,
// mainnet epochs are 2 weeks. MORSE_EPOCHS overrides.
const EPOCHS = Number(readEnv('MORSE_EPOCHS')) || (MORSE_NETWORK === 'mainnet' ? 2 : 30);
const UPLOAD = { epochs: EPOCHS, deletable: true } as const;

// ------------------------------------------------------------------ server writes

export interface MorseWriter {
  writeVerdict(verdict: Verdict): Promise<{ entryId: number; sha256: string; suiDigest: string }>;
  appendGrade(entryId: number, grade: Grade): Promise<{ sha256: string; suiDigest: string }>;
}

export function morseServerWriter(): MorseWriter {
  const config = morseConfig({ network: MORSE_NETWORK });
  const client = new SuiGrpcClient({ network: MORSE_NETWORK, baseUrl: config.rpcUrl });

  let keypair: Ed25519Keypair;
  try {
    keypair = Ed25519Keypair.fromSecretKey(morseEnv('SERVER_SUI_PRIVATE_KEY'));
  } catch (err) {
    if (err instanceof MorseCallsError) throw err;
    throw new MorseCallsError(`SERVER_SUI_PRIVATE_KEY is not a valid Ed25519 key: ${describeError(err)}`);
  }
  const adapter = new KeypairAdapter(keypair, client);
  const relay = readEnv('WALRUS_UPLOAD_RELAY');
  const walrus = DefaultWalrusWriteAdapter.fromConfig(
    relay
      ? {
          network: MORSE_NETWORK,
          suiClient: client,
          uploadRelay: {
            host: relay === '1' ? `https://upload-relay.${MORSE_NETWORK}.walrus.space` : relay,
            sendTip: { max: 10_000_000 }
          }
        }
      : { network: MORSE_NETWORK, suiClient: client },
    keypair
  );
  const publicationId = morseEnv('MORSE_PUBLICATION_ID') as PublicationId;
  const publisherCapId = morseEnv('MORSE_PUBLISHER_CAP_ID') as PublisherCapId;

  return {
    async writeVerdict(verdict) {
      const bytes = recordBytes(verdict);
      try {
        const res = await addEntryFromBytes(adapter, config, {
          walrus,
          publicationId,
          publisherCapId,
          collectionName: CALLS_COLLECTION,
          name: verdict.callId,
          bytes,
          contentType: CONTENT_TYPE,
          upload: UPLOAD
        });
        return { entryId: Number(res.entryId), sha256: await sha256Hex(bytes), suiDigest: res.digest };
      } catch (err) {
        throw new MorseCallsError(`verdict write failed: ${describeError(err)}`);
      }
    },

    async appendGrade(entryId, grade) {
      const bytes = recordBytes(grade);
      try {
        const blob = await walrus.uploadBlob(bytes, UPLOAD);
        const res = await publishDirect(adapter, config, {
          publicationId,
          publisherCapId,
          collectionName: CALLS_COLLECTION,
          entryId,
          blobObjectId: blob.blobObjectId,
          contentType: CONTENT_TYPE
        });
        return { sha256: await sha256Hex(bytes), suiDigest: res.digest };
      } catch (err) {
        throw new MorseCallsError(`grade write failed for entry ${entryId}: ${describeError(err)}`);
      }
    }
  };
}

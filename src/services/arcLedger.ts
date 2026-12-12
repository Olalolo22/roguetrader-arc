/**
 * Arc side of RogueTrader: reads and writes the CallLedger contract.
 *
 * Server-only for writes (it holds SERVER_EVM_PRIVATE_KEY). The read helpers
 * work in the browser too, for the "Verify this call" page.
 *
 * Amounts are native USDC with 18 decimals. Nothing here touches the 6-decimal
 * ERC-20 view of USDC.
 */

import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  type Hex,
  type PublicClient
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { readEnv } from './env.ts';

export const arcTestnet = defineChain({
  id: 5042002,
  name: 'Arc Testnet',
  nativeCurrency: { name: 'USDC', symbol: 'USDC', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.testnet.arc.io'] } },
  blockExplorers: { default: { name: 'Arc Explorer', url: 'https://explorer.testnet.arc.io' } },
  testnet: true
});

export const CALL_LEDGER_ABI = [
  {
    type: 'function',
    name: 'pay',
    stateMutability: 'payable',
    inputs: [{ name: 'requestId', type: 'bytes32' }],
    outputs: []
  },
  {
    type: 'function',
    name: 'anchor',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'requestId', type: 'bytes32' },
      { name: 'morseEntryId', type: 'uint64' },
      { name: 'verdictSha256', type: 'bytes32' },
      { name: 'windowEndsAt', type: 'uint64' }
    ],
    outputs: []
  },
  {
    type: 'function',
    name: 'grade',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'requestId', type: 'bytes32' },
      { name: 'outcome', type: 'uint8' },
      { name: 'gradeSha256', type: 'bytes32' }
    ],
    outputs: []
  },
  {
    type: 'function',
    name: 'refundByServer',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'requestId', type: 'bytes32' }],
    outputs: []
  },
  {
    type: 'function',
    name: 'fee',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }]
  },
  {
    type: 'function',
    name: 'getCall',
    stateMutability: 'view',
    inputs: [{ name: 'requestId', type: 'bytes32' }],
    outputs: [
      {
        name: '',
        type: 'tuple',
        components: [
          { name: 'payer', type: 'address' },
          { name: 'paidAt', type: 'uint64' },
          { name: 'anchoredAt', type: 'uint64' },
          { name: 'windowEndsAt', type: 'uint64' },
          { name: 'gradedAt', type: 'uint64' },
          { name: 'morseEntryId', type: 'uint64' },
          { name: 'amount', type: 'uint128' },
          { name: 'status', type: 'uint8' },
          { name: 'outcome', type: 'uint8' },
          { name: 'verdictSha256', type: 'bytes32' },
          { name: 'gradeSha256', type: 'bytes32' }
        ]
      }
    ]
  },
  {
    type: 'event',
    name: 'VerdictAnchored',
    inputs: [
      { name: 'requestId', type: 'bytes32', indexed: true },
      { name: 'morseEntryId', type: 'uint64', indexed: true },
      { name: 'verdictSha256', type: 'bytes32', indexed: false },
      { name: 'windowEndsAt', type: 'uint64', indexed: false }
    ]
  }
] as const;

export const CALL_STATUS = ['None', 'Paid', 'Anchored', 'Graded', 'Refunded'] as const;
export type CallStatus = (typeof CALL_STATUS)[number];
export const CALL_OUTCOME = ['None', 'Survived', 'BlewUp', 'Ungraded'] as const;

export interface OnChainCall {
  requestId: Hex;
  payer: Hex;
  paidAt: number; // seconds
  anchoredAt: number;
  windowEndsAt: number;
  gradedAt: number;
  morseEntryId: number;
  amount: bigint; // 18-decimal native USDC
  status: CallStatus;
  outcome: (typeof CALL_OUTCOME)[number];
  verdictSha256: Hex;
  gradeSha256: Hex;
}

export class ArcLedgerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ArcLedgerError';
  }
}

const REQUEST_ID_RE = /^0x[0-9a-fA-F]{64}$/;

export function assertRequestId(value: unknown): Hex {
  if (typeof value !== 'string' || !REQUEST_ID_RE.test(value)) {
    throw new ArcLedgerError('requestId must be 0x followed by 64 hex characters');
  }
  return value.toLowerCase() as Hex;
}

export function ledgerAddress(raw = readEnv('CALL_LEDGER_ADDRESS')): Hex {
  if (!raw || !/^0x[0-9a-fA-F]{40}$/.test(raw)) {
    throw new ArcLedgerError('CALL_LEDGER_ADDRESS is not set to a valid address');
  }
  return raw as Hex;
}

export function arcPublicClient(rpcUrl = readEnv('ARC_RPC_URL')): PublicClient {
  return createPublicClient({ chain: arcTestnet, transport: http(rpcUrl) }) as PublicClient;
}

export async function readCall(
  requestId: Hex,
  client: PublicClient = arcPublicClient(),
  address: Hex = ledgerAddress()
): Promise<OnChainCall> {
  const c = await client.readContract({
    address,
    abi: CALL_LEDGER_ABI,
    functionName: 'getCall',
    args: [requestId]
  });
  return {
    requestId,
    payer: c.payer,
    paidAt: Number(c.paidAt),
    anchoredAt: Number(c.anchoredAt),
    windowEndsAt: Number(c.windowEndsAt),
    gradedAt: Number(c.gradedAt),
    morseEntryId: Number(c.morseEntryId),
    amount: c.amount,
    status: CALL_STATUS[c.status] ?? 'None',
    outcome: CALL_OUTCOME[c.outcome] ?? 'None',
    verdictSha256: c.verdictSha256,
    gradeSha256: c.gradeSha256
  };
}

// ------------------------------------------------------------------ server writes

export interface ArcWriter {
  anchor(requestId: Hex, morseEntryId: number, verdictSha256: Hex, windowEndsAtMs: number): Promise<Hex>;
  grade(requestId: Hex, outcome: 1 | 2 | 3, gradeSha256: Hex): Promise<Hex>;
  refund(requestId: Hex): Promise<Hex>;
}

export function arcServerWriter(): ArcWriter {
  const pk = readEnv('SERVER_EVM_PRIVATE_KEY');
  if (!pk || !/^0x[0-9a-fA-F]{64}$/.test(pk)) {
    throw new ArcLedgerError('SERVER_EVM_PRIVATE_KEY is not set to a 0x-prefixed private key');
  }
  const account = privateKeyToAccount(pk as Hex);
  const rpc = readEnv('ARC_RPC_URL');
  const wallet = createWalletClient({ account, chain: arcTestnet, transport: http(rpc) });
  const reader = arcPublicClient(rpc);
  const address = ledgerAddress();

  async function send(
    functionName: 'anchor' | 'grade' | 'refundByServer',
    args: readonly unknown[]
  ): Promise<Hex> {
    try {
      // simulate first so a revert comes back with the contract's own reason
      const { request } = await reader.simulateContract({
        account,
        address,
        abi: CALL_LEDGER_ABI,
        functionName,
        args
      } as never);
      const hash = await wallet.writeContract(request as never);
      const receipt = await reader.waitForTransactionReceipt({ hash, timeout: 60_000 });
      if (receipt.status !== 'success') {
        throw new ArcLedgerError(`${functionName} transaction ${hash} reverted`);
      }
      return hash;
    } catch (err) {
      if (err instanceof ArcLedgerError) throw err;
      const msg =
        (err as { shortMessage?: string }).shortMessage ??
        (err instanceof Error ? err.message : String(err));
      throw new ArcLedgerError(`${functionName} failed on Arc: ${msg}`);
    }
  }

  return {
    anchor: (requestId, morseEntryId, verdictSha256, windowEndsAtMs) =>
      send('anchor', [requestId, BigInt(morseEntryId), verdictSha256, BigInt(Math.floor(windowEndsAtMs / 1000))]),
    grade: (requestId, outcome, gradeSha256) => send('grade', [requestId, outcome, gradeSha256]),
    refund: (requestId) => send('refundByServer', [requestId])
  };
}

export function arcTxUrl(hash: string): string {
  return `${arcTestnet.blockExplorers.default.url}/tx/${hash}`;
}

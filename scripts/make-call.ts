/**
 * Make a real paid call from the terminal (no UI needed). Use it to start the
 * track record early.
 *
 *   node --env-file=.env scripts/make-call.ts "Long SUI 10x"
 *   node --env-file=.env scripts/make-call.ts --grade 0x<requestId>
 *
 * Env: PAYER_EVM_PRIVATE_KEY (a wallet with Arc testnet USDC, NOT the server key),
 *      CALL_LEDGER_ADDRESS, APP_URL (e.g. https://roguetrader.vercel.app)
 */
import { randomBytes } from 'node:crypto';
import { createWalletClient, http, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { arcPublicClient, arcTestnet, arcTxUrl, CALL_LEDGER_ABI, ledgerAddress } from '../src/services/arcLedger.js';

function need(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) {
    console.error(`${name} is not set`);
    process.exit(1);
  }
  return v;
}

async function post(path: string, body: unknown) {
  const res = await fetch(`${need('APP_URL').replace(/\/$/, '')}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const json = await res.json().catch(() => ({}));
  console.log(`HTTP ${res.status}`);
  console.log(JSON.stringify(json, null, 2));
  if (!res.ok) process.exit(1);
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--grade') {
    await post('/api/arc/grade', { requestId: args[1] });
    return;
  }
  const trade = args.join(' ').trim();
  if (!trade) {
    console.error('Usage: scripts/make-call.ts "Long SUI 10x"');
    process.exit(1);
  }

  const account = privateKeyToAccount(need('PAYER_EVM_PRIVATE_KEY') as Hex);
  const address = ledgerAddress();
  const reader = arcPublicClient();
  const wallet = createWalletClient({ account, chain: arcTestnet, transport: http(process.env.ARC_RPC_URL) });

  const fee = await reader.readContract({ address, abi: CALL_LEDGER_ABI, functionName: 'fee' });
  const requestId = `0x${randomBytes(32).toString('hex')}` as Hex;
  console.log(`paying ${Number(fee) / 1e18} USDC for request ${requestId}`);

  const hash = await wallet.writeContract({
    address,
    abi: CALL_LEDGER_ABI,
    functionName: 'pay',
    args: [requestId],
    value: fee
  });
  const receipt = await reader.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') {
    console.error(`payment reverted: ${arcTxUrl(hash)}`);
    process.exit(1);
  }
  console.log(`paid: ${arcTxUrl(hash)}\nlocking verdict…`);
  await post('/api/arc/check', { requestId, trade });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

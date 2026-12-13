/**
 * Run the 30-day replay and write public/replay/replay.json.
 *
 *   npm run replay                 # last 30 days, a check every 6 hours
 *   npm run replay -- --days 14    # a shorter period
 *
 * Needs only internet access to Binance's public market data. No keys, no
 * payments, and nothing is written to Walrus or Arc: the replay is kept
 * separate from the live record on purpose.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { DEFAULT_WINDOW_MS } from '../src/services/callRecord.js';
import { CANDLE_MS, fetchCandles, PRICE_SOURCE_ID, SUPPORTED_ASSETS, type Candle } from '../src/services/priceFeed.js';
import { defaultReplayTrades, REPLAY_SCHEMA, runReplay, type ReplayFile } from '../src/services/replay.js';
import { POLICY_VERSION } from '../src/services/riskCheck.js';
import { DEFAULT_RISK_POLICY, INITIAL_WALRUS_MEMORIES } from '../src/services/riskPolicy.js';

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const n = Number(process.argv[i + 1]);
  if (!(n > 0)) {
    console.error(`--${name} needs a positive number`);
    process.exit(1);
  }
  return n;
}

const HOUR = 60 * 60 * 1000;
const days = arg('days', 30);
const stepHours = arg('step', 6);
const windowMs = DEFAULT_WINDOW_MS;

// Every window must have fully closed: the last start is at least one window before now.
const toMs = Math.floor((Date.now() - windowMs) / HOUR) * HOUR;
const fromMs = toMs - days * 24 * HOUR;

async function main() {
  const candlesByAsset: Record<string, Candle[]> = {};
  const skippedAssets: Array<{ asset: string; reason: string }> = [];
  for (const asset of Object.keys(SUPPORTED_ASSETS)) {
    process.stdout.write(`Fetching ${asset} 5-minute candles… `);
    try {
      candlesByAsset[asset] = await fetchCandles(asset, fromMs, toMs + windowMs + CANDLE_MS);
      console.log(`${candlesByAsset[asset].length}`);
    } catch (err) {
      // Skipped and reported in the file, never filled in.
      const reason = err instanceof Error ? err.message : String(err);
      skippedAssets.push({ asset, reason });
      console.log(`skipped (${reason})`);
    }
  }
  const assets = Object.keys(candlesByAsset);
  if (assets.length === 0) throw new Error('No asset had prices, so there is nothing to replay.');

  const result = runReplay({
    candlesByAsset,
    trades: defaultReplayTrades(assets),
    fromMs,
    toMs,
    stepMs: stepHours * HOUR,
    windowMs,
    priceSourceId: PRICE_SOURCE_ID
  });

  const file: ReplayFile = {
    kind: 'roguetrader.replay',
    schema: REPLAY_SCHEMA,
    generatedAt: new Date().toISOString(),
    policyVersion: POLICY_VERSION,
    priceSource: PRICE_SOURCE_ID,
    fromMs,
    toMs,
    stepHours,
    windowHours: windowMs / HOUR,
    memorySource: `Local seed index (${INITIAL_WALRUS_MEMORIES.length} memories). The live Walrus Memory relayer can't be asked what it would have said on a past date.`,
    naviNote: 'NAVI borrow utilization is treated as unavailable, because past values are not stored.',
    skippedAssets,
    noMatchRule: {
      maxLeverage: DEFAULT_RISK_POLICY.unfamiliarMaxLeverage,
      confidenceCapPct: DEFAULT_RISK_POLICY.unfamiliarConfidenceCap
    },
    summary: result.summary,
    byTrade: result.byTrade,
    rows: result.rows
  };

  mkdirSync('public/replay', { recursive: true });
  writeFileSync('public/replay/replay.json', JSON.stringify(file));

  const s = result.summary;
  console.log('');
  console.log(`Replayed ${s.windows} windows (${s.graded} graded, ${s.ungraded} without enough prices).`);
  console.log(`Blew up at the leverage asked for: ${s.blewUpAtAsked}`);
  console.log(`Blew up at RogueTrader's cap:      ${s.blewUpAtCap}`);
  console.log(`Saved by the cap:                  ${s.savedByCap}`);
  console.log(`Windows where no memory matched:   ${s.noMatchWindows}`);
  console.log(
    `Error score with memory ${s.scoreboard.avgBrierWithMemory} vs without ${s.scoreboard.avgBrierWithout}` +
      (s.scoreboard.improvementPct === null ? '' : ` (${s.scoreboard.improvementPct > 0 ? '+' : ''}${s.scoreboard.improvementPct}%)`)
  );
  console.log('Wrote public/replay/replay.json');
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

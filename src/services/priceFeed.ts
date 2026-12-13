/**
 * Market prices for locking and grading calls.
 *
 * One source only: Binance's public market-data host (no key). There is no
 * fallback source on purpose. If it fails, the caller gets an error and the
 * call is refunded (at lock time) or marked "ungraded" (at grade time).
 *
 * Grading uses 5-minute candles and checks each candle's LOW for longs and
 * HIGH for shorts, so short spikes inside a candle are not missed.
 */

import type { PriceSample, Side } from './callRecord.js';

export const PRICE_SOURCE_ID = 'binance-spot-5m (data-api.binance.vision)';
const BASE = 'https://data-api.binance.vision/api/v3';
export const CANDLE_MS = 5 * 60 * 1000;

/** Assets RogueTrader can lock and grade. Anything else is refused before payment. */
export const SUPPORTED_ASSETS: Record<string, string> = {
  SUI: 'SUIUSDT',
  CETUS: 'CETUSUSDT',
  WAL: 'WALUSDT',
  DEEP: 'DEEPUSDT',
  BTC: 'BTCUSDT',
  ETH: 'ETHUSDT',
  SOL: 'SOLUSDT'
};

export class PriceFeedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PriceFeedError';
  }
}

export function symbolFor(asset: string): string {
  const key = asset.trim().toUpperCase().replace(/\/.*$/, '');
  const symbol = SUPPORTED_ASSETS[key];
  if (!symbol) {
    throw new PriceFeedError(
      `${asset} isn't supported yet. Supported: ${Object.keys(SUPPORTED_ASSETS).join(', ')}.`
    );
  }
  return symbol;
}

type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}>;

async function getJson(url: string, fetchImpl: FetchLike, timeoutMs = 8000): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { signal: ctrl.signal });
    if (!res.ok) throw new PriceFeedError(`price source returned HTTP ${res.status} for ${url}`);
    return await res.json();
  } catch (err) {
    if (err instanceof PriceFeedError) throw err;
    const msg = err instanceof Error ? err.message : String(err);
    throw new PriceFeedError(`price source unreachable: ${msg}`);
  } finally {
    clearTimeout(timer);
  }
}

/** Latest traded price. */
export async function fetchSpotPrice(
  asset: string,
  fetchImpl: FetchLike = fetch as unknown as FetchLike
): Promise<number> {
  const symbol = symbolFor(asset);
  const body = await getJson(`${BASE}/ticker/price?symbol=${symbol}`, fetchImpl);
  const price = Number((body as { price?: unknown })?.price);
  if (!(price > 0)) throw new PriceFeedError(`price source gave no usable price for ${symbol}`);
  return price;
}

/**
 * Turn raw Binance klines into grading samples.
 * Row shape: [openTime, open, high, low, close, volume, closeTime, ...]
 */
export function klinesToSamples(rows: unknown, side: Side): PriceSample[] {
  if (!Array.isArray(rows)) throw new PriceFeedError('price source gave a non-list for candles');
  return rows.map((row, i) => {
    if (!Array.isArray(row) || row.length < 5) {
      throw new PriceFeedError(`candle ${i} has an unexpected shape`);
    }
    const at = Number(row[0]);
    const high = Number(row[2]);
    const low = Number(row[3]);
    const price = side === 'Long' ? low : high;
    if (!Number.isFinite(at) || !(price > 0)) {
      throw new PriceFeedError(`candle ${i} has an unusable time or price`);
    }
    return { at, price };
  });
}

/** 5-minute candle samples covering [startMs, endMs]. */
export async function fetchWindowSamples(
  asset: string,
  side: Side,
  startMs: number,
  endMs: number,
  fetchImpl: FetchLike = fetch as unknown as FetchLike
): Promise<PriceSample[]> {
  if (!(endMs > startMs)) throw new RangeError('endMs must be after startMs');
  const symbol = symbolFor(asset);
  const out: PriceSample[] = [];
  let cursor = startMs;
  // 1000 candles per page = ~83 hours; loop in case of long windows.
  for (let page = 0; page < 10 && cursor <= endMs; page++) {
    const url =
      `${BASE}/klines?symbol=${symbol}&interval=5m` +
      `&startTime=${Math.floor(cursor)}&endTime=${Math.floor(endMs)}&limit=1000`;
    const samples = klinesToSamples(await getJson(url, fetchImpl), side);
    if (samples.length === 0) break;
    out.push(...samples);
    cursor = samples[samples.length - 1].at + CANDLE_MS;
  }
  return out;
}

/** One 5-minute candle with the prices the replay needs. */
export interface Candle {
  at: number; // open time, ms
  open: number;
  high: number;
  low: number;
}

export function klinesToCandles(rows: unknown): Candle[] {
  if (!Array.isArray(rows)) throw new PriceFeedError('price source gave a non-list for candles');
  return rows.map((row, i) => {
    if (!Array.isArray(row) || row.length < 5) throw new PriceFeedError(`candle ${i} has an unexpected shape`);
    const c = { at: Number(row[0]), open: Number(row[1]), high: Number(row[2]), low: Number(row[3]) };
    if (!Number.isFinite(c.at) || !(c.open > 0) || !(c.high > 0) || !(c.low > 0)) {
      throw new PriceFeedError(`candle ${i} has an unusable time or price`);
    }
    return c;
  });
}

/** Every 5-minute candle in [startMs, endMs], for long ranges (the replay). */
export async function fetchCandles(
  asset: string,
  startMs: number,
  endMs: number,
  fetchImpl: FetchLike = fetch as unknown as FetchLike
): Promise<Candle[]> {
  if (!(endMs > startMs)) throw new RangeError('endMs must be after startMs');
  const symbol = symbolFor(asset);
  const out: Candle[] = [];
  let cursor = startMs;
  for (let page = 0; page < 200 && cursor <= endMs; page++) {
    const url =
      `${BASE}/klines?symbol=${symbol}&interval=5m` +
      `&startTime=${Math.floor(cursor)}&endTime=${Math.floor(endMs)}&limit=1000`;
    const candles = klinesToCandles(await getJson(url, fetchImpl, 15000));
    if (candles.length === 0) break;
    out.push(...candles);
    cursor = candles[candles.length - 1].at + CANDLE_MS;
  }
  return out;
}

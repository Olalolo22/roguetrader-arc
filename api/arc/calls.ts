/**
 * GET /api/arc/calls?limit=50
 * The public track record: every call, newest first, blow-ups included,
 * with Walrus and Arc fingerprints compared for each.
 */
import { indexCalls } from '../../src/services/callIndex.js';
import { cors, errorMessage, queryParam, type ApiRequest, type ApiResponse } from '../_lib/http.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  cors(res, 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Use GET' });
  const limit = Math.max(1, Math.min(100, Number(queryParam(req, 'limit') ?? 50) || 50));
  try {
    const out = await indexCalls({ limit });
    res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=60');
    return res.status(200).json({
      ...out,
      calls: out.calls.map((c) => ({ ...c, arc: c.arc && { ...c.arc, amount: c.arc.amount.toString() } }))
    });
  } catch (err) {
    return res.status(502).json({ error: `Couldn't read the track record: ${errorMessage(err)}` });
  }
}

/**
 * POST /api/arc/check  { "requestId": "0x…64 hex", "trade": "Long SUI 10x" }
 * Call after paying CallLedger.pay(requestId) on Arc. Locks the verdict on
 * Walrus (Morse) before replying, then anchors it on Arc. Refunds on failure.
 */
import { arcTxUrl, assertRequestId, ArcLedgerError } from '../../src/services/arcLedger.js';
import { FlowError, lockCall } from '../../src/services/callFlow.js';
import { serverFlowDeps } from '../../src/services/flowDeps.js';
import { bodyOf, cors, errorMessage, type ApiRequest, type ApiResponse } from '../_lib/http.js';
import { suiscanUrl } from '../../src/services/morseRead.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  cors(res, 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });

  const body = bodyOf(req);
  let requestId;
  try {
    requestId = assertRequestId(body.requestId);
  } catch (err) {
    return res.status(400).json({ error: errorMessage(err) });
  }
  const trade = typeof body.trade === 'string' ? body.trade : '';

  try {
    const out = await lockCall(serverFlowDeps(), { requestId, trade, now: Date.now() });
    const r = out.risk;
    return res.status(200).json({
      status: 'LOCKED',
      requestId,
      verifyUrl: `/verify/${requestId}`,
      verdict: out.verdict,
      explanation: r.calibration.shortExplanation,
      rationale: r.calibration.walrusRationale,
      matchQuality: r.calibration.matchQuality,
      inputs: { recall: r.recall, navi: r.navi, policyVersion: r.policyVersion },
      proof: {
        morseEntryId: out.morse.entryId,
        verdictSha256: out.morse.sha256,
        suiTx: out.morse.suiDigest,
        suiTxUrl: suiscanUrl('tx', out.morse.suiDigest),
        arcAnchorTx: out.arcAnchorTx,
        arcAnchorTxUrl: arcTxUrl(out.arcAnchorTx)
      }
    });
  } catch (err) {
    if (err instanceof FlowError) {
      return res.status(err.status).json({
        error: err.message,
        refund: err.refund && {
          ...err.refund,
          txUrl: err.refund.txHash ? arcTxUrl(err.refund.txHash) : null
        }
      });
    }
    const status = err instanceof ArcLedgerError ? 502 : 500;
    return res.status(status).json({ error: errorMessage(err) });
  }
}

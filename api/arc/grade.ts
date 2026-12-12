/**
 * POST /api/arc/grade  { "requestId": "0x…" }
 * Anyone can trigger grading once a call's window has closed. Safe to repeat:
 * a graded call is returned as-is, a half-finished one is completed.
 */
import { arcTxUrl, assertRequestId, ArcLedgerError } from '../../src/services/arcLedger.js';
import { FlowError, gradeCallFlow } from '../../src/services/callFlow.js';
import { serverFlowDeps } from '../../src/services/flowDeps.js';
import { bodyOf, cors, errorMessage, type ApiRequest, type ApiResponse } from '../_lib/http.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  cors(res, 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });

  let requestId;
  try {
    requestId = assertRequestId(bodyOf(req).requestId);
  } catch (err) {
    return res.status(400).json({ error: errorMessage(err) });
  }

  try {
    const out = await gradeCallFlow(serverFlowDeps(), { requestId, now: Date.now() });
    return res.status(200).json({
      status: out.alreadyGraded ? 'ALREADY_GRADED' : 'GRADED',
      requestId,
      grade: out.grade,
      verdict: out.verdict,
      proof: {
        gradeSha256: out.morse?.sha256 ?? null,
        suiTx: out.morse?.suiDigest ?? null,
        arcGradeTx: out.arcGradeTx,
        arcGradeTxUrl: out.arcGradeTx ? arcTxUrl(out.arcGradeTx) : null
      }
    });
  } catch (err) {
    if (err instanceof FlowError) return res.status(err.status).json({ error: err.message });
    const status = err instanceof ArcLedgerError ? 502 : 500;
    return res.status(status).json({ error: errorMessage(err) });
  }
}

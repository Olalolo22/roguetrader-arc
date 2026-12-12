/**
 * GET /api/arc/grade-due   (Authorization: Bearer $CRON_SECRET)
 * Grades every call whose window has closed. Run every 15 minutes by the
 * GitHub Actions workflow in .github/workflows/grade-due.yml.
 */
import { FlowError, gradeCallFlow } from '../../src/services/callFlow.js';
import { indexCalls } from '../../src/services/callIndex.js';
import { serverFlowDeps } from '../../src/services/flowDeps.js';
import { errorMessage, type ApiRequest, type ApiResponse } from '../_lib/http.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return res.status(500).json({ error: 'CRON_SECRET is not set' });
  if (req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: 'Unauthorized' });

  try {
    const { calls } = await indexCalls({ limit: 100 });
    const due = calls.filter((c) => c.dueForGrading && c.requestId);
    const deps = serverFlowDeps();
    const results = [];
    for (const c of due) {
      try {
        const out = await gradeCallFlow(deps, { requestId: c.requestId!, now: Date.now() });
        results.push({ requestId: c.requestId, outcome: out.grade.outcome });
      } catch (err) {
        results.push({ requestId: c.requestId, error: err instanceof FlowError ? err.message : errorMessage(err) });
      }
    }
    return res.status(200).json({ checked: calls.length, due: due.length, results });
  } catch (err) {
    return res.status(502).json({ error: errorMessage(err) });
  }
}

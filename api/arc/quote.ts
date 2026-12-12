/**
 * GET /api/arc/quote?trade=Long%20SUI%205x
 * Free. Tells the user what will be checked, the live price and the fee, so
 * they never pay for a trade that can't be graded.
 */
import { arcPublicClient, arcTestnet, CALL_LEDGER_ABI, ledgerAddress } from '../../src/services/arcLedger.js';
import { fetchSpotPrice, PRICE_SOURCE_ID, SUPPORTED_ASSETS } from '../../src/services/priceFeed.js';
import { parseTradeIntent } from '../../src/services/riskPolicy.js';
import { DEFAULT_WINDOW_MS } from '../../src/services/callRecord.js';
import { cors, errorMessage, queryParam, type ApiRequest, type ApiResponse } from '../_lib/http.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  cors(res, 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Use GET' });

  const trade = (queryParam(req, 'trade') ?? '').trim();
  if (!trade || trade.length > 280) {
    return res.status(400).json({ error: 'Describe the trade in 1 to 280 characters, e.g. "Long SUI 5x".' });
  }
  const parsed = parseTradeIntent(trade);
  const asset = parsed.asset.toUpperCase().replace(/\/.*$/, '');
  if (!(asset in SUPPORTED_ASSETS)) {
    return res.status(400).json({
      error: `${parsed.asset} can't be graded yet. Supported: ${Object.keys(SUPPORTED_ASSETS).join(', ')}.`,
      parsed
    });
  }

  try {
    const address = ledgerAddress();
    const [price, fee] = await Promise.all([
      fetchSpotPrice(asset),
      arcPublicClient().readContract({ address, abi: CALL_LEDGER_ABI, functionName: 'fee' })
    ]);
    return res.status(200).json({
      parsed,
      price,
      priceSource: PRICE_SOURCE_ID,
      windowHours: DEFAULT_WINDOW_MS / 3_600_000,
      payment: {
        chainId: arcTestnet.id,
        contract: address,
        function: 'pay(bytes32 requestId)',
        feeWei: fee.toString(),
        feeUsdc: Number(fee) / 1e18
      }
    });
  } catch (err) {
    return res.status(502).json({ error: `Couldn't prepare a quote: ${errorMessage(err)}` });
  }
}

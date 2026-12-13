/** Plain-English explainer plus a step-by-step path for reviewers. */
import { WALRUS_NETWORK_LABEL } from '../services/morseRead.ts';
import { Card, Shell } from './ui.tsx';

const STEPS: Array<[string, string]> = [
  ['Pay', 'You send 0.05 USDC to the RogueTrader contract on Arc, with a random ID for this check.'],
  ['Check', 'RogueTrader recalls past blow-ups that look like your trade and caps your leverage with fixed rules. No AI model picks the number.'],
  ['Lock on Walrus', 'Before you see the answer, the verdict is saved to Walrus through Morse as version 1 of a new record.'],
  ['Lock on Arc', "The record's fingerprint goes on Arc. Arc's timestamp proves the verdict existed before the outcome did."],
  ['Grade', 'When the window ends, real 5-minute price candles decide: did the price touch the danger line? The grade is added to the same record as version 2.'],
  ['Score', 'Each call is scored with and without memory, so you can see whether remembering past blow-ups actually helps.']
];

export function HowPage() {
  return (
    <Shell active="how">
      <div className="space-y-6">
        <div className="space-y-1">
          <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">It commits first, then reality keeps score</h1>
        </div>
        <Card className="space-y-3">
          <ol className="space-y-3">
            {STEPS.map(([title, body], i) => (
              <li key={title} className="flex gap-3 text-sm">
                <span className="num w-5 shrink-0 text-fg-3">{i + 1}</span>
                <span><strong className="text-fg">{title}.</strong> <span className="text-fg-2">{body}</span></span>
              </li>
            ))}
          </ol>
        </Card>

        <Card className="space-y-3">
          <div className="text-sm font-medium">Reviewing this for the Arc + Walrus Challenge?</div>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-fg-2">
            <li>Open the <a className="underline" href="/record">track record</a>. Every row is a real paid check.</li>
            <li>Click any call. Your browser reads Arc and Walrus directly and ticks each check: same fingerprint, locked before the window closed, never edited.</li>
            <li>Find a call marked "Due for grading" and press <em>Grade it now</em>. You'll watch the grade get added and recorded on Arc.</li>
            <li>To run the whole loop, check a trade on the <a className="underline" href="/">home page</a> with an Arc testnet wallet (USDC from faucet.circle.com).</li>
          </ol>
        </Card>

        <Card className="space-y-2 text-sm text-fg-2">
          <div className="text-sm font-medium text-fg">What's live and what isn't</div>
          <p>Live: USDC payments and fingerprints on Arc Testnet, records on {WALRUS_NETWORK_LABEL} via Morse, Binance spot prices, NAVI borrow data when available.</p>
          <p>Honest limits: prices come from one source (Binance), and if it's down a call waits rather than being guessed. Memory starts from labeled seed scenarios. The track record is only days old. Walrus storage is a lease, so a record could expire, but it can't be swapped: its fingerprint stays on Arc.</p>
          <p>The <a className="underline" href="/replay">30-day test</a> runs the same rules on the last 30 days of real Binance prices, to show how they do across thousands of trades. It is kept apart from the track record: nothing in it is paid for, saved on Walrus or recorded on Arc.</p>
          <p>This builds on RogueTrader from the Total Recall hackathon. New here: Arc payments and anchoring, locking verdicts on Walrus via Morse, automatic grading, and this verify flow.</p>
        </Card>
      </div>
    </Shell>
  );
}

# RogueTrader

**A risk checker that can't hide its bad calls.**

You describe a leveraged trade, like "Long SUI 10x". RogueTrader checks it against past blow-ups it remembers and tells you how much leverage is actually safe. Before you see that answer, it's locked on Walrus and stamped on Arc. When the time window ends, RogueTrader grades itself against the real price and adds the grade to the same record. Every call it has ever made, good or bad, stays public and checkable.

Built for the **Arc + Walrus Challenge**: USDC moves on Arc, and every record is stored on Walrus through [Morse](https://morsecms.xyz).

| | |
|---|---|
| Live app | [roguetrader-arc.vercel.app](https://roguetrader-arc.vercel.app) |
| Track record | [roguetrader-arc.vercel.app/record](https://roguetrader-arc.vercel.app/record) |
| 30-day test on past prices (kept separate) | [roguetrader-arc.vercel.app/replay](https://roguetrader-arc.vercel.app/replay) |
| CallLedger contract (Arc Testnet) | [`0xb0E25B2918C365e87244c58680c3Bb372D73E215`](https://explorer.testnet.arc.io/address/0xb0E25B2918C365e87244c58680c3Bb372D73E215) |
| Morse publication `roguetrader-calls` (Walrus Mainnet) | [`0x0027a8ac…b2ddcba`](https://suiscan.xyz/mainnet/object/0x0027a8acf2c5b7c7d9b9c842eaed4dce6ecf520eaeeecdfb07da10d4db2ddcba) |
| Demo video (under 2 min) | [youtu.be/-rmbWexJ7hA](https://youtu.be/-rmbWexJ7hA) |

## Where it stands (13 Dec 2026)

- **30 real paid checks** are locked: SUI 9, BTC 5, ETH 5, SOL 5, CETUS 3, WAL 3. All 30 Walrus records match the fingerprints stamped on Arc.
- They grade themselves against real prices as their 6-hour windows close, from about 00:00 UTC on 14 Dec. Wins and blow-ups both stay on the record.
- **A test on the last 30 days of real prices:** out of 5,760 trades, 145 would have lost most of their money at the leverage the trader wanted, and only 12 at the leverage RogueTrader suggested. The test is explained below and never mixed into the live record.

---

## Try it in 60 seconds

1. Open the **track record** (`/record`). Every row is a real, paid check.
2. Click any call. Your browser reads Arc and Walrus directly, with no RogueTrader server in between, and ticks each check:
   - the verdict on Walrus matches the fingerprint locked on Arc
   - it belongs to that payment
   - it was locked **before** its window closed
   - the grade matches, and the scores add up
   - the record hasn't been edited
3. Find a call marked **Due for grading** and press **Grade it now**. You'll watch it get graded against real prices and recorded on Arc.
4. To run the whole loop yourself, check a trade on the home page with an Arc Testnet wallet. You can get test USDC at [faucet.circle.com](https://faucet.circle.com).

---

## Why this exists

Risk tools and trading signals love to show their wins. Nobody can check what they said *before* the outcome, so the bad calls quietly disappear.

RogueTrader makes that impossible for itself:

- **It commits first.** The verdict is written to Walrus and fingerprinted on Arc before you see it. Arc's timestamp proves when.
- **It can't edit the past.** Morse keeps every version of a record, so the grade is added next to the verdict, never over it.
- **Every call covers a fixed 6 hours.** That's long enough for the swings that wipe out leveraged traders (5 minutes would make almost every call look right), short enough to grade the same day, and it gives 72 five-minute prices to grade against. Letting traders set their own holding time, with the safe leverage depending on it, is next.
- **It grades itself in public.** Fixed rules and real price candles decide each outcome. No AI model decides about money.
- **It shows whether memory helps.** Each call is scored twice, with and without its memory of past blow-ups, so you can see whether remembering actually made it better.

---

## How one call works

1. **Pay.** You send 0.05 USDC on Arc to the CallLedger contract, with a random ID for this check.
2. **Check.** RogueTrader recalls past blow-ups that look like your trade and caps your leverage using fixed, published rules.
3. **Lock on Walrus.** The verdict is saved through Morse as version 1 of a new record: the capped leverage, how likely it says the trade is to survive, the "danger line" price, and when the window ends.
4. **Lock on Arc.** The record's fingerprint goes on Arc. If anything fails before this point, your fee is refunded automatically. If the server never answers, you can take the fee back yourself after 15 minutes.
5. **Grade.** When the window ends, real 5-minute price candles decide whether the price touched the danger line. The grade is added to the same record as version 2 and recorded on Arc. The contract refuses any grade before the window closes.
6. **Score.** The track record shows how often calls blew up, and whether memory made the calls better calibrated.

**The danger line** is the price at which you'd have lost 80% of your margin at the capped leverage. Touch it at any point in the window and the call counts as a blow-up.

---

## Where Arc and Walrus come in

Neither one is decoration. Take either away and the product stops working.

- **Arc** takes the payment in USDC and is the clock. Morse records don't carry a timestamp, so the Arc transaction is what proves a verdict existed before the outcome. Arc also enforces the order: a call can only be graded after its window, can only be graded once, and a payment can't be reused.
- **Walrus, through Morse,** holds the actual records. Each call is one entry: the verdict, then the grade, both public. Morse adds new versions instead of overwriting, so the verdict stays readable next to its grade. Anyone can read them back and recompute the fingerprint, and the Verify page flags any extra version.

---

## The 30-day test on past prices (not the live record)

A few live checks can't show how the rules behave, so the [30-day test](https://roguetrader-arc.vercel.app/replay) runs RogueTrader's rules on the last 30 days of real Binance prices. Every 6 hours it opens a pretend trade on SUI, CETUS, WAL, BTC, ETH and SOL, betting both up and down, at 3, 5, 10 and 20 times the money. Each trade is followed for 6 hours, and it counts as wiped out if it loses 80% of the money put in. It uses the same code as a live check.

| | |
|---|---|
| Test trades | 5,760 |
| Wiped out at the leverage the trader wanted | 145 |
| Wiped out at the leverage RogueTrader suggested | 12 |
| Would have been wiped out, but were safe at RogueTrader's suggestion | 133 |

It's kept apart on purpose: nothing in the test is paid for, saved on Walrus or recorded on Arc, it has its own page and file, and none of it counts toward the track record. Run it yourself with `npm run replay` (no keys needed), or from the "Run the 30-day replay" GitHub Action.

What it also showed, plainly:
- **Most test trades didn't look like any wipe-out RogueTrader remembers** (4,800 of 5,760). For those, it falls back to a simple safety rule: no more than 2x.
- **For those trades it writes down 50/50 odds of surviving, which really means "I don't know".** At 2x almost nothing gets wiped out in 6 hours, so the score marks those 50/50s as badly wrong, and the odds look worse with memory than without (−1182% in the test). We show that rather than hide it.

---

## What's live, and the honest limits

**Live**
- USDC payments, verdict fingerprints and grades on Arc Testnet
- Records on Walrus Mainnet through Morse
- Prices from Binance spot (5-minute candles)
- NAVI borrow data, when available

**Limits**
- **One price source.** If Binance is down, a call waits to be graded. It's never guessed.
- **Sampled prices.** Grading uses each candle's low (longs) or high (shorts), so short spikes count. Anything outside those candles isn't seen.
- **Seed memory.** The memory of past blow-ups starts from labeled seed scenarios carried over from the original RogueTrader, so most checks fall back to the simple 2x safety rule (see the 30-day test).
- **A young track record.** It's only days old, so the record shows the real count without padding.
- **Storage is a lease.** Walrus storage is paid for a set time, and Morse requires blobs to be deletable. A record could disappear, but it can't be swapped: the fingerprint on Arc stays, and the Verify page would show the record missing.
- **Trusted operator.** The RogueTrader server writes the records and triggers the grades. What it can't do is change a verdict after locking it, grade early, or hide a call. Anyone can check all three.

---

## Built on RogueTrader (Total Recall)

This started as RogueTrader for the Tatum × Walrus Memory hackathon ("Total Recall", Nov 2026), and the commit history shows that. The original write-up is in [`docs/total-recall/`](docs/total-recall/README.md), and the original app still runs at `/total-recall`.

**New for this challenge**
- Pay-per-check in USDC on Arc, with automatic refunds
- Verdicts locked on Walrus via Morse before they're shown
- Automatic grading against real prices
- The CallLedger contract
- The browser-side Verify page and the public track record

**Carried over:** the risk rules and the memory of past blow-ups.

---

## Run it yourself

<details>
<summary>Technical setup</summary>

**Needs:** Node 22.18+, Foundry, an Arc Testnet wallet with USDC, and a Sui Testnet key with SUI and WAL.

```bash
npm install
npm test               # rules, price feed and the full lock/grade flow, offline
npm run build

cd contracts
forge install foundry-rs/forge-std --no-git
forge test
DEPLOYER_PRIVATE_KEY=0x… SERVER_ADDRESS=0x… \
  forge script script/Deploy.s.sol --rpc-url arc_testnet --broadcast

cd ../spikes/morse
npm install
npm run spike          # proves Morse can lock a verdict and add a grade
SUI_PRIVATE_KEY=… SERVER_SUI_PRIVATE_KEY=… npm run setup   # creates the real record book
```

Copy `.env.example` to `.env` (and into Vercel). Make a call from the terminal with:

```bash
npm run call "Long SUI 10x"
```

**Endpoints**

| Route | What it does |
|---|---|
| `GET /api/arc/quote` | Free quote: parsed trade, live price, fee |
| `POST /api/arc/check` | After paying: lock the verdict on Walrus, then Arc |
| `POST /api/arc/grade` | Grade a call once its window has closed (anyone can call it) |
| `GET /api/arc/calls` | The public track record |
| `GET /api/arc/grade-due` | Grades everything due; run every 15 minutes by GitHub Actions |

**Where things live**

| Path | Contents |
|---|---|
| `contracts/` | CallLedger (Solidity) and its tests |
| `src/services/callRecord.ts` | Verdict and grade records, danger line, grading rules, scores |
| `src/services/callFlow.ts` | The lock and grade flows, with every outside system swappable for tests |
| `src/services/morseRead.ts`, `morseWrite.ts` | Walrus records via Morse |
| `src/services/arcLedger.ts` | Arc reads and server writes |
| `src/services/priceFeed.ts` | Binance candles |
| `src/arc/` | Check, Verify, Track record and How-it-works pages |
| `spikes/morse/` | The Morse spike and the one-time setup script |

</details>

---

## Next

- **Memory that grows from real outcomes.** Every graded blow-up becomes a new memory, so fewer checks fall back to the 2x rule.
- **Score the no-match case honestly.** A new, versioned rule set where "nothing matched" no longer records a 50% forecast. Calls already locked keep the rules they were made with.
- **Choose your holding time** (30 minutes to a day), with the safe leverage set for that length, instead of a fixed 6 hours.

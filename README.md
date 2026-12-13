# RogueTrader

**A risk checker that can't hide its bad calls.**

You describe a leveraged trade, like "Long SUI 10x". RogueTrader checks it against past blow-ups it remembers and tells you how much leverage is actually safe. Before you see that answer, it's locked on Walrus and stamped on Arc. When the time window ends, RogueTrader grades itself against the real price and adds the grade to the same record. Every call it has ever made, good or bad, stays public and checkable.

Built for the **Arc + Walrus Challenge**: USDC moves on Arc, and every record is stored on Walrus through [Morse](https://morsecms.xyz).

| | |
|---|---|
| Live app | [roguetrader-arc.vercel.app](https://roguetrader-arc.vercel.app) |
| Track record | [roguetrader-arc.vercel.app/record](https://roguetrader-arc.vercel.app/record) |
| CallLedger contract (Arc Testnet) | [`0xb0E25B2918C365e87244c58680c3Bb372D73E215`](https://explorer.testnet.arc.io/address/0xb0E25B2918C365e87244c58680c3Bb372D73E215) |
| Morse publication `roguetrader-calls` (Walrus Mainnet) | [`0x0027a8ac…b2ddcba`](https://suiscan.xyz/mainnet/object/0x0027a8acf2c5b7c7d9b9c842eaed4dce6ecf520eaeeecdfb07da10d4db2ddcba) |
| Demo video | _added at submission_ |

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

## What's live, and the honest limits

**Live**
- USDC payments, verdict fingerprints and grades on Arc Testnet
- Records on Walrus Testnet through Morse
- Prices from Binance spot (5-minute candles)
- NAVI borrow data, when available

**Limits**
- **One price source.** If Binance is down, a call waits to be graded. It's never guessed.
- **Sampled prices.** Grading uses each candle's low (longs) or high (shorts), so short spikes count. Anything outside those candles isn't seen.
- **Seed memory.** The memory of past blow-ups starts from labeled seed scenarios carried over from the original RogueTrader.
- **A young track record.** It's only days old, so the record shows the real count without padding.
- **Storage is a lease.** Walrus storage is paid for a set time (30 days on testnet here), and Morse requires blobs to be deletable. A record could disappear, but it can't be swapped: the fingerprint on Arc stays, and the Verify page would show the record missing.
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

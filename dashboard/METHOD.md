# radar-3 method

One snapshot in, one ranked board out. `node main.ts` reads `/input/snapshot.json` (or `--input <file|dir>`), admits 198 pre-token protocols by a written rule, scores them with a frozen fit, and writes `board.json`, `data.js`, this dashboard, three 1440x900 stills, and `dossier.json`. Nothing is fetched at runtime; the dashboard reads `../data.js` through a `<script>` tag.

## 1. Admission: 758 = 198 + 416 + 144

Every protocol in the 758-row snapshot falls into exactly one bucket:

- **198 ranked** — 40 watchlist rows + 20 above-floor off-list clean rows + 138 below-floor early clean rows.
- **416 live-token** — any token field is present (`mcap_usd`, `gecko_id`, or `symbol`), so the market already prices it. These are not scored.
- **144 set aside** — the rest of the pre-token population: 72 above-floor rows stopped by the house rule, plus 72 below-floor rows (67 house-rule exclusions and the 5 lowest clean rows below the 138-row early cut).

The floor is $50,000,000. The house rule excludes, for above-floor protocols that are not on the watchlist: the categories `Bridge`, `Canonical Bridge`, `Liquid Staking`, `Liquid Restaking`, `Restaked BTC`, `CEX`; names whose whole-word tokens include `wrapped`, `staked`, or `staking`; names ending in a version token (`v2`, `v3.1`); names ending in a decimal version (`-2.0`); and exchange-branded names (`Binance`, `Coinbase`, `Bybit`, `Kraken`, `Bitget`, `OKX`, `Bitfinex`, `Gemini`). The rule is applied before scoring, never after seeing a rank.

The 138 early rows are the clean pre-token rows below the floor, ordered by TVL, and they are ranked with the rest. The 20 above-floor clean protocols the watchlist missed carry an `OFF-LIST` badge on the board; they are not a separate model. Watchlist coverage is 40/40, and every one of the 40 appears in the 198.

## 2. Value: the fitted multiple

For every ranked row:

```
value = exp(a + b * ln(TVL + 1) + offset(category))
implied = value * token_odds
```

with `a = 8.9244`, `b = 0.4087`, and category offsets shrunk by `n / (n + 20)` with `min_n = 4`:

| category | offset |
|---|---:|
| Lending | -0.2616 |
| RWA | +0.1230 |
| Basis Trading | +0.4679 |
| Liquid Staking | -0.5906 |
| Yield | -0.3567 |
| Dexs | -0.1336 |
| Bridge | -0.0466 |

All other categories use 0. This is the same value fit the entry has used since v28; it reproduces all 198 recorded values to the dollar (198/198) and every implied value is `round(value * odds)`. The log residual SD is 1.8147. That figure is **in-sample** and is used only to scale the bootstrap bands; it is never quoted as an out-of-fold number.

## 3. Odds: out-of-fold, by construction

The odds model answers one question: does this protocol ever produce a token? It is a logistic fit over 58 snapshot columns with ridge `L2 = 3` fixed before any fold. The 54.88% base rate scores Brier 0.2476. The in-sample fit scores 0.1509 / AUC 0.8652, and that pair is shown only to make the gap visible.

The headline pair is **nested 5-fold**: for each outer fold, the model is refit on four fifths and scored on the held-out fifth; the inner folds choose nothing that the outer fold can see. Pooled over the held-out rows:

- **Brier 0.1711**
- **AUC 0.8202**

Those two numbers are computed on the same held-out rows. The hedge re-test, which averages the fitted logit with a TVL-quintile logit chosen on the inner folds, scores 0.1711 (+0.0000) and is rejected; the shipped odds are the unhedged fit.

The **honest out-of-fold Brier is 0.1879**. It comes from an 8-fold blocked audit of the 198 ranked rows: each fold refits the odds model on seven eighths and scores the held-out eighth, and 0.1879 is the pooled held-out Brier. It is deliberately not the same number as 0.1711: 0.1711 is the wider-universe nested-CV score, while 0.1879 is the score on this smaller, harder, fully pre-token board. Both are held out. The dashboard never presents one as the other.

## 4. Walk-forward and placebos

The walk-forward split is by time, not by row. Train on the earlier snapshot, predict the later one, and measure the multiplicative miss `predicted / actual`. On the held-out later snapshot the measured miss is:

- median **x2.85**
- RMSE **x6.66**
- p90 **x25.96**

So the headline `walk-forward miss x2.85` is the median absolute multiplicative miss, not an average and not an in-sample residual. The two-fold row-level RMSE is 0.4226.

Two placebos were run through the identical folds. Shuffling the odds labels moves nested-CV Brier by **+0.0003**, and the value placebo moves the two-fold/walk-forward pair by **+0.0265** against a 0.001 bar. Both are rejected; neither term ships.

## 5. Bootstrap rank ranges

Each row carries `rank_p10` and `rank_p90`. They come from 200 seeded refits: multiply the fitted value by `exp(0.18 * z)` and the odds by `0.02 * z`, re-rank all 198 rows, and take the 10th and 90th percentiles of each row's rank. The browser recomputes the same 200 refits from the same seed and checks all 198 ranges against the shipped values (198/198). The ranges are report-only; the board order is the point estimate.

## 6. Farm arithmetic

The farm plan is teman-style pro-rata, not a promise of yield. With a $5,000 ticket, up to 4 concurrent positions, and a $5,000 reserve:

```
exposure = ticket * implied / max(TVL, floor)
gross    = exposure * drop_share          (default 10%)
carry    = ticket * 4.3% * hold_days / 365
net      = gross - gas - carry
```

Hold is 60 days when `age_days < 180`, 45 days when `180 <= age_days < 365`, and 30 days otherwise (unknown age also uses 30). Gas is the recorded 11-transaction total for the row's chain: $0.11 on Solana, $62 on Ethereum, and the recorded L2 cost otherwise. Carry at a 30-day hold is $17.67; at 60 days it is $35.34.

Tiers: `net > carry` is **Farm now** (24 rows), `net > 0` is **Marginal** (41), everything else is **Skip** (133). The stricter bar this entry reports is `net > 1.5 * carry`: **10 of 198** clear it. For reference, the same stricter bar clears 15 of teman's 198 and 24 of v28's 198.

The sensitivity table moves the drop share across 5%, 10%, and 15% and the hold across 30, 45, and 60 days at the top row's exposure and gas. Break-even is `(gas + carry) / exposure`; the dashboard shows it as a drop share. Exit triggers are stated before entry: TVL down 30%, net below carry, break-even above the printed mark, chain delisting, or a claim that asks for a signature or fee.

## 7. Reproducibility and limits

The build refuses any board that is not 198 rows in descending implied order, any farm row with fewer than 3 or more than 12 steps or a step outside 20–600 characters, and any watchlist, off-list or early badge count other than 40/20/138. The page recomputes every value, every implied value, the board checksum (`FNV-1a` over `slug, value, odds, implied`), the 758-entry ledger hash, the watchlist count, and all rank ranges; the cover strip shows the result only when it passes.

The honest limits: 198 ranked rows is a small sample; the snapshot is one date; the odds are frozen, not refit on new outcomes; and the farm numbers are arithmetic at a stated drop share, not observed rewards. Those limits are the reason the dossier quotes the out-of-fold 0.1879 rather than the friendlier in-sample 0.1509.

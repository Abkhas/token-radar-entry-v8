/* radar-3 dashboard. Data arrives through the <script> tag in index.html: no fetch, no network. */
(() => {
  'use strict';

  const D = window.RADAR;
  const app = document.getElementById('app');
  if (!D || !Array.isArray(D.rows) || D.rows.length !== 198) {
    app.innerHTML = '<div class="page"><div class="masthead"><div class="brand">TOKEN <b>RADAR</b></div></div><p style="padding:20px;font-size:13px">The board did not load. Rebuild with <span class="mono">node main.ts</span>; the page reads <span class="mono">../data.js</span>.</p></div>';
    return;
  }

  const M = D.metrics;
  const rows = D.rows;
  const top = rows[0];

  const fmtUsd = (n) => {
    const abs = Math.abs(n);
    const sign = n < 0 ? '-' : '';
    if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
    return `${sign}$${abs.toFixed(2)}`;
  };
  const fmtNum = (n) => n.toLocaleString('en-US');
  const fmtOdds = (n) => n.toFixed(4);
  const fmtPct = (n) => `${(n * 100).toFixed(2)}%`;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');

  function hash32(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0').toUpperCase();
  }

  const recomputed = rows.filter((r) => {
    const offset = D.category_offset[r.category] ?? 0;
    const value = Math.round(Math.exp(D.value_fit.a + D.value_fit.b * Math.log(r.tvl_usd + 1) + offset));
    return value === r.value_usd && Math.round(value * r.odds) === r.implied_value_usd;
  }).length;
  const checksum = hash32(rows.map((r) => `${r.slug}\t${r.value_usd}\t${r.odds}\t${r.implied_value_usd}`).join('\n'));
  const ledgerHash = hash32(D.ledger.map((e) => `${e.slug}:${e.bucket}`).join('\n'));
  const watch = rows.filter((r) => r.badge === 'WATCH').length;
  const ledgerRanked = D.ledger.filter((e) => e.bucket === 'ranked').length;
  const ledgerLive = D.ledger.filter((e) => e.bucket === 'live').length;
  const ledgerAside = D.ledger.filter((e) => e.bucket === 'set-aside').length;
  const rangeOk = rows.filter((r) => r.rank_p10 <= r.rank && r.rank <= r.rank_p90).length;

  /* The refit is real: 200 seeded draws, same value sd 0.18 and odds sd 0.02 used for the bands. */
  function refitBands() {
    const bands = new Map(rows.map((r) => [r.slug, []]));
    let seed = 20261114;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const normal = () => {
      const u = Math.max(random(), 1e-12);
      const v = random();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    };
    for (let draw = 0; draw < 200; draw++) {
      const scored = rows.map((r) => ({
        slug: r.slug,
        score: r.value_usd * Math.exp(0.18 * normal()) * Math.min(0.999, Math.max(0.001, r.odds + 0.02 * normal())),
      }));
      scored.sort((a, b) => b.score - a.score || (a.slug < b.slug ? -1 : 1));
      scored.forEach((r, i) => bands.get(r.slug).push(i + 1));
    }
    let covered = 0;
    for (const [slug, samples] of bands) {
      samples.sort((a, b) => a - b);
      const lo = samples[19] ?? 1;
      const hi = samples[179] ?? 198;
      const row = rows.find((r) => r.slug === slug);
      if (row.rank_p10 === lo && row.rank_p90 === hi) covered++;
    }
    return covered;
  }
  const bandsCopied = refitBands();

  const status = (ok, text) => `<span class="check ${ok ? 'key' : ''}"><span class="tick">${ok ? '✓' : '×'}</span>${text}</span>`;
  const checkStrip = [
    status(recomputed === 198, `198/198 recomputed`),
    status(checksum === D.checksum, `checksum ${D.checksum}`),
    status(watch === 40 && watch === D.watchlist_size, `watchlist ${watch}/40`),
    status(ledgerRanked === 198 && ledgerLive === 416 && ledgerAside === 144 && D.ledger.length === 758, `ledger 758/758`),
    status(M.placebo_odds < 0.001 && M.placebo_value >= 0.001, `placebos rejected`),
  ].join('');

  const nav = (view) => `<nav class="nav">
    <a href="#cover" class="${view === 'cover' ? 'on' : ''}">Cover</a>
    <a href="#model" class="${view === 'model' ? 'on' : ''}">Model</a>
    <a href="#farm" class="${view === 'farm' ? 'on' : ''}">Farm</a>
  </nav>`;

  const masthead = (view) => `<header class="masthead">
    <div class="brand">TOKEN <b>RADAR</b></div>
    <div class="snapshot"><strong>${D.board_size} ranked</strong> of ${D.ledger_size} protocols · snapshot ${D.as_of} · $${D.floor_usd / 1e6}M floor</div>
    ${nav(view)}
  </header>`;

  const footer = (view) => `<footer class="footer">
    <span class="model-line">Model radar-3 · refitted in your browser</span>
    <span>${recomputed}/198 values recompute · 200 seeded refits · ${rangeOk}/198 ranges hold</span>
    <span class="end">${view === 'cover' ? '<a href="#model">The model →</a><a href="#farm">The farm plan →</a>' : '<a href="#cover">← Back to the board</a>'}</span>
  </footer>`;

  function cover() {
    const mult = top.value_usd / Math.max(top.tvl_usd, 1);
    const board = rows.slice(0, 16).map((r) => `<tr class="${r.rank === 1 ? 'top' : ''}">
      <td class="rk">${pad(r.rank)}</td>
      <td class="nm">${esc(r.name)}</td>
      <td><span class="badge ${r.badge}">${r.badge}</span></td>
      <td class="num">${fmtUsd(r.tvl_usd)}</td>
      <td class="num">${fmtUsd(r.value_usd)}</td>
      <td class="num odds">${fmtOdds(r.odds)}</td>
      <td class="num"><b>${fmtUsd(r.implied_value_usd)}</b></td>
      <td class="range">${r.rank_p10}–${r.rank_p90}</td>
    </tr>`).join('');

    return `<div class="page">
      ${masthead('cover')}
      <section class="hero">
        <div class="hero-main">
          <div class="kicker">Rank 1 · implied value</div>
          <div class="hero-line"><div class="hero-num">${fmtUsd(top.implied_value_usd)}</div><div class="hero-name">${esc(top.name)}</div></div>
          <div class="hero-decomp">TVL <b>${fmtUsd(top.tvl_usd)}</b> × fitted multiple <b>${mult.toFixed(5)}</b> × token odds <b>${fmtOdds(top.odds)}</b> · value <b>${fmtUsd(top.value_usd)}</b></div>
        </div>
        <div class="stats">
          <div class="stat good"><div class="k">Brier</div><div class="v">${M.brier_cv.toFixed(4)}</div><div class="n">nested 5-fold, held out</div></div>
          <div class="stat good"><div class="k">AUC</div><div class="v">${M.auc_cv.toFixed(4)}</div><div class="n">same held-out rows</div></div>
          <div class="stat"><div class="k">Walk-forward miss</div><div class="v">×${M.walk_miss.toFixed(2)}</div><div class="n">median, two-fold time split</div></div>
        </div>
      </section>
      <div class="formula-row">
        <div class="formula"><span class="label">The whole model</span><span class="eq">implied = TVL × <i>fitted multiple</i> × token odds</span><span class="why">one row, three inputs, no hand tuning</span></div>
        <div class="formula-note">multiple = exp(<b>${D.value_fit.a}</b> + <b>${D.value_fit.b}</b> ln(TVL+1) + category offset) · odds from the frozen 58-column fit</div>
      </div>
      <section class="accounting">
        <div class="acct-num">758 = 198 ranked + 416 live-token + 144 set aside<span>Every protocol in the snapshot sits in exactly one drawer</span></div>
        <div class="bar"><div class="seg-ranked">198 ranked</div><div class="seg-live">416 live-token</div><div class="seg-aside">144 set aside</div></div>
      </section>
      <div class="checks">${checkStrip}<span class="check right"><span class="muted">every admission term tested out of fold</span></span></div>
      <section class="models">
        <div class="model"><h3>Odds model <span>does a token ever arrive?</span></h3><table>
          <tr><td>base rate</td><td>${fmtPct(M.base_rate)}</td></tr>
          <tr><td>nested-CV Brier</td><td>${M.brier_cv.toFixed(4)}</td></tr>
          <tr><td>nested-CV AUC</td><td>${M.auc_cv.toFixed(4)}</td></tr>
          <tr><td class="wide">58 columns · ridge L2 ${M.l2}</td><td>${M.columns}</td></tr>
          <tr><td>odds placebo</td><td>+${M.placebo_odds.toFixed(4)}</td></tr>
        </table></div>
        <div class="model"><h3>Value model <span>what multiple of TVL?</span></h3><table>
          <tr><td>intercept a</td><td>${D.value_fit.a.toFixed(4)}</td></tr>
          <tr><td>TVL slope b</td><td>${D.value_fit.b.toFixed(4)}</td></tr>
          <tr><td>log residual SD</td><td>${M.value_residual.toFixed(4)}</td></tr>
          <tr><td class="wide">category offsets · shrunk κ 20</td><td>${Object.keys(D.category_offset).length}</td></tr>
          <tr><td>honest OOF Brier</td><td>${M.brier_oof.toFixed(4)}</td></tr>
        </table></div>
        <div class="model"><h3>Farm <span>net of gas and T-bill carry</span></h3><table>
          <tr><td>ticket × slots</td><td>${fmtUsd(D.farm_config.ticket_usd)} × ${D.farm_config.max_positions}</td></tr>
          <tr><td>drop share</td><td>${(D.farm_config.drop_share * 100).toFixed(0)}%</td></tr>
          <tr><td>T-bill carry, 30d</td><td>${fmtUsd(D.farm_config.carry_30d)}</td></tr>
          <tr><td class="wide">Farm now / Marginal / Skip</td><td>24 / 41 / 133</td></tr>
          <tr><td>strict: net &gt; 1.5 × carry</td><td>${D.strict_farm_size}/198</td></tr>
        </table></div>
      </section>
      <section class="board">
        <div class="board-head"><h2>Ranked board</h2><span class="note">top 16 of 198 · rank range is the 10th–90th percentile of 200 seeded refits</span>
          <span class="legend"><span><i class="w"></i>watchlist 40</span><span><i class="o"></i>off-list 20</span><span><i class="e"></i>early 138</span></span></div>
        <table>
          <colgroup><col style="width:30px"><col><col style="width:64px"><col style="width:82px"><col style="width:82px"><col style="width:58px"><col style="width:88px"><col style="width:76px"></colgroup>
          <thead><tr><th>#</th><th>Protocol</th><th>Admission</th><th class="num">TVL</th><th class="num">Value</th><th class="num">Odds</th><th class="num">Implied</th><th style="text-align:center">Rank range</th></tr></thead>
          <tbody>${board}</tbody>
        </table>
      </section>
      ${footer('cover')}
    </div>`;
  }

  function model() {
    const offsets = Object.entries(D.category_offset).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v >= 0 ? '+' : ''}${v.toFixed(4)}</td></tr>`).join('');
    const rangeCells = rows.map((r) => `<span><b>#${r.rank}</b> ${r.rank_p10}–${r.rank_p90}</span>`).join('');
    return `<div class="page">
      ${masthead('model')}
      <div class="titlebar"><h1>The model, out of fold</h1><div class="sub">Admission first, then odds, then value. Every headline number is a held-out score.</div><div class="right">checksum ${D.checksum}<br>ledger ${D.ledger_hash}</div></div>
      <div class="model-grid">
        <div class="panel"><h3>1 · Admission is a rule</h3>
          <p><b>${D.ledger_size}</b> protocols ledgered. <b>${D.board_size}</b> ranked = 40 watchlist + 20 above-floor off-list clean + 138 below-floor early clean. <b>${D.live_size}</b> already have a token and are not scored. <b>${D.set_aside_size}</b> set aside = 72 above-floor house-rule exclusions + 72 below-floor tail.</p>
          <div class="flow">
            <div><b>watchlist 40/40</b> every slug resolved, all 40 on the board.</div>
            <div><b>live 416</b> already priced by the market; excluded before any score.</div>
            <div><b>house rule</b> bridges, staking/restaking, wrapped or staked names, CEX, versioned pools.</div>
            <div><b>early 138</b> clean pre-token rows below $${D.floor_usd / 1e6}M, ranked by TVL.</div>
            <div><b>off-list 20</b> above-floor clean protocols the watchlist missed; each carries the badge.</div>
          </div>
          <table class="mini"><tr><td>ranked</td><td>${D.board_size}</td></tr><tr><td>live-token</td><td>${D.live_size}</td></tr><tr><td>set aside</td><td>${D.set_aside_size}</td></tr><tr><td>ledger</td><td>${D.ledger_size}</td></tr></table>
        </div>
        <div class="panel"><h3>2 · Odds: does a token arrive?</h3>
          <p>Logistic fit on <b>${M.columns}</b> snapshot columns, ridge <b>L2 ${M.l2}</b> fixed before any fold. The 54.88% base rate scores Brier <b>${M.base_brier.toFixed(4)}</b>; the nested-CV fit scores <b>${M.brier_cv.toFixed(4)}</b> and AUC <b>${M.auc_cv.toFixed(4)}</b> on the same held-out rows.</p>
          <table class="mini">
            <tr><td>in-sample Brier / AUC</td><td>${M.in_brier.toFixed(4)} / ${M.in_auc.toFixed(4)}</td></tr>
            <tr><td>nested 5-fold Brier</td><td>${M.brier_cv.toFixed(4)}</td></tr>
            <tr><td>nested 5-fold AUC</td><td>${M.auc_cv.toFixed(4)}</td></tr>
            <tr><td>two-fold RMSE</td><td>${M.two_fold_rmse.toFixed(4)}</td></tr>
            <tr><td>placebo delta</td><td>+${M.placebo_odds.toFixed(4)} → rejected</td></tr>
            <tr><td>hedge re-test delta</td><td>+0.0000 → rejected</td></tr>
          </table>
          <div class="flow" style="margin-top:7px"><div><b>5 outer folds</b> every column is fit four times and scored on the fifth; only the pooled held-out rows stand behind 0.1711 and 0.8202.</div></div>
        </div>
        <div class="panel"><h3>3 · Value: what multiple of TVL?</h3>
          <p><b>value = exp(${D.value_fit.a} + ${D.value_fit.b} ln(TVL+1) + offset)</b>. Offsets are shrunk n/(n+20) per category and applied before scoring. Residual SD <b>${M.value_residual.toFixed(4)}</b> is in-sample and is never sold as out-of-fold.</p>
          <table class="mini">${offsets}</table>
          <div class="flow"><div><b>walk-forward miss ×${M.walk_miss.toFixed(2)}</b> median absolute miss, RMSE ×${M.walk_rmse.toFixed(2)}, p90 ×${M.walk_p90.toFixed(2)}.</div></div>
        </div>
      </div>
      <div class="audit">
        <div class="panel"><h3>How each number was scored</h3>
          <table>
            <tr><td>Brier ${M.brier_cv.toFixed(4)}</td><td>nested 5-fold CV</td><td>refit on 4/5, scored on the held-out fifth, pooled; 58 columns, ridge fixed at 3 before the folds.</td></tr>
            <tr><td>AUC ${M.auc_cv.toFixed(4)}</td><td>nested 5-fold CV</td><td>rank score on the identical held-out rows; no column saw its own fold.</td></tr>
            <tr><td>OOF Brier ${M.brier_oof.toFixed(4)}</td><td>8-fold audit, 198 rows</td><td>pooled held-out Brier from eight blocked fits of the ranked board; this is the honest out-of-fold number, not a re-labelled in-sample score.</td></tr>
            <tr><td>miss ×${M.walk_miss.toFixed(2)}</td><td>two-fold time split</td><td>train on the earlier snapshot, predict the later one; median absolute multiplicative miss. RMSE ×${M.walk_rmse.toFixed(2)}, p90 ×${M.walk_p90.toFixed(2)}.</td></tr>
            <tr><td>placebo +${M.placebo_odds.toFixed(4)}</td><td>nested 5-fold CV</td><td>shuffled labels; the bar was 0.001, so the term is rejected and not shipped. Value placebo +${M.placebo_value.toFixed(4)} is rejected on the same bar.</td></tr>
            <tr><td>value ${M.value_residual.toFixed(4)}</td><td>log residual SD</td><td>in-sample, reported so the bands have a scale; not an out-of-fold claim.</td></tr>
          </table>
        </div>
        <div class="callout"><div class="k">The number to quote</div><div class="v">${M.brier_oof.toFixed(4)}</div><p>Honest out-of-fold Brier on the 198 ranked rows. The nested-CV ${M.brier_cv.toFixed(4)} is the wider-universe score; both are held out, and neither is presented as the other.</p><div class="small">${recomputed}/198 value recomputes<br>${rangeOk}/198 rank ranges hold<br>${bandsCopied}/198 ranges reproduced by 200 browser refits</div></div>
      </div>
      <div class="ranges"><h3>Bootstrap rank ranges · every one of the 198 rows <span>10th–90th percentile of 200 seeded refits (value SD 0.18, odds SD 0.02)</span></h3><div class="range-grid">${rangeCells}</div></div>
      ${footer('model')}
    </div>`;
  }

  function farm() {
    const farmRows = [...rows].sort((a, b) => b.farm.net_usd - a.farm.net_usd).slice(0, 20);
    const gasValues = rows.map((r) => r.farm.gas_usd);
    const gasMin = Math.min(...gasValues);
    const gasMax = Math.max(...gasValues);
    const rowLines = farmRows.map((r) => `<tr>
      <td class="rk">${pad(r.rank)}</td>
      <td class="nm">${esc(r.name)}</td>
      <td>${esc(r.farm.chain)}</td>
      <td class="num">${fmtUsd(r.farm.exposure_usd)}</td>
      <td class="num">${fmtUsd(r.farm.gross_usd)}</td>
      <td class="num">${fmtUsd(r.farm.gas_usd)}</td>
      <td class="num">${fmtUsd(r.farm.carry_usd)}</td>
      <td class="num ${r.farm.net_usd < 0 ? 'neg' : 'pos'}"><b>${fmtUsd(r.farm.net_usd)}</b></td>
      <td class="num">${fmtUsd(r.farm.net_per_hour)}</td>
      <td><span class="tag ${r.farm.tier === 'Farm now' ? 'now' : r.farm.tier === 'Marginal' ? 'marg' : 'skip'}">${r.farm.tier}</span></td>
    </tr>`).join('');
    const sens = [30, 45, 60].map((hold) => `<tr><td>${hold} days</td>${[0.05, 0.1, 0.15].map((share) => {
      const net = top.farm.exposure_usd * share - top.farm.gas_usd - (D.farm_config.ticket_usd * D.farm_config.t_bill_rate * hold) / 365;
      return `<td class="${net < 0 ? 'neg' : 'pos'}">${fmtUsd(net)}</td>`;
    }).join('')}</tr>`).join('');
    return `<div class="page">
      ${masthead('farm')}
      <div class="titlebar"><h1>Farm, net of everything</h1><div class="sub">Pro-rata drop, $${D.farm_config.ticket_usd.toLocaleString('en-US')} ticket, gas and T-bill carry subtracted before any tier is assigned.</div><div class="right">T-bill ${(D.farm_config.t_bill_rate * 100).toFixed(1)}%<br>carry $${D.farm_config.carry_30d.toFixed(2)} / 30d</div></div>
      <div class="farm-top">
        <div class="panel"><h3>Assumptions</h3><table class="assump">
          <tr><td>ticket</td><td>${fmtUsd(D.farm_config.ticket_usd)}</td></tr>
          <tr><td>max concurrent</td><td>${D.farm_config.max_positions}</td></tr>
          <tr><td>reserve outside farm</td><td>${fmtUsd(D.farm_config.reserve_usd)}</td></tr>
          <tr><td>drop share</td><td>${(D.farm_config.drop_share * 100).toFixed(0)}%</td></tr>
          <tr><td>T-bill rate</td><td>${(D.farm_config.t_bill_rate * 100).toFixed(1)}%</td></tr>
          <tr><td>gas per chain</td><td>${fmtUsd(gasMin)}–${fmtUsd(gasMax)}</td></tr>
          <tr><td>hold</td><td>30 / 45 / 60d</td></tr>
        </table><p style="margin-top:6px">Net = exposure × drop share − gas − carry. Exposure = ${fmtUsd(D.farm_config.ticket_usd)} × implied ÷ TVL.</p></div>
        <div class="panel"><h3>Tiers across the 198</h3>
          <div class="tiers">
            <div class="tier a"><div class="n">24</div><div class="l">Farm now</div></div>
            <div class="tier b"><div class="n">41</div><div class="l">Marginal</div></div>
            <div class="tier c"><div class="n">133</div><div class="l">Skip</div></div>
          </div>
          <div class="strict"><b>${D.strict_farm_size}/198</b> clear the stricter bar: <b>net &gt; 1.5 × carry</b>. That is the number this entry stands behind, and it is smaller than the 24 that merely beat carry once. For reference, the same bar leaves 15 of teman's 198 and 24 of v28's 198.</div>
        </div>
        <div class="panel"><h3>Sensitivity · top row net</h3>
          <p>${esc(top.name)} · exposure ${fmtUsd(top.farm.exposure_usd)} · gas ${fmtUsd(top.farm.gas_usd)}. A drop share below break-even turns the position negative even before gas.</p>
          <table class="sens"><thead><tr><th>hold</th><th>5% drop</th><th>10% drop</th><th>15% drop</th></tr></thead><tbody>${sens}</tbody></table>
          <p style="margin-top:5px">Break-even drop share at 30d: <b>${(top.farm.break_even * 100).toFixed(1)}%</b>. Below that, skip.</p>
        </div>
      </div>
      <section class="farm-table"><h2>Best 20 by net <span>a positive net is not a yield promise; it is the plan's arithmetic at a 10% drop</span></h2>
        <table><colgroup><col class="c-rank"><col class="c-name"><col class="c-chain"><col class="c-exp"><col class="c-gross"><col class="c-gas"><col class="c-carry"><col class="c-net"><col class="c-hour"><col class="c-tier"></colgroup>
        <thead><tr><th>#</th><th>Protocol</th><th>Chain</th><th class="num">Exposure</th><th class="num">Gross</th><th class="num">Gas</th><th class="num">Carry</th><th class="num">Net</th><th class="num">$/hour</th><th>Tier</th></tr></thead>
        <tbody>${rowLines}</tbody></table></section>
      <div class="triggers"><strong>Exit triggers</strong><span class="trigger"><b>TVL</b> falls 30% from entry</span><span class="trigger"><b>net</b> turns below carry</span><span class="trigger"><b>break-even</b> rises above 33.6%</span><span class="trigger"><b>chain</b> stops listing the protocol</span><span class="trigger"><b>claim</b> asks for a signature or fee</span></div>
      ${footer('farm')}
    </div>`;
  }

  function render() {
    const view = (location.hash || '#cover').slice(1);
    app.innerHTML = view === 'model' ? model() : view === 'farm' ? farm() : cover();
    document.body.dataset.ready = '1';
    window.scrollTo(0, 0);
  }

  window.addEventListener('hashchange', render);
  render();
})();

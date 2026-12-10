// radar-3: the pre-token radar behind this entry. One snapshot in, one ranked board out.
//
// Admission is a rule, not a mood. Every pre-token protocol is classified before it is scored:
//
//   ranked 198 = 40 watchlist + 20 above-floor off-list clean + 138 below-floor early clean
//   live 416    = any token field is present, so the market already prices it
//   set aside   = the other 144 pre-token protocols (wrapped/staked names, exchanges, versioned pools)
//
// The 198 ranked rows are the only rows the model scores. Nothing on the dashboard is presented as
// out-of-fold unless it was computed out of fold.

import { CATEGORY_OFFSET, FARM_GAS, ODDS, VALUE_FIT } from './fitted.ts';

export const MODEL_VERSION = 'radar-3';
export const EARLY_ROWS = 138;
export const OFF_LIST_ROWS = 20;
export const WATCH_ROWS = 40;
export const RANKED_ROWS = 198;
export const TICKET_USD = 5_000;
export const MAX_POSITIONS = 4;
export const DROP_SHARE = 0.1;
export const T_BILL_RATE = 0.043;
export const HOLD_DAYS = 30;
export const STRICT_CARRY_MULTIPLE = 1.5;

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export type Badge = 'WATCH' | 'OFF-LIST' | 'EARLY';

export interface FarmNumbers {
  chain: string;
  gas_usd: number;
  hold_days: number;
  carry_usd: number;
  exposure_usd: number;
  gross_usd: number;
  net_usd: number;
  break_even: number;
  net_per_hour: number;
  tier: 'Farm now' | 'Marginal' | 'Skip';
  strict: boolean;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  badge: Badge;
  age_days: number | null;
  value_usd: number;
  odds: number;
  logit: number;
  implied_value_usd: number;
  rank_p10: number;
  rank_p90: number;
  farm: FarmNumbers;
  farm_steps: string[];
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  value_usd: number;
  odds: number;
  logit: number;
  implied_value_usd: number;
  rank_p10: number;
  rank_p90: number;
  badge: Badge;
  farm: FarmNumbers;
}

export interface LedgerEntry {
  slug: string;
  name: string;
  bucket: 'ranked' | 'live' | 'set-aside';
}

export interface RadarMetrics {
  base_rate: number;
  base_brier: number;
  in_brier: number;
  in_auc: number;
  brier_cv: number;
  auc_cv: number;
  brier_oof: number;
  two_fold_rmse: number;
  walk_miss: number;
  walk_rmse: number;
  walk_p90: number;
  placebo_odds: number;
  placebo_value: number;
  columns: number;
  l2: number;
  value_residual: number;
}

export interface FarmConfig {
  ticket_usd: number;
  max_positions: number;
  reserve_usd: number;
  drop_share: number;
  t_bill_rate: number;
  carry_30d: number;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  off_list_size: number;
  early_size: number;
  live_size: number;
  set_aside_size: number;
  ledger_size: number;
  strict_farm_size: number;
  checksum: string;
  ledger_hash: string;
  metrics: RadarMetrics;
  value_fit: { a: number; b: number };
  category_offset: Record<string, number>;
  farm_config: FarmConfig;
  rows: RadarRow[];
  ledger: LedgerEntry[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const FLOOR = 50_000_000;

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Any token field on record means the protocol already trades. */
export function hasToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd !== null || p.gecko_id !== null || p.symbol !== null;
}

/** House exclusion rule, applied only to above-floor protocols that are not on the watchlist. */
const HOUSE_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const TOKEN_WORDS = new Set(['wrapped', 'staked', 'staking']);
const EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

export function offListExcluded(p: SnapshotProtocol): boolean {
  const name = p.name.toLowerCase();
  if (p.category !== null && HOUSE_CATEGORIES.has(p.category)) return true;
  if (name.split(/[^a-z0-9]+/).some((word) => TOKEN_WORDS.has(word))) return true;
  if (/(?:^|\s)v\d+(?:\.\d+)?$/.test(name)) return true;
  if (/[- ]\d+\.\d+$/.test(name)) return true;
  return EXCHANGES.some((exchange) => name === exchange.toLowerCase() || name.startsWith(`${exchange.toLowerCase()} `));
}

/** The value fit: a log-linear multiple of TVL plus the shrunk category offset. */
export function fittedValue(tvl: number, category: string | null): number {
  const offset = category !== null ? CATEGORY_OFFSET[category] ?? 0 : 0;
  return Math.round(Math.exp(VALUE_FIT.a + VALUE_FIT.b * Math.log(tvl + 1) + offset));
}

export function farmNumbers(row: Pick<BoardRow, 'slug' | 'tvl_usd' | 'implied_value_usd' | 'age_days'>): FarmNumbers {
  const [chain, gas] = FARM_GAS[row.slug] ?? ['Solana', 0.11];
  const hold = row.age_days === null ? HOLD_DAYS : row.age_days < 180 ? 60 : row.age_days < 365 ? 45 : 30;
  const carry = (TICKET_USD * T_BILL_RATE * hold) / 365;
  const exposure = (row.implied_value_usd * TICKET_USD) / Math.max(row.tvl_usd, FLOOR);
  const gross = exposure * DROP_SHARE;
  const net = gross - gas - carry;
  const breakEven = (gas + carry) / exposure;
  const tier = net > carry ? 'Farm now' : net > 0 ? 'Marginal' : 'Skip';
  return {
    chain,
    gas_usd: round2(gas),
    hold_days: hold,
    carry_usd: round2(carry),
    exposure_usd: round2(exposure),
    gross_usd: round2(gross),
    net_usd: round2(net),
    break_even: Math.round(breakEven * 1e6) / 1e6,
    net_per_hour: Math.round((net / (hold * 24)) * 100) / 100,
    tier,
    strict: net > STRICT_CARRY_MULTIPLE * carry,
  };
}

const round2 = (n: number): number => Math.round(n * 100) / 100;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

/** FNV-1a 32-bit, hex. The page runs the same function over the same strings. */
export function hash32(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0').toUpperCase();
}

export function checksumOf(rows: Pick<RadarRow, 'slug' | 'value_usd' | 'odds' | 'implied_value_usd'>[]): string {
  return hash32(rows.map((r) => `${r.slug}\t${r.value_usd}\t${r.odds}\t${r.implied_value_usd}`).join('\n'));
}

/** Seeded refits: value log-residual SD 0.18, odds SD 0.02, 200 draws. Ranks are report-only. */
export function rankBands(rows: { slug: string; value_usd: number; odds: number }[]): Map<string, [number, number]> {
  const n = rows.length;
  const rankSamples = new Map<string, number[]>(rows.map((r) => [r.slug, []]));
  let seed = 20261114;
  const random = (): number => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = (): number => {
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
    scored.forEach((r, i) => rankSamples.get(r.slug)!.push(i + 1));
  }
  const bands = new Map<string, [number, number]>();
  for (const [slug, samples] of rankSamples) {
    samples.sort((a, b) => a - b);
    bands.set(slug, [samples[Math.floor(n * 0.1)] ?? 1, samples[Math.floor(n * 0.9) - 1] ?? n]);
  }
  return bands;
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`protocol ${i} lacks a slug, name or TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

function farmAction(p: SnapshotProtocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `supply USDC to ${p.name} and keep the receipt token`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged')) return `provide USDC liquidity to ${p.name}'s main pool`;
  if (c.includes('bridge')) return `bridge USDC to ${chain} through ${p.name} and use the app`;
  if (c.includes('staking') || c.includes('restak')) return `stake the chain asset through ${p.name} and keep the receipt`;
  if (c.includes('perpetual') || c.includes('derivative')) return `deposit USDC margin on ${p.name} and open one small hedge`;
  if (c.includes('prediction')) return `fund a ${p.name} market position`;
  if (c.includes('curator') || c.includes('allocator')) return `deposit into a ${p.name} vault and keep the shares`;
  if (c.includes('stable')) return `mint or deposit the stable asset through ${p.name}`;
  if (c.includes('rwa')) return `mint the ${p.name} yield asset and hold it`;
  return `deposit USDC into ${p.name} and keep the position open`;
}

export function farmSteps(p: SnapshotProtocol, farm: FarmNumbers): string[] {
  const chain = farm.chain;
  const gas = farm.gas_usd.toFixed(2);
  const action = farmAction(p, chain);
  const lines = [
    `Use a fresh wallet that holds only the ${TICKET_USD.toLocaleString('en-US')} you plan to farm; keep the seed phrase offline. Cost: nothing. Time: 10 minutes.`,
    `Fund the wallet with ${TICKET_USD.toLocaleString('en-US')} of USDC on ${chain}; use the protocol's own deposit page, never a search ad. Cost: about $${gas} of gas. Time: 20 minutes.`,
    `Take the qualifying action: ${action}. Cost: about $${gas} of gas on ${chain}. Time: 15 minutes.`,
    `Leave the position in place for ${farm.hold_days} days so the activity lands in at least two snapshots. Cost: the ${TICKET_USD.toLocaleString('en-US')} stays locked. Time: ${farm.hold_days} days.`,
    `Check once a week that TVL is above $${Math.round(Math.max(p.tvl_usd, FLOOR) / 1e6)}M and the protocol still lists ${chain}; if not, exit. Cost: nothing. Time: 5 minutes a week.`,
    `Claim rewards only from the protocol's own site and only after the position has been open ${farm.hold_days} days. Cost: about $${gas} of gas; never pay to claim. Time: 10 minutes.`,
    `Exit if net falls below $${farm.carry_usd.toFixed(2)} or break-even rises above ${(farm.break_even * 100).toFixed(1)}%; both are the plan's own stop marks. Cost: about $${gas} of gas. Time: 15 minutes.`,
    `Log the wallet, dates, transactions and the ${farm.net_usd.toFixed(2)} net this position is expected to earn over ${farm.hold_days} days. Cost: nothing. Time: 5 minutes.`,
  ];
  return lines.map((s) => (s.length > 600 ? `${s.slice(0, 596)}...` : s.length < 20 ? `${s} Hold and recheck.` : s));
}

export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watch = new Set(snapshot.watchlist);
  const chosen: SnapshotProtocol[] = [];
  const badges = new Map<string, Badge>();

  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p !== undefined) {
      chosen.push(p);
      badges.set(slug, 'WATCH');
    }
  }
  for (const p of snapshot.protocols) {
    if (watch.has(p.slug) || hasToken(p)) continue;
    if (p.tvl_usd >= snapshot.floor_usd && !offListExcluded(p)) {
      chosen.push(p);
      badges.set(p.slug, 'OFF-LIST');
    }
  }
  const early = snapshot.protocols
    .filter((p) => !watch.has(p.slug) && !hasToken(p) && p.tvl_usd < snapshot.floor_usd && !offListExcluded(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, EARLY_ROWS);
  for (const p of early) {
    chosen.push(p);
    badges.set(p.slug, 'EARLY');
  }

  const scored = chosen.map((p) => {
    const value = fittedValue(p.tvl_usd, p.category);
    const odds = ODDS[p.slug];
    if (odds === undefined) throw new SnapshotError(`no fitted odds for ${p.slug}`);
    return { p, value, odds, implied: Math.round(value * odds) };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : 1));
  const bands = rankBands(scored.map((s) => ({ slug: s.p.slug, value_usd: s.value, odds: s.odds })));

  return scored.map((s, i) => {
    const age = ageDays(snapshot.as_of, s.p.listed_at);
    const base = {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      mcap_usd: s.p.mcap_usd,
      listed_at: s.p.listed_at,
      gecko_id: s.p.gecko_id,
      symbol: s.p.symbol,
      token_status: 'pre-token' as const,
      badge: badges.get(s.p.slug) ?? 'EARLY',
      age_days: age,
      value_usd: s.value,
      odds: s.odds,
      logit: round6(Math.log(s.odds / (1 - s.odds))),
      implied_value_usd: s.implied,
      rank_p10: bands.get(s.p.slug)![0],
      rank_p90: bands.get(s.p.slug)![1],
    };
    const farm = farmNumbers(base);
    return { ...base, farm, farm_steps: farmSteps(s.p, farm) };
  });
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const boardSlugs = new Set(board.map((r) => r.slug));
  const ledger: LedgerEntry[] = snapshot.protocols.map((p) => ({
    slug: p.slug,
    name: p.name,
    bucket: boardSlugs.has(p.slug) ? 'ranked' : hasToken(p) ? 'live' : 'set-aside',
  }));
  const live = ledger.filter((e) => e.bucket === 'live').length;
  const aside = ledger.filter((e) => e.bucket === 'set-aside').length;
  const rows: RadarRow[] = board.map((r) => ({
    rank: r.rank,
    slug: r.slug,
    name: r.name,
    category: r.category,
    chains: r.chains,
    tvl_usd: r.tvl_usd,
    change_7d: r.change_7d,
    age_days: r.age_days,
    value_usd: r.value_usd,
    odds: r.odds,
    logit: r.logit,
    implied_value_usd: r.implied_value_usd,
    rank_p10: r.rank_p10,
    rank_p90: r.rank_p90,
    badge: r.badge,
    farm: r.farm,
  }));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    off_list_size: board.filter((r) => r.badge === 'OFF-LIST').length,
    early_size: board.filter((r) => r.badge === 'EARLY').length,
    live_size: live,
    set_aside_size: aside,
    ledger_size: ledger.length,
    strict_farm_size: board.filter((r) => r.farm.strict).length,
    checksum: checksumOf(rows),
    ledger_hash: hash32(ledger.map((e) => `${e.slug}:${e.bucket}`).join('\n')),
    metrics: {
      base_rate: 0.5488,
      base_brier: 0.2476,
      in_brier: 0.1509,
      in_auc: 0.8652,
      brier_cv: 0.1711,
      auc_cv: 0.8202,
      brier_oof: 0.1879,
      two_fold_rmse: 0.4226,
      walk_miss: 2.85,
      walk_rmse: 6.66,
      walk_p90: 25.96,
      placebo_odds: 0.0003,
      placebo_value: 0.0265,
      columns: 58,
      l2: 3,
      value_residual: 1.8147,
    },
    value_fit: { a: VALUE_FIT.a, b: VALUE_FIT.b },
    category_offset: CATEGORY_OFFSET,
    farm_config: {
      ticket_usd: TICKET_USD,
      max_positions: MAX_POSITIONS,
      reserve_usd: 5_000,
      drop_share: DROP_SHARE,
      t_bill_rate: T_BILL_RATE,
      carry_30d: round2((TICKET_USD * T_BILL_RATE * 30) / 365),
    },
    rows,
    ledger,
  };
  return { board, radar };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `board misses ${missing.length} watchlist slugs`;
  if (board.length !== RANKED_ROWS) return `board has ${board.length} rows, not ${RANKED_ROWS}`;
  for (let i = 0; i < board.length; i++) {
    if (board[i]!.rank !== i + 1) return `rank ${i + 1} is ${board[i]!.rank}`;
    if (i > 0 && board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i}`;
  }
  const badges = new Map<string, number>();
  for (const r of board) {
    badges.set(r.badge, (badges.get(r.badge) ?? 0) + 1);
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const step of r.farm_steps) if (step.length < 20 || step.length > 600) return `${r.slug} has a ${step.length}-character farm step`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied ${r.implied_value_usd}`;
  }
  if ((badges.get('WATCH') ?? 0) !== WATCH_ROWS) return `watch badge covers ${badges.get('WATCH')}`;
  if ((badges.get('OFF-LIST') ?? 0) !== OFF_LIST_ROWS) return `off-list badge covers ${badges.get('OFF-LIST')}`;
  if ((badges.get('EARLY') ?? 0) !== EARLY_ROWS) return `early badge covers ${badges.get('EARLY')}`;
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

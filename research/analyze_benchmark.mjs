// Merge, validate and profile the competitor benchmark CSVs in research/raw/.
// Usage: node research/analyze_benchmark.mjs [--as-of YYYY-MM-DD]
// Outputs: research/competitor-benchmark.csv, research/benchmark-summary.json.
// Exits non-zero and writes nothing if validation finds any problem.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const rawDir = path.join(here, 'raw');

const COLS = ['category','product','vendor','url','primary_surface','task_progress_ux','trust_verification_ux','first_run_onboarding','collaboration_export','mobile_support','notable_ux','sources','confidence'];
const CONF_RANK = { high: 3, medium: 2, low: 1 };
const URL_RE = /https?:\/\/\S+/;
const UNSOURCED_RE = /^unsourced\b/i;

// Strict RFC-4180-style parser (LF or CRLF line endings; quoted fields may contain commas, quotes and newlines).
function parseCSV(text, file) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (text.trim() === '') throw new Error(`${file}: file is empty`);
  const records = [];
  let cells = [], cell = '', inQ = false, line = 1, rowLine = 1, quoteLine = 0, i = 0;
  const n = text.length;
  const endCell = () => { cells.push(cell); cell = ''; };
  const endRow = () => { endCell(); records.push({ line: rowLine, cells }); cells = []; };
  while (i < n) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i += 2; continue; }
        inQ = false; i++;
        const nx = text[i];
        if (nx !== undefined && nx !== ',' && nx !== '\n' && nx !== '\r') {
          throw new Error(`${file}: line ${line}: unexpected character ${JSON.stringify(nx)} after closing quote`);
        }
        continue;
      }
      if (ch === '\n') line++;
      cell += ch; i++; continue;
    }
    if (ch === '"') {
      if (cell !== '') throw new Error(`${file}: line ${line}: quote inside unquoted field`);
      inQ = true; quoteLine = line; i++; continue;
    }
    if (ch === ',') { endCell(); i++; continue; }
    if (ch === '\r') {
      if (text[i + 1] !== '\n') throw new Error(`${file}: line ${line}: bare carriage return`);
      endRow(); i += 2; line++; rowLine = line; continue;
    }
    if (ch === '\n') { endRow(); i++; line++; rowLine = line; continue; }
    cell += ch; i++;
  }
  if (inQ) throw new Error(`${file}: line ${quoteLine}: unterminated quoted field`);
  if (cell !== '' || cells.length > 0) endRow();
  return records.filter(r => r.cells.some(c => c.trim() !== ''));
}

// Neutralise spreadsheet formula injection (= + - @ tab CR) before RFC-4180 quoting.
function csvEscape(s) {
  s = String(s ?? '').replace(/\r?\n/g, ' ').trim();
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

// Anchored exclusion of Energent.ai itself (Cambio Corp), verified by a self-test before use.
const ENERGENT_NAME_START_RE = /^\s*energent(?:\.ai)?\b/i;
const CAMBIO_CORP_START_RE = /^\s*cambio\s+corp\b/i;
const ENERGENT_URL_RE = /^https?:\/\/(?:[a-z0-9-]+\.)*energent\.ai(?:[/:?#]|$)/i;
const isEnergentRow = (r) =>
  ENERGENT_NAME_START_RE.test(r.product) ||
  ENERGENT_NAME_START_RE.test(r.vendor) ||
  CAMBIO_CORP_START_RE.test(r.vendor) ||
  ENERGENT_URL_RE.test(r.url);
function selfTestEnergentFilter() {
  const yes = [
    { product: 'Energent.ai', vendor: '', url: '' },
    { product: 'Energent', vendor: 'Cambio Corp', url: '' },
    { product: 'Task Agent', vendor: 'Cambio Corp', url: '' },
    { product: 'Data Agent', vendor: 'Energent', url: '' },
    { product: 'Analyst', vendor: 'X', url: 'https://app.energent.ai/' },
  ];
  const no = [
    { product: 'Emergent Labs', vendor: 'Emergent', url: 'https://emergent.sh' },
    { product: 'Agentive', vendor: 'Cambio Health', url: 'https://cambiohealth.example' },
    { product: 'Clone of Energent', vendor: 'Other', url: 'https://example.com/energent' },
  ];
  const bad = [
    ...yes.filter(r => !isEnergentRow(r)).map(r => `missed ${r.product}/${r.vendor}/${r.url}`),
    ...no.filter(r => isEnergentRow(r)).map(r => `false positive ${r.product}/${r.vendor}/${r.url}`),
  ];
  if (bad.length) throw new Error(`Energent exclusion self-test failed: ${bad.join('; ')}`);
}

// Heuristic mobile-surface classifier over the free-text mobile_support column.
// Negation and uncertainty are resolved before positive app detection; approximate, not audited per product.
function classifyMobile(raw) {
  const m = String(raw || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!m || /^(unknown|none|n\/a|-)\b/.test(m)) return 'noneOrUnknown';
  // A mobile app that belongs to another product ("… mobile app is separate").
  if (/\bseparate\b/.test(m)) return 'other';
  // "no native Windows app" does not negate iOS/Android availability.
  const c = m.replace(/\bno native windows app\b/g, ' ');
  const negApp = /\bno (native |dedicated |product )*(mobile )?apps?\b/.test(c) ||
    /\b(native |dedicated |product )?(mobile )?apps? not found\b/.test(c);
  if (negApp) return 'mobileWebOnly';
  if (/\bno mobile support\b/.test(c)) return 'noneOrUnknown';
  const hasApp =
    /\b(ios|android|iphone|ipad|app store|google play)\b/.test(c) ||
    /\b(native )?mobile apps?\b(?!\s+(?:is\s+|are\s+)?(?:unknown|not|unverified|unconfirmed))/.test(c) ||
    /\bcompanion node apps\b/.test(c);
  if (hasApp) return 'nativeApp';
  if (/\bunknown\b|\bnot documented\b|\bnot confirmed\b|\bunconfirmed\b|\bunverified\b|\bnot verified\b|\bunclear\b/.test(c)) return 'noneOrUnknown';
  if (/\bweb[- ]only\b|\bresponsive web\b|\bweb app\b|\bweb builder\b|\bweb ui\b|\bweb dashboard\b|\bweb ide\b|\bself-hosted web ui\b/.test(c)) return 'mobileWebOnly';
  return 'other';
}

function resolveGeneratedAt(argv) {
  const i = argv.indexOf('--as-of');
  if (i !== -1) {
    const v = argv[i + 1];
    if (!v || Number.isNaN(Date.parse(v))) throw new Error('--as-of expects a parseable date (e.g. 2026-12-27)');
    return new Date(v).toISOString();
  }
  if (process.env.SOURCE_DATE_EPOCH) {
    const n = Number(process.env.SOURCE_DATE_EPOCH);
    if (!Number.isFinite(n)) throw new Error('SOURCE_DATE_EPOCH must be a number of seconds');
    return new Date(n * 1000).toISOString();
  }
  // desk-research cut-off: keeps benchmark-summary.json byte-reproducible across reruns
  return '2026-12-27T00:00:00.000Z';
}

let generatedAt;
try {
  selfTestEnergentFilter();
  generatedAt = resolveGeneratedAt(process.argv.slice(2));
} catch (e) {
  console.error(e.message);
  process.exit(1);
}

const files = fs.existsSync(rawDir) ? fs.readdirSync(rawDir).filter(f => f.endsWith('.csv')).sort() : [];
const all = [];
const problems = [];
const fileStats = new Map();

for (const f of files) {
  let records;
  try {
    records = parseCSV(fs.readFileSync(path.join(rawDir, f), 'utf8'), f);
  } catch (e) {
    problems.push(e.message);
    continue;
  }
  if (!records.length) { problems.push(`${f}: no header row`); continue; }
  const header = records[0].cells.map(h => h.trim());
  if (header.join('|') !== COLS.join('|')) {
    problems.push(`${f} line ${records[0].line}: header mismatch: ${header.join('|')}`);
    continue;
  }
  let ok = 0;
  for (const { line, cells } of records.slice(1)) {
    if (cells.length !== COLS.length) {
      problems.push(`${f} line ${line}: expected ${COLS.length} columns, got ${cells.length}`);
      continue;
    }
    const obj = Object.fromEntries(COLS.map((c, j) => [c, cells[j].trim()]));
    obj._src = f;
    obj._line = line;
    const conf = obj.confidence.toLowerCase();
    obj.confidence = /^high/.test(conf) ? 'high' : /^low/.test(conf) ? 'low' : /^med/.test(conf) ? 'medium' : obj.confidence;
    for (const c of ['category', 'product', 'vendor']) {
      if (!obj[c]) problems.push(`${f} line ${line}: empty ${c}`);
    }
    if (!(obj.confidence in CONF_RANK)) problems.push(`${f} line ${line}: invalid confidence ${JSON.stringify(obj.confidence)}`);
    if (!/^https?:\/\/\S+$/.test(obj.url)) problems.push(`${f} line ${line}: invalid url ${JSON.stringify(obj.url)}`);
    if (!URL_RE.test(obj.sources) && !UNSOURCED_RE.test(obj.sources)) {
      problems.push(`${f} line ${line}: sources has no URL and the row is not marked "unsourced (...)" (product=${obj.product})`);
    }
    all.push(obj);
    ok++;
  }
  fileStats.set(f, { rows: ok });
}
if (all.length === 0) problems.push('no data rows found in research/raw/*.csv');
if (problems.length) {
  console.error(`Validation failed with ${problems.length} problem(s); outputs were NOT written.`);
  for (const p of problems) console.error(' - ' + p);
  process.exit(1);
}

// exclude Energent itself (anchored rule, self-tested above)
const excluded = [];
const cleanRows = [];
for (const r of all) {
  if (isEnergentRow(r)) excluded.push(r.product);
  else cleanRows.push(r);
}

// Dedupe key: base product name, parentheticals dropped, trailing generic surface words stripped.
const TRAILING_GENERIC = new Set(['agent','agents','ai','app','apps','assistant','studio','pro','plus','super','cloud','tasks','task','mode','browser','operator','computer','desktop','enterprise','incl','formerly','successor']);
const norm = s => s.toLowerCase().normalize('NFKC').replace(/\([^)]*\)/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const looseNorm = (p) => {
  const tokens = norm(p).split(' ').filter(Boolean);
  while (tokens.length > 1 && TRAILING_GENERIC.has(tokens[tokens.length - 1])) tokens.pop();
  return tokens.join(' ');
};
// Dedupe policy: within each loose-name group keep the higher-confidence row;
// ties broken by richer text (more characters across columns), then file name and line order.
const richness = (r) => COLS.reduce((n, c) => n + r[c].length, 0);
const label = (r) => `${r.product} (${r.vendor}, ${r._src})`;
const groups = new Map();
for (const r of cleanRows) {
  const k = looseNorm(r.product);
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(r);
}
const merged = [];
const dupes = [];
for (const rows of groups.values()) {
  if (rows.length === 1) { merged.push(rows[0]); continue; }
  const ranked = [...rows].sort((a, b) =>
    (CONF_RANK[b.confidence] - CONF_RANK[a.confidence]) ||
    (richness(b) - richness(a)) ||
    a._src.localeCompare(b._src) ||
    (a._line - b._line));
  const [kept, ...dropped] = ranked;
  merged.push(kept);
  for (const d of dropped) dupes.push([label(kept), label(d)]);
}

// ---- stats ----
const byCat = new Map();
const byConf = new Map();
for (const r of merged) {
  byCat.set(r.category, (byCat.get(r.category) || 0) + 1);
  byConf.set(r.confidence, (byConf.get(r.confidence) || 0) + 1);
}

const textCols = ['primary_surface','task_progress_ux','trust_verification_ux','first_run_onboarding','collaboration_export','mobile_support','notable_ux'];
const blob = r => textCols.map(c => r[c]).join(' \n ').toLowerCase();
const blobs = merged.map(blob);

const patterns = {
  'streaming_output': /\bstream(s|ing|ed)?\b/,
  'plan_or_step_timeline': /\b(step[- ]by[- ]step|steps? (view|panel|list|log|cards?|timeline|tracker)|live plan|execution plan|plan (view|panel|mode|steps|timeline|preview|first|before|and)|planning (phase|mode|step)|timeline|activity feed|activity (tab|log|panel)|task list|to-?do list|checklist|check list|progress (steps|log|panel|tracker|indicators?|updates?|view)|multi[- ]step|sub-?tasks?|workflow (steps|trace|log|builder)|execution (log|trace|steps|graph)|run (log|history|timeline|details|trace)|session log|action log|reasoning (trace|steps|process)|thought (process|stream)|chain[- ]of[- ]thought|node graph|canvas)\b/,
  'background_or_long_running': /\b(background (run|task|job|mode|execution|agents?|runs|tasks|jobs)|long[- ]running|multi[- ]day|overnight|unattended|async(hronous)?|runs? (continue|keep running|in the cloud)|cloud (run|job|task|session)s?|hours?[- ]long|scheduled? (run|task|trigger)s?|schedule|triggers?|cron)\b/,
  'pause_resume_steer_cancel': /\b(paus(e|es|ed|ing)|resum(e|es|ed|able|ing)|take ?over|takeover|steer|interrupt|stop (button|run|task|agent)|mid[- ]run|cancel|abort)\b/,
  'citations_or_sources': /\b(citation|citations|cite[sd]?|source (links?|citations?|references?|documents?|files?)|lineage|grounded|grounding|references? (to|linked)|footnotes?|provenance)\b/,
  'verification_or_audit': /\b(verif(y|ies|ied|ication)|audit(s|ing|ed|able)?|re-?deriv\w*|validat(e|es|ed|ion)|double[- ]check|fact[- ]check\w*|checker|evidence|proof|traceab\w*|inspect(s|able)? (output|results?))\b/,
  'approval_or_human_in_loop': /\b(approv(e|es|ed|al|als)|human[- ]in[- ]the[- ]loop|confirm(ation)?s? (before|step|dialog|prompt|required|gate)|permissions?|consent|guardrail|sign[- ]off|require[sd]? approval|hitl)\b/,
  'artifacts_or_deliverables': /\b(artifact|export(s|ed|able)?|deliverables?|download(s|able)?|report|chart|dashboard|spreadsheet|slides?|presentation|docx|xlsx|pptx|pdf|notebook|documents?|files? (output|produced|created|written))\b/,
  'templates_or_gallery': /\b(template|templates|gallery|starter|sample|example|preset|use[- ]case (library|gallery|templates?)|marketplace|library of|suggested|prompt suggestions?)\b/,
  'share_or_collaboration': /\b(share|sharing|shareable|collab\w*|team|teams|workspace|comment(s|ing)?|invite|multiplayer)\b/,
  'voice_input': /\bvoice\b/,
  'memory': /\b(memory|remember\w*|persistent (context|instructions)|knowledge base)\b/,
  'human_handoff_or_escalation': /\b(escalat\w*|hand[- ]?(off|over)|take ?over|takeover|route to (a )?human|human (agent|review|support|operator|expert))\b/,
  'usage_cost_transparency': /\b(credits?|usage (limit|meter|dashboard|tracking)|token (count|usage|cost|budget)s?|cost estimates?|billing|pricing|spend|budget cap)\b/,
  'notifications_or_alerts': /\b(notif(y|ies|ied|ication|ications)|email (when|on|you)|alert(s|ing)? when|webhook|ping (me|when)|push notification)\b/,
  'multi_agent_or_orchestration': /\b(multi[- ]agent|agent teams?|teammate|sub-?agents?|orchestrat\w*|swarm|planner|planner[- ]executor|supervisor)\b/,
  'browser_or_computer_use': /\b(browser|computer[- ]use|click(s|ing)?|remote (desktop|browser)|screenshots?|desktop app|gui)\b/,
  'code_or_notebook_output': /\b(code|python|sql|notebook|cell|script|jupyter|query)\b/,
};

const patternStats = {};
for (const [name, re] of Object.entries(patterns)) {
  let n = 0;
  const cats = new Map();
  for (let i = 0; i < merged.length; i++) {
    if (re.test(blobs[i])) {
      n++;
      cats.set(merged[i].category, (cats.get(merged[i].category) || 0) + 1);
    }
  }
  patternStats[name] = {
    count: n,
    pct: merged.length ? +(100 * n / merged.length).toFixed(1) : 0,
    byCategory: Object.fromEntries([...cats.entries()].sort((a, b) => a[0].localeCompare(b[0]))),
  };
}

// mobile support classification from mobile_support column (heuristic; see classifyMobile)
const mob = { nativeApp: 0, mobileWebOnly: 0, noneOrUnknown: 0, other: 0 };
for (const r of merged) mob[classifyMobile(r.mobile_support)]++;

// unique source hosts
const srcHosts = new Set();
for (const r of merged) {
  for (const u of (r.sources || '').split(/[\s;]+/)) {
    const mm = u.match(/^https?:\/\/([^/?#]+)/i);
    if (mm) srcHosts.add(mm[1].toLowerCase().replace(/^www\./, ''));
  }
}

const unsourced = merged.filter(r => !URL_RE.test(r.sources));
const summary = {
  generatedAt,
  sourceFiles: [...fileStats.keys()],
  rawRows: all.length,
  energentExclusion: {
    rule: 'anchored: product/vendor starts with Energent(.ai), vendor starts with Cambio Corp, or URL host is energent.ai / *.energent.ai',
    excludedRows: excluded,
  },
  dedupePolicy: 'loose product-name key; keep highest confidence, then richest row (most characters), then file/row order',
  duplicatesRemoved: dupes,
  mergedUniqueProducts: merged.length,
  countingUnit: 'benchmark entries: one row per deduped product name after loose-name dedupe; brand families can contribute several entries',
  categories: Object.fromEntries([...byCat.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))),
  confidence: { high: byConf.get('high') || 0, medium: byConf.get('medium') || 0, low: byConf.get('low') || 0 },
  uniqueSourceHosts: srcHosts.size,
  unsourcedRowCount: unsourced.length,
  unsourcedRows: unsourced.map(r => r.product),
  mobileClassifier: 'heuristic keyword rules over mobile_support (negation/uncertainty aware); approximate',
  mobileSupport: mob,
  patterns: patternStats,
  problems: [],
};

const outCsv = path.join(here, 'competitor-benchmark.csv');
const lines = [COLS.join(',')];
for (const r of merged) lines.push(COLS.map(c => csvEscape(r[c])).join(','));
fs.writeFileSync(outCsv, lines.join('\n') + '\n', 'utf8');
fs.writeFileSync(path.join(here, 'benchmark-summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');

console.log(JSON.stringify({
  files: Object.fromEntries(fileStats),
  rawRows: all.length,
  excludedEnergentRows: excluded.length,
  dupes: dupes.length,
  mergedUnique: merged.length,
  categories: summary.categories,
  confidence: summary.confidence,
  uniqueSourceHosts: srcHosts.size,
  unsourcedRows: summary.unsourcedRowCount,
  mobile: mob,
  patterns: Object.fromEntries(Object.entries(patternStats).map(([k, v]) => [k, `${v.count} (${v.pct}%)`])),
}, null, 2));

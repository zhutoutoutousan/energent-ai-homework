// Merge, validate and profile the competitor benchmark CSVs in research/raw/.
// Usage: node research/analyze_benchmark.mjs
// Outputs: research/competitor-benchmark.csv, research/benchmark-summary.json, stats on stdout.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const rawDir = path.join(here, 'raw');

const COLS = ['category','product','vendor','url','primary_surface','task_progress_ux','trust_verification_ux','first_run_onboarding','collaboration_export','mobile_support','notable_ux','sources','confidence'];

function parseCSV(text) {
  const rows = [];
  let cur = [], cell = '', inQ = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else inQ = false;
      } else cell += ch;
    } else {
      if (ch === '"') inQ = true;
      else if (ch === ',') { cur.push(cell); cell = ''; }
      else if (ch === '\n') { cur.push(cell); rows.push(cur); cur = []; cell = ''; }
      else if (ch === '\r') { /* skip */ }
      else cell += ch;
    }
  }
  if (cell.length || cur.length) { cur.push(cell); rows.push(cur); }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}

function csvEscape(s) {
  s = String(s ?? '').replace(/\r?\n/g, ' ').trim();
  return /[",]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

const files = fs.readdirSync(rawDir).filter(f => f.endsWith('.csv') && !f.startsWith('competitor') && !f.startsWith('merged')).sort();
const all = [];
const problems = [];
const fileStats = {};
for (const f of files) {
  const rows = parseCSV(fs.readFileSync(path.join(rawDir, f), 'utf8'));
  const header = rows[0].map(h => h.trim());
  if (header.join('|') !== COLS.join('|')) problems.push(`${f}: header mismatch: ${header.join('|')}`);
  let ok = 0;
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (r.length !== COLS.length) { problems.push(`${f} row ${i + 1}: ${r.length} cols (product=${r[1]})`); continue; }
    const obj = Object.fromEntries(COLS.map((c, j) => [c, r[j].trim()]));
    obj._src = f;
    // normalise confidence / category
    const conf = obj.confidence.toLowerCase();
    obj.confidence = /^high/.test(conf) ? 'high' : /^low/.test(conf) ? 'low' : /^med/.test(conf) ? 'medium' : obj.confidence;
    all.push(obj); ok++;
  }
  fileStats[f] = { rows: ok };
}

// exclude Energent itself and contain invalid rows
const excluded = [];
const clean = all.filter(r => {
  const hay = (r.product + ' ' + r.vendor + ' ' + r.url).toLowerCase();
  if (hay.includes('energent') || hay.includes('cambio')) { excluded.push(r.product); return false; }
  return true;
});

// dedupe key: base product name, parentheticals dropped, trailing generic surface words stripped
const TRAILING_GENERIC = new Set(['agent','agents','ai','app','apps','assistant','studio','pro','plus','super','cloud','tasks','task','mode','browser','operator','computer','desktop','enterprise','incl','formerly','successor']);
const norm = s => s.toLowerCase().normalize('NFKC').replace(/\([^)]*\)/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const looseNorm = (p) => {
  const tokens = norm(p).split(' ').filter(Boolean);
  while (tokens.length > 1 && TRAILING_GENERIC.has(tokens[tokens.length - 1])) tokens.pop();
  return tokens.join(' ');
};
const seen = new Map();
const merged = [];
const dupes = [];
for (const r of clean) {
  const k = looseNorm(r.product);
  if (seen.has(k)) {
    const prev = seen.get(k);
    dupes.push([prev.product + ' (' + prev.vendor + ', ' + prev._src + ')', r.product + ' (' + r.vendor + ', ' + r._src + ')']);
    continue;
  }
  seen.set(k, r); merged.push(r);
}

// write merged CSV
const outCsv = path.join(here, 'competitor-benchmark.csv');
const lines = [COLS.join(',')];
for (const r of merged) lines.push(COLS.map(c => csvEscape(r[c])).join(','));
fs.writeFileSync(outCsv, lines.join('\n') + '\n', 'utf8');

// ---- stats ----
const byCat = {};
const byConf = {};
for (const r of merged) { byCat[r.category] = (byCat[r.category] || 0) + 1; byConf[r.confidence] = (byConf[r.confidence] || 0) + 1; }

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
  let n = 0; const cats = {};
  for (let i = 0; i < merged.length; i++) {
    if (re.test(blobs[i])) { n++; cats[merged[i].category] = (cats[merged[i].category] || 0) + 1; }
  }
  patternStats[name] = { count: n, pct: +(100 * n / merged.length).toFixed(1), byCategory: cats };
}

// mobile support classification from mobile_support column
const mob = { nativeApp: 0, mobileWebOnly: 0, noneOrUnknown: 0, other: 0 };
const mobExamples = { nativeApp: [], mobileWebOnly: [], noneOrUnknown: [] };
for (const r of merged) {
  const m = r.mobile_support.toLowerCase();
  if (!m || /^(unknown|none|n\/a|-)\b/.test(m)) { mob.noneOrUnknown++; mobExamples.noneOrUnknown.push(r.product); }
  else if (/\b(no (native|dedicated|mobile) app|no app|web[- ]only|responsive web|mobile web|browser only|web browser)\b/.test(m) && !/\b(ios|android) (app|client|native)\b/.test(m)) { mob.mobileWebOnly++; mobExamples.mobileWebOnly.push(r.product); }
  else if (/(ios|android|app store|google play|native app|mobile app|iphone|ipad)/.test(m) || /\b(yes|native)\b/.test(m)) { mob.nativeApp++; mobExamples.nativeApp.push(r.product); }
  else { mob.other++; }
}

// unique source URLs (rough)
const srcHosts = new Set();
for (const r of merged) {
  for (const u of (r.sources || '').split(/[\s;]+/)) {
    const mm = u.match(/^https?:\/\/([^\/]+)/);
    if (mm) srcHosts.add(mm[1].replace(/^www\./, ''));
  }
}

const summary = {
  generatedAt: new Date().toISOString(),
  sourceFiles: Object.keys(fileStats),
  rawRows: all.length,
  excludedEnergentRows: excluded,
  duplicatesRemoved: dupes,
  mergedUniqueProducts: merged.length,
  categories: Object.fromEntries(Object.entries(byCat).sort((a, b) => b[1] - a[1])),
  confidence: byConf,
  uniqueSourceHosts: srcHosts.size,
  mobileSupport: mob,
  patterns: patternStats,
  problems,
};
fs.writeFileSync(path.join(here, 'benchmark-summary.json'), JSON.stringify(summary, null, 2), 'utf8');

console.log(JSON.stringify({
  files: fileStats, rawRows: all.length, excluded, dupes: dupes.length,
  mergedUnique: merged.length, problems: problems.length,
  categories: summary.categories, confidence: byConf, uniqueSourceHosts: srcHosts.size,
  mobile: mob,
  patterns: Object.fromEntries(Object.entries(patternStats).map(([k, v]) => [k, `${v.count} (${v.pct}%)`])),
}, null, 2));
if (problems.length) console.log('PROBLEMS:', problems.slice(0, 20));
if (excluded.length) console.log('EXCLUDED:', excluded);
if (dupes.length) console.log('DUPES:', dupes);

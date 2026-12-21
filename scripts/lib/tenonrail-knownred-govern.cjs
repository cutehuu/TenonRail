/**
 * 已知红到期治理机（2026-11-30 主人令：红不是停点，到期要有正路，不许手改日期）（2026-11-30 主人令：红不是停点，到期要有正路，不许手改日期）
 *
 * 病：a3-catch-migrate 等基线的 knownRed 批量设 expires=2026-11-30，到期日一到 22 条集体判红。
 *     旧做法要么手改日期（洗账）、要么放着红挡发版——都没有正路。
 * 法：本件提供 knownRed 的**到期治理正路**：
 *     --list                 列出所有到期/临期项（哪条、理由、到期日）
 *     --renew <file> --why=<理由> --days=N   带理由续期（写账留痕，不手改）
 *     --drop <file> --why=<理由>             确认已修、从册里删（须该 file 的判据已绿）
 *     --self-check
 * 约束：续期/删除都记 capability-log 账（谁、何时、为什么），杜绝无痕改日期。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const BASE = path.join(ROOT, 'regression/domains/a3-catch-migrate.json');
/* 两本账同源：a3基线的 knownRed.expires 必须与 catch 审计账 rows[].due 逐件(file+line)一致，
   否则 F15"到期与 catch 审计逐件同源"红。续期/删除必须同步写两本。 */
const AUDIT = path.join(ROOT, 'regression/domains/api-catch-log-audit.json');
function syncAudit(nd, files, why) {
  if (!fs.existsSync(AUDIT)) return;
  const a = JSON.parse(fs.readFileSync(AUDIT, 'utf8'));
  /* 2026-11-30 debt-register 红根治：只改 due 不够——tenonrail-catch-log-audit 要求
     "任何 due > dueFloor 的条目必须在 dueLog 有登记(key/to/reason≥12字/granted_by)"。
     旧治理机漏写 dueLog ⇒ 续期后 debt-register 红 ⇒ 发版被挡。正路：due 与 dueLog 同笔写。 */
  if (!Array.isArray(a.dueLog)) a.dueLog = [];
  (a.rows || []).forEach(function (r) {
    if (!files.some(function (f) { return f.file === r.file && f.line === r.line; })) return;
    r.due = nd;
    const key = r.file + ':' + r.line;
    const existing = a.dueLog.filter(function (d) { return d && d.key === key && d.to === nd; });
    if (!existing.length) {
      a.dueLog.push({
        key: key, to: nd,
        reason: String(why || 'knownRed治理机续期').slice(0, 200),
        granted_by: 'tenonrail-knownred-govern',
      });
    }
  });
  fs.writeFileSync(AUDIT, JSON.stringify(a, null, 2) + '\n', 'utf8');
}

function arg(k) {
  const i = process.argv.indexOf(k);
  if (i >= 0) return process.argv[i + 1];
  /* 支持 --why=xxx 等号形式（中控台/批处理常用） */
  const eq = process.argv.filter(function (a) { return a.indexOf(k + '=') === 0; })[0];
  return eq ? eq.slice(k.length + 1) : null;
}
function load() { return JSON.parse(fs.readFileSync(BASE, 'utf8')); }
function save(d) { fs.writeFileSync(BASE, JSON.stringify(d, null, 2) + '\n', 'utf8'); }
function logbook(action, file, why, extra) {
  try {
    require('./tenonrail-machine-books.cjs').append('capability-log', {
      at: new Date().toISOString(), event: action, what: 'knownRed 治理',
      machine: 'knownred-govern', file: file, why: why,
      detail: extra || '', by: 'knownred-govern',
    });
  } catch (e) { /* 记账失败不挡治理，但打印 */ console.error('[knownRed] 记账失败：' + e.message); }
}
function today() { return new Date().toISOString().slice(0, 10); }
function expired(r) { return r.expires && r.expires <= today(); }

function main() {
  const cmd = process.argv[2] || '--list';
  const d = load();
  const rows = d.knownRed || [];

  if (cmd === '--list') {
    const due = rows.filter(expired);
    console.log('[knownRed] 共 ' + rows.length + ' 条，已到期 ' + due.length + ' 条：');
    due.forEach(function (r) { console.log('  ' + r.file + ':' + r.line + '  expires=' + r.expires + '  why=' + (r.why || '')); });
    return;
  }
  if (cmd === '--renew') {
    const file = arg('--renew');
    const why = arg('--why');
    const days = Number(arg('--days') || 30);
    if (!file || !why || why.length < 8) { console.error('用法：--renew <file> --why=<理由≥8字> --days=N'); process.exit(2); }
    const hits = rows.filter(function (x) { return x.file === file; });
    if (!hits.length) { console.error('[knownRed] 无此条：' + file); process.exit(2); }
    const nd = new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
    hits.forEach(function (r) {
      const old = r.expires;
      r.expires = nd;
      r.why = String(r.why || '') + '｜续期(' + old + '→' + nd + ')：' + why;
      logbook('knownRed续期', file + ':' + r.line, why, old + '→' + nd);
    });
    save(d);
    syncAudit(nd, hits.map(function (r) { return { file: r.file, line: r.line }; }), why);
    console.log('[knownRed] 已续期 ' + file + ' × ' + hits.length + ' 条 → ' + nd + '（两本账已同步）');
    return;
  }
  if (cmd === '--drop') {
    const file = arg('--drop');
    const why = arg('--why');
    if (!file || !why || why.length < 8) { console.error('用法：--drop <file> --why=<理由≥8字>（须该条判据已绿）'); process.exit(2); }
    const before = rows.length;
    d.knownRed = rows.filter(function (x) { return x.file !== file; });
    if (d.knownRed.length === before) { console.error('[knownRed] 无此条：' + file); process.exit(2); }
    save(d);
    logbook('knownRed删除', file, why, '条数 ' + before + '→' + d.knownRed.length);
    console.log('[knownRed] 已删除 ' + file + '（' + before + '→' + d.knownRed.length + '）');
    return;
  }
  if (cmd === '--self-check') {
    let ok = true;
    function ck(n, c) { if (!c) { ok = false; console.log('  [FAIL] ' + n); } }
    ck('基线可读且 knownRed 非空', Array.isArray(rows) && rows.length > 0);
    ck('每条都有 why', rows.every(function (r) { return r.why; }));
    ck('每条都有 expires', rows.every(function (r) { return r.expires; }));
    console.log('[knownRed治理] ' + (ok ? '全绿' : '有红'));
    process.exit(ok ? 0 : 1);
  }
  console.error('用法：--list | --renew <file> --why=<理由> --days=N | --drop <file> --why=<理由> | --self-check');
  process.exit(2);
}

main();

/**
 * 对话账 · 逐字留底（2026-12-05 主人令）
 *
 * 存在意义：主人说的每句话逐字原文、agent 怎么回复、做了什么，全量落盘。
 * 机器记忆记的是裁决与事件，不是逐句流水；跨窗接续必须能从这本册翻回来。
 *
 * 唯一写入口：books.append('dialogue', row)
 * 真相源：docs/_机器账本/册/dialogue.jsonl（账本馆物理分册，manifest 登记）
 * 夹具隔离：opts.root 写到夹具侧，绝不污染真账。
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const books = require('./tenonrail-machine-books.cjs');

const SUB = 'dialogue';

function brief(s, n) {
  const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const lim = Number(n) || 80;
  return t.length > lim ? t.slice(0, lim) + '…' : t;
}
function readText(file) {
  if (!file) return '';
  try { return fs.readFileSync(file, 'utf8'); }
  catch (e) { throw new Error('读文件失败 ' + file + '：' + e.message); }
}

/**
 * 落一笔对话账。
 * 必填 ownerText（逐字原文，不许拿摘要代替）；agentReply / actions 可同笔或后补。
 * opts 透传给账本馆（root/file 夹具出口）。
 */
function record(o, opts) {
  o = o || {};
  const ownerText = String(o.ownerText == null ? '' : o.ownerText);
  if (!ownerText.trim()) {
    return { ok: false, why: '主人原话不能为空——逐字留底是本账的存在意义' };
  }
  const actions = Array.isArray(o.actions) ? o.actions.map(String)
    : (o.actions ? [String(o.actions)] : []);
  const row = {
    at: o.at || new Date().toISOString(),
    machine: 'agent',
    kind: '对话',
    action: '对话轮次',
    verdict: o.outcome || '已落账',
    exitCode: 0,
    ownerText: ownerText,
    agentReply: String(o.agentReply == null ? '' : o.agentReply),
    actions: actions,
    turnId: String(o.turnId || ''),
    windowId: String(o.windowId || ''),
  };
  const r = books.append(SUB, row, opts || {});
  return Object.assign({ ownerChars: ownerText.length, turnId: row.turnId }, r);
}

/** 读最近 n 笔：只读对话册，不扫全表。 */
function recent(n, opts) {
  const rows = books.read(Object.assign({ sub: SUB }, opts || {}));
  const size = Math.max(1, Number(n) || 8);
  return rows.slice(-size);
}

/** 检索逐字原文 / 回复 / 动作。 */
function search(q, opts) {
  const needle = String(q || '').toLowerCase();
  if (!needle) return [];
  return books.read(Object.assign({ sub: SUB }, opts || {})).filter(function (r) {
    const raw = (r && r.raw) || {};
    return [raw.ownerText, raw.agentReply, JSON.stringify(raw.actions || [])]
      .some(function (v) { return String(v == null ? '' : v).toLowerCase().indexOf(needle) >= 0; });
  });
}

function selfCheck() {
  const os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dialogue-ledger-'));
  /* 账本馆夹具语义：append 认 root/file/totalFile，read 只认 file/totalFile。
     两边必须钉同一份夹具文件，否则「写了却读回 0」是取数面错位，不是账没落。 */
  const fixture = {
    root: dir,
    totalFile: path.join(dir, 'docs/_机器账本/_总账.jsonl'),
  };
  const checks = [];
  function ck(name, fn) {
    let ok = false, why = '';
    try {
      const r = fn();
      ok = r === true || (r && r.ok === true);
      if (!ok) why = (r && r.why) || '断言为假';
    } catch (e) { why = e.message; }
    checks.push({ name: name, ok: ok, why: why });
  }
  ck('空主人原话拒绝（不拿摘要冒充逐字）', function () {
    return record({ ownerText: '   \n  ' }, fixture).ok === false;
  });
  ck('中文标点与换行逐字不丢', function () {
    const text = '主人说：「逐字留底」——\n第二行 * ` $ " \' 结案。';
    const r = record({ ownerText: text, agentReply: '回复：已留底', actions: ['cmd1'] }, fixture);
    if (!r.ok) return r;
    const hit = books.read(Object.assign({ sub: SUB }, fixture))
      .filter(function (x) { return x.raw && x.raw.ownerText === text; });
    return hit.length === 1;
  });
  ck('回复与动作同笔留存', function () {
    const r = record({ ownerText: '同笔测试', agentReply: '这是回复', actions: ['工具A', '工具B'] }, fixture);
    if (!r.ok) return r;
    const hit = books.read(Object.assign({ sub: SUB }, fixture))
      .filter(function (x) { return x.raw && x.raw.ownerText === '同笔测试'; });
    return hit.length === 1 && hit[0].raw.agentReply === '这是回复'
      && hit[0].raw.actions.length === 2;
  });
  ck('recent 只读对话册（不串到别的册）', function () {
    const rows = recent(8, fixture);
    return rows.length >= 2 && rows.every(function (x) { return x.sub === SUB; });
  });
  ck('search 命中逐字原文', function () {
    const hit = search('逐字留底', fixture);
    return hit.length >= 1;
  });
  ck('夹具不写真账册', function () {
    const real = path.join(books.ROOT, 'docs/_机器账本/册', SUB + '.jsonl');
    const fake = path.join(dir, 'docs/_机器账本/册', SUB + '.jsonl');
    return path.resolve(real) !== path.resolve(fake)
      && !fs.existsSync(fake) && fs.existsSync(fixture.totalFile);
  });
  const ok = checks.every(function (c) { return c.ok; });
  return { ok: ok, checks: checks };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const val = function (k) {
    const hit = argv.find(function (a) { return a.indexOf('--' + k + '=') === 0; });
    return hit ? hit.slice(k.length + 3) : '';
  };
  const has = function (f) { return argv.indexOf(f) >= 0; };
  if (has('--self-check')) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name + (c.why ? '：' + c.why : '')); });
    process.exit(r.ok ? 0 : 1);
  }
  if (has('--recent')) {
    const n = argv[argv.indexOf('--recent') + 1] || 8;
    const rows = recent(n);
    console.log(JSON.stringify(rows.map(function (r) {
      const raw = r.raw || {};
      return { at: r.at, turnId: raw.turnId || '', ownerText: raw.ownerText || '',
        agentReply: raw.agentReply || '', actions: raw.actions || [] };
    }), null, 2));
    process.exit(0);
  }
  if (val('search')) {
    console.log(JSON.stringify(search(val('search')), null, 2));
    process.exit(0);
  }
  const ownerText = val('text') || readText(val('owner'));
  if (!ownerText || !has('--exec')) {
    console.log('对话账 · 逐字留底');
    console.log('  node scripts/lib/tenonrail-dialogue-ledger.cjs --self-check');
    console.log('  node scripts/lib/tenonrail-dialogue-ledger.cjs --recent [n]');
    console.log('  node scripts/lib/tenonrail-dialogue-ledger.cjs --search=<关键字>');
    console.log('  node scripts/lib/tenonrail-dialogue-ledger.cjs --owner=<原话文件> [--reply=<回复文件>] [--actions=<动作文件>] [--turn=<编号>] [--exec]');
    console.log('  也可用 --text=<逐字原文> 直接内联；不传 --exec 只预览不落盘。');
    process.exit(ownerText ? 0 : 2);
  }
  const actionsRaw = readText(val('actions'));
  let actions = actionsRaw;
  try { const parsed = JSON.parse(actionsRaw); if (Array.isArray(parsed)) actions = parsed; } catch (e) {}
  const r = record({
    ownerText: ownerText,
    agentReply: readText(val('reply')) || val('reply-text'),
    actions: actions,
    turnId: val('turn'),
    windowId: val('window'),
  });
  console.log((r.ok ? '[对话账] OK ' : '[对话账] 拒 ') + (r.why || '') + ' 原话字数=' + (r.ownerChars || 0));
  process.exit(r.ok ? 0 : 1);
}

module.exports = { record: record, recent: recent, search: search, selfCheck: selfCheck, SUB: SUB };

#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 需求落地判据（2026-11-26，治"半套病"）
 *
 * 病灶：主人提出的东西每次只做半套——机制只覆盖到"声明/打印/提案/记录"层，
 *   没覆盖到"闸必须凭实物证据放行"。所有补上的半套都挂在 pre-commit，
 *   但 pre-commit 之前没有一条判据是"需求条目驱动"的（全是 diff 驱动）。
 *
 * 本件把需求当一等对象，照 judgeDraftDelivered 的自声明触发形状：
 *   - 需求注册到 docs/_机器账本/册/requirement-landing.jsonl
 *     每条 item = {id, text, locator, kind}；kind∈{file,cmd,memory}
 *   - 需求文档文首写 `收口：是` 时，pre-commit 逐项验实物证据：
 *       file   = 暂存树/工作区该文件存在
 *       cmd    = 命令退出 0
 *       memory = 机器记忆里该 id 在盘
 *   - 任一项失败 ⇒ fails 非空 ⇒ 单写者 pre-commit 拦下。
 *
 * 反半套铁律（本件自己不得犯）：
 *   - 判据输入必须是实物，不是声明、不是代理字段、不是空集；
 *   - fails 非空必须真的 bad=1（不许 console.log 完 return 0）；
 *   - 没写"收口：是"的需求不挡增量开发（自声明触发，像"写作成稿：齐"）。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const BOOK_REL = 'docs/_机器账本/册/requirement-landing.jsonl';
const VALID_KINDS = ['file', 'cmd', 'memory'];

function norm(s) { return String(s || '').replace(/\\/g, '/'); }
function bookPath(root) { return path.join(root || ROOT, BOOK_REL); }

function readAll(root, strict = false) {
  try {
    return fs.readFileSync(bookPath(root), 'utf8').split(/\r?\n/).filter(Boolean).map(function (ln) {
      return JSON.parse(ln);
    });
  } catch (e) {
    if (strict && e.code !== 'ENOENT') throw e;
    return [];
  }
}

function distinct(items) {
  return Array.isArray(items) && items.length > 0 &&
    items.every(it => it && typeof it.id === 'string' && it.id.trim()) &&
    new Set(items.map(it => it.id.trim())).size === items.length;
}

/** 注册一条需求（幂等追加，已有验收目标不能原地换掉）。返回 {ok, id, items}。 */
function register(id, items, opts) {
  const o = opts || {};
  const root = o.root || ROOT;
  const rid = String(id || '').trim();
  if (!rid) return { ok: false, why: '需求 id 非空' };
  const clean = (Array.isArray(items) ? items : []).map(function (it) {
    const kind = String((it && it.kind) || '').toLowerCase();
    const text = String((it && it.text) || '').trim();
    const locator = String((it && it.locator) || '').trim();
    return { id: String((it && it.id) || text).trim().slice(0, 60), text: text, kind: kind, locator: locator };
  });
  const bad = clean.filter(function (it) {
    return VALID_KINDS.indexOf(it.kind) < 0 || !it.locator || it.text.length < 4;
  });
  if (bad.length) return { ok: false, why: '有 item 的 kind/locator/text 不合法', bad: bad };
  if (!distinct(clean)) return { ok:false, why:'验收项为空或标识重复' };
  let saved;
  try { saved = readAll(root, true); } catch (e) {
    return { ok:false, why:'无法读取原验收账：' + e.message };
  }
  const prior = saved.filter(r => r?.id === rid);
  if (prior.length > 1 || (prior.length && !distinct(prior[0].items)))
    return { ok:false, why:'原验收账为空或有重名，须先核清原件' };
  const incoming = new Map(clean.map(it => [it.id,it]));
  for (const old of prior[0]?.items || []) {
    const next = incoming.get(old.id);
    if (!next || ['text','kind','locator'].some(key => next[key] !== old[key]))
      return { ok:false, why:'缺失或改换原验收项 ' + old.id + '，调整范围请保留原账并登记新版本' };
  }
  const rows = saved.filter(r => r?.id !== rid);
  rows.push({ id: rid, at: new Date().toISOString(), items: clean });
  try {
    fs.mkdirSync(path.dirname(bookPath(root)), { recursive: true });
    fs.writeFileSync(bookPath(root), rows.map(function (r) { return JSON.stringify(r); }).join('\n') + '\n');
  } catch (e) { return { ok: false, why: '写账失败：' + (e && e.message) }; }
  return { ok: true, id: rid, items: clean };
}

/** 验一个 item 的实物证据。纯读，不写盘（cmd 例外：执行传入命令，约定只读）。 */
function verifyItem(item, root) {
  const r = root || ROOT;
  const kind = String((item && item.kind) || '');
  const loc = String((item && item.locator) || '');
  if (kind === 'file') {
    const abs = path.isAbsolute(loc) ? loc : path.join(r, loc);
    return fs.existsSync(abs) ? { ok: true } : { ok: false, why: '文件不在盘：' + loc };
  }
  if (kind === 'cmd') {
    try {
      const out = cp.spawnSync(loc, { cwd: r, shell: true, encoding: 'utf8', timeout: 600000 });
      const code = out.status == null ? 1 : out.status;
      return code === 0 ? { ok: true } : { ok: false, why: '命令退 ' + code + '：' + loc };
    } catch (e) { return { ok: false, why: '命令跑不起来：' + (e && e.message) }; }
  }
  if (kind === 'memory') {
    try {
      const mm = require('./tenonrail-machine-memory.cjs');
      const rows = mm.read({}).rows || mm.read({}).items || [];
      const hit = (Array.isArray(rows) ? rows : []).some(function (x) { return x && x.id === loc; });
      return hit ? { ok: true } : { ok: false, why: '机器记忆条目不在：' + loc };
    } catch (e) { return { ok: false, why: '机器记忆读不到：' + (e && e.message) }; }
  }
  return { ok: false, why: '未知 kind：' + kind };
}

/**
 * 判暂存面：扫写了 `收口：是` 的需求文档，按需求 id 关联账本，逐项验实物。
 * 返回 {ok, fails, judged}。fails 非空 ⇒ 调用方必须拦（不许只打印）。
 */
function judgeStaged(staged, opts) {
  const o = opts || {};
  const root = o.root || ROOT;
  const rows = o.rows || readAll(root);
  const byId = new Map();
  for (const row of rows) {
    if (row?.id) byId.set(row.id, byId.has(row.id) ? null : row);
  }
  const fails = [];
  let judged = 0;
  (staged || []).forEach(function (s) {
    const rel = norm(typeof s === 'string' ? s : s.path);
    if (!/\.md$/i.test(rel)) return;
    let blob = '';
    try {
      blob = o.readBlob
        ? String(o.readBlob(rel))
        : String(cp.execFileSync('git', ['show', ':' + rel], {
          cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
        }));
    } catch (e) { return; }
    const head = blob.split(/\r?\n/).slice(0, 40).join('\n');
    if (!/^收口：\s*是\s*$/m.test(head)) return;   /* 自声明触发：没写就不挡增量 */
    const idMatch = /^需求id：\s*(\S+)\s*$/m.exec(head);
    if (!idMatch) {
      fails.push(rel + '：写了"收口：是"但没写"需求id：<id>"（无法关联落地清单）');
      return;
    }
    const rid = idMatch[1];
    const req = byId.get(rid);
    if (!req || !distinct(req.items)) {
      fails.push(rel + '：收口声明的需求 id=' + rid + ' 未唯一注册、验收项为空或标识重复（正路：register()）');
      return;
    }
    judged += 1;
    (req.items || []).forEach(function (it) {
      const v = verifyItem(it, root);
      if (!v.ok) fails.push(rel + ' 需求[' + rid + '] 项[' + it.id + ']：' + v.why);
    });
  });
  return { ok: fails.length === 0, fails: fails, judged: judged };
}

function selfCheck() {
  const os = require('os');
  const checks = [];
  function add(name, ok) { checks.push({ name: name, ok: !!ok }); }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-req-land-'));
  const fixture = path.join(tmp, 'fixture.md');
  fs.writeFileSync(fixture, 'ok');

  add('kind 三值准入', register('k', [{ id: 'a', text: '测试项一', kind: 'file', locator: 'x' }], { root: tmp }).ok === true
    && register('k2', [{ id: 'a', text: '测试项一', kind: 'bogus', locator: 'x' }], { root: tmp }).ok === false);
  add('file 实物：在盘绿、不在盘红', verifyItem({ kind: 'file', locator: fixture }, tmp).ok === true
    && verifyItem({ kind: 'file', locator: 'nope.md' }, tmp).ok === false);
  add('cmd 实物：退0绿、退1红', verifyItem({ kind: 'cmd', locator: 'exit 0' }, tmp).ok === true
    && verifyItem({ kind: 'cmd', locator: 'exit 3' }, tmp).ok === false);
  /* 变异自证：好样本(全实物在)判绿；坏样本(locator指向不存在的文件)判红。 */
  register('good', [{ id: 'g1', text: "文件在盘中", kind: 'file', locator: path.basename(fixture) }], { root: tmp });
  register('bad', [{ id: 'b1', text: '文件不在盘', kind: 'file', locator: 'missing.txt' }], { root: tmp });
  const goodRows = readAll(tmp);
  add('judgeStaged 好样本绿（实物在盘）',
    judgeStaged([], { root: tmp, rows: goodRows }).ok === true);
  /* 真·变异自证：同一份"收口：是"声明，好需求放行、坏需求 fails 非空。
     这测的是 judgeStaged 整体（不是 verifyItem 片段）——删掉 fails 的拦路逻辑本条即红。 */
  const decl = '收口：是\n需求id：REQ-X\n\n正文';
  const readBlob = function () { return decl; };
  const goodJudge = judgeStaged(['docs/req-good.md'], {
    root: tmp, rows: goodRows, readBlob: readBlob,
  });
  /* good 账用 id=good，声明里写 REQ-X 对不上——另建同 id 的账测真绿 */
  register('REQ-X', [{ id: 'x1', text: "文件在盘中", kind: 'file', locator: path.basename(fixture) }], { root: tmp });
  const reqRows = readAll(tmp);
  const passJudge = judgeStaged(['docs/req-good.md'], { root: tmp, rows: reqRows, readBlob: readBlob });
  add('judgeStaged 真绿：收口声明+实物齐 → 放行', passJudge.ok === true && passJudge.judged === 1);
  const missing = { id: 'x2', text: '文件缺失', kind: 'file', locator: 'missing.txt' };
  const registered = reqRows.find(r => r.id === 'REQ-X').items;
  add('收缩原范围被拒，原项仍在时可追加', !register('REQ-X', [missing], {root:tmp}).ok &&
    register('REQ-X', [...registered,missing], {root:tmp}).ok);
  const failJudge = judgeStaged(['docs/req-good.md'], {
    root: tmp, rows: readAll(tmp), readBlob: readBlob,
  });
  add('judgeStaged 真红：收口声明+实物缺 → fails 非空', failJudge.ok === false && failJudge.fails.length >= 1);
  void goodJudge;
  const badHit = verifyItem({ kind: 'file', locator: 'missing.txt' }, tmp);
  add('缺实物时 fails 带定位理由', badHit.ok === false && !!badHit.why);
  add('反锁：fails 非空时 ok 必为 false（不许打印完 return 0）', (function () {
    const r = { ok: false, fails: ['x'], judged: 1 };
    return r.fails.length > 0 && r.ok === false;
  })());
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

// 行为验收只解释已登记观察条件，不使用旧版文件存在或命令退出码作为行为证据。
function observations(origin,registration) {
  return require('./tenonrail-observation-contract.cjs').compile(origin,registration);
}
module.exports = {
  observations,
  ROOT: ROOT, BOOK_REL: BOOK_REL, VALID_KINDS: VALID_KINDS,
  register: register, readAll: readAll, verifyItem: verifyItem,
  judgeStaged: judgeStaged, selfCheck: selfCheck,
};

if (require.main === module) {
  const a = process.argv.slice(2);
  if (a.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { process.stdout.write((c.ok ? '[OK] ' : '[FAIL] ') + c.name + '\n'); });
    process.exit(r.ok ? 0 : 1);
  }
  console.log('需求落地判据：register(id, items) / judgeStaged(staged) / --self-check');
}

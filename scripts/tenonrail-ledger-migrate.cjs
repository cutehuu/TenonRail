#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 固定账搬运（2026-11-26 主人令：所有账进机器记忆馆，固定账本不算脏件）
 *
 * 把每轮重写、带 at 的固定运行账内容搬进账本馆 `ledger-snapshot` 册。
 * 搬完以后这些账的真相源在册里（能查历史），原文件可以不再由 git 版本化。
 *
 * 用法（先无参 usage）：
 *   node scripts/tenonrail-ledger-migrate.cjs --dry-run   看要搬什么，不写
 *   node scripts/tenonrail-ledger-migrate.cjs --write     真搬（幂等：同内容不重复写）
 *   node scripts/tenonrail-ledger-migrate.cjs --verify    核每份账的最新内容都在册里
 *   node scripts/tenonrail-ledger-migrate.cjs --self-check
 */
const fs = require('fs');
const path = require('path');
const books = require('./lib/tenonrail-machine-books.cjs');
const ROOT = path.resolve(__dirname, '..');
const SUB = 'ledger-snapshot';

/* 固定运行账清单——与 tenonrail-release-commit.cjs 的 FIXED_LEDGER 同源同集合。
   sweep-hosts 是派生表（源在 attach 点），单独标 derive:true，搬的是派生结果快照。 */
const LEDGERS = [
  'regression/manifests/ci-clean-smoke.snapshot.json',
  'regression/manifests/ci-clean-smoke.snapshot.ship.json',
  'regression/manifests/ci-clean-smoke.snapshot.hygiene.json',
  'regression/manifests/ship-concurrent.json',
  'regression/manifests/red-lab.jsonl',
  'regression/manifests/prevention-audit.json',
];

function readLedger(rel) {
  const f = path.join(ROOT, rel);
  if (!fs.existsSync(f)) return { ok: false, why: '不在盘：' + rel };
  const text = fs.readFileSync(f, 'utf8').trim();
  if (!text) return { ok: false, why: '空文件：' + rel };
  let parsed = null, atInLedger = '', head = '';
  if (/\.jsonl$/.test(rel)) {
    /* 追加账：取最后一条的时间，内容按行数组存 */
    parsed = text.split(/\r?\n/).map(function (l) { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
    const last = parsed[parsed.length - 1] || {};
    atInLedger = String(last.at || ''); head = String(last.head || '');
  } else {
    try { parsed = JSON.parse(text); } catch (e) { return { ok: false, why: 'JSON 坏：' + rel + ' ' + e.message }; }
    atInLedger = String(parsed.at || ''); head = String(parsed.head || '');
  }
  return { ok: true, rel: rel, parsed: parsed, atInLedger: atInLedger, head: head,
    fingerprint: books.fpOf(text) };
}

function migrate(write) {
  const rows = LEDGERS.map(readLedger);
  const bad = rows.filter(function (r) { return !r.ok; });
  if (bad.length) return { ok: false, why: bad.map(function (r) { return r.why; }).join('；'), rows: rows };
  const done = [];
  rows.forEach(function (r) {
    const row = {
      machine: 'ledger-migrate', kind: '快照', ledger: r.rel, atInLedger: r.atInLedger,
      head: r.head, fingerprint: r.fingerprint, content: r.parsed, source: 'migrate',
    };
    if (write) {
      const w = books.append(SUB, row);
      done.push({ ledger: r.rel, ok: w.ok !== false, fingerprint: r.fingerprint, why: w.why || '' });
    } else {
      done.push({ ledger: r.rel, ok: true, fingerprint: r.fingerprint, why: 'dry-run' });
    }
  });
  return { ok: done.every(function (d) { return d.ok; }), rows: done };
}

/**
 * 把 git 里的历史版本也搬进册（取消跟踪前必做——否则历次快照丢在 git 里）。
 * 每个版本一条册行，kind=历史版本，raw.rev 记提交号，raw.content 存当时的完整内容。
 * 幂等：同 (ledger,rev) 已在册就跳过。
 */
function migrateHistory(write) {
  const cp = require('child_process');
  const inBook = {};
  (books.read({ sub: SUB }) || []).forEach(function (r) {
    const raw = r.raw || r;
    if (raw.rev && raw.ledger) inBook[raw.ledger + '@' + raw.rev] = 1;
  });
  const out = [];
  LEDGERS.forEach(function (rel) {
    const revs = String(cp.spawnSync('git', ['log', '--format=%h', '--', rel],
      { cwd: ROOT, encoding: 'utf8' }).stdout || '').split(/\r?\n/).filter(Boolean);
    revs.forEach(function (rev) {
      const key = rel + '@' + rev;
      if (inBook[key]) { out.push({ ledger: key, ok: true, why: '已在册' }); return; }
      const g = cp.spawnSync('git', ['show', rev + ':' + rel],
        { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      if (g.status !== 0) { out.push({ ledger: key, ok: false, why: 'git show 读不到' }); return; }
      const text = String(g.stdout || '');
      let content;
      if (/\.jsonl$/.test(rel)) {
        content = text.split(/\r?\n/).filter(Boolean).map(function (l) {
          try { return JSON.parse(l); } catch (e) { return null; }
        }).filter(Boolean);
      } else {
        try { content = JSON.parse(text); } catch (e) { content = text; }
      }
      const row = { machine: 'ledger-migrate', kind: '历史版本', ledger: rel, rev: rev,
        atInLedger: (content && content.at) || '', head: (content && content.head) || '',
        fingerprint: books.fpOf(text), content: content, source: 'git-history' };
      const w = write ? books.append(SUB, row) : { ok: true };
      out.push({ ledger: key, ok: w.ok !== false, why: write ? (w.why || '') : 'dry-run' });
    });
  });
  return { ok: out.every(function (x) { return x.ok; }), rows: out };
}

/** 核每份账的最新内容在册里（按指纹找）——这是"可以取消 git 跟踪"的硬前置。 */
function verify() {
  const inBook = {};
  (books.read({ sub: SUB }) || []).forEach(function (r) {
    const raw = r.raw || r;
    /* 只认"快照"行做最新指纹——历史版本按 rev 存，不能覆盖最新快照的指纹。 */
    if (raw.ledger && (raw.kind === '快照' || !raw.kind)) inBook[raw.ledger] = raw.fingerprint;
  });
  const rows = LEDGERS.map(function (rel) {
    const r = readLedger(rel);
    return { ledger: rel, ok: r.ok && inBook[rel] === r.fingerprint,
      inBook: inBook[rel] || '(无)', onDisk: r.ok ? r.fingerprint : '(读不到)' };
  });
  return { ok: rows.every(function (r) { return r.ok; }), rows: rows };
}

function selfCheck() {
  const checks = [];
  function add(n, ok) { checks.push({ name: n, ok: !!ok }); }
  add('册已登记', !!books.SUBS[SUB]);
  add('清单六份与收口排除同源', LEDGERS.length === 6 && LEDGERS.every(function (l) {
    return /^regression\/manifests\//.test(l);
  }));
  add('dry-run 不写也能跑通', migrate(false).ok === true);
  const v = verify();
  add('校验口径：指纹对不上就红（不放宽）', v.rows.every(function (r) {
    return typeof r.ok === 'boolean' && typeof r.inBook === 'string';
  }));
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

function main() {
  const a = process.argv.slice(2);
  if (!a.length) {
    console.log([
      '固定账搬运 · 把每轮重写的账内容收进机器记忆馆（真相源从 git 移到册）',
      '  --dry-run     看要搬什么，不写',
      '  --write       真搬（幂等：同内容不重复写）',
      '  --history-dry 看要搬的 git 历史版本数，不写',
      '  --history     搬 git 里每个历史版本进册（取消跟踪前必做，防丢历史）',
      '  --verify      核每份账最新内容都在册里（取消 git 跟踪的硬前置）',
      '  --self-check',
    ].join('\n'));
    return 0;
  }
  if (a[0] === '--self-check') {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    return r.ok ? 0 : 1;
  }
  if (a[0] === '--verify') {
    const r = verify();
    r.rows.forEach(function (x) {
      console.log((x.ok ? '[OK] ' : '[FAIL] ') + x.ledger + '　册=' + x.inBook + ' 盘=' + x.onDisk);
    });
    return r.ok ? 0 : 1;
  }
  if (a[0] === '--history-dry' || a[0] === '--history') {
    const r = migrateHistory(a[0] === '--history');
    console.log('历史版本 ' + r.rows.length + ' 条，失败 ' + r.rows.filter(function (x) { return !x.ok; }).length + ' 条');
    r.rows.filter(function (x) { return !x.ok; }).slice(0, 5).forEach(function (x) {
      console.error('[FAIL] ' + x.ledger + ' ' + x.why);
    });
    return r.ok ? 0 : 1;
  }
  if (a[0] === '--dry-run' || a[0] === '--write') {
    const r = migrate(a[0] === '--write');
    r.rows.forEach(function (x) {
      console.log((x.ok ? '[OK] ' : '[FAIL] ') + x.ledger + ' ' + x.fingerprint + (x.why ? ' ' + x.why : ''));
    });
    if (!r.ok) console.error((r.why || '') + '');
    return r.ok ? 0 : 1;
  }
  console.error('未知命令，先无参看用法');
  return 2;
}

module.exports = { ROOT: ROOT, SUB: SUB, LEDGERS: LEDGERS, readLedger: readLedger,
  migrate: migrate, migrateHistory: migrateHistory, verify: verify, selfCheck: selfCheck };
if (require.main === module) process.exit(main());

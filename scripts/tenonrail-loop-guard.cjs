#!/usr/bin/env node
'use strict';
/**
 * 死循环拦（2026-11-23 主人令：「自己陷入死循环这种事，有没有办法用机器拦」）
 *
 * 事故原样：`--deliver` 报「点名提交未绿」→ 我换参数再试 → 再报 → 再试。四十多分钟、七次，
 * 一次都没成，而且**每次状态都没变**。人肉自省拦不住，所以做成机器件。
 *
 * 判据（三条同时成立才拦，避免误伤正常的重试）：
 *   ① 同一个 key（同一入口 + 同一目标 + 同一失败类别）连续失败 ≥ N 次（默认 3）；
 *   ② 这几次之间**世界没变**：HEAD、暂存面、目标文件哈希都一样；
 *   ③ 中间没有一次成功（成功即清零）。
 * 拦的动作不是"再试一次"，而是 exit 7 并打印**换路提示**：先回话、换路、或明写为什么还得重试。
 *
 * 用法：
 *   node scripts/tenonrail-loop-guard.cjs --check --key=<k> [--state=<hash>]   # 0 可以继续；7 停手
 *   node scripts/tenonrail-loop-guard.cjs --record --key=<k> --result=fail|ok [--state=<hash>]
 *   node scripts/tenonrail-loop-guard.cjs --report                              # 看当前"卡住"的 key
 *   node scripts/tenonrail-loop-guard.cjs --reset [--key=<k>]
 *   node scripts/tenonrail-loop-guard.cjs --state                               # 打印当前世界指纹（供 --state 用）
 *
 * 环境：TENONRAIL_LOOP_LIMIT（默认 3）、TENONRAIL_LOOP_WINDOW_MIN（默认 60）
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
/* 2026-11-24（704 qa_local 实测红）：原来把账写在 `<root>/.git/tenonrail-loop-guard.json`——
   在快照（git worktree）里 `.git` 是个**文件**不是目录，写盘必失败（还被静默吞掉），
   于是「第三次相同失败该拦」在快照里永远不成立，判据在快照里红、主树绿。
   正路：账跟着**真正的 git dir** 走（worktree 下是 `.git/worktrees/<名>`），用 git 自己问。 */
const GIT_DIR = (function () {
  try {
    const r = require('child_process').spawnSync('git', ['rev-parse', '--absolute-git-dir'], {
      cwd: ROOT, encoding: 'utf8',
    });
    const d = String((r && r.stdout) || '').trim();
    return d || path.join(ROOT, '.git');
  } catch (e) { return path.join(ROOT, '.git'); }
})();
const LEDGER = path.join(GIT_DIR, 'tenonrail-loop-guard.json');
const LIMIT = Number(process.env.TENONRAIL_LOOP_LIMIT || 3);
const WINDOW_MIN = Number(process.env.TENONRAIL_LOOP_WINDOW_MIN || 60);

function readLedger() {
  try { return JSON.parse(fs.readFileSync(LEDGER, 'utf8')); } catch (e) { return { keys: {} }; }
}
function writeLedger(j) {
  try {
    fs.mkdirSync(path.dirname(LEDGER), { recursive: true });
    fs.writeFileSync(LEDGER, JSON.stringify(j, null, 2), 'utf8');
  } catch (e) { /* 记不住不挡业务 */ }
}
function argVal(argv, name) {
  const hit = argv.filter(function (a) { return a.indexOf('--' + name + '=') === 0; })[0] || '';
  return hit ? hit.slice(name.length + 3) : '';
}

/** 世界指纹：HEAD + 暂存面 + 工作区脏件清单（不含内容哈希，够判"有没有动过"） */
function worldState(root) {
  const r = path.resolve(root || ROOT);
  const head = String(cp.spawnSync('git', ['rev-parse', 'HEAD'], { cwd: r, encoding: 'utf8' }).stdout || '').trim();
  const st = String(cp.spawnSync('git', ['-c', 'core.quotepath=false', 'status', '--porcelain'], { cwd: r, encoding: 'utf8' }).stdout || '').trim();
  const crypto = require('crypto');
  return crypto.createHash('sha1').update(head + '\n' + st).digest('hex').slice(0, 12);
}

function check(opts) {
  const o = opts || {};
  const key = String(o.key || '').trim();
  if (!key) return { ok: true, why: '无 key，不判' };
  const j = readLedger();
  const rec = (j.keys || {})[key];
  if (!rec) return { ok: true, count: 0 };
  const ageMin = (Date.now() - Number(rec.firstFailAt || 0)) / 60000;
  if (ageMin > WINDOW_MIN) return { ok: true, count: 0, why: '窗口外的旧记录，不算' };
  /* 2026-11-25b（第四轮自查）：三个生产入口都只传 key，原来缺 state 时 same 恒 true，
     "世界没变"这道判据从未被求值（只有 record 侧重置兜底）。现在缺 state 自行取当前指纹，
     与 record() 同源；只有账本自己没记 state 的历史记录才宽容放行。 */
  const nowState = o.state || worldState(ROOT);
  const same = !rec.state || String(rec.state) === String(nowState);
  const n = Number(rec.count || 0);
  if (n >= LIMIT && same) {
    return {
      ok: false, count: n, state: rec.state, ageMin: Math.round(ageMin),
      why: '同一入口同一目标已连续失败 ' + n + ' 次，且这期间世界没变（HEAD/暂存面/脏件一致）'
        + '；继续重试是空转',
    };
  }
  return { ok: true, count: n, state: rec.state };
}

function record(opts) {
  const o = opts || {};
  const key = String(o.key || '').trim();
  if (!key) return { ok: true };
  const j = readLedger();
  j.keys = j.keys || {};
  const st = String(o.state || worldState(ROOT));
  if (o.result === 'ok') { delete j.keys[key]; writeLedger(j); return { ok: true, cleared: true }; }
  const cur = j.keys[key] || { count: 0, firstFailAt: Date.now(), state: st };
  /* 世界变了 ⇒ 重新计数（换过路/改过件，重试才有意义） */
  if (cur.state && st && cur.state !== st) { cur.count = 0; cur.firstFailAt = Date.now(); }
  cur.count = Number(cur.count || 0) + 1;
  cur.state = st;
  cur.lastAt = Date.now();
  cur.sample = String(o.sample || '').slice(0, 300);
  j.keys[key] = cur;
  writeLedger(j);
  return { ok: true, count: cur.count };
}

function main() {
  const argv = process.argv.slice(2);
  const key = argVal(argv, 'key');
  const state = argVal(argv, 'state') || worldState(ROOT);
  if (argv.indexOf('--state') >= 0) { console.log(worldState(ROOT)); return 0; }
  if (argv.indexOf('--report') >= 0) {
    const j = readLedger();
    const keys = Object.keys(j.keys || {});
    if (!keys.length) { console.log('[loop-guard] 没有卡住的入口'); return 0; }
    keys.forEach(function (k) {
      const r = check({ key: k, state: j.keys[k].state });
      console.log((r.ok ? '  (已过期/可重试) ' : '  ★卡住 ') + k + '　失败 ' + j.keys[k].count + ' 次'
        + (j.keys[k].sample ? '　末次：' + j.keys[k].sample : ''));
    });
    return 0;
  }
  if (argv.indexOf('--reset') >= 0) {
    const j = readLedger();
    if (key) delete (j.keys || {})[key]; else j.keys = {};
    writeLedger(j);
    console.log('[loop-guard] 已清' + (key ? ' ' + key : ' 全部'));
    return 0;
  }
  if (argv.indexOf('--record') >= 0) {
    const r = record({ key: key, state: state, result: argVal(argv, 'result') || 'fail', sample: argVal(argv, 'sample') });
    if (r.count >= LIMIT) {
      console.error('[loop-guard] 第 ' + r.count + ' 次相同失败（世界未变）⇒ 下一轮会被拦，请换路或先回话');
    }
    return 0;
  }
  /* 默认 --check */
  const r = check({ key: key, state: state });
  if (!r.ok) {
    console.error('[loop-guard] ⛔ ' + r.why);
    console.error('  正路（三选一，不许原地再试）：');
    console.error('    ① 先回主人一句话说清卡在哪（这是纪律，不是客套）');
    console.error('    ② 换路：改判据/改实现/换入口，让世界指纹变');
    console.error('    ③ 确实必须原样重试 ⇒ 明写理由后 --record --result=fail 会继续累计，但到上限就停');
    return 7;
  }
  return 0;
}

module.exports = { check: check, record: record, worldState: worldState, LIMIT: LIMIT, LEDGER: LEDGER };

if (require.main === module) {
  process.exit(main());
}

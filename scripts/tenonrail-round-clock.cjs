#!/usr/bin/env node
'use strict';

/* 托管轮时钟：只读，给连续轮一个机器可验证的“还能不能收”判据。
 * 用法：node scripts/tenonrail-round-clock.cjs [--json]
 * 输出：start / now / elapsed / remaining / decision=CONTINUE|STOP / wrapUp=DUE|NONE / reason / newKnifeAllowed / hardStaleMin
 * 规则（ROUND-CLOCK-EVENT §4.2-727 ＋ ROUND-CAP-3-KNIVES，2026-11-04 主人 22:1x 令「轮上限改按刀数计」）：
 *   STOP 只有两只手＝停文件存在，或锁里「当前项」为空（手上没活）。
 *   起不起新刀**看把数不看钟**：knives < KNIFE_CAP(3) 才 ALLOW；读不出把数＝knives=NA ⇒ 放行（NA 既不算红也不算满，
   也不许退回去按 elapsed 压线——那正是今晚被废掉的那枚病）。
 *   满 LIMIT_MIN(150) 分钟**不再**当场 STOP：有在切件时判 CONTINUE，另打 wrapUp=DUE 与逐字 reason，
 *   语义＝“已经到兜底入口，但手里这把还没切完”——先把刀笔＋翻面＋签锁做完，再做那一轮固定收尾。
 *   150 是兜底软线（LIMIT_MIN／NEW_KNIFE_MIN 两枚同值，旧的 60／45 两枚作废留痕，只改数值不改后果那一形）；
 *   remaining 是软线余额，可以为负，不是停令。
 *   hardStaleMin 只交给看门狗判“这轮是不是死了”，轮时钟自己绝不因它 STOP（死轮判据是“没产出”，不是“超时”）。
 * MANAGED-CAP-REOPEN：本轮起点只认锁里「本轮开锁时间」那一行（每轮写一次）。
 *   旧形取的是锁的 mtime，而锁每件开工都被重写 ⇒ mtime 每开一件就刷新 ⇒ 上限形同虚设（刀数制之后这一条更要紧：
 *   把数也从心跳 note 读，绝不从锁 mtime 推）。
 *   所以这里取不到那一行就是 STOP＋退非零，**不许回落 mtime 续命**。
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const LOCK = path.join(ROOT, 'docs', 'wip', '_托管.lock');
const STOP = path.join(ROOT, 'docs', 'wip', '_托管停.txt');
const LIMIT_MIN = 150;
const NEW_KNIFE_MIN = 150;
const KNIFE_CAP = 3;
const HARD_STALE_MIN = 90;
const ROUND_KEY = '本轮开锁时间';
const MANAGED_HB = path.join(ROOT, 'docs', 'wip', '_判活-managed.json');
const KNIFE_NOTE_RE = /把数[=:：]([0-9]+)/;

function fmt(ms) {
  const d = new Date(ms);
  const p = function (n) { return String(n).padStart(2, '0'); };
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
    + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

/** 一枚锁时刻串的唯一解析（ETA-TOOL-HARDEN 返修2 §六）：带秒与缺秒都要能算，缺秒按 `:00` 补并回报 `secondless:true`。
    认不出来（只到日期、时段非数字、空串）＝返回 null ⇒ 调用方必须打 `NA(锁开锁行解析失败：现读「原文」)` 并退非零，不许把 NaN 写进正文。 */
function parseLockStamp(raw) {
  const s = String(raw == null ? '' : raw).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(s);
  if (!m) return null;
  const sec = m[6];
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), sec ? Number(sec) : 0);
  if (!Number.isFinite(d.getTime())) return null;
  return { ms: d.getTime(), secondless: !sec, raw: s };
}

/** 从一段锁正文里取「<key>: …」那一枚时刻（键支持两种冒号）。{hit:false}＝没有该行；{ok:false}＝有行但解析不出来（坏读数，调用方须显形并非零退出）。 */
function stampFromText(txt, key) {
  const m = new RegExp('^\\s*' + key + '\\s*[:：]\\s*([^\\n]*)', 'm').exec(String(txt == null ? '' : txt));
  if (!m) return { hit: false, ok: false, raw: '' };
  const raw = String(m[1]).trim();
  const st = parseLockStamp(raw);
  if (!st) return { hit: true, ok: false, raw: raw };
  return { hit: true, ok: true, ms: st.ms, secondless: st.secondless, raw: st.raw };
}

function readLockStamp(abs, key) {
  let txt = '';
  try {
    txt = String(fs.readFileSync(abs, 'utf8'));
  } catch (eRl) {
    return { hit: false, ok: false, raw: '', unreadable: true };
  }
  return stampFromText(txt, key);
}

/** 从锁正文取一枚本地时刻（旧签名不变，外部调用方与 S18 断言照旧）。解析本体只此一家＝parseLockStamp／stampFromText。 */
function readLockTime(abs, key) {
  const st = readLockStamp(abs, key || ROUND_KEY);
  return st && st.ok ? st.ms : null;
}

/** 从锁正文取「当前项」：空值（含 无／无（待认领））或没那一行＝手上没活。 */
function currentItem(txt) {
  const s = String(txt == null ? '' : txt);
  const m = /^[ \t>]*当前项[ \t]*[:：][ \t]*(.*)$/m.exec(s);
  if (!m) return { hit: false, id: '', idle: true };
  const raw = String(m[1]).trim();
  const idle = raw === '' || /^(无|—|－|-|待认领|无（待认领）|无\(待认领\))$/.test(raw);
  return { hit: true, id: raw, idle: idle };
}

/** 把数取数口只此一家（ROUND-CAP-3-KNIVES）：现读托管心跳件 note 里那对 `把数[=:：]([0-9]+)`（与体检 A19 同一件、同一家，
 *   不新开计数文件、不开第二个目录）；件读不到／note 里没那对 ⇒ null＝knives=NA。 */
function readKnifeCount(abs) {
  let note = '';
  try {
    note = String(JSON.parse(fs.readFileSync(abs, 'utf8')).note || '');
  } catch (eHb) {
    return null;
  }
  const m = KNIFE_NOTE_RE.exec(note);
  return m ? Number(m[1]) : null;
}

/** 判据只此一家（纯函数，不吃盘不吃钟）：停文件 > 手上没活 > 把数满 3 不起新刀 > 满兜底线只标 wrapUp=DUE > 其余 CONTINUE。 */
function roundVerdict(elapsed, opts) {
  const o = opts || {};
  const stopFile = o.stopFile === true;
  const cur = o.current == null ? { hit: false, id: '', idle: true }
    : (typeof o.current === 'string' ? currentItem(o.current) : o.current);
  const stopPath = o.stopPath == null ? STOP : o.stopPath;
  const raw = o.knives;
  const knives = (raw === null || raw === undefined || !Number.isFinite(Number(raw))) ? null : Number(raw);
  const newKnifeAllowed = !stopFile && (knives === null ? true : knives < KNIFE_CAP);
  const base = {
    remaining: LIMIT_MIN - elapsed,
    knives: knives === null ? 'NA' : knives,
    knifeCap: KNIFE_CAP,
    newKnifeAllowed: newKnifeAllowed,
    newKnifeReason: stopFile ? '停文件在＝不起新刀（刀数制下这一只手仍然第一优先）'
      : (knives === null
        ? 'knives=NA（托管心跳读不出把数）＝不算满也不放红，放行；不许退回按 elapsed 判（elapsed=' + elapsed + 'min 只报数）'
        : (newKnifeAllowed
          ? '把数=' + knives + ' < knifeCap=' + KNIFE_CAP + '（刀数为主；兜底线在 ' + NEW_KNIFE_MIN + 'min，本拍距今 ' + elapsed + 'min）'
          : '把数=' + knives + ' 已满 knifeCap=' + KNIFE_CAP + ' 线：不起新刀，只收当前件'))
  };
  if (stopFile) {
    return Object.assign(base, { decision: 'STOP', wrapUp: 'NONE', reason: '停文件存在（' + stopPath + '）' });
  }
  if (cur.idle) {
    return Object.assign(base, {
      decision: 'STOP', wrapUp: 'NONE',
      reason: '锁里当前项为空（手上没活，可以收）：当前项 ' + (cur.hit ? (cur.id === '' ? '(空值)' : cur.id) : '(锁里没有当前项行)')
    });
  }
  if (elapsed >= LIMIT_MIN) {
    return Object.assign(base, {
      decision: 'CONTINUE', wrapUp: 'DUE',
      reason: '已满 ' + LIMIT_MIN + ' 分钟（兜底）但当前项在切（当前项: ' + cur.id + '）⇒ 切完并签锁再收'
    });
  }
  return Object.assign(base, { decision: 'CONTINUE', wrapUp: 'NONE', reason: '未满 ' + LIMIT_MIN + ' 分钟' });
}

function main() {
  const json = process.argv.indexOf('--json') >= 0;
  const now = Date.now();
  if (!fs.existsSync(LOCK)) {
    const out = { status: 'NO-LOCK', decision: 'STOP', reason: '没有托管锁' };
    process.stdout.write(json ? JSON.stringify(out) + '\n' : 'NO-LOCK decision=STOP reason=没有托管锁\n');
    return 2;
  }
  const start = readLockTime(LOCK, ROUND_KEY);
  if (start === null) {
    const miss = {
      status: 'NO-ROUND-START',
      decision: 'STOP',
      reason: '锁里取不到「' + ROUND_KEY + '」行（本轮起点未知）——不许回落 mtime：锁每件开工都被重写，mtime 会把 60 分钟上限续成无限',
      newKnifeAllowed: false,
      newKnifeLimit: NEW_KNIFE_MIN,
      knifeCap: KNIFE_CAP
    };
    process.stdout.write(json ? JSON.stringify(miss) + '\n'
      : 'NO-ROUND-START decision=STOP reason=' + miss.reason + '\n');
    return 2;
  }
  const elapsed = Math.floor((now - start) / 60000);
  const stop = fs.existsSync(STOP);
  const knives = readKnifeCount(MANAGED_HB);
  const v = roundVerdict(elapsed, { stopFile: stop, current: currentItem(fs.readFileSync(LOCK, 'utf8')), stopPath: STOP, knives: knives });
  const out = {
    status: 'LOCKED',
    start: fmt(start),
    startSource: ROUND_KEY,
    now: fmt(now),
    elapsed: elapsed,
    remaining: v.remaining,
    limit: LIMIT_MIN,
    hardStaleMin: HARD_STALE_MIN,
    knives: v.knives,
    knifeCap: v.knifeCap,
    newKnifeLimit: NEW_KNIFE_MIN,
    newKnifeAllowed: v.newKnifeAllowed,
    newKnifeReason: v.newKnifeReason,
    stopFile: stop,
    decision: v.decision,
    wrapUp: v.wrapUp,
    reason: v.reason
  };
  if (json) {
    process.stdout.write(JSON.stringify(out) + '\n');
  } else {
    process.stdout.write('start=' + out.start + '（' + ROUND_KEY + '）\n');
    process.stdout.write('now=' + out.now + '\n');
    process.stdout.write('elapsed=' + out.elapsed + 'min remaining=' + out.remaining + 'min（软线余额，可为负＝不是停令）\n');
    process.stdout.write('newKnife=' + (v.newKnifeAllowed ? 'ALLOW' : 'STOP')
      + '（knives=' + v.knives + '／knifeCap=' + v.knifeCap + '，距今 ' + elapsed + 'min＋兜底余额 ' + v.remaining + 'min＝' + LIMIT_MIN + '−elapsed） reason=' + v.newKnifeReason + '\n');
    process.stdout.write('decision=' + v.decision + ' wrapUp=' + v.wrapUp
      + '（硬卡死线只报数＝hardStaleMin ' + HARD_STALE_MIN + 'min，本件不因它 STOP） reason=' + v.reason + '\n');
  }
  return 0;
}

if (require.main === module) process.exit(main());
module.exports = {
  main: main, fmt: fmt, readLockTime: readLockTime, readLockStamp: readLockStamp, stampFromText: stampFromText, parseLockStamp: parseLockStamp, currentItem: currentItem, roundVerdict: roundVerdict,
  LIMIT_MIN: LIMIT_MIN, NEW_KNIFE_MIN: NEW_KNIFE_MIN, KNIFE_CAP: KNIFE_CAP, HARD_STALE_MIN: HARD_STALE_MIN,
  ROUND_KEY: ROUND_KEY, MANAGED_HB: MANAGED_HB, readKnifeCount: readKnifeCount, KNIFE_NOTE_RE: KNIFE_NOTE_RE,
};

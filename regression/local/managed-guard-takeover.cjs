'use strict';
/* 鲁班锁 · 本地回归：死轮接管三判（regression/local/managed-guard-takeover.cjs）
 * 跑法：node regression/run.cjs local --only=managed-guard-takeover
 * 题面＝docs/wip/_派单-LOCK-TAKEOVER-10MIN-2026-11-04.txt §二／§四／§六。
 * ★本套件绝不对真树跑 --takeover（那会去动在跑的锁）：删锁那一手只喂注入的临时根与假 fs，
 *   --check 是只读的，才对真树 spawn 一次取形状。 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const G = require('../../scripts/tenonrail-managed-guard.cjs');
const { repoRoot } = require('../lib/repo-root.cjs');

function wr(root, rel, text) {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text, 'utf8');
  return p;
}

/** 假 fs：只给 takeoverApply 用，能精确制造"留底写不进"那一形。 */
function fakeFs(store, opts) {
  const o = opts || {};
  return {
    existsSync: function (p) { return Object.prototype.hasOwnProperty.call(store, p); },
    readFileSync: function (p) {
      if (!Object.prototype.hasOwnProperty.call(store, p)) throw new Error('ENOENT ' + p);
      return store[p];
    },
    writeFileSync: function (p, txt) {
      if (o.failOn && p.indexOf(o.failOn) >= 0) throw new Error('EIO 故意让这一处写不进（夹具）');
      store[p] = String(txt);
    },
    mkdirSync: function () { return undefined; },
    unlinkSync: function (p) { delete store[p]; }
  };
}

function lockText(id) {
  return '本轮开锁时间: 2026-11-04 19:40:00\n当前项开工时间: 2026-11-04 19:40:00\n本轮上限: 60 分钟\n当前项: '
    + id + '\n收尾删锁: 是\n';
}

const GOOD = { stopFile: false, cleanRunning: false, lockAgeMin: 31.4, beatAgeMin: 33.2, knifeCount: 0, handoverOlder: true };

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  const root = repoRoot();
  const guardSrc = fs.readFileSync(path.join(root, 'scripts/tenonrail-managed-guard.cjs'), 'utf8');

  pass('T1 三判齐 ⇒ decision=TAKEOVER，reason 里三条值逐字在场', (function () {
    const v = G.takeoverVerdict(GOOD);
    return v.decision === 'TAKEOVER' && /a=锁 31\.4 分/.test(v.reason) && /b=心跳 33\.2 分/.test(v.reason)
      && /c=近 30 分钟刀笔 0 笔/.test(v.reason) && v.missing.length === 0;
  })());
  pass('T2 缺 (a)（锁只冻 10.2 分）⇒ BLOCK 且点名缺 (a)', (function () {
    const v = G.takeoverVerdict(Object.assign({}, GOOD, { lockAgeMin: 10.2 }));
    return v.decision === 'BLOCK' && v.missing.length === 1 && /^\(a\)/.test(v.missing[0]) && /现读 10\.2 分/.test(v.missing[0]);
  })());
  pass('T3 缺 (c) 两形：有刀笔（2 笔）／交接不比心跳旧 ⇒ 各自 BLOCK 且点名 (c)', (function () {
    const knives = G.takeoverVerdict(Object.assign({}, GOOD, { knifeCount: 2 }));
    const newer = G.takeoverVerdict(Object.assign({}, GOOD, { handoverOlder: false }));
    const na = G.takeoverVerdict(Object.assign({}, GOOD, { knifeCount: null }));
    return knives.decision === 'BLOCK' && /现读 刀笔 2 笔/.test(knives.missing[0])
      && newer.decision === 'BLOCK' && /交接更旧 否/.test(newer.missing[0])
      && na.decision === 'BLOCK' && /刀笔 NA/.test(na.missing[0]);
  })());
  pass('T4 例外一票否决：clean/subset/run.cjs 在跑 ⇒ 三值全齐也不判死，且缺项里写"长操作"', (function () {
    const v = G.takeoverVerdict(Object.assign({}, GOOD, { cleanRunning: true }));
    return v.decision === 'BLOCK' && v.missing.length === 1 && /exception-long-op/.test(v.missing[0])
      && /一律不判死/.test(v.reason);
  })());
  pass('T5 停文件优先：三判齐但有停文件 ⇒ BLOCK 且只报 stop-file（停文件与接管无关那条守住了）', (function () {
    const v = G.takeoverVerdict(Object.assign({}, GOOD, { stopFile: true }));
    return v.decision === 'BLOCK' && v.missing.length === 1 && /^stop-file/.test(v.missing[0]);
  })());
  pass('T6 三条同判才是 TAKEOVER：只齐两条（a+b，c 不成立）⇒ BLOCK 缺 1 条', (function () {
    const v = G.takeoverVerdict(Object.assign({}, GOOD, { knifeCount: 1 }));
    const three = G.takeoverVerdict(GOOD);
    return v.missing.length === 1 && three.missing.length === 0
      && v.reason === '三判不齐＝维持 BLOCK（缺 1 条）';
  })());
  pass('T7 心跳取不到 ⇒ NA 且不接管（不猜、不回落 mtime）：beatAge 三形各给 why', (function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ltk-beat-'));
    try {
      const missing = G.beatAge(path.join(dir, 'nope.json'), Date.now());
      const badJson = G.beatAge(wr(dir, 'bad.json', '{ 这不是 JSON'), Date.now());
      const noAt = G.beatAge(wr(dir, 'noat.json', '{"name":"managed","note":"ok"}'), Date.now());
      const good = G.beatAge(wr(dir, 'ok.json', JSON.stringify({ at: new Date(Date.now() - 40 * 60000).toISOString(), note: '长操作' })), Date.now());
      return missing.ok === false && /NA\(读不到/.test(missing.why)
        && badJson.ok === false && /JSON 解析失败/.test(badJson.why)
        && noAt.ok === false && /缺 at/.test(noAt.why)
        && good.ok === true && Math.abs(good.age - 40) < 1;
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  })());
  const vGood = G.takeoverVerdict(GOOD);
  pass('T8 ★夹具那一形「没留底就不许删」：留底写入抛错 ⇒ deleted=false、锁仍在盘、fails 逐字含「没留底就不许删」', (function () {
    const lockPath = 'root/docs/wip/_托管.lock';
    const store = {};
    store[lockPath] = lockText('IDLE-BEAT-THROTTLE');
    const r = G.takeoverApply({
      fsImpl: fakeFs(store, { failOn: '托管锁留底' }),
      lockPath: lockPath, intDir: 'root/docs/wip/_int', stopPath: 'root/docs/wip/_托管停.txt',
      verdict: vGood, nowMs: new Date('2026-11-04T19:55:00').getTime(),
      beatRunner: function () { return { ok: true, why: '' }; }
    });
    return r.deleted === false && Object.prototype.hasOwnProperty.call(store, lockPath) === true
      && r.fails.some(function (f) { return /没留底就不许删/.test(f); })
      && Object.keys(store).filter(function (k) { return /托管锁留底/.test(k); }).length === 0;
  })());
  pass('T9 心跳那一处没落地 ⇒ 不删锁（留底已在，不假装成功）', (function () {
    const lockPath = 'r2/docs/wip/_托管.lock';
    const store = {};
    store[lockPath] = lockText('IDLE-BEAT-THROTTLE');
    const r = G.takeoverApply({
      fsImpl: fakeFs(store, {}), lockPath: lockPath, intDir: 'r2/docs/wip/_int',
      stopPath: 'r2/docs/wip/_托管停.txt', verdict: vGood,
      nowMs: new Date('2026-11-04T19:55:00').getTime(),
      beatRunner: function () { return { ok: false, why: 'NA(心跳命令退非零)' }; }
    });
    return r.deleted === false && r.fails.some(function (f) { return /心跳那一处留痕没落地＝不删锁/.test(f); })
      && Object.keys(store).some(function (k) { return /托管锁留底/.test(k); });
  })());
  pass('T10 全成那一形（临时真根）：两处留痕＋留底齐 ⇒ 锁被删；留底名形与内容逐字可核', (function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ltk-apply-'));
    try {
      const lockPath = path.join(dir, 'docs/wip/_托管.lock');
      const intDir = path.join(dir, 'docs/wip/_int');
      fs.mkdirSync(path.dirname(lockPath), { recursive: true });
      fs.writeFileSync(lockPath, lockText('LOCK-TAKEOVER-10MIN'), 'utf8');
      let beatNoteSeen = '';
      const r = G.takeoverApply({
        lockPath: lockPath, intDir: intDir, stopPath: path.join(dir, 'docs/wip/_托管停.txt'),
        verdict: vGood, nowMs: new Date('2026-11-04T11:55:00Z').getTime(),
        beatRunner: function (note) { beatNoteSeen = note; return { ok: true, why: '' }; }
      });
      const names = fs.readdirSync(intDir);
      const bk = fs.readFileSync(path.join(intDir, names[0]), 'utf8');
      return r.deleted === true && names.length === 1 && /^托管锁留底-\d{8}-\d{4}\.txt$/.test(names[0])
        && /接管留痕: /.test(bk) && /当前项: LOCK-TAKEOVER-10MIN/.test(bk)
        && fs.existsSync(lockPath) === false && beatNoteSeen === 'takeover:LOCK-TAKEOVER-10MIN';
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  })());
  pass('T11 停文件在 ⇒ 执行形直接拒（不写留痕、不写留底、不删锁）', (function () {
    const store = {};
    const lockPath = 'r3/docs/wip/_托管.lock';
    store[lockPath] = lockText('X');
    store['r3/docs/wip/_托管停.txt'] = '停\n';
    const r = G.takeoverApply({
      fsImpl: fakeFs(store, {}), lockPath: lockPath, intDir: 'r3/docs/wip/_int',
      stopPath: 'r3/docs/wip/_托管停.txt', verdict: vGood, beatRunner: function () { return { ok: true }; }
    });
    return r.deleted === false && r.fails[0] === 'stop-file 存在＝不许接管删锁' && store[lockPath] === lockText('X');
  })());
  pass('T12 三判不齐 ⇒ 执行形不接管（不靠 existsSync 蒙）', (function () {
    const r = G.takeoverApply({
      fsImpl: fakeFs({}, {}), lockPath: 'x', intDir: 'y', stopPath: 'z',
      verdict: G.takeoverVerdict(Object.assign({}, GOOD, { lockAgeMin: 1 }))
    });
    return r.deleted === false && r.fails.length >= 1 && /三判不齐/.test(r.fails[0]);
  })());
  pass('T13 阈值一格不许放宽：冻结线与刀笔窗都＝30，且不许写成 0／Infinity／999；停文件与长操作两支不许删', (function () {
    return G.TAKEOVER_FREEZE_MIN === 30 && G.TAKEOVER_KNIFE_WINDOW_MIN === 30
      && !/TAKEOVER_FREEZE_MIN\s*=\s*(0|Infinity|999|1e9)/.test(guardSrc)
      && !/TAKEOVER_KNIFE_WINDOW_MIN\s*=\s*(0|Infinity|999|1e9)/.test(guardSrc)
      && /停文件存在＝一律 BLOCK（停文件优先，与接管无关）/.test(guardSrc)
      && /长操作不是死轮/.test(guardSrc);
  })());
  pass('L2 禁：!/「任何锁都可接管」那一形（existsSync 之后直接给 TAKEOVER）必须不在正文里',
    !/if \(fs\.existsSync\(LOCK\)\)[\s\S]{0,80}decision: 'TAKEOVER'/.test(guardSrc));
  pass('L2 禁：!/拿锁 mtime 当本轮起点或当心跳年龄续命/（接管判据只吃 at 与三判，不许用锁 mtime 顶心跳）',
    !/beatAgeMin[^]{0,60}statSync\(LOCK\)/.test(guardSrc) && !/ageMinFrom\(fs\.statSync\(BEAT\)/.test(guardSrc));
  pass('L2 禁：!/把删锁写成第一步/（顺序必须 留痕→留底→心跳→删，删只在函数末尾）', (function () {
    const body = guardSrc.slice(guardSrc.indexOf('function takeoverApply'), guardSrc.indexOf('function defaultBeatRunner'));
    const iDel = body.indexOf('unlinkSync');
    return iDel > 0 && iDel === body.lastIndexOf('unlinkSync')
      && body.indexOf('writeFileSync(backupPath') < iDel
      && body.indexOf('opts.beatRunner') < iDel;
  })());
  pass('T14 轮上限数值只住 round-clock：兜底 150、一轮 3 把；本件提示语仍是 60，不许再长出时长或把数判据', (function () {
    const rc = fs.readFileSync(path.join(root, 'scripts/tenonrail-round-clock.cjs'), 'utf8');
    return /const LIMIT_MIN = 150;/.test(rc) && /const KNIFE_CAP = 3;/.test(rc)
      && !/const LIMIT_MIN = 60;/.test(rc)
      && G.ROUND_LIMIT_HINT === 60
      && !/elapsed >= 60/.test(guardSrc) && !/elapsed >= 150/.test(guardSrc)
      && !/const KNIFE_CAP/.test(guardSrc) && !/Age\(6\) 0/.test(guardSrc)
      && guardSrc.indexOf('ROUND_LIMIT_HINT') > guardSrc.indexOf('const ROUND_LIMIT_HINT = 60;')
      && (guardSrc.match(/ROUND_LIMIT_HINT/g) || []).length <= 4;
  })());
  pass('T15 判据只此一家：main 不自己数三条，takeoverVerdict 全件只出现两处（定义＋一处转调）', (function () {
    const hits = (guardSrc.match(/takeoverVerdict\(/g) || []).length;
    return hits === 2 && /report\(c, ps\)/.test(guardSrc) && /takeoverApply\(\{ verdict: r\.v/.test(guardSrc);
  })());
  pass('T16 现网 --check 只读现跑一次：输出必落在三形之一，且退出码 0/2 与形状自洽（值一律取现跑，不拿夹具代替）', (function () {
    let out = '';
    let code = 0;
    try {
      out = execFileSync(process.execPath, [path.join(root, 'scripts/tenonrail-managed-guard.cjs'), '--check'],
        { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) { out = String((e && e.stdout) || ''); code = (e && typeof e.status === 'number') ? e.status : 2; }
    const txt = String(out);
    const canStart = /\[OK\] 可起托管轮/.test(txt);
    const canTake = /\[OK\] 可接管（三判齐）/.test(txt);
    const blocked = /\[BLOCK\]/.test(txt);
    return (code === 0 || code === 2) && ((code === 0 && (canStart || canTake)) || (code === 2 && blocked));
  })());
  pass('T17 真树三值现读打印（同一拍 collect 跑两遍差＜1.5 分＝不是快照编的），且无锁时不假称有锁', (function () {
    const a = G.collect(Date.now(), []);
    const b = G.collect(Date.now() + 30000, []);
    if (!a.lockExists) return a.lockAgeMin === null && a.knifeCount === null;
    return Math.abs(a.lockAgeMin - b.lockAgeMin) < 1.5 && Math.abs(a.beatAgeMin - b.beatAgeMin) < 1.5;
  })());
  pass('T18 产品文件一个字不动：接管那一手只在 docs/wip 与 _int 里写，临时根里四枚产品件逐字节不变', (function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ltk-prod-'));
    try {
      const prod = [
        wr(dir, 'content/js/appEntry.js', "var apiBase = 'https://example.com/your-project';\n"),
        wr(dir, 'api/work.php', "<?php\n// 只读 witness\n"),
        wr(dir, 'includes/tenonrail_app_version.php', "<?php\n$ver = '2.0.7';\n"),
        wr(dir, 'mobile/android/app/src/main/java/App.java', "class App {}\n")
      ];
      const before = prod.map(function (p) { return fs.readFileSync(p, 'utf8'); });
      const lockPath = path.join(dir, 'docs/wip/_托管.lock');
      const intDir = path.join(dir, 'docs/wip/_int');
      fs.mkdirSync(path.dirname(lockPath), { recursive: true });
      fs.writeFileSync(lockPath, lockText('LOCK-TAKEOVER-10MIN'), 'utf8');
      const r = G.takeoverApply({
        lockPath: lockPath, intDir: intDir, stopPath: path.join(dir, 'docs/wip/_托管停.txt'),
        verdict: vGood, nowMs: Date.now(), beatRunner: function () { return { ok: true }; }
      });
      const after = prod.map(function (p) { return fs.readFileSync(p, 'utf8'); });
      return r.deleted === true && JSON.stringify(before) === JSON.stringify(after);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  })());
  pass('T19 当前项取值：锁正文那行取 id 进心跳 note；缺那行 ⇒ 未知项（不写空串）',
    G.currentItem(lockText('ABC')) === 'ABC' && G.currentItem('本轮开锁时间: x\n') === '未知项'
      && G.currentItem('当前项：ABC') === 'ABC');
  pass('T20 留底名形带时刻且同一分钟幂等：leaveName 只认分钟位（不给同一分钟内两枚不同名）', (function () {
    const a = G.leaveName(new Date('2026-11-04T19:55:03').getTime());
    const b = G.leaveName(new Date('2026-11-04T19:55:59').getTime());
    const c = G.leaveName(new Date('2026-11-04T20:55:00').getTime());
    return a === b && a === '托管锁留底-20261104-1955.txt' && c !== a;
  })());
  pass('T21 CLI 打印那一手现跑（注入 procs 与读数，不碰真锁）：三判齐 ⇒ 打 [OK] 可接管、三值逐字在场、并给 [next] 那一手；退 0', (function () {
    const cap = captureMain({
      reading: { stopFile: false, lockExists: true, lockAgeMin: 31.4, beatAgeMin: 33.2, knifeCount: 0, handoverOlder: true, beatWhy: '', handoverWhy: '' },
      procsFn: function () { return []; }, argv: ['--check']
    });
    return cap.code === 0 && cap.out.indexOf('[OK] 可接管（三判齐）') >= 0
      && cap.out.indexOf('a=锁 mtime 冻结 31.4 分') >= 0 && cap.out.indexOf('b=心跳 at 未前跳 33.2 分') >= 0
      && cap.out.indexOf('刀笔 0 笔') >= 0
      && cap.out.indexOf('[next] 跑 node scripts/tenonrail-managed-guard.cjs --takeover') >= 0;
  })());
  pass('T22 CLI 同一手：只缺 (a)（锁冻 12 分）⇒ 打 [BLOCK] lock-held 并点名缺 (a)、退 2，且不许出现「可接管」字样', (function () {
    const cap = captureMain({
      reading: { stopFile: false, lockExists: true, lockAgeMin: 12.0, beatAgeMin: 33.2, knifeCount: 0, handoverOlder: true, beatWhy: '', handoverWhy: '' },
      procsFn: function () { return []; }, argv: ['--check']
    });
    return cap.code === 2 && cap.out.indexOf('[BLOCK] lock-held') >= 0 && cap.out.indexOf('[BLOCK] 缺 (a)') >= 0
      && cap.out.indexOf('缺 1 条') >= 0 && cap.out.indexOf('可接管') < 0;
  })());
  pass('T23 CLI 无锁那一手：退 0 且打可起轮；--takeover 在无锁时退 2 并逐字写明「不写留底、不碰心跳」（不拿夹具冒充真删）', (function () {
    const none = { stopFile: false, lockExists: false, lockAgeMin: null, beatAgeMin: 1, knifeCount: null, handoverOlder: null, beatWhy: '', handoverWhy: '' };
    const a = captureMain({ reading: none, procsFn: function () { return []; }, argv: ['--check'] });
    const b = captureMain({ reading: none, procsFn: function () { return []; }, argv: ['--takeover'] });
    return a.code === 0 && a.out.indexOf('[OK] 可起托管轮') >= 0
      && b.code === 2 && b.out.indexOf('无锁可接管（不写留底、不碰心跳）') >= 0;
  })());
  pass('T24 三值取不到时不许蒙：心跳 NA（读不到件）⇒ CLI 打「心跳那一判取不到：NA(…)」并仍 BLOCK（不回落 mtime、不判可接管）', (function () {
    const cap = captureMain({
      reading: { stopFile: false, lockExists: true, lockAgeMin: 44.0, beatAgeMin: null, knifeCount: 0, handoverOlder: true,
        beatWhy: 'NA(读不到 _判活-managed.json)', handoverWhy: 'NA(心跳无 at 可比)' },
      procsFn: function () { return []; }, argv: ['--check']
    });
    return cap.code === 2 && cap.out.indexOf('心跳那一判取不到：NA(读不到 _判活-managed.json)') >= 0
      && cap.out.indexOf('可接管') < 0 && cap.out.indexOf('缺 (b)') >= 0;
  })());

  pass('T25 申报与实物相符：§逻辑链 必改列点到的字面逐枚都在 guard 正文；guard 里不许有 --force／环境变量开关', (function () {
    const need = ['takeoverVerdict(v)', 'beatAge(file, nowMs)', 'knifeCommitCount(root, minutes)',
      'handoverVsBeat(handoverFile, beatMs)', 'TAKEOVER_FREEZE_MIN', 'TAKEOVER_KNIFE_WINDOW_MIN',
      'main(opts)', 'main()', 'if (require.main === module) process.exit(main())', 'takeoverApply(o)',
      'LEAVE_PREFIX', 'takeover:', 'unlinkSync(lockPath)', 'leaveName(nowMs)', '接管留痕: '];
    const miss = need.filter(function (k) { return guardSrc.indexOf(k) < 0; });
    return miss.length === 0 && guardSrc.indexOf('--force') < 0 && !/process\.env\.(TENONRAIL_)?TAKEOVER/.test(guardSrc);
  })());
  pass('L2 禁：!/if \(!beat\.ok\) return \{ age: 0/ 那一形不许进 beatAge（读不到必须 ok:false＋age:null，不许当 0 分放行）', (function () {
    const a = guardSrc.indexOf('function beatAge');
    const b = guardSrc.indexOf('function knifeCommitCount');
    const body = a >= 0 && b > a ? guardSrc.slice(a, b) : '';
    return body.length > 0 && !/if\s*\(\s*!beat\.ok\s*\)\s*return\s*\{\s*age:\s*0/.test(body);
  })());
  function captureMain(opts) {
    const save = console.log;
    const buf = [];
    console.log = function (x) { buf.push(String(x)); };
    let code = 99;
    try { code = G.main(opts); } finally { console.log = save; }
    return { code: code, out: buf.join(String.fromCharCode(10)) };
  }
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/managed-guard-takeover', run: run };

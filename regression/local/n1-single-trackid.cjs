'use strict';
/* 双链合并（N1 刀 B）：`_nativeTrackId` 单写函数 ＋ 切曲窗内按 want 分治。
   判据一：N1 方案 :244「赋值仍多于一处即判错」——运行期只许 `_setNativeTrackId` 体内写一次，
           构造器的空串初始化是初始化，不算运行期改写。
   判据二：A14 半同步的真因不是「两链各写一份」，而是 `_noteEngineTrack` 的 `_cutPending` 门控一刀切：
           引擎已经到 `_loadWantId` 那首、声音和字幕都换了，展示模型（track/index）仍停在旧曲。
           窗内只挡「旧曲的迟到读数」，新曲必须立即对齐。
   本件＝regression/local/n1-single-trackid.cjs（§4.2-174 核的是这条全文路径字面＋readFileSync＋断言字面三样同在正文）。 */
// 防：!/!_nativeTrackId\s*=\s*/（运行期裸赋值不得回潮）　防：!/_noteEngineTrack:813/（「窗里不抢」不得扩成一律不 adopt）
/* 两条原句禁止列，本件以计数与行为双重反锁。 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const NATIVE = 'content/player-shell/tenonrailPlayerNative.js';
const CORE = 'content/player-shell/playerCore.js';
const PREFETCH = 'content/js/tenonrailPrefetchArmSync.js';
const SEEK = 'content/player-shell/nativePlaylistSeek.js';
const SUITES = [NATIVE, CORE, PREFETCH, SEEK];

function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }

/* 按花括号配平取函数本体（与 a14-lockscreen-skip.cjs 同一取法，免引号/正则误判） */
function grab(src, name) {
  const s = String(src);
  const i = s.indexOf('PlayerCore.prototype.' + name + ' = function');
  if (i < 0) return { at: -1, body: '' };
  let d = 0;
  const start = s.indexOf('{', i);
  for (let j = start; j < s.length; j++) {
    if (s[j] === '{') d++;
    else if (s[j] === '}') { d--; if (!d) return { at: i, body: s.slice(i, j + 1) }; }
  }
  return { at: i, body: '' };
}

/* 单写函数体内赋值数：必须是 1 */
function setterWrites(src) {
  const b = grab(src, '_setNativeTrackId');
  if (!b.body) return -1;
  return (b.body.match(/(?:this|self|core)\._nativeTrackId\s*=/g) || []).length;
}

/* 体内之外、非构造器空串初始化的运行期改写数：必须是 0 */
function strayWrites(src) {
  const b = grab(src, '_setNativeTrackId');
  let rest = b.body ? String(src).slice(0, b.at) + String(src).slice(b.at + b.body.length) : String(src);
  rest = rest.replace(/(?:this|self|core)\._nativeTrackId\s*=\s*''\s*;/g, '');
  return (rest.match(/(?:this|self|core)\._nativeTrackId\s*=/g) || []).length;
}

function setterCalls(src) {
  return (String(src).match(/\._setNativeTrackId\(/g) || []).length;
}

/* 只装 _noteEngineTrack 本体；_adoptNativeTrackId 用同语义的最小实现顶替，
   本体自己由 a14-lockscreen-skip.cjs T13b 锁（落快照、emit trackchange），不在这里重复判。 */
function loadNote(nativeSrc) {
  const note = grab(nativeSrc, '_noteEngineTrack').body;
  if (!note) return null;
  return new Function('var PlayerCore = function () {};\n' + note + '\nreturn PlayerCore;')();
}

function realAdopt(tid) {
  const id = tid == null ? '' : String(tid);
  if (!id) return false;
  const q = this.queue || [];
  for (let i = 0; i < q.length; i++) {
    if (q[i] && q[i].id != null && String(q[i].id) === id) {
      this.index = i;
      this.track = q[i];
      this._nativeTrackId = id;
      return true;
    }
  }
  return false;
}

function mkCore(over) {
  const base = {
    queue: [{ id: '1111' }, { id: '2222' }],
    index: 0,
    track: { id: '1111' },
    _nativeTrackId: '1111',
    _engineTrackId: '',
    _cutPending: 0,
    inFlight: 0,
    _loadWantId: '',
    emit: function () {},
    _adoptNativeTrackId: realAdopt,
    _pushEngineLyric: function () {}
  };
  return Object.assign(base, over || {});
}

/* 静态判据（可被负向夹具直接喂源码） */
function judge(set) {
  const s = set || {};
  const native = String(s.native || '');
  const prefetch = String(s.prefetch || '');
  const seek = String(s.seek || '');
  const core = String(s.core || '');
  const f = [];
  if (setterWrites(native) !== 1) f.push('单写函数 _setNativeTrackId 体内赋值数不是 1');
  if (strayWrites(native) !== 0) f.push('tenonrailPlayerNative.js 仍有单写函数之外的运行期赋值');
  if (strayWrites(core) !== 0) f.push('playerCore.js 仍有单写函数之外的运行期赋值');
  if (strayWrites(prefetch) !== 0) f.push('tenonrailPrefetchArmSync.js 仍有裸赋值');
  if (strayWrites(seek) !== 0) f.push('nativePlaylistSeek.js 仍有裸赋值');
  return f;
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) { if (cond) { lines.push('[OK] ' + name); } else { ok = false; lines.push('[FAIL] ' + name); } }

  const native = read(NATIVE);
  const core = read(CORE);
  const prefetch = read(PREFETCH);
  const seek = read(SEEK);

  /* ---- X1 单写入口 ---- */
  pass('X1a 单写函数 _setNativeTrackId 在盘，体内赋值恰好 1 处', setterWrites(native) === 1);
  pass('X1b 本文件除构造器初始化外无运行期裸赋值', strayWrites(native) === 0);
  pass('X1c playerCore.js 只有构造器初始化一处', strayWrites(core) === 0);
  pass('X1d 静态判据齐（三文件全过）', judge({ native: native, core: core, prefetch: prefetch, seek: seek }).length === 0);
  judge({ native: native, core: core, prefetch: prefetch, seek: seek }).forEach(function (x) { pass('X1x 明细：' + x, false); });

  /* ---- X2 八点改调 ---- */
  pass('X2a 本文件 6 处旧写入改调单写函数', setterCalls(native) === 6);
  pass('X2b tenonrailPrefetchArmSync.js 改调 1 处', setterCalls(prefetch) === 1);
  pass('X2c nativePlaylistSeek.js 改调 1 处', setterCalls(seek) === 1);

  /* ---- X3 窗内按 want 分治（行为） ---- */
  const PC = loadNote(native);
  pass('X3 真函数 _noteEngineTrack 可装载', !!PC && typeof PC.prototype._noteEngineTrack === 'function');

  const s1 = mkCore({ _cutPending: 1, _loadWantId: '2222', track: { id: '1111' }, index: 0, _engineTrackId: '1111' });
  if (PC) PC.prototype._noteEngineTrack.call(s1, '2222');
  pass('X3a 窗内引擎已到 want 那首 ⇒ 展示模型立即跟上（A14 半同步当场消）', s1.track && String(s1.track.id) === '2222' && s1.index === 1);

  const s2 = mkCore({ _cutPending: 1, _loadWantId: '2222', track: { id: '2222' }, index: 1, _engineTrackId: '2222' });
  if (PC) PC.prototype._noteEngineTrack.call(s2, '1111');
  pass('X3b 窗内旧曲迟到读数 ⇒ 展示模型不被拉回', s2.track && String(s2.track.id) === '2222' && s2.index === 1);

  const s3 = mkCore({ _cutPending: 0, _loadWantId: '2222', track: { id: '1111' }, index: 0, _engineTrackId: '1111' });
  if (PC) PC.prototype._noteEngineTrack.call(s3, '2222');
  pass('X3c 窗外照旧对齐（老行为不退化）', s3.track && String(s3.track.id) === '2222' && s3.index === 1);

  /* ---- X4 负向：判据能红 ---- */
  pass('X4a 负向：空源码 ⇒ 静态判据必红', judge({}).length > 0);
  pass('X4b 负向：恢复一处裸赋值 ⇒ 当场红',
    judge({ native: native.replace('self._setNativeTrackId(engineTid);', 'self._nativeTrackId = engineTid;'), core: core, prefetch: prefetch, seek: seek }).length > 0);
  pass('X4c 负向：外部件恢复裸赋值 ⇒ 当场红',
    judge({ native: native, core: core, prefetch: prefetch.replace('core._setNativeTrackId(tid);', 'core._nativeTrackId = tid;'), seek: seek }).length > 0);
  const flatSrc = native.replace('else if (!want || id === want) this._adoptNativeTrackId(id);', '');
  const PCflat = loadNote(flatSrc);
  const f1 = mkCore({ _cutPending: 1, _loadWantId: '2222', track: { id: '1111' }, index: 0, _engineTrackId: '1111' });
  if (PCflat) PCflat.prototype._noteEngineTrack.call(f1, '2222');
  pass('X4d 负向：退回一刀切门控 ⇒ 窗内新曲不同源，当场红', !(f1.track && String(f1.track.id) === '2222'));
  const noSetter = native.replace('PlayerCore.prototype._setNativeTrackId = function', 'PlayerCore.prototype._setNativeTrackIdGone = function');
  pass('X4e 负向：抽掉单写函数 ⇒ 当场红', setterWrites(noSetter) !== 1 || strayWrites(noSetter) !== 0);

  /* ---- L2 反锁：两条禁止错赋值，可被源码回退真实违反 ---- */
  pass('L2 禁 _setNativeTrackId 之外另长回填/对齐函数（_alignDisplayToEngine 形、_setNativeTrackId2 形）',
    !/_setNativeTrackId2\b|_alignDisplayToEngine|_adoptNativeTrackId_2/.test(native));
  pass('L2 禁 一刀切门控回潮（门控行后直接早退＝窗内一律不 adopt 的旧形）',
    !/if \(!this\._cutPending && !this\.inFlight\) this\._adoptNativeTrackId\(id\);\s*if \(this\._engineTrackId === id\) return;/.test(native));

  /* ---- X5 注册与不破 ---- */
  pass('X5 本套件已注册', read('regression/run.cjs').indexOf("require('./local/n1-single-trackid.cjs')") >= 0);
  pass('X5b 不碰请求曲：_noteEngineTrack 不写 _loadWantId',
    grab(native, '_noteEngineTrack').body.indexOf('_loadWantId =') < 0);
  pass('X5c 不另造回填函数', native.indexOf('_alignDisplayToEngine') < 0 && native.indexOf('_adoptNativeTrackId_2') < 0);
  pass('X5d 单例仍只有一处 getCore', (core.match(/function getCore\(audioEl\)/g) || []).length === 1);

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/n1-single-trackid', run: run, judge: judge };
if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}

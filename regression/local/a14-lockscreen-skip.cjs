'use strict';
/* 防：!/sQueueLive/（投递判定不得退回只看队列在线标志）；防：!/advanceFromSnap(svc, d)/（回落入口不得被删）
   防：!/core.track/（展示模型不得由 UI 层直接补，须走 _adoptNativeTrackId）；防：!/this._loadWantId = id/（请求曲不得被对齐逻辑写）；防：!/load(id)/（不许以重复装载代替对齐）
   防：!/var cur = track;/（字幕侧不得把守卫改成无条件取本次入参＝取消曲目比对）
   A14a：锁屏 skip 投递确认（ack）＋500ms 原生回落＋随机分支同源判定＋回前台对账。
   CRASH-M3-SYNC：把「实际播放的曲目 vs 字幕显示的曲目同一首」这条判据的三处取数面钉住（原生会话标题、字幕依托的曲目身份、既有阈值数字）。
   本件＝regression/local/a14-lockscreen-skip.cjs（KR-07 唯一落点；§4.2-174 核的是这条全文路径字面＋readFileSync＋会话命令字面三样同在正文）。 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const PLUG = 'mobile/android/app/src/main/java/com/your-project/app/PlaybackKeepAlivePlugin.java';
const LOCKEND = 'mobile/android/app/src/main/java/com/your-project/app/SdyLockEnd.java';
const SESSION = 'mobile/android/app/src/main/java/com/your-project/app/SdySessionPlayer.java';
const JS = 'content/player-shell/tenonrailPlayerNative.js';
const LYRICS = 'content/player-shell/lyrics-panel/lyrics-render.js';
const MEASURE = 'regression/emu/lib/measure.cjs';
const SESSION_CMD = 'dumpsys media_session';
const OK_LINE = 'const OK = { soundMs: 3000, openMs: 1800, lyricMs: 2200, nextMs: 3000, srtMs: { cold: 3500, warm: 1500 } };';
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
function grab(src, name) {
  var s = String(src);
  var i = s.indexOf('PlayerCore.prototype.' + name + ' = function');
  if (i < 0) return '';
  var d = 0, start = s.indexOf('{', i);
  for (var j = start; j < s.length; j++) {
    if (s[j] === '{') d++;
    else if (s[j] === '}') { d--; if (!d) return s.slice(i, j + 1); }
  }
  return '';
}
function judge(set) {
  var plug = String((set && set.plug) || '');
  var lock = String((set && set.lock) || '');
  var js = String((set && set.js) || '');
  var f = [];
  if (plug.indexOf('static boolean canDeliver()') < 0) f.push('缺 canDeliver()');
  if (plug.indexOf('if (canDeliver()) {') < 0) f.push('emitSkip 未改走 canDeliver()');
  if (plug.indexOf('sSkipGen') < 0) f.push('缺 sSkipGen');
  if (plug.indexOf('sSkipAckGen') < 0) f.push('缺 sSkipAckGen');
  if (plug.indexOf('ackSkip(PluginCall') < 0) f.push('缺 ackSkip 回执');
  if (plug.indexOf('postDelayed(') < 0 || plug.indexOf('500') < 0) f.push('缺 500ms 回落');
  if (lock.indexOf('&& PlaybackKeepAlivePlugin.canDeliver()') < 0) f.push('随机分支未接 canDeliver()');
  if (js.indexOf('_ackNativeSkip') < 0) f.push('JS 未 ack');
  if (js.indexOf('visibilitychange') < 0) f.push('JS 无回前台对账');
  if (js.indexOf('getState') < 0) f.push('对账未读 getState');
  if (js.indexOf('_engineTrackId = id') < 0) f.push('对账未记下引擎曲');
  /* 2026-11-16 更正：这条原来写的是「出现 _adoptNativeTrackId(id) 就红」，把正规入口认成了
     「把引擎曲写进请求曲」。实物是 _adoptNativeTrackId 只写 index/track/_nativeTrackId 并 emit，
     一个字也不碰 _loadWantId——误判的结果是后来人不敢调它、另造一个重复函数（_alignDisplayToEngine）。
     真负向只认请求曲本身被写。 */
  if (js.indexOf('_loadWantId =') >= 0) f.push('对账把引擎曲写进了请求曲（_loadWantId 不得被赋值）');
  if (js.indexOf('_adoptNativeTrackId(') < 0) f.push('对账未走正规入口 _adoptNativeTrackId');
  return f;
}
/* CRASH-M3-SYNC 的取数面判定：三处读法缺一处就是判据失锚（同源验收就没法跑） */
function judgeFaces(f) {
  var lyrics = String((f && f.lyrics) || '');
  var measure = String((f && f.measure) || '');
  var session = String((f && f.session) || '');
  var r = [];
  if (lyrics.indexOf('var cur = shared.lastTrack || track;') < 0) r.push('字幕未读当前依托（lastTrack）');
  if (lyrics.indexOf('String(cur.id) !== want') < 0) r.push('字幕缺曲目 id 守卫（会拿上一首的字幕当本轮）');
  if ((lyrics.match(/shared\.lastTrack = /g) || []).length !== 3) r.push('字幕依托写入点数变了（应为 3 处）');
  if (measure.indexOf("getElementById('full-lyrics-body')") < 0) r.push('缺字幕 DOM 读法');
  if (measure.indexOf('getLyricsState') < 0) r.push('缺原生插件字幕态读法');
  if (measure.indexOf(OK_LINE) < 0) r.push('收敛阈值被改（必须逐字用现网 OK）');
  if (session.indexOf('audibleMetadata(svc.engine.sessionMetadata())') < 0) r.push('会话标题不再取自引擎（另立一份真源）');
  return r;
}

function loadReconcile(src) {
  var body = grab(src, '_reconcileNativeTrack');
  if (body.indexOf('function') < 0) return null;
  return new Function('global', 'var PlayerCore = function () {};\n' + body + '\nreturn PlayerCore;')({ document: {} });
}
async function run() {
  const lines = []; let ok = true;
  function pass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }
  const plug = read(PLUG), lock = read(LOCKEND), js = read(JS), session = read(SESSION);
  pass('T1 三处源码形状齐', judge({ plug: plug, lock: lock, js: js }).length === 0);
  pass('T2 负向：空源码必红', judge({}).length > 0);
  pass('T3 emitSkip 回落仍走 advanceFromSnap(svc, d)', plug.indexOf('SdyEngineQueue.skipFromSnap(dir)') >= 0 && lock.indexOf('advanceFromSnap(svc, d)') >= 0);
  const ackAt = js.indexOf('_ackNativeSkip()');
  const nextAt = js.indexOf('self.next()');
  pass('T4 ack 在 next 之前', ackAt > 0 && nextAt > ackAt);
  pass('T5 hasNextMediaItem 恒 true 保留（OEM 卡片依赖）', /hasNextMediaItem\(\)\s*\{\s*return true;/.test(session));
  pass('T6 本套件已注册', read('regression/run.cjs').indexOf("require('./local/a14-lockscreen-skip.cjs'),") >= 0);
  pass('T6b JS 调 plug.ackSkip()', /plug\.ackSkip\(\)/.test(js));
  pass('L2 禁 随机分支退回只看 sQueueLive', lock.indexOf('randomLive && !"ended".equals(d) {') < 0);
  pass('L2 禁 投递判定退回只看 sQueueLive', plug.indexOf('if (sQueueLive) {') < 0);
  const PC = loadReconcile(js);
  pass('T7 对账真函数可装载', !!PC && typeof PC.prototype._reconcileNativeTrack === 'function');
  var adopted = '', fake = {
    _usingNative: true,
    track: { id: 'b' },
    _nativePlug: function () { return { getState: function () { return Promise.resolve({ trackId: 'a' }); } }; },
    _adoptNativeTrackId: function (id) { adopted = String(id); return true; }
  };
  if (PC) PC.prototype._reconcileNativeTrack.call(fake);
  await new Promise(function (r) { setTimeout(r, 10); });
  /* 2026-11-16 更正：这三条（T8/T8b/L2）原来断言「回前台不许调 _adoptNativeTrackId」，把正规对账入口
     认成了「把引擎曲写进请求曲」。实物：该函数只写 index/track/_nativeTrackId、emit('trackchange')、
     落一次快照，一个字不碰 _loadWantId（唯一写入在 content/js/tenonrailStateWrite.js:7）。
     判据纠正后的口径：回前台、锁屏回落两条路都**必须**交给它；真负向只认请求曲被写（见 T12b 的静态断言与 judge()）。 */
  pass('T8 回前台把展示模型交给正规入口（不靖走、不另造）', adopted === 'a' && fake._engineTrackId === 'a');
  var lyricPushes = 0, adoptLyric = 0;
  var fakeLyric = {
    _usingNative: true,
    _engineTrackId: 'old',
    track: { id: 'old' },
    _nativePlug: function () { return { getState: function () { return Promise.resolve({ trackId: 'new' }); } }; },
    _adoptNativeTrackId: function (id) { adoptLyric += 1; return true; },
    _pushEngineLyric: function () { lyricPushes += 1; }
  };
  if (PC) PC.prototype._reconcileNativeTrack.call(fakeLyric);
  await new Promise(function (r) { setTimeout(r, 10); });
  pass('T8b 回前台引擎号变了：对账一次、字幕推一次', lyricPushes === 1 && fakeLyric._engineTrackId === 'new' && adoptLyric === 1);
  const noteBody = grab(js, '_noteEngineTrack');
  const pushBody = grab(js, '_pushEngineLyric');
  const skipBody = grab(js, '_onNativeEngineSkip');
  pass('T9 原生已切到下一首先记下引擎号，号变了且不在切曲窗才推字幕',
    skipBody.indexOf('_noteEngineTrack(advId)') >= 0
    && noteBody.indexOf('if (!this._cutPending && !this.inFlight) this._pushEngineLyric();') >= 0
    && pushBody.indexOf('flushAfterAlign') >= 0
    && pushBody.indexOf('if (this._cutPending || this.inFlight) return;') >= 0);
  pass('T9 负向：去掉推送就挡不住旧写法',
    noteBody.replace('this._pushEngineLyric();', '').indexOf('_pushEngineLyric') < 0);
  var NotePC = new Function('global', 'var PlayerCore = function () {};\n' + noteBody + '\nreturn PlayerCore;')({});
  var noted = 0;
  var engCore = {
    _engineTrackId: '7525',
    _cutPending: 0,
    inFlight: 0,
    emit: function () {},
    adopted: 0,
    _adoptNativeTrackId: function () { this.adopted += 1; },
    _pushEngineLyric: function () { noted += 1; }
  };
  NotePC.prototype._noteEngineTrack.call(engCore, '1256');
  pass('T10 引擎从上一首换成新曲会推一次字幕，并把展示模型交给正规入口对账',
    noted === 1 && engCore._engineTrackId === '1256' && engCore.adopted === 1);
  noted = 0;
  engCore._cutPending = 1;
  engCore._loadWantId = '1256';
  engCore._engineTrackId = '7525';
  NotePC.prototype._noteEngineTrack.call(engCore, '1256');
  pass('T10b 切曲过程中只记下要去的那首，不在这里再推', noted === 0 && engCore._engineTrackId === '1256');
  var adopted2 = '', fake2 = {
    _usingNative: true,
    track: { id: 'a' },
    _nativePlug: function () { return { getState: function () { return Promise.resolve({ trackId: 'a' }); } }; },
    _adoptNativeTrackId: function (id) { adopted2 = String(id); return true; }
  };
  if (PC) PC.prototype._reconcileNativeTrack.call(fake2);
  await new Promise(function (r) { setTimeout(r, 10); });
  /* 同 id 也交给正规入口（它内部 changed 判断保证不重写快照、不重发 emit，见 T13b）。旧断言「同 id 不得采纳」会把这条路整根切断。 */
  pass('L2 同 id 也交给正规入口（幂等由函数本体保证）', adopted2 === 'a');
  /* ---- CRASH-M3-SYNC：字幕与声音同源的取数面 ---- */
  const lyrics = read(LYRICS), measure = read(MEASURE);
  const faces = judgeFaces({ lyrics: lyrics, measure: measure, session: session });
  pass('C1 该绿：三处取数面齐（字幕依托＋曲目守卫＋会话标题同源＋阈值未新造）', faces.length === 0);
  faces.forEach(function (x) { pass('C1x 明细：' + x, false); });
  pass('C2 该红：抹掉字幕曲目 id 守卫 ⇒ 取数面当场红',
    judgeFaces({ lyrics: lyrics.replace('String(cur.id) !== want', 'true !== true'), measure: measure, session: session }).length > 0);
  pass('C3 该红：把 OK 阈值改一个新数 ⇒ 取数面当场红（判据不许自造阈值）',
    judgeFaces({ lyrics: lyrics, measure: measure.replace(OK_LINE, 'const OK = { soundMs: 3000, openMs: 1800, lyricMs: 2500, nextMs: 3000, srtMs: { cold: 3500, warm: 1500 } };'), session: session }).length > 0);
  pass('C4 该红：会话标题改成自造一份 ⇒ 取数面当场红',
    judgeFaces({ lyrics: lyrics, measure: measure, session: session.replace('audibleMetadata(svc.engine.sessionMetadata())', 'audibleMetadata(null)') }).length > 0);
  pass('C5 防：字幕侧不得出现无条件取本次入参的回退形', !/var cur = track;/.test(lyrics));
  pass('C5b 防：会话不得回落到 audibleMetadata(null)（丢掉引擎真源）', !/audibleMetadata\(null\)/.test(session));
  pass('C5c 防：字幕判据不得退化成只看有无文本', !/lyricOk\s*=\s*text\.length\s*>\s*0/.test(measure));
  pass('C6 该绿：会话读数命令面有唯一出处（开刀轮照抄这一条）', SESSION_CMD === 'dumpsys media_session');
  /* ---- 展示模型对齐（2026-11-16 本机复现“解锁后界面与声音两首曲子”后补的判据面）----
     锁屏期间原生按快照推进换了曲，JS 只把引擎号写回、core.track 留在旧曲 ⇒ 页面标题与出声不一致。
     正规入口就是件内既有的 _adoptNativeTrackId（写 index/track、落快照、emit('trackchange')）：
     A14a 稿「解锁后标题要对」点名的就是它；反例列同时禁「在 UI 层直接补标题」，
     也不许为这件事另造一个函数——判据 judge() 里那条把正规入口认成违规的旧断言已在本拍更正。 */
  var reconBody = grab(js, '_reconcileNativeTrack');
  var noteBody2 = grab(js, '_noteEngineTrack');
  pass('T11 两处入口都转调 _adoptNativeTrackId（不另造对齐函数）',
    reconBody.indexOf('self._adoptNativeTrackId(id)') >= 0
    && noteBody2.indexOf('this._adoptNativeTrackId(id)') >= 0);
  pass('T11b 负向：件内不得长出第二套对齐实现（_alignDisplayToEngine 形）',
    js.indexOf('_alignDisplayToEngine') < 0);
  var adoptCalls = 0, adoptId = '';
  var fakeRecon = {
    _usingNative: true, _engineTrackId: '', _cutPending: 0, inFlight: 0,
    _nativePlug: function () { return { getState: function () { return Promise.resolve({ trackId: 'a' }); } }; },
    _adoptNativeTrackId: function (id) { adoptCalls += 1; adoptId = String(id); return true; },
    _pushEngineLyric: function () {}
  };
  if (PC) PC.prototype._reconcileNativeTrack.call(fakeRecon);
  await new Promise(function (r) { setTimeout(r, 10); });
  pass('T11c 回前台读到引擎在 a ⇒ 真调对账把展示模型拉过去',
    adoptCalls === 1 && adoptId === 'a');
  var callsCut = 0;
  var fakeCut = {
    _usingNative: true, _engineTrackId: '', _cutPending: 1, inFlight: 0,
    _nativePlug: function () { return { getState: function () { return Promise.resolve({ trackId: 'a' }); } }; },
    _adoptNativeTrackId: function () { callsCut += 1; return true; },
    _pushEngineLyric: function () {}
  };
  if (PC) PC.prototype._reconcileNativeTrack.call(fakeCut);
  await new Promise(function (r) { setTimeout(r, 10); });
  pass('T12 负向：切曲窗里不抢（装载未完时对账会把界面拽回旧曲）', callsCut === 0);
  pass('T12b 负向：两处入口都不得写请求曲（_loadWantId 只许由 tenonrailStateWrite.js:7 写）',
    reconBody.indexOf('_loadWantId =') < 0 && noteBody2.indexOf('_loadWantId =') < 0);
  pass('T13 负向：抹掉对账里的转调 ⇒ 当场红（否则回前台那条路悄悄失效）',
    reconBody.replace('self._adoptNativeTrackId(id)', '').indexOf('_adoptNativeTrackId(id)') < 0);
  var adoptBody = grab(js, '_adoptNativeTrackId');
  pass('T13b 对账函数本体仍落快照、仍 emit(trackchange)（标题与时长靠它刷新）',
    adoptBody.indexOf('writeQueueSnapshot') >= 0 && adoptBody.indexOf("emit('trackchange'") >= 0);
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/a14-lockscreen-skip', run: run, judge: judge };
if (require.main === module) {
  run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
}

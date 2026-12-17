'use strict';
/* 连点切曲双字段分流：画面认最后一次点击、声音跟引擎。
   防：!/releaseCut\(self, 'cut-other-id'\)/（落到上一击不许再交卷）
   防：!/_wantSeq/（禁止另造请求号：_loadWantId 本身就是编号）
   防：!/_loadWantId = ''/（超时不许清目标；_loadWantId='' 同理）
   防：!/_wantOpen = 0;\s*\n\s*\}\)/（超时兜底不许顺手把兑现标记清掉）
   落第三首那段的旧形还带着 global.SdyCutAlign 伪依赖（没装 SdyCutAlign 就不停声），本刀连同条件一起去掉。
   防：!/_engineTrackId/（采纳门不许把引擎字段也一起改，字幕要跟声音）
   防：!/return/（「只丢」那支不许 return 掉后面的字幕归属）
   防：!/releaseCut(self,'cut-other-id')/（不许再交卷）
   防：!/releaseCut('cut-other-id')/（同一把锁的不带 self 形）
   防：!/_loadWantId=''/（超时不许清目标）
   G0 编号立起／G1 采纳门／G2 停上一击并重投／G3 锁屏先认目标。
   本件＝regression/local/cut-want-open.cjs（§4.2-174 核的是这条全文路径字面＋readFileSync＋断言字面三样同在正文）。 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const NATIVE = 'content/player-shell/tenonrailPlayerNative.js';
const LOADCUT = 'content/js/tenonrailLoadCut.js';

function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }

/* 按花括号配平取函数本体（与 a14-lockscreen-skip.cjs、n1-single-trackid.cjs 同一取法） */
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

/* 只装 _noteEngineTrack 本体：_adoptNativeTrackId 用记账桩顶替，
   它自身的写法由 a14-lockscreen-skip.cjs T13b 锁，不在这里重复判。 */
function loadNote(nativeSrc) {
  const note = grab(nativeSrc, '_noteEngineTrack').body;
  if (!note) return null;
  return new Function('var PlayerCore = function () {};\n' + note + '\nreturn PlayerCore;')();
}

function mkCore(over) {
  const base = {
    queue: [{ id: '1111' }, { id: '2222' }, { id: '3333' }],
    index: 0,
    track: { id: '1111' },
    _nativeTrackId: '1111',
    _engineTrackId: '',
    _cutPending: 0,
    inFlight: 0,
    _loadWantId: '',
    adopted: [],
    emit: function () {},
    _adoptNativeTrackId: function (id) {
      const sid = String(id);
      this.adopted.push(sid);
      for (let i = 0; i < this.queue.length; i++) {
        if (String(this.queue[i].id) === sid) { this.index = i; this.track = this.queue[i]; }
      }
      this._nativeTrackId = sid;
      return true;
    },
    _pushEngineLyric: function () {}
  };
  return Object.assign(base, over || {});
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }

  const native = read(NATIVE);
  const loadCut = read(LOADCUT);
  const noteBody = grab(native, '_noteEngineTrack').body;
  const pullBody = grab(native, '_pullNativeState').body;
  const skipBody = grab(native, '_onNativeEngineSkip').body;
  const adoptBody = (function () {
    const s = native;
    const i = s.indexOf('    function adoptWantId(self, id) {');
    if (i < 0) return '';
    let d = 0;
    const start = s.indexOf('{', i);
    for (let j = start; j < s.length; j++) {
      if (s[j] === '{') d++;
      else if (s[j] === '}') { d--; if (!d) return s.slice(i, j + 1); }
    }
    return '';
  })();

  /* ---- G0 请求编号与兑现标记同笔立起 ---- */
  const cutAt = loadCut.indexOf('loadWantId(core, core._cutNextId);');
  const openAt = loadCut.indexOf('core._wantOpen = 1;');
  pass('G0a 切曲一按下就立起兑现标记（与 loadWantId 同笔、紧随其后）',
    cutAt > 0 && openAt > cutAt && openAt - cutAt < 200);
  pass('G0b 反锁：不许另造请求号 _wantSeq（_loadWantId 本身就是编号）',
    !/_wantSeq/.test(native) && !/_wantSeq/.test(loadCut));
  pass('G0c 反锁：超时兜底不许清目标（_loadWantId 不得被赋空）',
    !/_loadWantId\s*=\s*''/.test(native) && !/_loadWantId\s*=\s*''/.test(loadCut)
    && !/_loadWantId\s*=\s*""/.test(native) && !/_loadWantId\s*=\s*""/.test(loadCut));
  pass('G0d 正锁：编号唯一写点是 SdyStateWrite.loadWantId（逻辑链必改字面须逐字在盘）',
    loadCut.indexOf('global.SdyStateWrite.loadWantId(core, core._cutNextId);') >= 0);
  pass('G0e 正锁：采纳门那支的判据字面（本刀必改，逐字在盘）',
    native.indexOf('if (this._wantOpen && want && id !== want) {') >= 0);

  /* ---- G1 采纳门：请求没兑现就不许改画面 ---- */
  const PC = loadNote(native);
  pass('G1 真函数 _noteEngineTrack 可装载', !!PC && typeof PC.prototype._noteEngineTrack === 'function');

  const s1 = mkCore({ _cutPending: 1, _wantOpen: 1, _loadWantId: '3333', track: { id: '3333' }, index: 2, _engineTrackId: '3333' });
  if (PC) PC.prototype._noteEngineTrack.call(s1, '2222');
  pass('G1a 窗内、请求未兑现、引擎落到上一击 ⇒ 画面不动（标题停在最后点击）',
    s1.adopted.length === 0 && String(s1.track.id) === '3333' && s1.index === 2);

  const s2 = mkCore({ _cutPending: 0, _wantOpen: 1, _loadWantId: '3333', track: { id: '3333' }, index: 2, _engineTrackId: '3333' });
  if (PC) PC.prototype._noteEngineTrack.call(s2, '2222');
  pass('G1b 窗已关（超时兜底）、请求仍未兑现、引擎落到上一击 ⇒ 画面仍不动（本刀与上一刀的分水岭）',
    s2.adopted.length === 0 && String(s2.track.id) === '3333' && s2.index === 2);

  const s3 = mkCore({ _cutPending: 1, _wantOpen: 1, _loadWantId: '3333', track: { id: '3333' }, index: 2, _engineTrackId: '2222' });
  if (PC) PC.prototype._noteEngineTrack.call(s3, '3333');
  pass('G1c 引擎真到最后点击那一首 ⇒ 当场采纳，且兑现标记收口',
    s3.adopted.length === 1 && s3.adopted[0] === '3333' && s3._wantOpen === 0);

  const s4 = mkCore({ _cutPending: 0, _wantOpen: 0, _loadWantId: '2222', track: { id: '2222' }, index: 1, _engineTrackId: '2222' });
  if (PC) PC.prototype._noteEngineTrack.call(s4, '3333');
  pass('G1d 兑现之后引擎自己前进（锁屏/播完）⇒ 照旧采纳，不误挡',
    s4.adopted.length === 1 && s4.adopted[0] === '3333' && String(s4.track.id) === '3333');

  const s5 = mkCore({ _cutPending: 0, _wantOpen: 0, _loadWantId: '', track: { id: '1111' }, index: 0 });
  if (PC) PC.prototype._noteEngineTrack.call(s5, '2222');
  pass('G1e 首播（还没有最后一次点击）⇒ 照旧采纳，不被标记挡住', s5.adopted.length === 1);

  pass('G1f 反锁：采纳门不许回到「只问窗开没开」的旧形（var want 之后必须先是兑现收口）',
    !/var want = this\._loadWantId != null \? String\(this\._loadWantId\) : '';\s*\r?\n\s*\/\* 窗内只挡/.test(noteBody));

  pass('G1g 正锁：采纳门那支是「只丢」空块（花括号里只有注释），且接的是 else if',
    /if \(this\._wantOpen && want && id !== want\) \{\s*\/\*[\s\S]*?\*\/\s*\}\s*else if \(!this\._cutPending/.test(noteBody));
  pass('G1h 正锁：兑现收口那行字面在（引擎到 want 才清标记）',
    noteBody.indexOf('if (this._wantOpen && id === want) this._wantOpen = 0;') >= 0);
  pass('G1i 正锁：画面字段点击即改那行在（不被本刀改成引擎项）',
    loadCut.indexOf('if (track) core.track = track;') >= 0);

  /* ---- G2 停上一击：停声 ＋ 同拍重投，且不许再交卷 ---- */
  /* 2026-11-27：重投块拆进 cutGuard.redeemCutWant（质量棘轮拆分）。
     判据钉「停声+重投+代际节流的行为在调用链上」：要么在原 _pullNativeState 体内，
     要么在 helper 里且 _pullNativeState 真调用了它（不许只是文件里躺着一段死代码）。 */
  /* helper 是 cutGuard 对象字面量里的方法（不是 prototype），按对象方法形态取整段。 */
  const hStart = native.indexOf('redeemCutWant: function');
  let cutHelper = '';
  if (hStart >= 0) {
    const b = native.indexOf('{', hStart);
    let d = 0;
    for (let j = b; j < native.length; j++) {
      if (native[j] === '{') d++;
      else if (native[j] === '}') { d--; if (!d) { cutHelper = native.slice(hStart, j + 1); break; } }
    }
  }
  const wired = /redeemCutWant\s*\(\s*self\s*,/.test(pullBody);
  const G2 = function (lit) { return pullBody.indexOf(lit) >= 0 || (wired && cutHelper.indexOf(lit) >= 0); };
  pass('G2a 落到第三首时真停声（_silenceNative(false)，不是只改 JS 状态的 localOnly）',
    G2('self._silenceNative(false);'));
  pass('G2b 停声同拍把本次要点重投一遍（原生 seekToTrack）',
    G2('plug.seekToTrack({') && G2('trackId: String(wantTid)'));
  pass('G2c 重投按代际节流（同一对只做一次，不每拍发往返）',
    (pullBody.indexOf('self._cutOtherRedeFor !== redeKey') >= 0 || (wired && /_cutOtherRedeFor\s*===\s*k/.test(cutHelper)))
    && G2('self._queueGen'));
  pass('G2d 反锁：落第三首不许再交卷（回到 releaseCut(self, \'cut-other-id\') 就红）',
    !/releaseCut\(self, 'cut-other-id'\)/.test(native) && !/releaseCut\(self, 'cut-other-id'\)/.test(pullBody));
  pass('G2e 反锁：落第三首那段不许留着「只等不停」的空块',
    !/if \(engineTid && wantTid && engineTid !== wantTid && global\.SdyCutAlign/.test(pullBody));

  /* ---- G3 锁屏/原生自动前进：先认目标，再采纳 ---- */
  const advAdopt = skipBody.indexOf('adoptWantId(self, advId);');
  const advNote = skipBody.indexOf('self._noteEngineTrack(advId);');
  pass('G3a nativeAdvanced 分支先认新目标再采纳（防采纳门误挡合法换曲）',
    advAdopt > 0 && advNote > advAdopt);
  pass('G3b adoptWantId 体内把兑现标记收口（引擎自己发起的换项当场算兑现）',
    adoptBody.indexOf('self._wantOpen = 0;') >= 0 && adoptBody.indexOf('loadWantId(self, String(id));') >= 0);
  pass('G3c 反锁：nativeAdvanced 分支不许退回「直接 note、不认目标」的旧形',
    !/if \(!self\._cutPending && advId\) \{\s*\r?\n\s*self\._noteEngineTrack\(advId\);/.test(skipBody));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/cut-want-open', run: run };
if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}

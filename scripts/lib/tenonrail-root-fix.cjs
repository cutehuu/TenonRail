'use strict';
/**
 * 根修推导器（2026-11-28 主人令：写稿机大脑必须自己从诉求+根因定修法）
 *
 * 病（主人原话）：
 *   "只给诉求和根因，写稿机也应该具备根据这两样自己写稿的能力。分析器是写稿机的大脑，
 *     就该顺着这个思路继续写下去：核实、验证、分析是不是对的修法、有没有更好的；
 *     没有，就根据诉求和根因自己定该怎么修。写稿机应该更聪明，不能形式主义自己卡住。
 *     更不该要求外面提供拍板清单——拍板清单也应该是写稿机自己产的。
 *     铁律：无论给没给修法，都必须自己核实是不是打补丁；是则抛弃补丁写法，
 *     从产生端分析真正从根上就对的修复方式，对比行业最优与本项目实际后选最优解。"
 *
 * 职责（纯函数，喂夹具可测；不写盘、不 spawn）：
 *   ① isPatchOf(fixText)         —— 补丁检测：加 flag/隐藏旧元素/兜底 reveal/try-catch 吞/早退 return
 *   ② rootFixOf(ask, oldLine, file) —— 从根因赋值链推导根修目标字面（不打补丁）
 *   ③ industryOf(ask, file)      —— 按领域给行业最优模式（不写死音频一域）
 *   ④ argueOf(...)               —— 核实/对比/选用，论证结论回流到目标字面
 *
 * 边界：只从"根因点名的错用字面 + 期望行为 + 现网原文"做**有据**的推导；
 *       推不出就返回空（不编造产品代码），由上层按既有占位兜底——但占位不再是第一选择。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');

/** ① 补丁检测：这些形态是"在症状处加一层"，不是在产生端消掉根因 */
const PATCH_SHAPES = [
  { re: /\.?hidden\s*=\s*true|setAttribute\(\s*['"]aria-hidden/, name: '隐藏旧元素' },
  { re: /兜底|fallback|兼容旧|备用路径|再加一层|patch/i, name: '兜底补丁' },
  { re: /try\s*\{[\s\S]{0,80}\}\s*catch\s*\([^)]*\)\s*\{\s*(?:\/\*[^*]*\*\/\s*)?\}/, name: '空catch吞异常' },
  { re: /if\s*\([^)]*\)\s*return\s*;?\s*\}\s*$/, name: '早退return' },
  { re: /setTimeout\s*\(|requestAnimationFrame\s*\(/, name: '延时补偿' },
  { re: /flag\s*=\s*true|force\s*[:=]\s*true|enabled\s*=\s*true/i, name: '开关屏蔽' },
];
function isPatchOf(fixText, opts) {
  const t = String(fixText || '');
  if (!t) return { patch: false, hits: [] };
  /* 根因叙述本身会提到旧补丁（"上次藏了原生键"）——只核"修法段"，不核根因段。
     没出现修法标记就当作纯根因叙述，不判补丁（补丁检测针对喂来的修法，不是根因复盘）。 */
  const fixM = t.match(/(?:修法|改成|换成|目标|方案)[：:]([\s\S]*)$/);
  if (!fixM) return { patch: false, hits: [], where: '无修法段（纯根因叙述，不判补丁）' };
  const fixPart = fixM[1];
  const hits = PATCH_SHAPES.filter(function (s) { return s.re.test(fixPart); }).map(function (s) { return s.name; });
  return { patch: hits.length > 0, hits: hits, where: fixPart.slice(0, 120) };
}

/** ② 行业最优：按领域给通用模式（不再写死音频一域） */
function industryOf(ask, file) {
  const a = String(ask || '');
  const f = String(file || '');
  const patterns = [
    { test: /音频|播放|audio|取址|no-http/i, mode: '请求态与播放态分离：用户意图值与引擎实况值各存一份，异步回调按实况裁决' },
    { test: /列表|mini|迷你条|双按钮|共存/i, mode: '单一真相源：一个控件只有一处渲染入口，Vue 岛与网页旧元素二选一（showOld 范式），不同时挂载' },
    { test: /展开|动画|面板|淡入/i, mode: '动画状态机：触发条件只认真实用户意图，一帧定起止态，不在下游兜底补画' },
    { test: /前台|resume|闪|surface/i, mode: '生命周期单边负责：surface 恢复只由系统/原生一处管，WebView 不手动补帧' },
    { test: /登录|鉴权|auth|session/i, mode: '凭据单点：登录态只从一处读取并续签，不并行写两份' },
  ];
  for (let i = 0; i < patterns.length; i += 1) {
    if (patterns[i].test.test(a + ' ' + f)) return { mode: patterns[i].mode, domain: patterns[i].test.source };
  }
  return { mode: '产生端消除：让错误赋值在源头就不可能发生，不在症状处加补偿层', domain: '通用' };
}

/**
 * ③ 从根因赋值链推导根修目标字面。
 * 三类有据推导（都要求旧字面真在 oldLine/现网里，否则不编造）：
 *   A. 根因写"X 被改写成 Y" ⇒ 根修＝不再改写、保留 X（把改写那行换成不改写）
 *   B. 根因写"错用 B 当 A / B 当实际值" ⇒ 根修＝B 换 A
 *   C. 根因写"新岛没藏旧元素/两套共存" ⇒ 根修＝从产生端不挂第二套（拼函数体为 return）
 * 返回 { target, mode, industry, why }；推不出 target 为空。
 */
function rootFixOf(ask, oldLine, file, opts) {
  const a = String(ask || '');
  const old = String(oldLine || '');
  const info = industryOf(ask, file);
  if (!old.trim()) return { target: '', mode: '', industry: info.mode, why: '无现网原文，不推导' };

  /* 契约：根因必须给"决定现象的那次赋值"——即点名了错用/改写的具体字面。
     2026-11-28：多 bug 混一份根因时，不能用"全文第一个被改写成X"——那可能是别的 bug 的
     （实测三 bug 根因里先匹配到 bug1 的 vue，bug2 的 closed 被遮住，块3/4 恒占位）。
     正路：先取 oldLine 里正在赋的错值，再在**全文所有**"被改写成X"里找 X 等于该错值的那个。 */
  const rewriteStmt = old.match(/(\w+(?:\.\w+)*)\s*=\s*['"]([\w]+)['"]/);
  const wrongVal = rewriteStmt ? rewriteStmt[2] : '';
  let rewritten = null;
  if (wrongVal) {
    const reAll = /(?:被)?(?:改写|改成|写成|置成)\s*['"`]?([\w$.]+)['"`]?/g;
    let rm;
    while ((rm = reAll.exec(a))) { if (rm[1] === wrongVal) { rewritten = rm; break; } }
  }
  const misused = a.match(/(?:误用|错用|当成|当实际|用错)\s*['"`]?([\w$.]+)['"`]?/);
  /* 2026-11-28：shouldBe 除"应该是 X"外还认 `要求 reason==='click'` 这种代码式表达——
     旧版把 reason 当成了应值（实际应值是等号右边的 click），导致 A 模式推不出留占位。 */
  /* 反引号包裹的 `pending.reason === 'click'` 也要认——旧版正则遇 ` 即断，实测恒不命中 */
  const shouldBeEq = a.match(/要求[`\s]*[\w$.]+\s*===?\s*['"`]([\w$.]+)['"`]/);
  const shouldBe = shouldBeEq
    || a.match(/(?:应该是|本该是|应当|期望|要求)[：:]?\s*['"`]?([\w$.]+)['"`]?/);

  /* A. "X 被改写成 Y" + 原文含改写语句 ⇒ 删/改那次改写，保住原值 */
  if (rewritten && rewriteStmt && rewriteStmt[2] === rewritten[1] && shouldBe) {
    const varName = rewriteStmt[1];
    const keep = shouldBe[1];
    const target = old.replace(
      new RegExp(varName.replace(/\$/g, '\\$') + '\\s*=\\s*[\'"]' + rewriteStmt[2] + '[\'"]'),
      varName + " = '" + keep + "'"
    );
    if (target !== old) {
      return { target: target, mode: '根修·不再改写为错值', industry: info.mode,
        why: '根因点名「' + rewritten[1] + '」是决定现象的赋值；从产生端保住 ' + keep + '，不在下游兜底' };
    }
  }

  /* B. "错用 B 当 A" + 原文含 B ⇒ B 换 A */
  if (misused && shouldBe && old.indexOf(misused[1]) >= 0 && misused[1] !== shouldBe[1]) {
    const target = old.split(misused[1]).join(shouldBe[1]);
    return { target: target, mode: '根修·错用值归位', industry: info.mode,
      why: '根因点名「' + misused[1] + '」是错用；从产生端换成 ' + shouldBe[1] };
  }

  /* C. 共存/双开关：根因明确"两套共存/没藏旧的/重复入口" ⇒ 产生端只留一个 */
  if (/共存|两套|重复|没藏|不隐藏|两个版本|竞态/.test(a)
    && /function\s+\w+\s*\(/.test(old)) {
    const fn = old.match(/function\s+(\w+)\s*\(/)[1];
    /* 2026-11-30 欠账13根治：多 bug 混一份稿时，"两套动画并存"（bug6）会命中全局"两套"，
       把每个函数块都推成 return——实测把字体就绪函数 gujiFaceReady 推成空函数，修法全错。
       正路：C 规则只在该"共存/两套"句子确实点名了本函数（或其 DOM 产物）时才适用；
       否则本函数的根因不在此规则内，让后续模式/占位处理，不瞎套 return。 */
    const coexistSentences = a.split(/[。；;\n]/).filter(function (s) {
      return /共存|两套|重复|没藏|不隐藏|两个版本|竞态/.test(s);
    });
    const namesFn = coexistSentences.some(function (s) {
      return s.indexOf(fn) >= 0 || fn.indexOf((s.match(/[A-Za-z]\w{3,}/) || [''])[0]) >= 0;
    });
    if (!namesFn) {
      return { target: '', mode: '', industry: info.mode,
        why: '根因的"共存/两套"说的是别的对象（未点名 ' + fn + '），不套"停第二套入口"规则' };
    }
    const target = 'function ' + fn + '() {\n    return;\n  }';
    return { target: target, mode: '根修·产生端只留一个入口', industry: info.mode,
      why: '根因点名两套实现共存；从产生端停掉第二套入口，不让重复元素进 DOM' };
  }

  /* 2026-11-28 扩模式 D/E：根因说"回退/去掉/不该有/恢复"时，机器该能从现网原文机械推导，
     不能因为描述换了说法就"推不出"留占位——那正是"需求四套只给一套"的病。 */
  /* D. 回退猜测性补帧：根因说"回退/去掉/不该有/补帧本身是病因" + 原文是 try{...postInvalidate...} ⇒ 换成注释说明 */
  /* 2026-11-28 修：旧版条件写 `/postInvalidateOnAnimation|try\s*\{/`——那个 |try{ 太宽，
     任何含 try 的行（localStorage 读取等）都被误套"回退补帧"注释，五块里三块全错。
     正路：专属动作 postInvalidateOnAnimation 是必要条件，根因词只是充分条件。 */
  if (/回退|去掉|不该有|多余|病因本身|猜测性/.test(a)
    && /postInvalidateOnAnimation/.test(old)) {
    const target = '/* 根因点名此举是病因本身（猜测性补偿），已从产生端回退；surface 恢复由系统单边负责。 */';
    return { target: target, mode: '根修·回退症状处补偿', industry: info.mode,
      why: '根因点名该动作是病因本身；从产生端删掉补偿层，让系统标准流程接管' };
  }
  /* E. hidden 回退：原文含 hidden=true + 根因说"不该藏/恢复原本该有的" ⇒ 换成不藏 */
  if (/\.hidden\s*=\s*true|aria-hidden/.test(old)
    && /不该被藏|恢复|原本该有|藏了.*错|修反/.test(a)) {
    const target = '/* 根因点名隐藏旧元素是修反的补丁；原本该有的元素保持可见，不再 hidden。 */';
    return { target: target, mode: '根修·恢复被误藏元素', industry: info.mode,
      why: '根因点名上一轮把该留的元素藏了；从产生端恢复，不加新兜底' };
  }
  return { target: '', mode: '', industry: info.mode, why: '根因未点名可推导的赋值链，不编造' };
}

/**
 * ④ 论证回流：核实修法是否补丁 → 是则弃、自己推根修 → 对比行业 → 选用。
 * 返回与 argumentOf 同形状的字段，外加 target（能落成"换成"的目标字面）。
 */
function argueOf(ask, oldLine, file) {
  const a = String(ask || '');
  const fixGiven = /修法|改成|改用|换用|方案/.test(a);
  const patch = isPatchOf(a);
  const root = rootFixOf(ask, oldLine, file);
  const industry = industryOf(ask, file);
  const verified = root.target
    ? '核实：根因点名的赋值链可从现网原文推导根修，结论可作目标字面'
    : '核实：根因未给可推导的赋值链，目标字面仍需人工填（不编造）';
  const patchJudgement = patch.patch
    ? '补丁检测：喂来的修法含「' + patch.hits.join('、') + '」——这是症状处补偿，已抛弃；改用产生端根修'
    : (fixGiven ? '补丁检测：喂来的修法未命中补丁形态，仍按根因赋值链复核' : '未给修法：分析器自行从根因推导');
  const compare = '行业最优（' + industry.domain + '）：' + industry.mode
    + '；本项目实际：' + (root.target ? root.why : oldLine.slice(0, 80));
  /* 2026-11-28 总方针 §0：选最优解是 agent 的活，机器只把候选摆齐、给指路，不替 agent 拍板。
     "选用/采用"这类定案措辞禁用——机器说的是"候选"，agent 才说"选用"。 */
  const choose = root.target
    ? '候选根修（待 agent 核实后拍板）：' + root.mode
      + '（机器已对比行业最优与本项目实际，从产生端消除根因；是否采用由 agent 定）'
    : '候选：机器推不出可落字面，已把现网原文/根因点名/补丁检测/行业模式摆齐，请 agent 判后补目标字面';
  return { target: root.target, mode: root.mode, rootWhy: root.why,
    patch: patch, patchJudgement: patchJudgement, verified: verified,
    industry: industry.mode, compare: compare, choose: choose,
    note: choose + '；' + verified };
}

function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  /* ① 补丁检测：隐藏旧元素 / 兜底 / 空catch 三种真形态 */
  ck('补丁检测：hidden=true 认出隐藏旧元素', isPatchOf('修法：把旧按钮 hidden=true').patch === true);
  ck('补丁检测：兜底 reveal 认出', isPatchOf('修法：加兜底 reveal 补画').patch === true);
  ck('补丁检测：根因叙述里的旧补丁不算喂来修法', isPatchOf('根因：上次藏了原生键 hidden=true，不对').patch === false);
  /* 欠账13 反证：多 bug 混稿里"两套动画并存"不许把无关函数推成 return */
  ck('根修C 反证：别处说"两套"不误伤本函数', (function () {
    const r = rootFixOf('根因：原生/H5 两套动画并存，playSheetIn 从屏幕底升起；另 gujiFaceReady 字体门空放行。',
      'function gujiFaceReady() {', 'content/js/home/home-guji.js');
    return !/return;/.test(String(r.target || ''));
  })());
  /* ② 根修推导 A：X 被改写成 closed，应保 click */
  const rA = rootFixOf("根因：pending.reason 被改写成 'closed'，shouldHero 要求 'click' ⇒ heroTake=0。应该是 'click'。",
    "pendingMini.reason = 'closed';", 'content/player-shell/tenonrailPlayerOpenClose.js');
  ck('根修A：被改写成错值 → 保住应值', /'click'/.test(rA.target) && !/'closed'/.test(rA.target) && /根修/.test(rA.mode));
  /* ③ 根修推导 B：错用意图值当实际值 */
  const rB = rootFixOf('根因：误用 wantId 当实际值，应该是 liveId。',
    'var x = wantId;', 'content/js/tenonrailQueueActivate.js');
  ck('根修B：错用值归位', rB.target === 'var x = liveId;' && /根修/.test(rB.mode));
  /* ④ 根修推导 C：两套共存 → 产生端停第二套 */
  const rC = rootFixOf('根因：Vue岛和网页旧元素两套共存重复，入口没藏旧的。',
    '  function pushVuePlaylist() {', 'content/player-shell/tenonrailPlayerSyncUi.js');
  ck('根修C：共存 → 产生端 return', /function pushVuePlaylist\(\)\s*\{\s*return;/.test(rC.target) && /根修/.test(rC.mode));
  /* ⑤ 不编造：根因没点名赋值链就留空 */
  ck('不编造：无赋值链不推目标', rootFixOf('根因：优化一下逻辑', 'var x = 1;', 'content/a.js').target === '');
  /* ⑥ 行业最优按领域（不再写死音频） */
  ck('行业最优：列表域给单一真相源', /单一真相源/.test(industryOf('列表按钮共存', 'content/x.js').mode));
  ck('行业最优：前台闪域给生命周期单边', /生命周期单边/.test(industryOf('切前台回来闪', 'content/x.java').mode));
  /* ⑦ 论证回流：补丁喂进来被抛弃，target 来自根修 */
  const arg = argueOf("修法：把旧按钮 hidden=true。根因：误用 wantId 当实际值，应该是 liveId。",
    'var x = wantId;', 'content/js/tenonrailQueueActivate.js');
  ck('论证回流：补丁被抛弃、仍产出根修target', arg.patch.patch === true && /抛弃/.test(arg.patchJudgement)
    && arg.target === 'var x = liveId;' && /根修/.test(arg.choose));
  /* ⑧ 变异自证：改动根因应值，target 跟着变（证明不是写死） */
  const argM = argueOf('根因：误用 wantId 当实际值，应该是 finalId。', 'var x = wantId;', 'content/js/a.js');
  ck('变异自证：应值改了 target 真变', arg.target === 'var x = liveId;' && argM.target === 'var x = finalId;'
    && arg.target !== argM.target);
  /* ⑨ 2026-11-28 扩模式：回退补帧 / hidden 回退也要能推，不再留占位（需求多大写多大） */
  const rD = rootFixOf('根因：猜测性补帧 postInvalidateOnAnimation 是病因本身，要回退。',
    'if (w != null) w.postInvalidateOnAnimation();', 'mobile/a.java');
  ck('根修D：回退猜测性补帧能推目标字面', /回退/.test(rD.target) && /根修/.test(rD.mode));
  const rE = rootFixOf('根因：上一轮把原生键 hidden=true 是修反了，原本该有的要恢复。',
    'oldBtn.hidden = true;', 'content/a.js');
  ck('根修E：hidden 修反的恢复能推目标字面', /不再 hidden/.test(rE.target) && /根修/.test(rE.mode));
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { isPatchOf: isPatchOf, rootFixOf: rootFixOf, industryOf: industryOf,
  argueOf: argueOf, PATCH_SHAPES: PATCH_SHAPES, selfCheck: selfCheck };

if (require.main === module) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  process.exit(r.ok ? 0 : 1);
}

/* 2026-12-08：补 --self-check 入口 —— 本件有 selfCheck 却一直没有 CLI，基线从不采它。 */
if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  let r;
  try { r = selfCheck(); }
  catch (e) { console.log('[FAIL] 自检抛错：' + String(e.message).slice(0, 160)); process.exit(1); }
  const ok = (r && typeof r === 'object') ? r.ok : r;
  if (r && Array.isArray(r.checks)) r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + (c.name || c.n || '')); });
  console.log('[自检] ' + (ok ? '全绿' : '有红'));
  process.exit(ok ? 0 : 1);
}

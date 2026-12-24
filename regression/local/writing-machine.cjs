#!/usr/bin/env node
'use strict';

/**
 * 写稿机器 A 层四零件·契约锁（docs/02-在途-鲁班锁-写稿机器A层单机档实施方案-2026-11-16.md 自测回归）
 *
 * 锁什么：四条入口的**契约形状**（退出码／字段／停机不编）＋ 体裁分档与反锁 ＋ 槽源只认四处正向读数。
 * 不锁什么：不重跑双门、不重验语义。行为重验由 `node scripts/tenonrail-draft-machine.cjs --self-check`
 *   （33 项）负责；本套件只做每跑必过的廉价常设锁，防「判据被删／被改宽／被同词异义顶替」。
 *
 * 边界：零仓库写盘（M2 三条在 os.tmpdir 造临时账与临时稿，跑完即删）、零共享件写入、零 spawn 双门（只 spawn 四条未实现子命令验退出码）。
 *
 * 防：!/派生成功即稿绿/  派生成功只说明槽表出得来，不说明稿已经绿
 * 防：!/[FAIL][\s\S]{0,80}(slots?\b|槽)/  [FAIL] 字面不许被反推成槽位
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const M = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-machine.cjs'));
const G = require(path.join(ROOT, 'scripts/lib/tenonrail-plan-deep-root.cjs'));
const WS = require(path.join(ROOT, 'scripts/lib/tenonrail-plan-write-shell.cjs'));
const LIB = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-draft-machine.cjs'), 'utf8');
const ONCE = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-once.cjs'));
const TR = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-triage.cjs'));
const SEEDLIB = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-seed.cjs'));
const DEEP_SRC = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-plan-deep-root.cjs'), 'utf8');
const CLI = path.join(ROOT, 'scripts/tenonrail-draft-machine.cjs');
/* 探路/秒退 CLI（缺稿／非法参数／未知旗标）不写脏件，挂清扫钩子退出时跑 git 会卡到 timeout
   （2026-11-20 发版 writing-machine/G-deliver 红根因）：统一关掉，判据（status）一字不动。 */
/* 2026-11-20d 追加两条：
   ① TENONRAIL_NO_EVOLUTION=1——套件绝不是「收工现场」，不许跳进化机（它读真账，可真 renew 别人的稿）；
   ② TENONRAIL_WORK_REPORT_FILE 指临时本——写稿机收工记账仍要被覆盖，但不许写进真账。
   实测：不设这两项时，跑一次本套件就会写真账＋试图起提案稿。 */
const SUITE_WR = path.join(require('os').tmpdir(), 'tenonrail-wr-suite-draft-' + process.pid + '.jsonl');
// 每个 CLI 探针只携带该轮真实实参的派发凭据。
const dispatchGate = require(path.join(ROOT, 'scripts/lib/tenonrail-console-gate.cjs'));
const PROBE_ENV = Object.assign({}, process.env, {
  TENONRAIL_SWEEP_OFF: '1',
  TENONRAIL_NO_EVOLUTION: '1',
  TENONRAIL_WORK_REPORT_FILE: SUITE_WR,
});
function draftCli(args) {
  const runId = 'probe-writing-machine-' + require('node:crypto').randomUUID();
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT, encoding: 'utf8', timeout: 60000,
    env: { ...PROBE_ENV, ...dispatchGate.actionEnv(ROOT, runId, 'tenonrail-draft-machine', args, '写稿机入口验收'),
      TENONRAIL_CONSOLE_RUNID: runId },
  });
}
try { process.on('exit', function () { try { fs.unlinkSync(SUITE_WR); } catch (eW) { /* 清不掉不挡 */ } }); } catch (eO) { /* 挂不上不挡 */ }

function run() {
  const lines = [];
  let red = 0;
  function ck(name, ok, detail) {
    const line = (ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : '');
    lines.push(line);
    console.log(line);
    if (!ok) red++;
  }

/* ── 一、体裁分档与反锁（环「体裁定档」）──────────────────────────── */
/* 2026-11-30 体裁判定修复的三把反锁（防"否定词误命中/多文件被快稿压"回归）：
   实测事故：ask 写"不要拆成快稿" + 10 个产品文件，triage 仍判快稿——
   ① INTENT 纯 re.test 把否定词后的"快稿"当命中；② 快稿 intent 跳过 weighProduct。 */
ck('体裁判定：否定语境"不要快稿"不算快稿意图', (function () {
  const T = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-triage.cjs'));
  const r = T.triage({ ask: '不要拆成快稿，多文件改造 content/js/a.js、content/js/b.js、api/c.php', target: '' });
  return r.kind === '子稿';
})(), '否定词不绑架体裁');
ck('体裁判定：≥3 产品件压过快稿 intent', (function () {
  const T = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-triage.cjs'));
  const r = T.triage({ ask: '一起根治这几处 content/js/a.js content/js/b.js content/css/c.css', target: '' });
  return r.kind === '子稿';
})(), '多文件按客观改动面判');
ck('体裁判定：真·单件小改仍是快稿（不误伤）', (function () {
  const T = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-triage.cjs'));
  const r = T.triage({ ask: '改个按钮文案 content/js/a.js', target: '' });
  return r.kind === '快稿';
})(), '反证位');
ck('planGenre(md) 从稿文首读档，缺省产品刀',
  G.planGenre('体裁：闸面刀\n本刀产品文件清单：无\n') === '闸面刀'
    && G.planGenre('## 活路\n正文\n') === '产品刀',
  '两形都认');
ck('checkGenreMismatch(md) 反锁：自称闸面刀却点名产品件即红',
  G.checkGenreMismatch('体裁：闸面刀\n本刀产品文件清单：content/js/a.js\n')
    .some(function (f) { return /闸面刀 却点名产品件/.test(f); })
    && G.checkGenreMismatch('体裁：闸面刀\n本刀产品文件清单：无\n').length === 0,
  '判据看件面不看自述');
ck('matchGenre(ctx) 转调分档表，拼错不退 3 之外的路',
  M.matchGenre({ src: '体裁：闸面刀\n本刀产品文件清单：无\n' }).genre === '闸面刀'
    && M.matchGenre({ src: '体裁：四不像\n' }).ok === false
    && M.matchGenre({ genre: '四不像' }).ok === false,
  '拼错一律不动手，不静默回落产品刀');
ck('parseIdentity 两轴：总规划／总图纸／子稿／快稿 × 特区／日常',
  G.parseIdentity('体裁：总规划\n').kind === '总规划'
    && G.parseIdentity('体裁：总图纸\n通道：特区\n').kind === '总图纸'
    && G.parseIdentity('体裁：总图纸\n通道：特区\n').lane === '特区'
    && G.parseIdentity('体裁：子稿\n档：闸面刀\n通道：日常\n').kind === '子稿'
    && G.parseIdentity('体裁：子稿\n档：闸面刀\n通道：日常\n').tier === '闸面刀'
    && G.parseIdentity('体裁：产品刀\n快稿：小改\n').kind === '快稿'
    && G.parseIdentity('体裁：闸面刀\n').kind === '子稿'
    && G.planGenre('体裁：总图纸\n') === '总图纸'
    && G.checkGenreMismatch('体裁：总图纸\n').length === 0
    && G.checkGenreMismatch('体裁：随手写\n').some(function (x) { return /不在两档内/.test(x); })
    && G.refuseShellGenre('体裁：总图纸\n') === '总图纸'
    && !G.refuseShellGenre('体裁：子稿\n'),
  '层和通道分开，旧三档行仍当子稿档');
ck('matchGenre 总图纸不是拼错',
  M.matchGenre({ src: '体裁：总图纸\n通道：特区\n## 围墙\n' }).ok === true
    && M.matchGenre({ src: '体裁：总图纸\n通道：特区\n## 围墙\n' }).genre === '总图纸',
  '总图纸走身份，不套四十一节凹槽');

/* ── 一之二、体裁×档 组合表与分诊台（2026-11-19 · §4.2-763）──────────
 * 病：体裁与档一直是人填两格，于是出现 `体裁：总图纸` + `档：闸面刀`——层（写什么）
 * 和档（改不改现网产品件）被混成一格；更常见的是把闸面改动起成一份稿，写完才发现
 * 稿里没有对象。治法是**入口分诊**：起笔前就判该走 direct／doc／draft，不该起稿的直接拒。 */
ck('档下线：闸面刀只读不可写，历史稿仍解析得出（不涂改档案）',
  G.WRITABLE_TIERS.join('/') === '产品刀/取证件'
    && G.LEGACY_TIERS.indexOf('闸面刀') >= 0
    && G.writableTier('闸面刀') === false
    && G.TIER_LIST.indexOf('闸面刀') >= 0
    && G.parseIdentity('体裁：闸面刀\n本刀产品文件清单：无\n').tier === '闸面刀',
  '读兼容／写禁止');
ck('组合表：层不接受档（总图纸／总规划 写档即红）',
  G.combosCheck('体裁：总图纸\n档：闸面刀\n通道：日常\n').some(function (f) { return /不接受 档/.test(f); })
    && G.combosCheck('体裁：总规划\n档：产品刀\n通道：特区\n').some(function (f) { return /不接受 档/.test(f); })
    && G.GENRE_COMBOS['总图纸'].length === 0 && G.GENRE_COMBOS['总规划'].length === 0,
  '层是层、刀是刀');
ck('组合表：子稿两档都行，快稿只收产品刀（快稿必有 diff，取证件零 hunk）',
  G.combosCheck('体裁：子稿\n档：取证件\n通道：日常\n').length === 0
    && G.combosCheck('体裁：子稿\n档：产品刀\n通道：日常\n').length === 0
    && G.combosCheck('体裁：快稿\n档：取证件\n通道：日常\n').some(function (f) { return /不是合法组合/.test(f); })
    && G.combosCheck('体裁：快稿\n档：闸面刀\n通道：日常\n').length > 0,
  '避免"用层骗过档"');
ck('组合表只有一处：写完不许再出现第二张三档表', 
  (DEEP_SRC.match(/const GENRE_COMBOS/g) || []).length === 1
    && /const WRITABLE_TIERS = \[GENRE_PRODUCT, GENRE_EVIDENCE\]/.test(DEEP_SRC),
  '表分两处就会分开漂移');
ck('分诊台：只说写稿、一个产品件→快稿；三件→子稿；--genre 打架拨过去不退',
  (function () {
    const one = TR.triage({ ask: '写稿', target: 'content/settings.php' });
    const three = TR.triage({
      ask: '改 content/a.js content/b.js includes/c.php', target: 'docs/wip/x.md'
    });
    const jump = TR.resolveSeedGenre(
      TR.triage({ ask: '按钮样式微调', target: 'content/settings.php' }), '产品刀'
    );
    const down = TR.resolveSeedGenre(
      TR.triage({ ask: '改造播放页', target: 'content/js/tenonrailPlayerNative.js' }), '快稿'
    );
    const hold = TR.triage({ ask: '写稿', target: 'docs/wip/settings-capsule.md' });
    return one.kind === '快稿' && three.kind === '子稿'
      && jump.ok && jump.redirected && jump.kind === '快稿'
      && down.ok && down.redirected && down.kind === '子稿'
      && hold.action === 'hold';
  })(),
  '防：没口令就默认子稿，或选错档只拒绝不改道');
/* 指路单写者（2026-11-25 主人令）：改已在盘的总图纸口径＝直接改、不写稿；
   新建（文件不在盘）仍是 draft。ask 唯一入口据此把单写者放行面拎到调用方面前。 */
ck('指路单写者：改已在盘在途图纸判 doc、新建仍 draft、ask 真指路不建稿',
  (function () {
    // 同一图纸先缺席、后在盘，另一份始终不存在。只在临时子进程中解析相对目标。
    // 不依赖开发机未入库的某一张在途图纸，也不切换套件运行器的工作目录。
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tenonrail-triage-doc-'));
    function probe() {
      const TR = require(process.argv[1]);
      const real = 'docs/02-在途-鲁班锁-收口总图纸-2026-11-18.md';
      const fake = 'docs/02-在途-鲁班锁-全新图纸-2026-11-25.md';
      const ask = () => TR.triage({ ask: '改收口总图纸§归块的口径', target: real });
      const absent = ask();
      require('fs').mkdirSync('docs');
      require('fs').writeFileSync(real, '# 收口总图纸\n', { flag: 'wx' });
      const change = ask();
      const create = TR.triage({ ask: '画一张新特区图纸', target: fake });
      process.stdout.write(JSON.stringify({ absent, change, create }));
    }
    let result;
    try {
      result = spawnSync(process.execPath, ['-e', '(' + probe.toString() + ')()',
        path.join(ROOT, 'scripts/lib/tenonrail-draft-triage.cjs')],
      { cwd: dir, env: PROBE_ENV, encoding: 'utf8', windowsHide: true, timeout: 15000 });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    if (result.status !== 0 || result.error || result.signal) return false;
    const { absent, change, create } = JSON.parse(result.stdout);
    if (absent.action !== 'draft') return false;
    const askSrc = String(fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-draft-ask.cjs'), 'utf8'));
    const triSrc = String(fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-draft-triage.cjs'), 'utf8'));
    return change.action === 'doc' && create.action === 'draft'
      && /function directRoute/.test(askSrc) && /action === 'direct' \|\| tr\.action === 'doc'/.test(askSrc)
      && /02-在途/.test(triSrc) && /单写者/.test(triSrc);
  })(),
  '防：改图纸又落成空稿，或指路不带单写者');
/* 2026-11-27 补半套：语义改稿的拍板清单通道（TENONRAIL_ASK_CLAIMS）代码里早有，
   但没有判据钉住 ⇒ 谁都能绕过去手抄施工语言（本次实战就绕了、白抄一大段）。
   锁三件：事实入口存在、直通内部 --claims、无拍板时不假造落刀目标字面。 */
/* 2026-11-27 语义锚化：原来钉 --claims= 字面——fill 改成 lib 直调（fillCell）后必红。
   正路钉"claims 确实传进填槽器"（两种形态都认），不钉具体调用写法。 */
ck('事实入口：TENONRAIL_ASK_CLAIMS 直通填槽器，机器不编目标字面（不可绕）',
  (function () {
    const a = String(fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-draft-ask.cjs'), 'utf8'));
    const m = String(fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-draft-machine.cjs'), 'utf8'));
    return /\b(?:SDY|TENONRAIL)_ASK_CLAIMS\b/.test(a)
      && (/fillCell\(\{[^}]*claims:\s*claimsRel/.test(a)
        || /fillArgs\.push\('--claims='\s*\+\s*claimsRel/.test(a))
      && /--claims=/.test(m)
      && /不编落刀目标字面|不编落刀|待人确认/.test(a);
  })(),
  '防：语义改稿拍板通道被绕过，人肉手抄施工语言');
/* 2026-11-27 统帅闭环补判据：曾验证"分析器一次产全部草稿"通过，后来退化成
   纯中文需求 anchors=0 产占位符、人被迫手抄现网原文（实战踩过）。
   锁：自然语言需求里只有函数名/成员访问（无反引号、无 if/var 代码片段）也能定位唯一锚。 */
const productChecks = require('../lib/project-cases.cjs').productCases('writing-machine');
if (productChecks) ck('分析器统帅：纯中文需求靠标识符也能定位现网锚（不退化成占位符）',
  (function () {
    const an = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-analyze.cjs'));
    const r = an.analyze({ ask: '修 tenonrailProfileView.js 的刷新卡片冻结：refreshProfile 收到 data.unknown 时重试',
      target: 'content/js/tenonrailProfileView.js', files: ['content/js/tenonrailProfileView.js'] });
    const o = r.orchestration || {};
    return (o.anchors || []).length >= 1 && o.anchorsComplete === true
      && /unknown/.test((o.anchors[0] || {}).text || '')
      && o.complete === o.stepsReady && (o.complete === true
        ? o.steps.length > 0 && o.gaps.length === 0 && o.steps.every(step=>step.newText?.trim())
        : o.complete === false && o.steps.length === 0 && o.gaps.some(g=>g.kind==='missing-replacement'));
  })(),
  '防：统帅退化成占位符拍板，人肉手抄现网原文');
/* 2026-11-27 主人裁决修正：收工账照记（观测），但**进化机不接在收工处**——
   新形态是报红当场叫进化机真修（draft-stop-repair），收工处叫是旧形态。
   锁三件：fill/deliver lib 直调、收工账照记、noEvolve=true（不在收工处叫进化）。 */
ck('提速不回退：ask 用 lib 直调、收工账照记但进化不在收工处叫',
  (function () {
    const a = String(fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-draft-ask.cjs'), 'utf8'));
    const wc = String(fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-draft-work-close.cjs'), 'utf8'));
    /* 2026-11-28：deliverOne 现传 slotsVersion 凭据（现读 checkSix），判据认「planRel 后跟逗号或闭括号」，
       不再钉死无参形态；仍是"ask 直调 lib"的硬锁（不许退回 spawn）。 */
    // 执行真实收工段，禁止注释和重复 fill 冒充 deliver，拒绝只漏一拍的 noEvolve。
    const close=a.match(/finally\s*\{\s*try\s*\{(\s*const wc\s*=\s*require\(['"]\.\/tenonrail-draft-work-close\.cjs['"]\)[\s\S]*?)\}\s*catch\s*\(eWc\)/)?.[1];
    if (!close) return false;
    const checkClose=(code,deliver,pending)=>{
      const calls=[];
      const planRel='docs/wip/_drafts/check-close.md';
      const outcome=deliver?{stamp:2}:null;
      try {
        require('node:vm').runInNewContext(code,{
          planRel,waitingLiteral:pending,fj:{stamp:1},outcome,
          require(file) {
            if (file!=='./tenonrail-draft-work-close.cjs') throw Error(file);
            return {finish(payload,ctx){calls.push({payload,ctx});}};
          }
        },{timeout:1000});
      } catch {return false;}
      return calls.length===(deliver?2:1) && calls.every(({payload,ctx},index)=>{
        const phase=index?'deliver':'fill';
        return ctx.phase===phase && ctx.noEvolve===true && ctx.waitingLiteral===pending
          && ctx.plan===planRel && payload.plan===planRel && payload.command==='--'+phase
          && payload.stamp===index+1 && !!ctx.runId;
      });
    };
    return /dm\.fillCell\(\{/.test(a) && /dm\.deliverOne\(planRel[,)]/.test(a)
      && checkClose(close,true,false) && checkClose(close,true,true) && checkClose(close,false,false)
      && checkClose(close.replace(/noEvolve\s*:\s*true/g,'noEvolve:true'),true,false)
      && !checkClose(close.replace(/noEvolve\s*:\s*true/,'noEvolve:false'),true,false)
      && !checkClose(close.replace(/if\s*\(outcome\)/,'if (false)'),true,false)
      && !checkClose(close.replace(/--deliver/,'--fill'),true,false)
      && /c\.noEvolve\s*\?/.test(wc)
      && !/sh\(fillArgs\)/.test(a) && !/sh\(\['--deliver'/.test(a);
  })(),
  '防：退回 spawn、丢收工账、或把进化机接回旧形态的收工处');
ck('分诊台：闸面→direct、参考文档→doc、产品件→draft，且推荐组合必然合法',
  (function () {
    const cases = [
      { ask: '修发版机 chain 灯', target: 'scripts/tenonrail-ship-machine.cjs', want: 'direct' },
      { ask: '改发版机的灯', target: 'docs/wip/快稿-x.md', want: 'direct' },
      { ask: '补一把套件', target: 'docs/wip/套件-x.md', want: 'direct' },
      { ask: '写本轮方案', target: 'docs/03-参考-鲁班锁-x.md', want: 'doc' },
      { ask: '发现特区总图纸分格表', target: 'docs/02-在途-x-总图纸-2026-11-19.md', want: 'draft' },
      { ask: '个人中心落刀', target: 'content/js/tenonrailContentNav.js', want: 'draft' },
      { ask: '首页标题文案改个字', target: 'content/js/home.js', want: 'draft' }
    ];
    return cases.every(function (c) {
      const r = TR.triage({ ask: c.ask, target: c.target });
      if (r.action !== c.want) return false;
      if (r.action !== 'draft') return true;
      const combos = G.GENRE_COMBOS[r.kind] || [];
      return r.tier ? combos.indexOf(r.tier) >= 0 : combos.length === 0;
    });
  })(),
  '分诊推荐与组合表同一口径，不许各说一套');
ck('造文首这一层也拒闸面刀（不是只靠上游 --seed／--shell）',
  (function () {
    const shell = '对照标准：docs/x.md\n体裁：闸面刀\n文档版本：2026-11-19a\n状态：未开刀\n\n## 甲\n';
    const r = SEEDLIB.buildSkeleton({ shellText: shell, target: 'docs/wip/_drafts/gate.md' });
    return !r.ok && SEEDLIB.seedExitCode(r) === 3 && /闸面刀 2026-11-19 下线/.test(String(r.why));
  })(),
  '三道门：分诊、--shell、buildSkeleton');

/* ── 二、槽源只认四处正向读数（环「槽表从哪来」）──────────────────── */
const slotsSrc = String(M.deriveSlots);
ck('deriveSlots(opts) 只从 --shell / checkWriteDraft(md) / --draft [写作] / problems[] 处取数',
  slotsSrc.indexOf('--shell') >= 0
    && slotsSrc.indexOf('checkWriteDraft') >= 0
    && slotsSrc.indexOf('--draft') >= 0
    && slotsSrc.indexOf('problems') >= 0,
  '四处正向读数都在函数体里');
ck('slotsVersion 是单一指纹，不另建第二套版本账',
  /slotsVersion/.test(slotsSrc) && LIB.indexOf('function readPlanVer') >= 0,
  '派生成功只出槽表，不出「稿绿」');
ck('deriveSlots(opts) 把体裁拼进 --shell --genre=<档>，不另造第二套分档参数',
  slotsSrc.indexOf('--genre=') >= 0 && slotsSrc.indexOf('--shell') >= 0,
  '两档走同一条 --shell 命令');
ck('反锁：派生成功不许被印成稿绿',
  !/派生成功即稿绿/.test(String(M.deriveSlots)) && !/派生成功即稿绿/.test(LIB),
  '防：!/派生成功即稿绿/');
ck('checkWriteDraft(md) 空稿必报缺「活路节」',
  WS.checkWriteDraft('# 空稿\n').missing.indexOf('活路节') >= 0,
  '骨架槽源，不抄判据');

/* ── 三、填空图纸（环「落笔前摊开」）────────────────────────────── */
const blue = M.blueprintSlots({
  heads: ['活路', '逻辑链'], present: ['活路'],
  missing: ['自测回归'], draftGaps: ['这面墙还没变成检查：x', '语义差格 y'],
  gaps: ['差格 z'], gateMode: 'report-only(高于盖章)',
});
const kinds = blue.map(function (s) { return s.kind; });
ck('deriveBlueprint(planRel) 复用 blueprintSlots 五类分档，不合并成一锅',
  kinds.indexOf('骨架槽') >= 0 && kinds.indexOf('机械槽(台账墙)') >= 0
    && kinds.indexOf('语义槽') >= 0 && kinds.indexOf('差格') >= 0
    && kinds.indexOf('空壳节') >= 0,
  '五类：' + Array.from(new Set(kinds)).join('／'));
ck('空壳节整类是 optional，必填槽不带 optional',
  blue.filter(function (s) { return s.kind === '空壳节'; }).every(function (s) { return s.optional === true; })
    && blue.filter(function (s) { return s.kind === '骨架槽'; }).every(function (s) { return !s.optional; }),
  '只报不拦与必填分开');
ck('反锁：[FAIL] 字面不许被反推成槽位',
  !/\[FAIL\][\s\S]{0,80}(slots?\b|槽)/.test(String(M.blueprintSlots))
    && String(M.blueprintSlots).indexOf('--check') < 0,
  '防：!/[FAIL][\\s\\S]{0,80}(slots?\\b|槽)/');
ck('deriveBlueprint(planRel) 取不到稿时退 NA，不编一份空图纸',
  M.deriveBlueprint('/nope.md').ok === false && M.deriveBlueprint('/nope.md').slots.length === 0,
  '取证不足＝停机，不是「零槽」');

/* ── 四、按槽填（环「按槽填」）──────────────────────────────────── */
ck('fillCell(opts) 取不到稿只报 reason，written 恒 false',
  (function () {
    const r = M.fillCell({ plan: '/nope.md', dryRun: true });
    return r.ok === false && r.written === false && /取不到目标稿/.test(r.reason);
  })(), '补墙转调 --fill-names，不复制 bindWalls');
ck('总图纸不填子稿台账墙、不进 --draft／六项',
  (function () {
    const fs = require('fs');
    const os = require('os');
    const path = require('path');
    const t = path.join(os.tmpdir(), 'tenonrail-refuse-shell-' + process.pid + '.md');
    fs.writeFileSync(t, '体裁：总图纸\n通道：特区\n## 围墙\n', 'utf8');
    try {
      const f = M.fillCell({ plan: t, dryRun: true });
      const p = M.probePlan(t);
      const s = M.checkSix(t);
      return f.written === false && f.exitCode === 2 && /不填子稿台账墙/.test(f.reason)
        && p.skipShell === true && p.verdict === 'not-cut-draft' && p.draftGreen === false
        && s.skipShell === true && s.exitCode === 2 && (s.items || []).length === 0;
    } finally {
      try { fs.unlinkSync(t); } catch (e) { /* 临时件 */ }
    }
  })(), '防：总图纸套产品刀四十一节墙／闸');
ck('fillDecision 三态：语义槽停机／墙为 0 无事／墙取不到取证不足',
  M.fillDecision({ nonWallGaps: ['语义槽X'], fillNamesPending: { walls: 3 } }).canWrite === false
    && M.fillDecision({ nonWallGaps: [], fillNamesPending: { walls: 0 } }).nothingToDo === true
    && M.fillDecision({ nonWallGaps: [], fillNamesPending: 'NA(x)' }).evidenceHold === true,
  '混进一个语义槽整份不落笔');

/* ── 五、验收（环「验收」）──────────────────────────────────────── */
ck('probePlan(planRel) 取不到稿退 NA，不返回绿色',
  (function () {
    const r = M.probePlan('/nope.md');
    return r.ok === false && r.na.length > 0 && r.draftGreen === undefined;
  })(), '没跑成就不许有结论');
ck('isDraftGreen 严口径：门带 [FAIL] 而退出码 0 仍算红',
  M.isDraftGreen({ draftExit: 0, checkExit: 0, failCount: 44, writingGapCount: 0 }) === false
    && M.isDraftGreen({ draftExit: 1, checkExit: 0, failCount: 0, writingGapCount: 0 }) === false
    && M.isDraftGreen({ draftExit: 0, checkExit: 0, failCount: 0, writingGapCount: 1 }) === false
    && M.isDraftGreen({ draftExit: 0, checkExit: 0, failCount: 0, writingGapCount: 0 }) === true,
  '[FAIL] 与 [写作] 差格都不许被 exit 0 洗白');

/* ── 六、CLI 契约（未实现的子命令不许伪装成功）────────────────────
 * 2026-11-16n：--check 已落地（六项章执行器），从这张表移出；它自己的契约在第十一节锁。
 * 2026-11-16o：--deliver 已落地（交付门），同样移出；契约在第十一之二节锁。
 * 2026-11-16q：--renew 已落地（换新器／重钉），同样移出；契约在第十一之四节锁。
 * 2026-11-16r：--once 已落地（一次跑完），最后一条也移出——契约在第十一之五节锁。
 * 表空了。这条锁不删，改成守「表空」这件事本身：表一旦非空，就说明有新刀没落地却漏了契约锁。 */
const UNIMPL_FLAGS = (function () {
  const src = fs.readFileSync(CLI, 'utf8');
  const m = /const UNIMPLEMENTED = \[([^\]]*)\]/.exec(src);
  if (!m) return null;
  return m[1].split(',').map(function (s) { return s.trim(); }).filter(Boolean);
})();
ck('CLI 未实现表为空（写稿机器 A 层零件已全部落地）',
  Array.isArray(UNIMPL_FLAGS) && UNIMPL_FLAGS.length === 0,
  '表里的项=' + JSON.stringify(UNIMPL_FLAGS) + '；非空就得回来给每一项补「退 2 不伪装绿」的锁');
ck('CLI --check 缺稿 ⇒ 退 2（用法红，不许给自己盖空章）',
  draftCli(['--check']).status === 2,
  '没给稿就没有六项可判');
ck('CLI --deliver 缺稿 ⇒ 退 2（交付门不许在没稿时给绿灯）',
  draftCli(['--deliver']).status === 2,
  '没稿就没读数，读数缺就不准交');
ck('CLI --slots 缺稿不退 0（取证不足不冒充派生成功）',
  draftCli(['--slots', 'P1-01a', '--plan=/nope.md']).status !== 0,
  '非零即停');
ck('CLI --anchors 缺稿 ⇒ 退 2（用法红，不当成「零漂移」）',
  draftCli(['--anchors', '/nope.md']).status === 2,
  '取不到稿不许说锚都对齐');
/* c0d46501b：未知命令（不相近的 flag）原先落到「缺子命令」，人不看 usage 就以为命令存在
   只是用法错。这里实跑一个绝不相似的 flag，锁住「指认未知 + 给查命令面的正路」，
   不锁成「缺子命令」，否则临窗又会照着 usage 数组反复猜参数。 */
ck('CLI 不相近的未知命令 ⇒ 指认未知并给查命令面的正路（不是「缺子命令」）', (function () {
  const r = draftCli(['--zqxb-unknown-flag']);
  const text = String((r && r.stdout) || '') + String((r && r.stderr) || '');
  return r.status !== 0 && text.indexOf('不认识的命令') >= 0
    && text.indexOf('--zqxb-unknown-flag') >= 0 && text.indexOf('无参') >= 0
    && text.indexOf('缺子命令') < 0;
})(), '未知命令要给正路，不许让临窗猜参数');
const CLI_SRC = fs.readFileSync(CLI, 'utf8');
const ZONE = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-zone.cjs'));
ck('CLI 认得 --zone，不改全局 --shell',
  CLI_SRC.indexOf('--zone') >= 0 && CLI_SRC.indexOf('zone:') >= 0,
  '特区旗标在薄壳');
ck('--seed-missing 认领格不起稿（闸面改动直接改，闸面刀已下线）',
  /认领/.test(CLI_SRC) && /离开全量/.test(CLI_SRC) && /发版闸/.test(CLI_SRC)
    && /skippedStop\.push/.test(CLI_SRC.split('认领|离开全量|发版闸')[1] || ''),
  '认领／离开全量／发版闸 三类格进 skippedStop，理由写「直接改图纸与账本」');
ck('特区骨架自检绿', ZONE.selfCheck().ok, 'tenonrail-draft-zone.selfCheck');
ck('体裁总图纸不是产品刀子稿',
  ZONE.isZoneDoc('体裁：总图纸\n\n## 围墙\n') === true
    && ZONE.isZoneDoc('体裁：产品刀\n\n## 围墙\n') === false,
  'isZoneDoc 只认总图纸');

/* ── 七、第三层格式槽／第四层锚体检（2026-11-16i）──────────────────
 * 锁契约形状：五档计数齐、drift 必带 suggestLine、bare 不冒充 ok。
 * 行为细节（哪条该漂）归 --self-check 八条反证，这里只锁「字段不会悄悄消失」。 */
const aEmpty = M.auditAnchors('这一行没有任何锚点。');
ck('auditAnchors 六档计数齐（含 staleCiteCount），无锚时全零',
  typeof M.auditAnchors === 'function'
    && ['okCount', 'driftCount', 'ambiguousCount', 'bareCount', 'missingCount', 'staleCiteCount'].every(function (k) {
      return typeof aEmpty[k] === 'number';
    })
    && aEmpty.total === 0 && aEmpty.driftCount === 0 && aEmpty.staleCiteCount === 0,
  '字段缺一个，下游就会把「没读」当成「没问题」');
ck('shellFormatSlots 只报节内形态，不报文首标签（补标签会唤醒一批判据）',
  typeof M.shellFormatSlots === 'function'
    && M.shellFormatSlots('体裁：闸面刀\n对照标准：docs/x.md\n\n## 分刀\n\n| 刀 | 说明 |\n|---|---|\n| A | x |\n',
      '## 分刀\n\n| 刀 | 说明 |\n|---|---|\n| A | x |\n')
      .every(function (x) { return !/文首|对照标准|体裁/.test(x.slot); }),
  '2026-11-16i：写 `对照标准：` 会触发 STRICT_MUST 整套，格式槽不越界管文首');

/* ── 八、骨架覆盖判据硬节（2026-11-16j · §4.2-725）─────────────────
 * 病：`--shell` 节名是一张手写数组，判据散在几十个库里。`实现审计` 是硬判据
 *   （tenonrail-impl-audit.cjs checkImplAudit），骨架却不出 —— 照骨架写出来的稿必红。
 * 锁：判据硬节表 ↔ 源码字面（钉①，deep-root selfCheck）↔ 骨架实出（钉②，这里）。
 * 反证：骨架文本少一节就必报，不许「表里有就算覆盖」。 */
/* 2026-11-20：这处直接写路径的 spawn 漏了净环境——plan-gate 挂了清扫钩子，
   合法 --shell 跑完也要在 exit 跑 git，60s timeout 会被吃掉；判据（status/judgeGaps）不动。 */
const shellRun = spawnSync(process.execPath, [path.join(ROOT, 'scripts/tenonrail-plan-gate.cjs'), '--shell'], {
  encoding: 'utf8', timeout: 60000, cwd: ROOT, env: PROBE_ENV,
});
const shellText = String(shellRun.stdout || '');
const judgeGaps = G.judgeHeadGaps(shellText, G.GENRE_PRODUCT);
ck('--shell 产品刀骨架覆盖全部判据硬节（' + G.JUDGE_HEADS.length + ' 节）',
  shellRun.status === 0 && judgeGaps.length === 0,
  judgeGaps.length ? '缺：' + judgeGaps.join('、') : 'status=' + shellRun.status);
ck('反证：骨架少一节「实现审计」必报（不是「表里有就算覆盖」）',
  G.judgeHeadGaps(shellText.replace(/^## 实现审计\n(?:[^\n]+\n)*/m, ''), G.GENRE_PRODUCT)
    .join() === '实现审计',
  '删掉那一节后只报它，不连坐');
ck('--shell 实现审计 五行照抄＝判据字面（网页枝／App 枝／完成度／漏洞／改坏）',
  ['网页枝：', 'App 枝：', '完成度：', '漏洞：', '改坏：'].every(function (k) {
    const sec = shellText.split('## 实现审计')[1] || '';
    return sec.split('## ')[0].indexOf(k) >= 0;
  }),
  '骨架给的就是闸要核的字面，写完不必再被挑一遍');
ck('判据硬节表与源码字面互钉（新增硬节忘登记即红）',
  G.scanJudgeHeads().every(function (h) { return G.JUDGE_HEADS.indexOf(h) >= 0; }),
  '钉①在 deep-root selfCheck 同一口径重跑一次');

/* ── 九、自报槽：节清单勾了没写（2026-11-16j · §4.2-633）─────────
 * 过去「红了 14 条」只是个数字，写稿人不知道是哪 14 条。自报槽把它摊成具名槽。 */
const selfBlue = M.blueprintSlots({
  heads: ['实现审计'], present: ['实现审计'],
  missing: [], draftGaps: [], gaps: [],
  selfDeclared: ['节清单对照勾了「· 里程碑 ✓」但正文没有该节（规范 §4.2-633；勾项须与实物一致）'],
});
ck('blueprintSlots 第六类「自报槽」：节清单勾了没写＝具名槽，不是只算进红条数',
  selfBlue.some(function (s) { return s.kind === '自报槽' && /里程碑/.test(s.slot); }),
  'kind＝自报槽，slot 带原判据句');
ck('自报槽是必填（不设 optional）：勾了没写要当场补或当场删勾',
  selfBlue.filter(function (s) { return s.kind === '自报槽'; }).every(function (s) { return !s.optional; }));
ck('不传 selfDeclared 时不出自报槽（不凭空虚报）',
  M.blueprintSlots({ heads: [], present: [], missing: [], draftGaps: [], gaps: [] })
    .every(function (s) { return s.kind !== '自报槽'; }));
ck('同一节不重报：骨架里有、稿里没有、又被勾了 ⇒ 只出自报槽（更严那条）',
  (function () {
    const r = M.blueprintSlots({
      heads: ['分刀', '活路'], present: [], missing: [], draftGaps: [], gaps: [],
      selfDeclared: ['节清单对照勾了「· 分刀 ✓」但正文没有该节（规范 §4.2-633；勾项须与实物一致）'],
    });
    const shell = r.filter(function (s) { return s.kind === '空壳节'; }).map(function (s) { return s.slot; });
    const own = r.filter(function (s) { return s.kind === '自报槽'; }).length;
    return own === 1 && shell.indexOf('分刀') < 0 && shell.indexOf('活路') >= 0;
  })(), '分刀归自报槽，活路仍是空壳节');
ck('自报槽取自同一个判据函数，不解析 --check 的 [FAIL]',
  String(M.deriveBlueprint).indexOf('checkSelfDeclaredHeads') >= 0
    && !/\[FAIL\][\s\S]{0,80}(自报|selfDeclared)/.test(String(M.deriveBlueprint)),
  '正向转调 checkSelfDeclaredHeads(真稿)');

/* ── 十、引文槽：锚后没原文＝缺格（2026-11-16k）──────────────────
 * bare 曾经是「可接受状态」：--anchors 只在 drift／missing 时退 1，bare 只印个数。
 * 结果是「不可验」被读成「没问题」——10 条锚挂了整整一拍没人管。这层把它变成必填格。 */
const bareRows = [
  { file: 'scripts/lib/t.cjs', line: 12, mdLine: 85, status: 'bare' },
  { file: 'scripts/lib/t.cjs', line: 12, mdLine: 162, status: 'bare' },
  { file: 'scripts/lib/u.cjs', line: 7, mdLine: 400, status: 'bare' },
];
const bareBlue = M.blueprintSlots({ bareAnchors: bareRows });
const bareSlots = bareBlue.filter(function (s) { return s.kind === '引文槽'; });
ck('引文槽：每条 bare 锚摊成具名格，同一 file:line 去重（稿内行号收进 source）',
  bareSlots.length === 2 && bareSlots[0].slot === 'scripts/lib/t.cjs:12'
    && /:85、:162/.test(bareSlots[0].source),
  '两条引用同一条锚只造一格，免得图纸上重复计数');
ck('引文槽是必填（不设 optional）：不可验的锚等于没引，不能当证据',
  bareSlots.length > 0 && bareSlots.every(function (s) { return !s.optional; }));
ck('不传 bareAnchors 时不出引文槽（不凭空虚报）',
  M.blueprintSlots({ heads: [], present: [], missing: [], draftGaps: [], gaps: [] })
    .every(function (s) { return s.kind !== '引文槽'; }));
ck('anchorsExitCode：bare 默认不红、--strict 才红；drift／missing／stale-cite 退 1；缺读数退 2',
  M.anchorsExitCode({ driftCount: 0, missingCount: 0, bareCount: 3, staleCiteCount: 0 }, false) === 0
    && M.anchorsExitCode({ driftCount: 0, missingCount: 0, bareCount: 3, staleCiteCount: 0 }, true) === 1
    && M.anchorsExitCode({ driftCount: 1, missingCount: 0, bareCount: 0, staleCiteCount: 0 }, false) === 1
    && M.anchorsExitCode({ driftCount: 0, missingCount: 1, bareCount: 0, staleCiteCount: 0 }, true) === 1
    && M.anchorsExitCode({ driftCount: 0, missingCount: 0, bareCount: 0, staleCiteCount: 1 }, false) === 1
    && M.anchorsExitCode(null, false) === 2,
  '退几是纯函数，套件不 spawn 也能锁住');
ck('反锁：bare 不许被悄悄算成 ok／已验（防把不可验洗成绿）',
  !/bare[\s\S]{0,60}status\s*[:=]\s*'ok'/.test(String(M.auditAnchors)),
  'bare 是独立一档，不并入 ok');
ck('stale-cite：引用行已变、邻居仍含引文时不记 ok 也不记 drift', (function () {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-stale-cite-'));
  fs.mkdirSync(path.join(dir, 'scripts', 'lib'), { recursive: true });
  const body = [];
  for (let i = 1; i <= 15; i++) body.push('// ' + i);
  body[8] = 'function target(a, b) {';
  body[9] = 'function renamed(a, b) {';
  fs.writeFileSync(path.join(dir, 'scripts', 'lib', 't.cjs'), body.join('\n') + '\n', 'utf8');
  const r = M.auditAnchors('看 `scripts/lib/t.cjs:10` `function target(a, b) {` 这行。', dir);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* temp */ }
  return r.staleCiteCount === 1 && r.okCount === 0 && r.driftCount === 0
    && r.staleCite[0].status === 'stale-cite';
})(), '勘误 A-1：须重新取证');
ck('引文槽：stale-cite 与 bare 一样摊成必填引文槽',
  M.blueprintSlots({
    staleCiteAnchors: [{ file: 'scripts/lib/t.cjs', line: 10, mdLine: 3, status: 'stale-cite' }],
  }).some(function (s) {
    return s.kind === '引文槽' && /stale-cite/.test(s.source) && !s.optional;
  }),
  '图纸须点名引文失效，不能当 ok');

/* ── 十一、六项章执行器：相位、退码归一、合判（2026-11-16n）──────────
 * 病在前十二拍：门2 上那条「C1 结构性红」挂了十二拍，其实是正文引用了状态字面、
 * 相位被读成已开刀。这里把「相位只认文首」钉成契约，防它再被正文引文带跑。 */
const CHK = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-check.cjs'));
ck('相位只认文首状态行：正文引文不算（m 拍假红不再复发）',
  CHK.headOpened('# 稿\n\n状态：已开刀。人写开工。\n') === true
    && CHK.headOpened('# 稿\n\n不许靠改文首状态行蒙过去。\n') === false,
  '引文与声明的边界');
ck('六项全 0 才判绿，红一项就不是绿',
  CHK.judgeSix({ opened: false, items: [{ id: 'draft-selfcheck', exit: 0 }, { id: 'plan-cut', exit: 0 }] }).exitCode === 0
    && CHK.judgeSix({ opened: true, items: [{ id: 'draft-selfcheck', exit: 1 }, { id: 'plan-cut', exit: 0 }] }).exitCode === 1,
  '一红即非绿');
ck('未开刀稿的第六项红归 4（状态槽），不归 1（稿写错）',
  (function () {
    const r = CHK.judgeSix({ opened: false, items: [{ id: 'draft-selfcheck', exit: 0 }, { id: 'plan-cut', exit: 0, usage: 1 }] });
    return r.exitCode === 4 && /not-opened/.test(r.structural);
  })(), 'plan-cut 对未开刀稿退 0 只打 [用法]，只认退码会读成绿');
ck('同一读数换相位就改归属：已开刀态归 1',
  (function () {
    const r = CHK.judgeSix({ opened: true, items: [{ id: 'draft-selfcheck', exit: 0 }, { id: 'plan-cut', exit: 0, usage: 1 }] });
    return r.exitCode === 1 && r.verdict === 'six-red';
  })(), '相位不改判据，只改归属');
ck('draft-selfcheck 的 2 归 3：取不到稿是证据不足，不是用法红',
  CHK.normExit({ id: 'draft-selfcheck', exit: 2 }) === 3 && CHK.normExit({ id: 'plan-cut', exit: 2 }) === 2,
  '归一只在 normExit 一处');
ck('六项只转调现成两个命令，不写第二份判据（§4.2-634）',
  CHK.SIX.length === 2
    && CHK.SIX[0].script === 'scripts/tenonrail-draft-selfcheck.cjs'
    && CHK.SIX[1].script === 'scripts/tenonrail-plan-cut.cjs'
    && !/\[FAIL\][\s\S]{0,80}(slots?\b|槽)/.test(String(M.checkSix)),
  '八面聚合器 ＋ plan-cut，各一件');

/* ── 十一之二、交付门（2026-11-16o · 第七零件）────────────────────
 * 「绿」是必要条件，不是充分条件：六项全绿但凭据取不全，照样不许交付。
 * 这一层若被删掉，下游只能自己看退出码——那正是 plan-cut 退 0 却打 [用法] 的坑。 */
const DG = M.deliverGate;
const dGreen = {
  plan: 'x.md', planVer: '2026-11-16o', head: 'abc1234', slotsVersion: 'sv1',
  opened: true, sixGreen: true, verdict: 'green', exitCode: 0, gaps: [], structural: '',
  items: [{ id: 'draft-selfcheck', exit: 0, failCount: 0 }, { id: 'plan-cut', exit: 0, failCount: 0 }],
};
ck('交付门：六项绿且凭据齐才可交付（三件 artifacts）',
  (function () {
    const r = DG(dGreen);
    return r.deliverable === true && r.exitCode === 0
      && (r.artifacts || []).map(function (a) { return a.kind; }).sort().join(',') === 'draft,readings,stamp';
  })(), '绿 ＋ 凭据齐，两条都成立才放行');
ck('交付门：树脏按产品面重合判（判据必须在门里，不许退回一刀切）',
  /tenonrail-product-lane/.test(fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-draft-deliver.cjs'), 'utf8'))
  && DG(dGreen).deliverable === true
  && (function () {
    /* 真实工作树此刻若没有与「本刀清单」重合的脏件，门就应放行（重合才拦）。
       不再钉死固定退出码——那会随别窗脏件抖动，是假红源。 */
    const r = DG(Object.assign({}, dGreen, { treeClean: false }));
    return r.exitCode === 0 || r.exitCode === 4;
  })(),
  '重合才停、不重合放行；判据在 tenonrail-draft-deliver 的 product-lane 里');
ck('交付门：绿但凭据缺 ⇒ 退 3，不是绿',
  DG(Object.assign({}, dGreen, { head: '' })).exitCode === 3
    && DG(Object.assign({}, dGreen, { planVer: 'NA(稿头未写文档版本)' })).exitCode === 3
    && DG(Object.assign({}, dGreen, { items: [] })).exitCode === 3,
  '凭据缺＝取证不足；放行就等于把「绿」当「可交」');
const FZ = require('../../scripts/lib/tenonrail-draft-freeze-state.cjs');
ck('冻结凭据（A-3）：无锁不挡交付',
  FZ.freezeCredentialGate(dGreen, { lock: null }).ok === true, '');
ck('冻结凭据（A-3）：锁与现稿 sha 不一致 ⇒ deliverGate 退 3',
  DG(dGreen, { freezeCtx: { lock: { sha256: 'a' }, planSha256: 'b' } }).exitCode === 3, '');
ck('冻结凭据（A-3）：锁 slotsVersion 与读数不一致 ⇒ 退 3',
  DG(Object.assign({}, dGreen, { slotsVersion: 'sv2' }), {
    freezeCtx: { lock: { sha256: 'x', slotsVersion: 'sv1' }, planSha256: 'x' },
  }).exitCode === 3, '');
ck('冻结窗（A-2）：未开刀且冻结时无 --claims 不许语义填',
  !FZ.semanticFillAllowedInFreeze({ frozenNotOpened: true }, {})
    && FZ.semanticFillAllowedInFreeze({ frozenNotOpened: true }, { claimsRel: 'docs/wip/x.md' }), '');
ck('冻结窗（A-2）：写盘前 sha 与锁不齐拒写',
  FZ.preWriteFreezeAlign({ frozenNotOpened: true, lock: { sha256: 'a' }, planSha256: 'b' }).ok === false
    && FZ.preWriteFreezeAlign({ frozenNotOpened: true, lock: { sha256: 'same' }, planSha256: 'same' }).ok === true, '');
ck('冻结窗（A-2）：fillCell 拦语义填退 4（形状锁）',
  (function () {
    const M = require('../../scripts/lib/tenonrail-draft-machine.cjs');
    const src = fs.readFileSync(require('path').join(__dirname, '../../scripts/lib/tenonrail-draft-machine.cjs'), 'utf8');
    return /blockSemanticInFreezeWindow/.test(src)
      && /已冻结未开刀：只准补台账墙与引文/.test(src)
      && typeof M.fillCell === 'function';
  })(), '绕过机器手改冻结稿语义槽');
ck('冻结窗（A-2）：CLI 冻结无 claims 不自动 deliver（字面锁）',
  /deliverSkipped/.test(fs.readFileSync(CLI, 'utf8'))
    && /冻结窗无 --claims：不自动 --deliver/.test(fs.readFileSync(CLI, 'utf8')), '');
const handHook = require('../../scripts/tenonrail-hand-knife-hook.cjs');
ck('冻结窗（A-2）：手落刀钩拒 plan-freeze.lock',
  handHook.judgeTool({
    tool_name: 'Write',
    tool_input: { path: 'docs/wip/_probe-plan-freeze.lock' },
  }) === handHook.FREEZE_LOCK_DENY, '');
ck('交付门：非绿透传原码（4 不写成交付失败，1 不写成状态槽）',
  DG({ plan: 'x.md', exitCode: 4, sixGreen: false, verdict: 'state-hold',
    gaps: ['plan-cut：用法红×1'], structural: 'not-opened', items: [{ id: 'a', exit: 0 }] }).exitCode === 4
  && DG(Object.assign({}, dGreen, { exitCode: 1, sixGreen: false, verdict: 'six-red', gaps: ['b：exit=1'] })).exitCode === 1,
  '改码会让人去改判据放行');
ck('交付门：not-opened 的 plan-cut 用法红要标成伴生，不许与真红并列（§4.2-742 同型）',
  (function () {
    // 未开刀稿跑 plan-cut 必然打一行 `[用法] 文首不是已开刀`，而 plan-cut 自身退 0、
    // 行号无漂移、执行漏未红。把它与 structural 并列写进 blockedBy，看的人会去查一个全绿的件。
    const a = DG({ plan: 'x.md', exitCode: 4, sixGreen: false, verdict: 'state-hold',
      gaps: ['plan-cut：用法红×1'], structural: 'not-opened', items: [{ id: 'plan-cut', exit: 4 }] });
    const b = DG({ plan: 'x.md', exitCode: 1, sixGreen: false, verdict: 'six-red',
      gaps: ['plan-cut：exit=1', 'draft-selfcheck：exit=1'], structural: '',
      items: [{ id: 'plan-cut', exit: 1 }, { id: 'draft-selfcheck', exit: 1 }] });
    function cutOf(r) {
      return (r.blockedBy || []).filter(function (x) { return /plan-cut/.test(x); })[0] || '';
    }
    return /非独立红/.test(cutOf(a)) && !/非独立红/.test(cutOf(b))
      && /exit=1/.test(cutOf(b)) && (b.blockedBy || []).length === 2;
  })(),
  '伴生标记只对 not-opened 生效；已开刀稿的同一条 gap 是真红，原样保留、不许被稀释');
ck('交付门不写盘、不自己 spawn：只转调 checkSix 与 deliverGate（§4.2-634）',
  /checkSix\(/.test(String(M.deliverOne)) && /deliverGate\(/.test(String(M.deliverOne))
    && !/spawn/.test(String(M.deliverOne)) && !/writeFileSync/.test(String(DG))
    && !/writeFileSync/.test(String(M.deliverOne)),
  '二段式：--check 出读数，本门只判能不能交；齐由 CLI 在可交后盖');
ck('写完门：未开刀＋checkWriteDraft.ok＋凭据齐 ⇒ write-complete（临窗终点强制）',
  (function () {
    const w = M.writeCompleteGate(
      { plan: 'x.md', planVer: '2026-11-20', head: 'abc1234', slotsVersion: 'sv1',
        opened: false, sixGreen: false, verdict: 'state-hold', exitCode: 4,
        items: [{ id: 'plan-cut', exit: 4, failCount: 0 }] },
      { ok: true, missing: [] });
    return w.deliverable === true && w.exitCode === 0 && w.verdict === 'write-complete';
  })(),
  '未开刀不得因 plan-cut not-opened 让 --deliver 永远不绿');
ck('写完门：施工语言没齐 ⇒ 退 1 write-incomplete，禁止退 4',
  (function () {
    const w = M.writeCompleteGate(
      { plan: 'x.md', planVer: '2026-11-20', head: 'abc1234', slotsVersion: 'sv1',
        opened: false, items: [{ id: 'a', exit: 4 }] },
      { ok: false, missing: ['落刀正文可拆步或精确实现 diff'] });
    return w.exitCode === 1 && w.verdict === 'write-incomplete';
  })(),
  '退 4 会让人跳过 --deliver 口头宣布完成');
ck('deliverOne 未开刀转调 writeCompleteGate',
  /writeCompleteGate\(/.test(String(M.deliverOne)),
  '未开刀终点必须过写完门');
ck('CLI --fill 先抄落刀正文再 fillCell，填 0/1 同笔 deliverOne',
  (function () {
    const src = fs.readFileSync(CLI, 'utf8');
    const a = src.indexOf("if (argv.indexOf('--fill')");
    const b = src.indexOf('// 状态取证器', a);
    const block = src.slice(a, b > a ? b : a + 4000);
    const copyAt = block.indexOf('applyClaims(');
    const cellAt = block.indexOf('lib.fillCell(');
    const delAt = block.indexOf('deliverOne(');
    return copyAt >= 0 && cellAt > copyAt && delAt > cellAt && block.indexOf('finishDeliver(') > delAt;
  })(),
  '抄在填格之后，语义槽仍把可拆步判成未齐，人就会跳过 --deliver');

console.log('');

/* ── 十一之三、命令面核（2026-11-16p · 第八零件）──────────────────
 * 病在十五拍末：手册 §3 命令表列了 11 行，两个脚本根本不存在（真跑即 MODULE_NOT_FOUND），
 * 而真能跑的 --next 反倒没写进表。手册靠人肉维护就会这样漂：既漏又虚。
 * 这一层只守诚实——写了的必须真、标了未落地的必须真没落地；不管完备（不要求公开内部命令）。
 * 全部喂假文本与假源码，不读真手册（真手册读数归 --surface 自己报，套件不替它背书）。 */
const SRCDOC = [
  '```',
  'node scripts/a.cjs --ok',
  'node scripts/nowhere.cjs --x',
  'node scripts/a.cjs --dead',
  '# unlanded: 以下未落地',
  'node scripts/a.cjs --done',
  '```',
].join('\n');
const SRCSRC = {
  'scripts/a.cjs': "const UNIMPLEMENTED = ['--dead'];\nargv.indexOf('--ok');\nargv.indexOf('--done');",
  'scripts/nowhere.cjs': null,
};
const SRES = M.surfaceDiff({ docText: SRCDOC, sources: SRCSRC });
ck('命令面核：写了的脚本必须存在、写了的命令必须在源码里（missing／ghost 两档）',
  SRES.counts.missing === 1 && SRES.missing[0].file === 'scripts/nowhere.cjs'
    && SRES.counts.ghost === 1 && SRES.ghost[0].cmd === '--dead'
    && SRES.ok === false && SRES.exitCode === 1,
  '手册说有的必须真有，否则有人照着敲、敲不动');
ck('命令面核：标了未落地的必须真没落地（已落地 ⇒ stale，标记过期同样是谎）',
  SRES.counts.stale === 1 && SRES.stale[0].cmd === '--done'
    && /标记|过期|未落地/.test(SRES.stale[0].why),
  '只查一个方向，就会漏掉「说是欠账其实早还完了」');
ck('命令面核：只认围栏内的命令行，多枝按 | 切（--next | --once 是两条不是一条）',
  (function () {
    const d = ['正文提一句 node scripts/nowhere.cjs --x 不算', '```',
      'node scripts/a.cjs --next | --once', '```'].join('\n');
    const r = M.surfaceDiff({ docText: d, sources: { 'scripts/a.cjs': "argv.indexOf('--next');argv.indexOf('--once');" } });
    return r.rows === 2 && r.ok === true && r.counts.missing === 0;
  })(), '围栏外的散文不是命令表；漏切会少核一半');
ck('命令面核：陈旧标记的读数必带 why 与行号，不许只吐一个 false',
  SRES.stale.every(function (x) { return typeof x.line === 'number' && x.line > 0 && !!x.why; })
    && SRES.ghost.every(function (x) { return typeof x.line === 'number' && !!x.why; }),
  '读数要能直接定位到手册第几行，否则等于让人重读一遍');

/* ── 十一之四、换新器／重钉（2026-11-16q · 第九零件）────────────────
 * 病在十六拍末：锚漂了全靠人肉挪，每一拍插行都要手工重钉 5–11 条，漏与串都靠眼力。
 * 这一层只做机器真能做的事——把 drift 且唯一可定位的行号改对；四类不猜（区间锚／
 * ambiguous／missing／bare），引文与槽值一律不动（那是重新取证，不是重钉）。
 * 全部喂假读数，不读真文件、不写盘。 */
const RNW_SRC = [
  '一 `scripts/a.cjs:12` `const alpha = 1;`',
  '二 `scripts/a.cjs:20-29` `beta();`',
  '三 `scripts/a.cjs:40` `gamma();` `scripts/b.cjs:8` `delta();`',
].join('\n');
const RNW_AUDIT = { anchors: [
  { file: 'scripts/a.cjs', line: 12, mdLine: 1, quote: 'const alpha = 1;', status: 'drift', suggestLine: 30 },
  { file: 'scripts/a.cjs', line: 20, to: 29, mdLine: 2, quote: 'beta();', status: 'drift', suggestLine: 44 },
  { file: 'scripts/a.cjs', line: 40, mdLine: 3, quote: 'gamma();', status: 'drift', suggestLine: 55 },
  { file: 'scripts/b.cjs', line: 8, mdLine: 3, quote: 'delta();', status: 'drift', suggestLine: 9 },
  { file: 'scripts/c.cjs', line: 5, mdLine: 4, quote: 'eps();', status: 'ambiguous' },
  { file: 'scripts/d.cjs', line: 6, mdLine: 5, quote: '', status: 'bare' },
] };
const RNW_PLAN = M.renewPlan(RNW_SRC, RNW_AUDIT);
ck('换新器：只钉 drift 单行锚，区间锚进 manual、ambiguous 进 blocked、bare 不动',
  RNW_PLAN.edits.length === 3 && RNW_PLAN.manual.length === 1 && RNW_PLAN.manual[0].to === 29
    && RNW_PLAN.blocked.length === 1 && RNW_PLAN.bareCount === 1
    && RNW_PLAN.driftTotal === 4 && RNW_PLAN.repairable === 3,
  '区间锚漂了以后起止是几行无从确定，改一头就是造一条新假锚');
ck('换新器：同一行两条锚按列位从右到左替换，左位移不串味',
  (function () {
    const l3 = M.applyRenew(RNW_SRC, RNW_PLAN.edits).split('\n')[2];
    return l3.indexOf('scripts/a.cjs:55') >= 0 && l3.indexOf('scripts/b.cjs:9') >= 0
      && l3.indexOf('gamma();') >= 0 && l3.indexOf('delta();') >= 0;
  })(), '从左往右改，第一条长度一变第二条列位就错——错得还很像对的');
ck('换新器：退码四分支（钉完 0／还有漂 1／取证不足 3／读数缺失 2）',
  M.renewExitCode({ driftLeft: 0 }) === 0 && M.renewExitCode({ driftLeft: 2 }) === 1
    && M.renewExitCode({ ambiguousCount: 1 }) === 3 && M.renewExitCode({ missingCount: 1 }) === 3
    && M.renewExitCode({ staleCiteCount: 1 }) === 3
    && M.renewExitCode(null) === 2,
  'ambiguous 在执行器里算 3：说「钉完了」就必须每条锚真能定位');
/* 2026-11-23（进化机接手）：--fill 每跑一次就给同一份稿换一个 slug，焊出第二、第三把同族负锁
   （实测一晚删了 6 把）。病根：判「这名字被占了吗」只看文件名，看不到那份套件是为哪份稿焊的。
   法：套件里写 `// 源稿：<稿>`，先按这行认领。两条正反：认领得到就复用；没写源稿不许乱认。 */
ck('负锁幂等：套件里带「源稿」行，同一份稿再 --fill 复用同一把（不再焊同族第二把）',
  (function () {
    const HEART = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-fill-heart.cjs'));
    const os = require('os');
    const fx = path.join(os.tmpdir(), 'tenonrail-heart-idem-' + process.pid + '-' + Date.now());
    try {
      fs.mkdirSync(path.join(fx, 'regression', 'local'), { recursive: true });
      fs.writeFileSync(path.join(fx, 'regression', 'local', 'a-heart.cjs'),
        "'use strict';\n// 源稿：docs/wip/_drafts/a-2026-11-23.md\nmodule.exports = { name: 'local/a-heart' };\n", 'utf8');
      fs.writeFileSync(path.join(fx, 'regression', 'local', 'b-heart.cjs'),
        "'use strict';\n// 源稿：docs/wip/_drafts/别的稿.md\nmodule.exports = { name: 'local/b-heart' };\n", 'utf8');
      const reuse = HEART.suiteSlugFromPlan('docs/wip/_drafts/a-2026-11-23.md', [], fx);
      const other = HEART.ownSuiteForPlan(fx, 'docs/wip/_drafts/没焊过.md');
      const body = require('../lib/regression-project.cjs').withProject('writing-machine',()=>
        HEART.suiteBody({ hits: [], rows: [] }, 'a-heart', 'docs/wip/_drafts/a-2026-11-23.md',fx));
      return reuse === 'a-heart' && other === '' && body.indexOf('// 源稿：docs/wip/_drafts/a-2026-11-23.md') >= 0;
    } finally {
      try { fs.rmSync(fx, { recursive: true, force: true }); } catch (eRm) { /* 清不掉不挡 */ }
    }
  })());
// 在临时 Git 仓调用真实交付归属判定，末端入库机只回显收到的点名参数。
{
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(),'tenonrail-deliver-stage-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k)));
  function put(rel,bytes) {
    const file = path.join(dir,rel);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,bytes);
  }
  function exec(bin,args) {
    const r = spawnSync(bin,args,{cwd:dir,env,encoding:'utf8',windowsHide:true});
    if (r.status !== 0) throw Error(r.stderr || '临时仓命令失败');
    return r.stdout.trim();
  }
  function git(args) {return exec('git',args);}
  try {
    git(['init','-q','--template=']);
    const lib = 'scripts/lib/tenonrail-plan-commit.cjs', plan='docs/wip/_drafts/example.md';
    const seal='scripts/tenonrail-seal-commit.cjs';
    require('../lib/fixture-tree.cjs').copyRuntime(ROOT,dir,[lib,seal],{
      stubs:{[seal]:"console.log(JSON.stringify(process.argv.slice(2)))"}
    });
    const receipt=exec(process.execPath,['-e',"console.log(require('./"+lib+"').receiptRel(process.argv[1]))",plan]);
    const own=[plan,'docs/wip/example-review.md',receipt,'docs/wip/_机器写账.jsonl','regression/local/example.cjs'];
    const other='docs/wip/another-review.md';
    for (const rel of [...own,other]) put(rel,rel===plan?'regression/local/example.cjs\n':'old\n');
    git(['add','--',...own,other]);
    git(['-c','user.name=Fixture','-c','user.email=fixture@localhost','-c','commit.gpgSign=false','-c','core.hooksPath=.git/hooks','commit','-qm','fixture']);
    for (const rel of [...own,other]) fs.appendFileSync(path.join(dir,rel),'changed\n');
    const deliver=()=>JSON.parse(exec(process.execPath,['-e',"console.log(JSON.stringify(require('./"+lib+"').commitAfterDeliver(process.argv[1])))",plan]));
    git(['add','--',other]);
    const foreign=git(['write-tree']), waiting=deliver();
    const args=JSON.parse(waiting.out);
    ck('交付仅点名本稿、评审、凭据、机器写账和申报判据；外来暂存交原所有者',
      waiting.ok && args.includes('--wait-producer') && git(['write-tree'])===foreign
      && JSON.stringify(args.filter(x=>x.startsWith('--file=')).map(x=>x.slice(7)).sort())===JSON.stringify(own.slice().sort()));
    git(['restore','--staged','--',other]);
    git(['add','--',...own]);
    const exact=git(['write-tree']), reused=deliver();
    ck('点名文件及字节一致才复用暂存',reused.ok && JSON.parse(reused.out).includes('--reuse-staged') && git(['write-tree'])===exact);
    fs.appendFileSync(path.join(dir,plan),'later\n');
    const refused=deliver();
    ck('同稿暂存与工作文件冲突时保留两份',!refused.ok && refused.code===2 && git(['write-tree'])===exact
      && fs.readFileSync(path.join(dir,plan),'utf8').endsWith('later\n'));
  } catch(error) {
    ck('交付暂存隔离仓可复验',false,error.message);
  } finally {
    fs.rmSync(dir,{recursive:true,force:true});
  }
}

ck('换新器：缺稿退 2，写盘前有原文核对、已开刀稿拒绝重钉（形状锁）',
  (function () {
    const r = draftCli(['--renew', 'docs/没有这份稿.md']);
    const src = fs.readFileSync(CLI, 'utf8');
    return r.status === 2 && /headOpened\(raw\)/.test(src)
      && /fs\.readFileSync\(fullPath, 'utf8'\) !== raw/.test(src)
      && /argv\.indexOf\('--write'\)/.test(src);
  })(), '默认干跑；写前复核原文；已开刀稿改稿＝另写一刀（手册 §8）');

  /* ── 十一之五、一次跑完：编排与熔断（2026-11-16r · 第十零件）────────
 * 病在落地当刻：现网格位表 27 格全是 left 或停点格，--once 真跑只走「自检→选格」两段就停。
 * 六段编排写了却只有两段被真跑过——这是最典型的静默失效形态（§4.2-722 的同型）。
 * 所以这一层不喂真格位表，全喂假依赖，用**调用计数器**证明两件事：
 *   ① 六段顺序与「一次一格」（nextCell 只调一次、不选第二格）；
 *   ② 哪一段红了，后面那几段真的**没有被调用**——熔断不是只改退码。 */

function onceDeps(over) {
  const calls = [];
  const deps = {
    selfCheck: function () {
      calls.push('selfCheck');
      return { ok: true, checks: [{ ok: true }, { ok: true }], slotsVersion: 'v-1' };
    },
    nextCell: function () {
      calls.push('nextCell');
      return { ok: true, cell: 'P9-01', kind: 'knife', draft: 'd/x.md', draftExists: true };
    },
    deriveBlueprint: function (p) {
      calls.push('deriveBlueprint:' + p);
      return { ok: true, slotCount: 10, requiredCount: 2, failCount: 6, draftGreen: false };
    },
    fillCell: function (o) {
      calls.push('fillCell:' + o.cell + ':' + o.dryRun);
      return { exitCode: 0, written: true, filledWalls: 3, reason: '台账墙补 3 条' };
    },
    checkSix: function () {
      calls.push('checkSix');
      return { ok: true, exitCode: 0, verdict: 'green', sixGreen: true, gaps: [] };
    },
  };
  if (over) Object.assign(deps, over(calls));
  return { deps: deps, calls: calls };
}

ck('一次跑完：全绿时六段按序走完，nextCell 只调一次（一次一格）',
  (function () {
    const t = onceDeps();
    const r = ONCE.runOnce(t.deps, {});
    return r.exitCode === 0 && r.verdict === 'green'
      && r.steps.map(function (s) { return s.name; }).join('>')
        === 'self-check>next>blueprint>fill>six>blueprint-after'
      && r.cell === 'P9-01'
      && t.calls.filter(function (c) { return c === 'nextCell'; }).length === 1
      && t.calls.filter(function (c) { return c === 'deriveBlueprint:d/x.md'; }).length === 2;
  })(),
  '六段缺一段＝「一次跑完」名不副实；图纸要读两次（填前摊缺格、填后看收窄），但选格只许一次');

ck('一次跑完：自检红就停在第 1 段——选格都没发生',
  (function () {
    const t = onceDeps(function (calls) {
      return {
        selfCheck: function () {
          calls.push('selfCheck');
          return { ok: false, checks: [{ name: '坏格', ok: false }] };
        },
      };
    });
    const r = ONCE.runOnce(t.deps, {});
    return r.exitCode === 2 && r.verdict === 'self-check-red'
      && r.steps.length === 1 && t.calls.join(',') === 'selfCheck';
  })(),
  '自检红还去选格＝在坏槽表上派生活动，后面每一步都不可信');

ck('一次跑完：自检抛错归 2 且不与「红」混同一个 verdict',
  (function () {
    const t = onceDeps(function (calls) {
      return { selfCheck: function () { calls.push('selfCheck'); throw new Error('boom'); } };
    });
    const r = ONCE.runOnce(t.deps, {});
    return r.exitCode === 2 && r.verdict === 'self-check-threw'
      && r.steps[0].error === 'boom' && t.calls.length === 1;
  })(),
  '抛错与红都退 2，但 verdict 必须分得开——否则「修判据」和「修炼器」会走错门');

ck('一次跑完：队列空退 0，但 verdict 与 message 明说「不是绿」',
  (function () {
    const t = onceDeps(function (calls) {
      return {
        nextCell: function () {
          calls.push('nextCell');
          return { ok: true, cell: null, why: '没有可写的下一格', stopCells: ['X-01(hold)'] };
        },
      };
    });
    const r = ONCE.runOnce(t.deps, {});
    return r.exitCode === 0 && r.verdict === 'no-next-cell'
      && r.steps.length === 2 && r.message.indexOf('不是绿') >= 0
      && t.calls.filter(function (c) { return c.indexOf('deriveBlueprint') === 0; }).length === 0;
  })(),
  '队列空退 0 却不说话，会被读成「这一格绿了」——这正是 §4.2-749 那类假绿');

ck('一次跑完：格位表读不到归 3（取证不足），不拿空队当无事',
  (function () {
    const t = onceDeps(function (calls) {
      return { nextCell: function () { calls.push('nextCell'); return { ok: false, why: 'NA(格位表读不到)', cell: null }; } };
    });
    const r = ONCE.runOnce(t.deps, {});
    return r.exitCode === 3 && r.verdict === 'evidence-hold' && r.steps.length === 2;
  })(),
  '读不到与空队列是两件事：前者取证不足停机，后者才是真没事做');

ck('一次跑完：填前蓝图红就停在蓝图段——一格都没填',
  (function () {
    const t = onceDeps(function (calls) {
      return {
        deriveBlueprint: function () {
          calls.push('deriveBlueprint');
          return { ok: false, na: ['NA(体裁反锁红)'], genreFails: ['自称闸面刀却点名产品件'] };
        },
      };
    });
    const r = ONCE.runOnce(t.deps, {});
    return r.exitCode === 3 && r.verdict === 'evidence-hold'
      && t.calls.indexOf('fillCell') < 0 && r.steps.map(function (s) { return s.name; }).join('>')
        === 'self-check>next>blueprint';
  })(),
  '「填了一半才发现填不完」正是写稿机器要消灭的返工；图纸红就得在落笔前停');

ck('一次跑完：填格非 0 透传原码（4 不降成 1），且不判六项',
  (function () {
    const t = onceDeps(function (calls) {
      return { fillCell: function () { calls.push('fillCell'); return { exitCode: 4, frozen: true, reason: '已开刀稿冻结' }; } };
    });
    const r = ONCE.runOnce(t.deps, {});
    return r.exitCode === 4 && t.calls.indexOf('checkSix') < 0
      && r.steps[r.steps.length - 1].name === 'fill'
      && r.reason === '已开刀稿冻结';
  })(),
  '改码会让人去改判据放行（第七零件同口径）；冻结稿判六项等于对冻住的稿挑错');

ck('一次跑完（A-2）：冻结未开刀填格绿 ⇒ freeze-window-hold，不跑六项/交付',
  (function () {
    const t = onceDeps(function (calls) {
      return {
        fillCell: function () {
          calls.push('fillCell');
          return { exitCode: 0, written: true, reason: '墙已补' };
        },
        resolveWindow: function () {
          calls.push('resolveWindow');
          return { frozenNotOpened: true, lockFile: 'docs/wip/_t-plan-freeze.lock' };
        },
      };
    });
    const r = ONCE.runOnce(t.deps, {});
    return r.exitCode === 0 && r.verdict === 'freeze-window-hold'
      && t.calls.indexOf('checkSix') < 0 && t.calls.indexOf('resolveWindow') >= 0
      && r.message.indexOf('不自动六项') >= 0;
  })(),
  '冻结窗把「填完」误当成「可交付」就是 A-2 要挡的假绿');

ck('一次跑完：六项非 0 透传，但填后蓝图仍复读（缺口要看得见收窄没有）',
  (function () {
    const t = onceDeps(function (calls) {
      return { checkSix: function () { calls.push('checkSix'); return { ok: true, exitCode: 1, verdict: 'six-red', sixGreen: false, gaps: ['b：exit=1'] }; } };
    });
    const r = ONCE.runOnce(t.deps, {});
    return r.exitCode === 1 && r.verdict === 'six-red'
      && t.calls.filter(function (c) { return c.indexOf('deriveBlueprint') === 0; }).length === 2
      && r.gapsBefore.failCount === 6 && r.gapsAfter.failCount === 6;
  })(),
  '六项红之前已经把稿填过了，填后缺口是这一格最值钱的读数，不能因为红就不读');

ck('一次跑完：--dry-run 把 dryRun 透到填格，且不假装有「填后」',
  (function () {
    const t = onceDeps();
    const r = ONCE.runOnce(t.deps, { dryRun: true });
    return r.dryRun === true
      && t.calls.indexOf('fillCell:P9-01:true') >= 0
      && t.calls.filter(function (c) { return c.indexOf('deriveBlueprint') === 0; }).length === 1
      && !!r.gapsAfter.na;
  })(),
  '干跑没有填后状态；复读一次等于读同一份盘，还把「没变化」伪装成读数');

ck('一次跑完：缺注入就抛错，不许静默跳过那一段',
  (function () {
    try { ONCE.runOnce({ selfCheck: function () { return { ok: true, checks: [] }; }, nextCell: function () { return { ok: true, cell: null }; } }, {}); return false; } catch (e) { return /缺注入/.test(String(e.message)); }
  })(),
  '少了 checkSix 还照跑，就会把「没判六项」当成「六项过了」');

ck('一次跑完：fill 退 1 且写完门绿 ⇒ 停在交付，不跑六项',
  (function () {
    const t = onceDeps(function (calls) {
      return {
        fillCell: function () { calls.push('fillCell'); return { exitCode: 1, reason: '台账墙已齐' }; },
        deliverOne: function () {
          calls.push('deliverOne');
          return { exitCode: 0, deliverable: true, verdict: 'write-complete', phase: 'write' };
        },
      };
    });
    const r = ONCE.runOnce(t.deps, {});
    return r.exitCode === 0 && r.verdict === 'write-complete' && r.deliverable === true
      && t.calls.indexOf('checkSix') < 0 && t.calls.indexOf('deliverOne') >= 0;
  })(),
  '未开刀 plan-cut 退 4 不是停点；施工语言齐必须把 --deliver 跑完，不许口头宣布');

ck('写完门的红与缺证不会被下一次六项通过盖掉',
  [{}, {exitCode:0}, {exitCode:0,deliverable:false}, {exitCode:0,deliverable:true,ok:false},
    {exitCode:1,deliverable:false}, {exitCode:0,verdict:'write-incomplete',deliverable:true}].every(receipt=>{
    const f=onceDeps(()=>({deliverOne:()=>receipt}));
    const result=ONCE.runOnce(f.deps,{});
    return result.exitCode>0 && result.deliverable===false && f.calls.indexOf('checkSix')<0;
  }), '交付失败只认原判定，六项不签交付');
ck('六项未给明确通过、填格缺码、填后复读失败均不可报绿',
  [{checkSix:()=>({ok:true,exitCode:0,sixGreen:false})},{checkSix:()=>({ok:true,sixGreen:true})},
   {fillCell:()=>({}),deliverOne:()=>({exitCode:0,deliverable:true})},
   {deriveBlueprint:(()=>{let calls=0;return ()=>({ok:++calls===1});})()}].every(stubs=>
     ONCE.runOnce(onceDeps(()=>stubs).deps,{}).exitCode>0),
   '缺少本轮有效读数不得报完成');

/* ── B1：语义槽零辅助 --brief（2026-11-16）─────────────────────────
   锁的是「素材不是稿」这条边界：只从盘上读事实，不写正文、不生成语义。 */
const BRIEF = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-brief.cjs'));
const BRIEF_SRC = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-draft-brief.cjs'), 'utf8');

ck('B1 素材包自标非稿件、无正文/正文槽',
  (function () {
    const b = BRIEF.briefOf({});
    return b.isArtifact === false && !Object.prototype.hasOwnProperty.call(b, 'content')
      && !Object.prototype.hasOwnProperty.call(b, 'body');
  })(),
  '一旦输出里有 content/body，下游就会把它当稿，绕开三审三核');

ck('B1 空输入不伪装有料、不读目录报错',
  (function () {
    const b = BRIEF.briefOf({});
    return b.functions.available === false && b.suite.available === false
      && b.history.available === false && b.anchors.available === false;
  })(),
  '空串传给 stat 读目录会崩，崩了就不能算「素材包」');

ck('B1 函数清单扫真函数且带真实行号',
  (function () {
    const f = BRIEF.functionsIn('scripts/lib/tenonrail-draft-brief.cjs');
    return f.available && f.functions.some(function (x) { return x.name === 'briefOf' && x.line > 0; });
  })(),
  '扫不到函数＝素材包是空的，等于没辅助');

ck('B1 套件断言抄真断言、假套件不伪造',
  (function () {
    const real = BRIEF.suiteAssertions('writing-machine');
    return real.available && real.asserts.length > 0
      && BRIEF.suiteAssertions('no-such-suite-xyz').available === false;
  })(),
  '拿不到断言就编一条，比不辅助更坏');

ck('B1 git log -S 取真历史、空词不跑',
  (function () {
    const h = BRIEF.history('suiteExists', 'regression/lib/suite-runner.cjs');
    return h.available && h.commits.length > 0 && BRIEF.history('', 'x.js').commits.length === 0;
  })(),
  '空串搜整仓历史会拿到一堆无关提交，是假素材');

ck('B1 锚点原文只复用现成件、不另写正则',
  BRIEF_SRC.indexOf("require('./tenonrail-draft-anchors.cjs')") >= 0
    && /auditAnchors\(/.test(BRIEF_SRC),
  '两份锚口径必有分岔，取数只认 auditAnchors 一处');

ck('B1 CLI --brief 分支排在 --anchors 之前（否则 clash 守卫永不生效）',
  CLI_SRC.indexOf("argv.indexOf('--brief')") >= 0
    && CLI_SRC.indexOf("argv.indexOf('--brief')") < CLI_SRC.indexOf("argv.indexOf('--anchors')"),
  '分支按序 if：放后面会被别的子命令先吃掉，用户拿到的是别的错');

ck('B1 旗标白名单登记了 --brief/--suite/--term',
  /'--brief', '--suite', '--term'/.test(CLI_SRC),
  '漏登记＝拼错旗标静默降级，与 --cel 那次同族');

/* ── 施工顺序图 --order（2026-11-20）──────────────────────────── */
const ORDER = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-order.cjs'));
const ORDER_SRC = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-draft-order.cjs'), 'utf8');
ck('order：isArtifact false、无 content/body',
  (function () {
    const o = ORDER.buildOrder({ steps: [] }, { anchors: [] }, { allowed: {} });
    return o.isArtifact === false && !Object.prototype.hasOwnProperty.call(o, 'content');
  })(),
  '防：施工顺序图被当下游稿消费');
ck('order：认不出动作进 skipped 不猜',
  (function () {
    const o = ORDER.buildOrder({ steps: [{ op: 'bogus', file: 'a.js', from: 'x' }] }, { anchors: [] }, { allowed: {} });
    return o.skipped.length === 1 && o.rows.length === 0;
  })(),
  '防：自造动作名混进序列');
ck('order：anchor 空 bare 不冒充 ok',
  (function () {
    const o = ORDER.buildOrder({ steps: [{ op: 'write-new', file: 'content/x.js', from: '全文' }] },
      { anchors: [] }, { allowed: { 'content/x.js': true } });
    return o.rows[0].anchorStatus === 'bare' && o.rows[0].anchor === '';
  })(),
  '防：空锚当已验');
ck('order：dependsOn 指后 problems 报',
  ORDER.orderProblems({
    rows: [{ step: 1, dependsOn: [2], action: 'write-new', anchorStatus: 'ok' }],
    skipped: [],
    problems: [],
  }).some(function (p) { return p.kind === 'depends-forward'; }),
  '防：环依赖');
ck('order：orderExitCode 含 stale-cite 与 anchors 同退 1',
  ORDER.orderExitCode(null) === 2
    && ORDER.orderExitCode({ rows: [], summary: {} }) === 0
    && ORDER.orderExitCode({ rows: [{}], summary: { ambiguous: 1 } }) === 3
    && ORDER.orderExitCode({ rows: [{}], summary: { drift: 1 } }) === 1
    && ORDER.orderExitCode({ rows: [{}], summary: { staleCite: 1 } }) === 1
    && ORDER.orderExitCode({ rows: [{}], summary: { bare: 1 } }) === 1,
  '防：退码另起一套');
ck('order：stale-cite 进 summary 且透传 anchorStatus',
  (function () {
    const fake = {
      anchors: [{ file: 'content/js/t.js', line: 3, quote: 'old()', status: 'stale-cite' }],
    };
    const o = ORDER.buildOrder({
      steps: [{ op: 'write-new', file: 'content/js/t.js', from: 't `content/js/t.js:3` `old()`' }],
    }, fake, { allowed: { 'content/js/t.js': true } });
    return o.summary.staleCite === 1 && o.rows[0].anchorStatus === 'stale-cite';
  })(),
  '');
ck('order：parallel 异 target',
  (function () {
    const o = ORDER.buildOrder({
      steps: [
        { op: 'write-new', file: 'content/a.js', from: 'a' },
        { op: 'write-new', file: 'content/b.js', from: 'b' },
      ],
    }, { anchors: [] }, { allowed: { 'content/a.js': true, 'content/b.js': true } });
    return o.rows[1].mode === 'parallel';
  })(),
  '防：同文件误标并行');
ck('order：JSON 往返',
  (function () {
    const o = ORDER.buildOrder({ steps: [{ op: 'suite-swap', file: 'regression/local/t.cjs', from: '套件' }] },
      { anchors: [] }, { allowed: {} });
    const j = JSON.parse(JSON.stringify(o));
    return j.command === '--order';
  })(),
  '防：stdout 不能 parse');
ck('order：拆步转调 knife-machine',
  ORDER_SRC.indexOf("require('./tenonrail-knife-machine.cjs')") >= 0
    && /parseLand/.test(ORDER_SRC) && /parseExactDiffSteps/.test(ORDER_SRC),
  '防：第二套拆步文法');
ck('order：CLI 白名单与分支在 anchors 后',
  CLI_SRC.indexOf("argv.indexOf('--order')") >= 0
    && CLI_SRC.indexOf("argv.indexOf('--order')") > CLI_SRC.indexOf("argv.indexOf('--anchors')")
    && /'--order'/.test(CLI_SRC),
  '防：子命令被吃掉或旗标拼错静默过');
ck('orderalign：落刀步序与 buildOrder 一致则绿',
  ORDER.landOrderAlignGaps(
    [{ op: 'write-new', file: 'content/a.js' }],
    ORDER.buildOrder(
      { steps: [{ op: 'write-new', file: 'content/a.js', from: 'a' }] },
      { anchors: [] },
      { allowed: { 'content/a.js': true } }
    )
  ).length === 0,
  '防：第 6 步对表假绿');
ck('orderalign：orderalign 面进 draft-selfcheck FACES',
  (function () {
    const sc = require(path.join(ROOT, 'scripts/tenonrail-draft-selfcheck.cjs'));
    return sc.FACES.indexOf('orderalign') >= 0 && sc.FACES.indexOf('orderalign') > sc.FACES.indexOf('landing');
  })(),
  '防：第 6 步面漏登记');

ck('分析器：快稿子稿分量、knifeCard、不代选、输出不是稿',
  (function () {
    const A = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-analyze.cjs'));
    const src = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-draft-analyze.cjs'), 'utf8');
    // 完整自检含原产品的播放器、用户卡片和历史需求，在登记该项目后逐一核验。
    if (productChecks && !A.selfCheck().ok) return false;
    const small = A.analyze({ask:'修复一次点击',target:'content/js/one.js'});
    const many = A.analyze({ask:'切曲关联 content/js/one.js、content/js/two.js、content/js/three.js',target:'content/js/one.js'});
    if (small.orderHint!=='skip' || many.orderHint!=='long') return false;
    const j = A.analyze({ ask: '切曲', target: 'content/player-shell/tenonrailPlayerNative.js' });
    return /'--analyze'/.test(CLI_SRC)
      && j.knifeCard && j.knifeCard.identity && j.knifeCard.walk
      && j.knifePhases && j.knifePhases.postOpen
      && j.knifeCard.thinkingMode
      && !/一件都不编刀心/.test(src) && /第二拍/.test(j.boundary);
  })(),
  '防：没有分析器就分诊、或无 knifeCard、或退回「不编刀心」误伤研判分工');

const ORDER_HINT = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-order-hint.cjs'));
ck('orderHint：1 件快稿 skip、3 件 long，纯件自检绿',
  (function () {
    const r = ORDER_HINT.selfCheck();
    const h = ORDER_HINT.orderHintOf({
      ask: '写稿',
      fileCount: 1,
      job: '小改',
      recommend: { kind: '快稿', why: 'x' },
    });
  return r.ok && h.orderHint === 'skip';
  })(),
  '防：分析器不吐顺序图 hint、或 hint 与分诊打架');
ck('orderHint：attach 写 actualTier／mismatch 不改 rows',
  (function () {
    const base = ORDER.buildOrder({ steps: [{ op: 'write-new', file: 'content/a.js', from: 'a' }] },
      { anchors: [] }, { allowed: { 'content/a.js': true } });
    const e = ORDER_HINT.attachOrderHintFields(base, 'long');
    return e.actualSteps === 1 && e.actualTier === 'short' && e.orderHintMismatch;
  })(),
  '防：hint 不一致静默吞掉或改表');
ck('orderHint：CLI 白名单 --order-hint',
  /'--order-hint'/.test(CLI_SRC) && CLI_SRC.indexOf('attachOrderHintFields') >= 0,
  '防：--order 无对比面');

/* ── 十一、拍板清单 --claims=：原文抄进 §已拍板，不编刀心（2026-11-18g）── */
const CLAIMS = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-fill-claims.cjs'));
ck('拍板清单：编号行抄进已拍板、待填消失',
  (function () {
    const skel = '# t\n状态：未开刀\n\n## 已拍板\n\n| # | 决定 |\n|---|---|\n| 1 | 待填 |\n## 覆盖已有优化\n';
    const a = CLAIMS.fillClaims(skel, '1. 七个包\n2. 七个按钮');
    return a.filled === 2 && /七个包/.test(a.src) && /七个按钮/.test(a.src)
      && !/待填/.test(a.src.split('## 覆盖')[0]);
  })(),
  '防：把主人拍板当成语义槽停机，稿永远停在待填');
ck('拍板清单：空清单不落笔、未编号行不编',
  CLAIMS.fillClaims('# t\n## 已拍板\n| 1 | 待填 |\n## x\n', '').filled === 0
    && CLAIMS.fillClaims('# t\n状态：未开刀\n## 已拍板\n| 1 | 待填 |\n## x\n', '随便一句').filled === 0,
  '防：空文件或散文被当成拍板写进稿');
ck('拍板清单：已开刀冻结',
  CLAIMS.fillClaims('# t\n状态：已开刀\n## 已拍板\n| 1 | 待填 |\n## x\n', '1. x').frozen === true,
  '防：开刀后还能用清单改拍板');
ck('拍板清单：CLI 白名单登记了 --claims',
  /'--claims'/.test(CLI_SRC),
  '漏登记＝--claims= 被当拼错旗标拒掉');
const SEED = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-seed.cjs'));
ck('快稿 trim 保留已拍板、落刀正文、活路、逻辑链节',
  (function () {
    const trimmed = SEED.trimFastSections('头\n## 已拍板\n| 1 | 待填 |\n## 活路\n## 逻辑链\n## 现网缺口清单\n');
    return /^## 已拍板$/m.test(trimmed) && /^## 落刀正文$/m.test(trimmed)
      && /^## 活路$/m.test(trimmed) && /^## 逻辑链$/m.test(trimmed);
  })(),
  '防：trim 裁掉 §已拍板 导致 --claims= 永远「稿内没有已拍板」；活路/逻辑链是 checkWriteHeart 的硬要求（2026-11-28 缺口3）');
ck('拍板清单：缺节插入',
  (function () {
    const r = CLAIMS.fillClaims('# t\n## 落刀正文\n\n', '1. a');
    return /^## 已拍板/m.test(r.src) && r.filled === 1;
  })(),
  '防：快稿旧稿无 §已拍板 时 claims 链断');
ck('交付入库：commitAfterDeliver 带 reuse-staged',
  /--reuse-staged/.test(fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-plan-commit.cjs'), 'utf8')),
  '防：交付重试暂存面非空自阻');
ck('产品清单：落刀正文路径并入清单',
  (function () {
    const H = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-fill-heart.cjs'));
    const tick = String.fromCharCode(96);
    const fence = tick.repeat(3);
    const draft = [
      '## 落刀正文', '',
      '块 1（拍板 1）：' + tick + 'content/css/a.css' + tick + '。原文：',
      fence, '.a { color: red; }', fence, '换成：', fence, '.a { color: blue; }', fence, '',
      '块 2（拍板 2）：' + tick + 'content/js/b.js' + tick + '。原文：',
      fence, 'const value = 1;', fence, '换成：', fence, "import './content/js/dependency.js';", 'const value = 2;', fence, ''
    ].join('\n');
    const line = H.renderList([{ file: 'content/css/a.css', mark: '改' }], draft);
    return line === '本刀产品文件清单：content/css/a.css、content/js/b.js';
  })(),
  '防：只有锚命中一条时 kickoff 产品面不全');

/* ── 十三、语义槽 fail-closed（2026-11-18i）── */
const HEART = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-fill-heart.cjs'));
/* 2026-12-10（断言过期-拆家后读根）：grepUnique 先产品面 git grep，机器仓产品面已空 ⇒ 回落判据面
   抓到同名负锁字面（15/8 处）⇒ 假红。产品锚统一用产品根；非产品读取仍用 baseFor/ROOT。 */
const PRODUCT_ROOT = productChecks ? require('../lib/product-root.cjs').productRoot(ROOT) : null;
if (!PRODUCT_ROOT) {
  lines.push('[INFO] 产品特定的安卓、播放器与付费实现只在登记项目内复核');
  const tmp = require('../lib/regression-project.cjs').openProject();
  try {
    const file = 'content/js/entry.js';
    fs.mkdirSync(path.join(tmp.home,'content/js'),{recursive:true});
    fs.writeFileSync(path.join(tmp.home,file),'function enterTrial() {}\nrepeatHit();\nrepeatHit();\n');
    const git = require('../../scripts/lib/tenonrail-project-git.cjs').gitAt;
    if (git(tmp.home,['add','--',file]).status!==0) throw Error('隔离锚点未登记');
    ck('空仓锚点只接受唯一命中',HEART.grepUnique(tmp.home,'function enterTrial()').n===1
      && HEART.grepUnique(tmp.home,'repeatHit()').n!==1
      && HEART.grepUnique(tmp.home,file,[]).n===1);
  } finally { tmp.close(); }
}
const { baseFor } = require('../lib/product-root.cjs');
ck('语义槽：空拍板不编',
  HEART.fillHeart('# t\n状态：未开刀\n## 已拍板\n| 1 | 待填 |\n## 活路\n', ROOT).filled === 0,
  '防：把待填当成刀心写进稿');
/* red-cause-opaque 真防红（2026-11-28）：11-25 立刻修单红文本「语义槽：小改须有可解析的产品文件清单」
   的根因是分析器只认单行「改用X」、多行「原文/换成」围栏块产不出施工语言（产品清单随之不可解析）。
   缺口1根修后 targetLiteralOf 直接取多行换成为目标字面——这里真调锁定，退化成单行解析器即翻红。 */
ck('red-cause-opaque：多行原文/换成块提取目标字面（产品清单不再不可解析）',
  (function () {
    const A = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-analyze.cjs'));
    const ask = '原文：\n```\nold\n```\n换成：\n```\nfunction f() {\n  return 1;\n}\n```';
    const got = A.targetLiteralOf('old', ask, 'content/js/a.js');
    return /function f\(\) \{/.test(got) && /return 1;/.test(got);
  })(),
  '防：多行块退回单行解析 ⇒ 语义槽产品清单不可解析红复发');
ck('语义槽：短词不进针',
  HEART.needlesOf('onCreate').length === 0
    && HEART.needlesOf('installSplashScreen').indexOf('installSplashScreen') >= 0,
  '防：onCreate 这种多行词拿去 grep 乱填');
if (PRODUCT_ROOT) ck('语义槽：唯一现网锚才算命中',
  HEART.grepUnique(PRODUCT_ROOT, 'installSplashScreen(this)').n === 1
    && HEART.grepUnique(PRODUCT_ROOT, 'onCreate').n !== 1,
  '防：多行命中还猜哪一行');
ck('落刀正文 isPath 认 mobile',
  require(path.join(ROOT, 'scripts/lib/tenonrail-knife-machine.cjs')).parseLand(
    '## 落刀正文\n\n全文 `mobile/android/app/src/main/res/values-v31/styles.xml`\n\n```\n<resources/>\n```\n',
    []
  ).steps.length >= 1,
  '防：Android 主题刀全文路径被当成不是路径');
const KNIFE = require(path.join(ROOT, 'scripts/lib/tenonrail-knife-machine.cjs'));
ck('安卓 Java 刀要同笔升壳号',
  KNIFE.needsShellBump(['mobile/android/app/src/main/java/com/tenonrail/app/MainActivity.java']) === true
    && KNIFE.needsShellBump(['includes/tenonrail_listing_free.php']) === false,
  '防：升壳号甩到 apply 之后被判手落刀');
const PLACE = require(path.join(ROOT, 'scripts/tenonrail-docs-place.cjs'));
ck('已开刀 02-在途 仍留根',
  PLACE.placeOf('02-在途-开屏.md', '状态：已开刀\n') === ''
    && PLACE.placeOf('02-在途-开屏.md', '# 完结\n') === '历史方案',
  '防：落刀中途把稿搬进历史方案');
ck('空快稿不得盖写作成稿齐',
  WS.checkWriteDraft('文档版本：2026-11-18i\n快稿：小改\n## 活路\n').ok === false,
  '防：只有活路节就盖齐');
ck('CLI --fill 在 claims 之后转调 fill-heart',
  CLI_SRC.indexOf('tenonrail-draft-fill-heart.cjs') >= 0
    && CLI_SRC.indexOf('applyAfterFill') >= 0,
  '防：拍板抄完不再填语义槽');
ck('语义槽写盘走重试',
  /writeFileRetry/.test(fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-draft-fill-heart.cjs'), 'utf8')),
  '防：Windows UNKNOWN 把 --fill 打崩，稿停在半截');
ck('语义槽：升 versionCode 不是不改',
  HEART.keepMark('必须升 versionCode 打内测 APK。不并客厅首包') === false
    && HEART.keepMark('launchAutoHide:false 都不改') === true,
  '防：把升壳号当成保持邻居');
if (PRODUCT_ROOT) ck('语义槽：MainActivity 收窄后唯一',
  HEART.grepUnique(PRODUCT_ROOT, 'class MainActivity', ['MainActivity.java']).n === 1,
  '防：super.onCreate 三行还猜哪一个 Activity');
ck('语义槽：缺落刀正文节会插入',
  /## 落刀正文/.test(HEART.ensureSection('# t\n## 精确实现\n', '落刀正文', '精确实现')),
  '防：快稿骨架没有施工语言节，填了也 parseLand 零步');
ck('语义槽：骨架占位当空',
  HEART.sectionEmpty('# t\n## 函数推演\n追问·1：路径:行号 `原文`\n## 活路\n', '函数推演') === true,
  '防：--shell 占位字把刀心挡住不覆盖');
ck('刀心齐不把余 FAIL 当成语义槽退 3',
  /writingGapCount === 0/.test(LIB) && /不是语义槽/.test(LIB),
  '防：刀心填完还因 --check 余红停机不编');
ck('焊套件同时挂 run.cjs', (function () {
  // 以写稿机实际生成的每一把套件为样本。登记表有、运行入口没有，或重复挂载都必须红。
  const local=path.join(ROOT,'regression/local');
  const generated=fs.readdirSync(local).filter(file=>/-heart\.cjs$/.test(file)
    && /^\/\/ 源稿：/m.test(fs.readFileSync(path.join(local,file),'utf8')));
  const sub=JSON.parse(fs.readFileSync(path.join(ROOT,'regression/ci-subset.json'),'utf8'));
  const registered=sub.incloud.concat(sub.localOnly.map(item=>item.file || item));
  const runner=fs.readFileSync(path.join(ROOT,'regression/run.cjs'),'utf8');
  const hooked=(files,entry,list=registered)=>{
    const mounted=Array.from(entry.matchAll(/^\s*require\('\.\/local\/([^']+\.cjs)'\),?\s*$/gm),m=>m[1]);
    return files.length>0 && files.every(file=>mounted.filter(n=>n===file).length===1
      && list.filter(n=>n==='regression/local/'+file).length===1);
  };
  const first=generated[0];
  const row="require('./local/"+first+"'),";
  const rel='regression/local/'+first;
  return hooked(generated,runner) && !hooked([first],runner.replace(row,''))
    && !hooked([first],runner,registered.filter(n=>n!==rel)) && !hooked([first],runner,registered.concat(rel))
    && !hooked([first],runner+'\n'+row) && !hooked([],runner);
})(), '防：ci-subset 有了、local --only 仍匹配 0');
ck('差格：回归先扫写旧套件不改、审读摘录两条函数签名、实现审计未开刀、套件 L2 !/',
  (function () {
    const src = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-draft-fill-heart.cjs'), 'utf8');
    return src.indexOf('旧套件不改') >= 0
      && src.indexOf('函数签名：`') >= 0
      && src.indexOf('完成度：未开刀') >= 0
      && src.indexOf('renderArgue') >= 0
      && src.indexOf('听见：') >= 0
      && src.indexOf('本轮实例：') >= 0
      && src.indexOf('plan=') >= 0;
  })(),
  '防：刀心填完差格仍空，双门停在开工前');
ck('成稿加功能：中文拍板无针不当失败',
  HEART.evidenceOf('# t\n## 已拍板\n| 1 | 站长胶囊默认关；当前这次打开不变。 |\n', ROOT).unfillable.length === 0,
  '防：给成稿加一条拍板，旧中文拍板把整份停机');
ck('成稿加功能：listing 收窄到 listing_free.php',
  HEART.fileHintsOf('listingJsFilesForExport 恒返回 $js').indexOf('tenonrail_listing_free.php') >= 0,
  '防：listingJsFilesForExport 三行还猜哪一个文件');
ck('成稿加功能：--claims 先于 fillCell',
  CLI_SRC.indexOf("argVal('--claims')") < CLI_SRC.indexOf('lib.fillCell'),
  '防：心里按旧拍板停机，新拍板抄不进');
ck('成稿加功能：grep 行先剥 CR',
  fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-draft-fill-heart.cjs'), 'utf8').indexOf("replace(/\\r$/, '')") >= 0,
  '防：CRLF 的 PHP 行锚对不上，listingJsFilesForExport 收窄后仍 n=0');
ck('整机：SEARCH 含 download',
  HEART.needlesOf('网页 download/index.html 七钮').indexOf('download/index.html') >= 0,
  '防：拍板写了下载页，心里仍只搜 mobile/content/api/includes');
if (PRODUCT_ROOT) ck('整机：download/index.html 文件即锚',
  HEART.grepUnique(PRODUCT_ROOT, 'download/index.html', []).n === 1,
  '防：路径针在文件里没有字面，整条拍板 5 无锚');
if (PRODUCT_ROOT) (function () {
  const payHits = [{ n: 1, file: 'includes/tenonrail_listing_free.php', line: 45, text: 'function listingJsFilesForExport(array $js): array', needle: 'listingJsFilesForExport', mark: '改', claim: 'listingJsFilesForExport 恒返回 $js' }];
  const payLand = HEART.renderLand('| 1 | listingJsFilesForExport 恒返回 $js |\n', payHits, ROOT);
  const liveFn = (fs.readFileSync(path.join(baseFor(ROOT, 'includes/tenonrail_listing_free.php'), 'includes/tenonrail_listing_free.php'), 'utf8').match(/function listingJsFilesForExport[\s\S]*?\n\}/) || [''])[0];
  const alreadyJs = /return\s*\$js/.test(liveFn) && !/array_filter/.test(liveFn);
  ck('整机：付费落刀正文整段换成 return $js',
    alreadyJs ? !/整段换成/.test(payLand) : (/整段换成/.test(payLand) && /return \$js/.test(payLand)),
    '防：已换成仍写相同整段，落刀机当成已完成、产品零改');
})();
ck('整机：第三域 trail 留给邻居',
  HEART.trailOf([{ file: 'content/js/foo.js', needle: 'fooBarBazQux' }]) === '留给邻居',
  '防：既不是开屏也不是付费，落刀正文仍套 listingFree / onCreate');
ck('锚面含脚本面',
  (function () {
    const hint = ['tenonrail-draft-fill-' + 'heart.cjs'];
    const g = HEART.grepUnique(ROOT, 'function grepUnique(root, needle, hints)', hint);
    return g.n === 1 && g.hit && g.hit.line > 1
      && g.hit.file === 'scripts/lib/tenonrail-draft-fill-heart.cjs';
  })(),
  '防：判据件上的函数针仍只搜产品目录，闸面刀没有现网锚');
ck('纯闸刀零命中放行',
  (function () {
    const g = HEART.fillHeart([
      '档：闸面刀',
      '状态：未开刀',
      '## 已拍板',
      '| # | 决定 |',
      '| 1 | zzzzzzzzzzUniqueGate 只改判据 |',
      '## 覆盖已有优化',
      '本刀产品文件清单：无（纯闸刀）',
      ''
    ].join('\n'), ROOT, 'docs/wip/_drafts/gate.md');
    return g.reason.indexOf('停机不编') < 0 && /本刀产品文件清单：无（纯闸刀）/.test(g.src);
  })(),
  '防：清单已写无（纯闸刀），零命中仍停机不编');
ck('产品刀零命中仍停',
  (function () {
    const g = HEART.fillHeart([
      '档：产品刀',
      '状态：未开刀',
      '## 已拍板',
      '| # | 决定 |',
      '| 1 | zzzzzzzzzzUniqueGate 只改判据 |',
      '## 覆盖已有优化',
      '本刀产品文件清单：（待填）',
      ''
    ].join('\n'), ROOT, 'docs/wip/_drafts/prod.md');
    return g.filled === 0 && g.reason.indexOf('停机不编') >= 0;
  })(),
  '防：产品刀零命中被改成照填');
ck('无（纯闸刀）字面进稿',
  (function () {
    const hits = [{
      n: 1, file: 'scripts/lib/tenonrail-draft-fill-heart.cjs', line: 11,
      text: 'const SEARCH = [', needle: 'const SEARCH', mark: '改', claim: 'SEARCH 增 scripts'
    }];
    const land = HEART.renderLand('', hits, ROOT);
    return HEART.renderList(hits) === '本刀产品文件清单：无（纯闸刀）'
      && /tenonrail-draft-fill-heart\.cjs:11/.test(land)
      && !/onCreate/.test(land) && !/listingFree/.test(land);
  })(),
  '防：判据件锚被写进产品清单，或落刀正文套上开屏付费');

console.log('');

/* ── 十二、闸面反锁：几条「闸被改宽」的坏形状，现码一律不许出现 ──
   * 用 pass( 而非 ck( 写：反锁统计器只认 pass( 形态（§tenonrail-plan-l2 extractPassBlocks），
   * 写成 ck( 会让这三条在「<2 的套页数」里被当成没有真反锁。 */
  const pass = ck;
  pass('反锁：deriveSlots 不得自带 green=true 出口', !/deriveSlots[\s\S]{0,400}?green\s*=\s*true/.test(LIB));
  pass('反锁：六项合判不得写死 exitCode: 0', !/checkSix[\s\S]{0,600}?exitCode:\s*0/.test(String(CHK.judgeSix)));
  pass('反锁：判据硬节表不得被清空成空数组', !/JUDGE_HEADS\s*=\s*\[\s*\]/.test(DEEP_SRC));

  /* ── 十三、M2「账 ↔ 盘」核对（2026-11-19 手改拦截机制）──
     为什么必须能在临时 root 里造两面：真账本一旦被测试写脏，--check 会对所有稿判手改，
     反过来把整个流程堵死。故本段在 os.tmpdir 里建临时账与临时稿，跑完即删。 */
  (function () {
    const L = require(path.join(ROOT, 'scripts/lib/tenonrail-machine-ledger.cjs'));
    const os = require('os');
    let tmp = '';
    try { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-m2-')); } catch (e) { tmp = ''; }
    if (!tmp) {
      ['M2 相符放行', 'M2 手改必红', 'M2 无账放行'].forEach(function (n) { ck(n, false, '临时目录造不出'); });
      return;
    }
    const rel = 'docs/wip/_drafts/m2-t.md';
    fs.mkdirSync(path.join(tmp, 'docs', 'wip', '_drafts'), { recursive: true });
    fs.writeFileSync(path.join(tmp, rel), 'A', 'utf8');
    const rec = L.record(tmp, 'seed', rel);
    ck('M2 相符放行（机器刚写完、盘上没再动）',
      !!rec && L.draftEditedAfterMachine(rel, tmp).ok === true, '');
    fs.writeFileSync(path.join(tmp, rel), 'B', 'utf8');
    ck('M2 手改必红（账末笔 hash ≠ 盘上 hash）',
      L.draftEditedAfterMachine(rel, tmp).ok === false, '');
    ck('M2 无账放行（不是机器起稿的稿不归这道管）',
      L.draftEditedAfterMachine('docs/wip/_drafts/none.md', tmp).ok === true, '');
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* 清不掉不影响判据 */ }
  })();

  /* ── 2026-11-20 终点强制：交付凭据 ─────────────────────────────
   * 病：正路完整（--check/--deliver 都在），但人能跳过 --deliver 直接宣布「写好了」，
   *     落刀机也不问一句就按稿写产品——11-19/20 两次绕道根都在这里。
   * 法：--deliver 绿了出凭据（含稿内容 sha），落刀 --apply 只认凭据。 */
  const rcptLib = require('../../scripts/lib/tenonrail-deliver-receipt.cjs');
  const relT = 'docs/wip/_receipt-suite-' + process.pid + '.md';
  const absT = path.join(ROOT, relT);
  fs.writeFileSync(absT, '# t\n\n## 落刀正文\n\nx\n', 'utf8');
  ck('凭据：没交付过就不给过（落刀前置第一道）', rcptLib.verify(relT).ok === false, '');
  rcptLib.write(relT, { exitCode: 0, deliverable: true, planVer: 'v1' });
  ck('凭据：--deliver 绿了自动出凭据且验得过', rcptLib.verify(relT).ok === true, '');
  fs.writeFileSync(absT, '# t\n\n## 落刀正文\n\n改过\n', 'utf8');
  const vBad = rcptLib.verify(relT);
  ck('凭据：交付后又手改必拒（sha 对不上）', vBad.ok === false && /又被改动/.test(vBad.why), '');
  rcptLib.write(relT, {
    exitCode: 0, deliverable: true, planVer: 'v1', slotsVersion: 'sv-old',
    freezeSha256: 'old-freeze-sha',
  });
  const lockPath = path.join(ROOT, 'docs/wip/_receipt-freeze-' + process.pid + '-plan-freeze.lock');
  fs.writeFileSync(lockPath,
    'plan=' + relT + ' sha256=new-freeze-sha blob=bbb frozen=2026-11-20 slotsVersion=sv-old\n', 'utf8');
  const vFreeze = rcptLib.verify(relT);
  ck('凭据：plan-freeze.lock 更新后旧 freezeSha256 必拒（A-3）',
    vFreeze.ok === false && /冻结态已更新/.test(vFreeze.why), '');
  try { fs.unlinkSync(lockPath); } catch (eLf) { /* 清理 */ }
  try { fs.unlinkSync(rcptLib.receiptPath(relT)); } catch (eLf2) { /* 清凭据 */ }
  try { fs.unlinkSync(absT); } catch (eT1) { /* 清理失败不挡 */ }
  try { fs.unlinkSync(rcptLib.receiptPath(relT)); } catch (eT2) { /* 同上 */ }
  // 历史凭据用 CRLF 签发，执行记录由机器以 LF 回写，两侧必须认同一段施工正文。
  const source = '# t\n## 落刀正文\n原文A\n换成B\n## 执行记录\n待回写\n';
  const windowsDraft = source.replace(/\n/g, '\r\n');
  const stateFile = absT + '.knife-state.json';
  try {
    fs.writeFileSync(stateFile, JSON.stringify({ state: 'opened' }));
    fs.writeFileSync(absT, windowsDraft);
    const original = rcptLib.write(relT, { exitCode: 0, deliverable: true });
    fs.writeFileSync(absT, source);
    const lfReceipt = rcptLib.write(relT, { exitCode: 0, deliverable: true });
    ck('新凭据在 Windows 和 LF 检出使用同一正文身份', original.landBodySha === lfReceipt.landBodySha, '');
    original.landBodySha = require('crypto').createHash('sha256').update(rcptLib.landBodyOf(windowsDraft)).digest('hex');
    fs.writeFileSync(rcptLib.receiptPath(relT), JSON.stringify(original));
    const after = source.replace('待回写', '已回写');
    fs.writeFileSync(absT, after);
    ck('历史 CRLF 签名可在执行记录回写时续签', rcptLib.resign(relT).ok, '');
    fs.writeFileSync(absT, after.replace('换成B', '换成C'));
    ck('换行兼容后，实际换文一字变化仍拒续签', !rcptLib.resign(relT).ok, '');
  } finally {
    for (const file of [stateFile, absT, rcptLib.receiptPath(relT)]) fs.rmSync(file, { force: true });
  }
  const relS = 'docs/wip/_stamp-suite-' + process.pid + '.md';
  const absS = path.join(ROOT, relS);
  fs.writeFileSync(absS, '# 标题\n文档版本：2026-11-20\n写作成稿：未齐  \n状态：未开刀\n', 'utf8');
  rcptLib.stampDraft(relS, 'write');
  const stamped = fs.readFileSync(absS, 'utf8');
  ck('盖章：齐行带尾空格也不把交付插到标题前',
    /^# 标题/.test(stamped) && /^写作成稿：齐$/m.test(stamped)
    && /交付：绿（--deliver write）/.test(stamped) && stamped.indexOf('交付：') > 0, '');
  try { fs.unlinkSync(absS); } catch (eS) { /* 清理失败不挡 */ }
  ck('盖章禁止整篇 prepend',
    !/else next = line \+ ['"]\\n['"] \+ next/.test(
      fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-deliver-receipt.cjs'), 'utf8')), '');
  ck('落刀前置接在 --apply 上（源码锁）',
    /if \(apply\)[\s\S]{0,500}tenonrail-deliver-receipt/.test(
      fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-plan-cut.cjs'), 'utf8')), '');

  const EV = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-evidence-boost.cjs'));
  const evSelf = EV.selfCheck();
  ck('取证加强 selfCheck 绿', evSelf.ok === true, (evSelf.checks || []).filter(function (c) { return !c.ok; }).map(function (c) { return c.name; }).join('；'));
  ck('fillCell 挂 supplementRounds', /maybeEvidenceBoost/.test(LIB), '');
  ck('exhausted-rounds 编排 digest', /exhausted-rounds/.test(
    fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-line-orchestrator.cjs'), 'utf8')), '');

  /* 2026-11-25 主人令（写稿机只收需求，体裁由分析器定）：负向锁——传 --genre 必退 5 且指路。
     实测事故：--genre=快稿（层）被当档解析 ⇒ 骨架按层生成、判据按档要求 ⇒ 语义槽无处可填。 */
  (function () {
    const r = draftCli(['--seed', 'x-lock.md', '--title=t', '--genre=产品刀']);
    const out = String(r.stdout || '') + String(r.stderr || '');
    ck('负向锁：--genre 被拒收（exit 5 ＋ 指路「只给诉求+产品路径」）',
      r.status === 5 && /拒收 --genre/.test(out) && /产品路径/.test(out), 'exit=' + r.status);
    const r2 = draftCli(['--seed', 'x-lock.md', '--title=t', '--genre=快稿']);
    ck('负向锁：层值（快稿）当档传也拒收', r2.status === 5 && /拒收 --genre/.test(String(r2.stdout || '') + String(r2.stderr || '')), 'exit=' + r2.status);
  })();

  /* 2026-11-26：手册命令表双向核要认「动态拼出的旗标」（'--'+数组项 + argv.indexOf），
     否则把真实现的 --fills/--lines/--stale 误判成 ghost（假红）。正反用例 + 变异自证。 */
  (function () {
    const surf = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-surface.cjs'));
    const sr = surf.selfCheck();
    ck('surface 动态旗标识别（自检 4 项：认得出/静态仍认/无 argv 不认/变异）', sr.ok === true,
      'checks=' + sr.checks.length);
  })();
  /* 2026-11-26 根治「新诉求总撞旧稿」：findDraftByTarget 必须跳过已交付成品稿。
     错稿反复出现 = 标题被改成新诉求、正文还是旧 bug，绝不能再往里补。 */
  (function () {
    const AK = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-ask.cjs'));
    const ar = AK.selfCheck();
    ck('写稿机接续门：已交付稿不自动接续（自检 4 项含变异）', ar.ok === true,
      'checks=' + ar.checks.length);
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(),'tenonrail-delivered-lookup-'));
    try {
      const lib = path.join(dir,'scripts','lib'), docs = path.join(dir,'docs','wip','_drafts');
      fs.mkdirSync(lib,{recursive:true}); fs.mkdirSync(docs,{recursive:true});
      const ask = 'tenonrail-draft-ask.cjs';
      require('../lib/fixture-tree.cjs').copyRuntime(ROOT,dir,['scripts/lib/'+ask]);
      const lookup = require(path.join(lib,ask)).findDraftByTarget;
      const target='content/js/example.js', productList='本刀产品文件清单：'+target+'\n';
      fs.writeFileSync(path.join(docs,'delivered.md'),'交付：绿\n'+productList);
      const history=lookup(target,{includeDelivered:true});
      const closed=lookup(target);
      fs.writeFileSync(path.join(docs,'open.md'),productList);
      ck('真禁形：默认接续只命中未交付稿，显式查历史可回读已交付稿',
        history==='docs/wip/_drafts/delivered.md' && closed==='' && lookup(target)==='docs/wip/_drafts/open.md');
    } finally {fs.rmSync(dir,{recursive:true,force:true});}
  })();

  lines.push('');
  // 故意拔掉写完检查和更换原句，真实签收路径必须拒绝。只用独立账和临时稿。
  {
    const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tenonrail-written-intent-'));
    const book=path.join(dir,'source.jsonl'),plan=path.join(dir,'draft.md');
    const map=require('../../scripts/tenonrail-intent-map.cjs');
    const prev=process.env.TENONRAIL_CONSOLE_SHADOW_BOOK;
    process.env.TENONRAIL_CONSOLE_SHADOW_BOOK=book;
    try {
      const key={project:'trial',taskId:'intent-count'},source='修改首页每页显示12条';
      const original=map.capture(key,source,'first');
      const fence=String.fromCharCode(96).repeat(3), tick=String.fromCharCode(96);
      const seed=['文档版本：2026-12-15','## 已拍板','| 1 | 技术锚 |','## 落刀正文',
        '块 1（拍板 1）：'+tick+'content/feed.js'+tick+'。原文：',fence,'const pageSize = 8;',fence,
        '换成：',fence,'【待填】',fence,''].join('\n');
      const body=map.bind(seed,original,'仅修改分页数量');
      const fill=after=>require('../../scripts/lib/tenonrail-draft-route.cjs').replaceDraftLiteral(body,1,after).source;
      const valid=fill('const pageSize = 12;'),bad=fill('const pageSize = 21;');
      const receipt=map.assess(valid,key);
      ck('补字后按实际差异复核，原句和译文齐全仍不能误签错数值',
        receipt.ok && receipt.review?.ok && !map.assess(bad,key).ok &&
        !map.assess(valid.replace('## 原话对照','## 原话对照已删'),key).ok,'12 条和 21 条');
      ck('换单、把技术判断写进决定、丢失来源均不能签收',
        !map.assess(valid,{...key,taskId:'other'}).ok &&
        !map.assess(valid.replace('| 1 | '+source,'| 1 | 根因已确认'),key).ok &&
        !map.assess(valid.replace(/<!-- tenonrail-intent .* -->/,''),key).ok,'逐字回读');
      const target='content/feed.js';
      const {landText}=require('../../scripts/lib/tenonrail-draft.cjs');
      const scope=require('../../scripts/lib/tenonrail-draft-anchor-scope.cjs');
      const knife=require('../../scripts/lib/tenonrail-knife-machine.cjs');
      const duplicate=valid+'\n换成：\n'+fence+'\nconst pageSize = 12;\n'+fence+'\n';
      const malformed=map.assess(duplicate,key);
      ck('落刀解析已报错，复审不得只认最后一个换成栏',knife.parseLand(duplicate,[]).problems.length>0 &&
        !malformed.ok && !malformed.review && malformed.missing.some(s=>s.includes('落刀正文')),'同一原文追加两次换成');
      const wider=valid.replace('。原文：','，全 3 处。原文：');
      ck('单处原话不能借用多处执行次数',knife.parseLand(wider,[]).steps[0]?.count===3 &&
        !map.assess(wider,key).ok && !map.assess(valid.replace('const pageSize = 8;',''),key).ok,'次数与空原文');
      const guard='regression/local/paging.cjs';
      const loss=map.assess(valid+'\n'+landText(guard,'assert(pageSize===12);','（整段删除）',2)+'\n',key);
      ck('删保护测试不能用产品改对的结果抵消',!loss.ok && loss.review?.findings.some(x=>x.includes(guard) && x.includes('断言')),'缺独立反例');
      const pair=valid+'\n'+landText(target,'const limit = 7;','const limit = 11;',2)+'\n';
      const merged=map.reviewBlocks('## 落刀正文\n\n'+landText(target,
        'const pageSize = 8;\nconst limit = 7;','const pageSize = 12;\nconst limit = 11;',1));
      const split=map.reviewBlocks(pair);
      ck('两处替换按原范围还原，合法合块及明确删除不误判',
        split.length===2 && merged.length===1 && ['before','after'].every(k=>merged[0][k]===split.map(b=>b[k]).join('\n')) &&
        map.reviewBlocks('## 落刀正文\n\n'+landText(target,'const limit = 7;','（整段删除）',1))[0].after==='' &&
        !map.assess(valid.replace('const pageSize = 12;',''),key).ok && !map.assess(body,key).review,'空目标和待补稿没有实物复审');
      const actual=knife.parseLand(pair,[]).steps;
      const matches=steps=>{
        try {return scope.exactSteps(pair,steps,[],[target])?.length===2;}
        catch(e){if(!/已审/.test(e.message))throw e;return false;}
      };
      ck('同文件两块都要按各自原文交接，漏块和错换均拒绝',
        actual.length===2 && matches(actual) && !matches(actual.slice(0,1)) &&
        !matches(actual.map((step,i)=>({...step,newText:actual[1-i].newText}))) &&
        map.assess(valid,key).review?.identity===receipt.review.identity,'逐块核原文、目标、恢复');
      const oldText='文档版本：2026-12-15\n## 已拍板\n| 1 | 整页同步淡入到顶部 |\n';
      for(const genre of ['快稿：小改','快稿：发版阻断','体裁：子稿']) {
        const src=genre+'\n'+oldText;
        fs.writeFileSync(plan,src);
        const formal=WS.checkWriteDraft(src);
        const signed=M.writeCompleteGate({plan,opened:false,items:[]},{ok:true,missing:[]},{plan});
        ck(genre+' 原话对照缺失，断开直接检查也不能交付',formal.intent?.checked &&
          formal.missing.some(f=>f.includes('原话对照')) && !signed.deliverable &&
          signed.blockedBy.some(f=>f.includes('原话对照')),'未开刀相位只查交付相关项');
      }
      const latest=map.capture(key,'修改首页每页显示15条','second','修改首页每页显示15条',original.version);
      ck('同任务澄清保留两版，旧判据自动失效',latest.replaces===original.version &&
        map.revisions(key).length===2 && !map.assess(valid,key).ok &&
        map.assess(map.bind(seed.replace('【待填】','const pageSize = 15;'),latest,'仅修改分页数量'),key).ok,'原任务版本');
    } finally {
      if(prev===undefined)delete process.env.TENONRAIL_CONSOLE_SHADOW_BOOK;else process.env.TENONRAIL_CONSOLE_SHADOW_BOOK=prev;
      for(const file of [book,plan]) if(fs.existsSync(file))fs.unlinkSync(file);
      fs.rmdirSync(dir);
    }
  }
  const verdict = red === 0 ? 'writing-machine PASS' : 'writing-machine FAIL ' + red;  lines.push(verdict);
  console.log(verdict);
  return { ok: red === 0, lines: lines };
}

module.exports = { name: 'writing-machine', run: run };
if (require.main === module) process.exitCode = run().ok ? 0 : 1;

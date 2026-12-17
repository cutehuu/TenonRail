'use strict';
/* 防：!/if \(of\[file\]\) return of\[file\];/（精确命中不许被前缀覆盖）
   防：!/if \(file\.indexOf\(prefixes\[i\]\) === 0\) return pre\[prefixes\[i\]\];/（最长前缀必须真跑）
   防：!/unmappedFiles/（读数键不许改名）
   防：!/TOPDEF_RE/（②经典脚本顶层声明口径不许删：删了 vue-runtime 的 22 条 Vue 边全悬空）
   防：!/MANIFEST_RE/（③按需加载清单口径不许删：删了 about-island 又回 readers=0）
   防：!/startsWithIife/（IIFE 判据不许删：删了 message-utils.js 的体内 const 会被当成全局写者） */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const { judge, readBaseline } = require(path.join(repoRoot(), 'scripts', 'lib', 'dep-ratchet.cjs'));

const ROOT_FILES = [
  'content/js/homeTabCardRec.js',
  'content/js/momentsPublish.js',
  'content/js/nativePlayerCloud.js',
  'content/js/nativePlayerGeom.js',
  'content/js/nativePlayerSleep.js',
  'content/js/playerDocExportVendors.js',
  'content/js/tenonrailAsyncFail.js',
  'content/js/tenonrailAudioBuffered.js',
  'content/js/tenonrailContentCache.js',
  'content/js/tenonrailCycleTable.js',
  'content/js/tenonrailFollowPlayProbe.js',
  'content/js/tenonrailHtmlPlayError.js',
  'content/js/tenonrailListingFreePaint.js',
  'content/js/tenonrailMessageBubble.js',
  'content/js/tenonrailPlayAuthFetch.js',
  'content/js/tenonrailProfileExpirePaint.js',
  'content/js/tenonrailRandomWebProbeEdge.js',
  'content/js/tenonrailRepairDanRound.js',
  'content/js/tenonrailScrollHoldIo.js',
  'content/js/tenonrailScrollHoldRestore.js',
  'content/js/tenonrailSeekBufPaint.js',
  'content/js/tenonrailStoreBuild.js',
  'content/js/tenonrailVipGate.js',
  'content/js/tenonrailWebTabBoot.js',
  'content/js/tenonrailWxGuestSilence.js',
  'content/js/tenonrailYinDuiYiSplit.js',
  'content/js/tenonrailAudioAccessFresh.js'
];

const PREFIX_FILES = ['content/js/message-detail/', 'content/js/video-pager/', 'content/sync/', 'content/sw.js'];

function readRepo(rel) {
  return fs.readFileSync(path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep)), 'utf8');
}

const {copyRuntime}=require('../lib/fixture-tree.cjs');
const scanner='scripts/tenonrail-dep-graph.cjs';

function runJson(cwd, toolRel, args, preview) {
  if (path.resolve(cwd)===path.resolve(repoRoot())) {
    return JSON.parse(execFileSync(process.execPath,[path.join(cwd,toolRel),'--json',...(args||[])],{
      cwd,encoding:'utf8',windowsHide:true,maxBuffer:64*1024*1024
    }));
  }
  // 隔离副本只声明入口。依赖由装配器跟随本次输入计算，项目与登记均不得从宿主继承。
  if (toolRel!==scanner) throw Error('未知扫描入口');
  const entry=preview?'scripts/fixture-dep-preview.cjs':scanner;
  const stubs=preview?{[entry]:preview}:{};
  const runtime=copyRuntime(repoRoot(),cwd,[entry],{strict:true,stubs});
  const result=runtime.run(entry,...(preview?[]:['--json',...(args||[])]));
  if (result.status!==0) throw Error('隔离扫描失败 '+String(result.error||result.stderr||result.stdout).slice(0,900));
  return JSON.parse(result.stdout);
}

function fixture(withPrefix) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-dep-graph-'));
  const w = function (rel, text) {
    const abs = path.join(root, rel.replace(/\//g, path.sep));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
  };
  // 白名单件是 dep-graph 的硬依赖（缺件即 exit 2，防「空名单＝假边全回来」）。
  // 夹具用空 patches：条目存在但不声明任何补丁点，G2 的两向校验都不会报。
  w('regression/domains/builtin-globals.json', JSON.stringify({
    version: 1,
    globals: [{ symbol: 'FxBuiltin', standard: '夹具', reason: '夹具内建名', patches: [] }]
  }, null, 2));
  const webPaths = withPrefix ? ['content/player-shell/'] : [];
  w('regression/domains/path-map.json', JSON.stringify({
    domains: [
      { id: 'app-shell', label: '夹具', paths: ['content/js/fx-root.js'] },
      { id: 'player-web', label: '夹具', paths: webPaths }
    ]
  }, null, 2));
  w('content/js/fx-root.js', 'global.FxRoot = 1;\n');
  w('content/player-shell/full/fx-full.js', 'if (global.FxRoot) { global.FxFull = 1; }\n');
  return root;
}

function fixtureCycle() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-dep-cycle-'));
  const w = function (rel, text) {
    const abs = path.join(root, rel.replace(/\//g, path.sep));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
  };
  w('regression/domains/builtin-globals.json', JSON.stringify({
    version: 1,
    globals: [{ symbol: 'FxBuiltin', standard: '夹具', reason: '夹具内建名', patches: [] }]
  }, null, 2));
  w('regression/domains/path-map.json', JSON.stringify({
    domains: [{ id: 'app-shell', label: '夹具', paths: ['content/js/'] }]
  }, null, 2));
  w('content/js/fx-a.js', 'global.FxA = 1;\nif (global.FxB) { global.FxA2 = 1; }\n');
  w('content/js/fx-b.js', 'global.FxB = 1;\nif (global.FxA) { global.FxB2 = 1; }\n');
  return root;
}

/* B-09 写者口径夹具：刻意复刻两个真实坑，不是造一个理想世界。
   坑①（message-utils.js:111）：文件列在版本清单里、整件包在 `(function (global) {` 中，
        但**体内不缩进** ⇒ 行首 `var X =` 不是全局写者。夹具里 iife-b.js 就是它，且它反着写：
        真被读到才会红灯（读的是 FxClassicB）。
   坑②（native-ota.js:420）：只在整行注释里出现 global.SdyNativeBootstrap，文件里没有一处真调用
        ⇒ 注释不是读点。夹具里 comment-only.js 就是它。 */
function fixtureWriters() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-dep-writers-'));
  const w = function (rel, text) {
    const abs = path.join(root, rel.replace(/\//g, path.sep));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
  };
  w('regression/domains/builtin-globals.json', JSON.stringify({
    version: 1,
    globals: [{ symbol: 'FxBuiltin', standard: '夹具', reason: '夹具内建名', patches: [] }]
  }, null, 2));
  w('regression/domains/path-map.json', JSON.stringify({
    domains: [{ id: 'fx', label: '夹具', paths: ['content/js/'] }]
  }, null, 2));
  // ② 经典脚本：名单里的 classic-a.js 顶层 var 落成 window.FxClassicA；iife-b.js 同在名单里但被 IIFE 包住
  w('content/version-lists/js-01-fx.php', "<?php\nreturn [\n    'js/classic-a.js',\n    'js/iife-b.js',\n];\n");
  w('content/js/classic-a.js', 'var FxClassicA = 1;\n');
  w('content/js/iife-b.js', '(function (global) {\nvar FxClassicB = 1;\nreturn FxClassicB;\n})(window);\n');
  w('content/js/reader.js', 'if (global.FxClassicA) {}\nif (global.FxClassicB) {}\n');
  w('content/js/comment-only.js', '// global.FxClassicA 只是文档，不是读点\n');
  // ③ 按需加载清单：host 声明 island 提供 FxIsland；dead-host 声明一个 ghost 没定义的名字
  w('content/js/host.js', '(function (global) {\n  var list = [{ name: \'FxIsland\', src: \'content/js/island.js\' }];\n  if (global.FxIsland) { list = null; }\n})(window);\n');
  w('content/js/island.js', 'var FxIsland = { mount: 1 };\n');
  w('content/js/const-host.js', '(function (global) {\n  var SRC_X = \'content/js/island.js\';\n  var list = [{ name: \'FxIsland\', src: SRC_X }];\n  if (global.FxIsland) { list = null; }\n})(window);\n');
  w('content/js/dead-host.js', '(function (global) {\n  var list = [{ name: \'FxGhost\', src: \'content/js/ghost.js\' }];\n  if (global.FxGhost) { list = null; }\n})(window);\n');
  w('content/js/ghost.js', 'global.FxOther = 1;\n');
  return root;
}

async function run() {
  const toolSrc = readRepo('scripts/tenonrail-dep-graph.cjs');
  const map = JSON.parse(readRepo('regression/domains/path-map.json'));
  const runSrc = fs.readFileSync(path.join(repoRoot(), 'regression', 'run.cjs'), 'utf8');
  const lines = [];
  let ok = true;
  function pass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }

  const lineOf=require(path.join(repoRoot(),'scripts','tenonrail-dep-graph.cjs')).lineOf;
  pass(LINE_OF_CASE,typeof lineOf==='function'
    && [[0,1],[3,1],[4,2],[6,2],[7,3]].every(([offset,expected])=>lineOf([0,4,7],offset)===expected));
  pass('精确命中优先：if (of[file]) return of[file];', toolSrc.indexOf('if (of[file]) return of[file];') >= 0);
  pass('loadDomains 接收项目域表并返回闭包 domainOf(file)', toolSrc.includes('function loadDomains(profile) {') && toolSrc.includes('const map = profile || JSON.parse(fs.readFileSync(PATH_MAP,') && toolSrc.indexOf('return function domainOf(file) {') >= 0);
  pass('最长前缀：if (file.indexOf(prefixes[i]) === 0) return pre[prefixes[i]];',
    toolSrc.indexOf('if (file.indexOf(prefixes[i]) === 0) return pre[prefixes[i]];') >= 0);
  pass('loadDomains 返回匹配函数', toolSrc.indexOf('return function domainOf(file) {') >= 0);
  pass('调用点已改函数形态（写者）', toolSrc.indexOf("const dw = domainOf(w) || '(unmapped)';") >= 0);
  pass('调用点已改函数形态（读者）', toolSrc.indexOf("const dr = domainOf(rd) || '(unmapped)';") >= 0);
  pass('unmapped 统计已改函数形态', toolSrc.indexOf('return !domainOf(f);') >= 0);
  pass('旧下标形态已消失', !/domainOf\[/.test(toolSrc));
  pass('禁止旧取值 domainOf[w]', toolSrc.indexOf('domainOf[w]') < 0 && !/domainOf\[[wrd]/.test(toolSrc));
  pass('前缀键须先进 pre 表（of[p] = d.id; 只留 else 分支）', toolSrc.indexOf("if (p.slice(-1) === '/') pre[p] = d.id;") >= 0 && toolSrc.indexOf('else of[p] = d.id;') >= 0);

  /* 域数 49→50：K37-b 新增 crash-log-infra（收 crashLog 为独立基础设施域）。改这个数就是本刀的目的，不是顺手放宽。
     域数 50→51：C2 新增 player-shared（tenonrailPlayerNative／nativePlaylistSeek／player-modes.css，主人 2026-11-10 01:39 裁决）。 */
  pass('path-map 可解析且域数不变（' + (map.domains || []).length + '）', (map.domains || []).length === 51);

  /* K37-b 防回退（2026-11-09 补）。放在本套件而不是新开套件：新增套件会触发
     suite-count 漂移（根因已修，见挂账 D），但没必要为此再冒一次面。 */
  const infra = (map.domains || []).filter(function (d) { return d.id === 'crash-log-infra'; })[0];
  pass('基础设施域 crash-log-infra 在册且含 crashLog',
    !!infra && (infra.paths || []).indexOf('content/js/tenonrailCrashLog.js') >= 0);
  pass('旧声明不得把 crashLog 抢回去（crash-obs / site-speed-supplement 均不含）',
    ['crash-obs', 'site-speed-supplement'].every(function (id) {
      const dd = (map.domains || []).filter(function (x) { return x.id === id; })[0];
      return !!dd && (dd.paths || []).indexOf('content/js/tenonrailCrashLog.js') < 0;
    }));
  const allPaths = [];
  (map.domains || []).forEach(function (d) { (d.paths || []).forEach(function (p) { allPaths.push(p); }); });
  PREFIX_FILES.forEach(function (p) {
    pass('登记在盘：' + p, allPaths.indexOf(p) >= 0);
  });
  const missing = ROOT_FILES.filter(function (p) { return allPaths.indexOf(p) < 0; });
  pass('27 条 js 根文件全部登记（缺 ' + missing.length + '）', missing.length === 0);

  const real = runJson(repoRoot(), 'scripts/tenonrail-dep-graph.cjs', []);
  pass('仓库实跑 unmappedFiles=0（现 ' + real.unmappedFiles + '）', real.unmappedFiles === 0);
  pass('仓库实跑无 unmapped 跨域对', (real.topCrossDomain || []).every(function (x) { return x.pair.indexOf('(unmapped)') < 0; }));
  pass('仓库实跑有非平凡 SCC（sccCount=' + real.sccCount + ' / sccNodes=' + real.sccNodes + ' / maxScc=' + real.maxScc + '）', real.sccCount >= 1 && real.sccNodes >= 2 && real.maxScc >= 2);

  pass('工具按 SCC 计数（无 DFS 回边计数残留）', toolSrc.indexOf('sccNodes') >= 0 && toolSrc.indexOf('sampleCycles') < 0 && toolSrc.indexOf('color[n]') < 0);
  pass('工具无环数上限参数（Tarjan 精确口径）', toolSrc.indexOf('max-cycle') < 0 && toolSrc.indexOf('maxCycle') < 0);
  const baseSrc = readRepo('scripts/tenonrail-dep-baseline.cjs');
  pass('基线写入器写 SCC 键且保留 raiseLog', baseSrc.indexOf('raiseLog') >= 0 && baseSrc.indexOf('KEYS.forEach') >= 0 && baseSrc.indexOf('max-cycle') < 0);
  const base = readBaseline(readRepo('regression/domains/dep-baseline.json'));
  const verdict = judge(real, base);
  pass('棘轮基线可读（sccNodes=' + (base && base.sccNodes) + ' / maxScc=' + (base && base.maxScc) + ' / cross=' + (base && base.crossDomainEdges) + '）', !!base);
  pass('棘轮：五格读数不超基线（' + (verdict.violations.length ? verdict.violations.map(function (x) { return x.key + '=' + x.now + ' vs 基线 ' + x.base + '：' + x.reason; }).join('; ') : '全绿') + '）', verdict.ok);

  const pos = fixture(true);
  const posJson = runJson(pos, 'scripts/tenonrail-dep-graph.cjs');
  pass('夹具正向：前缀条目落域（unmappedFiles=' + posJson.unmappedFiles + '）', posJson.unmappedFiles === 0);
  const neg = fixture(false);
  const negJson = runJson(neg, 'scripts/tenonrail-dep-graph.cjs');
  pass('负锁：删掉 content/player-shell/ 前缀后必须回到未落域（unmappedFiles=' + negJson.unmappedFiles + '）', negJson.unmappedFiles >= 1);

  const strictZero = { unmappedFiles: 0, crossDomainEdges: 0, sccNodes: 0, maxScc: 0, multiWriterSymbols: 0 };
  const cyc = fixtureCycle();
  const cycJson = runJson(cyc, 'scripts/tenonrail-dep-graph.cjs');
  // 58192 同一份图上，一处修改引入反向读取，第二处消除回路。预演不得写盘或影响实测值。
  fs.writeFileSync(path.join(pos,'regression/domains/dep-baseline.json'),JSON.stringify(strictZero));
  const scenario=runJson(pos,scanner,[],[
    "const api=require('./tenonrail-dep-graph.cjs'),root=process.cwd();",
    "const box={'content/js/fx-root.js':{dirty:true,text:'global.FxRoot = global.FxFull;'}};",
    "const first=api.previewCut(root,box);",
    "box['content/player-shell/full/fx-full.js']={dirty:true,text:'global.FxFull = 1;'};",
    "const both=api.previewCut(root,box);",
    "let foreign=false;try{api.previewCut(root+'/unknown',box)}catch(e){foreign=true;}",
    "console.log(JSON.stringify([first.ok,first.summary.maxScc,both.ok,both.summary.maxScc,foreign]));"
  ].join('\n'));
  pass('58192 dependency-cycle-growth 写盘前只改一处成环必须拒绝，组合换文解环，拒绝串仓且现网仍是原图',
    JSON.stringify(scenario)==='[false,2,true,0,true]' && JSON.stringify(runJson(pos,'scripts/tenonrail-dep-graph.cjs'))===JSON.stringify(posJson));
  pass('负锁夹具真造出 SCC（sccCount=' + cycJson.sccCount + ' / maxScc=' + cycJson.maxScc + '）', cycJson.sccCount >= 1 && cycJson.maxScc === 2);
  pass('棘轮负锁：SCC 节点数超基线必须红', judge(cycJson, strictZero).violations.some(function (x) { return x.key === 'sccNodes'; }));
  pass('棘轮负锁：最大 SCC 超基线必须红', judge(cycJson, strictZero).violations.some(function (x) { return x.key === 'maxScc'; }));
  pass('棘轮负锁：跨域边超带宽必须红', (function () {
    /* 夹具的跨域边很小，直接拿它当基线会在带宽内。用「现读 +6」造真超限（+6 > 带宽 5）。 */
    const cur = posJson.crossDomainEdges || 0;
    return judge(Object.assign({}, posJson, { crossDomainEdges: cur + 6 }),
      Object.assign({}, strictZero, { crossDomainEdges: cur }))
      .violations.some(function (x) { return x.key === 'crossDomainEdges'; });
  })());
  pass('sccCount 只报告不判（拆分进步不红）', judge({ sccCount: 99 }, strictZero).violations.every(function (x) { return x.key !== 'sccCount'; }));

  /* ——— B-09 写者口径三条（②经典脚本 / ③按需加载清单 / 注释不算读点）——— */
  const wr = fixtureWriters();
  try {
    const wrJ = runJson(wr, 'scripts/tenonrail-dep-graph.cjs');
    const wrE = runJson(wr, 'scripts/tenonrail-dep-graph.cjs', ['--edges-full']);
    const counted = wrE.filter(function (e) { return e.counted; });
    const classA = counted.filter(function (e) { return e.symbol === 'FxClassicA'; });
    const readerSrc = fs.readFileSync(path.join(wr, 'content', 'js', 'reader.js'), 'utf8');
    pass('B09-W1 ②经典脚本顶层 var 落成全局写者（classic-a → reader 恰好一条）',
      classA.length === 1 && classA[0].writer === 'content/js/classic-a.js'
      && classA[0].reader === 'content/js/reader.js',
      '实得 ' + classA.map(function (e) { return e.writer + '→' + e.reader; }).join(' '));
    pass('B09-W2 整行注释不是读点（comment-only.js 只在注释里写 global.FxClassicA）'
      + '：夹具确实写着这个名字（防空洞用例）',
      readerSrc.indexOf('global.FxClassicB') >= 0
      && wrE.every(function (e) { return e.reader !== 'content/js/comment-only.js'; }));
    pass('B09-W3 IIFE 体内不缩进的顶层声明不算写者（iife-b.js 复刻 message-utils.js:111 形态）'
      + '：reader.js 真读 FxClassicB 却拿不到边，正是因为没人「写」它',
      readerSrc.indexOf('global.FxClassicB') >= 0
      && wrE.every(function (e) { return e.symbol !== 'FxClassicB'; }));
    pass('B09-W4 ③清单声明的全局名成 def 边（island → host，两条宿主都算）',
      counted.filter(function (e) { return e.symbol === 'FxIsland'; }).length === 2);
    pass('B09-W5 清单里的路径常量能解（const-host 用 SRC_X 指向同一件，别只认字面量）'
      + '：按需加载行 ' + wrE.filter(function (e) { return e.kind === 'script'; }).length
      + ' 条 / 计数器 ' + wrJ.scriptEdges + '（应各 3：host、const-host、dead-host）',
      wrJ.scriptEdges === 3
      && wrE.filter(function (e) { return e.kind === 'script'; }).length === 3
      && wrE.some(function (e) { return e.kind === 'script' && e.reader === 'content/js/const-host.js'; }));
    pass('B09-W6 承诺不兑现只留按需加载边、不造 def 边（ghost.js 没定义 FxGhost）'
      + '：manifestUnbacked=' + (wrJ.manifestUnbacked || []).length,
      (wrJ.manifestUnbacked || []).length === 1
      && String(wrJ.manifestUnbacked[0]).indexOf('FxGhost') >= 0
      && wrE.every(function (e) { return e.symbol !== 'FxGhost'; })
      && wrE.some(function (e) { return e.kind === 'script' && e.writer === 'content/js/ghost.js'; }));
    pass('B09-W7 尺子不吃按需加载边：counted 行数 = edges + patchEdges（script 行 counted=false）',
      counted.length === wrJ.edges + wrJ.patchEdges && wrJ.scriptEdges > 0);
  } finally {
    fs.rmSync(wr, { recursive: true, force: true });
  }

  /* 真实仓库三读：假阴性必须消、清单必须解析到位、承诺必须全兑现 */
  const abImp = runJson(repoRoot(), 'scripts/tenonrail-dep-graph.cjs', ['--impact=content/js/vue-islands/about-island.js']);
  pass('B09-R1 about-island 不再假阴性（readers=' + abImp.readers + '，改前恒 0）且真读者是 about-host',
    abImp.readers >= 1
    && abImp.edges.some(function (e) { return e.reader === 'content/js/vue-islands/about-host.js'
      && (e.symbols || []).indexOf('SdyVueAbout') >= 0; }));
  pass('B09-R2 按需加载边全仓 ' + real.scriptEdges + ' 条（23 个宿主 × 2 ＋登录过场 1；少一半就是只认了字面量）',
    real.scriptEdges === 47);
  pass('B09-R3 全仓清单承诺全兑现（manifestUnbacked=' + (real.manifestUnbacked || []).length + '）',
    (real.manifestUnbacked || []).length === 0);
  /* ②在真实仓库上的读数：vue-runtime.js 是版本清单直载的经典脚本，顶层 var Vue= 会落成 window.Vue；
     22 个 global.Vue 读点因此成边。删掉 ② 这一条就红——前 21 条边全悬空，岛件挂不上。 */
  const vueImp = runJson(repoRoot(), 'scripts/tenonrail-dep-graph.cjs', ['--impact=content/js/vue-islands/vue-runtime.js']);
  pass('B09-R4 vue-runtime 的 Vue 边在图上（readers=' + vueImp.readers + '，补 ② 之前恒 0）'
    + '且符号全是 Vue（不许混进别的名字充数）',
    vueImp.readers >= 20
    && vueImp.edges.every(function (e) { return (e.symbols || []).indexOf('Vue') >= 0; }));

  /* ——— B-09 同族件「落刀态自动带」：四环链，断一环就退回「清单里有、跑不到」——— */
  const pfSrc = readRepo('scripts/tenonrail-knife-postflight.cjs');
  const pf = require('../../scripts/tenonrail-knife-postflight.cjs');
  const fam = pf.FAMILY || [];
  pass('B09-F1 同族名单现读六把（' + fam.join('、') + '）', Array.isArray(fam) && fam.length === 6);
  pass('B09-F2 名单→执行：runFamily 拿同一份常量逐把 runExact',
    /function runFamily\(\)/.test(pfSrc) && /FAMILY\.forEach\(function \(name\) \{ rows\.push\(runExact\(name\)\); \}\)/.test(pfSrc));
  pass('B09-F3 执行→判红：六把全 0 才空串，任一把非 0 即点名',
    pf.familyFailFrom(fam.map(function (n) { return { name: n, status: 0, ms: 1 }; })) === ''
    && pf.familyFailFrom(fam.map(function (n, i) { return { name: n, status: i === 5 ? 1 : 0, ms: 1 }; })).indexOf(fam[5]) >= 0);
  pass('B09-F4 少带一把也红（行数与名单不等即 fail，防静默跳过）',
    pf.familyFailFrom([{ name: fam[0], status: 0, ms: 1 }]).indexOf('落刀态同族未过') >= 0);
  pass('B09-F5 fail→退出码 2（同族红不是 1 号软红）', pf.exitCode({ familyFail: 'x' }) === 2);
  pass('B09-F6 main 判红前先跑同族（runFamily 的调用位在 judge 之前，没有旁路）',
    (function () {
      const a = pfSrc.indexOf('const rows = runFamily();');
      const b = pfSrc.indexOf('const fails = judge(f);');
      return a >= 0 && b > a;
    })());

  /* 2026-11-25：run.cjs 的注册形态被改成 `spec('./local/x.cjs')`（另一窗收口），
     断言跟着注册口径走，两种形态都认，不许因为写法变了就判「没注册」。 */
  pass('套件已在 regression/run.cjs 注册',
    /require\('\.\/local\/dep-graph\.cjs'\)/.test(runSrc)
    || /spec\('\.\/local\/dep-graph\.cjs'\)/.test(runSrc));
  const bridgeSrc = readRepo('content/js/native/native-player-bridge.js');
  const appSrc = readRepo('content/js/tenonrailNativeApp.js');
  const CONTRACT_READS = ['SdyNativeConfig', 'SdyNativeApk', 'SdyNativeBootstrap', 'TenonRailCrashLog'];
  pass('路 A 结构锁：契约所需四个全局名桥件早已是读方（零新边前提）',
    CONTRACT_READS.every(function (s) { return bridgeSrc.indexOf('global.' + s) >= 0; }));
  pass('路 A 不另立契约件：tenonrailShellContract.js 不在盘且全文无 global.SdyShellContract 写点',
    !fs.existsSync(path.join(repoRoot(), 'content', 'js', 'native', 'tenonrailShellContract.js'))
    && !/(?:global|window)\.SdyShellContract\s*=/.test(bridgeSrc + appSrc)
    && appSrc.indexOf('global.SdyNativePlayerBridge.bindAfterShell();') >= 0);
  pass('L2 禁 第二个契约全局名（件内私有量才是零边的形状）', !/\.SdyShellContract\s*=/.test(bridgeSrc + appSrc));
  const ratchetSrc = readRepo('scripts/lib/dep-ratchet.cjs');
  pass('L2 禁 棘轮比较被改成 <（现读 now <= b）', !/now < b/.test(ratchetSrc));
  pass('L2 禁 上限写成常量等值（反棘轮形：crossDomainEdges === 数字）',
    !/crossDomainEdges\s*===\s*\d/.test(ratchetSrc + readRepo('regression/local/dep-graph.cjs')
      + readRepo('regression/local/domain-intra-cycle.cjs') + readRepo('regression/local/scc-baseline-exception.cjs')));

  /* PLANNED-BASELINE-RISE（11-03）：「预抬基线」申报格 ↔ 实物 的三形判定。夹具全在本件内跑，不新建套件、不跑 --add。 */
  function plannedBase(rec) {
    const b = JSON.parse(JSON.stringify(base));
    b.planned = rec ? [rec] : [];
    return b;
  }
  function withCross(n) {
    // 单格申报的其他四格固定为基准。现场读数仍由前面的真实五格断言逐项核对。
    const s = Object.fromEntries(require('../../scripts/lib/dep-ratchet.cjs').KEYS.map(k=>[k,base[k]]));
    s.crossDomainEdges = n;
    return s;
  }
  /* 2026-11-22 防红：申请值随现网基线自算，不再写死 1481/1484。
     基线改了，这条用例跟着走；不改就是「基线一变、用例静默红」那类。 */
  const B = base.crossDomainEdges;
  const GOOD_REC = { key: 'crossDomainEdges', knife: 'fixture-rise', owner: '主窗', reviewBy: '2099-01-01', revokeWhen: '回到 ' + B + ' 即撤本条', value: B + 2 };
  const baseFree = Object.assign({}, base);
  delete baseFree.planned;
  pass('形① 申报＝实物 ⇒ 预授权放行（这一格不再撞红）', judge(withCross(B + 2), plannedBase(GOOD_REC)).ok === true);
  const excess=Object.assign(withCross(B+2),{sccNodes:base.sccNodes+2,maxScc:base.maxScc+2});
  const coverage=judge(excess, plannedBase(GOOD_REC));
  pass('dependency-approval-isolation 单项预授权不能豁免另一格超带宽',
    !coverage.ok && ['sccNodes','maxScc'].every(key=>coverage.violations.some(v=>v.key===key))
      && !coverage.violations.some(v=>v.key==='crossDomainEdges'));
  /* 带宽生效后（2026-11-20h），「涨 1 就红」改成「超带宽才红」：
     这里用 +6（> 带宽 5）造真超限，仍然锁住「未申报的涨」这一枝。 */
  pass('形② 未申报的涨超带宽 ⇒ 红（今日形状不许被本刀改掉）', judge(withCross(B + 6), baseFree).violations.some(function (x) {
    return x.key === 'crossDomainEdges' && /未申报的涨/.test(x.reason);
  }));
  pass('形③a 少报一格 ⇒ 申报与实物不符并点名差值（申报 ' + (B + 2) + '、实物 ' + (B + 1) + '）', judge(withCross(B + 1), plannedBase(GOOD_REC)).violations.some(function (x) {
    return x.key === 'crossDomainEdges' && /差 -1/.test(x.reason);
  }));
  pass('形③b 多涨一格 ⇒ 申报与实物不符并点名差值（申报 ' + (B + 2) + '、实物 ' + (B + 3) + '）', judge(withCross(B + 3), plannedBase(GOOD_REC)).violations.some(function (x) {
    return x.key === 'crossDomainEdges' && /差 \+1/.test(x.reason);
  }));
  pass('回收与到期：预授权过期（reviewBy 已过）⇒ 退回未申报形状并红', judge(withCross(B + 2), plannedBase({
    key: 'crossDomainEdges', knife: 'fixture-rise', owner: '主窗', reviewBy: '2020-01-01', revokeWhen: '回到 ' + B + ' 即撤', value: B + 2
  })).violations.some(function (x) { return x.key === 'crossDomainEdges' && /已过期/.test(x.reason); }));
  pass('例外要有牙齿：预授权缺 owner／缺 revokeWhen／缺 knife／缺 reviewBy 各自即红', ['owner', 'revokeWhen', 'knife', 'reviewBy'].every(function (field) {
    const rec = Object.assign({}, GOOD_REC);
    delete rec[field];
    return judge(withCross(B + 2), plannedBase(rec)).violations.some(function (x) {
      return /预授权不合格/.test(x.reason) && x.reason.indexOf(field) >= 0;
    });
  }));
  pass('planned 空数组＝与不写该键同判（本刀不给今日新增一枚红）',
    judge(real, plannedBase(null)).ok === judge(real, baseFree).ok && judge(real, plannedBase(null)).violations.length === judge(real, baseFree).violations.length);
  pass('L2 禁 预授权枝写成无条件放行（申报了就 return 绿）', !/if \(rec\) \{?\s*return;/.test(ratchetSrc) && ratchetSrc.indexOf('v !== rec.value') >= 0);
  pass('L2 禁 删掉过期与未申报两枝（尺子只加不减，且申报面必须走 plannedRecords／plannedFieldFails 两闸）', /exp < now/.test(ratchetSrc) && /已过期/.test(ratchetSrc) && /未申报的涨/.test(ratchetSrc) && /function plannedRecords\(/.test(ratchetSrc) && /function plannedFieldFails\(/.test(ratchetSrc));
  pass('基线写入器 --write 也保留 planned 申报面（一次重算不许抹掉主窗的批准）',
    /planned:\s*prev\s*&&\s*Array\.isArray\(prev\.planned\)/.test(baseSrc) && baseSrc.indexOf('prev.planned') >= 0);
  pass('L2 禁 写入器把 raiseLog 写成最后一格（那正是 planned 被丢的形状）', !/raiseLog:[^\n]*\n\s*\};/.test(baseSrc));
  return { ok: ok, lines: lines };
}

const LINE_OF_CASE='字符偏移取从一开始的行号，包括换行前一字、下一行起点和末行';
module.exports = { name: 'local/dep-graph', run,
  localRepairScope:{path:'scripts/tenonrail-dep-graph.cjs',function:'lineOf',assertion:LINE_OF_CASE,variables:['lo','hi','index'],
    contract:'Convert a character offset to a one-based source line number; the binary search leaves lo at its zero-based array index.'} };
if (require.main === module) {
  run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
}

'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const { versionJsText, versionJsList, versionJsIndex } = require('../lib/version-js.cjs');
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const q = require('../../scripts/lib/tenonrail-quality-metrics.cjs');

/* OTA-OSS-PEEL（2026-11-02）：从 regression/local/ota-oss.cjs 整段剪进零件件的那十条断言名（写稿时现读取的，逐字同形） */
const MOVED_TITLES = [
  '引用集读数在盘且未过期（过期＝拿旧账当判据）',
  '两份线上清单同一修订号也被 stable 用着（retarget 未生效已登记）',
  '现网键形干跑：被引用的修订号一个都不进删除名单',
  '真删路径也只删未引用修订',
  '引用集不全＝一个都不删（unknown 拒删）',
  '!/ 上传函数里不许再出现删除动作',
  '!/ 无条件剪枝那颗不许接回来',
  '!/ 剪枝命令行默认不许是真删',
  '剪枝接在校验之后（三条流水都接上）',
  'stable retarget 那颗不许被顺手删（本刀不改 PHP，只登记）'
];

function assertionCount(src) {
  return (String(src || '').match(/\bpass\(/g) || []).length;
}

/* 一条判据名在两份件合起来数里只许出现一次：零件件 1 次、主件 0 次＝剪干净 */
function occOnce(hay, title) {
  const all = String(hay || '');
  let n = 0;
  let i = all.indexOf(title);
  while (i >= 0) {
    n += 1;
    i = all.indexOf(title, i + 1);
  }
  return n === 1;
}

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const plan = read('docs/鲁班锁-质检被拦处理实施方案.md');
  pass('plan has standard mark', /对照标准：docs\/鲁班锁-实施方案标准规范.md/.test(plan));
  pass('empty pack copy', /为过行数闸并行走位/.test(plan));
  pass('empty move copy', /把函数改名空转不算拆除/.test(plan));
  pass('empty peel copy', /上帝类本轮只剪一块/.test(plan));
  pass('Q-PEEL in rule', /Q-PEEL/.test(read('.cursor/rules/tenonrail-code-quality.mdc')));
  pass('pre-deploy forbids pack', /并行走位/.test(read('.cursor/rules/pre-deploy-qa.mdc')));
  pass('standard §7 pack', /并行走位/.test(read('docs/鲁班锁-实施方案标准规范.md')));
  const metrics = read('scripts/lib/tenonrail-quality-metrics.cjs');
  const scan = read('scripts/tenonrail-quality-scan.cjs');
  pass('packedHits exported', /function packedHits/.test(metrics) && /packedHits,/.test(metrics));
  pass('scan calls packedHits', /packedHits\(/.test(scan) && /为过行数闸并行走位/.test(scan));
  const packHits = q.packedHits('            }); env.foo();\n');
  pass('packedHits catches stmt-pack', packHits.indexOf('stmt-pack:1') >= 0);
  const clean = q.packedHits('            });\n            env.foo();\n');
  pass('packedHits allows newline', clean.length === 0);
  const modHits = q.packedHits("            { mod: 'A' }, { mod: 'B' },\n");
  pass('packedHits catches mod-pack', modHits.indexOf('mod-pack:1') >= 0);
  const tagHits = q.packedHits('<option value="0">不保留</option><option value="1">1天</option>\n');
  pass('packedHits catches tag-pack', tagHits.indexOf('tag-pack:1') >= 0);
  const joined = q.squeezeHits('foo();\nbar();\n', 'foo(); bar();\n', 'a.js');
  pass('squeeze catches stmt-join', joined.indexOf('stmt-join:1') >= 0);
  const blanks = q.squeezeHits('a();\n\nb();\n', 'a();\nb();\n', 'a.js');
  pass('squeeze catches blank-drop', blanks.indexOf('blank-drop') >= 0);
  const ws = q.squeezeHits('foo();\nbar();\n', 'foo();bar();\n', 'a.js');
  pass('squeeze catches ws-join', ws.indexOf('ws-join') >= 0);
  const kept = q.squeezeHits('foo();\nbar();\n', 'foo();\nbar();\n', 'a.js');
  pass('squeeze allows untouched lines', kept.length === 0);
  const grown = q.squeezeHits('foo();\n', 'foo();\nbar();\n', 'a.js');
  pass('squeeze ignores line growth', grown.length === 0);
  pass('peel gate names squeeze', /squeezeHits/.test(read('scripts/tenonrail-peel-gate.cjs')) && /硬压行数/.test(read('scripts/tenonrail-peel-gate.cjs')));
  pass('scan names squeeze', /squeezeHits/.test(read('scripts/tenonrail-quality-scan.cjs')));
  pass('Q-PEEL names tag squeeze and fake shrink', /tag-pack/.test(read('.cursor/rules/tenonrail-code-quality.mdc')) && /假瘦/.test(read('.cursor/rules/tenonrail-code-quality.mdc')));
  pass('Q-ADD peels before the deploy gate', /发版闸只兜底/.test(read('.cursor/rules/tenonrail-code-quality.mdc')) && /先剪成零件再写行为/.test(read('.cursor/rules/tenonrail-code-quality.mdc')));
  pass(
    'knife C peeled one action duty',
    /刀 A–C 已开/.test(plan)
      && /function bindNativePlayerUiClosed/.test(read('content/js/nativePlayerClose.js'))
      && /function handleNativePlayerAction/.test(read('content/js/nativePlayerCloseAction.js'))
      && /TenonRailNativePlayerCloseAction/.test(read('content/js/nativePlayerAttach.js'))
      && /js\/nativePlayerCloseAction\.js/.test(versionJsText())
      && /handleNativePlayerAction/.test(read('content/js/tenonrailNativeCloseBind.js'))
  );
  pass('visual pair', /qa-gate-peel/.test(read('regression/local/visual-same-spec.json')));
  pass('run.cjs hung', /qa-gate-peel/.test(read('regression/run.cjs')));
  // The source-quality gate has moved to preflight. Only an actual quality
  // failure should point to the extraction rules, never a shell or upload error.
  const orch=require('../../scripts/deploy-orchestrator.cjs');
  const qualityHint=(id,text)=>{
    const messages=[];
    const red=orch.redFromStepError(id,'node exited with code 1',{causeLines:[text]});
    orch.logStepFailure({chainReds:[red],log:line=>messages.push(line)},id);
    return messages.join('\n');
  };
  const guide='docs/鲁班锁-质检被拦处理实施方案.md';
  const quality='[preflight] ! 源码侧红线（质量棘轮）：本轮源树质量棘轮红，拒起发版';
  pass('orchestrator points actual quality failures to the peel spec',
    qualityHint('preflight',quality).includes(guide)
    && !qualityHint('qa_local','[FAIL] 普通套件红').includes(guide)
    && !qualityHint('preflight','[preflight] ! 壳号：冻结提交无法解析壳号').includes(guide)
    && !qualityHint('upload_fast',quality).includes(guide));
  pass('boot points peel spec', /质检被拦处理实施方案/.test(read('scripts/tenonrail-agent-boot.cjs')));
  pass('plan-gate --text points peel spec', /质检被拦处理实施方案/.test(read('scripts/tenonrail-plan-gate.cjs')));
  pass('plan-gate.mdc points peel spec', /质检被拦处理实施方案/.test(read('.cursor/rules/plan-gate.mdc')));
  pass('deploy-after points peel spec', /质检被拦处理实施方案/.test(read('.cursor/rules/deploy-after-changes.mdc')));
  pass('scan fail points peel spec', /质检被拦处理实施方案/.test(scan));
  pass('never-repeat points peel spec', /质检被拦处理实施方案/.test(read('.cursor/rules/never-repeat-ota-pits.mdc')));
  pass('pre-deploy points peel spec', /质检被拦处理实施方案/.test(read('.cursor/rules/pre-deploy-qa.mdc')));

  /* OTA-OSS-PEEL：剪块两侧读数——主件只留一行调用，十条判据全在零件件，一条不重复也不缺席 */
  const otaMain = read('regression/local/ota-oss.cjs');
  const otaPart = read('regression/lib/ota-oss-prune.cjs');
  const otaTally = String(assertionCount(otaMain) + assertionCount(otaPart));
  pass('剪走的职责真搬进零件件（只从主件删掉＝另一种过闸走位，必红）', otaPart.indexOf('function runPruneFamily(') >= 0);
  pass('主件只留一行调用（调用点字面在位，判定不出现第二家）', otaMain.indexOf("require('../lib/ota-oss-prune.cjs').runPruneFamily(pruneCtx)") >= 0);
  pass('!/ 挤行过闸的现网字面不许回潮（两条语句写回同一行＝并行走位）', !/gone\.push\(k\); \}\); return Promise/.test(otaMain + otaPart));
  pass('!/ 断言只搬不删：两份件合起来数少于搬前 88 条即红（删断言换体积）', !/^(?:[0-9]|[1-7][0-9]|8[0-7])$/.test(otaTally));
  pass('搬走的十条断言名逐条只在两份件里出现一次（两边都留＝没剪净，一条都没有＝删断言）', MOVED_TITLES.every(function (t) {
    return occOnce(otaMain + otaPart, t);
  }));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/qa-gate-peel', run };

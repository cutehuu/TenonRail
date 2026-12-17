'use strict';
/* 磨刀三件·方案模板自动填充：影响面/契约涉及面/套件锚——判据必须对坏输入报红，不许空转 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');
const I = require('../../scripts/lib/tenonrail-plan-impact.cjs');

function write(root, rel, body) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, body);
  return abs;
}

function mkFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-impact-'));
  write(root, 'content/alpha/a.js', "'use strict';\nglobal.SdyAlpha = { x: 1 };\n");
  write(root, 'content/beta/b.js', "'use strict';\nfunction use(){ return global.SdyAlpha.x; }\n");
  write(root, 'regression/domains/path-map.json', JSON.stringify({
    domains: [
      { id: 'alpha', paths: ['content/alpha/'] },
      { id: 'beta', paths: ['content/beta/'] }
    ]
  }, null, 2));
  write(root, 'regression/domains/beta/contracts.json', JSON.stringify({
    'content/beta/b.js': { probes: ['SdyAlpha'] }
  }, null, 2));
  write(root, 'regression/local/fix-alpha.cjs', "'use strict';\nconst F = 'content/alpha/a.js';\nmodule.exports = F;\n");
  write(root, 'regression/run.cjs', "require('./local/fix-alpha.cjs');\n");
  return root;
}

function rm(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* 临时目录 */ }
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const root = repoRoot();
  const cliSrc = fs.readFileSync(path.join(root, 'scripts', 'tenonrail-plan-impact.cjs'), 'utf8');
  const libSrc = fs.readFileSync(path.join(root, 'scripts', 'lib', 'tenonrail-plan-impact.cjs'), 'utf8');
  const reg = fs.readFileSync(path.join(root, 'regression', 'run.cjs'), 'utf8');

  /* P 产品件解析 */
  const md = [
    '## 本刀产品文件清单',
    '',
    '本刀产品文件清单：content/a.js、content/b/c.js, content/d.js',
    ''
  ].join('\n');
  const files = I.parseProductFiles(md);
  pass('P1 产品件按顿号/逗号/空白切出裸路径', files.length === 3
    && files[0] === 'content/a.js' && files[1] === 'content/b/c.js' && files[2] === 'content/d.js');
  pass('P1b 带括号注释的项读不到（防把说明当路径）',
    I.parseProductFiles('本刀产品文件清单：content/a.js（注释）、content/b.js').length === 1);
  pass('P2 反引号包路径读不到（§4.2-629）', I.parseProductFiles('本刀产品文件清单：`content/a.js`').length === 0);
  pass('P3 无清单行返回空', I.parseProductFiles('无此行').length === 0);
  pass('P4 重复路径去重', I.parseProductFiles('本刀产品文件清单：content/a.js、content/a.js').length === 1);

  /* G 依赖图边方向 */
  const fix = mkFixture();
  try {
    const graph = I.scanGlobals(fix);
    pass('G1 全仓扫出两条文件一条边', graph.files.length === 2 && graph.edges === 1);
    pass('G2 方向正确：写者 alpha → 读者 beta', (graph.outEdges['content/alpha/a.js'] || []).length === 1
      && graph.outEdges['content/alpha/a.js'][0].to === 'content/beta/b.js'
      && (graph.inEdges['content/beta/b.js'] || [])[0].from === 'content/alpha/a.js');
    const domainOf = I.loadDomains(fix);
    const rows = I.impact(['content/alpha/a.js', 'content/beta/b.js'], graph, domainOf);
    pass('G3 下游是读者且标跨域', rows[0].downstream.length === 1 && rows[0].downstream[0].cross === true
      && rows[0].downstream[0].symbol === 'SdyAlpha');
    pass('G4 上游是写者且标跨域', rows[1].upstream.length === 1 && rows[1].upstream[0].cross === true);
    pass('G5 不在图内的件标 inGraph=false', I.impact(['content/nothere.js'], graph, domainOf)[0].inGraph === false);

    /* C 契约涉及面 */
    const c = I.contractTouch(['content/beta/b.js', 'mobile/android/app/build.gradle', 'includes/tenonrail_app_version.php'], domainOf, fix);
    pass('C1 域契约存在并按键命中', c[0].contracts.exists === true && c[0].contracts.hits.indexOf('content/beta/b.js') >= 0);
    pass('C2 契约壳判 build.gradle', c[1].shells.length === 1 && /App 壳/.test(c[1].shells[0]));
    pass('C3 契约壳判 api 版本常量', c[2].shells.length === 1 && /api 版本/.test(c[2].shells[0]));
    pass('C4 普通 js 不误判契约壳', c[0].shells.length === 0);

    /* A 套件锚 */
    const anchors = I.suiteAnchors(['content/alpha/a.js', 'content/none.js'], fix);
    pass('A1 抓到引用套件并判已注册', anchors[0].refs.length === 1 && anchors[0].refs[0].suite === 'regression/local/fix-alpha.cjs'
      && anchors[0].refs[0].registered === true);
    pass('A2 无引用件报空（需新套件）', anchors[1].refs.length === 0);

    /* T 写回方案：幂等、标记唯一、原文不丢 */
    const plan0 = '# 方案\n\n正文一行\n';
    const block = I.render({
      files: ['content/alpha/a.js'],
      graph: { files: graph.files.length, edges: graph.edges },
      impact: I.impact(['content/alpha/a.js'], graph, domainOf),
      contracts: I.contractTouch(['content/alpha/a.js'], domainOf, fix),
      anchors: I.suiteAnchors(['content/alpha/a.js'], fix)
    });
    const once = I.applyToPlan(plan0, block);
    const twice = I.applyToPlan(once, block);
    pass('T1 写回保留原文并加标记', once.indexOf('正文一行') >= 0 && once.indexOf(I.BEGIN) >= 0 && once.indexOf(I.END) > once.indexOf(I.BEGIN));
    pass('T2 二次写回是替换不是追加（标记仍各一次）',
      (twice.match(/impact:begin/g) || []).length === 1 && (twice.match(/impact:end/g) || []).length === 1
      && twice.indexOf('正文一行') >= 0);
    const badMd = '## 有 begin 没有 end\n' + I.BEGIN + '\n旧块\n';
    const repaired = I.applyToPlan(badMd, block);
    pass('T3 只有半截标记时不吞原文（追加新块）', repaired.indexOf('旧块') >= 0
      && (repaired.match(/impact:begin/g) || []).length === 2);
  } finally {
    rm(fix);
  }

  /* R 真实仓库：与 dep-graph 读数同源 + shell 挂口在位 */
  const raw = execFileSync(process.execPath, [path.join(root, 'scripts', 'tenonrail-dep-graph.cjs'), '--json'], { cwd: root, encoding: 'utf8' });
  const dep = JSON.parse(raw);
  const real = I.scanGlobals(root);
  // scanGlobals 数的是「全部符号边」（含补丁边）；工具把它拆成 edges（结构化）+ patchEdges。
  // 对账式必须是 edges + patchEdges——直接比 edges 会把 B2 的正确拆分误判成算法漂移，
  // 而这条断言真正要守的是「两套算法没漂」，加法式同样守得住。
  pass('R1 依赖图边数与 CLI 同名工具一致（edges + patchEdges，防两套算法漂移）',
    real.edges === dep.edges + dep.patchEdges && real.files.length === dep.files);
  const shell = execFileSync(process.execPath, [path.join(root, 'scripts', 'tenonrail-plan-gate.cjs'), '--shell'], {
    cwd: root, encoding: 'utf8', env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' })
  });
  pass('R2 --shell 出影响面清单节并点名自动填充工具',
    /^## 影响面清单$/m.test(shell) && /tenonrail-plan-impact\.cjs --plan=<方案> --apply/.test(shell));
  pass('R3 本套件已注册进 run.cjs', reg.indexOf("require('./local/plan-impact.cjs')") >= 0);

  /* 反锁：工具只读语义 */
  pass('L1 不带 --apply 不得删/移仓库件', !/fs\.rmSync|fs\.unlinkSync|fs\.renameSync/.test(cliSrc));
  pass('L2 读失败不得空 catch 吞掉后 exit 0', !/catch\s*\([^)]*\)\s*\{\s*\}/.test(cliSrc)
    && /process\.exit\(2\)/.test(cliSrc));
  pass('L3 库不得写盘（写盘只许在 CLI 的 --apply 枝）', !/writeFileSync/.test(libSrc));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/plan-impact', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}

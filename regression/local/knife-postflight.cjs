'use strict';
/* 防：!/evidence=check3/（evidence 必须独立一行）；防：!/manual:stale-gate-n2-batch2-3/；防：!/evidence=/；防：!/timeout:\s*(?:180|300)000/；防：!/spawnSync\('git', \['config'/（收尾器不许自动改 git 配置，复位由人执行）；防：!/core\.autocrlf', 'true'\]/（同上：不得把 true 写回配置） */
/* 取数面：regression/local/knife-postflight.cjs 现读 scripts/tenonrail-knife-postflight.cjs 正文，并在独立临时仓里反跑行尾闸（绝不动本仓 .git/config） */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const os = require('os');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const countLib = require('../../scripts/lib/tenonrail-suite-count-lib.cjs');
const tool = require('../../scripts/tenonrail-knife-postflight.cjs');

const H = 'a'.repeat(40);
const E = tool.EXPECT;
function good() {
  return {
    planRel: 'docs/wip/x.md',
    lockFails: [],
    evidenceOk: true,
    head: H,
    sub: { total: E.total, incloud: E.incloud, localOnly: E.localOnly, stale: false },
    clean: { head: H, total: E.incloud, fail: [] },
    handoverOk: true
  };
}
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }
  const g = good();
  function exitOf(obj) {
    if (typeof tool.exitCode !== 'function') return -1;
    return tool.exitCode(obj);
  }
  function familyOf(rows) {
    if (typeof tool.familyFailFrom !== 'function') return null;
    return tool.familyFailFrom(rows);
  }
  pass('K1 五件套全绿', tool.judge(g).length === 0);
  pass('K2 缺 gap3/check3 红', tool.judge(Object.assign({}, g, { lockFails: ['缺 gap3 锁件'] })).length > 0);
  const lock = tool.formatLock('docs/wip/x.md', H, 'check3', 'check3 exit=0 suites=8');
  pass('K3 evidence 独立一行', /^evidence=check3 exit=0 suites=8$/m.test(lock));
  pass('K4 evidence 缺失红', tool.judge(Object.assign({}, g, { evidenceOk: false })).length > 0);
  pass('K5 计数不自洽红', tool.judge(Object.assign({}, g, { sub: { total: E.total + 1, incloud: E.incloud, localOnly: E.localOnly, stale: false } })).length > 0);
  pass('K6 A11 例外红', tool.judge(Object.assign({}, g, { sub: Object.assign({}, g.sub, { stale: true }) })).length > 0);
  pass('K7 clean 过期红', tool.judge(Object.assign({}, g, { clean: { head: 'b'.repeat(40), total: E.incloud, fail: [] } })).length > 0);
  pass('K8 clean 失败红', tool.judge(Object.assign({}, g, { clean: { head: H, total: E.incloud, fail: ['x'] } })).length > 0);
  pass('K9 handover 下线不挡收尾', tool.judge(Object.assign({}, g, { handoverOk: false })).length === 0);
  const runSrc = read('regression/run.cjs');
  const regAt = runSrc.indexOf("require('./local/knife-postflight.cjs'),");
  pass('K10 点名套件已注册', regAt >= 0);
  pass('K10b 注册行在 require 块内（不落文件尾）', regAt > runSrc.indexOf("require('./local/api-route-boot.cjs'),") && regAt < runSrc.indexOf('main().catch('));
  pass('K10c main().catch 之后无 require 行', !/^ {4}require\('\.\/local\//m.test(runSrc.slice(runSrc.indexOf('main().catch('))));
  const sub = JSON.parse(read('regression/ci-subset.json'));
  /* 计数现读：不再与 E 比对（E 也是现读后就恒真），改判「登记齐、无孤儿、无幽灵」——
     这是硬编码数字给不了的判据（2026-11-16 五个新套件漏登，数字照样对得上）。 */
  pass('K11 计数自洽（现读 · 无孤儿无幽灵）', countLib.verify(path.join(__dirname, '..', '..')).ok);
  const src = read('scripts/tenonrail-knife-postflight.cjs');
  pass('L2 禁 收尾器短超时截断 clean', !/timeout:\s*(?:180|300)000/.test(src));
  pass('L2 禁 judge 直通返回空', !/function judge\(f\) \{\s*return \[\]/.test(src));
  pass('L2 禁 锁判据只靠 checkPlan', !/lockFails:\s*planRel\s*\?\s*kp\.checkPlan\(/.test(src));
  pass('L2 禁 evidence 判据被写死为真', !/evidenceOk:\s*true/.test(src));
  pass('L2 禁 收尾器自己写 git 配置', !/spawnSync\('git', \['config'/.test(src));
  pass('L2 禁 把 true 写回 autocrlf', !/core\.autocrlf', 'true'\]/.test(src));

  // 行尾提交前闸：正锁＋两把反锁（临时独立仓自证，绝不动本仓 .git/config）
  const fixRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-crlf-'));
  const repo = path.join(fixRoot, 'r');
  fs.mkdirSync(repo);
  function gf(args, enc) {
    return cp.spawnSync('git', args, { cwd: repo, encoding: enc === undefined ? 'utf8' : enc, maxBuffer: 32 * 1024 * 1024 });
  }
  // 闸件缺失时给形状不齐的空读数：让新断言干净转红，而不是抛（抛会遮住是哪一条缺）
  function stateOf(root) {
    if (typeof tool.crlfState !== 'function') {
      return { autocrlf: '(闸未落)', stagedChecked: -1, crBlobs: [], resetCmd: '', renormCmd: '' };
    }
    return tool.crlfState(root);
  }
  function judgeWith(st) {
    return tool.judge(Object.assign({}, good(), { crlf: st }));
  }
  try {
    gf(['init', '-q', '.']);
    gf(['config', 'user.email', 'fix@tenonrail']);
    gf(['config', 'user.name', 'fix']);
    gf(['config', 'core.autocrlf', 'true']);
    fs.writeFileSync(path.join(repo, 'a.md'), 'line1\nline2\n');
    gf(['add', 'a.md']);
    gf(['commit', '-q', '-m', 'seed']);
    fs.writeFileSync(path.join(repo, 'b.md'), 'b1\nb2\n');
    gf(['add', 'b.md']);
    pass('K12 配置 true 且暂存无 CR ⇒ 行尾闸绿', (function () {
      const st = stateOf(repo);
      return st.autocrlf === 'true' && st.stagedChecked === 1 && st.crBlobs.length === 0 && judgeWith(st).length === 0;
    })());
    pass('K13 反锁：临时仓把 core.autocrlf 置 false 必红并给复位命令', (function () {
      gf(['config', 'core.autocrlf', 'false']);
      const st = stateOf(repo);
      const f = judgeWith(st);
      return st.autocrlf === 'false' && f.length === 1
        && f[0].indexOf('core.autocrlf 现读') >= 0
        && f[0].indexOf('git config core.autocrlf true') >= 0
        && /本工具不改配置/.test(f[0]);
    })());
    pass('K14 反锁：暂存 blob 带 CR 必红并点名该件', (function () {
      gf(['config', 'core.autocrlf', 'true']);
      fs.writeFileSync(path.join(repo, 'c.js'), 'var c = 1;\r\nvar d = 2;\r\n');
      gf(['-c', 'core.autocrlf=false', 'add', 'c.js']);
      const st = stateOf(repo);
      const f = judgeWith(st);
      return st.crBlobs.length === 1 && st.crBlobs[0] === 'c.js'
        && f.length === 1 && f[0].indexOf('暂存 blob 带 CR') >= 0 && f[0].indexOf('c.js') >= 0;
    })());
    pass('K14b 归一该件后即复绿（非恒红）', (function () {
      gf(['-c', 'core.autocrlf=true', 'add', '--renormalize', 'c.js']);
      const st = stateOf(repo);
      return st.stagedChecked === 2 && st.crBlobs.length === 0 && judgeWith(st).length === 0;
    })());
    pass('K15 取数用 blob 对象不吃工作区行尾', (function () {
      const one = gf(['show', ':c.js'], null).stdout || Buffer.alloc(0);
      const two = gf(['cat-file', 'blob', ':c.js'], null).stdout || Buffer.alloc(0);
      return /git.*cat-file/.test(src) && one.length === two.length;
    })());
    pass('K16 collect 已把行尾态并进判据', /crlf:\s*crlfState\(ROOT\)/.test(src) && /f\.crlf\.autocrlf !== 'true'/.test(src));
    pass('K17 配置红走 exit 2，业务红仍是 1', exitOf(Object.assign({}, good(), { crlf: { autocrlf: 'false', crBlobs: [] } })) === 2 && exitOf(Object.assign({}, good(), { lockFails: ['缺 gap3 锁件'] })) === 1);
    pass('K18 本仓配置未被本套件写过', String(gf(['config', '--global', '--get', 'core.autocrlf']).stdout || '').trim() !== 'false'
      && String(cp.spawnSync('git', ['config', '--get', 'core.autocrlf'], { cwd: repoRoot(), encoding: 'utf8' }).stdout || '').trim() === 'true');
    pass('K19 常驻口径已写命令级形状（AGENTS.md）', read('AGENTS.md').indexOf('-c core.autocrlf=false') >= 0
      && read('AGENTS.md').indexOf('git config core.autocrlf') >= 0);
    pass('K20 红串给的是复位命令不是自动执行', /resetCmd: RESET_CMD/.test(src) && /复位由人跑/.test(src));
  } finally {
    fs.rmSync(fixRoot, { recursive: true, force: true });
  }
  pass('K21 六把名字都在收尾器', ['dep-graph', 'scc-baseline-exception', 'domain-intra-cycle', 'n2-route-batch4-2', 'n2-route-batch4-2b', 'old-suite-freeze'].every(function (n) { return src.indexOf("'" + n + "'") >= 0; }) && src.indexOf('function runExact(') >= 0 && src.indexOf('function runFamily(') >= 0);
  pass('K22 同族失败点名', (function () {
    const s = familyOf([{ name: 'dep-graph', status: 1, ms: 10 }, { name: 'scc-baseline-exception', status: 0, ms: 1 }, { name: 'domain-intra-cycle', status: 0, ms: 1 }, { name: 'n2-route-batch4-2', status: 0, ms: 1 }, { name: 'n2-route-batch4-2b', status: 0, ms: 1 }, { name: 'old-suite-freeze', status: 0, ms: 1 }]);
    return !!s && s.indexOf('dep-graph') >= 0 && s.indexOf('status=1') >= 0;
  })());
  pass('K23 六行全 0 不记失败', familyOf([{ name: 'dep-graph', status: 0, ms: 1 }, { name: 'scc-baseline-exception', status: 0, ms: 1 }, { name: 'domain-intra-cycle', status: 0, ms: 1 }, { name: 'n2-route-batch4-2', status: 0, ms: 1 }, { name: 'n2-route-batch4-2b', status: 0, ms: 1 }, { name: 'old-suite-freeze', status: 0, ms: 1 }]) === '');
  pass('K24 不足六行即点名全部', (function () {
    const s = familyOf([]);
    return !!s && s.indexOf('dep-graph') >= 0 && s.indexOf('old-suite-freeze') >= 0;
  })());
  pass('K25 clean 失败点名并退 2', (function () {
    const bad = Object.assign({}, g, { clean: { head: H, total: E.incloud, fail: ['local/old-suite-freeze'] } });
    return tool.judge(bad).some(function (x) { return x.indexOf('local/old-suite-freeze') >= 0; }) && exitOf(bad) === 2;
  })());
  pass('K26 clean head 不符退 2', exitOf(Object.assign({}, g, { clean: { head: 'b'.repeat(40), total: E.incloud, fail: [] } })) === 2);
  pass('防：!/known-red/ 同族格不吃豁免', !/known-red/.test(src));
  pass('防：!/缺件即跳过/ 缺件不许跳过', !/缺件即跳过/.test(src));
  pass('防：旧三元 clean 红不再走这一行', !/autocrlf !== 'true' \? 2 : 1/.test(src));

  /* K27–K35＝PLANNED-BASELINE-RISE（11-03）：稿内「预抬基线」申报格 ↔ dep-baseline.json 落账 的对账面。
     夹具自带 base，不碰本仓真账；申报格缺失时必须一片空白（今日不带抬基线的刀一枚都不许新增红）。 */
  const HDR = tool.PLANNED_HEADER;
  const FENCE = String.fromCharCode(96, 96, 96);
  function planTableMD(header, row) {
    return '## 预抬基线\n' + header + '\n| --- | --- | --- | --- | --- | --- |\n' + row + '\n';
  }
  const GRANTED = {
    unmappedFiles: 0, crossDomainEdges: 1484, sccNodes: 380, maxScc: 378, multiWriterSymbols: 33,
    raiseLog: [],
    planned: [{ key: 'crossDomainEdges', value: 1486, owner: '主窗', knife: 'fixture-rise', reviewBy: '2099-01-01', revokeWhen: '回到 1484 即撤本条' }]
  };
  const GOOD_ROW = '| crossDomainEdges | 1484 | 1486 | 补齐既有全局入口的真实耦合 | 收敛刀回到 1484 即撤 | 主窗 2026-11-03 22:4x |';
  pass('K27 申报＝账 ⇒ 放行（正形零红）', tool.plannedFails(planTableMD(HDR, GOOD_ROW), GRANTED).length === 0);
  pass('K28 申报了而账上没有 ⇒ 红（批准未落账不许当已批）', tool.plannedFails(planTableMD(HDR, GOOD_ROW), Object.assign({}, GRANTED, { planned: [] }))
    .some(function (x) { return x.indexOf('批准未落账') >= 0; }));
  pass('K29 稿内旧值与基线现读漂移 ⇒ 红并点名两处', tool.plannedFails(planTableMD(HDR, GOOD_ROW.replace('| 1484 | 1486 |', '| 1480 | 1486 |')), GRANTED)
    .some(function (x) { return x.indexOf('旧值与基线现读漂移') >= 0 && x.indexOf('稿 1480') >= 0 && x.indexOf('账 1484') >= 0; }));
  pass('K30 表头逐字不符 ⇒ 红（校验器只认这一形）', tool.plannedFails(planTableMD('| 键 | 值 |', GOOD_ROW), GRANTED)
    .some(function (x) { return x.indexOf('表头逐字不符') >= 0; }));
  pass('K31 缺回收条件／缺批准时刻 ⇒ 各自即红',
    tool.plannedFails(planTableMD(HDR, '| crossDomainEdges | 1484 | 1486 | 理由 |  | 主窗 2026-11-03 |'), GRANTED).some(function (x) { return x.indexOf('缺回收条件') >= 0; })
    && tool.plannedFails(planTableMD(HDR, '| crossDomainEdges | 1484 | 1486 | 理由 | 回收 | 主窗 |'), GRANTED).some(function (x) { return x.indexOf('批准人＋批准时刻') >= 0; }));
  pass('K32 不涨也申报 ⇒ 红（新值 ≤ 旧值＝这一格不必占申报格）', tool.plannedFails(planTableMD(HDR, GOOD_ROW.replace('| 1484 | 1486 |', '| 1484 | 1484 |')), GRANTED)
    .some(function (x) { return x.indexOf('申报必须是涨') >= 0; }));
  pass('K33 键不在棘轮五格 ⇒ 红', tool.plannedFails(planTableMD(HDR, GOOD_ROW.replace('crossDomainEdges', 'crossDomainEdge')), GRANTED)
    .some(function (x) { return x.indexOf('键不在棘轮五格之内') >= 0; }));
  pass('K34 没有申报格＝一片空白（今日不带抬基线的刀不许新增红）', tool.plannedFails('# 普通稿\n\n正文没有那一节。\n', GRANTED).length === 0
    && tool.plannedFails('', GRANTED).length === 0);
  pass('K35 judge 把申报对账计入红', tool.judge(Object.assign({}, g, { plannedFails: ['预抬基线行「crossDomainEdges」：假红'] }))
    .some(function (x) { return x.indexOf('预抬基线行') >= 0; }));
  pass('K36 围栏里的示例申报格不算申报（讲这一格的稿子不许被自己举的例子咬红）', tool.plannedFails(
    '## 形状说明\n\n' + FENCE + 'markdown\n## 预抬基线\n' + HDR + '\n| --- | --- | --- | --- | --- | --- |\n' + GOOD_ROW + '\n' + FENCE + '\n\n## 别节\n', GRANTED).length === 0);
  pass('K37 写了申报节却没表 ⇒ 红（半截申报不许当已申报）', tool.plannedFails('## 预抬基线\n\n这一格本刀不涨。\n', GRANTED)
    .some(function (x) { return x.indexOf('表头逐字不符') >= 0; }));
  pass('L2 禁 批准时刻不验可解析日（申报格的批准必须机器判）', /\\d\{4\}-\\d\{2\}-\\d\{2\}/.test(String(tool.plannedFails)) && /approver/.test(String(tool.plannedFails)));
  pass('防：!/"revokeWhen": "/ 回收条件只留散文＝机器读不到数', !/"revokeWhen":\s*"/.test((function () {
    const rel = 'regression/domains/scc-baseline-exception.json';
    return fs.existsSync(path.join(baseFor(repoRoot(), rel), rel)) ? read(rel) : '';
  })()));
  pass('防：五格名单不许在收尾器里另抄一份（只许 require 棘轮件）', src.indexOf("require('./lib/dep-ratchet.cjs')") >= 0 && !/unmappedFiles', 'crossDomainEdges', 'sccNodes', 'maxScc', 'multiWriterSymbols/.test(src));

  /* K38—K47＝POSTFLIGHT-SCOPE-RED（11-04）：红归属筛。夹具全在临时根里自造，不碰本仓的 _队列.json 与套件正文。 */
  const scopeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-scope-'));
  try {
    function wr(rel, txt) {
      const abs = path.join(scopeRoot, rel.replace(/\//g, path.sep));
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, txt, 'utf8');
    }
    wr('regression/local/on-face.cjs', '/* 读 scripts/tenonrail-knife-postflight.cjs 的判据 */\nmodule.exports = { name: "local/on-face", run: function () { return { ok: true, lines: [] }; } };\n');
    wr('regression/local/off-face.cjs', '/* 读 scripts/tenonrail-eta.cjs 与 docs/wip/_派单-OTHER-2026-11-04.txt */\nmodule.exports = { name: "local/off-face", run: function () { return { ok: true, lines: [] }; } };\n');
    wr('docs/wip/_队列.json', JSON.stringify({
      items: [
        { id: 'FIXTURE-KNIFE', title: '别的刀：改 scripts/tenonrail-eta.cjs', status: 'ready', note: '夹具条目' },
        { id: 'FIXTURE-DONE', title: '已完成的刀 scripts/tenonrail-eta.cjs', status: 'done', note: 'done 不许被认成在册在途' }
      ]
    }, null, 2));
    wr('docs/wip/_派单-OTHER-2026-11-04.txt', '这一张点名 scripts/tenonrail-eta.cjs 与 off-face.cjs\n');
    const PLAN_MD = '## 执行记录\n\n| 1 | 落刀 | scripts/lib/tenonrail-dispatch-core.cjs:1 |\n\n## 本刀产品文件清单\n本刀产品文件清单：无（纯闸刀）\n\n## 本刀闸/规范文件清单\n本刀闸/规范文件清单：scripts/tenonrail-knife-postflight.cjs、regression/local/knife-postflight.cjs\n';
    const face = tool.knifeFace(PLAN_MD);
    pass('K38 稿件面取数＝三处标签相加（执行记录＋两份清单），零产品清单不塞产品路径',
      face.indexOf('scripts/tenonrail-knife-postflight.cjs') >= 0 && face.indexOf('regression/local/knife-postflight.cjs') >= 0
      && face.indexOf('scripts/lib/tenonrail-dispatch-core.cjs') >= 0 && !/无（纯闸刀）/.test(face.join(' ')));
    pass('K38b 没有稿件面＝null（fail-closed，空数组与读不到不是一回事）',
      tool.knifeFace('') === null && tool.knifeFace(null) === null && Array.isArray(face));
    const sfOn = tool.suiteFace('local/on-face', scopeRoot);
    const sfOff = tool.suiteFace('off-face', scopeRoot);
    pass('K39 套件件面＝套件文件自身＋其正文点名的仓内路径',
      sfOn.ok === true && sfOn.files.indexOf('regression/local/on-face.cjs') >= 0 && sfOn.files.indexOf('scripts/tenonrail-knife-postflight.cjs') >= 0
      && sfOff.ok === true && sfOff.files.indexOf('scripts/tenonrail-eta.cjs') >= 0);
    pass('K39b 件面读不到＝ok:false（不许当成零交集放行）', tool.suiteFace('no-such-suite-xyz', scopeRoot).ok === false);
    const sc2 = tool.cleanScope({
      clean: { head: H, baseHead: 'c'.repeat(40), total: E.incloud, fail: ['local/on-face', 'local/off-face'] },
      knifeFace: face
    }, scopeRoot);
    pass('K40 有交集那枚照旧拦，零交集那枚进 released 并带上在册条目 id',
      sc2.blocking.length === 1 && sc2.blocking[0] === 'local/on-face'
      && sc2.released.length === 1 && sc2.released[0].name === 'local/off-face'
      && sc2.released[0].entry === 'FIXTURE-KNIFE' && sc2.released[0].head === H && sc2.released[0].baseHead === 'c'.repeat(40));
    pass('K40b 对不上任何在册在途条目＝NA(未在册) ⇒ 不放行：必拦、退非零、不落锁（票 §七.2「NA 不退 0」）', (function () {
      wr('regression/local/orphan-face.cjs', '/* 读 scripts/tenonrail-orphan.cjs */\nmodule.exports = { name: "local/orphan-face" };\n');
      const only = tool.cleanScope({
        clean: { head: H, total: E.incloud, fail: ['local/orphan-face'] },
        knifeFace: ['docs/wip/无关-2026-11-04.md']
      }, scopeRoot);
      const f = Object.assign({}, good(), { root: scopeRoot, knifeFace: ['docs/wip/无关-2026-11-04.md'], clean: { head: H, total: E.incloud, fail: ['local/orphan-face'] } });
      return only.released.length === 0 && only.unlisted.length === 1 && only.blocking.length === 1
        && tool.judge(f).some(function (x) { return x.indexOf('NA(未在册)') >= 0 && x.indexOf('local/orphan-face') >= 0; })
        && exitOf(f) === 2;
    })());
    pass('K40c done 条目不算在册在途（这一枚的件面只在 done 条目里出现 ⇒ 必须 NA 并拦，不许认它）', (function () {
      wr('docs/wip/_队列.json', JSON.stringify({
        items: [
          { id: 'FIXTURE-KNIFE', title: '别的刀：改 scripts/tenonrail-eta.cjs', status: 'ready', note: '夹具条目' },
          { id: 'FIXTURE-DONE', title: '已收的刀：scripts/tenonrail-done-only.cjs', status: 'done', note: 'done 不许被认成在途' }
        ]
      }, null, 2));
      wr('regression/local/done-only-face.cjs', '/* 读 scripts/tenonrail-done-only.cjs */\nmodule.exports = { name: "local/done-only-face" };\n');
      const only = tool.cleanScope({
        clean: { head: H, total: E.incloud, fail: ['local/done-only-face'] },
        knifeFace: ['docs/wip/无关-2026-11-04.md']
      }, scopeRoot);
      return only.unlisted.length === 1 && only.released.length === 0 && only.blocking.length === 1;
    })());
    pass('K41 放行即逐枚点名：两枚 released 都在锁正文里带 face/head/baseHead/entry/归因 与放行依据', (function () {
      const rel = sc2.released.concat([{ name: 'local/off-face2', face: ['regression/local/off-face.cjs'], entry: 'FIXTURE-KNIFE', head: H, baseHead: '' }]);
      const lock = tool.formatLock('docs/wip/x.md', H, 'check3', 'exit=0 suites=1', rel);
      return lock.indexOf('released-red=local/off-face') >= 0 && lock.indexOf('released-red=local/off-face2') >= 0
        && lock.indexOf('head=' + H) >= 0 && lock.indexOf('baseHead=' + 'c'.repeat(40)) >= 0
        && lock.indexOf('entry=FIXTURE-KNIFE') >= 0 && lock.indexOf('归因=派生红：不在本刀面') >= 0
        && lock.indexOf('本刀放行依据＝件面零交集，非判据放宽') >= 0;
    })());
    pass('K42 NA(件面读不到) 那一枚必拦：judge 出红、exitCode 退 2、锁一行都不给', (function () {
      const f = Object.assign({}, good(), {
        root: scopeRoot,
        knifeFace: face,
        clean: { head: H, total: E.incloud, fail: ['no-such-suite-xyz'] }
      });
      const fs_ = tool.judge(f);
      return fs_.some(function (x) { return x.indexOf('NA') >= 0 && x.indexOf('no-such-suite-xyz') >= 0; })
        && exitOf(f) === 2 && (f.releasedReds || []).length === 0;
    })());
    pass('K43 fail-closed：读不到稿件面＝按本刀面全拦（今日旧形状不许变）', (function () {
      const f = Object.assign({}, good(), { root: scopeRoot, clean: { head: H, total: E.incloud, fail: ['local/off-face'] } });
      const sc = tool.cleanScope(f, scopeRoot);
      return sc.allBlocking === true && tool.judge(f).some(function (x) { return x.indexOf('clean 有失败') >= 0; });
    })());
    pass('K44 判据只此一家：judge 与 writeAll 两支都从 cleanScope 取数（各自函数体内现读）', (function () {
      const at = function (name) {
        const i = src.indexOf(name);
        const j = src.indexOf('\nfunction ', i + 1);
        return src.slice(i, j < 0 ? src.length : j);
      };
      return at('function judge(f)').indexOf('cleanScope(f') >= 0
        && at('function writeOne(planRel, evidence, deps)').indexOf('scopeOfD(') >= 0
        && at('function writeAll(planRel, evidence)').indexOf('writeOne(planRel, evidence, REAL_DEPS)') >= 0
        && src.indexOf('function scopeOf(clean, md, nowHead)') >= 0
        && (src.match(/function cleanScope\(/g) || []).length === 1;
    })());
    pass('L2 禁 把归属筛写成恒放行', !/if\s*\(\s*true\s*\)\s*return\s*\[\]/.test(src) && !/function\s+cleanScope\([^)]*\)\s*\{\s*return\s*\{\s*allBlocking:\s*false,\s*blocking:\s*\[\]/.test(src));
    pass('L2 禁 fail.length === 0 || true 那一形', !/fail\.length === 0 \|\| true/.test(src));
    pass('L2 禁 零交集就整批放行不点名', !/released[^]{0,80}\)\s*;\s*\n\s*\}\s*\/\/\s*整批放行/.test(src)
      && src.indexOf('releasedLockLines(released)') >= 0 && src.indexOf('本刀放行依据＝件面零交集') >= 0);
    pass('K45 报告 HEAD 过期不许拿旧 fail 判本刀：writeAll 里先单跑正脸', (function () {
      const i = src.indexOf('function writeOne(planRel, evidence, deps)');
      const body = src.slice(i, src.indexOf('\nfunction ', i + 1));
      return body.indexOf('refreshFails(clean.fail)') >= 0 && src.indexOf('function refreshFails(names)') >= 0
        && JSON.stringify(tool.refreshFails([])) === '[]';
    })());
    pass('K46 放行那一支不许打印「全绿」：末行文案按 released 分形', src.indexOf("'全绿'") >= 0 && src.indexOf('本刀面零红·放行非本刀面红') >= 0);
    pass('K47 两处口径写死＝体检窗只显形、咬合只在收尾器那一支', (function () {
      const a = read('scripts/tenonrail-workflow-audit.cjs');
      return a.indexOf('A12 只显形不咬合') >= 0 && a.indexOf('咬合只在 tenonrail-knife-postflight 的本刀面交集那一支') >= 0;
    })());
    pass('防：!|--force/ 豁免形不许进收尾器（放行只由件面交集判，不由旗标判）', !/--force/.test(src));
    pass('K48 单源符号逐一点名到位（判据本体只此一家，缺一名即这条红）', (function () {
      const toks = ['function cleanScope(f, root)', 'cleanScope(f, root)', 'function knifeFace(md)', 'knifeFace(md)',
        'function suiteFace(name, root)', 'suiteFace(name, root)', 'function entryIdOf(files, suiteName, root)',
        'entryIdOf(files, suiteName, root)', 'function scopedBlockingText(sc)', 'scopedBlockingText(sc)',
        'function refreshFails(names)', 'refreshFails(names)', 'function releasedLockLines(released)',
        'releasedLockLines(released)', 'function faceTokens(text)', 'function suiteRelOf(name, root)', 'ok: false',
        'unreadable', 'unlisted', 'blocking', 'released', 'function exitCode(f)',
        'function formatLock(planRel, blob, kind, evidence, released)', 'function lockText(planRel, md, kind, evidence, released)',
        'writeAll(planRel, evidence)', 'function judge(f)', 'judge(f)', '红读不到件面（NA）', 'NA(未在册)', 'released-red=', '本刀放行依据＝件面零交集，非判据放宽', 'fail-closed'];
      return toks.every(function (t) { return src.indexOf(t) >= 0; });
    })());
    pass('防：!/零交集就整批放行不点名/ 放行必须逐枚点名进两把锁', src.indexOf('releasedLockLines(released)') >= 0 && src.indexOf('本刀放行依据＝件面零交集，非判据放宽') >= 0);
    pass('防：!/拿旧报告的 fail 直接判本刀/ HEAD 过期先单跑那把正脸', (function () {
      const i = src.indexOf('function writeOne(planRel, evidence, deps)');
      return src.slice(i, src.indexOf('\nfunction ', i + 1)).indexOf('refreshFails(clean.fail)') >= 0;
    })());
    pass('防：!/两边各写一份口径/ 筛法只此一家（judge 与 writeAll 同源）', (src.match(/function cleanScope\(/g) || []).length === 1);
    pass('防：!/把归属筛写成恒放行/ 恒放行两形都不许出现', !/if\s*\(\s*true\s*\)\s*return\s*\[\]/.test(src) && !/fail\.length === 0 \|\| true/.test(src));
    pass('防：!/拿套件名看着不像当放行理由/ 放行要件面零交集与在册条目两格同时成立', src.indexOf("String(entry).indexOf('NA') === 0") >= 0 && src.indexOf('sf.files.some') >= 0);
    pass('防：!/把 NA 当占位绿/ NA 那一支必拦不落锁', src.indexOf('红读不到件面（NA）') >= 0 && src.indexOf('不许放行、不许落锁、不许打印') >= 0);
    /* K49—K59＝POSTFLIGHT-BATCH（11-04）：批量签锁。夹具全在临时 git 仓里自造，
       不跑本仓全量 clean、不碰主树锁件；runner 与取数面都走注入的 deps。 */
    const bRoot = path.join(fixRoot, 'batch');
    fs.mkdirSync(bRoot, { recursive: true });
    function bf(args) {
      return cp.spawnSync('git', args, { cwd: bRoot, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    }
    function bAbs(r) { return path.join(bRoot, String(r).replace(/\//g, path.sep)); }
    function bw(r, txt) {
      const abs = bAbs(r);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, txt, 'utf8');
    }
    function bRead(r) { return fs.existsSync(bAbs(r)) ? fs.readFileSync(bAbs(r), 'utf8') : ''; }
    function bLockRel(plan, kind) {
      return 'docs/wip/' + path.basename(plan).replace(/\.md$/, '') + '-' + kind + '.lock';
    }
    function stripAt(t) {
      return String(t).split('\n').filter(function (l) { return l.indexOf('at=') !== 0; }).join('\n');
    }
    const BH = 'e'.repeat(40);
    const STALE = 'a'.repeat(40);
    const PLAN_A = 'docs/wip/_drafts/批量甲-2026-11-04.md';
    const PLAN_B = 'docs/wip/_drafts/批量乙-2026-11-04.md';
    const PLAN_C = 'docs/wip/_drafts/批量丙-2026-11-04.md';
    /* 甲与丙的件面只点名套件本体：夹具里 local/on-face 那枚套件的件面含收尾器本体，
       甲若也写收尾器就会被一起拦，形 A 与形 B 就分不开了。 */
    const FACE_SAFE = '## 执行记录\n\n只动点名套件。\n\n## 本刀闸/规范文件清单\n本刀闸/规范文件清单：regression/local/knife-postflight.cjs\n\n开刀父提交 = HEAD：' + BH + '\n';
    const FACE_BAD = '## 执行记录\n\n只动 scripts/tenonrail-knife-postflight.cjs 与 regression/local/on-face.cjs。\n\n## 本刀闸/规范文件清单\n本刀闸/规范文件清单：scripts/tenonrail-knife-postflight.cjs、regression/local/on-face.cjs\n';
    const FRESH_B = { head: BH, baseHead: 'f'.repeat(40), total: E.incloud, fail: ['local/on-face', 'local/off-face'] };
    const FRESH = { head: BH, baseHead: 'f'.repeat(40), total: E.incloud, fail: ['local/off-face'] };
    let bSeeded = false;
    function bSeedOnce() {
      if (bSeeded) return;
      bSeeded = true;
      bf(['init', '-q', '.']);
      bf(['config', 'user.email', 'fix@tenonrail']);
      bf(['config', 'user.name', 'fix']);
      /* 夹具那枚「在本刀面」的红：件面＝它自己＋另一件工具，归属落在 FIXTURE-ONFACE 条目上，
         这样甲（件面只点名套件本体）走放行、乙（件面点名它）走必拦，两形才分得开。 */
      bw('regression/local/on-face.cjs', '/* 读 regression/local/other-tool.cjs 的判据 */\nmodule.exports = { name: "local/on-face", run: function () { return { ok: true, lines: [] }; } };\n');
      bw('regression/local/off-face.cjs', '/* 读 scripts/tenonrail-eta.cjs */\nmodule.exports = { name: "local/off-face", run: function () { return { ok: true, lines: [] }; } };\n');
      bw('docs/wip/_队列.json', JSON.stringify({
        items: [
          { id: 'FIXTURE-KNIFE', title: '别的刀：改 scripts/tenonrail-eta.cjs', status: 'ready', note: '夹具条目' },
          { id: 'FIXTURE-ONFACE', title: '夹具刀：改 regression/local/other-tool.cjs', status: 'ready', note: '夹具条目（on-face 那枚红的归属）' }
        ]
      }, null, 2));
      bw('regression/ci-subset.json', JSON.stringify({
        total: E.total, incloud: Array.apply(null, new Array(E.incloud)).map(function (x, i) { return 's' + i; }), localOnly: []
      }));
      bw(PLAN_A, FACE_SAFE);
      bw(PLAN_B, FACE_BAD);
      bw(PLAN_C, FACE_SAFE + '\n丙这一把的稿身与甲不同文，plan_blob 必须逐把现算。\n');
    }
    function bDeps(o) {
      o = o || {};
      bSeedOnce();
      bw('regression/manifests/ci-clean-smoke.json', JSON.stringify(o.report || FRESH));
      const calls = { subset: 0, handover: 0, clean: 0 };
      return {
        root: bRoot,
        calls: calls,
        run: function (cmd, a) {
          const j = (a || []).join(' ');
          if (j.indexOf('tenonrail-ci-subset.cjs') >= 0) { calls.subset += 1; return { status: o.subsetStatus == null ? 0 : o.subsetStatus }; }
          if (j.indexOf('tenonrail-handover.cjs') >= 0) { calls.handover += 1; return { status: o.handoverStatus == null ? 0 : o.handoverStatus }; }
          if (j.indexOf('tenonrail-ci-clean-smoke.cjs') >= 0) {
            calls.clean += 1;
            bw('regression/manifests/ci-clean-smoke.json', JSON.stringify(o.afterClean || FRESH));
            return { status: o.cleanStatus == null ? 0 : o.cleanStatus };
          }
          return { status: 0, stdout: '' };
        },
        readJson: function (rel) { return JSON.parse(bRead(rel)); },
        read: function (rel) { return bRead(rel); },
        head: function () { return o.head == null ? BH : o.head; }
      };
    }
    function clr(plan) {
      bw(bLockRel(plan, 'gap3'), '');
      bw(bLockRel(plan, 'check3'), '');
    }
    pass('K49 形 A（两把都合法）：一次批量把两把的 gap3/check3 都签出，subset 只跑一次、交接闸下线、clean 零次，放行那枚逐枚点名进锁', (function () {
      [PLAN_A, PLAN_C].forEach(clr);
      const dp = bDeps();
      const out = tool.batchAll([{ plan: PLAN_A, evidence: 'exit=0 suites=1' }, { plan: PLAN_C, evidence: 'exit=0 suites=1' }], dp);
      return out.why === '' && out.signed === 2 && out.skipped === 0
        && dp.calls.subset === 1 && dp.calls.handover === 0 && dp.calls.clean === 0
        && bRead(bLockRel(PLAN_A, 'gap3')).indexOf('plan=' + PLAN_A) >= 0
        && bRead(bLockRel(PLAN_C, 'check3')).indexOf('evidence=exit=0 suites=1') >= 0
        && bRead(bLockRel(PLAN_A, 'check3')).indexOf('released-red=local/off-face') >= 0
        && out.summary === '[batch] 共 2 把：签出 2、跳过 0';
    })());
    pass('K50 形 B（第二把非法）：只第二把不签并点名那枚红，第一把照签，汇总行逐字「共 2 把：签出 1、跳过 1」', (function () {
      [PLAN_A, PLAN_B].forEach(clr);
      const dp = bDeps({ report: FRESH_B });
      const out = tool.batchAll([{ plan: PLAN_A, evidence: 'exit=0 suites=1' }, { plan: PLAN_B, evidence: 'exit=0 suites=1' }], dp);
      return out.why === '' && out.signed === 1 && out.skipped === 1
        && out.summary === '[batch] 共 2 把：签出 1、跳过 1'
        && out.rows[1].action === '跳过' && out.rows[1].reason.indexOf('local/on-face') >= 0
        && bRead(bLockRel(PLAN_A, 'gap3')).length > 0 && bRead(bLockRel(PLAN_B, 'gap3')) === ''
        && bRead(bLockRel(PLAN_B, 'check3')) === '' && dp.calls.clean === 0 && dp.calls.subset === 1
        && out.rows[0].reason === '' && bRead(bLockRel(PLAN_A, 'check3')).indexOf('released-red=local/off-face') >= 0
        && bRead(bLockRel(PLAN_A, 'check3')).indexOf('released-red=local/on-face') >= 0
        && out.rows[1].reason.indexOf('本刀面') >= 0 && out.rows[1].reason.indexOf('local/off-face') < 0;
    })());
    pass('K51 形 C（clean 挂）：status≠0 ⇒ 整批一把都不签、退因写清、锁件零枚、汇总写「整批不签」', (function () {
      [PLAN_A, PLAN_C].forEach(clr);
      const dp = bDeps({ report: { head: STALE, total: E.incloud, fail: [] }, head: BH, cleanStatus: 1, afterClean: { head: STALE, total: E.incloud, fail: [] } });
      const out = tool.batchAll([{ plan: PLAN_A, evidence: 'exit=0 suites=1' }, { plan: PLAN_C, evidence: 'exit=0 suites=1' }], dp);
      const zero = [PLAN_A, PLAN_C].every(function (p) {
        return ['gap3', 'check3'].every(function (k) { return bRead(bLockRel(p, k)) === ''; });
      });
      return out.why.indexOf('clean 重跑未过 status=1') === 0 && out.rows.length === 0 && out.signed === 0
        && dp.calls.clean === 1 && zero && out.summary.indexOf('签出 0、跳过 0（整批不签）') >= 0;
    })());
    pass('K52 一轮只跑一次全量 clean：报告 HEAD 过期那形下两把共用同一份新报告（clean 计数＝1，不随把数循环）', (function () {
      [PLAN_A, PLAN_C].forEach(clr);
      const dp = bDeps({ report: { head: STALE, total: E.incloud, fail: [] }, head: BH, afterClean: FRESH });
      const out = tool.batchAll([{ plan: PLAN_A, evidence: 'exit=0 suites=1' }, { plan: PLAN_C, evidence: 'exit=0 suites=1' }], dp);
      return dp.calls.clean === 1 && out.cleanRuns === 1 && out.signed === 2 && out.skipped === 0;
    })());
    pass('K53 反锁：同一把稿单件路径（--plan 那一支）与批量路径签出的锁件字节相同（同 plan_blob、同 evidence、同 released；只有 at= 时刻行按设计各拍不同）', (function () {
      clr(PLAN_A);
      const one = bDeps();
      const w = tool.writeOne(PLAN_A, 'exit=0 suites=9', one);
      const gapSingle = bRead(bLockRel(PLAN_A, 'gap3'));
      const chkSingle = bRead(bLockRel(PLAN_A, 'check3'));
      clr(PLAN_A);
      const two = bDeps();
      const out = tool.batchAll([{ plan: PLAN_A, evidence: 'exit=0 suites=9' }], two);
      const blobSingle = (chkSingle.match(/plan_blob=([a-f0-9]{40})/) || [])[1] || '';
      return w === '' && out.signed === 1 && blobSingle.length === 40
        && stripAt(bRead(bLockRel(PLAN_A, 'gap3'))) === stripAt(gapSingle)
        && stripAt(bRead(bLockRel(PLAN_A, 'check3'))) === stripAt(chkSingle)
        && bRead(bLockRel(PLAN_A, 'check3')).indexOf('plan_blob=' + blobSingle) >= 0
        && bRead(bLockRel(PLAN_A, 'check3')).indexOf('evidence=exit=0 suites=9') >= 0
        && one.calls.clean === 0 && two.calls.clean === 0;
    })());
    pass('K54 名单校验五形都退（非数组／空数组／多一键／缺键／空串），退因点名到第几条；两键齐的那条形退空串', (function () {
      const v = tool.batchValidate;
      return v({}).indexOf('必须是数组') >= 0 && v([]).indexOf('名单为空') >= 0
        && v([{ plan: 'x.md', evidence: 'e', note: '多一个键' }]).indexOf('多了不在册的键「note」') >= 0
        && v([{ plan: 'x.md' }]).indexOf('缺非空的「evidence」') >= 0
        && v([{ plan: '  ', evidence: 'e' }]).indexOf('缺非空的「plan」') >= 0
        && v([{ plan: 'x.md', evidence: 'e' }]) === '';
    })());
    pass('K55 旗标互斥写死：--batch 与 --plan 不许同时给、--batch 须与 --write 同给，两条都退 2', (function () {
      const i = src.indexOf('if (batchRel && planRel)');
      const body = src.slice(i, src.indexOf('if (batchRel) {', i));
      return i > 0 && body.indexOf('[FAIL] --batch 与 --plan 不许同时给') >= 0
        && body.indexOf('[FAIL] --batch 须与 --write 同给') >= 0
        && (body.match(/process\.exit\(2\)/g) || []).length === 2;
    })());
    pass('K56 反锁：不许复制两份实现（子集清单／交接器／全量 clean 三支 runner 在正文里各只出现一次，单件与批量共用 syncReports 与 runClean）', (function () {
      return (src.match(/tenonrail-ci-subset\.cjs'\), '--write'/g) || []).length === 1
        && (src.match(/tenonrail-handover\.cjs'\), '--write'/g) || []).length === 0
        && (src.match(/tenonrail-ci-clean-smoke\.cjs/g) || []).length === 1
        && (src.match(/syncReports\(/g) || []).length === 3
        && (src.match(/runClean\(/g) || []).length === 3
        && (src.match(/signLocks\(/g) || []).length === 3
        && src.indexOf('function syncReports(deps)') >= 0 && src.indexOf('function runClean(deps)') >= 0
        && src.indexOf('const REAL_DEPS') >= 0;
    })());
    pass('K57 单件路径四条失败串（subset 失败／clean 未过／HEAD 过期／本刀面红；交接闸已下线）', (function () {
      const a = tool.writeOne(PLAN_A, 'exit=0 suites=1', bDeps({ subsetStatus: 1 }));
      const c = tool.writeOne(PLAN_A, 'exit=0 suites=1', bDeps({ report: { head: STALE, total: E.incloud, fail: [] }, head: BH, cleanStatus: 2, afterClean: FRESH }));
      const d = tool.writeOne(PLAN_A, 'exit=0 suites=1', bDeps({ report: { head: STALE, total: E.incloud, fail: [] }, head: 'c'.repeat(40), cleanStatus: 0, afterClean: { head: STALE, total: E.incloud, fail: [] } }));
      const e = tool.writeOne(PLAN_B, 'exit=0 suites=1', bDeps({ report: FRESH_B }));
      return a === 'ci-subset --write 失败'
        && c.indexOf('clean 重跑未过 status=2') === 0 && d === 'clean 报告 HEAD 过期'
        && e.indexOf('clean 有失败（本刀面）') === 0;
    })());
    // 唯一例外是把当前权限环境交给正规体检子进程，本身不参与签锁判定。
    const cleanChildDispatch = /const env\s*=\s*\{\s*\.\.\.process\.env,\s*\.\.\.require\('\.\/lib\/tenonrail-console-gate\.cjs'\)\.cleanChildEnv\(ROOT,\s*args\)\s*\};/;
    const withoutCleanDispatch = src.replace(cleanChildDispatch, '');
    pass('K58 反锁：批量禁新增豁免，体检仅走受托子进程，名单只认 plan 与 evidence', (function () {
      const bad = tool.batchValidate([{ plan: PLAN_A, evidence: 'exit=0 suites=1', skipClean: true }]);
      return cleanChildDispatch.test(src) && typeof bad === 'string' && /多了不在册的键/.test(bad)
        && !/--skip-clean|--force|process\.env/.test(withoutCleanDispatch)
        && src.indexOf('const BATCH_KEYS') >= 0 && /只许 plan 与 evidence/.test(src);
    })());
    pass('K59 plan_blob 与 evidence 逐把现算不许复用（两把稿不同文 ⇒ 两把锁的 plan_blob 必不同，evidence 各写各的）', (function () {
      [PLAN_A, PLAN_C].forEach(clr);
      const dp = bDeps();
      const out = tool.batchAll([{ plan: PLAN_A, evidence: 'exit=0 suites=1' }, { plan: PLAN_C, evidence: 'exit=0 suites=2' }], dp);
      const ba = (bRead(bLockRel(PLAN_A, 'check3')).match(/plan_blob=([a-f0-9]{40})/) || [])[1] || '';
      const bb = (bRead(bLockRel(PLAN_C, 'check3')).match(/plan_blob=([a-f0-9]{40})/) || [])[1] || '';
      return out.signed === 2 && ba.length === 40 && bb.length === 40 && ba !== bb
        && bRead(bLockRel(PLAN_A, 'check3')).indexOf('evidence=exit=0 suites=1') >= 0
        && bRead(bLockRel(PLAN_C, 'check3')).indexOf('evidence=exit=0 suites=2') >= 0;
    })());
    pass('防：!/整批里一把非法就全签/ 非法那把必不签；防：!/clean 挂也部分签/ clean status≠0 时整批零签', (function () {
      const body = src.slice(src.indexOf('function batchAll(list, deps)'), src.indexOf('\nfunction main()'));
      return body.indexOf('if (rc.status !== 0) return') >= 0 && body.indexOf('sc.blocking.length') >= 0
        && body.indexOf('signLocks(it.plan, md, sc.released, evidenceWithRange(it.evidence, rg.shas), d, rg.shas)') >= 0
        && body.indexOf('return { why: bad') >= 0;
    })());
    pass('!/writeAll 里再写一份取数面/ 单件那一支只剩一行委托', (function () {
      const i = src.indexOf('function writeAll(planRel, evidence)');
      const body = src.slice(i, src.indexOf('\nfunction ', i + 1));
      return body.indexOf('return writeOne(planRel, evidence, REAL_DEPS);') >= 0
        && (body.match(/deps\.run|d\.run|readJson\(/g) || []).length === 0;
    })());

    /* K60—K68＝POSTFLIGHT-CLEAN-HEADFACE（11-04）：签锁那一格的判轴从「两枚 head 相等」
       换成「报告 head→当拍 HEAD 区间内每一笔都只动 docs/**」。
       这组夹具另起一棵真 git 仓（自造提交，真跑 merge-base／rev-list／diff-tree），不拿桩冒充区间取证：
       桩会把「取不到」伪造成「取到且合法」，而那一形正是本刀要拦的。 */
    const hRoot = path.join(fixRoot, 'headface');
    fs.mkdirSync(hRoot, { recursive: true });
    function hg(a) { return cp.spawnSync('git', a, { cwd: hRoot, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }); }
    function hAbs(r) { return path.join(hRoot, String(r).replace(/\//g, path.sep)); }
    function hw(r, txt) { fs.mkdirSync(path.dirname(hAbs(r)), { recursive: true }); fs.writeFileSync(hAbs(r), txt, 'utf8'); }
    function hRead(r) { return fs.existsSync(hAbs(r)) ? fs.readFileSync(hAbs(r), 'utf8') : ''; }
    function hHead() { return String(hg(['rev-parse', 'HEAD']).stdout || '').trim(); }
    function hCommit(msg, files) {
      Object.keys(files).forEach(function (p) { hw(p, files[p]); hg(['add', '--', p]); });
      const c = hg(['commit', '-q', '-m', msg]);
      if (c.status !== 0) throw new Error('夹具提交失败：' + (c.stderr || c.stdout));
      return hHead();
    }
    const HPLAN = 'docs/wip/_drafts/区间甲-2026-11-04.md';
    const HLOCK_GAP = 'docs/wip/区间甲-2026-11-04-gap3.lock';
    const HLOCK_CHK = 'docs/wip/区间甲-2026-11-04-check3.lock';
    hg(['init', '-q', '.']);
    hg(['config', 'user.email', 'fix@tenonrail']);
    hg(['config', 'user.name', 'fix']);
    hw('regression/ci-subset.json', JSON.stringify({
      total: E.total, incloud: Array.apply(null, new Array(E.incloud)).map(function (x, i) { return 'h' + i; }), localOnly: []
    }));
    hCommit('chore: 夹具种子（给写入守卫一枚读得到的开刀父）', { 'docs/wip/_seed.md': 'seed\n' });
    hw(HPLAN, '## 执行记录\n\n只动 scripts/tenonrail-knife-postflight.cjs 与 regression/local/knife-postflight.cjs。\n\n## 本刀闸/规范文件清单\n本刀闸/规范文件清单：scripts/tenonrail-knife-postflight.cjs、regression/local/knife-postflight.cjs\n\n开刀父提交 = HEAD：' + hHead() + '\n');
    function hDeps(o) {
      o = o || {};
      if (o.report) hw('regression/manifests/ci-clean-smoke.json', JSON.stringify(o.report));
      const calls = { subset: 0, handover: 0, clean: 0, git: 0 };
      return {
        root: hRoot,
        calls: calls,
        run: function (cmd, a) {
          if (cmd === 'git') { calls.git += 1; return hg(a); }
          const j = (a || []).join(' ');
          if (j.indexOf('tenonrail-ci-subset.cjs') >= 0) { calls.subset += 1; return { status: o.subsetStatus == null ? 0 : o.subsetStatus }; }
          if (j.indexOf('tenonrail-handover.cjs') >= 0) { calls.handover += 1; return { status: o.handoverStatus == null ? 0 : o.handoverStatus }; }
          if (j.indexOf('tenonrail-ci-clean-smoke.cjs') >= 0) {
            calls.clean += 1;
            hw('regression/manifests/ci-clean-smoke.json', JSON.stringify(o.afterClean || { head: hHead(), total: E.incloud, fail: [] }));
            return { status: o.cleanStatus == null ? 0 : o.cleanStatus };
          }
          return { status: 0, stdout: '' };
        },
        readJson: function (rel) { return JSON.parse(hRead(rel)); },
        read: function (rel) { return hRead(rel); },
        head: hHead
      };
    }
    function hReport(o) { hw('regression/manifests/ci-clean-smoke.json', JSON.stringify(o)); return o; }
    function hClr() { hw(HLOCK_GAP, ''); hw(HLOCK_CHK, ''); }
    const R0 = hCommit('夹具基线：区间从这枚起算', { 'docs/wip/_台账.md': 'base\n' });
    const D1 = hCommit('记账 1（纯 docs）', { 'docs/wip/_派单-A-2026-11-04.txt': 'a\n' });
    const D2 = hCommit('记账 2（纯 docs）', { 'docs/wip/_托管交接.md': 'b\n' });
    const D3 = hCommit('记账 3（纯 docs）', { 'docs/README-夹具.md': 'c\n' });
    hReport({ head: R0, total: E.incloud, fail: [] });
    pass('K60 判轴换形：报告 head→当拍 HEAD 之间三笔全只动 docs/** ⇒ 零重跑签出，三枚 SHA 逐枚进两把锁（headRangeSha=<sha> face=docs-only），check3 的 evidence 行也带齐（rev-list 序＝新在前）', (function () {
      hClr();
      const dp = hDeps({ report: { head: R0, total: E.incloud, fail: [] } });
      const why = tool.writeOne(HPLAN, 'exit=0 suites=90', dp);
      const g = hRead(HLOCK_GAP);
      const c = hRead(HLOCK_CHK);
      const seq = [D3, D2, D1];
      return why === '' && dp.calls.clean === 0 && dp.calls.git > 0
        && seq.every(function (s) { return g.indexOf('headRangeSha=' + s + ' face=docs-only') >= 0; })
        && seq.every(function (s) { return c.indexOf('headRangeSha=' + s + ' face=docs-only') >= 0; })
        && c.indexOf('evidence=exit=0 suites=90 headZeroFace=' + seq.join(',')) >= 0;
    })());
    const S1 = hCommit('判据面一笔（scripts/**）', { 'scripts/tenonrail-夹具-face.cjs': 'module.exports = {};\n' });
    let HM = '';
    pass('K61 反锁②：区间里混一笔 scripts/** 改动 ⇒ 不许放行——重跑全量 clean，跑完区间里仍有那笔判据面就照原样拒签「clean 报告 HEAD 过期」，锁件零枚', (function () {
      hClr();
      const dp = hDeps({ report: { head: R0, total: E.incloud, fail: [] }, afterClean: { head: R0, total: E.incloud, fail: [] } });
      const why = tool.writeOne(HPLAN, 'exit=0 suites=90', dp);
      const rg = tool.zeroFaceRange({ head: R0 }, hHead(), hDeps());
      return why === 'clean 报告 HEAD 过期' && dp.calls.clean === 1
        && rg.ok === false && rg.why.indexOf(S1) >= 0 && rg.why.indexOf('scripts/tenonrail-夹具-face.cjs') >= 0
        && hRead(HLOCK_GAP) === '' && hRead(HLOCK_CHK) === '';
    })());
    pass('K61b 反锁②：同一枚判据面笔在批量那一支也只拒一次（整批不签、汇总行逐字、clean 计数＝1）', (function () {
      hClr();
      const dp = hDeps({ report: { head: R0, total: E.incloud, fail: [] }, afterClean: { head: R0, total: E.incloud, fail: [] } });
      const out = tool.batchAll([{ plan: HPLAN, evidence: 'exit=0 suites=90' }], dp);
      return out.why === 'clean 报告 HEAD 过期' && out.signed === 0 && out.rows.length === 0
        && dp.calls.clean === 1 && hRead(HLOCK_GAP) === '' && out.summary.indexOf('签出 0、跳过 0（整批不签）') >= 0;
    })());
    pass('K62 重跑追平那形照签：clean 跑完报告 head＝当拍 HEAD ⇒ 正常签出且两把锁都不掺 headRangeSha（零区间不写空取证行）', (function () {
      hClr();
      const dp = hDeps({ report: { head: R0, total: E.incloud, fail: [] }, afterClean: { head: hHead(), total: E.incloud, fail: [] } });
      const why = tool.writeOne(HPLAN, 'exit=0 suites=90', dp);
      return why === '' && dp.calls.clean === 1 && hRead(HLOCK_GAP).length > 0
        && hRead(HLOCK_GAP).indexOf('headRangeSha=') < 0 && hRead(HLOCK_CHK).indexOf('headZeroFace=') < 0;
    })());
    pass('K63 反锁①：merge 那一笔 diff-tree 默认不列文件 ⇒ 取证读不到＝NA，不许当零判据面放行（真造一枚 merge，不拿桩）', (function () {
      hClr();
      hg(['checkout', '-q', '-b', 'hfx']);
      const B1 = hCommit('分支上一笔 docs', { 'docs/wip/_分支.md': 'b\n' });
      hg(['checkout', '-q', 'HEAD~1']);
      hCommit('主线上一笔 docs', { 'docs/wip/_主线.md': 'm\n' });
      HM = (function () {
        const mm = hg(['merge', '-q', '--no-ff', '-m', '夹具 merge', 'hfx']);
        if (mm.status !== 0) throw new Error('夹具 merge 失败：' + (mm.stderr || mm.stdout));
        return hHead();
      })();
      const rg = tool.zeroFaceRange({ head: R0 }, HM, hDeps());
      const dp = hDeps({ report: { head: R0, total: E.incloud, fail: [] }, afterClean: { head: R0, total: E.incloud, fail: [] } });
      const why = tool.writeOne(HPLAN, 'exit=0 suites=90', dp);
      return rg.ok === false && rg.why.indexOf('改动面读不到') >= 0 && !!B1
        && why === 'clean 报告 HEAD 过期' && dp.calls.clean === 1 && hRead(HLOCK_CHK) === '';
    })());
    const D4 = hCommit('记账 4（纯 docs）', { 'docs/wip/_派单-B-2026-11-04.txt': 'd\n' });
    const D5 = hCommit('记账 5（纯 docs）', { 'docs/wip/_看板-夹具.md': 'e\n' });
    pass('K64 反锁③：把锁里的区间取证行手动抹掉 ⇒ 下一拍 writeOne 必须原样重写回来；rangeShaMiss 少一枚就点名那一枚', (function () {
      hClr();
      const a = tool.writeOne(HPLAN, 'exit=0 suites=90', hDeps({ report: { head: HM, total: E.incloud, fail: [] } }));
      const full = hRead(HLOCK_CHK);
      hw(HLOCK_CHK, full.split('\n').filter(function (l) { return l.indexOf('headRangeSha=' + D5) !== 0; }).join('\n'));
      const b = tool.writeOne(HPLAN, 'exit=0 suites=90', hDeps({ report: { head: HM, total: E.incloud, fail: [] } }));
      const back = hRead(HLOCK_CHK);
      const missOne = tool.rangeShaMiss(full.replace('headRangeSha=' + D5, 'headRangeSha=' + D5.slice(0, 39) + (D5.charAt(39) === '0' ? '1' : '0')), [D5, D4]);
      return a === '' && b === '' && back.indexOf('headRangeSha=' + D5) >= 0
        && back.indexOf('headRangeSha=' + D4) >= 0 && missOne.length === 1 && missOne[0] === D5;
    })());
    pass('K64b 零区间＝取证天然空：rangeShaMiss 对空名单返回空、head 相等时 zeroFaceRange 直接 ok 且 shas＝[]（不跑 git）', (function () {
      const nowHead = hHead();
      const dp = hDeps();
      const same = tool.zeroFaceRange({ head: nowHead }, nowHead, dp);
      return same.ok === true && same.shas.length === 0 && dp.calls.git === 0
        && tool.rangeShaMiss('3/3\n', []).length === 0 && tool.rangeShaMiss('', ['abc']).join() === 'abc';
    })());
    pass('K65 判据面名单逐字：JUDGE_FACES 六面＋JAVA_RE 后缀任一路径都算判据面，docs/** 与根级口径件不算（fail-closed 的边界就在这六枚前缀）', (function () {
      const faces = ['scripts/a.cjs', 'regression/local/a.cjs', 'content/js/a.js', 'api/a.php', 'includes/a.php', 'mobile/a.java'];
      return faces.every(function (p) { return tool.isJudgeFace(p) === true; })
        && tool.isJudgeFace('docs/wip/_队列.json') === false
        && tool.isJudgeFace('AGENTS.md') === false
        && tool.JUDGE_FACES.join('、') === 'scripts/、regression/、content/、api/、includes/、mobile/';
    })());
    pass('K66 反锁④：本刀只动那一格判轴，阈值与棘轮基线一字未改（计数走现读、不再写死数字；STALE 例外串、六把同族名单、行尾闸三串都在原位）', (function () {
      return src.indexOf('const EXPECT = { total: 5') < 0
        && src.indexOf('countLib.counts(countLib.readSub(ROOT))') >= 0
        && src.indexOf("const STALE = 'manual:stale-gate-n2-batch2-3';") >= 0
        && src.indexOf("const FAMILY = ['dep-graph', 'scc-baseline-exception', 'domain-intra-cycle', 'n2-route-batch4-2', 'n2-route-batch4-2b', 'old-suite-freeze'];") >= 0
        && src.indexOf('git config core.autocrlf true') >= 0 && src.indexOf('git add --renormalize <path>') >= 0;
    })());
    pass('!/clean.head !== nowHead/ 判轴不许写回两枚 head 相等（HEAD 面只认区间取证，两支同形）', !/clean\.head !== nowHead/.test(src));
    pass('!/f.clean.head !== f.head) fails.push/ judge 那一格不许退回无区间豁免', !/f\.clean\.head !== f\.head\) fails\.push/.test(src));
    pass('K67 反锁⑤：区间取证只此一家、不许拿旗标或环境变量绕（取证实现定义一枚、调用五处；七条 fail-closed 一支不少；--force／process.env／--skip-clean 三形在正文里都不许出现）', (function () {
      const body = src.slice(src.indexOf('function zeroFaceRange(clean, nowHead, deps)'), src.indexOf('/* ── 红归属筛'));
      return (src.match(/function zeroFaceRange\(/g) || []).length === 1
        && (src.match(/zeroFaceRange\(/g) || []).length === 6
        && (body.match(/return \{ ok: false/g) || []).length === 7
        && body.indexOf("deps.run('git', ['merge-base', '--is-ancestor', from, to])") >= 0
        && body.indexOf("deps.run('git', ['rev-list', '--first-parent', from + '..' + to])") >= 0
        && body.indexOf("deps.run('git', ['-c', 'core.quotePath=false', 'diff-tree', '--no-commit-id', '--name-only', '-r', shas[i]])") >= 0
        && !/process\.env|--force|--skip-clean/.test(withoutCleanDispatch);
    })());
    pass('!/区间合法却把 total 那一维一起放过/ 套件注册面照旧独立重跑（报告 head 已等但 total≠incloud ⇒ 仍跑一次全量 clean）', (function () {
      hClr();
      const rep = { head: hHead(), total: E.incloud + 1, fail: [] };
      hReport(rep);
      const dp = hDeps({ report: rep, afterClean: { head: hHead(), total: E.incloud, fail: [] } });
      const why = tool.writeOne(HPLAN, 'exit=0 suites=90', dp);
      return why === '' && dp.calls.clean === 1 && hRead(HLOCK_GAP).length > 0;
    })());
    pass('K68 正锁：换形后的 HEAD 面判式逐字在位、一处不多（两支同判式两处、--check 那半条件两处、collect 取数一处、拒签串一处）', (function () {
      return src.indexOf('!rg.ok || clean.total !== sub.incloud.length') >= 0
        && (src.match(/if \(!rg\.ok \|\| clean\.total !== sub\.incloud\.length\) \{/g) || []).length === 2
        && (src.match(/!\(f\.range && f\.range\.ok\)/g) || []).length === 2
        && src.indexOf('range: zeroFaceRange(clean, nowHead, REAL_DEPS)') >= 0
        && src.indexOf("if (!rg.ok) return 'clean 报告 HEAD 过期';") >= 0
        && src.indexOf('if (!rg.ok && sc.blocking.length) {') >= 0
        && src.indexOf('!(f.range && f.range.ok)') >= 0
        && src.indexOf('function signLocks(planRel, md, released, evidence, deps, shas) {') >= 0
        && src.indexOf("if (from === to) return { ok: true, why: '', shas: [] };") >= 0;
    })());
    pass('防：!/拿旧报告的 fail 直接判本刀/ 判轴不满足且报告里有红时仍先按现 HEAD 单跑那把正脸（refreshFails 那一支没被判轴换掉）', (function () {
      const i = src.indexOf('function writeOne(planRel, evidence, deps)');
      const body = src.slice(i, src.indexOf('\nfunction ', i + 1));
      return body.indexOf('if (!rg.ok && sc.blocking.length) {') >= 0 && body.indexOf('refreshFails(clean.fail)') >= 0;
    })());
const wa = require('../../scripts/tenonrail-workflow-audit.cjs');
const waSrcText = read('scripts/tenonrail-workflow-audit.cjs');
    /* K69—K80＝CLEAN-REPORT-EXEMPT-ZEROFACE（11-05）：清洁报告自证豁免＋A21 一轮 clean 次数。
       区间那一族仍走上面那棵真 git 仓（自造提交、真跑 merge-base／rev-list／diff-tree）；
       A21 那一族走注入的 git 取数面（判定本体住在 tenonrail-workflow-audit，本处只转调，不另算一份）。 */
    const RB = hHead();
    const CR1 = hCommit('收尾笔：只把 clean 报告写进 HEAD', {
      'regression/manifests/ci-clean-smoke.json': JSON.stringify({ head: RB, total: E.incloud, fail: [] })
    });
    pass('K69 形一：区间只含"把报告自己写进 HEAD"那一笔 ⇒ 零判据面放行、那一枚逐字打 face=clean-report-exempt（不许静默当 docs-only），两把锁与 check3 的 evidence 都点名到它，且 clean 一次没跑', (function () {
      hClr();
      const rg = tool.zeroFaceRange({ head: RB }, hHead(), hDeps());
      const dp = hDeps({ report: { head: RB, total: E.incloud, fail: [] } });
      const why = tool.writeOne(HPLAN, 'exit=0 suites=90', dp);
      const g = hRead(HLOCK_GAP);
      const c = hRead(HLOCK_CHK);
      return rg.ok === true && rg.shas.length === 1 && rg.shas[0] === CR1
        && !!rg.shas.faces && rg.shas.faces[CR1] === tool.FACE_CLEAN_REPORT
        && why === '' && dp.calls.clean === 0
        && g.indexOf('headRangeSha=' + CR1 + ' face=clean-report-exempt') >= 0
        && c.indexOf('headRangeSha=' + CR1 + ' face=clean-report-exempt') >= 0
        && c.indexOf('headCleanReport=' + CR1) >= 0
        && c.indexOf('headZeroFace=' + CR1) >= 0;
    })());
    const RF1 = hCommit('形二：改一枚本地套件', { 'regression/local/anything.cjs': "'use strict';\n" });
    pass('K70 形二（反棘轮那一支）：区间里混一枚 regression/local/** 的笔 ⇒ 仍 ok:false、why 逐字含「碰判据面」并把那一枚文件名点名——开了豁免也不许把整个 regression/ 放过', (function () {
      const rg = tool.zeroFaceRange({ head: RB }, hHead(), hDeps());
      return rg.ok === false && rg.why.indexOf('碰判据面') >= 0
        && rg.why.indexOf(RF1) >= 0 && rg.why.indexOf('regression/local/anything.cjs') >= 0;
    })());
    const RF2 = hCommit('形三：改一枚闸件', { 'scripts/tenonrail-夹具-exempt.cjs': 'module.exports = {};\n' });
    pass('K71 形三：报告笔＋闸件笔同区间 ⇒ 仍 ok:false（豁免只让报告那一枚过关，混进判据面就整段不放行）', (function () {
      const rg = tool.zeroFaceRange({ head: RB }, hHead(), hDeps());
      return rg.ok === false && rg.why.indexOf('碰判据面') >= 0 && rg.why.indexOf(RF2) >= 0;
    })());
    pass('K72 豁免只认那一枚精确路径：同目录别的清单照旧算判据面，报告路径本身不算（isCleanReportPath 只此一枚判定）', (function () {
      return tool.isCleanReportPath('regression/manifests/ci-clean-smoke.json') === true
        && tool.isJudgeFace('regression/manifests/ci-clean-smoke.json') === false
        && tool.isCleanReportPath('regression/manifests/ci-subset.json') === false
        && tool.isJudgeFace('regression/manifests/ci-subset.json') === true
        && tool.isJudgeFace('regression/local/anything.cjs') === true
        && tool.isCleanReportPath('docs/wip/_队列.json') === false;
    })());
    pass('K73 反锁③加强：把锁里那一枚的面改回 docs-only ⇒ rangeShaMiss 必须点名那一枚（旧形只比前缀＝面写错也照签）', (function () {
      hClr();
      const a = tool.writeOne(HPLAN, 'exit=0 suites=90', hDeps({ report: { head: RB, total: E.incloud, fail: [] } }));
      const full = hRead(HLOCK_CHK);
      const line = 'headRangeSha=' + CR1 + ' face=clean-report-exempt';
      const wrong = 'headRangeSha=' + CR1 + ' face=docs-only';
      hw(HLOCK_CHK, full.split('\n').map(function (l) { return l === line ? wrong : l; }).join('\n'));
      const miss = tool.rangeShaMiss(hRead(HLOCK_CHK), (function () { const arr = [CR1]; arr.faces = (function () { const o = {}; o[CR1] = tool.FACE_CLEAN_REPORT; return o; })(); return arr; })());
      const okForm = tool.rangeShaMiss(line + '\n', (function () { const arr = [CR1]; arr.faces = (function () { const o = {}; o[CR1] = tool.FACE_CLEAN_REPORT; return o; })(); return arr; })());
      return a === '' && miss.length === 1 && miss[0] === CR1 && okForm.length === 0;
    })());
    pass('!/豁免写成前缀那一形（k.indexOf(「regression/manifests/」)）/ 前缀豁免必红：豁免只许等于 CLEAN 常量，目录一开就把 ci-subset 一类清单全放过', (function () {
      return !/k\.indexOf\('regression\/manifests\/'\)/.test(src) && !/indexOf\(CLEAN\)/.test(src)
        && src.indexOf('=== CLEAN;') >= 0;
    })());
    pass('!/在豁免处重抄那串路径字面/ 手抄必红：报告路径在闸件正文里只许一枚字面（CLEAN 常量那一枚），豁免处再抄一遍早晚会漂', (function () {
      return (src.match(/regression\/manifests\/ci-clean-smoke\.json/g) || []).length === 1
        && src.indexOf("const CLEAN = 'regression/manifests/ci-clean-smoke.json';") >= 0;
    })());
    const LK1 = '本轮开锁时间: 2026-11-05 01:00:00\n当前项: 夹具刀\n收尾删锁: 是\n';
    function a21Log(rows) {
      return rows.map(function (r) { return r[0] + '\u001f' + r[1] + '\u001f' + r[2]; }).join('\n');
    }
    function a21Deps(o) {
      const lock = o.lock == null ? LK1 : o.lock;
      const log = o.log || '';
      return {
        root: hRoot,
        calls: { clean: 0, git: 0 },
        run: function (cmd, a) {
          if (cmd === 'git' && a && a[0] === 'log') { this.calls.git += 1; return { status: 0, stdout: log }; }
          return hg(a || []);
        },
        read: function (rel) { return String(rel).indexOf('_托管.lock') >= 0 ? lock : hRead(rel); },
        readJson: function (rel) { return JSON.parse(hRead(rel)); },
        head: hHead
      };
    }
    const ROW1 = ['aaaa1111', '2026-11-05T01:20:00+08:00', 'docs(158 轮收尾笔·报告入库)'];
    const ROW2 = ['bbbb2222', '2026-11-05T01:41:00+08:00', 'docs(158 轮收尾第二笔·又跑一次全量)'];
    const ROWP = ['cccc3333', '2026-11-05T01:52:00+08:00', 'feat(发版预检·五检后重跑 clean)'];
    pass('K74 A21 形一：本轮只跑一次全量 clean（报告笔一枚）⇒ 判定 ok、a21Block 退空串、writeOne 照签（牙齿不咬合规轮）', (function () {
      const v = wa.cleanRunsJudge(LK1, { git: function () { return a21Log([ROW1]); }, names: [], mtime: function () { return null; } });
      hClr();
      const dp = a21Deps({ report: null, log: a21Log([ROW1]) });
      const blocked = tool.a21Block(dp);
      return v.kind === 'ok' && v.runs === 1 && v.cap === 1 && blocked === '';
    })());
    pass('K75 A21 形二：同轮两笔报告入库 ⇒ 判定红、红语点名第二次那一枚的时刻与短 SHA，并把处置命令逐字带全（--batch／影响子集／六把同族）；a21Block 同形返回那句', (function () {
      const v = wa.cleanRunsJudge(LK1, { git: function () { return a21Log([ROW1, ROW2]); }, names: [], mtime: function () { return null; } });
      const dp = a21Deps({ log: a21Log([ROW1, ROW2]) });
      const blocked = tool.a21Block(dp);
      return v.kind === 'red' && v.runs === 2 && v.cap === 1
        && v.redText.indexOf(ROW2[1]) >= 0 && v.redText.indexOf(ROW2[0].slice(0, 8)) >= 0
        && v.redText.indexOf('--batch') >= 0 && v.redText.indexOf('tenonrail-impact-subset.cjs') >= 0
        && v.redText.indexOf('六把同族') >= 0 && blocked === v.redText;
    })());
    pass('K76 A21 形三：两笔里有一笔落在发版预检段（subject 实物命中，不认自述）⇒ 上限抬到 2 放行；同形跑到第三笔仍红', (function () {
      const two = wa.cleanRunsJudge(LK1, { git: function () { return a21Log([ROW1, ROWP]); }, names: [], mtime: function () { return null; } });
      const three = wa.cleanRunsJudge(LK1, { git: function () { return a21Log([ROW1, ROWP, ROW2]); }, names: [], mtime: function () { return null; } });
      return two.kind === 'ok' && two.pre === true && two.cap === 2 && two.runs === 2
        && three.kind === 'red' && three.cap === 2 && three.runs === 3;
    })());
    pass('K77 A21 取数不足那一形：无锁或锁缺「本轮开锁时间」行 ⇒ kind=na、a21Block 返回空串（读不到不咬人），但绝不返回 ok＝不许把 NA 当绿', (function () {
      const na = wa.cleanRunsJudge('当前项: 夹具刀\n', { git: function () { return a21Log([ROW1, ROW2]); }, names: [], mtime: function () { return null; } });
      const dp = a21Deps({ lock: '当前项: 夹具刀\n', log: a21Log([ROW1, ROW2]) });
      return na.kind === 'na' && na.runs === 0 && String(na.lockOpenAt).indexOf('NA') === 0 && tool.a21Block(dp) === '';
    })());
    pass('K78 两值取 max 不加总：报告笔一枚＋日志两枚 ⇒ runs=2 红（加总就会数成三跑＝假红放大）；只有一枚日志、区间零报告笔 ⇒ runs=1 绿（两腿都能单独取证）', (function () {
      const v = wa.cleanRunsJudge(LK1, {
        git: function () { return a21Log([ROW1]); },
        names: ['clean-158.log', 'clean-158b.log', 'other.log'],
        mtime: function (n) { return n === 'clean-158.log' || n === 'clean-158b.log' ? Date.parse('2026-11-05T01:30:00+08:00') : null; }
      });
      const one = wa.cleanRunsJudge(LK1, { git: function () { return ''; }, names: ['clean-158.log'], mtime: function () { return Date.parse('2026-11-05T01:30:00+08:00'); } });
      return v.kind === 'red' && v.runs === 2 && one.kind === 'ok' && one.runs === 1;
    })());
    pass('K79 代价链在位：A21 前置在 writeOne 与 batchAll 两支各一处、批量那支红时汇总行逐字带「A21 挡下」（红不退就落不了笔）', (function () {
      const i1 = src.indexOf('function writeOne(planRel, evidence, deps)');
      const b1 = src.slice(i1, src.indexOf('\nfunction ', i1 + 1));
      const i2 = src.indexOf('function batchAll(list, deps)');
      const b2 = src.slice(i2, src.indexOf('\nfunction ', i2 + 1));
      return b1.indexOf('const a21 = a21Block(deps);') >= 0 && b1.indexOf('if (a21) return a21;') >= 0
        && b2.indexOf('const a21 = a21Block(d);') >= 0 && b2.indexOf('整批不签＝A21 挡下') >= 0
        && (src.match(/a21Block\(/g) || []).length === 3;
    })());
    pass('!/A21 阈值写成 1 之外的常量形/ 阈值手改必红：上限只许住在两枚常量里（普通轮 1、发版预检 2），判定本体用 runs > cap 比较、不许把 2 或 0 写进比较式', (function () {
      const w = waSrcText;
      return w.indexOf('const A21_MAX_RUNS = 1;') >= 0 && w.indexOf('const A21_MAX_RUNS_PRECHECK = 2;') >= 0
        && w.indexOf('const cap = pre ? A21_MAX_RUNS_PRECHECK : A21_MAX_RUNS;') >= 0
        && w.indexOf('if (runs > cap)') >= 0
        && !/runs\s*>\s*[0-9]/.test(w) && !/runs\s*>=\s*[0-9]/.test(w);
    })());
    pass('!/把 A21 红语里的处置命令删掉/ 删处置必红：红语三段（轮末改用 --batch／刀笔后只跑影响子集／六把同族）逐段在位，且 NA 那一支仍显形不静默', (function () {
      const w = waSrcText;
      return w.indexOf('处置＝轮末改用 node scripts/tenonrail-knife-postflight.cjs --batch 一次签完') >= 0
        && w.indexOf('刀笔后只跑影响子集') >= 0 && w.indexOf('＋六把同族件') >= 0
        && w.indexOf("warn('A21 一轮 clean 次数'") >= 0
        && w.indexOf('auditCleanRuns();') >= 0;
    })());
    pass('K81 A21 第三腿：本轮入库一枚报告笔＋盘上报告 at 更晚 ⇒ 判两跑红，且"第二次"那一格逐字写成「盘上报告 at …（写了没入库的那一跑）」——157 轮那种"跑两次、收尾只入库一次"就靠这一腿抓（另一腿单用会漏）', (function () {
      const late = wa.cleanRunsJudge(LK1, { git: function () { return a21Log([ROW1]); }, names: [], mtime: function () { return null; }, reportAt: '2026-11-05T01:29:01.558Z' });
      const same = wa.cleanRunsJudge(LK1, { git: function () { return a21Log([ROW1]); }, names: [], mtime: function () { return null; }, reportAt: ROW1[1] });
      const none = wa.cleanRunsJudge(LK1, { git: function () { return a21Log([ROW1]); }, names: [], mtime: function () { return null; } });
      return late.kind === 'red' && late.runs === 2 && late.redText.indexOf('盘上报告 at') >= 0
        && late.redText.indexOf('写了没入库的那一跑') >= 0 && same.kind === 'ok' && same.runs === 1 && none.kind === 'ok' && none.runs === 1;
    })());
    pass('K82 第三腿不许数翻倍：本轮一枚都没入库（rows 空）而盘上有 at ⇒ 只算一跑绿（没有"已入库的最后一枚"可比，多算就成了拿盘上文件当第二跑的假红）', (function () {
      const v = wa.cleanRunsJudge(LK1, { git: function () { return ''; }, names: [], mtime: function () { return null; }, reportAt: '2026-11-05T01:29:01.558Z' });
      return v.kind === 'ok' && v.runs === 1;
    })());
    pass('K83 必改字面清点（§4.2-127 的"申报与实物相符"那一维）：§逻辑链 与 §自测回归 点到的每一枚必改字面，都必须在落刀后的两份磁盘实物正文里逐枚在位，一枚不缺', (function () {
      const waText = fs.readFileSync(path.join(repoRoot(), 'scripts/tenonrail-workflow-audit.cjs'), 'utf8');
      const needPf = ['isCleanReportPath(p)', "FACE_CLEAN_REPORT = 'clean-report-exempt'", "FACE_DOCS_ONLY = 'docs-only'",
        'faces[shas[i]] = FACE_CLEAN_REPORT', 'shas.faces = faces', 'rangeShaLines(shas)', 'a21Block(deps)',
        'headCleanReport=', 'cleanRunsJudge', 'zeroFaceRange', 'rangeShaMiss'];
      const needWa = ['A21_MAX_RUNS = 1', 'A21_MAX_RUNS_PRECHECK = 2', 'A21_CLEAN_REL', 'A21_TMP_PREFIX', 'A21_PRECHECK_RE',
        'a21LockOpenMs(lockText)', 'a21GitRows(git, sinceIso, rel)', 'a21TmpRows(ctx, sinceMs)',
        'cleanRunsJudge(lockText, ctx)', 'auditCleanRuns()'];
      const missPf = needPf.filter(function (t) { return src.indexOf(t) < 0; });
      const missWa = needWa.filter(function (t) { return waText.indexOf(t) < 0; });
      return missPf.length === 0 && missWa.length === 0;
    })());
    pass('K84 反锁⑥：A21 的两条 fail-closed 出口都真在位——读不到开锁时刻就 NA（不许当 0 跑当绿）、git 取数退非零也留 NA 枝；并把"豁免写成前缀"与"阈值写进比较式"两种坏形各钉一枚源码反证', (function () {
      const waText = fs.readFileSync(path.join(repoRoot(), 'scripts/tenonrail-workflow-audit.cjs'), 'utf8');
      const body = waText.slice(waText.indexOf('function cleanRunsJudge(lockText, ctx)'), waText.indexOf('function auditCleanRuns()'));
      return body.indexOf("if (startMs == null) return { kind: 'na'") >= 0
        && body.indexOf('a21GitRows') >= 0 && body.indexOf('a21TmpRows') >= 0
        && !/runs\s*>\s*[0-9]/.test(body)
        && !/k\.indexOf\('regression\/manifests\/'\)/.test(src) && !/indexOf\(CLEAN\)/.test(src);
    })());
  } finally {
    fs.rmSync(scopeRoot, { recursive: true, force: true });
  }
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/knife-postflight', run: run };
if (require.main === module) {
  run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
}

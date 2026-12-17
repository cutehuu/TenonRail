'use strict';
/**
 * 防红：分流器与落刀机退出码（2026-11-23）
 *
 * 为什么要有这把：本会话我把七台机器的入口用错至少五次（稿路径当位置参数、拿 legacy-apply 补账、
 * 改 scripts/ 却想套写稿机、直接 git commit 绕开落刀机、发版在对话里同步等）。每次都是十几分钟后
 * 才发现走错台。根因不是记性，是**没有唯一指路处**——所以加了 tenonrail-machine-router.cjs。
 * 本件钉住：① 六条路都在且各给「唯一正路 + 禁止 + 防红」；② 落刀机/修红器/发版链退出都带类型行；
 * ③ router 认不出落点时不许瞎猜（要 exit 3 交人判）。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }

async function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const router = require(path.join(ROOT, 'scripts/tenonrail-machine-router.cjs'));
  const ids = (router.ROUTES || []).map(function (r) { return r.id; });
  const want = ['product', 'machine', 'draft', 'release', 'audit', 'clean'];
  pass('分流器六条类别路齐', want.every(function (id) { return ids.indexOf(id) >= 0; }), '实有 ' + ids.join(','));
  /* 2026-11-30 主人令「零件工具都接好，不许硬编码清单」：
     原来只验六条，导致 tenonrail-pathfinder 在册却指不到——加探针被误指写稿机。
     现在验：① 两册派生路由真接上（96 零件/235 工具）；② 关键意图指到对的工具。 */
  const reg = require(path.join(ROOT, 'scripts/lib/tenonrail-router-registry.cjs'));
  const derived = router.DERIVED || [];
  /* 2026-11-30 止血后的正确口径：册派生**只作候选提示、不作指路**。
     实测 2-gram 会乱指（"重建镜像"→设备映射），错误指路比认不出更危险——
     指路只用 6 条可靠类别路由，认不出即 exit 3 交人判；派生候选标"未验证"给人参考。 */
  pass('指路只用可靠类别路由（派生不混入指路）',
    (router.ALL_ROUTES || []).length === 6 && derived.length > 50,
    '指路 ' + (router.ALL_ROUTES || []).length + ' 条 / 派生候选 ' + derived.length + ' 条');
  pass('册派生候选可读（两册接线没断，待结构化 intents 后升级为指路）', (function () {
    const a = reg.audit();
    return a.partDerived >= 90 && a.toolDerived > 0;
  })());
  pass('「加探针」候选里有探路者（给人确认用，不自动指）', (function () {
    const hits = derived.filter(function (r) { return reg.intentHits('加探针', r._trigger); });
    return hits.some(function (r) { return /pathfinder/.test(r.id + r.entry); });
  })());
  pass('认不出落点 = 交人判，不拿候选硬指（不乱指护栏）', (function () {
    const src = read('scripts/tenonrail-machine-router.cjs');
    return /候选（仅参考·未验证/.test(src) && /RED_NEEDS_SESSION/.test(src);
  })());
  pass('每条路都给「唯一正路＋禁止＋防红」', (router.ROUTES || []).every(function (r) {
    return r.entry && r.steps && r.steps.length && r.forbid && r.forbid.length && r.guard;
  }));
  pass('产品件的正路是写稿机→落刀机（不是单写者）', (function () {
    const r = router.ROUTES.filter(function (x) { return x.id === 'product'; })[0] || {};
    return /写稿机 → 落刀机/.test(String(r.entry || '')) && /tenonrail-kickoff-cut/.test(String((r.steps || []).join(' ')));
  })());
  const routerSrc = read('scripts/tenonrail-machine-router.cjs');
  pass('分流器不写盘、不调机器（只指路）',
    !/fs\.writeFileSync|child_process|spawnSync/.test(routerSrc));
  pass('认不出落点 = 交人判（不猜）', /RED_NEEDS_SESSION/.test(routerSrc));
  const cut = read('scripts/tenonrail-plan-cut.cjs');
  pass('落刀机退出带类型行且不再用 1 表示「校验未过」',
    /EXIT\.emit\(EXIT\.CODES\.RED_NEEDS_SESSION/.test(cut)
    && /process\.on\('exit'/.test(cut)
    && !/process\.exit\(allOk \? 0 : 1\)/.test(cut));
  const rep = read('scripts/tenonrail-red-repair-machine.cjs');
  pass('修红器 --ack 被拒＝BLOCKED(7) 且有类型行', /EXIT\.CODES\.BLOCKED/.test(rep) && /EXIT\.emit\(/.test(rep));
  const rel = read('scripts/tenonrail-release-auto.cjs');
  pass('发版链退出带类型行（红/超时/被挡/真坏分开）',
    /EXIT\.CODES\.RED_NEEDS_SESSION/.test(rel) && /EXIT\.CODES\.RED_DELIVERY_TIMEOUT/.test(rel)
    && /EXIT\.CODES\.BROKEN/.test(rel));
  /* 2026-11-23 实证：两个 watcher 同时在跑 ⇒ 两条链抢 git ⇒ `Another git process seems to be
     running` ⇒ preflight seal-commit 红、整轮白跑。发版是全机唯一资源，必须有单飞锁。 */
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tenonrail-router-release-lock-'));
  const { claimRelease } = require('../../scripts/lib/tenonrail-deploy-state.cjs');
  const keys = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_PREFIX'];
  const before = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  keys.forEach(key => { delete process.env[key]; });
  let first;
  try {
    const init = require('child_process').spawnSync('git', ['init', '--quiet'], { cwd: tmp, encoding: 'utf8' });
    if (init.status !== 0) throw new Error('单飞夹具未得到独立 Git 根：' + String(init.stderr || init.error || ''));
    first = await claimRelease(tmp, 'admission');
    let secondRejected = false;
    try { const release = await claimRelease(tmp, 'admission'); await release(); }
    catch (error) { secondRejected = error.code === 'EADDRINUSE'; }
    const worker = await claimRelease(tmp, 'pipeline');
    await worker();
    pass('发版入口真实拒第二个同角色实例，编排角色可取得自己的锁',
      secondRejected && /claimRelease\(ROOT, 'admission'\)/.test(rel) && /claimRelease\(ROOT, 'pipeline'\)/.test(rel)
        && /EXIT\.CODES\.INTERRUPTED/.test(rel));
  } finally {
    if (first) await first();
    for (const key of keys) if (before[key] !== undefined) process.env[key] = before[key];
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  /* 2026-11-23 落刀机漏洞 #6：单跑 --apply 时 cut-guard／postflight／审结／入库都不在链上，
     等于绕开三审三核。plan-cut 只认开工链给的 TENONRAIL_VIA_KICKOFF 标记，否则 BLOCKED(7)。 */
  const cutSrc = read('scripts/tenonrail-plan-cut.cjs');
  const kick = read('scripts/lib/tenonrail-kickoff-cut.cjs');
  pass('落刀机：单跑 --apply 被挡（只认开工链标记，另有显式放行口）',
    /TENONRAIL_VIA_KICKOFF/.test(cutSrc) && /EXIT\.CODES\.BLOCKED/.test(cutSrc) && /--allow-bare-apply/.test(cutSrc)
    && /TENONRAIL_VIA_KICKOFF: '1'/.test(kick));
  return { name: 'local/machine-router', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/machine-router', run: run };
if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (l) { console.log(l); });
    process.exit(r.ok ? 0 : 1);
  }).catch(function (e) { console.error(e.message); process.exit(1); });
}

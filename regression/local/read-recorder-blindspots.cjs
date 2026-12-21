'use strict';
/* tenonrail:suite-machine seed=2026-11-24T17:54:31.872Z */
/**
 * read-recorder-blindspots —— 锁 2c 三盲区根治：子进程回写 / 探询入轨 / SKIP generated 标
 *
 * 来历：发版机手册 §2c（2026-11-25）根治计划第一步「旁听版」——只加字段，rail 暂不读旧口径。
 * 负向夹具（验收第 1 条）：套件 spawn 子进程用运行时拼出的路径读 content/…，
 *   子进程经 TENONRAIL_RECORD_PARENT 追加一行，父 dump 合并后 reads2 含产品路径 ⇒ rail 判 ship。
 *
 * 边界：只钉记录器侧的三字段与开关；rail 切 reads2 是第三步，本件不提前钉。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const ROOT = repoRoot();

function read(rel) {
  const p = path.join(ROOT, String(rel).replace(/\\/g, path.sep));
  /* 读不到返回 null（交判据判红）；用三元式，避开 `if (!x) return` 的静默跳过禁形。 */
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond, detail) {
    if (cond) lines.push('[OK] ' + name + (detail ? '　' + detail : ''));
    else { ok = false; lines.push('[FAIL] ' + name + (detail ? '　' + detail : '')); }
  }

  const SRC = read('scripts/lib/tenonrail-read-recorder.cjs') || '';
  pass('① 记录器在盘', !!SRC);
  /* 读不到盘就判红：用短路返回对象，不用 `if (!x) return`（那是套件机的静默跳过禁形）。 */
  if (SRC === '') return { ok: false, lines: lines, name: 'local/read-recorder-blindspots' };
  const rec = require(path.join(ROOT, 'scripts/lib/tenonrail-read-recorder.cjs'));

  /* ── 三字段（旁听版） ── */
  pass('② reads2／productProbes／generated 三字段都产出',
    /reads2:\s*kinds\.reads2/.test(SRC) && /productProbes:\s*kinds\.productProbes/.test(SRC)
    && /generated:\s*kinds\.generated/.test(SRC));
  pass('③ reads2＝内容读 ∪ 子进程回写（不是只取其一）',
    /concat\(child\[k\]/.test(SRC) && /Object\.keys\(child\)/.test(SRC));
  /* 反锁：三字段不许并进 suites——并进去会让 generated／探询触发「读集变了」每轮全量 */
  pass('反锁①：generated 独立记、不写进普通 map（不触发增量重跑）',
    /pushInto\(generatedMap, current, raw\)/.test(SRC)
    && !/pushInto\(map, current, raw\);\s*\n\s*pushInto\(generatedMap/.test(SRC));
  pass('反锁②：探询有 ≤50 上限（不让 existsSync 噪声撑爆 labels）',
    rec.constants.PROBE_CAP === 50 && /set\.length < PROBE_CAP/.test(SRC));

  /* ── 子进程回写：注入变量 + 追加格式 ── */
  pass('④ 盲区①：spawn 注入 TENONRAIL_RECORD_PARENT／TENONRAIL_RECORD_SUITE',
    /env\.TENONRAIL_RECORD_PARENT\s*=/.test(SRC) && /env\.TENONRAIL_RECORD_SUITE\s*=/.test(SRC)
    && /injectChildEnv/.test(SRC));
  pass('⑤ 盲区①：子进程退出追加一行 JSON（child.suite/read/productProbes）',
    /fs\.appendFileSync\(parentDump/.test(SRC) && /child:\s*\{\s*suite:/.test(SRC));
  pass('⑥ 不向孙进程传回写（清掉子进程自己的 TENONRAIL_RECORD_READS）',
    /delete env\.TENONRAIL_RECORD_READS/.test(SRC));

  /* ── 开关（回滚不碰套件） ── */
  pass('⑦ 回滚开关 TENONRAIL_RECORD_SPAWN／TENONRAIL_RECORD_PROBE 都在',
    /TENONRAIL_RECORD_SPAWN/.test(SRC) && /TENONRAIL_RECORD_PROBE/.test(SRC)
    && rec.constants.SPAWN_ON === true && rec.constants.PROBE_ON === true);

  /* ── 负向夹具：子进程回写一行 → reads2 合并出产品路径 → rail 判 ship ── */
  (function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-recorder-2c-'));
    const dump = path.join(dir, 'parent.json');
    try {
      pass('⑧ 负向夹具初态：空 dump 读回 0 行', rec.readChildLines(dump).length === 0);
      fs.writeFileSync(dump, JSON.stringify({ suites: {}, read: {}, spawn: {}, reads2: {}, productProbes: {}, generated: {} }) + '\n');
      /* 模拟子进程用运行时拼路径读 content/… 后追加 */
      fs.appendFileSync(dump, JSON.stringify({ child: { suite: 'local/probe-child', read: ['content/js/runtime-built.js'], productProbes: [] } }) + '\n');
      const children = rec.readChildLines(dump);
      pass('⑨ 负向夹具：追加行被读回（子进程回写格式可解析）',
        children.length === 1 && children[0].suite === 'local/probe-child',
        '读到 ' + children.length + ' 行');
      pass('⑩ 负向夹具：回写的产品路径 ⇒ 判 ship（当前口径会判 machine 的那一形）',
        rec.lineOfReads(children[0].read) === true
        && rec.lineOfReads(['regression/local/probe-child.cjs']) === false);
      /* 半截行不许把读集污染 */
      fs.appendFileSync(dump, '{"child":{"suite":"broken"');
      pass('⑪ 半截追加行被跳过（子进程没写完不污染读数）', rec.readChildLines(dump).length === 1);
    } finally {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { void e; }
    }
  })();

  /* L2 真禁 */
  const self = fs.readFileSync(__filename, 'utf8');
  /* 精确禁形：`if (!x) return` 后直接给绿/静默退出才是跳过；`if (!SRC) return {ok:false}` 是正确判红。 */
  pass('反锁：本件不许读不到就静默放行', !/if \(!\w+\) return\s*(?:\{?\s*)?(?:true|0|;|\})/.test(self));
  pass('反锁：本件不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  pass('L2 读不到盘就判红（不许静默跳过）', SRC !== null);

  return { ok: ok, lines: lines, name: 'local/read-recorder-blindspots' };
}

module.exports = { name: 'local/read-recorder-blindspots', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}

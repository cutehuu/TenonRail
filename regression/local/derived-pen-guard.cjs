'use strict';
/* @forge-generated level=1 — 判据锻造机生成；登记时 suite-count 核此标记 */
/**
 * 机器例外只由release-commit子进程带TENONRAIL_DERIVED_AUTO旗标，派生笔识别旗标留痕放行，手改派生表（判据锻造机生成；等级 1）
 * 契约：机器例外只由release-commit子进程带TENONRAIL_DERIVED_AUTO旗标，派生笔识别旗标留痕放行，手改派生表
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const ROOT = repoRoot();
  const lines = []; let ok = true;
  function pass(name, cond, detail) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
    if (!cond) ok = false;
  }

  /* 行为级：真调派生笔 guardWithSources，验机器例外与手改禁令两面都成立。 */
  const pen = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-derived-pen.cjs'));
  const derived = 'regression/manifests/sweep-hosts.json';
  const saved = process.env.TENONRAIL_DERIVED_AUTO;
  let noFlag, withFlag;
  try {
    delete process.env.TENONRAIL_DERIVED_AUTO;
    noFlag = pen.guardWithSources([derived]);
    process.env.TENONRAIL_DERIVED_AUTO = '1';
    withFlag = pen.guardWithSources([derived]);
  } finally {
    if (saved === undefined) delete process.env.TENONRAIL_DERIVED_AUTO;
    else process.env.TENONRAIL_DERIVED_AUTO = saved;
  }
  pass('手改派生表（无旗标）必拒', noFlag && noFlag.ok === false && noFlag.blocked.length > 0);
  pass('机器例外（旗标）放行且留痕', withFlag && withFlag.ok === true
    && withFlag.auto === true && /机器自动重生成/.test(String(withFlag.why || '')));
  /* 变异自证：源+表同笔仍放行、非派生表仍放行——例外没放宽到别的情形 */
  const withSource = pen.guardWithSources([derived, 'scripts/tenonrail-sweep-hosts.cjs']);
  const nonDerived = pen.guardWithSources(['scripts/lib/tenonrail-new.cjs']);
  pass('变异自证：源+表同笔仍放行（例外没吃掉合法路径）', withSource && withSource.ok === true);
  pass('变异自证：非派生表仍放行', nonDerived && nonDerived.ok === true);
  /* 结构面：旗标只由 release-commit 子进程设置，不外泄到别处 */
  const rc = fs.readFileSync(path.join(ROOT, 'scripts', 'tenonrail-release-commit.cjs'), 'utf8');
  pass('旗标只在 release-commit 设置（子进程 env，不外泄）',
    /TENONRAIL_DERIVED_AUTO:\s*'1'/.test(rc) && (rc.match(/TENONRAIL_DERIVED_AUTO/g) || []).length === 1);

  /* 2026-11-27 主人令「派生笔是工具不是闸」：提交钩调 syncStaged 主动重生成+add，
     不再 guardWithSources 拒提交+指路。反向锁：钩里不许再出现拒提交的旧形态。 */
  const dry = pen.syncStaged(['regression/manifests/sweep-hosts.json'], { dryRun: true });
  const sw = fs.readFileSync(path.join(ROOT, 'scripts', 'tenonrail-single-writer.cjs'), 'utf8');
  pass('工具形态：syncStaged 按登记 regen 重生成（不拒）',
    dry.ok === true && (dry.synced || []).some(function (x) {
      return /--write|--sync/.test(x.regen || '');
    }));
  pass('提交钩用 syncStaged + add，不再拒提交',
    /pen\.syncStaged\(staged\)/.test(sw) && /'add', '--', x\.file/.test(sw)
    && !/pen\.guardWithSources\(staged\)/.test(sw)
    && !/\[派生笔\] 拒绝提交/.test(sw));

  return { name: 'local/derived-pen-guard', ok: ok, lines: lines };
}
module.exports = { name: 'local/derived-pen-guard', run: run };

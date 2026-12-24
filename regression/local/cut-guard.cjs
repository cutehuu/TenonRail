/**
 * 开刀守卫 §4.2-575。
 * 防：清单外产品文件混进开刀 diff。
 * 防：精确实现目标字面未落地就发版。
 * 防：PHP 只在 DEPLOY 不在 web-hotfiles。
 * 防：本件 spawn 带进化缓存的 gate 却不关缓存 —— 命中时 stdout 只剩一句「这条命令跑过」，
 *      而下面那条「home plan OK 文案」核的正是那句文案，于是全量红、单跑绿（2026-10-19 实撞，
 *      docs/鲁班锁-死枝真跑底数实施方案.md N7／§4.2-674；处置＝spawn 自带 TENONRAIL_EVOLVE_RERUN）。
 * 反锁镜像（与方案 §逻辑链／§实现细节／§自测回归 逐字节同）：
 *   !/tenonrail-plan-gate\.cjs'\), '--cut-guard', plan\],\s*\{ cwd: root, encoding: 'utf8' \}/
 *   !/if \(seen\[dep\]\) continue;[\s\S]{0,220}return out;/
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..', '..');
const guard = require(path.join(root, 'scripts/lib/tenonrail-plan-cut-guard.cjs'));
const OWN = String(fs.readFileSync(path.join(__dirname, 'cut-guard.cjs'), 'utf8'));
const EVOLVE_REL = path.join('scripts', 'lib', 'tenonrail-evolve-skip.cjs');

module.exports = {
  id: 'cut-guard',
  name: 'cut-guard',
  run() {
    const lines = [];
    let ok = true;
    function pass(name, cond) {
      if (cond) lines.push('[OK] ' + name);
      else {
        ok = false;
        lines.push('[FAIL] ' + name);
      }
    }
    const sc = guard.selfCheck();
    sc.lines.forEach(function (ln) { lines.push(ln); });
    pass('selfCheck', sc.ok);
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(),'rail-guard-'));
    try {
      const plan = path.join(dir,'sample.md');
      const execute = () => spawnSync(process.execPath,
        [path.join(root, 'scripts/tenonrail-plan-gate.cjs'), '--cut-guard', plan],
        {cwd:root,encoding:'utf8',env:{...process.env,TENONRAIL_EVOLVE_RERUN:'1'}});
      const missing = execute();
      pass('缺稿不可开刀',missing.status===1 && /读不到方案/.test(missing.stderr+missing.stdout));
      fs.writeFileSync(plan,'# 方案\n状态：未开刀\n');
      const inactive = execute();
      pass('未开刀明确告知跳过',inactive.status===0 && /开刀守卫跳过/.test(inactive.stdout));
      fs.writeFileSync(plan,'# 方案\n文档版本：2026-11-23b\n状态：已开刀\n## 精确实现\n');
      const invalid = execute();
      pass('已开刀内容不全必须拦截',invalid.status===1 && /开刀守卫|开刀/.test(invalid.stderr+invalid.stdout)
        && !/Error:|ENOENT/.test(invalid.stderr));
    } finally { fs.rmSync(dir,{recursive:true,force:true}); }
    // ---- 两条常设反锁（N7／§4.2-674 的落地处；本件就是被它咬过的那一把）----
    pass('反锁：本件的 gate spawn 不许退回"不带 env 的旧形状"（缓存命中即假红）',
      !/tenonrail-plan-gate\.cjs'\), '--cut-guard', plan\],\s*\{ cwd: root, encoding: 'utf8' \}/.test(OWN));
    pass('反锁：缓存失效面不许在扫完字面路径后就直接 return（require 图必须并进来）',
      !/if \(seen\[dep\]\) continue;[\s\S]{0,220}return out;/.test(
        String(fs.readFileSync(path.join(root, EVOLVE_REL), 'utf8'))));

    /* N5 审查分档：快档=单文件/单域且不碰契约/壳/api/版本清单；否则全档 */
    const cg = require(path.join(root, 'scripts/lib/tenonrail-plan-cut-guard.cjs'));
    pass('N5 分档：单文件判快档', cg.reviewTier('', ['content/js/a.js']).tier === 'fast');
    pass('N5 分档：同域多文件判快档', cg.reviewTier('', ['content/js/a.js', 'content/js/b.js']).tier === 'fast');
    pass('N5 分档：跨域判全档', cg.reviewTier('', ['content/js/a.js', 'content/player-shell/b.js']).tier === 'full');
    pass('N5 分档：动 contracts 判全档', cg.reviewTier('', ['includes/tenonrail_cross_repo_contract.php']).tier === 'full');
    pass('N5 分档：动 Java 壳判全档', cg.reviewTier('', ['mobile/android/app/src/main/java/X.java']).tier === 'full');
    pass('N5 分档：动 api 判全档', cg.reviewTier('', ['api/user-stats.php']).tier === 'full');
    pass('N5 分档：空清单判快档（纯闸刀）', cg.reviewTier('', []).tier === 'fast');
    return { ok: ok, lines: lines };
  },
};

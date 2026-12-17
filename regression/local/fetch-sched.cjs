'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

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
  const plan = read('docs/鲁班锁-全站拉取调度实施方案.md');
  const contracts = read('regression/domains/fetch-sched/contracts.json');
  pass('方案已开刀', /状态：刀 A、刀 B 已落地/.test(plan));
  pass('在飞最多 4', /在飞最多 4/.test(plan) && /在飞 ≤4/.test(plan));
  pass('空文案在方案里', /推荐加载失败/.test(plan) && /暂无动态/.test(plan) && /调度取消不写加载失败/.test(plan) && /还没有可播的随机作品/.test(plan));
  pass('合同与方案同一句', /推荐加载失败/.test(contracts) && /调度取消不写加载失败/.test(contracts));
  pass('DEPLOY_FILES 含 moments.php', /api\/moments\.php/.test(read('scripts/deploy-native-app-server.cjs')));
  pass('推荐超时仍是 12000', /12000/.test(read('content/js/tenonrailAbortFetch.js')));
  pass('方案禁止全站 dropUnsent 当目标', /禁止 `dropUnsent`/.test(plan));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/fetch-sched', run };

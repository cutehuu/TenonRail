'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const prod = fs.readFileSync(path.join(baseFor(root, 'content/js/tenonrailHomeRecommendApply.js'), 'content/js/tenonrailHomeRecommendApply.js'), 'utf8');
  const lockSrc = fs.readFileSync(path.join(root, 'regression/locks/debt-freeze.cjs'), 'utf8');
  pass('本批两处不再是空 catch', prod.indexOf('catch (ePool) {}') < 0 && prod.indexOf('catch (eAll) {}') < 0);
  pass('失败走已有拒绝出口', prod.indexOf("SdyAsyncFail.reject('rec-pool'") >= 0);
  pass('裸空基线现为 16', /catchEmptyBare:\s*16/.test(lockSrc));
  pass('裸空基线锁与现网同数', lockSrc.indexOf('catchEmptyBare: 16') >= 0);
  pass('防：旧基线 17 必须离开锁', lockSrc.indexOf('catchEmptyBare: 17') < 0);
  pass('锁里写了按文件钉住', lockSrc.indexOf('裸空按文件钉住') >= 0 && lockSrc.indexOf('content/js/tenonrailLoginModal.js') >= 0);
  const lockMod = require('../locks/debt-freeze.cjs');
  const rep = await lockMod.run();
  const joined = rep.lines.join('\n');
  pass('按文件钉住过了', joined.indexOf('[OK] content/js 非播放页裸空与钉住表一致') >= 0);
  pass('防：本批文件不许留空 catch', !/catch \(ePool\) \{\}/.test(prod));
  pass('防：不许把裸空改成 ignore 注释来过关', !/catch \(ePool\) \{ \/\* ignore \*\/ \}/.test(prod));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/debt-batch', run: run };

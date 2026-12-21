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

  const access = read('content/js/tenonrailAudioAccess.js');
  const abort = read('content/js/tenonrailAbortFetch.js');
  const php = read('api/report_listen.php');
  const app = read('content/js/tenonrailContentCore.js');
  const native = read('content/js/native/native-bootstrap.js');
  const works = read('content/js/tenonrailUserWorks.js');
  const plan = read('docs/鲁班锁-请求静默丢参体检实施方案.md');

  pass(
    '听时 fetchJson 交出 method 与 body',
    /method:\s*options\.method/.test(access) && /body:\s*options\.body/.test(access)
  );
  pass('flushReport 仍写 POST', /method:\s*'POST'/.test(access) && /report_listen\.php/.test(access));
  pass(
    '4xx 加回秒数并记 http',
    /_httpStatus/.test(access) && /http >= 400/.test(access) && /listen\.report/.test(access)
  );
  pass('AbortFetch 缺 method 时才 GET', /method:\s*opts\.method\s*\|\|\s*'GET'/.test(abort));
  pass('report_listen 非 POST 405', /!==\s*'POST'/.test(php) && /405/.test(php));
  pass(
    '目录 fetchJson 只收 url',
    /function fetchJson\(url\)/.test(app) && !/function fetchJson\(url,\s*opts\)/.test(app)
  );
  pass(
    'Native fetchJson 交出 method 与 body',
    /method:\s*opts\.method\s*\|\|\s*'GET'/.test(native) && /body:\s*opts\.body/.test(native)
  );
  pass(
    '用户作品 fetchJson 带上 opts',
    /function fetchJson\(url,\s*opts\)/.test(works) && /Object\.assign\(\s*\{\s*credentials:\s*'include'\s*\}\s*,\s*opts\s*\)/.test(works)
  );
  pass('方案在', /对照标准：docs\/鲁班锁-实施方案标准规范\.md/.test(plan));
  pass('方案写空态原文', /听时没报上/.test(plan) && /接口拒绝/.test(plan) && /不满一秒不上报/.test(plan));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/edge-fetch', run };

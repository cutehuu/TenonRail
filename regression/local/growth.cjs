'use strict';
/**
 * growth · 域内独立套件（无专属 JS，静态门面）
 *
 * 唯一 js 是个人中心装配壳，与 profile 共用。真实现在推荐官 PHP。
 * 本机没有 PHP 命令行，短路锁源码顺序：userId<=0 先 return，再 tenonrail_promoter_ensure。
 * 四条：
 *   ① 挂载：装配壳能加载，露出 SdyProfileCenter.kickNumbers；不跑 init；
 *   ② 禁形：query() 的 SQL 字面量里不得再拼接变量；
 *   ③ 禁形：不得把 password / token 拼进字符串；
 *   ④ 短路：is_active 在 userId<=0 时返回 false，这行在 ensure 之前。
 * 垫片只给加载期的 document.readyState 和 addEventListener。readyState 不是 complete，init 不进。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const REL_JS = 'content/js/profileCenterModule.js';
const REL_PHP = 'includes/tenonrail_promoter.php';

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel), rel);
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function slot(key) {
  return { had: Object.prototype.hasOwnProperty.call(globalThis, key), val: globalThis[key] };
}

function restore(saved) {
  Object.keys(saved).forEach(function (key) {
    if (!saved[key].had) delete globalThis[key];
    else globalThis[key] = saved[key].val;
  });
}

async function run() {
  const lines = [];
  const fails = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) { lines.push('[OK] ' + name); return; }
    ok = false;
    lines.push('[FAIL] ' + name);
    fails.push(name);
  }

  const php = read(REL_PHP);
  const saved = {
    window: slot('window'),
    document: slot('document'),
    SdyProfileCenter: slot('SdyProfileCenter')
  };

  try {
    globalThis.window = globalThis;
    let listened = 0;
    globalThis.document = {
      readyState: 'loading',
      addEventListener: function (ev) {
        if (ev === 'DOMContentLoaded') listened += 1;
      }
    };

    let center = null;
    let threw = false;
    try {
      require(path.join(repoRoot(), REL_JS));
      center = globalThis.SdyProfileCenter;
    } catch (e) {
      threw = true;
    }
    pass('装配壳可加载且暴露 kickNumbers，init 未进 DOM',
      !threw && !!center && typeof center.kickNumbers === 'function' && listened === 1);

    /* 禁形（纯 ASCII，必须以 !/…/.test() 起手；正则里不许含中文） */
    pass('禁形：query() 不得把变量拼进 SQL 字面量',
      !/\$pdo->query\s*\([^)]*\.\s*\$/.test(php));
    pass('禁形：不得拼接 password/token',
      !/\.\s*\$(?:password|token)\b/.test(php));

    pass('无效用户先返回，再碰推荐官表',
      /function tenonrail_promoter_is_active\(PDO \$pdo, int \$userId\): bool\s*\{\s*if \(\$userId <= 0\) \{\s*return false;\s*\}\s*tenonrail_promoter_ensure\(/.test(php));
  } finally {
    restore(saved);
  }

  return { ok: ok, lines: lines, fails: fails };
}

module.exports = { name: 'local/growth', run: run };

if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}

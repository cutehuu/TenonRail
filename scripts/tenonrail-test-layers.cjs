#!/usr/bin/env node
'use strict';
/**
 * 测试分层清单检查器（刀 3-5）：清单 regression/manifests/test-layers.json 与盘上实现对账。
 *
 *   node scripts/tenonrail-test-layers.cjs           # 对账，漂移退出 1
 *   node scripts/tenonrail-test-layers.cjs --json    # 机器可读
 *
 * 只读：不写任何文件。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const INVENTORY = path.join('regression', 'manifests', 'test-layers.json');

function countFiles(dir, match, exclude) {
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) return null;
  return fs.readdirSync(abs).filter(function (f) {
    if (exclude && exclude.indexOf(f) >= 0) return false;
    return f.indexOf(match) >= 0;
  }).length;
}

function registered(dir, file) {
  const src = fs.readFileSync(path.join(ROOT, 'regression', 'run.cjs'), 'utf8');
  const out = [];
  /* 2026-11-27 修假红：旧正则在整个文件里扫 require('./local/x.cjs')，把 run.cjs 头部
     「顶层 673 个 require('./local/x.cjs') 让 --only 也要加载全部套件」这段**注释里的示例字面**
     当成真注册 ⇒ test-layers S2 报「x.cjs 在盘上缺席」假红。与 unregistered-suite-gate:138
     同口径：只认行首空白 + require(...), + 行尾的真注册行，注释里的嵌在句中匹配不到。 */
  const re = new RegExp("^\\s*require\\('\\.\\/" + dir + "\\/([^']+)'\\),\\s*$", 'gm');
  let m;
  while ((m = re.exec(src))) out.push('regression/' + dir + '/' + m[1]);
  return Array.from(new Set(out));
}

function collect() {
  return {
    unit: countFiles('regression/unit', '.test.cjs'),
    'e2e-emu': countFiles('regression/emu/suites', '.cjs'),
    'e2e-remote': registered('remote').length,
    integration: registered('local').length,
    locks: countFiles('regression/locks', '.cjs', ['README.cjs']),
    registeredPaths: registered('local').concat(registered('remote')).concat(registered('locks'))
  };
}

function check(inv, actual, existsFn) {
  const errors = [];
  if (!inv || !Array.isArray(inv.layers)) {
    return ['清单不可解析或没有 layers 数组'];
  }
  if (inv.layers.length < 4) {
    errors.push('清单只声明了 ' + inv.layers.length + ' 层（单元/集成/端到端至少 4 层）');
  }
  const dirs = inv.layers.map(function (l) { return l.dir; });
  inv.layers.forEach(function (l) {
    if (!existsFn(l.dir)) errors.push('层 ' + l.id + ' 的目录不存在：' + l.dir);
    if (typeof l.files === 'number' && actual[l.id] !== l.files) {
      errors.push('层 ' + l.id + ' 文件数漂移：清单 ' + l.files + ' / 盘上 ' + actual[l.id]);
    }
  });
  /* 注册件必须落在已声明层目录内，且文件真实存在 */
  (actual.registeredPaths || []).forEach(function (p) {
    const inLayer = dirs.some(function (d) { return p.indexOf(d + '/') === 0; });
    if (!inLayer) {
      errors.push('注册件 ' + p + ' 不属于任何已声明层');
    }
    if (!existsFn(p)) errors.push('run.cjs 注册的套件文件在盘上缺席：' + p);
  });
  if (actual.integration === 0) errors.push('集成层注册数为 0（防 air 跑）');
  if (actual.locks === 0) errors.push('锁层文件数为 0（防 air 跑）');
  return errors;
}

function plan() {
  const inv = JSON.parse(fs.readFileSync(path.join(ROOT, INVENTORY), 'utf8'));
  const actual = collect();
  const errors = check(inv, actual, function (rel) {
    return fs.existsSync(path.join(ROOT, rel));
  });
  return { ok: errors.length === 0, errors: errors, actual: actual };
}

function main() {
  const json = process.argv.indexOf('--json') >= 0;
  let out;
  try {
    out = plan();
  } catch (e) {
    console.error('[分层] 读清单失败：' + e.message);
    process.exit(2);
  }
  if (json) {
    console.log(JSON.stringify(out, null, 2));
  } else if (out.ok) {
    console.log('[分层] 清单与盘上一致：unit=' + out.actual.unit +
      ' integration=' + out.actual.integration +
      ' locks=' + out.actual.locks +
      ' emu=' + out.actual['e2e-emu'] +
      ' remote=' + out.actual['e2e-remote']);
  } else {
    console.error('[分层] 漂移 ' + out.errors.length + ' 处：');
    out.errors.forEach(function (e) { console.error('  - ' + e); });
  }
  process.exit(out.ok ? 0 : 1);
}

module.exports = { check: check, collect: collect, plan: plan, INVENTORY: INVENTORY };

if (require.main === module) main();

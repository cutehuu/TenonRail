'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const { domainsFor } = require('../../scripts/lib/tenonrail-qa-path-map.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function extractFn(src, name) {
  const declRe = new RegExp('function\\s+' + name + '\\s*\\(', 'g');
  const all = String(src || '').match(declRe) || [];
  if (all.length !== 1) return '';
  const re = new RegExp('function\\s+' + name + '\\s*\\(');
  const m = re.exec(src);
  if (!m) return '';
  const start = m.index;
  const brace = src.indexOf('{', m.index);
  if (brace < 0) return '';
  let depth = 0;
  let mode = 'code';
  for (let i = brace; i < src.length; i++) {
    const c = src[i];
    const n = src[i + 1];
    if (mode === 'code') {
      if (c === '/' && n === '/') { mode = 'sline'; i++; continue; }
      if (c === '/' && n === '*') { mode = 'mline'; i++; continue; }
      if (c === "'") { mode = 'squote'; continue; }
      if (c === '"') { mode = 'dquote'; continue; }
      if (c === '`') { mode = 'template'; continue; }
      if (c === '{') depth++;
      else if (c === '}') {
        depth--;
        if (depth === 0) return src.slice(start, i + 1);
      }
      continue;
    }
    if (mode === 'sline') { if (c === '\n') mode = 'code'; continue; }
    if (mode === 'mline') {
      if (c === '*' && n === '/') { mode = 'code'; i++; }
      continue;
    }
    if (mode === 'squote' || mode === 'dquote' || mode === 'template') {
      if (c === '\\') { i++; continue; }
      if (
        (mode === 'squote' && c === "'")
        || (mode === 'dquote' && c === '"')
        || (mode === 'template' && c === '`')
      ) mode = 'code';
    }
  }
  return '';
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
  const choose = require('../lib/suite-select.cjs').selectShipSuitesWithReport;
  const src = read('regression/lib/suite-select.cjs');
  const runMain = read('regression/run.cjs');
  const orch = read('scripts/deploy-orchestrator.cjs');
  const body = extractFn(src, 'selectShipSuites');
  const map = { domains: [{ id: 'home', paths: ['content/js/home/'] }] };
  const box = { domainsFor: domainsFor, map: map };
  const examples = Object.freeze([Object.freeze({name:'always', always:true}),
    Object.freeze({name:'home', domains:['home']}), Object.freeze({name:'bare'})]);
  const full = choose(examples, [], map);
  pass('回归选择返回独立清单，原件保持不变', full.suites !== examples && examples.length === 3);
  const lock = require('child_process').spawnSync(process.execPath, [
    path.join(repoRoot(), 'regression/run.cjs'), 'local', '--only=locks/access-deny', '--print-selection',
  ], { cwd: repoRoot(), encoding: 'utf8', timeout: 30000 });
  const selection = (lock.stdout || '').match(/^TENONRAIL_SELECTION=(.+)$/m);
  pass('真实执行入口能点名锁套件', lock.status === 0 && selection
    && JSON.parse(selection[1]).some(name => /(^|\/)access-deny$/.test(name)));
  const keepRev = orch.indexOf('result.localRevision = readLocalRevision()');
  const baseAt = orch.indexOf("path.join(repoRoot, 'regression', 'ship-base.txt')");
  pass('ship-base 追加不替换', keepRev >= 0 && baseAt > keepRev && orch.indexOf('--changed-file=') >= 0);
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tenonrail-ship-baseline-'));
  try {
    const shipBase = path.join(dir, 'ship-base.txt');
    const earlier = '1'.repeat(40);
    const frozen = '2'.repeat(40);
    fs.writeFileSync(shipBase, earlier + '\n');
    const writeShipBase = require('../../scripts/deploy-orchestrator.cjs').writeShipBase;
    const bad = writeShipBase({ ok: true, archiveHead: frozen, steps: [{ id: 'verify', status: 'fail' }] },
      null, { file: shipBase });
    const kept = fs.readFileSync(shipBase, 'utf8').trim();
    const written = writeShipBase({ ok: true, archiveHead: frozen, head: '3'.repeat(40),
      steps: [{ id: 'verify', status: 'ok' }] }, null, { file: shipBase });
    pass('真实回执失败留原基准，通过只写已验收冻结提交',
      bad === false && kept === earlier && written === true && fs.readFileSync(shipBase, 'utf8').trim() === frozen);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  pass('名单含工作区改动', orch.indexOf("['diff', '--name-only', 'HEAD']") >= 0
    && orch.indexOf("['diff', '--name-only', '--cached']") >= 0);
  /* 2026-11-11：名单拆 product/docs 后入口改名 readShipChangedDetail（只在 product 为空时才用 all 兜底）。
     这条锁的本意没变——名单要在构建之前算出来、twins 已退役、mobile/www 不入名单。 */
  pass('名单先于构建，twins 已退役', (orch.indexOf('const detail = readShipChangedDetail(repoRoot);') >= 0
      || orch.indexOf('const changed = readShipChanged(repoRoot);') >= 0)
    && orch.indexOf('copyTwins(repoRoot)') < 0
    && orch.indexOf("rel.indexOf('mobile/www/')") >= 0);
  // 防：qa_local 卡一处就 throw，后面 virus/质量/door1/回归红点看不到，又整条重打
  pass('qa_local 记齐', /qa_local 记齐/.test(orch)
    && /gate FAIL:/.test(orch)
    && /async function gate\(/.test(orch)
    && orch.indexOf("gate('virus-clock'") >= 0
    /* 2026-11-23（O-2）：质检入口从 orchestrator 的 qa_local 挪到 preflight 的源码侧红线，
       这条判据跟着改指向（判据本意不变：qa_local 的子闸要记齐）。 */
    && /healQualityRedline/.test(read('scripts/tenonrail-deploy-preflight.cjs'))
    && orch.indexOf("gate('door1'") >= 0
    && orch.indexOf("'regression-local'") >= 0);
  pass('改动名单空仍按原顺序跑整包', full.report.reason === 'no-changed' && full.suites.length === examples.length
    && full.suites.every((test, i) => test === examples[i]));
  const partial = choose(examples, ['content/js/home/a.js'], map);
  pass('精确命中域时未标域套件仍跑', partial.suites.includes(examples[2]) && partial.suites.includes(examples[1]));
  pass('extractFn selectShipSuites 唯一', body.length > 40 && extractFn(src, 'selectShipSuites').length === body.length);
  pass('selectShipSuites', vm.runInNewContext(body + '\nselectShipSuites([], [], {domains:[]}).length', box) === 0);
  pass('always', vm.runInNewContext(body + '\nselectShipSuites([{always:true},{domains:["home"]},{name:"bare"}], ["content/css/content-app.css"], map).filter(function (s) { return s.always === true; }).length', box) === 1);
  pass('homeKept', vm.runInNewContext(body + '\nselectShipSuites([{always:true},{domains:["home"]},{name:"bare"}], ["content/js/home/a.js"], map).length', box) === 3);
  pass('bareKept', vm.runInNewContext(body + '\nselectShipSuites([{name:"bare"}], ["content/css/content-app.css"], map).length', box) === 1);
  // 防：suite-select 把空名单滤成 0 套，发版脚本跑空名单仍报绿，本次发版没跑任何套件就过了发版门
  pass('L2 禁止空改动丢光', src.indexOf('if (!changed.length) return []') < 0 && '!/if (!changed.length) return []/'.length > 10);
  // 防：suite-select 把 always 判反，通用套件在别的域改动时被过滤，发版时通用闸全不跑就被放行
  pass('L2 禁止丢掉通用套件', src.indexOf('if (s.always === true) return false') < 0 && '!/if (s.always === true) return false/'.length > 10);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/suite-domain-ship', run };

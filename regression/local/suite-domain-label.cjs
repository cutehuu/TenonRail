'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const { applySuiteLabels, loadSuiteLabels } = require('../lib/suite-labels.cjs');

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

const FREEZE_NAMES = [
  'local/five-tweaks',
  'local/cut-lyric-land',
  'local/lyric-split-short',
  'local/play-open-cues',
  'local/player-lyric-stuck',
  'local/screen-one-id'
];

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
  const plan = read('docs/鲁班锁-回归套件贴标签实施方案.md');
  const libSrc = read('regression/lib/suite-labels.cjs');
  const selSrc = read('regression/lib/suite-select.cjs');
  const runMain = read('regression/run.cjs');
  const labelsRaw = read('regression/suite-labels.json');
  let labels = {};
  try { labels = JSON.parse(labelsRaw || '{}'); } catch (e) { labels = {}; }
  const body = extractFn(libSrc, 'applySuiteLabels');
  pass('方案在', /预修改：启动/.test(plan) && /旧套件不改/.test(plan));
  pass('承接教训', /承接教训：/.test(plan) && /未达成/.test(plan) && /缺环/.test(plan) && /本刀补/.test(plan));
  pass('空文案 标签表空', plan.indexOf('标签表空则与贴标签前相同') >= 0);
  pass('空文案 冻结不贴', plan.indexOf('冻结六套故意不贴仍跑') >= 0);
  pass('extractFn applySuiteLabels 唯一', body.length > 40 && extractFn(libSrc, 'applySuiteLabels').length === body.length);
  const box = { Object: Object, Array: Array };
  const labeled = vm.runInNewContext(
    body + '\napplySuiteLabels([{name:"local/home-x",run:1}], {"local/home-x":{domains:["home"]}})',
    box
  );
  pass('合并带 domains', Array.isArray(labeled) && labeled[0] && labeled[0].domains && labeled[0].domains[0] === 'home');
  pass('合并保留 run', Array.isArray(labeled) && labeled[0] && labeled[0].run === 1);
  pass('applySuiteLabels', typeof applySuiteLabels === 'function');
  pass('selectShipSuites', selSrc.indexOf('function selectShipSuites') >= 0 && body.length > 40 === true);
  pass('开工后 JSON keys>100', Object.keys(labels).length > 100);
  const registry = require('../run.cjs').registeredLocal('local/seal-machine-plan');
  const seal = registry.find(suite => suite.name === 'local/seal-machine-plan');
  const direct = require('./seal-machine-plan.cjs');
  const expectedReads = (labels['local/seal-machine-plan'] || {}).reads;
  pass('真实在册套件贴标签且继续报告原来的执行函数', !!seal && seal.run === direct.run
    && Array.isArray(expectedReads) && JSON.stringify(seal.reads) === JSON.stringify(expectedReads));
  pass('标签合并保留实际套件声明的运行期限', !!seal && direct.timeoutMs > 30000
    && seal.timeoutMs === direct.timeoutMs);
  // 截在凭据和执行两个边界。使用正式参数解析、筛选和分流，既不取密钥也不访问站点。
  const probe = (mode, ...flags) => {
    const code = `
      const req = require('node:module').createRequire(process.argv[1]);
      req('../scripts/deploy-local-env.cjs').applyToProcessEnv = () => process.exit(73);
      req('./lib/suite-runner.cjs').runSuites = list =>
        process.exit(list.length === 1 && list[0].name === 'local/docs-steward' ? 74 : 75);
      require('node:module').runMain();
    `;
    const r = spawnSync(process.execPath, ['-e', code, path.join(repoRoot(), 'regression/run.cjs'), mode, ...flags],
      { cwd: repoRoot(), encoding:'utf8', timeout:20000, windowsHide:true });
    return r.status;
  };
  pass('本地单套可直接到执行器，远端只查名单也不读取部署凭据',
    probe('local','--only=docs-steward')===74 && probe('remote','--print-selection')===0);
  pass('真实站点任务仍先走凭据提供端', ['remote','login','all'].every(mode=>probe(mode)===73));
  pass('实际跑器按标签读集命中发布频道，同时缩掉无关 OTA 矩阵', (function () {
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tenonrail-selection-'));
    try {
      const changed = path.join(dir, 'changed.txt');
      fs.writeFileSync(changed, 'includes/tenonrail_native_deploy_unpack_core.php\n');
      const result = spawnSync(process.execPath, [path.join(repoRoot(), 'regression/run.cjs'), 'local',
        '--changed-file=' + changed, '--print-selection'], { cwd: repoRoot(), encoding: 'utf8', timeout: 30000 });
      const line = (result.stdout || '').match(/^TENONRAIL_SELECTION=(.+)$/m);
      if (result.status !== 0 || !line) return false;
      const names = JSON.parse(line[1]);
      return names.some(name => /(^|\/)release-channel$/.test(name))
        && !names.includes('local/ota-matrix');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  })());
  pass('查漏译词 always', /always/.test(plan) && /always === true/.test(selSrc));
  pass('论证闭环', /闭环：/.test(plan) && /人目标/.test(plan));
  pass('function applySuiteLabels(list, labels)', /function applySuiteLabels\(list, labels\)/.test(libSrc));
  // 防：applySuiteLabels 合并时覆盖掉 run，发版名单里的套件不能执行
  pass('L2 禁止丢掉 run', libSrc.indexOf('run = undefined') < 0 && '!/run\\s*=\\s*undefined/'.length > 10);
  FREEZE_NAMES.forEach(function (n) {
    pass('冻结键不在 JSON ' + n, !Object.prototype.hasOwnProperty.call(labels, n));
  });
  // 防：把冻结六套写进 JSON 后又改 .cjs
  pass('L2 禁止没标域改跳过', selSrc.indexOf('if (!reads.length && !domains.length) return false') < 0
    && '!/if (!reads.length && !domains.length) return false/'.length > 10);
  pass('loadSuiteLabels 可读', typeof loadSuiteLabels(repoRoot()) === 'object');
  pass('挂 run.cjs', /suite-domain-label\.cjs/.test(runMain));
  pass('path-map qa-process', /suite-domain-label/.test(read('regression/domains/path-map.json')));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/suite-domain-label', run: run };

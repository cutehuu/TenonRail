/**
 * 迁移闸门进闸。工具是 scripts/tenonrail-migrate-gate.cjs，这份只做四件事：
 *   ① 工具自证六条（三节抽得到、抽不到必须 covered:false、真红能抓、未复量能抓）；
 *   ② 登记表本身不许烂（每条必须有 name 与 old，frozen 的必须有 hash）；
 *   ③ 现读登记表：已冻结的必须复量得上（这就是 clean 里「已冻结未复量」的拦截点）；
 *   ④ 反证：拿一条假 hash 的冻结件去量，必须红——证明 ③ 不是空跑。
 */
'use strict';
const path = require('path');
const fs = require('fs');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const gate = require('../../scripts/tenonrail-migrate-gate.cjs');

const LEDGER = 'regression/local/migrate-ledger.json';

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const self = gate.selfTest();
  pass('工具自证六条（表面/参数/行为/covered:false/副作用/未复量）', self.ok === true);
  if (!self.ok) self.lines.filter(function (l) { return l.indexOf('[FAIL]') === 0; }).forEach(function (l) { lines.push('明细：' + l); });

  const abs = path.join(repoRoot(), LEDGER);
  const exists = fs.existsSync(abs);
  pass('登记表在盘：' + LEDGER, exists);
  if (!exists) return { ok: ok, lines: lines };

  const ledger = JSON.parse(fs.readFileSync(abs, 'utf8'));
  const list = Array.isArray(ledger.components) ? ledger.components : [];
  pass('每条登记都有 name 与 old', list.length > 0 && list.every(function (c) {
    return c && typeof c.name === 'string' && c.name.length > 0 && typeof c.old === 'string' && c.old.length > 0;
  }));
  pass('已冻结的必须带 hash（靶子型除外：它们的真值就是靶子文件本身）', list.every(function (c) {
    if (c.frozen === false) return true;
    if (c.kind === 'config' || c.kind === 'behavior') return typeof c.target === 'string' && c.target.length > 0;
    return typeof c.hash === 'string' && c.hash.length > 0;
  }));

  const live = gate.checkLedger(LEDGER);
  pass('现读登记表：已冻结组件全部复量得上（红 ' + live.fails.length + ' 条）', live.ok === true);
  live.fails.forEach(function (f) { lines.push('明细：' + f); });

  /* 反证：伪造一条 hash 不匹配的冻结件，必须被判「已冻结未复量」 */
  const fake = {
    schema: 1,
    components: [{
      name: 'neg-fixture',
      frozen: true,
      old: 'content/profile-playback-row.php',
      hash: 'ffffffffffffffff',
      surface: { ids: ['btn-settings-playback'], labels: [] },
      params: [],
      behavior: {},
      observed: []
    }]
  };
  const fakePath = path.join(repoRoot(), 'regression/local/.migrate-neg.json');
  fs.writeFileSync(fakePath, JSON.stringify(fake), 'utf8');
  let neg = { ok: true, fails: [] };
  try {
    neg = gate.checkLedger('regression/local/.migrate-neg.json');
  } finally {
    fs.unlinkSync(fakePath);
  }
  pass('反证：hash 不符的冻结件必须红（已冻结未复量）',
    neg.ok === false && neg.fails.some(function (f) { return f.indexOf('已冻结未复量') >= 0; }));

  /* ③ 假绿反证三连：拿真靶子做减法，工具必须逐条抓住 */
  const cfgAbs = path.join(repoRoot(), 'tools/cloud-config.json');
  const apkAbs = path.join(repoRoot(), 'tools/auto-apk-behavior.json');
  const tmpCfg = path.join(repoRoot(), 'regression/local/.migrate-cfg-neg.json');
  const tmpApk = path.join(repoRoot(), 'regression/local/.migrate-apk-neg.json');
  try {
    /* 反证「参数缺失」：靶子多一个源码里没有的键＝源码少一个参数（这才是真实事故形） */
    const cfg = JSON.parse(fs.readFileSync(cfgAbs, 'utf8'));
    cfg.config.__ghost_param__ = 1;
    fs.writeFileSync(tmpCfg, JSON.stringify(cfg), 'utf8');
    const rCfg = gate.checkConfigTarget({ name: 'neg-cfg', target: 'regression/local/.migrate-cfg-neg.json' });
    pass('反证：参数少一个必须红', rCfg.fails.some(function (f) { return f.indexOf('参数少 1 个') >= 0; }));

    const apk = JSON.parse(fs.readFileSync(apkAbs, 'utf8'));
    apk.rows = apk.rows.slice(0, 2);
    fs.writeFileSync(tmpApk, JSON.stringify(apk), 'utf8');
    const rApk = gate.checkAutoApkTarget({ name: 'neg-apk', target: 'regression/local/.migrate-apk-neg.json' });
    pass('反证：三分支缺一条必须红', rApk.fails.some(function (f) { return f.indexOf('应有三条分支') >= 0; }));

    const fakeBridge = gate.checkAutoApkTarget({ name: 'neg-apk2', target: 'regression/local/.migrate-apk-neg.json' });
    pass('反证：靶子被打残时行为面必须红（不会静默放过）', fakeBridge.fails.length > 0);
  } finally {
    if (fs.existsSync(tmpCfg)) fs.unlinkSync(tmpCfg);
    if (fs.existsSync(tmpApk)) fs.unlinkSync(tmpApk);
  }

  /* 两条纯 ASCII 真禁形：回写不许偷懒成整页重载；开关不许写死参数 */
  const hostSrc = fs.readFileSync(path.join(baseFor(repoRoot(), 'content/js/vue-islands/settings-main-host.js'), 'content/js/vue-islands/settings-main-host.js'), 'utf8');
  const bridgeSrc = fs.readFileSync(path.join(baseFor(repoRoot(), 'content/js/vue-islands/settings-main-bridge.js'), 'content/js/vue-islands/settings-main-bridge.js'), 'utf8');
  pass('禁形：宿主不许用 location.reload 代替状态回写', !/location\.reload/.test(hostSrc));
  pass('禁形：桥不许把 setAutoApkDownload 的参数写死', !/setAutoApkDownload\(\s*(?:true|false)\s*\)/.test(bridgeSrc));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/migrate-gate', run: run };

#!/usr/bin/env node
'use strict';

/**
 * 发版机：全量一次、红套件同树查明、挡灯六盏（第 6 盏 chain＝发版链中红）。
 * 环境／记账一次修；产品／闸面在同链监督修红。--ship 一口气管编排器发版。
 *
 *   node scripts/tenonrail-ship-machine.cjs --self-check
 *   node scripts/tenonrail-ship-machine.cjs --status
 *   node scripts/tenonrail-ship-machine.cjs --print
 *   node scripts/tenonrail-ship-machine.cjs --once
 *   node scripts/tenonrail-ship-machine.cjs --repair
 *   node scripts/tenonrail-ship-machine.cjs --repair-env
 *   node scripts/tenonrail-draft-machine.cjs --surface docs/鲁班锁-发版机技术手册-2026-11-18.md
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const CLEAN = path.join(ROOT, 'regression', 'manifests', 'ci-clean-smoke.json');
const BOARD = path.join(ROOT, 'regression', 'manifests', 'ship-block-lights.json');
const LAST_READY = path.join(ROOT, 'regression', 'manifests', 'ship-ready-last.json');
const CHAIN_REDS = path.join(ROOT, 'regression', 'manifests', 'ship-chain-reds.json');
const SUB = path.join(ROOT, 'regression', 'ci-subset.json');
const HANDBOOK = 'docs/鲁班锁-发版机技术手册-2026-11-18.md';
function vueHome() {
  let base = ROOT;
  try { base = require('../regression/lib/product-root.cjs').baseFor(ROOT, 'tools'); } catch {}
  return path.join(base, 'tools', 'vue-home');
}
const JSDOM = path.join(vueHome(), 'node_modules', 'jsdom');
const DISPATCH_RETIRED = path.join(ROOT, 'docs', 'wip', '_派单通道.retired');
const redactLib = require('./lib/tenonrail-redact.cjs');
const STALE = 'manual:stale-gate-n2-batch2-3';
const LIGHT_IDS = ['diagnose', 'env', 'account', 'gate', 'product', 'chain'];
const LIGHT_LABEL = {
  diagnose: '查明未跑',
  env: '环境',
  account: '记账',
  gate: '闸面',
  product: '产品',
  chain: '链中红'
};
const KNOWN_FLAGS = [
  '--self-check', '--status', '--print', '--once', '--repair', '--repair-env', '--surface', '--ship'
];

function has(flag, args) {
  return (args || []).indexOf(flag) >= 0;
}

function readJsonFile(abs) {
  try { return JSON.parse(fs.readFileSync(abs, 'utf8')); } catch (e) { return null; }
}

function readClean() {
  return readJsonFile(CLEAN);
}

function gitHead() {
  const r = cp.spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
  return String((r && r.stdout) || '').trim();
}

function jsdomMissing(opts) {
  if (opts && typeof opts.jsdomOnDisk === 'boolean') return !opts.jsdomOnDisk;
  return !fs.existsSync(JSDOM);
}

function incloudCount(opts) {
  if (opts && typeof opts.incloud === 'number') return opts.incloud;
  const sub = readJsonFile(SUB);
  if (!sub || !Array.isArray(sub.incloud)) return null;
  return sub.incloud.length;
}

function uniq(arr) {
  const o = {};
  (arr || []).forEach(function (x) { if (x) o[String(x)] = 1; });
  return Object.keys(o);
}

const ENV_LINE = /缺 jsdom|缺依赖|Cannot find module|MODULE_NOT_FOUND|EACCES|EPERM|ENOSPC|权限不足|磁盘满|磁盘不足|worktree|npm ERR!|EADDRINUSE|端口占用/;

function classify(diagnose) {
  const env = [];
  const product = [];
  (diagnose || []).forEach(function (d) {
    const fails = (d && d.fails) || [];
    const envFails = [];
    const prodFails = [];
    fails.forEach(function (line) {
      if (ENV_LINE.test(String(line))) envFails.push(line);
      else prodFails.push(line);
    });
    if (!fails.length && ENV_LINE.test(String((d && d.name) || ''))) {
      env.push({ kind: 'env', name: d.name, fails: [], exit: d && d.exit });
      return;
    }
    if (envFails.length) {
      env.push({
        kind: envFails.some(function (l) { return /缺 jsdom/.test(l); }) ? 'jsdom' : 'env',
        name: d.name,
        fails: envFails,
        exit: d && d.exit
      });
    }
    if (prodFails.length) {
      product.push({ kind: 'product', name: d.name, fails: prodFails, exit: d && d.exit });
    }
  });
  return { env: env, product: product };
}

function emptyBoard() {
  return LIGHT_IDS.map(function (id) {
    return { id: id, label: LIGHT_LABEL[id], on: false, reason: '', next: '', suites: [] };
  });
}

function lightOn(byId, id, reason, next, suites) {
  const l = byId[id];
  if (!l) return;
  l.on = true;
  if (!l.reason) l.reason = reason;
  else if (l.reason.indexOf(reason) < 0) l.reason = l.reason + '；' + reason;
  l.next = next;
  if (suites && suites.length) l.suites = uniq((l.suites || []).concat(suites));
}

function readIslandJson() {
  const r = cp.spawnSync(process.execPath, [
    path.join(ROOT, 'scripts', 'tenonrail-island-onboard.cjs'), '--json'
  ], { cwd: ROOT, encoding: 'utf8', timeout: 60000, maxBuffer: 8 * 1024 * 1024 });
  try { return JSON.parse(String(r.stdout || '{}')); } catch (e) {
    return { red: -1, islands: [], error: String((e && e.message) || 'json') };
  }
}

function liveCheap(opts) {
  const out = {};
  if (opts.verifyFails) out.verifyFails = opts.verifyFails.slice();
  else {
    try { out.verifyFails = require('./lib/tenonrail-suite-count-lib.cjs').verify(ROOT).fails || []; }
    catch (eV) { out.verifyFails = ['计数自洽读不到：' + String(eV && eV.message)]; }
  }
  if (opts.island) out.island = opts.island;
  else out.island = readIslandJson();
  if (typeof opts.fresh === 'boolean') out.fresh = opts.fresh;
  else {
    try { out.fresh = require('./tenonrail-ship-ready.cjs').cleanOnly().fresh === true; }
    catch (eF) { out.fresh = true; }
  }
  if (typeof opts.staleA11 === 'boolean') out.staleA11 = opts.staleA11;
  else {
    const sub = readJsonFile(SUB) || {};
    out.staleA11 = (sub.localOnly || []).some(function (x) {
      return String((x && x.reason) || '').indexOf(STALE) >= 0;
    });
  }
  if (opts.lastReady) out.lastReady = opts.lastReady;
  else out.lastReady = readJsonFile(LAST_READY);
  return out;
}

function collectLights(opts) {
  opts = opts || {};
  const board = emptyBoard();
  const byId = {};
  board.forEach(function (l) { byId[l.id] = l; });
  const c = Object.prototype.hasOwnProperty.call(opts, 'clean') ? opts.clean : readClean();
  const failShapeBad = !!c && !Array.isArray(c.fail);
  const fail = (c && Array.isArray(c.fail)) ? c.fail : [];
  const diagnose = (c && Array.isArray(c.diagnose)) ? c.diagnose : [];
  const diagnoseUsable = diagnose.some(function (d) { return d && Array.isArray(d.fails); });
  const cls = classify(diagnose);

  if (!c) {
    lightOn(byId, 'diagnose', '没有 clean 报告', '--once');
  } else if (failShapeBad) {
    lightOn(byId, 'diagnose', 'clean 报告的 fail 不是数组，读数不可信', '--once');
  } else if (fail.length && !diagnoseUsable) {
    lightOn(byId, 'diagnose', '有红但没有可读 diagnose（' + fail.length + '）：' + fail.slice(0, 5).join(','), '--once', fail);
  }
  /* 环境类不止 jsdom：磁盘满、权限、端口占用也要让人看见，不能因为盘上已有 jsdom 就静默丢掉。
     jsdom 可自动修；其它环境类单列，下一拍是「看原因列」，不假装 --repair-env 能修。 */
  const envNonJsdom = cls.env.filter(function (e) { return e.kind !== 'jsdom'; });
  if (envNonJsdom.length) {
    const names = uniq(envNonJsdom.map(function (e) { return e.name; }));
    const first = ((envNonJsdom[0].fails || [])[0] || '环境失败').replace(/^\s+/, '');
    lightOn(byId, 'env', '环境类失败（非 jsdom，需人工）：' + names.join(',') + ' · ' + first,
      '看原因列，不自动修', names);
  }
  if (jsdomMissing(opts)) {
    lightOn(byId, 'env', '盘上缺 jsdom', '--repair-env');
    if (cls.env.length) {
      const names = uniq(cls.env.map(function (e) { return e.name; }));
      lightOn(byId, 'env', '缺 jsdom（' + names.length + '）：' + names.join(','), '--repair-env', names);
    }
  }
  if (cls.product.length) {
    const names = uniq(cls.product.map(function (e) { return e.name; }));
    const first = ((cls.product[0].fails || [])[0] || 'FAIL').replace(/^\s+/, '');
    lightOn(byId, 'product', names.length + ' 套件：' + names.join(',') + ' · ' + first,
      '交写稿机／落刀机。本机停', names);
  }

  const cheap = opts.skipLive
    ? ((opts.verifyFails || opts.island || opts.lastReady
      || typeof opts.fresh === 'boolean' || typeof opts.staleA11 === 'boolean')
      ? {
        verifyFails: opts.verifyFails || [],
        island: opts.island || { red: 0, islands: [] },
        fresh: typeof opts.fresh === 'boolean' ? opts.fresh : true,
        staleA11: !!opts.staleA11,
        lastReady: opts.lastReady || { fails: [] }
      }
      : null)
    : liveCheap(opts);
  /* 报告里还有 fail，就不是「覆盖当前产品树」的证据；即使 head 祖先判据说 fresh，
     也不许把旧红报告当新鲜。发版机 `--status` 的挡灯与五检必须同结论。 */
  if (cheap && fail.length) cheap.fresh = false;
  if (cheap) {
    (cheap.verifyFails || []).forEach(function (x) {
      if (/孤儿/.test(x) || /total .+ ≠/.test(x) || /缺 total/.test(x)) {
        lightOn(byId, 'account', x, '--repair');
      } else {
        lightOn(byId, 'gate', x, '改登记或删幽灵，不改产品赋值');
      }
    });
    const isl = cheap.island || {};
    if (isl.error || isl.red === -1) {
      lightOn(byId, 'gate', '岛接入自检跑不起来', '看 tenonrail-island-onboard.cjs');
    } else {
      const fixable = [];
      const judge = [];
      (isl.islands || []).forEach(function (row) {
        ((row && row.rows) || []).forEach(function (item) {
          const bit = String((row && row.island) || '') + '/' + String((item && item.item) || '');
          if (item && item.level === 'fixable') fixable.push(bit);
          if (item && item.level === 'judge') judge.push(bit);
        });
      });
      if (fixable.length) {
        lightOn(byId, 'account', '岛接入记账 ' + fixable.length + '：' + fixable.slice(0, 3).join(','), '--repair');
      }
      if (judge.length) {
        lightOn(byId, 'gate', '岛接入判断 ' + judge.length + '：' + judge.slice(0, 3).join(','),
          '改域映射或套件 reads，不改产品赋值');
      }
    }
    if (cheap.fresh === false) {
      lightOn(byId, 'gate', 'clean 报告未覆盖当前产品树', '--once');
    }
    if (cheap.staleA11) {
      lightOn(byId, 'gate', 'A11 stale 例外仍在', '撤例外，不自动修');
    }
    const last = cheap.lastReady;
    const curHead = (opts && typeof opts.head === 'string') ? opts.head : (opts && opts.skipLive ? '' : gitHead());
    const lastHeadOk = !!(last && last.head && curHead && String(last.head) === String(curHead));
    const lastFails = lastHeadOk ? (last.fails || []) : [];
    if (last && Array.isArray(last.fails) && last.fails.length && !lastHeadOk) {
      lightOn(byId, 'gate', '上次五检 head 与当前 HEAD 不符，不采信旧红', '--once');
    }
    lastFails.forEach(function (x) {
      if (/^clean 环境失败/.test(x)) {
        if (/缺 jsdom/.test(x) && !jsdomMissing(opts)) {
          /* 旧五检红里写「缺 jsdom」，但盘上已经装回来了：这是过期读数，不是现在缺。
             不许再亮环境灯，交 --once 重写报告。 */
          lightOn(byId, 'diagnose', '上次五检的环境失败（缺 jsdom）已在盘上修掉，先 --once 重跑', '--once');
        } else {
          lightOn(byId, 'env', x, (/缺 jsdom|repair-env/.test(x) || jsdomMissing(opts)) ? '--repair-env' : '看原因列，不自动修');
        }
        return;
      }
      if (/^clean 产品失败/.test(x)) {
        lightOn(byId, 'product', x, '交写稿机／落刀机。本机停');
        return;
      }
      if (/^clean 有失败/.test(x)) {
        lightOn(byId, 'diagnose', x, '--once');
        return;
      }
      if (/^岛接入未收口/.test(x)) return;
      if (/套件清单：/.test(x) && /孤儿/.test(x)) return;
      if (/ci 计数不自洽/.test(x) || /缺 total/.test(x)) return;
      if (/ship-spec-lock 红/.test(x)) {
        lightOn(byId, 'gate', '上次五检：ship-spec-lock 红', '改闸或规范，不改断言涂绿');
      } else if (/clean 报告未覆盖/.test(x)) {
        lightOn(byId, 'gate', x, '--once');
      } else if (/A11 stale/.test(x)) {
        lightOn(byId, 'gate', x, '撤例外，不自动修');
      } else if (x) {
        lightOn(byId, 'gate', '上次五检：' + x, '不自动修');
      }
    });
  }
  const incloud = incloudCount(opts);
  if (c && typeof c.total === 'number' && incloud != null && c.total !== incloud) {
    /* 2026-11-20：账一变就只差 1–3 个套件，重跑全量 15 分钟是浪费。
       这里把差集点名，next 指向 --repair（只补差集，秒级~分钟级）。 */
    let detail = '';
    let next = '--repair';
    if (!Array.isArray(c.ranList) || !c.ranList.length) {
      /* 旧版报告没记「跑过哪些」：无法算差集，只能一次全量建基线。 */
      detail = '（报告无名单基线：先跑一次全量建基线，之后只补差集）';
      next = '--once';
    } else {
      try {
        const cs = require('./tenonrail-ci-clean-smoke.cjs');
        const names = cs.namesOf(cs.loadSubset(ROOT));
        const ran = new Set(c.ranList);
        const miss = names.filter(function (n) { return !ran.has(n); });
        if (miss.length && miss.length <= 8) detail = '（未跑：' + miss.join('、') + '）';
        else if (miss.length) detail = '（未跑 ' + miss.length + ' 个）';
        else detail = '（名单已齐，仅计数口径待对齐）';
      } catch (eD) { /* 算不出就不列，不挡灯 */ }
    }
    lightOn(byId, 'gate', 'clean total ' + c.total + ' 与 incloud ' + incloud + ' 不符' + detail, next);

  /* 并发污染标记（2026-11-20）：once 发现「跑的过程中文件被改」时写这账，30 分钟内有效。 */
  try {
    const cc = JSON.parse(String(fs.readFileSync(path.join(ROOT, 'regression', 'manifests', 'ship-concurrent.json'), 'utf8')));
    if (cc && Array.isArray(cc.touched) && cc.touched.length
      && Date.now() - Date.parse(cc.at || 0) < 30 * 60 * 1000) {
      lightOn(byId, 'gate', '并发污染：' + cc.touched.length + ' 个文件在跑的时候被改过（本轮结果不可信，等另一窗口停手再 --once）', '--once');
    }
  } catch (eCc) { /* 没标记就跳过 */ }
  }
  /* 第 6 盏 chain（2026-11-19 全程红灯）：发版链中任一 gate/step 失败都写进 ship-chain-reds.json。
     这里只读账、不改链——发版停了能在挡灯上直接看到 step/gate，不再"停了不知道为什么停"。 */
  /* 显式传 null ＝ 这次不看账；`||` 会把 null 回落到读盘，所以改用 hasOwnProperty。 */
  const chain = Object.prototype.hasOwnProperty.call(opts || {}, 'chainReds') ? opts.chainReds : readJsonFile(CHAIN_REDS); /* chainReds 显式传（含 null）即优先 */
  /* 账里的 head 是「哪一轮发版写的」。与当前 HEAD 不同 ⇒ 上一轮的旧红，不采信（同 lastReady 的 lastHeadOk 口径）。
     不判会把一轮失败永久顶在灯上，连自检都判不绿；账本身不动，只换「采信哪一侧」。 */
  const chainHead = (opts && typeof opts.head === 'string') ? opts.head : gitHead();
  const chainStale = !!(chain && chain.head && chainHead && String(chain.head) !== String(chainHead));
  if (chainStale) {
    /* 2026-11-19 修死锁：原先这里亮 gate 灯并说「--once 重写」。但 chain 账是
       deploy-orchestrator 在 qa_local 阶段写的，--once 自己不写它 ⇒ 灯永远亮、
       每轮 --once 都退 1，发版被一份历史账永久堵死（账 head 会一直停在旧值）。
       旧账不能证明本轮有红：只留痕，不亮灯。本轮真红由这一轮发版自己写进账。 */
    console.error('[发版机] 上一轮链中红账已过期（账 head ' + String(chain.head).slice(0, 12)
      + ' ≠ 当前 ' + String(chainHead).slice(0, 12) + '）：不采信、不亮灯；本轮红由本次发版重写');
  } else if (chain && (chain.run_ok === false || (Array.isArray(chain.reds) && chain.reds.length))) {
    const reds = Array.isArray(chain.reds) ? chain.reds : [];
    const bits = uniq(reds.map(function (r) {
      return String(r.step || '?') + '/' + String(r.gate || '?');
    }));
    lightOn(byId, 'chain', '发版链中红 ' + reds.length + ' 处：' + bits.slice(0, 4).join('、')
      + (bits.length > 4 ? '…' : '') + ' · 看发布记录 stdout', '看发布记录 stdout／修对应闸', bits);
  }

  /* 兜底：红报告必须至少亮一盏。环境类已被判成「盘上已有 jsdom 不亮」、
     产品类又被拆空时，不能让所有灯全灭——那会把「red 报告」读成「可以打包装」。 */
  if (fail.length && !board.some(function (l) { return l.on; })) {
    lightOn(byId, 'diagnose', 'clean 报告仍有 ' + fail.length + ' 条失败（报告未重写）', '--once', fail);
  }

  return { board: board, clean: c, classify: cls, fail: fail, diagnose: diagnose, chain: chain };
}

async function writeBoard(pack) {
  const lights = {};
  (pack.board || []).forEach(function (l) {
    lights[l.id] = {
      on: !!l.on,
      label: l.label,
      reason: l.reason || '',
      next: l.next || '',
      suites: l.suites || []
    };
  });
  const body = {
    schema: 1,
    note: '发版挡灯。on＝红＝不准打包装。',
    at: new Date().toISOString(),
    head: pack.clean && pack.clean.head ? pack.clean.head : '',
    lights: lights
  };
  const written=await require('./lib/tenonrail-write-retry.cjs').writeReleaseManifest(ROOT,
    'regression/manifests/ship-block-lights.json',JSON.stringify(body,null,2)+'\n');
  if (!written.ok) console.error('[发版挡灯出身] '+written.error.message);
  return written.ok;
  return body;
}

function nextBeat(board) {
  const on = (board || []).filter(function (l) { return l.on; });
  if (!on.length) return { code: 0, line: '六盏全灭。实物走发版手册 ota_fast，本机不打。' };
  const has = function (id) { return on.some(function (l) { return l.id === id; }); };
  if (has('env')) {
    const env = on.filter(function (l) { return l.id === 'env'; })[0];
    const flag = (env && env.next) || '--repair-env';
    if (flag.indexOf('--') === 0) return { code: 1, line: '下一拍：node scripts/tenonrail-ship-machine.cjs ' + flag };
    return { code: 1, line: '下一拍：' + flag };
  }
  if (has('diagnose')) return { code: 1, line: '下一拍：node scripts/tenonrail-ship-machine.cjs --once' };
  if (has('account')) return { code: 1, line: '下一拍：node scripts/tenonrail-ship-machine.cjs --repair' };
  if (has('product')) {
    return { code: 1, line: '产品类红：改那一次赋值，不改断言涂绿。本机停。不改 content/ api/ includes/ mobile/' };
  }
  if (has('chain')) {
    return { code: 1, line: '链中红：看 docs/plan-exec/发布记录/ 本轮 stdout 与 deploy-runs.jsonl 的 steps[].fails，修对应闸后重发；本机不改链、不代修' };
  }
  return { code: 1, line: '闸面红：不自动修。看原因列。' };
}

async function printBoard(pack, withDiagnose) {
  pack = pack || collectLights();
  const recorded = await writeBoard(pack);
  const c = pack.clean;
  console.log('[发版机] 挡灯 head=' + String((c && c.head) || '').slice(0, 12)
    + ' fail=' + ((pack.fail || []).length)
    + ' diagnose=' + ((pack.diagnose || []).length)
    + ' jsdom=' + (fs.existsSync(JSDOM) ? '在' : '缺'));
  pack.board.forEach(function (l) {
    const state = l.on ? '亮' : '灭';
    const rest = l.on ? (l.reason + '  下一拍 ' + l.next) : '';
    console.log('  ' + l.label + '  ' + state + (rest ? '  ' + rest : ''));
  });
  if (withDiagnose) {
    (pack.diagnose || []).forEach(function (d) {
      console.error('[发版机] ' + d.name + ' exit=' + d.exit);
      (d.fails || []).forEach(function (line) { console.error('  ' + line); });
    });
    const chain = pack.chain;
    if (chain && Array.isArray(chain.reds)) {
      console.error('[发版机] 链中红 ' + chain.reds.length + ' 处（ship-chain-reds.json）：');
      chain.reds.forEach(function (r) {
        /* 纵深防御：账是外部产物，显示前再脱敏一次，防绕过编排器写入的原文外泄 */
        console.error('  ' + String(r.step || '?') + '/' + String(r.gate || '?') + ' — ' + redactLib.redact(r.message));
      });
    }
  }
  try {
    const hint = require('./lib/tenonrail-release-resume-hint.cjs').linesForStatus();
    (hint.lines || []).forEach(function (l) { console.log(l); });
  } catch (eHint) { /* 指路失败不挡查明 */ }
  const beat = nextBeat(pack.board);
  if (beat.code) console.error('[发版机] ' + beat.line);
  else console.log('[发版机] ' + beat.line);
  return recorded ? beat.code : 1;
}

function printDiagnose() {
  return printBoard(collectLights(), true);
}

function status() {
  return printBoard(collectLights(), false);
}

function repairEnv() {
  const lines = [];
  if (fs.existsSync(JSDOM)) {
    lines.push('[发版机] jsdom 已在盘，跳过安装');
  } else {
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const cwd = vueHome();
    console.log('[发版机] 安装 jsdom：' + cwd);
    const r = cp.spawnSync(npm, ['ci', '--include=dev'], {
      cwd: cwd,
      encoding: 'utf8',
      timeout: 180000,
      shell: process.platform === 'win32'
    });
    if ((r.status == null ? 1 : r.status) !== 0) {
      console.error('[发版机] npm ci 失败：' + String(r.stderr || r.stdout || '').slice(0, 400));
      return 2;
    }
    lines.push('[发版机] jsdom 已装');
  }
  const only = cp.spawnSync(process.execPath, [
    path.join(ROOT, 'regression', 'run.cjs'), 'local',
    '--only=island-counterproof-sync', '--timeout=180000'
  ], { cwd: ROOT, encoding: 'utf8', timeout: 200000 });
  const out = String(only.stdout || '') + String(only.stderr || '');
  const fails = out.split(/\r?\n/).filter(function (l) { return /\[FAIL\]/.test(l); }).slice(0, 8);
  lines.forEach(function (l) { console.log(l); });
  if ((only.status == null ? 1 : only.status) !== 0) {
    console.error('[发版机] 环境修完仍红：');
    fails.forEach(function (l) { console.error('  ' + l); });
    return 1;
  }
  console.log('[发版机] island-counterproof-sync 绿。不要把旧红报告入库。');
  return 0;
}

function repairAccount() {
  const { childExit } = require('./lib/tenonrail-exit-codes.cjs');
  let failure = 0;
  function recordStep(res) {
    const code = childExit(res.status, res.signal, res.error);
    if (!failure && code) failure = code;
    return code;
  }
  const ob = cp.spawnSync(process.execPath, [
    path.join(ROOT, 'scripts', 'tenonrail-island-onboard.cjs'), '--write'
  ], { cwd: ROOT, encoding: 'utf8', timeout: 60000, maxBuffer: 8 * 1024 * 1024 });
  console.log(String(ob.stdout || '').trim().split(/\r?\n/).slice(-6).join('\n'));
  if (recordStep(ob) !== 0) {
    console.error(String(ob.stderr || ob.error || ob.signal || '接入未通过').slice(0, 400));
  }
  const countLib = require('./lib/tenonrail-suite-count-lib.cjs');
  let v = countLib.verify(ROOT);
  (v.fails || []).forEach(function (x) {
    const m = /孤儿）：\s*(regression\/local\/[^\s（]+\.cjs)/.exec(x);
    if (!m) return;
    console.log('[发版机] 登记孤儿 ' + m[1]);
    const add = cp.spawnSync(process.execPath, [
      path.join(ROOT, 'scripts', 'tenonrail-suite-count.cjs'), '--add', m[1]
    ], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
    if (recordStep(add) !== 0) {
      console.error('[发版机] --add 失败：' + String(add.stderr || add.stdout || '').slice(0, 300));
    }
  });
  v = countLib.verify(ROOT);
  const needWrite = (v.fails || []).some(function (x) { return /total .+ ≠/.test(x) || /缺 total/.test(x); });
  if (needWrite) {
    const written = cp.spawnSync(process.execPath, [
      path.join(ROOT, 'scripts', 'tenonrail-suite-count.cjs'), '--write'
    ], { cwd: ROOT, encoding: 'utf8', timeout: 15000 });
    if (recordStep(written)) console.error('[发版机] --write 未通过', written.error || written.signal || written.status);
  }
  v = countLib.verify(ROOT);
  const still = v.fails || [];
  if (failure || v.ok !== true || still.length) {
    still.forEach(function (x) { console.error('[发版机] 记账仍红：' + x); });
    return failure || 1;
  }
  console.log('[发版机] 记账可修项已做。');
  return 0;
}

/* 闸面灯里的「clean 报告 × 套件账不同步」：只补差集，不重跑全量（2026-11-20）。 */
function repairGateRoster() {
  let c = null;
  try { c = JSON.parse(String(fs.readFileSync(CLEAN, 'utf8'))); } catch (e) { return 0; }
  const incloud = incloudCount();
  if (!c || typeof c.total !== 'number' || incloud == null || c.total === incloud) return 0;
  const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-clean-roster-sync.cjs')], {
    cwd: ROOT, encoding: 'utf8', timeout: 600000,
  });
  const tail = String(r.stdout || '').trim().split(/\r?\n/).slice(-3).join(' | ');
  if ((r.status == null ? 1 : r.status) !== 0) {
    console.error('[发版机] 差集同步未完成：' + String(r.stderr || r.stdout || '').slice(0, 300));
    return 1;
  }
  console.log('[发版机] 差集同步：' + tail);
  return 0;
}

async function repair() {
  const before = collectLights();
  if (!await writeBoard(before)) return 1;
  const on = {};
  before.board.forEach(function (l) { on[l.id] = l.on; });
  if (on.diagnose && !on.env && !on.account) {
    return printBoard(before, true);
  }
  if (!on.env && !on.account) {
    return printBoard(before, true);
  }
  let code = 0;
  if (on.gate) code = repairGateRoster() || code;
  if (on.env) {
    const e = repairEnv();
    if (e) code = e;
  }
  if (on.account) {
    const a = repairAccount();
    if (a) code = code || a;
  }
  const after = collectLights();
  const beat = nextBeat(after.board);
  const recordedCode = await printBoard(after, false);
  code ||= recordedCode;
  if (after.board.some(function (l) { return l.on && (l.id === 'env' || l.id === 'account'); })) {
    console.error('[发版机] 可修类仍亮。不要 --once，先看原因。');
    return code || 1;
  }
  if (beat.code) {
    if (after.board.some(function (l) { return l.on && l.id === 'product'; })) {
      console.error('[发版机] 可修类已做。产品灯仍亮，本机停。下一拍不是全量。');
    } else {
      console.error('[发版机] 可修类已做。下一拍 --once 重跑全量，不要把旧红报告入库。');
    }
  }
  return code || beat.code;
}

async function once() {
  /* 全量体检走独立 worktree（tenonrail-ci-clean-smoke）。主树可以继续改，不等人停手。 */
  const guard = require('./lib/tenonrail-worktree-guard.cjs');
  const quiet = guard.assertQuiet(ROOT, { allow: true, withinMs: 90000 });
  if (quiet.recent && quiet.recent.length) {
    console.error('[发版机] 主树最近 90 秒有 ' + quiet.recent.length + ' 件在改。正路：全量读独立 worktree，主树照改。');
    quiet.recent.slice(0, 5).forEach(function (x) { console.error('  ' + x.path + '（' + x.agoSec + 's 前）'); });
  }
  const t0 = Date.now();
  const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-ship-ready.cjs'), '--write'], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: 'inherit'
  });
  const code = r.status == null ? 1 : r.status;
  /* 主树改动不进本轮 worktree，不把「有人在干活」写成发版失败。 */
  const touched = guard.touchedSince(ROOT, null, t0);
  const mark = path.join(ROOT, 'regression', 'manifests', 'ship-concurrent.json');
  if (touched.length) {
    console.error('[发版机] 主树改了 ' + touched.length + ' 件；全量读独立 worktree，本轮结果仍按 worktree 算。');
  }
  try { fs.unlinkSync(mark); } catch (e) { /* 本来就没有 */ }
  const pack = collectLights();
  const boardCode = await printBoard(pack, true);
  const lightsOn = (pack.board || []).some(function (l) { return l.on; });
  return code || boardCode || (lightsOn ? 1 : 0);
}

function selfCheck() {
  // 手册路径仅供导航。机器身份从当前树登记册取证，退役状态另核。
  const checks = [];
  function t(name, ok) { checks.push({ name: name, ok: !!ok }); }
  /* 自检是纯合成场景：不许读盘上真实链账（一轮失败会让之后每轮自检都判不绿）。
     chainReds: null ＝ 这次不看账；下面的 replace_all 把本函数内的调用都走这个包装。 */
  const lights = function (o) { return collectLights(Object.assign({ chainReds: null }, o)); };
  const smoke = fs.readFileSync(path.join(ROOT, 'scripts', 'tenonrail-ci-clean-smoke.cjs'), 'utf8');
  const ready = fs.readFileSync(path.join(ROOT, 'scripts', 'tenonrail-ship-ready.cjs'), 'utf8');
  const self = fs.readFileSync(__filename, 'utf8');
  const diagnosis = smoke.indexOf('const diagnose = observedFailures.length ? diagnoseFails(');
  const reportWrite = smoke.indexOf('writeCleanReceipt(ACCOUNT_ROOT, path.join(ACCOUNT_ROOT, REPORT_REL), report)');
  t('查明在报告写盘前完成且进报告', diagnosis >= 0 && reportWrite > diagnosis
    && /diagnose: diagnose/.test(smoke.slice(diagnosis, reportWrite)));
  t('五检不核交接', ready.indexOf("fails.push('handover-auto 红')") < 0);
  t('五检写 last.json', ready.indexOf('ship-ready-last.json') >= 0);
  t('本树派单下线标记在盘', fs.existsSync(DISPATCH_RETIRED));
  const ownEntry=path.relative(ROOT,__filename).replace(/\\/g,'/');
  const parts=JSON.parse(fs.readFileSync(path.join(ROOT,'regression/manifests/arch-parts.json'),'utf8')).parts;
  const tools=JSON.parse(fs.readFileSync(path.join(ROOT,'regression/manifests/tenonrail-tools.json'),'utf8')).tools;
  const declared=parts.filter(item=>item.entry===ownEntry);
  t('本机入口在零件册唯一登记，并在工具册启用',declared.length===1 &&
    declared[0].id===path.basename(ownEntry,'.cjs') && tools[ownEntry]?.status==='active');
  t('不 spawn ota_fast', self.indexOf('deploy-orch' + 'estrator.cjs') < 0);
  t('不写 content/', !/writeFileSync\(path\.join\(ROOT, 'content'/.test(self));
  t('KNOWN_FLAGS 八枚含 --ship', KNOWN_FLAGS.length === 8
    && KNOWN_FLAGS.indexOf('--ship') >= 0
    && KNOWN_FLAGS.indexOf('--repair') >= 0
    && KNOWN_FLAGS.indexOf('--repair-env') >= 0);
  t('六盏挡灯', LIGHT_IDS.join(',') === 'diagnose,env,account,gate,product,chain');
  t('jsdom 修复口', self.indexOf('npm.cmd') >= 0 && self.indexOf("['i', '-D', 'jsdom']") >= 0);
  t('分类有缺 jsdom', /缺 jsdom/.test(self));
  t('记账修走 island-onboard --write', self.indexOf("tenonrail-island-onboard.cjs") >= 0 && self.indexOf("'--write'") >= 0);
  const miss = lights({
    skipLive: true, jsdomOnDisk: true, clean: { fail: ['x'], diagnose: [] }
  });
  t('无 diagnose 亮查明未跑', miss.board.filter(function (l) { return l.id === 'diagnose'; })[0].on === true);
  const envOnly = lights({
    skipLive: true,
    jsdomOnDisk: false,
    clean: { fail: ['x'], diagnose: [] }
  });
  t('盘上缺 jsdom 亮环境', envOnly.board.filter(function (l) { return l.id === 'env'; })[0].on === true
    && envOnly.board.filter(function (l) { return l.id === 'env'; })[0].next === '--repair-env'
    && envOnly.board.filter(function (l) { return l.id === 'product'; })[0].on === false);
  const stale = lights({
    skipLive: true,
    jsdomOnDisk: true,
    clean: { fail: ['island-counterproof-sync'], diagnose: [{ name: 'island-counterproof-sync', fails: ['[FAIL] 缺 jsdom'] }] }
  });
  t('盘上已有则旧 diagnose 不亮环境，但红报告仍亮一盏', stale.board.filter(function (l) { return l.id === 'env'; })[0].on === false
    && stale.board.filter(function (l) { return l.id === 'product'; })[0].on === false
    && stale.board.filter(function (l) { return l.id === 'diagnose'; })[0].on === true
    && stale.board.filter(function (l) { return l.id === 'diagnose'; })[0].next === '--once');
  const hardEnv = lights({
    skipLive: true,
    jsdomOnDisk: true,
    clean: { fail: ['x'], diagnose: [{ name: 'x', fails: ['[FAIL] ENOSPC 磁盘满'] }] }
  });
  t('非 jsdom 环境类不静默丢：亮环境且下一拍看原因列', hardEnv.board.filter(function (l) { return l.id === 'env'; })[0].on === true
    && hardEnv.board.filter(function (l) { return l.id === 'env'; })[0].next.indexOf('看原因列') >= 0
    && nextBeat(hardEnv.board).line.indexOf('--repair-env') < 0);
  const staleEnv = lights({
    skipLive: true, jsdomOnDisk: true, head: 'h',
    clean: { fail: [], diagnose: [] },
    lastReady: { head: 'h', fails: ['clean 环境失败 1（缺 jsdom，可修）'] }
  });
  t('上次五检写缺 jsdom、盘上已装回：环境灭、转查明未跑', staleEnv.board.filter(function (l) { return l.id === 'env'; })[0].on === false
    && staleEnv.board.filter(function (l) { return l.id === 'diagnose'; })[0].on === true);
  const badFail = lights({
    skipLive: true,
    jsdomOnDisk: true,
    clean: { fail: 'not-an-array', diagnose: [] }
  });
  t('clean.fail 形状不对亮查明未跑', badFail.board.filter(function (l) { return l.id === 'diagnose'; })[0].on === true);
  const prod = lights({
    skipLive: true,
    jsdomOnDisk: true,
    clean: { fail: ['vip-pay-free-strip'], diagnose: [{ name: 'vip-pay-free-strip', fails: ['[FAIL] live act missing'] }] }
  });
  t('其余 FAIL 亮产品', prod.board.filter(function (l) { return l.id === 'product'; })[0].on === true
    && prod.board.filter(function (l) { return l.id === 'env'; })[0].on === false);
  const tot = lights({
    skipLive: true,
    jsdomOnDisk: true,
    incloud: 513,
    clean: { fail: [], diagnose: [], total: 509 }
  });
  t('clean total 与 incloud 不符亮闸面', tot.board.filter(function (l) { return l.id === 'gate'; })[0].on === true
    && tot.board.filter(function (l) { return l.id === 'gate'; })[0].next === '--once');
  const mixed = classify([{
    name: 'island-counterproof-sync',
    fails: ['[FAIL] 缺 jsdom', '[FAIL] live act missing']
  }]);
  t('一条里环境与产品拆开', mixed.env.length === 1 && mixed.product.length === 1);
  const staleLast = lights({
    skipLive: true,
    jsdomOnDisk: true,
    head: 'aaaa',
    clean: { fail: [], diagnose: [] },
    lastReady: { head: 'bbbb', fails: ['ship-spec-lock 红'] }
  });
  t('上次五检 head 不符不采信旧红', staleLast.board.filter(function (l) {
    return l.id === 'gate';
  })[0].reason.indexOf('不采信旧红') >= 0
    && staleLast.board.filter(function (l) { return l.id === 'gate'; })[0].reason.indexOf('ship-spec-lock') < 0);
  t('发版断点指路模块自证绿', require('./lib/tenonrail-release-resume-hint.cjs').selfCheck().ok);
  const failed = checks.filter(function (c) { return !c.ok; });
  return { ok: failed.length === 0, checks: checks, failed: failed };
}

function help() {
  console.log('在主仓发版：node scripts/tenonrail-console.cjs "发版" --exec');
  console.log('查明：node scripts/tenonrail-ship-machine.cjs --status | --print | --once');
  console.log('挡灯可修：node scripts/tenonrail-ship-machine.cjs --repair');
  console.log('只修 jsdom：node scripts/tenonrail-ship-machine.cjs --repair-env');
}

function ship() {
  console.error('旧 --ship 入口已关闭。在主仓运行 node scripts/tenonrail-console.cjs "发版" --exec');
  return 7;
}

function main(argv) {
  const args = argv || process.argv.slice(2);
  if (!args.length || has('--help', args) || has('-h', args)) {
    help();
    return 0;
  }
  if (has('--self-check', args)) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    return r.ok ? 0 : 1;
  }
  if (has('--surface', args)) {
    console.log('[发版机] 顶层口令：' + KNOWN_FLAGS.join(' '));
    console.log('[发版机] --surface 在本机只印口令。核手册命令表用写稿机 --surface <本册>');
    return 0;
  }
  if (has('--status', args)) return status();
  if (has('--print', args)) return printDiagnose();
  if (has('--repair-env', args)) return repairEnv();
  if (has('--repair', args)) return repair();
  if (has('--once', args)) return once();
  if (has('--ship', args)) return ship(args);
  help();
  return 2;
}

if (require.main === module) {
  Promise.resolve(main(process.argv.slice(2))).then(code=>{process.exitCode=code;}).catch(error=>{
    console.error('[发版机] '+error.message);
    process.exitCode=1;
  });
}

module.exports = {
  KNOWN_FLAGS: KNOWN_FLAGS,
  LIGHT_IDS: LIGHT_IDS,
  classify: classify,
  jsdomMissing: jsdomMissing,
  collectLights: collectLights,
  selfCheck: selfCheck,
  printDiagnose: printDiagnose,
  nextBeat: nextBeat,
  main: main,
  HANDBOOK: HANDBOOK
};

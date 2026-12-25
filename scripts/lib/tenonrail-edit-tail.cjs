#!/usr/bin/env node
'use strict';
/**
 * 改件尾调度（调度优先于闸）：
 *   改完 → 指路（下一步命令）→ 自证（edit-guard verify）→ 提交器（machine-commit）
 * 不等 pre-commit 红一遍再找路。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const PENDING_REL = 'docs/wip/_改件待收口.jsonl';

const GRAY_RE = /^(scripts\/|regression\/|docs\/)(?!wip\/_drafts\/)/;
/** 发版灰区尾：只收 scripts/regression。docs/wip 脏树进自证 = 空转打全量的根。 */
const SHIP_TAIL_RE = /^(scripts\/|regression\/)/;
const SKIP_DIRTY_RE = /^docs\/wip\/_[^/]+\.(jsonl|json)$/;
const SKIP_SHIP_TAIL_RE = /(\.tmp$|^scripts\/_sdyt|_pw_node_write\.tmp$)/;
const PRODUCT_RE = /^(content|includes|mobile|api|tools)\//;

const WRITER_CMD_RE = [
  /tenonrail-suite-machine\.cjs.*--(repair|seed)\b/,
  /tenonrail-suite-count\.cjs.*--add\b/,
  /tenonrail-red-repair-machine\.cjs.*--apply\b/,
  /tenonrail-machine-commit|tenonrail-seal-commit.*--apply/,
  /tenonrail-release-commit\.cjs.*--apply/,
  /tenonrail-kickoff-cut\.cjs/,
  /tenonrail-draft-machine\.cjs.*--(fill|deliver|once)\b/,
  /tenonrail-plan-commit/,
  /tenonrail-virus-clock\.cjs.*--bump/,
  /tenonrail-ship-ready\.cjs.*--write/,
  /tenonrail-edit-tail\.cjs.*--flush/,
];

const READ_ONLY_RE = /(--self-check|--status|--check|--catalog|--ingest|--plan\b|--blueprint|--routes|--ledger|--who\b|--surface|--next\b|--daemon-check|--print\b|--triage\b|--intake\b|--hours=)/;

function norm(p) { return String(p || '').replace(/\\/g, '/'); }

function gitLines(args) {
  const r = cp.spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  if (r.status !== 0) return [];
  return String(r.stdout || '').split(/\r?\n/).filter(Boolean);
}

function listDirty() {
  const raw = cp.spawnSync('git', ['status', '--porcelain=v1', '-z'], { cwd: ROOT, encoding: 'utf8' });
  if (raw.status !== 0) return [];
  const parts = String(raw.stdout || '').split('\0');
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const s = parts[i];
    if (!s) continue;
    const xy = s.slice(0, 2);
    const rel = norm(s.slice(3));
    if (!rel) continue;
    out.push(rel);
    if (xy.indexOf('R') >= 0 || xy.indexOf('C') >= 0) i++;
  }
  return out;
}

function filterTailPaths(paths, allowMachineDocs) {
  return (paths || []).map(norm).filter(function (p) {
    if (!p || PRODUCT_RE.test(p)) return false;
    if (SKIP_DIRTY_RE.test(p)) return false;
    if (SKIP_SHIP_TAIL_RE.test(p)) return false;
    if (PENDING_REL === p) return false;
    if (allowMachineDocs && (p === '.gitignore' || p === 'AGENTS.md' || p === 'README.md' || /^docs\//.test(p)
        || p === 'config/projects/registry.json'
        || /^config\/archon-[^/]+\.json$/.test(p)
        || /^adapters\/[^/]+\.cjs$/.test(p)
        || /^\.tenonrail\/(?:rules\/[^/]+\.mdc|hooks\.json)$/.test(p)
        || p === '.cursor/hooks.json'
        || p === '.cursor/rules/tenonrail-takeover.mdc' || p === '.cursor/rules/archon-takeover.mdc')) {
      return require('./tenonrail-edit-guard.cjs').whoOwns(p).owner === 'machine';
    }
    return SHIP_TAIL_RE.test(p);
  });
}

function isWriterCommand(cmd) {
  const c = String(cmd || '');
  if (!c.trim()) return false;
  if (READ_ONLY_RE.test(c)) return false;
  return WRITER_CMD_RE.some(function (re) { return re.test(c); });
}

function routeForPath(rel) {
  const editGuard = require('./tenonrail-edit-guard.cjs');
  const w = editGuard.whoOwns(rel);
  const steps = [];
  if (!w.ok && w.owner === 'product') {
    steps.push('产品件：node scripts/tenonrail-draft-machine.cjs --blueprint <稿> → --deliver 绿 → tenonrail-kickoff-cut');
    return { path: norm(rel), owner: w.owner, steps: steps, autoCommit: false };
  }
  if (w.owner === 'suite') {
    const base = path.basename(norm(rel), '.cjs');
    steps.push('新增套件：node scripts/tenonrail-suite-count.cjs --add ' + base + '（三道账+标签+入库，不靠 near-gate 才补）');
    steps.push('改存量：node scripts/tenonrail-suite-machine.cjs --repair ' + base);
    steps.push('跑断言：node regression/run.cjs local --only=' + base);
  } else if (w.owner === 'ledger') {
    steps.push('账本：用各自 --write / suite-count --add，禁止裸改不入库');
  } else if (w.owner === 'draft') {
    steps.push('稿：node scripts/tenonrail-draft-machine.cjs --blueprint ' + rel + ' → --fill / --renew');
  } else if (w.owner === 'machine') {
    const sug = editGuard.suggestVerify(rel);
    steps.push('改完自证：' + sug.cmd);
    steps.push('记账+收口：node scripts/tenonrail-edit-tail.cjs --flush --paths=' + rel);
  } else {
    steps.push(w.route || '停下问归属');
  }
  return { path: norm(rel), owner: w.owner, route: w.route, steps: steps, autoCommit: w.owner === 'machine' || w.owner === 'suite' || w.owner === 'ledger' };
}

function suggestVerifyBatch(files) {
  const editGuard = require('./tenonrail-edit-guard.cjs');
  const cmds = [];
  (files || []).forEach(function (f) {
    const sug = editGuard.suggestVerify(f);
    if (sug && sug.cmd) cmds.push({ path: f, cmd: sug.cmd, kind: sug.kind });
  });
  const seen = {};
  return cmds.filter(function (c) {
    const k = c.cmd;
    if (seen[k]) return false;
    seen[k] = 1;
    return true;
  });
}

function runVerifyBatch(files, opts) {
  const o = opts || {};
  const editGuard = require('./tenonrail-edit-guard.cjs');
  const batch = suggestVerifyBatch(files);
  const fails = [];
  let ran = 0;
  batch.forEach(function (b) {
    if (!fs.existsSync(path.join(ROOT, b.path.replace(/\//g, path.sep)))) {
      if (b.path !== o.deletedPath) fails.push(b.path + '：未声明删除或文件丢失');
      return;
    }
    if (o.deletedPath === b.path) { fails.push(b.path + '：删除目标仍在盘'); return; }
    if (b.kind === 'syntax' && !/^scripts\//.test(b.path)) return;
    ran += 1;
    const vr = editGuard.verifyAndRecord({ paths: [b.path], cmd: b.cmd, root: ROOT, timeout: o.timeout });
    if (!vr.ok) fails.push(b.path + '：' + (vr.reason || '自证红') + (vr.detail ? ' · ' + vr.detail : ''));
  });
  /* 2026-12-08（L4 补洞）：清单类改动没有自己的 --self-check（JSON 不跑），
     但它们是第一念与登记闸的数据源。改清单必须连带验依赖方的自检，
     否则「未登记＝开机红」这类断言只在改指引时才生效——反向测试已证明假机器名能一路进盘。 */
  const MANIFEST_DEPS = {
    'regression/manifests/console-intents.json': 'scripts/lib/tenonrail-first-thought-guide.cjs',
    'regression/manifests/arch-parts.json': 'scripts/lib/tenonrail-first-thought-guide.cjs',
  };
  const depSeen = {};
  files.forEach(function (f) {
    const rel = String(f).replace(/\\/g, '/');
    const dep = MANIFEST_DEPS[rel];
    if (!dep || depSeen[dep]) return;
    depSeen[dep] = true;
    ran += 1;
    const vrDep = editGuard.verifyAndRecord({ paths: [dep], cmd: 'node ' + dep + ' --self-check', root: ROOT, timeout: o.timeout });
    if (!vrDep.ok) fails.push(rel + ' 的依赖自检红：' + dep + '：' + (vrDep.reason || '自证红') + (vrDep.detail ? ' · ' + vrDep.detail : ''));
  });
  return { ok: fails.length === 0, fails: fails, ran };
}

function appendPending(entry) {
  try {
    return require('./tenonrail-machine-books.cjs').append('pending-close', entry, { projectAfterTotal: true }).ok;
  } catch (e) { return false; }
}

function registerWrite(rel, meta) {
  const p = norm(rel);
  if (!GRAY_RE.test(p) && p !== 'regression/ci-subset.json' && p !== 'regression/suite-labels.json') {
    return { ok: false, why: '非灰区，不登记待收口' };
  }
  const row = {
    at: new Date().toISOString(),
    path: p,
    source: (meta && meta.source) || 'editor',
    cmd: (meta && meta.cmd) || '',
  };
  if (!appendPending(row)) return { ok: false, path: p, why: '改件待收口凭据写入失败' };
  const route = routeForPath(p);
  return { ok: true, path: p, next: route.steps[0] || '', route: route };
}

function shipBlocking() {
  if (process.env.TENONRAIL_DEPLOY_COMMIT_DURING_SHIP === '1') return false;
  return process.env.TENONRAIL_DEPLOY_DAEMON === '1' || process.env.TENONRAIL_SHIP_MACHINE === '1';
}

/**
 * 灰区改动：自证 + 提交器（不经人手 git add）。
 */
function sealGrayEdit(opts) {
  const o = opts || {};
  const files = filterTailPaths(o.files && o.files.length ? o.files : listDirty(), o.allowMachineDocs);
  if (!files.length) return { ok: true, skipped: true, why: '无灰区脏件' };
  if (shipBlocking() && !o.allowDuringShip) {
    const steps = files.map(function (f) { return routeForPath(f).steps; }).reduce(function (a, b) { return a.concat(b); }, []);
    return {
      ok: false, code: 'ship-pause',
      why: '发版链跑中：灰区改动等链尾 release-commit 同笔入库（勿裸 git commit）',
      steps: steps.slice(0, 6), files: files,
    };
  }
  if (process.env.TENONRAIL_NO_MACHINE_COMMIT === '1' || process.env.TENONRAIL_EDIT_TAIL_OFF === '1') {
    return { ok: true, skipped: true, why: 'TENONRAIL_NO_MACHINE_COMMIT 或 TENONRAIL_EDIT_TAIL_OFF' };
  }
  const start = performance.now();
  const vr = o.requireVerify === false ? { ok: true, skipped: 'caller', fails: [], ran: 0 } : runVerifyBatch(files, o);
  const verifyMs = Math.round(performance.now() - start);
  if (!vr.ok && o.requireVerify !== false) {
    return { ok: false, code: 'verify-fail', timings: {verifyMs}, fails: vr.fails, files: files,
      next: '修自证红后：node scripts/tenonrail-edit-tail.cjs --flush --paths=' + files.join(',') };
  }
  const mcommit = require('./tenonrail-machine-commit.cjs');
  const msg = String(o.message || ('edit-tail: ' + (o.source || 'gray') + ' ' + files.slice(0, 3).join(' ')));
  const commitStart = performance.now();
  const cm = mcommit.commitMachineEdit({
    files: files, deletedPath: o.deletedPath, message: msg, allowDuringShip: !!o.allowDuringShip,
    /* 2026-12-10：红进红出——调用方声明 requireVerify:false 时，提交闸的同一条自证也交回调用方负责。 */
    requireVerify: o.requireVerify === false ? false : undefined,
  });
  const commitMs = Math.round(performance.now() - commitStart);
  if (cm.ok && cm.sha) {
    files.forEach(function (f) {
      appendPending({ at: new Date().toISOString(), path: f, action: 'committed', sha: cm.sha });
    });
  }
  return { verify: vr, ...cm, timings: {verifyMs, commitMs} };
}

function shouldSaveCommit(rel) {
  if (process.env.TENONRAIL_EDIT_TAIL_SAVE_COMMIT === '0') return false;
  const p = norm(rel);
  if (!p) return false;
  if (/^docs\/wip\/_drafts\//.test(p)) return false;
  if (PRODUCT_RE.test(p)) return false;
  if (SKIP_DIRTY_RE.test(p)) return false;
  return GRAY_RE.test(p) || /^\.cursor\/rules\//.test(p);
}

function saveCommitOnWrite(rel, meta) {
  const p = norm(rel);
  const src = (meta && meta.source) || 'editor';
  if (!shouldSaveCommit(p)) {
    return registerWrite(p, meta || { source: 'editor-skip-commit' });
  }
  /* 正路：登记待收口，由写者命令 writer-exit / preflight 灰区 tail / --flush 入库。
     仅当 TENONRAIL_CURSOR_HOOK_COMMIT=1 时 IDE 钩才同步 seal（调试用，非发版依赖）。 */
  if (process.env.TENONRAIL_CURSOR_HOOK_COMMIT !== '1') {
    const reg = registerWrite(p, Object.assign({}, meta, { source: src + '-deferred' }));
    if (!reg.ok) return reg;
    const steps = (reg.route && reg.route.steps) || [];
    return {
      ok: true,
      registered: true,
      deferred: true,
      why: 'IDE 写入只登记；收口走写者 exit 或 node scripts/tenonrail-edit-tail.cjs --flush',
      next: steps[0] || 'node scripts/tenonrail-edit-tail.cjs --flush',
      route: reg.route,
    };
  }
  const reg = registerWrite(p, meta);
  if (!reg.ok) return reg;
  if (shipBlocking() && process.env.TENONRAIL_DEPLOY_COMMIT_DURING_SHIP !== '1') {
    return { ok: true, registered: true, deferred: true, why: '发版链：写完先登记，链尾 release-commit 入库', route: reg.route };
  }
  return sealGrayEdit({
    files: [p],
    message: 'edit-tail: save ' + path.basename(p),
    source: 'cursor-save',
    requireVerify: /^scripts\//.test(p) || /^regression\//.test(p),
  });
}

function followAfterCommand(cmd, exitCode) {
  const code = Number(exitCode);
  if (code !== 0) {
    const hint = /suite-machine.*--repair\s+(\S+)/.exec(String(cmd || ''));
    if (hint) {
      return { ok: false, routed: true, steps: ['node scripts/tenonrail-suite-machine.cjs --repair ' + hint[1]] };
    }
    return { ok: false, why: '命令未成功，尾调度不提交' };
  }
  if (!isWriterCommand(cmd)) {
    return { ok: true, skipped: true, why: '只读/非写者命令，不跟尾' };
  }
  const dirty = filterTailPaths(listDirty());
  if (!dirty.length) return { ok: true, skipped: true, why: '工作区净' };
  if (/tenonrail-machine-commit|tenonrail-seal-commit|release-commit|kickoff-cut|suite-machine.*repair|suite-count.*--add|red-repair.*apply/.test(String(cmd))) {
    const still = dirty.filter(function (p) { return !/^_|\.tmp|plan-exec/.test(p); });
    if (!still.length) return { ok: true, skipped: true, why: '写者已收口' };
  }
  return sealGrayEdit({
    files: dirty,
    source: 'after-shell:' + String(cmd || '').slice(0, 80),
    allowDuringShip: process.env.TENONRAIL_DEPLOY_COMMIT_DURING_SHIP === '1',
  });
}

function selfCheck() {
  const checks = [];
  function t(n, ok) { checks.push({ name: n, ok: !!ok }); }
  t('安装说明只收点名的根文件', filterTailPaths(['README.md']).length===0
    && filterTailPaths(['README.md','other/README.md'],true).join()==='README.md');
  t('只认点名机器根忽略规则，自动尾扫与子目录不收', filterTailPaths(['.gitignore']).length===0
    && filterTailPaths(['.gitignore','other/.gitignore'],true).join()==='.gitignore');
  t('filterTail 认 scripts', filterTailPaths(['scripts/a.cjs']).length === 1);
  t('filterTail 拒产品', filterTailPaths(['content/js/a.js']).length === 0);
  t('filterTail 拒 docs 脏树', filterTailPaths(['docs/wip/a.md', 'docs/运维维护手册.md']).length === 0);
  t('filterTail 拒 tmp', filterTailPaths(['scripts/_sdyt_1.tmp', 'foo.tmp']).length === 0);
  t('isWriter 认 repair', isWriterCommand('node scripts/tenonrail-suite-machine.cjs --repair foo'));
  t('isWriter 拒 status', !isWriterCommand('node scripts/tenonrail-ship-machine.cjs --status'));
  const r = routeForPath('scripts/tenonrail-edit-tail.cjs');
  t('指路含 flush', (r.steps || []).some(function (s) { return s.indexOf('edit-tail') >= 0; }));
  t('seal 函数存在', typeof sealGrayEdit === 'function');
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = {
  ROOT: ROOT,
  PENDING_REL: PENDING_REL,
  norm: norm,
  listDirty: listDirty,
  SHIP_TAIL_RE: SHIP_TAIL_RE,
  filterTailPaths: filterTailPaths,
  isWriterCommand: isWriterCommand,
  routeForPath: routeForPath,
  registerWrite: registerWrite,
  shouldSaveCommit: shouldSaveCommit,
  saveCommitOnWrite: saveCommitOnWrite,
  sealGrayEdit: sealGrayEdit,
  followAfterCommand: followAfterCommand,
  selfCheck: selfCheck,
};
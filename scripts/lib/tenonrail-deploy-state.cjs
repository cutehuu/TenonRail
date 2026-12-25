#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 发版状态账（2026-11-20 正路状态机 P0）
 *
 * 病：发版机只有闸没有路。中断一次就整链重来（preflight 15 分钟 ＋ qa_local 15 分钟
 *     再付一遍），「走过的不再走」不存在；`--status` 读的是日志尾巴，不是「我在第几步」。
 *
 * 账：docs/plan-exec/发布记录/.deploy-state.json（点文件，已 gitignore，和 .deploy-latest 同族）
 *     - 每步开始／结束各写一次，原子写（.tmp → rename）
 *     - head 每步后更新：preflight 会提交，head 变是常态
 *     - 唯一事实源：status 读它，resume 读它
 *
 * 用法：
 *   node scripts/lib/tenonrail-deploy-state.cjs            打印当前账（只读）
 *   node scripts/lib/tenonrail-deploy-state.cjs --json     机读
 *   node scripts/lib/tenonrail-deploy-state.cjs --clear    清账（人工重启前用）
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');
const net = require('net');

const ROOT = path.resolve(__dirname, '..', '..');
const DIR = path.join(ROOT, 'docs', 'plan-exec', '发布记录');
const FILE = path.join(DIR, '.deploy-state.json');
const EFFECTS = new Set(['apk_upload', 'assert_oss_apk', 'publish_ota', 'upload_fast', 'verify', 'prune_ota']);

function nowIso() { return new Date().toISOString(); }

function headSha() {
  try {
    return String(cp.spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout || '').trim();
  } catch (e) { return ''; }
}

/* 路径可注入：套件要用临时账做功能腿，不能污染运行态的真实账。 */
function fpath(opts) {
  return (opts && opts.file) ? String(opts.file) : FILE;
}

// 中控签发号是关联键。启动器切换身份后环境变量不一定仍在，始终用已登记项目和唯一派发互证。
function releaseBinding(id,book,project) {
  if (!id || !project || book.readError || book.damagedLines.length) return null;
  const rows=book.rows.filter(r=>r.runId===id && r.intentId==='release' && ['planned','running'].includes(r.kind));
  const planned=rows.filter(row=>row.kind==='planned');
  const taskId=planned[0]?.taskId;
  if (planned.length!==1 || !taskId || !rows.some(r=>r.kind==='running')
      || !rows.every(r=>r.taskId===taskId && r.project===project)) return null;
  return {taskId,project};
}

function originalBinding(id) {
  return releaseBinding(id,require('./tenonrail-console-bus.cjs').inspect(),require('./tenonrail-paths.cjs').currentProject()?.project);
}

function readState(opts) {
  try {
    const state = JSON.parse(fs.readFileSync(fpath(opts), 'utf8'));
    if (opts && opts.strict && (!state || !state.runId || !Array.isArray(state.steps))) {
      throw new Error('发版状态账缺少运行身份或步骤');
    }
    if (state && !state.taskId && fpath(opts)===FILE && /^console-\d+-[a-f0-9]+$/.test(state.consoleRunId || '')) {
      // 旧账仅在读取时关联，不回写原证。不接受其他项目同号或多条计划。
      const original=originalBinding(state.consoleRunId);
      if (original && (!state.project || state.project===original.project)) return {...state,...original};
    }
    return state;
  } catch (e) {
    if (opts && (opts.strict || opts.runId) && (e.code !== 'ENOENT' || opts.runId)) throw e;
    return null;
  }
}

function ownedState(opts) {
  const st = readState(opts);
  if (opts && opts.runId && (!st || st.runId !== opts.runId || st.state !== 'running')) {
    throw new Error('发版状态账已不属于本轮：' + opts.runId);
  }
  return st;
}

function releaseSocket(root, role) {
  const git = cp.spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: root, encoding: 'utf8' });
  let identity = fs.realpathSync(git.status === 0 && git.stdout.trim() ? git.stdout.trim() : root);
  return localSocket(identity,role);
}

function localSocket(identity,role) {
  if (process.platform === 'win32') identity = identity.toLowerCase();
  const digest = crypto.createHash('sha256').update(identity + ':' + role).digest('hex');
  if (process.platform === 'win32') return { path: '\\\\.\\pipe\\tenonrail-release-' + digest.slice(0, 28) };
  /* 本机内核持锁。套接字只用于占用地址，接受连接后立即关闭。 */
  return { host: '127.0.0.1', port: 32000 + (parseInt(digest.slice(0, 8), 16) % 24000), exclusive: true };
}

function claimRelease(root, role) {
  return claimSocket(releaseSocket(root,role));
}

// 本地项目的工作账由操作系统持锁。进程退出即释放，和调用方的 Git 环境无关。
async function withProjectLock(root,role,operation) {
  const release=await claimSocket(localSocket(fs.realpathSync(root),role));
  try { return await operation(); } finally { await release(); }
}

function claimSocket(address) {
  return new Promise(function (resolve, reject) {
    const server = net.createServer(function (socket) { socket.destroy(); });
    server.once('error', reject);
    server.listen(address, function () {
      server.unref();
      resolve(function () { return new Promise(function (done) { server.close(done); }); });
    });
  });
}

function pidMayBeAlive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; }
  catch (e) { return e && e.code !== 'ESRCH'; }
}

function sweepStaleTmp(file) {
  const dir = path.dirname(file);
  const base = path.basename(file);
  let names = [];
  try { names = fs.readdirSync(dir); } catch (e) { return; }
  const now = Date.now();
  names.forEach(function (n) {
    if (n.indexOf(base + '.') !== 0 || n.slice(-4) !== '.tmp') return;
    const f = path.join(dir, n);
    try {
      if (now - fs.statSync(f).mtimeMs > 3600 * 1000) fs.unlinkSync(f);
    } catch (e2) { /* 占着就下次 */ }
  });
}

function replaceStateFile(tmp, file) {
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (error) {
      if (attempt === 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error;
      sleepMs(100 * (attempt + 1));
    }
  }
}

function inProductAdmission(st, isAlive = pidMayBeAlive) {
  if (!st || st.state !== 'running' || !isAlive(Number(st.pid || 0))) return false;
  if (st.snapshotIso && /^[0-9a-f]{40}$/i.test(st.shipReadHead || '')) return false;
  const preflight = (st.steps || []).find(step => step.id === 'preflight');
  return !!preflight && ['pending', 'running'].includes(preflight.status);
}

function writeState(obj, opts) {
  const file = fpath(opts);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try { sweepStaleTmp(file); } catch (eSw) { /* 清不掉不影响写 */ }
  const tmp = file + '.' + process.pid + '-' + crypto.randomBytes(6).toString('hex') + '.tmp';
  const body = JSON.stringify(obj, null, 2);
  let fd;
  try {
    fd = fs.openSync(tmp, 'wx', 0o600);
    fs.writeFileSync(fd, body, 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    replaceStateFile(tmp, file);
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    try { fs.unlinkSync(tmp); } catch (_) { /* 旧状态保持原样 */ }
  }
  return obj;
}

/**
 * 开一轮账。resume 时传 resumeOf：已 ok 的步骤原样带过来（走过的不再走）。
 * @param {object} opts { preset, order, head, resumeOf }
 */
function begin(opts) {
  const o = opts || {};
  const order = Array.isArray(o.order) ? o.order.slice() : (Array.isArray(o.steps) ? o.steps.slice() : []);
  const carry = {};
  ((o.resumeOf && o.resumeOf.steps) || []).forEach(function (s) {
    if (s && s.status === 'ok') carry[s.id] = s;
  });
  const head = String(o.head || headSha());
  let source=null;
  if (fpath(o)===FILE && /^console-\d+-[a-f0-9]+$/.test(o.consoleRunId || '')) {
    source=originalBinding(o.consoleRunId);
    if (!source) throw Error('原发版任务与项目未通过派发核对，不能开轮');
  }
  const st = {
    ...source,
    runId: nowIso().replace(/[:.]/g, '-') + '-' + process.pid,
    preset: String(o.preset || ''),
    consoleRunId: String(o.consoleRunId || ''),
    startHead: head,
    head: head,
    startedAt: nowIso(),
    finishedAt: '',
    state: 'running',
    pid: process.pid,
    resumedFrom: o.resumeOf ? String(o.resumeOf.runId || '') : '',
    ...(o.requireInheritedApk && order.includes('publish_ota') && !order.includes('apk_upload') ? {requireInheritedApk:true} : {}),
    /* 2026-11-22：resume 时把上一轮的 gate 级断点也带过来——
       否则 qa_local 每次都从头跑 6 个 gate（regression-local 单把就 8-10 分钟）。 */
    qaGates: (o.resumeOf && o.resumeOf.qaGates) || {},
    qaGatesHead: (o.resumeOf && o.resumeOf.qaGatesHead) || '',
    qaGatesInputs: (o.resumeOf && o.resumeOf.qaGatesInputs) || {},
    steps: order.map(function (id) {
      return carry[id] || { id: id, status: 'pending', at: '', ms: 0, error: '' };
    }),
    reds: [],
    effects: {},
    rev: null,
  };
  return writeState(st, o);
}

function reserve(st,id,request,opts) {
  const receipt=require('./tenonrail-transfer-receipt.cjs');
  return writeState(receipt.reserve(st,id,request,{file:fpath(opts)}),opts);
}

function stepStart(id, opts) {
  const st = ownedState(opts);
  if (!st) return null;
  const s = (st.steps || []).filter(function (x) { return x.id === id; })[0];
  if (!s && opts && opts.runId) throw new Error('发版状态账没有步骤：' + id);
  const prior=st.effects?.[id] && require('./tenonrail-transfer-receipt.cjs').priorTransfer(st,id,{...opts,file:fpath(opts)});
  if(prior)return prior;
  if (s) { s.status = 'running'; s.at = nowIso(); s.ms = 0; s.error = ''; }
  if (EFFECTS.has(id)) {
    st.effects = st.effects || {};
    st.effects[id] = { phase: 'started', startedAt: nowIso() };
  }
  st.state = 'running';
  return writeState(st, opts);
}

function patch(fields, opts) {
  const st = ownedState(opts);
  if (!st) return null;
  Object.assign(st, fields || {});
  return writeState(st, opts);
}

function recordApkIdentity(request, opts) {
  const st = ownedState(opts);
  const effect = st?.effects?.apk_upload;
  const targets = request?.targets;
  if (!effect || effect.phase !== 'started' || !Number.isSafeInteger(request?.code) || request.code <= 0
      || !Array.isArray(targets) || new Set(targets.map(item => item.key)).size !== targets.length
      || !['oss:official', 'site:official', 'brand:official'].every(key => targets.some(item => item.key === key))
      || !targets.every(item => /^[a-f0-9]{64}$/.test(item.sha256 || '') && Number.isSafeInteger(item.bytes) && item.bytes > 0)) {
    throw new Error('本轮 APK 传输身份不完整');
  }
  if (effect.request && JSON.stringify(effect.request) !== JSON.stringify(request)) throw new Error('本轮 APK 身份不能换包');
  return reserve(st,'apk_upload',request,opts);
}

function acceptApkReadback(observed, opts) {
  const st = readState({ ...opts, strict: true });
  const effect = st?.effects?.apk_upload;
  const step = st?.steps?.find(item => item.id === 'apk_upload');
  const targets = effect?.request?.targets;
  if (!opts?.runId || st?.runId !== opts.runId || !step || !['running', 'failed'].includes(st.state)
      || (st.state === 'running' && pidMayBeAlive(Number(st.pid || 0)))
      || !Array.isArray(targets) || !targets.length || !['started', 'uncertain'].includes(effect.phase)) {
    return { ok: false, why: '本轮没有可核对的 APK 传输身份' };
  }
  if (!Array.isArray(observed) || new Set(observed.map(item => item.key)).size !== observed.length) {
    return { ok: false, why: 'APK 读回目标重复或缺名单' };
  }
  const byKey = new Map(observed.map(item => [item.key, item]));
  const unresolved = targets.filter(expected => {
    const item = byKey.get(expected.key);
    return item?.phase !== 'match' || item.sha256 !== expected.sha256 || item.bytes !== expected.bytes;
  }).map(item => item.key);
  if (unresolved.length) return { ok: false, unresolved, why: '仍有 APK 目标缺本轮实物' };
  const apk = targets.find(item => item.key === 'oss:official');
  if (!apk) return { ok: false, why: '缺本轮官方 APK 身份' };
  const at = nowIso();
  step.status = 'ok';
  step.error = '';
  step.at = at;
  effect.phase = 'confirmed';
  effect.finishedAt = at;
  effect.receipt = { sha256: apk.sha256, bytes: apk.bytes, recovered: true, targets: observed };
  writeState(st, opts);
  return { ok: true, pending: reconciliationNeed(st) };
}

function validOtaRequest(request) {
  return /^\d{1,16}$/.test(request?.revision || '')
    && /^[a-f0-9]{64}$/.test(request.filesSha256 || '') && /^[a-f0-9]{64}$/.test(request.zip?.sha256 || '')
    && Number.isSafeInteger(request.count) && request.count > 0
    && Number.isSafeInteger(request.zip?.bytes) && request.zip.bytes > 0
    && (!request.prefix || new RegExp('^ota/latest/' + request.revision + '/[a-f0-9]{64}$').test(request.prefix));
}

function recordOtaIdentity(request, opts) {
  const st = ownedState(opts);
  const effect = st?.effects?.publish_ota;
  if (effect?.phase !== 'started' || !validOtaRequest(request)) throw new Error('本轮热更预写身份不全');
  if (effect.request && JSON.stringify(effect.request) !== JSON.stringify(request)) throw new Error('本轮热更身份不能换包');
  return reserve(st,'publish_ota',request,opts);
}

function acceptOtaReadback(observed, opts) {
  const st = readState({ ...opts, strict: true });
  const effect = st?.effects?.publish_ota;
  const request = effect?.request;
  const step = st?.steps?.find(item => item.id === 'publish_ota');
  if (!opts?.runId || st?.runId !== opts.runId || !step || !['running','failed'].includes(st.state)
      || (st.state === 'running' && pidMayBeAlive(Number(st.pid || 0)))
      || !request || !['started','uncertain'].includes(effect.phase)
      || !observed?.ok || observed.oss !== true || observed.revision !== request.revision
      || observed.filesSha256 !== request.filesSha256 || observed.zip?.sha256 !== request.zip?.sha256
      || observed.zip?.bytes !== request.zip?.bytes || observed.checked !== request.count + 1
      || observed.prefix !== request.prefix) {
    return { ok: false, why: '缺同轮热更逐对象字节回执' };
  }
  const at = nowIso();
  step.status = 'ok';
  step.error = '';
  step.at = at;
  effect.phase = 'confirmed';
  effect.finishedAt = at;
  effect.receipt = { revision: request.revision, oss: true, recovered: true, checked: observed.checked };
  writeState(st, opts);
  return { ok: true, pending: reconciliationNeed(st) };
}

function canPrepareRecoveredOta(st, runId, otaGuardRefused = false) {
  const apk = st?.effects?.apk_upload;
  const approved = ['preflight','ship_ready','qa_local','apk_build','apk_upload'];
  const notSent = ['publish_ota','deploy_pack','upload_fast','verify','prune_ota'];
  const interrupted = otaGuardRefused && st?.effects?.publish_ota?.phase==='uncertain'
    && !st.effects.publish_ota.request && st.steps.some(step=>step.id==='publish_ota' && step.status==='error');
  const confirmed = apk?.phase==='confirmed' && (apk.receipt?.recovered===true && validApkReadback(apk) || interrupted
    && st.effects.assert_oss_apk?.phase==='confirmed' && apk.request?.targets?.some(target=>
      target.key==='oss:official' && target.sha256===apk.receipt?.sha256 && target.bytes===apk.receipt?.bytes));
  return !!(runId && st?.runId === runId && st.preset === 'store' && st.consoleRunId && st.snapshotIso &&
    /^[a-f0-9]{40}$/.test(st.shipReadHead || '') &&
    ['failed','running'].includes(st.state) && !(st.state === 'running' && pidMayBeAlive(Number(st.pid || 0))) &&
    confirmed &&
    approved.every(id=>st.steps.some(step=>step.id===id && step.status==='ok')) &&
    notSent.every(id=>(id==='publish_ota' && interrupted) || (!st.effects[id]
      && st.steps.some(step=>step.id===id && ['pending','skipped'].includes(step.status)))) &&
    st.steps.some(step=>step.id==='assert_oss_apk' && ['pending','skipped','error','ok'].includes(step.status)));
}

function validApkReadback(apk) {
  const targets = apk.request?.targets;
  const rows = apk.receipt?.targets;
  if (!Array.isArray(targets) || !Array.isArray(rows) || targets.length !== rows.length ||
      !targets.some(target=>target.key === 'oss:official' && target.sha256 === apk.receipt.sha256 &&
          target.bytes === apk.receipt.bytes)) return false;
  const observed = new Map(rows.map(item=>[item.key,item]));
  return observed.size === rows.length && targets.every(target=>{
    const item = observed.get(target.key);
    return item?.phase === 'match' && item.sha256 === target.sha256 && item.bytes === target.bytes;
  });
}

function prepareRecoveredOta(request, opts) {
  const st = readState({ ...opts, strict: true });
  if (!canPrepareRecoveredOta(st,opts?.runId,opts?.otaGuardRefused) || !validOtaRequest(request) || !request.prefix) {
    return {ok:false,why:'原轮缺已核实的 APK 或首次热更预写身份'};
  }
  const at = nowIso();
  const apkCheck = st.steps.find(step=>step.id === 'assert_oss_apk');
  const publish = st.steps.find(step=>step.id === 'publish_ota');
  Object.assign(apkCheck,{status:'ok',at,error:''});
  Object.assign(publish,{status:'running',at,error:''});
  st.effects.publish_ota = {phase:'started',startedAt:at,request};
  writeState(st,opts);
  return {ok:true};
}

function canPrepareRecoveredSite(st, runId) {
  if (!runId || st?.runId !== runId || !st.consoleRunId || !st.snapshotIso || !st.shipReadHead
      || !['failed', 'running'].includes(st.state) || (st.state === 'running' && pidMayBeAlive(Number(st.pid || 0)))
      || !['store', 'ota_fast'].includes(st.preset) || st.effects?.upload_fast || st.effects?.verify
      || !st.effects?.publish_ota?.request?.prefix) return false;
  const upstream = ['preflight', 'ship_ready', 'qa_local', 'assert_oss_apk'];
  if (st.preset === 'store') upstream.push('apk_build', 'apk_upload');
  return upstream.every(id => st.steps?.some(step => step.id === id && step.status === 'ok'))
    && (st.preset !== 'store' || st.effects?.apk_upload?.phase === 'confirmed');
}

function prepareRecoveredSite(identity, opts) {
  const st = readState({ ...opts, strict: true });
  if (!canPrepareRecoveredSite(st, opts?.runId) || st.effects.publish_ota.phase !== 'confirmed'
      || st.effects.publish_ota.receipt?.revision !== identity?.revision || !/^[a-f0-9]{64}$/.test(identity?.sha256 || '')) {
    return { ok: false, why: '前序未确证，不能登记本轮服务端包' };
  }
  const pack = st.steps.find(step => step.id === 'deploy_pack');
  const send = st.steps.find(step => step.id === 'upload_fast');
  if (!pack || !send) return { ok: false, why: '本轮缺服务端打包或上传步骤' };
  const at = nowIso();
  Object.assign(pack, { status: 'ok', at, error: '' });
  Object.assign(send, { status: 'running', at, error: '' });
  st.effects.upload_fast = { phase: 'started', startedAt: at, request: { sha256: identity.sha256, revision: identity.revision } };
  writeState(st, opts);
  return { ok: true };
}

function recordUploadIdentity(identity, opts) {
  if (!identity || !/^[a-f0-9]{64}$/.test(identity.sha256) || !/^\d{1,16}$/.test(identity.revision)) {
    throw new Error('发布包预写身份无效');
  }
  const st = ownedState(opts);
  const effect = st && st.effects && st.effects.upload_fast;
  if (!effect || effect.phase !== 'started') throw new Error('本轮没有可记录身份的服务端上传步骤');
  if (effect.request && (effect.request.sha256 !== identity.sha256 || effect.request.revision !== identity.revision)) {
    throw new Error('本轮服务端包身份不能换包');
  }
  return reserve(st,'upload_fast',{sha256:identity.sha256,revision:identity.revision},opts);
}

function acceptInspectedUpload(readback, opts) {
  const st = readState({ ...opts, strict: true });
  if (!st || !opts || !opts.runId || st.runId !== opts.runId
      || !['running', 'failed'].includes(st.state)) {
    return { ok: false, why: '本轮运行身份不允许恢复服务端回执' };
  }
  if (st.state === 'running' && pidMayBeAlive(Number(st.pid || 0))) {
    return { ok: false, why: '本轮进程仍在运行' };
  }
  const effect = st.effects && st.effects.upload_fast;
  const request = effect && ['started', 'uncertain'].includes(effect.phase) && effect.request;
  if (!request || !readback || readback.phase !== 'active' || !readback.success
      || readback.package_sha256 !== request.sha256 || String(readback.revision) !== request.revision) {
    return { ok: false, why: '缺与本轮身份吻合的服务端读回' };
  }
  const step = st.steps.find(item => item.id === 'upload_fast');
  if (!step) return { ok: false, why: '本轮没有服务端上传步骤' };
  step.status = 'ok';
  step.error = '';
  step.at = nowIso();
  effect.phase = 'confirmed';
  effect.finishedAt = nowIso();
  effect.receipt = { revision: request.revision, packageSha256: request.sha256, recovered: true };
  writeState(st, opts);
  return { ok: true, runId: st.runId, revision: request.revision, pending: reconciliationNeed(st) };
}

function acceptOnlineReadback(observed, opts) {
  const st = readState({ ...opts, strict: true });
  if (!st || !opts || st.runId !== opts.runId || !['running', 'failed'].includes(st.state)
      || (st.state === 'running' && pidMayBeAlive(Number(st.pid || 0)))) {
    return { ok: false, why: '本轮身份或运行状态不允许核对线上结果' };
  }
  if (!canVerifyRecovered(st)) {
    return { ok: false, why: '除了线上核对仍有其他外部步骤待查' };
  }
  const upload = st.effects && st.effects.upload_fast;
  const receipt = upload && upload.phase === 'confirmed' && upload.receipt;
  if (!receipt || !observed || observed.checked !== true || observed.revision !== receipt.revision
      || observed.packageSha256 !== receipt.packageSha256 || observed.snapshotHead !== st.shipReadHead
      || !/^[a-f0-9]{64}$/i.test(receipt.packageSha256 || '')) {
    return { ok: false, why: '线上核对与本轮冻结和解包凭据不吻合' };
  }
  const step = st.steps.find(item => item.id === 'verify');
  if (!step) return { ok: false, why: '本轮缺线上验证步骤' };
  const at = nowIso();
  step.status = 'ok';
  step.error = '';
  step.at = at;
  st.effects.verify = { ...st.effects.verify, phase: 'confirmed', finishedAt: at, receipt: observed };
  const cleanup = st.effects.prune_ota;
  if (cleanup && ['started', 'uncertain'].includes(cleanup.phase)) {
    const cleanupStep = st.steps.find(item => item.id === 'prune_ota');
    if (!cleanupStep) return { ok: false, why: '本轮清理缺对应步骤' };
    const why = '线上结果已重新核对，未确认的旧件清理由后续按当前引用重新评估';
    cleanupStep.status = 'deferred';
    cleanupStep.error = why;
    cleanupStep.at = at;
    st.effects.prune_ota = { ...cleanup, phase: 'deferred', deferredAt: at, why };
    st.cleanupPending = cleanupPendingRecord(st, why, at, cleanup.receipt);
  }
  // 证明原轮外部结果已一致，仍保留它是中断／失败轮，后续可以另起新的完整轮。
  st.state = 'failed';
  if (!st.finishedAt) st.finishedAt = at;
  writeState(st, opts);
  return { ok: true, runId: st.runId, state: st.state, revision: observed.revision };
}

function stepEnd(id, res, opts) {
  const r = res || {};
  const st = ownedState(opts);
  if (!st) return null;
  const s = (st.steps || []).find(x=>x.id===id);
  if (!s && opts && opts.runId) throw new Error('发版状态账没有步骤：' + id);
  if(st.effects?.[id])require('./tenonrail-transfer-receipt.cjs').checkEnd(st,id,r);
  if (s) {
    s.status = String(r.status || 'ok');
    s.at = nowIso();
    s.ms = Number(r.ms || 0);
    s.error = String(r.error || '');
  }
  const confirmedSkip = id === 'prune_ota' && r.status === 'skipped' && r.receipt?.status === 'skipped';
  const deferredCleanup = id === 'prune_ota' && r.status === 'deferred';
  if (EFFECTS.has(id) && (r.status !== 'skipped' || confirmedSkip)) {
    st.effects = st.effects || {};
    const prior = st.effects[id] || {};
    st.effects[id] = deferredCleanup
      ? { ...prior, phase: 'deferred', finishedAt: nowIso(), deferredAt: nowIso(),
        why: String(r.error || r.receipt?.why || '线上已验，旧件清理待恢复'), receipt: r.receipt || null }
      : { ...prior, phase: r.status === 'ok' || confirmedSkip ? 'confirmed' : 'uncertain',
        finishedAt: nowIso(), receipt: r.receipt || null };
    if (id === 'prune_ota' && (r.status === 'ok' || confirmedSkip)) st.cleanupPending = null;
  }
  if (deferredCleanup) {
    st.cleanupPending = cleanupPendingRecord(st, String(r.error || r.receipt?.why || '线上已验，旧件清理待恢复'),
      st.effects.prune_ota.deferredAt, r.receipt || null);
  }
  st.head = headSha() || st.head;      /* preflight 会提交：head 每步后刷新，resume 才不会误判漂移 */
  return writeState(st, opts);
}

function finish(res, opts) {
  const r = res || {};
  const st = ownedState(opts);
  if (!st) return null;
  st.state = r.ok ? (cleanupDeferred(st) ? 'cleanup-pending' : 'ok') : 'failed';
  st.finishedAt = nowIso();
  st.head = headSha() || st.head;
  if (r.rev) st.rev = String(r.rev);
  if (Array.isArray(r.reds)) st.reds = r.reds;
  if (r.interruption) st.interruption = r.interruption;
  return writeState(st, opts);
}

/* 清账必须回报真结果：2026-11-20 实测 unlink 会撞句柄（EPERM/EBUSY），
   原先吞掉异常、调用方照打印「已清账」，账其实还在——那是假绿。
   这里重试并如实返回；删不掉就让调用方报错退出。 */
function sleepMs(ms) {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
  catch (e) { const end = Date.now() + ms; while (Date.now() < end) { /* 退化自旋 */ } }
}

/**
 * 有没有一轮还在跑：并发双发会互相踩树（resume 从 publish 之后起时不经过守卫锁）。
 * alive 用 kill(pid,0) 判，不看时间——进程真活着才是活着。
 */
/** 把已退出进程显示为中断，保留原始账给受控核对。 */
function markInterruptedIfStale(opts) {
  const st = readState(opts);
  if (!st || st.state !== 'running') return { changed: false, state: st };
  const pid = Number(st.pid || 0);
  if (!pid) return { changed: false, state: st };
  if (pidMayBeAlive(pid)) return { changed: false, state: st };
  const runStep = (st.steps || []).filter(function (x) { return x.status === 'running'; })[0];
  if (runStep) {
    runStep.status = 'error';
    runStep.error = 'interrupted（进程已不在，常见：手工停后台任务）';
    runStep.at = nowIso();
  }
  st.state = 'failed';
  st.finishedAt = nowIso();
  st.interruption = { stage: runStep?.id || (st.snapshotIso ? 'between-steps' : 'snapshot'),
    why: '运行进程已退出，最后一次落盘的步骤未完成' };
  /* 状态查询只投影中断，留下原始检查点供同轮核对。 */
  return { changed: true, state: st };
}

/**
 * 进程退出钩子专用：强制把 running 状态标为中断并写盘（P0-3 自收口）。
 * 与 markInterruptedIfStale 的区别：那个要 pid 已死才标（供后来者查询时收尾）；
 * 这个在 exit 钩子里调用——此刻进程正在退出，不能再等 pid 检测，否则留下假 running 挡入库。
 * 正常 finish 后 state 已非 running，本函数自然 no-op。
 */
function markInterruptedOnExit(opts) {
  const st = readState(opts);
  if (!st || st.state !== "running") return { changed: false, state: st && st.state };
  const runStep = (st.steps || []).filter(function (x) { return x.status === "running"; })[0];
  if (runStep) {
    runStep.status = "error";
    runStep.error = "interrupted（进程退出钩子：本轮未正常收尾）";
    runStep.at = nowIso();
  }
  st.state = "failed";
  st.finishedAt = nowIso();
  st.interruption = { stage: runStep ? runStep.id : (st.snapshotIso ? "between-steps" : "snapshot"),
    why: "运行进程退出，最后一次落盘的步骤未完成（退出钩子自动标记）" };
  writeState(st, opts);
  return { changed: true, state: st.state, runId: st.runId };
}

function activeRun(opts) {
  const st = readState(opts);
  if (!st || st.state !== 'running') return { running: false };
  const pid = Number(st.pid || 0);
  const alive = pidMayBeAlive(pid);
  const steps = st.steps || [];
  const step = steps.find(x => x.status === 'running') || null;
  // 最后一步结束到 finish 入账之间仍持有本轮。不能虚构执行步骤，恢复仍只认 step。
  let phase = 'unknown';
  if (step) phase = 'step';
  else if (steps.length && steps.every(x => x.status === 'pending')) phase = 'startup';
  else if (steps.length && steps.every(x => ['ok','error','skipped','deferred'].includes(x.status))) phase = 'archive';
  else if (steps.some(x => x.status === 'pending')) phase = 'transition';
  return { running: true, pid, alive, preset: st.preset, runId: st.runId, head: st.head,
    step, phase, shipReadHead: st.shipReadHead };
}

function clear(opts) {
  const file = fpath(opts);
  for (let i = 0; i < 6; i += 1) {
    try {
      fs.unlinkSync(file);
      return true;
    } catch (e) {
      if (e && e.code === 'ENOENT') return true;
      const retriable = e && (e.code === 'EPERM' || e.code === 'EBUSY' || e.code === 'EACCES');
      if (!retriable) return false;
      sleepMs(150 * (i + 1));
    }
  }
  return false;
}

/**
 * 断点在哪：返回 { ok, why, preset, order, remaining, head }。
 * - 全 ok ⇒ why=already-ok
 * - head 漂移 ⇒ why=head-drift（必须显式 --allow-head-change 或 restart）
 */
/* 清理失败不等于发版失败，但绝不能用 state=ok 吞掉：集中在这一处判定，状态账、
   起链闸、核对发版和 console 都读同一份待清理事实。 */
function cleanupDeferred(st) {
  const effect = st?.effects?.prune_ota;
  if (effect?.phase === 'deferred') return true;
  if (st?.cleanupPending) return true;
  const step = (st?.steps || []).find(item => item.id === 'prune_ota');
  return !!(step && step.status === 'deferred' && effect?.phase !== 'confirmed');
}

function cleanupPendingRecord(st, why, at, receipt) {
  const ops = Array.isArray(receipt?.operations) ? receipt.operations.map(op => ({
    file: op.file || '', ok: op.ok === true, error: op.error || '',
  })) : [];
  return {
    step: 'prune_ota',
    runId: st.runId || '',
    consoleRunId: st.consoleRunId || '',
    snapshotHead: st.shipReadHead || st.head || '',
    frozenRoot: st.shipReadRoot || '',
    retireManifest: 'regression/manifests/retired-bundle-files.json',
    retirePlanSha256: String(receipt?.retirePlanSha256 || ''),
    why: String(why || '线上已验，旧件清理待恢复'),
    at: at || nowIso(),
    operations: ops,
  };
}

function cleanupPendingDetail(st) {
  if (!st || !cleanupDeferred(st)) return null;
  const effect = st.effects?.prune_ota || {};
  const record = st.cleanupPending && typeof st.cleanupPending === 'object' ? st.cleanupPending : {};
  const receipt = effect.receipt || {};
  const step = (st.steps || []).find(item => item.id === 'prune_ota');
  return {
    ...record,
    runId: record.runId || st.runId || '',
    snapshotHead: record.snapshotHead || st.shipReadHead || st.head || '',
    frozenRoot: record.frozenRoot || st.shipReadRoot || '',
    retirePlanSha256: record.retirePlanSha256 || '',
    why: record.why || effect.why || step?.error || receipt.why || '线上已验，旧件清理待恢复',
    objects: [
      'regression/manifests/retired-bundle-files.json 中已退役的站点 bundle 文件',
      'ota/latest 与 ota/stable 中不再被引用的旧 OTA 对象',
    ],
    operations: Array.isArray(record.operations) && record.operations.length ? record.operations
      : (Array.isArray(receipt.operations) ? receipt.operations : []),
    original: {
      runId: st.runId || '',
      consoleRunId: st.consoleRunId || '',
      snapshotHead: st.shipReadHead || st.head || '',
      frozenRoot: st.shipReadRoot || '',
      verifyRevision: st.effects?.verify?.receipt?.revision || '',
      packageSha256: st.effects?.upload_fast?.request?.sha256
        || st.effects?.upload_fast?.receipt?.packageSha256 || '',
      otaRevision: st.effects?.publish_ota?.request?.revision || '',
    },
  };
}

/* 本轮外部动作发出后，只有完整的验证腿与运行回执可以关闭重试风险。 */
function reconciliationNeed(st) {
  if (!st) return [];
  const effects = st.effects || {};
  const cleanupPending = cleanupDeferred(st);
  if (st.state === 'ok' && !cleanupPending) return [];
  const localOrReadOnly = new Set(['apk_build', 'assert_oss_apk', 'deploy_pack', 'verify']);
  const uncertain = Object.keys(effects).filter(id => !localOrReadOnly.has(id) && effects[id].phase !== 'confirmed');
  if (cleanupPending && !uncertain.includes('prune_ota')) uncertain.push('prune_ota');
  if (['apk_upload', 'publish_ota', 'upload_fast'].some(id => effects[id])
    && (!effects.verify || effects.verify.phase !== 'confirmed')) uncertain.push('verify');
  return Array.from(new Set(uncertain));
}

/* 2026-12-06 根治「两把尺」漏洞：起链老闸与发版卫士必须用同一把尺判上一轮。
   卫士 tenonrail-release-guardian.cjs 已按主人令判「failed 且 finishedAt 有值＝已收口的历史事实，不挡本轮」
   （判据就是 finishedAt；源码注明 reconciliationNeed 对历史 failed 恒空、不能当收口判据）。
   但 tenonrail-release-auto.cjs 旧闸用 reconciliationNeed(st).length 直接 die，把卫士短路 ⇒ 死循环：
   修好的上传脚本要等新一轮才能补站点实物，老闸却不让起新轮。
   本函数是唯一真相源：running（进程可能还活着）必挡；failed 未收盘（无 finishedAt）必挡；
   failed 已收盘是历史事实放行；清理待续始终阻挡新轮，直到原轮清理确认。 */
function blocksNewRound(st) {
  if (!st) return false;
  if (st.state === 'running') return true;
  if (cleanupDeferred(st)) return true;
  if (st.state === 'failed') {
    if (!st.finishedAt) return true;
    const effects = st.effects || {};
    const outstanding = reconciliationNeed(st);
    return outstanding.length > 0 && ['apk_upload','publish_ota','upload_fast'].some(id =>
      effects[id]?.request || effects[id]?.phase === 'confirmed');
  }
  return reconciliationNeed(st).length > 0;
}

function canVerifyRecovered(st) {
  const pending = reconciliationNeed(st);
  return pending.length > 0 && pending.every(id => id === 'verify' || id === 'prune_ota')
    && st.effects?.upload_fast?.phase === 'confirmed';
}

function inheritedApkReceipt(st) {
  const check = st?.effects?.assert_oss_apk;
  const receipt = check?.receipt;
  if (check?.phase !== 'confirmed' || receipt?.source !== 'prior-confirmed-apk' || !receipt.runId ||
      !/^[a-f0-9]{40}$/.test(receipt.head || '') || !/^[a-f0-9]{64}$/.test(receipt.sha256 || '') ||
      !Number.isSafeInteger(receipt.bytes) || receipt.bytes <= 0 ||
      !Number.isSafeInteger(receipt.code) || receipt.code <= 0) return null;
  return receipt;
}

function verifiedReleaseRow(st, row, base) {
  const effects = st.effects || {};
  const identity = (row && row.shipIdentity) || {};
  const stages = new Set((st.steps || []).map(step => step.id));
  const completed = id => Array.isArray(row && row.steps) && row.steps.some(step => step.id === id && step.status === 'ok');
  const confirmed = id => {
    const effect = effects[id];
    return effect && effect.phase === 'confirmed' && effect.receipt ? effect.receipt : {};
  };
  const online = identity.onlineRevision;
  const verify = confirmed('verify');
  const unpack = confirmed('upload_fast');
  const ota = confirmed('publish_ota');
  const apk = confirmed('apk_upload');
  const inherited = inheritedApkReceipt(st);
  const inheritedOkay = !st.requireInheritedApk ||
    (inherited && completed('assert_oss_apk') && inherited.sha256 === identity.apkSha256 &&
      verify.apkSha256 === inherited.sha256 && verify.apkBytes === inherited.bytes);
  return inheritedOkay && row && row.runId === st.runId && row.ok === true && st.consoleRunId && row.consoleRunId === st.consoleRunId
    && /^[0-9a-f]{40}$/i.test(st.shipReadHead || '') && identity.snapshotHead === st.shipReadHead && st.shipReadHead === base
    && completed('verify') && verify.checked === true && /^\d+$/.test(online || '') && verify.revision === online
    && (!stages.has('upload_fast') || (completed('upload_fast') && (unpack.noChanges === true
      || (unpack.revision === online && identity.nativeRevision === online
        && /^[a-f0-9]{64}$/i.test(unpack.packageSha256 || '')
        && (!(effects.upload_fast && effects.upload_fast.request)
          || (effects.upload_fast.request.sha256 === unpack.packageSha256
            && effects.upload_fast.request.revision === unpack.revision))))))
    && (!stages.has('publish_ota') || (completed('publish_ota') && ota.oss === true
      && ota.revision === identity.otaRevision && (identity.otaRevision === online || unpack.noChanges === true)))
    && (!stages.has('apk_upload') || (completed('apk_upload') && completed('assert_oss_apk')
      && /^[0-9a-f]{64}$/i.test(apk.sha256 || '') && apk.sha256 === identity.apkSha256));
}

function reconcileTerminal(opts) {
  const o = opts || {};
  const st = readState({ ...o, strict: true });
  if (!st) return { ok: false, why: '还没有发版记录' };
  const cleanup = cleanupPendingDetail(st);
  if (cleanup) {
    return { ok: false, why: '线上已验证，原轮清理待核：' + cleanup.why, runId: st.runId,
      needs: ['prune_ota'], cleanupPending: cleanup };
  }
  if ((st.state === 'ok' && !reconciliationNeed(st).length)
      || (st.state === 'failed' && !reconciliationNeed(st).length)) {
    return { ok: true, state: st.state, runId: st.runId, rev: st.rev };
  }
  if (st.state === 'running' && pidMayBeAlive(Number(st.pid || 0))) {
    return { ok: false, why: '发版进程仍持有运行账', runId: st.runId };
  }
  if (st.state === 'running' && st.consoleRunId && st.effects && !reconciliationNeed(st).length
      && !['apk_upload', 'publish_ota', 'upload_fast', 'prune_ota'].some(id => st.effects[id])) {
    const recovery = markInterruptedIfStale({ ...o, strict: true });
    if (!recovery.changed) return { ok: false, why: '发版进程归属仍待核对', runId: st.runId };
    const closed = writeState(recovery.state, { ...o, runId: st.runId, strict: true });
    return { ok: true, recovered: true, state: closed.state, runId: closed.runId, rev: closed.rev, interruption: closed.interruption };
  }
  const receiptFile = o.receiptFile || path.join(DIR, 'deploy-runs.jsonl');
  let row;
  try {
    for (const line of fs.readFileSync(receiptFile, 'utf8').trim().split(/\r?\n/).reverse()) {
      try { const decoded = JSON.parse(line); if (decoded.runId === st.runId) { row = decoded; break; } } catch (_) { /* 逐行找同轮完整回执 */ }
    }
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const baseFile = o.baseFile || path.join(ROOT, 'regression', 'ship-base.txt');
  let base = '';
  try { base = fs.readFileSync(baseFile, 'utf8').trim(); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const verified = verifiedReleaseRow(st, row, base);
  if (!verified) return { ok: false, why: '同轮终态凭据不足，保留检查点并核对现场', runId: st.runId, uncertain: reconciliationNeed(st) };
  if (st.state !== 'running') return { ok: false, why: '已有失败终态，须按本轮实际外部处置核对', runId: st.runId };
  const closed = finish({ ok: true, rev: row.shipIdentity.onlineRevision }, { ...o, runId: st.runId, strict: true });
  return { ok: true, recovered: true, state: closed.state, runId: closed.runId, rev: closed.rev };
}

/* 清理重试成功后的唯一入账口：确认双通道回执、消掉待清理项，状态才回到 ok。 */
function acceptCleanupReceipt(receipt, opts) {
  const o = opts || {};
  const st = readState({ ...o, strict: true });
  if (!st) return { ok: false, why: '还没有发版记录' };
  if (o.runId && st.runId !== o.runId) return { ok: false, why: '清理回执不属于本轮：' + o.runId };
  if (!cleanupDeferred(st)) return { ok: false, why: '本轮没有待核清理项' };
  const r = receipt || {};
  const ops = Array.isArray(r.operations) ? r.operations : [];
  if (r.status !== 'ok' || r.schema !== 2 || ops.length !== 2 || ops.some(op => !op || op.ok !== true)
      || !ops.every(op => op.file === 'scripts/prune-retired-bundle-files.cjs' || op.file === 'scripts/prune-ota-oss.cjs')) {
    return { ok: false, why: '清理回执未确认站点退役件与旧 OTA 双通道完成' };
  }
  const at = nowIso();
  const step = (st.steps || []).find(item => item.id === 'prune_ota');
  if (step) { step.status = 'ok'; step.error = ''; step.at = at; }
  st.effects = st.effects || {};
  st.effects.prune_ota = { ...(st.effects.prune_ota || {}), phase: 'confirmed', finishedAt: at, receipt: r };
  st.cleanupPending = null;
  const pending = reconciliationNeed(st);
  st.state = pending.length ? 'failed' : 'ok';
  writeState(st, o);
  return { ok: true, state: st.state, runId: st.runId, pending: pending, receipt: r };
}

function reclaimCleanupSnapshot(st, opts) {
  if (!st || cleanupDeferred(st)) return { ok: false, why: '清理尚未确认，保留本轮冻结快照与退役清单' };
  const wt = st.shipReadRoot;
  if (!wt || !st.snapshotIso) return { ok: true, reclaimed: false, why: '本轮无受管冻结快照' };
  try {
    require('./tenonrail-ship-read-snapshot.cjs').teardown({ root: (opts && opts.root) || ROOT, wt });
    return { ok: true, reclaimed: true, wt };
  } catch (error) {
    return { ok: false, why: '清理已确认但快照回收失败：' + error.message, wt };
  }
}

function recoverLocalOutputs(st, root, intake) {
  const state = st.localOutputs;
  if (!state) return;
  const proof = state.proof;
  if (proof?.runId !== st.runId || proof.head !== st.shipReadHead || !st.isolated || !st.workRoot ||
      path.resolve(state.frozen) !== path.resolve(st.workRoot) || fs.realpathSync(state.frozen) === fs.realpathSync(root)) {
    throw Error('本地归档缺少原轮冻结目录与身份');
  }
  const file = path.join(root,'docs/plan-exec/发布记录/.deploy-state.json');
  // 正常发版和终态核对持有同一把 release worker 锁，此处只登记同一已验证终态的本地归档。
  function currentState() {
    const current = readState({file,strict:true});
    if (current.runId !== st.runId || current.state !== 'ok' || current.shipReadHead !== proof.head ||
      JSON.stringify(current.localOutputs) !== JSON.stringify(state)) throw Error('归档过程中运行账归属已变化');
    return current;
  }
  currentState();
  const snap = require('./tenonrail-ship-read-snapshot.cjs');
  const actual = snap.pageMeasurement(root,state.frozen,proof.head,proof.runId);
  if (proof.page && actual.page !== proof.page) throw Error('待恢复的页面回执与原轮实物不同');
  const copied = state.phase === 'seal' ? [] : snap.syncBack(root,state.frozen,undefined,actual);
  const failed = copied.filter(value=>value.includes('!ERR:'));
  if (failed.length) throw Error('本地归档仍待恢复：'+failed.join('、'));
  const {terminalSelection} = require('../tenonrail-release-commit.cjs');
  const files = terminalSelection(root,actual).picked.map(row=>row.path);
  if (files.length) {
    if (intake) intake(root, files);
    else {
      const result = require('../tenonrail-release-commit.cjs').commitTerminal(root, actual);
      if (result.status !== 0) throw Error('本轮页面归档失败：'+String(result.stderr || result.stdout || result.error).slice(-900));
    }
    if (terminalSelection(root,actual).picked.length) throw Error('本轮页面回执尚未点名入库');
  }
  const current = currentState();
  current.localOutputs = null;
  writeState(current,{file});
  const confirmed = readState({file,strict:true});
  if (confirmed.runId !== st.runId || confirmed.localOutputs !== null) throw Error('本地归档未回读');
  // 输出已入库。只回收该轮在系统发版目录下创建的受管 worktree。
  if (snap.isManagedWorktree(root,state.frozen,proof.head)) snap.teardown({root,wt:state.frozen});
}

function sealFailedRuns(st, root = ROOT, intake) {
  const rel='docs/plan-exec/发布记录/deploy-runs.jsonl';
  if (st?.state!=='failed' || !st.finishedAt || !st.consoleRunId || !/^[a-f0-9]{40}$/.test(st.shipProductHead || '')
    || reconciliationNeed(st).length) return {ok:false,why:'失败轮终态、产品身份或外部效果未核实'};
  try {
    const {gitAt,atHead,runProducerIntake}=require('../tenonrail-island-onboard.cjs');
    const file=path.join(root,rel);
    const text=fs.readFileSync(file,'utf8');
    const lines=value=>value.replace(/\r\n/g,'\n');
    const body=lines(text);
    const last=JSON.parse(body.trimEnd().split('\n').at(-1));
    const external=['apk_upload','publish_ota','upload_fast','prune_ota'];
    const noExternal=row=>row.ok===false && /^[\w-]+$/.test(row.runId || '') && /^[\w-]+$/.test(row.consoleRunId || '')
      && /^[a-f0-9]{40}$/.test(row.shipIdentity?.snapshotHead || '')
      && /^[a-f0-9]{40}$/.test(row.shipIdentity?.productHead || '') && Array.isArray(row.steps)
      && external.every(id=>!row.effects?.[id] && row.steps.every(step=>step.id!==id || ['pending','skipped'].includes(step.status)));
    const safe=row=>noExternal(row) && row.shipIdentity.productHead===st.shipProductHead
      && row.steps.some(step=>step.status==='error');
    let cancellationBook;
    const cancelled = row => {
      if (!noExternal(row) || !row.steps.some(step=>step.status==='skipped')) return false;
      if (!cancellationBook) {
        const bookPath=path.join(root,'docs/_机器账本/册/console-dispatch.jsonl');
        cancellationBook=require('./tenonrail-machine-books.cjs').inspectRows(bookPath);
      }
      if (cancellationBook.readError || cancellationBook.damagedLines.length) return false;
      const rows=cancellationBook.rows;
      const plan=rows.find(event=>event.kind==='planned' && event.intentId==='release' && event.runId===row.consoleRunId);
      const current=rows.find(event=>event.kind==='planned' && event.intentId==='release' && event.runId===st.consoleRunId);
      if (!current?.project || !plan?.taskId || plan.project!==current.project || !rows.some(event=>
        event.kind==='skill-cancelled' && event.taskId===plan.taskId && event.project===plan.project && event.at>=plan.at)) return false;
      if (row.consoleRunId===st.consoleRunId) return row.shipIdentity.productHead===st.shipProductHead;
      const ended=rows.findLast(event=>event.runId===row.consoleRunId && ['failed','completed'].includes(event.kind));
      return ended?.kind==='failed' && ended.exitCode===6 && (row.shipIdentity.productHead===st.shipProductHead
        || rows.some(event=>event.kind==='release-shell-bump-verified' && event.runId===st.consoleRunId
          && event.taskId===current.taskId && event.project===current.project && event.productHead===st.shipProductHead
          && event.fromProductHead===row.shipIdentity.productHead));
    };
    if ((!safe(last) && !cancelled(last)) || last.runId!==st.runId || last.consoleRunId!==st.consoleRunId || last.shipIdentity.snapshotHead!==st.shipReadHead) {
      return {ok:false,why:'运行账末行与本轮无外发的失败终态不符'};
    }
    if (atHead(root,file,text)) return {ok:true,status:'already-archived',runId:st.runId};
    const git=gitAt(root,['cat-file','-s','HEAD:'+rel]);
    const length=Number(git.stdout?.trim());
    const bytes=Buffer.from(body,'utf8');
    const prefix=bytes.subarray(0,length).toString('utf8');
    if (git.status!==0 || !Number.isSafeInteger(length) || length<0 || length>=bytes.length
      || (prefix && !prefix.endsWith('\n')) || !atHead(root,file,prefix)) {
      return {ok:false,why:'已有运行账改变，保留原件和暂存'};
    }
    const added=body.slice(prefix.length).split('\n').filter(Boolean).map(line=>JSON.parse(line));
    const prior=new Set(prefix.split('\n').filter(Boolean).map(line=>JSON.parse(line).runId));
    // External failures and their recovery proof enter as one named commit
    // through sealRecoveredBook. A local archive cannot authorize unrelated intake.
    if (!added.length || !added.every(row=>safe(row) || cancelled(row)) || added.some(row=>prior.has(row.runId))
      || new Set(added.map(row=>row.runId)).size!==added.length
      || gitAt(root,['diff','--cached','--quiet','HEAD','--',rel]).status!==0
      || fs.readFileSync(file,'utf8')!==text || !atHead(root,file,prefix)) {
      return {ok:false,why:'发现跨产品、已外发、重复或改变的待入库运行账'};
    }
    const ledger=require('./tenonrail-machine-ledger.cjs');
    const receipt=ledger.record(root,'apply',rel,{machine:'deploy-orchestrator',why:'deploy-orchestrator',runId:st.runId});
    if (receipt?.hash!==ledger.hashOfText(text)) return {ok:false,why:'失败轮运行账凭据与实物不符'};
    (intake || runProducerIntake)(root,[rel]);
    return atHead(root,file,text) ? {ok:true,status:'archived',runId:st.runId}
      : {ok:false,why:'失败轮运行账尚未点名入库'};
  } catch (error) {
    return {ok:false,why:'失败轮运行账待核：'+error.message};
  }
}

function sealTerminalRun(st, root = ROOT, intake) {
  const rel = 'docs/plan-exec/发布记录/deploy-runs.jsonl';
  if (!st || st.state !== 'ok') return { ok: false, why: '尚无已验证的成功终态' };
  try {
    const { gitAt, atHead, runProducerIntake } = require('../tenonrail-island-onboard.cjs');
    const file = path.join(root, rel);
    const text = fs.readFileSync(file, 'utf8');
    const end = text.trimEnd();
    const split = end.lastIndexOf('\n') + 1;
    const last = JSON.parse(end.slice(split));
    const baseRel = 'regression/ship-base.txt';
    const baseFile = path.join(root,baseRel);
    const baseText = fs.readFileSync(baseFile,'utf8');
    if (!verifiedReleaseRow(st, last, baseText.trim())) return { ok: false, why: '末行与冻结基准或本轮实发凭据不符' };
    const prior = text.slice(0, split);
    const duplicate = prior.split('\n').some(line => {
      if (!line.includes(st.runId)) return false;
      return JSON.parse(line).runId === st.runId;
    });
    if (duplicate) return { ok: false, why: '同轮运行账已有重行，保留原账' };
    const archived = atHead(root,file,text);
    if (!archived && !atHead(root,file,prior)) return {ok:false,why:'除本轮末行外还有未归档改动，保留原账'};
    const baseTracked = gitAt(root,['ls-files','--error-unmatch','--',baseRel]).status===0;
    const outputs = [];
    if (!archived) outputs.push({rel,file,text});
    if (baseTracked && !atHead(root,baseFile,baseText)) outputs.push({rel:baseRel,file:baseFile,text:baseText});
    if (outputs.some(out=>gitAt(root,['diff','--cached','--quiet','HEAD','--',out.rel]).status!==0)) {
      return {ok:false,why:'运行账或发版基准已有其他暂存，保留原账'};
    }
    recoverLocalOutputs(st,root,intake);
    if (!outputs.length) return {ok:true,status:'already-archived',runId:st.runId};
    const ledger = require('./tenonrail-machine-ledger.cjs');
    for (const out of outputs) {
      const receipt=ledger.record(root,'apply',out.rel,{machine:'deploy-orchestrator',why:'deploy-orchestrator',runId:st.runId,phase:'terminal-archive'});
      if (!receipt || receipt.hash!==ledger.hashOfText(out.text)) return {ok:false,why:'同轮实物凭据不符：'+out.rel};
    }
    const sealed=(intake||runProducerIntake)(root,outputs.map(out=>out.rel));
    if (outputs.some(out=>!atHead(root,out.file,out.text))) {
      const detail=[sealed.stdout,sealed.stderr].filter(Boolean).join('\n').trim();
      return {ok:false,why:'点名归档待收口：'+(detail.slice(-1600)||'Git 中缺少同轮运行账或核准发版基准')};
    }
    return { ok: true, status: 'archived', runId: st.runId };
  } catch (error) {
    return { ok: false, why: '运行账待收口：' + error.message };
  }
}

function resumePlan(opts) {
  const o = opts || {};
  const st = readState(o);
  if (!st) return { ok: false, why: 'no-state' };
  if (st.state === 'ok') return { ok: false, why: 'already-ok', preset: st.preset };
  const steps = st.steps || [];
  const firstBad = steps.findIndex(function (s) { return s.status !== 'ok'; });
  if (firstBad < 0) return { ok: false, why: 'already-ok', preset: st.preset };
  const cur = o.head || headSha();
  const drift = !!(st.head && cur && st.head !== cur);
  const snapIso = !!(st.snapshotIso && st.shipReadHead);
  /* 2026-11-23（实测栽了两次）：隔离发版续跑**复用已钉的快照**，而修复提交在主树。
     于是"我修好了 → resume → 同一个假红又出现"，因为快照里根本没有那条修复。
     规则：只要 head 漂移且本轮是快照发版，就**不许 resume**——必须起新一轮（新一轮会自动重钉快照）。
     这不是保守，是唯一正路：续跑的意义是"从断点继续验同一棵树"，而修复后要验的是新树。 */
  if (drift && snapIso) {
    return { ok: false, why: 'head-drift-snapshot-stale', preset: st.preset, from: st.head, to: cur, snapshotHead: st.shipReadHead };
  }
  if (drift && !o.allowHeadChange) {
    return { ok: false, why: 'head-drift', preset: st.preset, from: st.head, to: cur };
  }
  return {
    ok: true,
    preset: st.preset,
    order: steps.map(function (s) { return s.id; }),
    remaining: steps.slice(firstBad).map(function (s) { return s.id; }),
    head: cur,
    drift: drift,
    snapshotIso: snapIso,
    shipReadHead: st.shipReadHead || '',
    shipProductHead: st.shipProductHead || '',
    state: st,
  };
}

function archivedRecovery(st, recoveryFile = path.join(DIR, 'deploy-recovered.jsonl')) {
  if (!st || st.state !== 'failed' || !['store', 'ota_fast','web_fast'].includes(st.preset)) return null;
  const upload = st.effects?.upload_fast;
  const apk = st.effects?.apk_upload;
  const verify = st.effects?.verify;
  const proof = verify?.receipt;
  if (st.preset==='web_fast' && (apk || st.effects?.publish_ota || !upload?.request)) return null;
  const samePackage = upload?.receipt?.recovered === true
    || (upload?.request?.sha256 === upload?.receipt?.packageSha256 && upload?.request?.revision === upload?.receipt?.revision);
  if (upload?.phase !== 'confirmed' || !samePackage
      || verify?.phase !== 'confirmed' || proof?.checked !== true
      || !/^[0-9a-f]{40}$/.test(st.shipReadHead || '') || proof.snapshotHead !== st.shipReadHead
      || !/^\d{1,16}$/.test(proof.revision || '') || !/^[0-9a-f]{64}$/.test(proof.packageSha256 || '')
      || proof.revision !== upload.receipt.revision || proof.packageSha256 !== upload.receipt.packageSha256) return null;
  if (st.preset === 'store' && (apk?.phase !== 'confirmed' || !/^[0-9a-f]{64}$/.test(proof.apkSha256 || '')
      || !(proof.apkBytes > 0) || proof.apkSha256 !== apk.receipt?.sha256 || proof.apkBytes !== apk.receipt?.bytes)) return null;
  try {
    return fs.readFileSync(recoveryFile, 'utf8').trim().split(/\r?\n/).reverse().map(line => {
      try { return JSON.parse(line); } catch (_) { return null; }
    }).find(row => row?.status === 'archived' && row.runId === st.runId && row.originalSnapshot === st.shipReadHead
      && row.revision === proof.revision && row.packageSha256 === proof.packageSha256
      && (st.preset==='web_fast' ? row.preset==='web_fast' && !row.apkSha256 && !row.shipIdentity?.otaRevision
        : row.apkSha256 === proof.apkSha256 && row.apkBytes === proof.apkBytes)) || null;
  } catch (_) { return null; }
}

function summarize(opts) {
  const st = readState(opts);
  if (!st) return '（无状态账：还没跑过，或账已被清）';
  const mark = { ok: 'OK  ', error: 'FAIL', running: 'RUN ', pending: '--  ' };
  const lines = [];
  const recovered = archivedRecovery(st, opts?.recoveryFile);
  lines.push('runId=' + st.runId + ' preset=' + (st.preset || '?') + ' 状态=' + st.state
    + (recovered ? ' · 原轮已补齐并归档 rev=' + recovered.revision : ''));
  lines.push('head=' + String(st.head || '').slice(0, 12) + ' 起于 ' + st.startedAt
    + (st.finishedAt ? ' 结束 ' + st.finishedAt : '') + (st.rev ? ' rev=' + st.rev : ''));
  if (st.interruption) lines.push('中断 ' + st.interruption.stage + '：' + st.interruption.why);
  const cleanup = cleanupPendingDetail(st);
  if (cleanup) {
    lines.push('待清理 prune_ota：' + cleanup.why + '；对象=' + cleanup.objects.join('、')
      + '；原轮=' + cleanup.original.runId + ' 快照=' + String(cleanup.original.snapshotHead || '').slice(0, 12)
      + (cleanup.operations.length ? '；回执=' + cleanup.operations.map(op => op.file + (op.ok ? ':ok' : ':fail')).join(',') : ''));
  }
  (st.steps || []).forEach(function (s) {
    const ms = s.ms ? ' ' + Math.round(s.ms / 1000) + 's' : '';
    lines.push('  [' + (mark[s.status] || s.status) + '] ' + s.id + ms
      + (s.error ? '  ← ' + String(s.error).slice(0, 120) : ''));
  });
  return lines.join('\n');
}

module.exports = {
  releaseBinding,
  FILE: FILE,
  claimRelease: claimRelease,
  withProjectLock,
  reconciliationNeed: reconciliationNeed,
  cleanupDeferred: cleanupDeferred,
  cleanupPendingDetail: cleanupPendingDetail,
  blocksNewRound: blocksNewRound,
  canVerifyRecovered: canVerifyRecovered,
  archivedRecovery,
  reconcileTerminal: reconcileTerminal,
  sealTerminalRun, sealFailedRuns, recoverLocalOutputs,
  recordUploadIdentity,
  canPrepareRecoveredOta,
  prepareRecoveredOta,
  prepareRecoveredSite,
  canPrepareRecoveredSite,
  recordOtaIdentity,
  acceptOtaReadback,
  recordApkIdentity,
  inheritedApkReceipt,
  acceptApkReadback,
  acceptInspectedUpload,
  acceptOnlineReadback,
  acceptCleanupReceipt,
  reclaimCleanupSnapshot,
  pidMayBeAlive: pidMayBeAlive,
  readState: readState,
  writeState: writeState,
  begin: begin,
  stepStart: stepStart,
  stepEnd: stepEnd,
  patch: patch,
  finish: finish,
  clear: clear,
  resumePlan: resumePlan,
  activeRun: activeRun,
  inProductAdmission,
  markInterruptedIfStale: markInterruptedIfStale,
  markInterruptedOnExit: markInterruptedOnExit,
  summarize: summarize,
  headSha: headSha,
};

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--clear') >= 0) {
    const state = readState({ strict: true });
    if (state && (state.state === 'running' || reconciliationNeed(state).length)) {
      console.error('[deploy-state] 有未核对的检查点，保留原账');
      process.exit(7);
    }
    const removed = clear();
    console.log('[deploy-state] ' + (removed ? '已清账或已空' : '清账失败'));
    process.exit(removed ? 0 : 1);
  }
  if (argv.indexOf('--json') >= 0) {
    process.stdout.write(JSON.stringify(readState(), null, 2) + '\n');
    process.exit(0);
  }
  console.log('[deploy-state] ' + FILE);
  console.log(summarize());
}

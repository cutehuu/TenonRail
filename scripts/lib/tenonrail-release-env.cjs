'use strict';
/**
 * 鲁班锁 · 发版链环境引导（SAFE-DELETE-RELEASE + SHIM-BYPASS）
 *
 * 2026-11-11 事故：WorkBuddy 通过 NODE_OPTIONS=--require=...node-language-shim.cjs
 * 给每个 node 子进程注入 safe-delete hook，把 fs.rmSync 转成「移入系统回收站」。
 * 2026-11-20k：CODEBUDDY_SAFE_DELETE_SANDBOX / CODEBUDDY_BROKERED_FS_HOOK_ENABLED
 * 会让每次 fs 读写走 IPC，发版链 preflight 撞 909s 超时。
 *
 * 本模块做**命令级**放行：发版链进程树内关掉三个开关（仅本次进程，不改全局配置）。
 * 逃生口：TENONRAIL_KEEP_SAFE_DELETE=1 ⇒ 保留删除保护（调试/审计用，撞超时是预期）。
 */
const GUARD_ENV = 'CODEBUDDY_SAFE_DELETE_ENABLED';
const SANDBOX_ENV = 'CODEBUDDY_SAFE_DELETE_SANDBOX';
const BROKERED_ENV = 'CODEBUDDY_BROKERED_FS_HOOK_ENABLED';
const KEEP_ENV = 'TENONRAIL_KEEP_SAFE_DELETE';
const SHIM_MARK = 'node-language-shim.cjs';
/* 沙箱信号（2026-11-26 主人令：发版前自检，在沙箱里就先放行、挪到沙箱外再发）。
   IPC 地址是 sandbox-center 注入的最强标记；三开关/shim 是它的执行面。 */
const IPC_ENV = 'SANDBOX_CENTER_IPC_ADDRESS';
const BASH_ENV_KEY = 'BASH_ENV';
const SANDBOX_SHIM = 'sandbox-center';
/** 放行的后台正路（工具层命令级放行 + 后台通道），给调用方照抄，不靠记忆。 */
const ESCAPE_COMMAND = 'node scripts/tenonrail-console.cjs "发版" --exec';

/**
 * @param {object} env
 * @returns {boolean}
 */
function shimBypassComplete(env) {
  const e = env || process.env;
  return String(e[GUARD_ENV]) === '0'
    && String(e[SANDBOX_ENV]) === '0'
    && String(e[BROKERED_ENV]) === '0';
}

/**
 * @param {object} env 要改的对象（通常为 process.env 或 spawn 用的 env 副本）
 * @param {{keep?:boolean}} [opts]
 */
function applyShimBypassToEnv(env, opts) {
  const e = env || process.env;
  const o = opts || {};
  const before = {
    guard: e[GUARD_ENV] === undefined ? '(未设置)' : String(e[GUARD_ENV]),
    sandbox: e[SANDBOX_ENV] === undefined ? '(未设置)' : String(e[SANDBOX_ENV]),
    brokered: e[BROKERED_ENV] === undefined ? '(未设置)' : String(e[BROKERED_ENV]),
  };
  if (String(e[KEEP_ENV] || '') === '1' && o.respectKeep !== false) {
    return {
      applied: false,
      before: before,
      after: before,
      reason: KEEP_ENV + '=1 显式保留删除/沙箱保护（撞批量删除或 IPC 超时属预期）',
    };
  }
  e[GUARD_ENV] = '0';
  e[SANDBOX_ENV] = '0';
  e[BROKERED_ENV] = '0';
  return {
    applied: true,
    before: before,
    after: { guard: '0', sandbox: '0', brokered: '0' },
    reason: '发版链进程树内关掉 safe-delete 与 brokered-fs hook（其它 hook 保留）；仅本次进程有效，不改全局配置',
  };
}

/**
 * @param {{env?: object}} [opts]
 */
function applyReleaseEnv(opts) {
  return applyShimBypassToEnv((opts && opts.env) || process.env, opts);
}

function describeReleaseEnv(r) {
  const b = r.before || {};
  const a = r.after || {};
  const guardLine = GUARD_ENV + ': ' + (b.guard || b) + ' → ' + (a.guard || a);
  const extra = (b.sandbox !== undefined)
    ? ('；' + SANDBOX_ENV + '=' + a.sandbox + '；' + BROKERED_ENV + '=' + a.brokered)
  : '';
  return '发版链环境引导：' + guardLine + extra
    + (r.applied ? '（已命令级放行：' + r.reason + '）' : '（未放行：' + r.reason + '）');
}

/* 2026-11-25b（第四轮自查）：原实现把 process.env 全量继承，外部预设的
   TENONRAIL_EDIT_GUARD=off / TENONRAIL_SEAL_SKIP_VERIFY=1 / TENONRAIL_NO_MACHINE_COMMIT=1 等
   会原样放大到整棵发版子进程树，单点设 env 就能废掉所有闸。
   这里只剥掉「降安全等级」的键；功能性 env（凭证、路径、口径）照常继承。 */
const STRIP_KEYS = [
  'TENONRAIL_EDIT_GUARD', 'TENONRAIL_SEAL_SKIP_VERIFY', 'TENONRAIL_NO_MACHINE_COMMIT',
  'TENONRAIL_EDIT_TAIL_OFF', 'TENONRAIL_ENV_PROBED_OK', 'TENONRAIL_ENV_PROBED_WRITE_MS',
  'TENONRAIL_RELEASE_CHILD', 'TENONRAIL_RELEASE_PARENT_PID', 'TENONRAIL_COMMIT_AUTHORITY',
  'TENONRAIL_COMMIT_FROM_SEAL', 'TENONRAIL_DEPLOY_COMMIT_DURING_SHIP', 'TENONRAIL_COMMIT_ALLOW_FILE',
];

/** spawn 用：在 process.env 副本上套一层三开关放行 */
function patchChildEnv(extra) {
  const base = Object.assign({}, process.env, extra || {});
  /* 先记下本次 spawn 显式传的 CHILD，再剥 env——否则 CHILD 也被自己的 STRIP_KEYS 删掉，
     PID 凭证就永远注入不了（2026-11-25b 实测自伤）。 */
  const wantsChild = !!(extra && extra.TENONRAIL_RELEASE_CHILD === '1');
  STRIP_KEYS.forEach(function (k) { delete base[k]; });
  /* 子进程凭证：父 PID 由本次 spawn 注入，guard 侧校验 ppid 与之一致。 */
  if (wantsChild) {
    base.TENONRAIL_RELEASE_CHILD = '1';
    base.TENONRAIL_RELEASE_PARENT_PID = String(process.pid);
  }
  /* OSS 凭证：快照树不带 .gitignore 的 local.php，而 assert_oss_apk／上传都在快照树里跑。
     这是所有子进程 env 的唯一出口，所以在这里补——不依赖启动路径、不依赖 repoRoot()。 */
  try {
    const r = require('./tenonrail-oss-env.cjs').fillEnv(base);
    if (!r.applied) process.stderr.write('[release-env] OSS 未注入：' + r.why + '\n');
  } catch (eOss) { /* 注不进不挡命令 */ }
  applyShimBypassToEnv(base);
  try {
    return require('./tenonrail-ship-read-snapshot.cjs').patchEnv(base);
  } catch (eSnap) {
    return base;
  }
}

/**
 * 本进程是否要「带 env 重开自己」（shim 只在 node 启动时读 env）。
 * @param {object} [env]
 */
function needsShimRelaunch(env) {
  const e = env || process.env;
  if (shimBypassComplete(e)) return false;
  if (String(e[KEEP_ENV] || '') === '1') return false;
  if (String(e.NODE_OPTIONS || '').indexOf(SHIM_MARK) < 0) return false;
  return true;
}

function applyMaintenanceEnv() {
  return applyReleaseEnv();
}

/**
 * 沙箱自检（2026-11-26 主人令：「如果在沙箱里，就先放行，挪到沙箱外再发」）。
 * 纯函数、不写盘、不 spawn——调用方据此决定是否命令级放行 + 重开。
 * 区分两件事：① 外层工具沙箱有没有探针（IPC/shim）；② 本进程树三开关是否已放行。
 * 在沙箱里但没放行 = needEscape=true，此时发版必撞 fs IPC 超时 / WMIC SIGTERM。
 * @param {object} [env]
 */
function sandboxProbe(env) {
  const e = env || process.env;
  const signals = [];
  if (e[IPC_ENV]) signals.push('sandbox-ipc');
  if (String(e[GUARD_ENV] || '') === '1') signals.push('safe-delete-on');
  if (String(e[SANDBOX_ENV] || '') === '1') signals.push('sandbox-on');
  if (String(e[BROKERED_ENV] || '') === '1') signals.push('brokered-fs-on');
  if (String(e.NODE_OPTIONS || '').indexOf(SHIM_MARK) >= 0) signals.push('node-shim');
  if (String(e[BASH_ENV_KEY] || '').indexOf(SANDBOX_SHIM) >= 0) signals.push('bash-shim');
  const bypassed = shimBypassComplete(e);
  const inSandbox = signals.length > 0;
  const needEscape = inSandbox && !bypassed;
  return {
    inSandbox: inSandbox,
    bypassed: bypassed,
    needEscape: needEscape,
    signals: signals,
    escapeCommand: ESCAPE_COMMAND,
    hint: needEscape
      ? ('检测到工具沙箱（' + signals.join('、') + '）且三开关未放行：必须先命令级放行、后台通道起发版，'
        + '脚本内 relaunch 只解 node shim，外层沙箱由调用方放行')
      : (inSandbox ? '检测到沙箱信号但三开关已放行（本进程树内 fs 走原生），可发' : '不在工具沙箱内，可发'),
  };
}

module.exports = {
  GUARD_ENV: GUARD_ENV,
  SANDBOX_ENV: SANDBOX_ENV,
  BROKERED_ENV: BROKERED_ENV,
  KEEP_ENV: KEEP_ENV,
  SHIM_MARK: SHIM_MARK,
  applyShimBypassToEnv: applyShimBypassToEnv,
  applyReleaseEnv: applyReleaseEnv,
  applyMaintenanceEnv: applyMaintenanceEnv,
  describeReleaseEnv: describeReleaseEnv,
  patchChildEnv: patchChildEnv,
  STRIP_KEYS: STRIP_KEYS,
  shimBypassComplete: shimBypassComplete,
  needsShimRelaunch: needsShimRelaunch,
  IPC_ENV: IPC_ENV,
  ESCAPE_COMMAND: ESCAPE_COMMAND,
  sandboxProbe: sandboxProbe,
  selfCheck: selfCheck,
};

/** 自检口（2026-11-26 补）：沙箱自检正反用例 + 变异自证，给施工口自证凭据。 */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const sbEnv = {
    SANDBOX_CENTER_IPC_ADDRESS: '\\\\.\\pipe\\sb',
    CODEBUDDY_SAFE_DELETE_ENABLED: '1', CODEBUDDY_SAFE_DELETE_SANDBOX: '1',
    CODEBUDDY_BROKERED_FS_HOOK_ENABLED: '1',
    NODE_OPTIONS: '--require=node-language-shim.cjs', BASH_ENV: 'sandbox-center-runtime-kit/shim.sh',
  };
  const sb = sandboxProbe(sbEnv);
  ck('识别沙箱且需挪出', sb.inSandbox === true && sb.needEscape === true && sb.bypassed === false);
  const rel = sandboxProbe(Object.assign({}, sbEnv, {
    CODEBUDDY_SAFE_DELETE_ENABLED: '0', CODEBUDDY_SAFE_DELETE_SANDBOX: '0', CODEBUDDY_BROKERED_FS_HOOK_ENABLED: '0',
  }));
  ck('三开关放行后 needEscape 翻否', rel.inSandbox === true && rel.bypassed === true && rel.needEscape === false);
  ck('清环境判不在沙箱', sandboxProbe({}).inSandbox === false && sandboxProbe({}).needEscape === false);
  ck('给出主仓中控后台入口', ESCAPE_COMMAND === 'node scripts/tenonrail-console.cjs "发版" --exec');
  const clean = sandboxProbe({ SANDBOX_CENTER_IPC_ADDRESS: undefined, NODE_OPTIONS: '', BASH_ENV: '',
    CODEBUDDY_SAFE_DELETE_ENABLED: '0', CODEBUDDY_SAFE_DELETE_SANDBOX: '0', CODEBUDDY_BROKERED_FS_HOOK_ENABLED: '0' });
  ck('变异自证：抽信号翻否', clean.inSandbox === false && sb.inSandbox === true);
  checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  const ok = checks.every(function (c) { return c.ok; });
  console.log('[release-env] ' + (ok ? '全绿' : '有红') + '（' + checks.length + ' 项）');
  return { ok: ok, checks: checks };
}

if (require.main === module) {
  if (process.argv.indexOf('--self-check') >= 0) process.exit(selfCheck().ok ? 0 : 1);
  console.error('用法：node scripts/lib/tenonrail-release-env.cjs --self-check（本件是库，供发版链调用）');
  process.exit(2);
}

'use strict';
/**
 * 判据：发版机单入口（2026-11-26 主人令：只留一个入口，内部组件不许外部调用，堵住所有错误用法）
 * 守：① deploy-orchestrator 在 main 开头真调 guardEntry（不是纸面）；
 *     ② 入口库正反用例全过（正路/只读放行，前台发版/多参数/未知命令被拒）；
 *     ③ 内部步骤件链外直调被拒、链内放行、日常工具日常旗标不误伤；
 *     ④ 手册不再教外部直调内部件（错误用法指示牌已改）。
 */
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..', '..');
const g = require(path.join(ROOT, 'scripts/lib/tenonrail-deploy-entry-guard.cjs'));
const rel = require(path.join(ROOT, 'scripts/lib/tenonrail-release-env.cjs'));

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const orch = fs.readFileSync(path.join(ROOT, 'scripts/deploy-orchestrator.cjs'), 'utf8');
  pass('发版机 main 真调 guardEntry', /guardEntry\(argv, process\.env\)/.test(orch));
  pass('自检全绿（10 项正反用例）', g.selfCheck().ok === true);
  pass('正路/只读放行', g.guardEntry(['ota_fast'], { TENONRAIL_DEPLOY_DAEMON: '1' }).ok
    && g.guardEntry(['--status'], {}).ok && g.guardEntry(['resume'], {}).ok);
  pass('错误用法被堵（拒前台/多参/未知）',
    !g.guardEntry(['ota_fast'], {}).ok && !g.guardEntry(['a', 'b'], { TENONRAIL_DEPLOY_DAEMON: '1' }).ok
    && !g.guardEntry(['evil'], { TENONRAIL_DEPLOY_DAEMON: '1' }).ok);
  pass('内部件链外拒/链内放行',
    !g.guardInternal('tenonrail-deploy-preflight.cjs', {}).ok
    && g.guardInternal('tenonrail-deploy-preflight.cjs', { TENONRAIL_DEPLOY_DAEMON: '1' }).ok);
  /* 真禁形（ASCII 强反锁）：不许把闸写成恒 true、不许只打印不 exit */
  const guardSrc = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-deploy-entry-guard.cjs'), 'utf8');
  pass('真禁形：guardEntry 不恒放行（函数式）', !/function\s+guardEntry\([^)]*\)\s*\{\s*return\s*\{\s*ok:\s*true/.test(guardSrc));
  pass('真禁形：guardInternal 不恒放行（函数式）', !/function\s+guardInternal\([^)]*\)\s*\{\s*return\s*\{\s*ok:\s*true/.test(guardSrc));
  pass('真禁形：发版机拒时真 exit', /process\.exit\(gate\.code \|\| 2\)/.test(orch));
  /* 变异自证：凭证从 1 翻 0，正路必须翻红 */
  pass('变异自证：daemon=0 正路翻红',
    g.guardEntry(['ota_fast'], { TENONRAIL_DEPLOY_DAEMON: '1' }).ok === true
    && g.guardEntry(['ota_fast'], { TENONRAIL_DEPLOY_DAEMON: '0' }).ok === false);
  /* 沙箱自检（2026-11-26 主人令：在沙箱里先放行、挪到沙箱外再发）。
     纯函数：构造 env 断言识别与放行，不依赖调用方真环境。 */
  const sandboxEnv = {
    SANDBOX_CENTER_IPC_ADDRESS: '\\\\.\\pipe\\sb',
    CODEBUDDY_SAFE_DELETE_ENABLED: '1', CODEBUDDY_SAFE_DELETE_SANDBOX: '1',
    CODEBUDDY_BROKERED_FS_HOOK_ENABLED: '1',
    NODE_OPTIONS: '--require=node-language-shim.cjs', BASH_ENV: 'sandbox-center-runtime-kit/shim.sh',
  };
  const sb = rel.sandboxProbe(sandboxEnv);
  pass('沙箱自检：识别沙箱且需挪出', sb.inSandbox === true && sb.needEscape === true
    && sb.bypassed === false && sb.signals.length >= 3);
  const released = rel.sandboxProbe(Object.assign({}, sandboxEnv, {
    CODEBUDDY_SAFE_DELETE_ENABLED: '0', CODEBUDDY_SAFE_DELETE_SANDBOX: '0', CODEBUDDY_BROKERED_FS_HOOK_ENABLED: '0',
  }));
  pass('沙箱自检：三开关放行后 needEscape 翻否', released.inSandbox === true && released.bypassed === true
    && released.needEscape === false);
  pass('沙箱自检：清环境判不在沙箱', rel.sandboxProbe({}).inSandbox === false
    && rel.sandboxProbe({}).needEscape === false);
  pass('沙箱自检引导到中控后台发版入口', sb.escapeCommand === 'node scripts/tenonrail-console.cjs "发版" --exec'
    && sb.escapeCommand === rel.ESCAPE_COMMAND);
  /* 真禁形：发版机必须留沙箱留痕 + 有 --sandbox-check 只读口，不能只在库里睡着 */
  pass('真禁形：发版机 main 真用沙箱自检', /sandboxProbe\(\)/.test(orch)
    && /'--sandbox-check'/.test(orch));
  pass('真禁形：沙箱自检口在入口闸白名单', g.guardEntry(['--sandbox-check'], {}).ok === true);
  /* 变异自证：抽掉全部沙箱信号，inSandbox 必须翻否（证明不是恒 true） */
  const noSignals = rel.sandboxProbe({
    SANDBOX_CENTER_IPC_ADDRESS: undefined, NODE_OPTIONS: '', BASH_ENV: '',
    CODEBUDDY_SAFE_DELETE_ENABLED: '0', CODEBUDDY_SAFE_DELETE_SANDBOX: '0', CODEBUDDY_BROKERED_FS_HOOK_ENABLED: '0',
  });
  pass('变异自证：抽掉全部沙箱信号 inSandbox 翻否', noSignals.inSandbox === false && sb.inSandbox === true);
  return { name: 'local/deploy-single-entry', ok: results.every(function (x) { return x.ok; }), lines: lines };
}
module.exports = { name: 'local/deploy-single-entry', run: run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  console.log('[deploy-single-entry] ' + (r.ok ? 'OK' : 'FAIL') + ' asserts=' + r.lines.length);
  process.exit(r.ok ? 0 : 1);
}

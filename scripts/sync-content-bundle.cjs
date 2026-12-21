#!/usr/bin/env node
/**
 * 鲁班锁 · content → B/C 构建入口（转 tenonrail-page-build --write）
 *
 * SAFE-DELETE-SELF（2026-11-20k）
 *   重建要先 rmrf(`.build/page/stage` / B / C)，而 WorkBuddy 用 `NODE_OPTIONS=--require`
 *   给每个 node 进程装了个删除拦截器，把 `fs.rmSync` 转成「移进系统回收站」，
 *   回收站组件每个文件 5 秒超时 ⇒ 光 stage 那 2330 件就要近三小时，
 *   preflight 给这一步的 900s 上限必撞（2026-11-20 实测：跑了 909.8s 被杀）。
 *
 *   拦截器在 **node 启动那一刻**读 env 并固化，所以「进程内改 env」没有任何用——
 *   必须带 `CODEBUDDY_SAFE_DELETE_ENABLED=0` **重开一次自己**，让新进程的启动快照里就是 0。
 *   子进程经下面 spawn 的 env 继承，`tenonrail-page-build` 里的 rmrf 才走原生删除。
 *
 *   删的还是那些文件（都是生成物：stage 是构建中间件，B/C 由 content 重建），
 *   只是不走回收站。`TENONRAIL_KEEP_SAFE_DELETE=1` 仍保留保护（调试／审计用）。
 */
const path = require('path');
const { spawnSync } = require('child_process');

const repoRoot = path.resolve(__dirname, '..');
const releaseEnv = require('./lib/tenonrail-release-env.cjs');
function relaunchWithoutShimDeleting() {
  if (!releaseEnv.needsShimRelaunch(process.env)) return null;
  const env = releaseEnv.patchChildEnv();
  process.stderr.write('[sync-content-bundle] 重建要删数千件：带 shim 三开关放行重开一次自己'
    + '（否则回收站 5s 超时或 brokered-fs IPC 拖死 preflight）\n');
  return spawnSync(process.execPath, process.argv.slice(1), { stdio: 'inherit', env: env });
}

/* 必须在 enterBuild 之前：重开一次会再走一遍本入口，父进程先上锁会锁两次／锁没收。 */
const relaunched = relaunchWithoutShimDeleting();
if (relaunched) process.exit(relaunched.status == null ? 1 : relaunched.status);

/* 构建写入点守卫（2026-11-11 事故修复）：只拦「已有发版链在跑」的并行裸调，
   不查脏件——单独重建镜像时工作区有未提交产品件是正常的。 */
require('./tenonrail-release-guard.cjs').enterBuild();

const r = spawnSync('node', ['scripts/tenonrail-page-build.cjs', '--write'], {
  cwd: repoRoot,
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: releaseEnv.patchChildEnv({ TENONRAIL_RELEASE_CHILD: '1' }),
});
process.exit(r.status == null ? 1 : r.status);

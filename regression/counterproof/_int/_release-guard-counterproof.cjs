#!/usr/bin/env node
'use strict';
/* 发版守卫独立反证（只读源码/临时状态，不碰真实发版产物）。
   node docs/wip/_int/_release-guard-counterproof.cjs */
const fs = require('fs');
const os = require('os');
const path = require('path');
/* 状态文件先指到临时文件，再 require 守卫（守卫在模块加载时读这个变量）。
   不隔离的话：本件要篡改状态来证明「熔断/僵锁自愈」判据会红，而发版链正在同一个
   状态文件上做 enter/settle —— 实测表现就是「发版 qa_local 里本件必红一次，单独跑全绿」。
   反证去动生产状态，等于在别人开车时抢方向盘。 */
process.env.TENONRAIL_RELEASE_GUARD_STATE = path.join(os.tmpdir(), 'tenonrail-guard-cp-' + process.pid + '.json');
const ROOT = path.resolve(__dirname, '..', '..', '..');
const fixture=fs.mkdtempSync(path.join(os.tmpdir(),'tenonrail-guard-git-'));
const cpFixture=require('node:child_process');
const fixtureEnv=require('../../../scripts/lib/tenonrail-project-git.cjs').gitTargetEnv();
const git=(...args)=>cpFixture.execFileSync('git',args,{cwd:fixture,env:fixtureEnv,encoding:'utf8',windowsHide:true});
require('../../lib/fixture-tree.cjs').copyRuntime(ROOT,fixture,['scripts/tenonrail-release-guard.cjs']);
fs.mkdirSync(path.join(fixture,'content'));
fs.writeFileSync(path.join(fixture,'content/probe.js'),'old');
fs.writeFileSync(path.join(fixture,'content/.gitkeep'),'');
git('init','-q');git('add','--','scripts','content');
git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','guard fixture');
const g=require(path.join(fixture,'scripts/tenonrail-release-guard.cjs'));
let bad = 0;
function ok(name, cond) { console.log((cond ? '[OK] ' : '[FAIL] ') + name); if (!cond) bad++; }

const S = g.STATE;
const backup = fs.existsSync(S) ? fs.readFileSync(S, 'utf8') : null;
function restore() { if (backup === null) { try { fs.unlinkSync(S); } catch (e) {} } else fs.writeFileSync(S, backup, 'utf8'); }
function put(j) { fs.writeFileSync(S, JSON.stringify(j, null, 2) + '\n', 'utf8'); }
function get() { return JSON.parse(fs.readFileSync(S, 'utf8')); }

const H = git('rev-parse','HEAD').trim();

try {
  // 1. 脏件识别：占位件必须不算产品改动
  const target=path.join(fixture,'content/probe.js');
  ok('C1 干净产品状态',g.dirtyProductFiles().length===0);
  fs.writeFileSync(target,'edit');
  fs.unlinkSync(path.join(fixture,'content/.gitkeep'));
  ok('C2 点名产品改动，已删空占位件不算产品改动',g.dirtyProductFiles().join(',')==='content/probe.js');
  fs.writeFileSync(target,'old');fs.writeFileSync(path.join(fixture,'content/.gitkeep'),'');
  // 2. 僵锁自愈：pid 不存在 / 超时 / 时间格式坏 ⇒ 都不算活锁
  const now = Date.now();
  ok('C3 不存在的 pid 不算活锁（僵锁自愈）', g.activeLock({ active: { pid: 999999999, head: H, at: new Date(now).toISOString() } }, now) === null);
  ok('C4 超过 30 分钟的锁自动回收', g.activeLock({ active: { pid: process.pid, head: H, at: new Date(now - 31 * 60000).toISOString() } }, now) === null);
  ok('C5 时间不可解析的锁不判活（不许静默沿用）', g.activeLock({ active: { pid: process.pid, head: H, at: 'bad' } }, now) === null);
  ok('C6 活进程 + 新鲜时间 = 真活锁', g.activeLock({ active: { pid: process.pid, head: H, at: new Date(now).toISOString() } }, now) !== null);

  // 3. 熔断：同 HEAD 连红 3 次 ⇒ --enter 必须 exit 2，且给出 reset 指引
  put({ version: 1, attempts: {}, active: null, note: '' });
  let blocked = 0;
  let passedThrough = 0;
  for (let i = 0; i < 5; i++) {
    const r = require('child_process').spawnSync(process.execPath,
      [path.join(fixture, 'scripts/tenonrail-release-guard.cjs'), '--enter'], { cwd: fixture, env:fixtureEnv, encoding: 'utf8' });
    if (r.status === 2) blocked++; else passedThrough++;
  }
  ok('C7 连发 5 次：前 3 次放行、第 4/5 次熔断（3/2）', passedThrough === 3 && blocked === 2);
  const st = get();
  ok('C8 熔断计数跨进程持久化到状态文件', st.attempts[H] && st.attempts[H].fail >= 3);
  ok('C9 熔断后锁已释放（不留死锁）', st.active === null || st.active.pid !== process.pid);

  // 4. --reset 解除后重新放行
  require('child_process').spawnSync(process.execPath,
    [path.join(fixture, 'scripts/tenonrail-release-guard.cjs'), '--reset'], { cwd: fixture, env:fixtureEnv, encoding: 'utf8' });
  const after = get();
  ok('C10 --reset 清空计数与锁', Object.keys(after.attempts).length === 0 && after.active === null);

  // 4b. 关键语义反证：publish 单独成功不清零，只有整链成功（--settle-ok）才清零
  const cp = require('child_process');
  put({ version: 1, attempts: {}, active: null, note: '' });
  for (let i = 0; i < 2; i++) cp.spawnSync(process.execPath,
    [path.join(fixture, 'scripts/tenonrail-release-guard.cjs'), '--enter'], { cwd: fixture, env:fixtureEnv, encoding: 'utf8' });
  ok('C10b 两次 publish 单独成功（exit 0）后计数仍累积，不清零', get().attempts[H].fail === 2);
  cp.spawnSync(process.execPath, [path.join(fixture, 'scripts/tenonrail-release-guard.cjs'), '--settle-ok'], { cwd: fixture, env:fixtureEnv, encoding: 'utf8' });
  ok('C10c 整链成功 --settle-ok 后计数归零', !get().attempts[H]);

  // 5. 链式跳过：父注入 CHILD + 父 PID 双钥匙后子调用不重复计数/不自锁
  put({ version: 1, attempts: {}, active: { pid: process.pid, head: H, at: new Date(now).toISOString() }, note: '' });
  const child = require('child_process').spawnSync(process.execPath,
    ['-e', "require('./scripts/tenonrail-release-guard.cjs').enter(); console.log('CHILD-PASS')"],
    { cwd: fixture, encoding: 'utf8', env: Object.assign({}, process.env, {
      TENONRAIL_RELEASE_CHILD: '1', TENONRAIL_RELEASE_PARENT_PID: String(process.pid),
    }) });
  ok('C11 链式子调用带 CHILD → 不被父锁误拦', String(child.stdout || '').indexOf('CHILD-PASS') >= 0 && child.status === 0);

  // 6. 构建闸只拦并发，脏件不误拦
  const build = require('child_process').spawnSync(process.execPath,
    [path.join(fixture, 'scripts/tenonrail-release-guard.cjs'), '--enter-build'], { cwd: fixture, env:fixtureEnv, encoding: 'utf8' });
  ok('C12 有活锁时构建闸拦下（治并行裸调）', build.status === 2);
  put({ version: 1, attempts: {}, active: null, note: '' });
  const buildOk = require('child_process').spawnSync(process.execPath,
    [path.join(fixture, 'scripts/tenonrail-release-guard.cjs'), '--enter-build'], { cwd: fixture, env:fixtureEnv, encoding: 'utf8' });
  ok('C13 无发版链时纯构建放行（不误伤重建镜像）', buildOk.status === 0);

  // 7. cleanFresh 时序判据：报告入库不再自动过期，但改过产品仍红
  const sr = require(path.join(ROOT, 'scripts/tenonrail-ship-ready.cjs'));
  const five={head:H,sub:{total:491,incloud:450,localOnly:41,stale:false},
    clean:{head:H,total:399,ran:450,fail:[],fresh:true},shipLockOk:true,handoverOk:true};
  ok('C14 新鲜且实跑覆盖全量才通过',sr.judge(five).length===0
    && sr.judge({...five,clean:{...five.clean,ran:449}}).some(x=>x.includes('ran')));
  ok('C15 fresh=false 即使 head 相等也红',sr.judge({...five,clean:{...five.clean,fresh:false}}).some(x=>x.includes('当前产品树')));

  // 8. SAFE-DELETE-RELEASE：命令级放行（注入面隔离、有逃生口、子进程继承、编排挂点）
  const relEnv = require(path.join(ROOT, 'scripts/lib/tenonrail-release-env.cjs'));
  ok('E1 环境引导模块导出 apply/describe 与两个开关名',
    typeof relEnv.applyReleaseEnv === 'function' && typeof relEnv.describeReleaseEnv === 'function'
    && relEnv.GUARD_ENV === 'CODEBUDDY_SAFE_DELETE_ENABLED'
    && relEnv.KEEP_ENV === 'TENONRAIL_KEEP_SAFE_DELETE');
  const fakeEnv = {};
  const lead1 = relEnv.applyReleaseEnv({ env: fakeEnv });
  ok('E2 默认命令级放行：注入 env 被设为 0 且 applied=true',
    lead1.applied === true && fakeEnv[relEnv.GUARD_ENV] === '0');
  const keptEnv = { TENONRAIL_KEEP_SAFE_DELETE: '1' };
  const lead2 = relEnv.applyReleaseEnv({ env: keptEnv });
  ok('E3 逃生口 TENONRAIL_KEEP_SAFE_DELETE=1 保留保护（不改 env）',
    lead2.applied === false && keptEnv[relEnv.GUARD_ENV] === undefined);
  const envProbe = require('child_process').spawnSync(process.execPath,
    ['-e', "const m=require('./scripts/lib/tenonrail-release-env.cjs');const r=m.applyReleaseEnv();console.log(r.applied,process.env.CODEBUDDY_SAFE_DELETE_ENABLED)"],
    { cwd: ROOT, encoding: 'utf8' });
  ok('E4 子进程内放行、父进程 env 不被改写（不改全局配置）',
    String(envProbe.stdout || '').indexOf('true 0') >= 0
    && process.env.CODEBUDDY_SAFE_DELETE_ENABLED !== '0');
  const orchSrc2 = fs.readFileSync(path.join(ROOT, 'scripts/deploy-orchestrator.cjs'), 'utf8');
  // Windows 子进程环境可能保留 Path 的拼写。在实际子进程读取，避免普通对象大小写造成假红。
  const envRead=cpFixture.spawnSync(process.execPath,['-e',
    "const v=process.env.PATH;process.stdout.write(JSON.stringify([process.env.TENONRAIL_TEST_CHILD_MARK,require('crypto').createHash('sha256').update(v||'').digest('hex')]))"
  ],{cwd:fixture,encoding:'utf8',env:relEnv.patchChildEnv({TENONRAIL_TEST_CHILD_MARK:'fixture'})});
  const expectedPath=require('node:crypto').createHash('sha256').update(process.env.PATH || '').digest('hex');
  ok('E5 编排在 runPipeline 开头调用且 runCommand 继承 process.env',
    orchSrc2.indexOf('applyReleaseEnv()') >= 0
    && orchSrc2.indexOf('applyReleaseEnv()') < orchSrc2.indexOf('const selected = STEPS.filter')
    && /const childEnv\s*=\s*releaseEnv\.patchChildEnv\(/.test(orchSrc2)
    && /env:\s*\{\s*\.\.\.childEnv\b/.test(orchSrc2)
    && !!process.env.PATH && envRead.status===0 && envRead.stdout===JSON.stringify(['fixture',expectedPath]));

} finally {
  restore();
  fs.rmSync(fixture,{recursive:true,force:true});
  console.log('\n[反证] 状态文件已还原：' + (backup === null ? '删除（原本不存在）' : '原样恢复'));
}
console.log('[反证] ' + (bad === 0 ? '全部通过' : bad + ' 条失败'));
process.exit(bad === 0 ? 0 : 1);

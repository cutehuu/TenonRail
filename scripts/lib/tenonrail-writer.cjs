#!/usr/bin/env node
'use strict';
/* 写者身份（tenonrail-writer）—— 鲁班锁与 TenonRailWriter 的连接件
 *
 * 2026-12-09 主人令：写者身份要和鲁班锁绑在一起、降低使用门槛。
 *
 * 事实边界（决定了怎么实现）：
 *   · Windows 进程身份在创建时定死，agent 进程（Administrator）无法中途"变成"
 *     TenonRailWriter；也没有 setuid 这种东西。
 *   · 写者身份只存在于「以写者启动的子进程」里：Run-TenonRail.ps1 读
 *     writer.credential.xml，以 TenonRailWriter 起 tenonrail-console。
 *
 * 所以本件提供三件事：
 *   ① isWriter()/launcherAvailable()/credentialAvailable()：静态事实
 *   ② relaunchCommand(args)：把同一条中控命令交给启动器重投（供中控自动切身份）
 *   ③ probe()：**真的起一次写者子进程**确认通道可用（供开机自检"确认写者身份"）
 */

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const WRITER_USER = 'TenonRailWriter';
const STATION = process.env.TENONRAIL_STATION || 'C:/ProgramData/TenonRail-Writer';
const LAUNCHER = process.env.TENONRAIL_WRITER_LAUNCHER || path.join(STATION, 'Run-TenonRail.ps1');
const CREDENTIAL = process.env.TENONRAIL_WRITER_CREDENTIAL || path.join(STATION, 'writer.credential.xml');

function isWriter(env) {
  return String((env || process.env).USERNAME || '').toLowerCase() === WRITER_USER.toLowerCase();
}

function launcherAvailable() {
  return fs.existsSync(LAUNCHER);
}

function credentialAvailable() {
  return fs.existsSync(CREDENTIAL);
}

// A machine path is not a writer identity. The Windows station starts its own
// checkout. Bind both sides to the same real directories, registry and argv.
// This digest only checks routing. The existing identity and grants still apply.
const ORIGIN='--writer-origin=';
function writerScope() {
  const paths=require('./tenonrail-paths.cjs'), config=require('./tenonrail-project-config.cjs');
  const selected=config.project();
  const real=file=>fs.realpathSync(file);
  const machine=real(path.resolve(__dirname,'../..'));
  const home=real(paths.projectHome());
  const registry=real(config.registryFile());
  if (!selected.takenOver || path.relative(home,real(selected.projectHome))) throw Error('写者目标与登记产品目录不一致');
  return {machine,registry,project:selected.project,home};
}
function originFor(args,scope=writerScope()) {
  const norm=name=>process.platform==='win32'?path.normalize(name).toLowerCase():path.normalize(name);
  return ORIGIN+require('node:crypto').createHash('sha256').update(JSON.stringify([
    norm(scope.machine),norm(scope.registry),scope.project,norm(scope.home),args
  ])).digest('hex');
}
function checkSender() {
  const scope=writerScope(), env=process.env;
  if (env.TENONRAIL_CONSOLE_SHADOW_BOOK || env.TENONRAIL_WORK_REPORT_FILE || env.TENONRAIL_SHIP_SNAPSHOT_ISO==='1'
      || [env.TENONRAIL_MAIN_ROOT,env.TENONRAIL_ARCHON_HOME,env.TENONRAIL_CLEAN_GIT_ROOT].some(root=>root && path.relative(scope.machine,fs.realpathSync(root)))
      || (!env.TENONRAIL_WRITER_LAUNCHER && path.relative(scope.registry,fs.realpathSync(path.join(scope.machine,'config/projects/registry.json')))))
    throw Error('当前登记册、隔离账或副本不属于默认写者站，拒绝跨仓重投');
}
function receiveArgs(args,env=process.env,scope) {
  const found=args.filter(s=>s.startsWith(ORIGIN));
  if(!found.length)return args;
  const raw=args.slice(0,-1);
  if(!isWriter(env) || found.length!==1 || found[0]!==args.at(-1) || found[0]!==originFor(raw,scope))
    throw Error('写者重投的机器根、登记册、产品或参数不一致，拒绝派发');
  const ids=raw.filter(v=>v.startsWith('--cut-witness='));
  if (!ids.length) return raw;
  if (ids.length!==1 || raw.at(-1)!==ids[0] || raw[0]!=='落刀' || !/^--cut-witness=[0-9a-f]{48}$/.test(ids[0]))
    throw Error('跨身份复审单不属于本次落刀');
  const args0=raw.slice(0,-1);
  env.TENONRAIL_CUT_WITNESS=ids[0].slice('--cut-witness='.length);
  env.TENONRAIL_CUT_ORIGIN=originFor(args0,scope);
  return args0;
}

function psQuote(value) {
  return "'" + String(value).replace(/'/g, "''") + "'";
}

/** 启动器调用命令：-ConsoleArguments 用数组字面量，单引号转义。 */
function relaunchCommand(args) {
  // 只为已点名的正常开工请求交接宿主原件核验，外部参数不能指定核验单。
  if (args?.some(v=>v.startsWith('--cut-witness='))) throw Error('复审单须由宿主当次生成');
  if (args?.[0]==='落刀' && args.includes('--exec') && args.some(v=>v.startsWith('--task-id='))) {
    const id=require('./tenonrail-kickoff-cut.cjs').prepareCutWitness?.(args,originFor(args));
    if (id) args=[...args,'--cut-witness='+id];
  }
  // pwsh -Command 未显式 exit 时把脚本的所有非零退出都压成 1，父机将误判为仍在派发。
  return "$ErrorActionPreference='Stop'; & " + psQuote(LAUNCHER) + ' -ConsoleArguments @('
    + [...(args || []),originFor(args || [])].map(psQuote).join(',') + '); if ($null -eq $LASTEXITCODE) { exit 1 }; exit $LASTEXITCODE';
}

function findPwsh() {
  return ['<PWSH_HOME>/pwsh.exe', 'C:/Program Files/PowerShell/7/pwsh.exe']
    .find(function (p) { return fs.existsSync(p); }) || 'pwsh';
}

/**
 * 真起一次写者子进程（经启动器跑 `tenonrail-console --writer-probe`），确认通道可用。
 * 返回 { available, writer, username, why, ms }；不抛错，失败也如实返回。
 */
function probe(opts) {
  const o = opts || {};
  const t0 = Date.now();
  const done = function (r) { r.ms = Date.now() - t0; return r; };
  if (!launcherAvailable()) return done({ available: false, writer: false, why: '启动器不在：' + LAUNCHER });
  if (!credentialAvailable()) return done({ available: false, writer: false, why: '写者凭据不在：' + CREDENTIAL });
  const r = cp.spawnSync(findPwsh(), ['-NoProfile', '-Command', relaunchCommand(['--writer-probe'])], {
    encoding: 'utf8', timeout: o.timeoutMs || 20000, windowsHide: true,
  });
  const out = String(r.stdout || '') + String(r.stderr || '');
  if (r.error && r.error.code === 'ETIMEDOUT') return done({ available: false, writer: false, why: '写者通道 20s 无响应' });
  let parsed = null;
  out.split(/\r?\n/).forEach(function (line) {
    const t = line.trim();
    if (t.charAt(0) === '{' && t.indexOf('"writer"') >= 0) { try { parsed = JSON.parse(t); } catch (e) { /* 找下一行 */ } }
  });
  if (!parsed) return done({ available: false, writer: false, why: '写者子进程未回执：' + out.trim().slice(0, 120) });
  if (!parsed.writer) return done({ available: false, writer: false, why: '子进程身份不是 ' + WRITER_USER + '（' + (parsed.username || '未知') + '）' });
  return done({ available: true, writer: true, username: parsed.username, why: '写者通道可用（' + parsed.username + '）' });
}

module.exports = {
  WRITER_USER: WRITER_USER, LAUNCHER: LAUNCHER, CREDENTIAL: CREDENTIAL,
  isWriter: isWriter, launcherAvailable: launcherAvailable, credentialAvailable: credentialAvailable,
  checkSender, originFor, receiveArgs,
  psQuote: psQuote, relaunchCommand: relaunchCommand, findPwsh: findPwsh, probe: probe,
};

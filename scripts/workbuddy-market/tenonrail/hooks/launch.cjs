#!/usr/bin/env node
'use strict';
// 缓存里只放这个入口。命令和参数须在所绑定机器的 hook 单源登记。
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

function findRoot(env, here, home) {
  function valid(root) {
    return typeof root === 'string' && path.isAbsolute(root)
      && fs.existsSync(path.join(root, 'config', 'archon-hooks.json'))
      && fs.existsSync(path.join(root, 'config', 'projects', 'registry.json'));
  }
  // 本地市场原位安装。复制到插件缓存后不把陌生工作目录当作可信机器。
  const local = path.resolve(here, '../../../..');
  if (path.relative(local, here).split(path.sep).join('/') === 'scripts/workbuddy-market/tenonrail/hooks'
      && valid(local)) return local;
  const explicit = env.TENONRAIL_ARCHON_HOME || env.SDY_ARCHON_HOME;
  if (explicit) return valid(explicit) ? explicit : '';
  const skills = [env.TENONRAIL_SKILL_ROOT, env.SDY_SKILL_ROOT];
  for (const host of ['.workbuddy', '.codex', '.cursor', '.claude'])
    skills.push(path.join(home, host, 'skills', 'tenonrail'));
  for (const dir of skills) {
    if (!dir || !path.isAbsolute(dir)) continue;
    try {
      const binding = JSON.parse(fs.readFileSync(path.join(dir, 'config', 'machine-root.json'), 'utf8'));
      if (valid(binding.machineRoot)) return binding.machineRoot;
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  }
  return '';
}

function resolveHook(root, args) {
  if (!root) throw Error('未定位鲁班锁，请先绑定技能或设置 TENONRAIL_ARCHON_HOME');
  const [script, ...flags] = args;
  if (!/^(?:scripts|adapters)\/[\w-]+\.cjs$/.test(script)
      || !flags.every(s => /^--[\w-]+(?:=[\w.-]+)?$/.test(s))) throw Error('插件命令格式无效');
  const src = JSON.parse(fs.readFileSync(path.join(root, 'config', 'archon-hooks.json'), 'utf8'));
  if (!Object.values(src.hooks).flat().some(h => h.command === 'node ' + args.join(' ')))
    throw Error('命令与机器登记不一致，请刷新插件');
  const target = path.join(root, script);
  if (!fs.statSync(target).isFile()) throw Error('插件入口缺失');
  return [target, ...flags];
}

function run(args) {
  const root = findRoot(process.env, __dirname, os.homedir());
  const child = spawnSync(process.execPath, resolveHook(root, args), {
    cwd: root, stdio: 'inherit', windowsHide: true
  });
  if (child.error) throw child.error;
  return child.status === null ? 1 : child.status;
}
if (require.main === module) {
  try {
    if (!process.argv[2]) console.log('用法：node launch.cjs <单源登记的脚本> [参数]');
    else process.exitCode = run(process.argv.slice(2));
  } catch (error) { console.error('[TenonRail] ' + error.message); process.exitCode = 1; }
}
module.exports = { findRoot, resolveHook };

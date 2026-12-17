#!/usr/bin/env node
'use strict';
/**
 * 发版机实物通道：固定挂编排器 daemon + 监督修红（heal-loop 已于 2026-11-24 下线）。
 */
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const VALID = ['ota_fast', 'store', 'web_fast', 'upload_only', 'verify_only', 'full_slow'];

function shipEnv(extra) {
  return Object.assign({}, process.env, {
    TENONRAIL_DEPLOY_DAEMON: '1',
    TENONRAIL_DEPLOY_SUPERVISOR: '1',
    TENONRAIL_SHIP_MACHINE: '1',
  }, extra || {});
}

/**
 * @param {string} preset
 * @param {{ allowHeadChange?: boolean, inheritStdio?: boolean }} opts
 */
function runOrchestrator(preset, opts) {
  opts = opts || {};
  if (VALID.indexOf(preset) < 0) {
    return { code: 2, why: 'unknown-preset:' + preset };
  }
  const args = ['scripts/deploy-orchestrator.cjs', preset];
  if (opts.allowHeadChange) args.push('--allow-head-change');
  const r = cp.spawnSync(process.execPath, args, {
    cwd: ROOT,
    env: shipEnv(),
    stdio: opts.inheritStdio ? 'inherit' : 'pipe',
    encoding: opts.inheritStdio ? undefined : 'utf8',
    windowsHide: false,
    maxBuffer: 64 * 1024 * 1024,
  });
  const code = r.status == null ? 1 : r.status;
  return {
    code: code,
    out: opts.inheritStdio ? '' : String(r.stdout || '') + String(r.stderr || ''),
    preset: preset,
  };
}

const SHELL_SHIP_PREFIXES = [
  'mobile/android/',
  'mobile/capacitor',
  'includes/tenonrail_app_version.php',
];

/** 与手册 §3.4.0：Java/Manifest/通知/壳号 → store；仅 content/api/includes → ota_fast */
function needsStoreShip(root) {
  try {
    const { readShipChanged } = require('../deploy-orchestrator.cjs');
    const ch = readShipChanged(root);
    return ch.some(function (rel) {
      return SHELL_SHIP_PREFIXES.some(function (p) { return String(rel).indexOf(p) === 0; });
    });
  } catch (e) {
    return false;
  }
}

function presetFromArgv(argv) {
  const a = argv || [];
  if (a.indexOf('--fast') >= 0 || a.indexOf('--apk') >= 0) return 'store';
  if (a.indexOf('--ota') >= 0) return 'ota_fast';
  const p = a.filter(function (x) { return x.indexOf('--preset=') === 0; })[0];
  if (p) return p.slice('--preset='.length).trim() || 'ota_fast';
  return needsStoreShip(ROOT) ? 'store' : 'ota_fast';
}

module.exports = {
  ROOT: ROOT,
  VALID: VALID,
  shipEnv: shipEnv,
  runOrchestrator: runOrchestrator,
  presetFromArgv: presetFromArgv,
  needsStoreShip: needsStoreShip,
  SHELL_SHIP_PREFIXES: SHELL_SHIP_PREFIXES,
};
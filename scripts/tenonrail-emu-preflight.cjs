#!/usr/bin/env node
'use strict';
const TENONRAIL_HOST = require('./lib/tenonrail-project-config.cjs').host();
/* AVD 预检：启动/等 boot、eth0、guest 网络；失败退 2。只接 E2E，不接 ota。 */
const path = require('path');
const cp = require('child_process');

const ADB = process.env.ANDROID_HOME
  ? path.join(process.env.ANDROID_HOME, 'platform-tools', 'adb.exe')
  : 'G:\\Android\\Sdk\\platform-tools\\adb.exe';
const EMU = process.env.ANDROID_HOME
  ? path.join(process.env.ANDROID_HOME, 'emulator', 'emulator.exe')
  : 'G:\\Android\\Sdk\\emulator\\emulator.exe';
const AVD = process.env.TENONRAIL_AVD || 'tenonrail-pixel6-api34';
const SERIAL = process.env.TENONRAIL_EMU_SERIAL || 'emulator-5554';

function run(cmd, args, timeout) {
  return cp.spawnSync(cmd, args, { encoding: 'utf8', timeout: timeout || 20000 });
}
function adb(args, timeout) { return run(ADB, ['-s', SERIAL].concat(args), timeout); }
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function parseEth0(text) {
  const m = String(text || '').match(/\binet\s+(\d+\.\d+\.\d+\.\d+)\//);
  return m ? m[1] : '';
}
/* 2026-11-23（主人令：bug 都要上模拟器）：AVD 起来后**默认路由缺**是常态
   （实测 eth0 有 10.0.2.15、`ip route` 只有 10.0.0.0/8，ping 8.8.8.8 100% 丢包，
   于是「eth0 无 IPv4／guest 网络不通」天天假红，模拟器这条腿就废了）。
   这里不再只判红：缺路由就自己补（adb root + default via 10.0.2.2），补完复读。 */
function ensureRoute() {
  const r0 = String(adb(['shell', 'ip', 'route']).stdout || '');
  if (/\bdefault\b/.test(r0)) return { ok: true, repaired: false, route: r0.trim() };
  /* 补路由要 root：adb root 会重启 adbd，用 wait-for-device 等回来（不 sleep、不轮询日志）。 */
  adb(['root'], 20000);
  run(ADB, ['-s', SERIAL, 'wait-for-device'], 20000);
  adb(['shell', 'ip', 'route', 'add', 'default', 'via', '10.0.2.2', 'dev', 'eth0'], 20000);
  const r1 = String(adb(['shell', 'ip', 'route']).stdout || '');
  return { ok: /\bdefault\b/.test(r1), repaired: true, route: r1.trim() };
}
function judge(f) {
  const fails = [];
  if (!f || !f.device) fails.push('无模拟器设备');
  if (f && !f.boot) fails.push('boot_completed≠1');
  if (f && !f.eth0) fails.push('eth0 无 IPv4');
  if (f && !f.net) fails.push('guest 网络不通');
  return fails;
}
async function main() {
  const args = process.argv.slice(2);
  const noStart = args.indexOf('--no-start') >= 0;
  let dev = run(ADB, ['devices']);
  let hasDevice = /emulator-\d+\s+device/.test(String(dev.stdout || ''));
  if (!hasDevice && !noStart) {
    try {
      cp.spawn(EMU, ['-avd', AVD, '-no-snapshot', '-no-boot-anim'], { detached: true, stdio: 'ignore' }).unref();
    } catch (e) {
      console.error('[FAIL] 启动 AVD 失败：' + (e && e.message));
      process.exit(2);
    }
  }
  const deadline = Date.now() + 180000;
  while (Date.now() < deadline) {
    dev = run(ADB, ['devices']);
    hasDevice = /emulator-\d+\s+device/.test(String(dev.stdout || ''));
    if (hasDevice) {
      const boot = String(adb(['shell', 'getprop', 'sys.boot_completed']).stdout || '').trim();
      if (boot === '1') break;
    }
    await sleep(3000);
  }
  const boot = hasDevice ? String(adb(['shell', 'getprop', 'sys.boot_completed']).stdout || '').trim() : '';
  adb(['shell', 'svc', 'data', 'enable']);
  adb(['shell', 'svc', 'wifi', 'enable']);
  const ip = hasDevice ? String(adb(['shell', 'ip', 'addr', 'show', 'eth0']).stdout || '') : '';
  const eth0 = parseEth0(ip);
  const route = hasDevice ? ensureRoute() : { ok: false, repaired: false, route: '' };
  const webBase = require('./lib/tenonrail-project-config.cjs').get(undefined, 'server.webBase');
  if (typeof webBase !== 'string' || !/^(?:\/[A-Za-z0-9._~-]+)*\/?$/.test(webBase)
      || !/^[A-Za-z0-9][A-Za-z0-9.-]*$/.test(TENONRAIL_HOST)) throw Error('非法的项目版本地址');
  const ncCmd = "printf 'GET " + webBase.replace(/\/$/, '') + "/version_tenonrail.php HTTP/1.0\\r\\nHost: " + TENONRAIL_HOST + "\\r\\n\\r\\n' | nc -w 6 " + TENONRAIL_HOST + " 80 | head -1";
  const guest = hasDevice ? String(adb(['shell', ncCmd], 20000).stdout || '').trim() : '';
  const net = /HTTP\/1\.[01] (200|301|302)/.test(guest);
  const f = { device: hasDevice, boot: boot === '1', eth0: eth0, net: net, route: route.ok, guest: guest.slice(0, 48) };
  const fails = judge(f);
  if (fails.length && route.repaired && route.ok) {
    /* 刚补完路由，网络可能还没起来：再探一次再判（只重试一次，不空转）。 */
    const guest2 = String(adb(['shell', ncCmd], 20000).stdout || '').trim();
    f.net = /HTTP\/1\.[01] (200|301|302)/.test(guest2);
    f.guest = guest2.slice(0, 48);
  }
  console.log('[avd-preflight] device=' + (hasDevice ? '1' : '0') + ' boot=' + (boot || '0')
    + ' eth0=' + (eth0 || 'none') + ' route=' + (route.ok ? 'ok' : 'none')
    + (route.repaired ? '(已补)' : '') + ' guest=' + (f.guest || 'empty'));
  if (fails.length) {
    fails.forEach(function (x) { console.error('[FAIL] ' + x); });
    process.exit(2);
  }
  console.log('[OK] AVD 预检通过');
}
if (require.main === module) main();
module.exports = { judge: judge, parseEth0: parseEth0 };

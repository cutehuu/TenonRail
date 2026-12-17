#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 套件探路净环境闸（2026-11-20）
 *
 * 事故：套件里 spawn 一个挂了清扫钩子的 CLI 做「探路」（传非法旗标／缺稿，本该 1 秒
 *      exit 2），CLI 退出时清扫钩子跑 git，被拖到 timeout ⇒ status=null ⇒ 判红。
 *      G8 卡了一次发版，writing-machine 又卡一次，两次都是同一个形状。
 *      当时的修法是给两处 spawn 加 TENONRAIL_SWEEP_OFF=1 —— 人记得就修，人忘了就再犯。
 *
 * 现在改成机器判：扫 regression/local/*.cjs，凡
 *   ① 调用 spawnSync，② 带 timeout（会因超时被判红的才致命），
 *   ③ 目标是挂了 sweep-hook 的宿主 CLI（含通过 const CLI = ... 的别名），
 *   ④ 没有净环境标记（TENONRAIL_SWEEP_OFF / PROBE_ENV / cleanEnv / envG）
 * 就是一条红，点名到 文件:行 与宿主。
 *
 * 用法：
 *   node scripts/tenonrail-probe-env-gate.cjs --check      有红 exit 1（接闸用）
 *   node scripts/tenonrail-probe-env-gate.cjs --self-check 判定器自证（正反两形）
 *   node scripts/tenonrail-probe-env-gate.cjs              同 --check
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SUITE_DIR = path.join(ROOT, 'regression', 'local');

/* 挂了 sweep-hook 的宿主：2026-11-26 起清扫器只在入库机退出时挂，
   从 tenonrail-sweep-hosts.json 派生态读（basename），杜绝手写表漂移。 */
const HOSTS = (function () {
  const out = {};
  try {
    const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression', 'manifests', 'sweep-hosts.json'), 'utf8'));
    Object.keys((j && j.hosts) || {}).forEach(function (k) {
      out[path.basename(j.hosts[k])] = 1;
    });
  } catch (e) { /* 读不到派生态 → 空表，宁可漏报不误伤 */ }
  return out;
})();

const NEUTRAL = /TENONRAIL_SWEEP_OFF|PROBE_ENV|cleanEnv|envG/;

/** 解析文件里的 CLI 别名：const CLI = path.join(ROOT, 'scripts/tenonrail-seal-machine.cjs') */
function aliases(text) {
  const map = {};
  const re = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*[^;\n]*?(scripts[\\/][\w.-]+\.cjs)/g;
  let m;
  while ((m = re.exec(text)) !== null) map[m[1]] = m[2].split(/[\\/]/).pop();
  return map;
}

function lineOf(text, idx) {
  let n = 1;
  for (let i = 0; i < idx && i < text.length; i += 1) if (text[i] === '\n') n += 1;
  return n;
}

/** 纯函数：给一段源码文本，返回红项数组（便于自证）。 */
function scan(text) {
  const alias = aliases(text);
  const bad = [];
  let idx = text.indexOf('spawnSync(');
  while (idx >= 0) {
    const hardEnd = Math.min(text.length, idx + 400);
    let win = text.slice(idx, hardEnd);
    const endMark = win.indexOf(');');
    if (endMark > 0) win = win.slice(0, endMark + 2);
    if (/timeout\s*:/.test(win)) {
      let host = '';
      Object.keys(HOSTS).forEach(function (h) {
        if (host) return;
        if (win.indexOf(h) >= 0) host = h;
      });
      if (!host) {
        Object.keys(alias).forEach(function (a) {
          if (host) return;
          if (!HOSTS[alias[a]]) return;
          if (new RegExp('\\[\\s*' + a + '\\s*,').test(win)) host = alias[a];
        });
      }
      /* 净环境有两种写法：直接写在 spawn 参数里（TENONRAIL_SWEEP_OFF / PROBE_ENV），
         或 `env: someVar` 而 someVar 的定义里有 cleanEnv/PROBE_ENV/TENONRAIL_SWEEP_OFF。
         2026-11-20：chain-red-record 用 cleanEnv() 建了 env 变量，原实现只看 spawn 窗口，
         把它误判成红——闸自己不许逼人改写正确代码。 */
      let neutral = NEUTRAL.test(win);
      if (!neutral) {
        const envVar = /env\s*:\s*([A-Za-z_$][\w$]*)/.exec(win);
        if (envVar) {
          const declRe = new RegExp('(?:const|let|var)\\s+' + envVar[1]
            + '\\s*=\\s*[^;]*?(cleanEnv|PROBE_ENV|TENONRAIL_SWEEP_OFF)');
          neutral = declRe.test(text);
        }
      }
      /* 2026-11-25（实测：qa_local E7 被误判红）：负向锁的探路是**故意**的——它传已被拒的旗标
         （如 `--genre`，写稿机 2026-11-25 起必退 5），并在紧随其后的断言里核「拒收/退非零」。
         那不是在拿旧旗标探路，是在钉「这面旗不许回来」。判据：同一处调用之后 900 字符内
         既有 `.<结果>.status === 非零`，又出现「拒收/必退/exit 5」。两者缺一仍按红判。 */
      const tail = text.slice(idx, Math.min(text.length, idx + 900));
      const expectsReject = /\.status\s*===\s*[1-9]\d*\b/.test(tail) && /拒收|必退|exit\s*5/.test(tail + win);
      if (host && !neutral && !expectsReject) {
        bad.push({ line: lineOf(text, idx), host: host, at: win.replace(/\s+/g, ' ').slice(0, 120) });
      }
    }
    idx = text.indexOf('spawnSync(', idx + 1);
  }
  return bad;
}

function scanDir() {
  const out = [];
  if (!fs.existsSync(SUITE_DIR)) return out;
  fs.readdirSync(SUITE_DIR).filter(function (n) { return /\.cjs$/.test(n); }).forEach(function (n) {
    const full = path.join(SUITE_DIR, n);
    let text = '';
    try { text = fs.readFileSync(full, 'utf8'); } catch (e) { return; }
    scan(text).forEach(function (b) {
      out.push({ file: 'regression/local/' + n, line: b.line, host: b.host, at: b.at });
    });
  });
  return out;
}

function selfCheck() {
  const checks = [];
  function add(name, ok) { checks.push({ name: name, ok: !!ok }); }
  const redForm = "const r = spawnSync(process.execPath, ['scripts/tenonrail-seal-commit.cjs', '--shell'], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });";
  const greenForm = "const PROBE_ENV = Object.assign({}, process.env, { TENONRAIL_SWEEP_OFF: '1' });\nconst r = spawnSync(process.execPath, ['scripts/tenonrail-seal-commit.cjs', '--shell'], { cwd: ROOT, timeout: 60000, env: PROBE_ENV });";
  const aliasForm = "const CLI = path.join(ROOT, 'scripts/tenonrail-seal-machine.cjs');\nconst r = spawnSync(process.execPath, [CLI, '--deliver'], { encoding: 'utf8', timeout: 60000 });";
  const noTimeout = "const r = spawnSync(process.execPath, ['scripts/tenonrail-seal-commit.cjs', '--check'], { encoding: 'utf8' });";
  const notHost = "const r = spawnSync(process.execPath, ['scripts/tenonrail-db-drill.cjs', '--x'], { timeout: 60000 });";
  add('抓得住红形（挂 hook 宿主 + timeout + 无净环境）', scan(redForm).length === 1);
  add('认净环境（PROBE_ENV）不误伤', scan(greenForm).length === 0);
  add('认 CLI 别名（入库机那条腿）', scan(aliasForm).length === 1 && scan(aliasForm)[0].host === 'tenonrail-seal-machine.cjs');
  add('无 timeout 不算致命（不判红）', scan(noTimeout).length === 0);
  add('不挂 hook 的 CLI 不误伤', scan(notHost).length === 0);
  add('盘上现有套件零红', scanDir().length === 0);
  /* 2026-11-25：负向锁探路不算红（故意传被拒旗标并存证「拒收/退非零」）。 */
  const negForm = "const r = spawnSync(process.execPath, ['scripts/tenonrail-seal-machine.cjs', '--seed', 'x', '--genre=产品刀'], { cwd: ROOT, timeout: 60000 });\nck('负向锁：--genre 被拒收', r.status === 5 && /拒收 --genre/.test(out));";
  add('负向锁探路不误伤（同处断言拒收且退非零）', scan(negForm).length === 0);
  const staleForm = "const r = spawnSync(process.execPath, ['scripts/tenonrail-seal-machine.cjs', '--seed', 'x', '--genre=产品刀'], { cwd: ROOT, timeout: 60000 });\nck('铺骨架', r.status === 0);";
  add('拿旧旗标探路仍判红（没有拒收断言）', scan(staleForm).length === 1);
  checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  const ok = checks.every(function (c) { return c.ok; });
  console.log('[探路净环境闸] ' + (ok ? '全绿' : '有红') + '（' + checks.length + ' 项）');
  return ok;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) process.exit(selfCheck() ? 0 : 1);
  const bad = scanDir();
  if (!bad.length) {
    console.log('[探路净环境闸] 通过：regression/local 下没有「挂 hook 宿主 + timeout + 无净环境」的探路调用');
    process.exit(0);
  }
  console.log('[探路净环境闸] 红 ' + bad.length + ' 处（探路 CLI 秒退会被清扫钩子拖成超时假红）：');
  bad.forEach(function (b) {
    console.log('  ' + b.file + ':' + b.line + ' → ' + b.host);
    console.log('      ' + b.at);
  });
  console.log('  修法：spawn 的 env 里加 TENONRAIL_SWEEP_OFF=1（或复用文件里的 PROBE_ENV）。判据不要动。');
  process.exit(1);
}

module.exports = { scan: scan, scanDir: scanDir, aliases: aliases, HOSTS: HOSTS };

if (require.main === module) main();

#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 专用于推 GitHub 的工具
 *
 * 为什么单独做这个工具（把踩过的坑固化成正路，不靠人记）：
 *   ① 本机 git 直连 github 时通时不通 —— 直连失败要自动走系统代理（git -c http.proxy）；
 *   ② 本地分支没有 upstream 时，`git push` 会假报 "Everything up-to-date" —— 不可信；
 *   ③ 唯一可信的成功判据：push 后用 git ls-remote 读远端真实 SHA，必须等于本地 HEAD。
 *
 * 用法：
 *   node scripts/tenonrail-github-push.cjs                  推送当前分支到 origin 同名分支（自动探测代理）
 *   node scripts/tenonrail-github-push.cjs --dry            只诊断：本地SHA/远端SHA/是否需推/代理探测，不写不推
 *   node scripts/tenonrail-github-push.cjs --proxy=<url>    显式指定代理（如 http://127.0.0.1:10808）
 *   node scripts/tenonrail-github-push.cjs --branch=<name>  指定分支（默认当前分支）
 *   node scripts/tenonrail-github-push.cjs --self-check     自检判据
 */

const { spawnSync } = require('node:child_process');

function run(cmd, args, opt = {}) {
  const r = spawnSync(cmd, args, {
    cwd: opt.cwd || process.cwd(),
    encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...(opt.env || {}) },
    // 直连探测给短超时，避免卡 20 秒；push 给足时间
    timeout: opt.timeout || 60000,
  });
  return {
    code: r.status,
    out: (r.stdout || '').trim(),
    err: (r.stderr || '').trim(),
    ok: r.status === 0,
  };
}

function git(args, opt) {
  return run('git', args, opt);
}

/** 本地 HEAD 全 SHA。 */
function localSha() {
  const r = git(['rev-parse', 'HEAD']);
  return r.ok ? r.out : null;
}

/** 当前分支名。 */
function currentBranch() {
  const r = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  return r.ok ? r.out : null;
}

/** 候选代理：显式 > env > 常见本地端口。返回数组，按顺序尝试；null 表示直连。 */
function proxyCandidates(explicit) {
  const list = [];
  if (explicit) list.push(explicit);
  for (const k of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy']) {
    if (process.env[k] && !list.includes(process.env[k])) list.push(process.env[k]);
  }
  // WorkBuddy/常见本地代理端口（直连不通时的兜底；逐个探测，连不上就跳）
  for (const p of ['http://127.0.0.1:10808', 'http://127.0.0.1:7890', 'http://127.0.0.1:1087']) {
    if (!list.includes(p)) list.push(p);
  }
  return [null, ...list]; // 第一个永远是直连
}

/** 带代理参数的 git 命令前缀。 */
function gitWithProxy(proxy, args, opt) {
  const proxyArgs = proxy
    ? ['-c', 'http.proxy=' + proxy, '-c', 'https.proxy=' + proxy]
    : [];
  return git([...proxyArgs, ...args], opt);
}

/** 读远端分支真实 SHA（ls-remote，不受 API 缓存、不看 push 输出）。 */
function remoteSha(branch, proxy) {
  const r = gitWithProxy(proxy, ['ls-remote', 'origin', 'refs/heads/' + branch], { timeout: 12000 });
  if (!r.ok) return { ok: false, why: (r.err || r.out).slice(0, 200) };
  const sha = r.out.split('\n')[0].split(/\s+/)[0];
  return sha && /^[0-9a-f]{40}$/.test(sha) ? { ok: true, sha } : { ok: false, why: 'ls-remote 输出无有效 SHA: ' + r.out.slice(0, 120) };
}

/** 探测一个可用连接：返回 { proxy, sha } —— 用 ls-remote 谁先通用谁。 */
function probeConnection(branch, explicit) {
  const tried = [];
  for (const proxy of proxyCandidates(explicit)) {
    const r = remoteSha(branch, proxy);
    tried.push({ proxy: proxy || '(直连)', ok: r.ok, why: r.why });
    if (r.ok) return { proxy, sha: r.sha, tried };
  }
  return { proxy: null, sha: null, tried };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--self-check')) return selfCheck();
  const arg = (k) => argv.find(a => a.startsWith('--' + k + '='))?.slice(k.length + 3);
  const dry = argv.includes('--dry');
  const explicit = arg('proxy');
  const branch = arg('branch') || currentBranch();
  const remote = arg('remote') || 'origin';

  console.log('=== GitHub 推送诊断 ===');
  const repo = git(['remote', 'get-url', remote]);
  console.log('远端  :', repo.ok ? repo.out : '(无远端 ' + remote + ')');
  console.log('分支  :', branch);
  const local = localSha();
  console.log('本地SHA:', local);
  const ws = git(['status', '--porcelain']);
  console.log('工作树:', ws.out ? '脏（' + ws.out.split('\n').length + ' 项改动）' : '干净');

  const probe = probeConnection(branch, explicit);
  console.log('\n=== 连接探测（直连优先，失败降级代理）===');
  probe.tried.forEach(t => console.log('  ' + t.proxy + ': ' + (t.ok ? '通' : '不通' + (t.why ? '（' + t.why.slice(0, 60) + '）' : ''))));
  if (!probe.sha) {
    console.error('\n[推送失败] 所有连接方式都读不到远端 SHA —— 不推送。请检查网络/代理后重试（可用 --proxy= 指定）。');
    process.exitCode = 2;
    return;
  }
  console.log('采用连接:', probe.proxy || '直连', '  远端SHA:', probe.sha);

  if (probe.sha === local) {
    console.log('\n[已是最新] 远端 SHA == 本地 SHA（' + local.slice(0, 7) + '），无需推送。');
    if (ws.out) console.log('  注意：工作树有未提交改动，它们还没进本地 HEAD，更没上远端。');
    return;
  }
  if (dry) {
    console.log('\n[预演] 远端与本地不同，实际推送会执行；--dry 到此为止。');
    return;
  }

  // 真推送：用探测到的连接（同一代理）
  console.log('\n=== 推送 ===');
  const proxyArgs = probe.proxy ? ['-c', 'http.proxy=' + probe.proxy, '-c', 'https.proxy=' + probe.proxy] : [];
  if (!/^[\w.-]{1,100}$/.test(branch)) { console.error('非法分支名：' + branch); process.exitCode = 2; return; }
  const push = git([...proxyArgs, 'push', remote, 'HEAD:refs/heads/' + branch], { timeout: 180000 });
  console.log((push.out || push.err || '(无输出)').split('\n').filter(Boolean).slice(-6).join('\n'));

  // 关键：不看 push 的输出文字，只读远端真实 SHA 复核
  console.log('\n=== 复核（唯一可信判据：ls-remote 远端 SHA）===');
  const after = remoteSha(branch, probe.proxy);
  const finalLocal = localSha();
  console.log('本地HEAD:', finalLocal);
  console.log('远端SHA :', after.ok ? after.sha : '(读不到: ' + after.why + ')');
  if (after.ok && after.sha === finalLocal) {
    console.log('\n[推送成功] 远端 SHA == 本地 HEAD == ' + finalLocal.slice(0, 7) + '。');
  } else {
    console.error('\n[推送失败] 远端 SHA 与本地不一致，或读不到远端 —— 不能判成功。push 输出里的 "Everything up-to-date" 在有/无 upstream 时都可能是假象，一律不信。');
    process.exitCode = 1;
  }
}

function selfCheck() {
  const checks = [];
  const ck = (name, fn) => { try { checks.push([name, !!fn()]); } catch (e) { checks.push([name, false]); } };
  ck('本地SHA是40位hex', () => /^[0-9a-f]{40}$/.test(localSha() || ''));
  ck('当前分支非空', () => !!currentBranch());
  ck('直连候选永远在第一位', () => proxyCandidates()[0] === null);
  ck('显式代理进候选', () => proxyCandidates('http://x:1').includes('http://x:1'));
  ck('远端真实SHA可读(ls-remote)', () => {
    const r = remoteSha(currentBranch(), null);
    return r.ok && /^[0-9a-f]{40}$/.test(r.sha);
  });
  let bad = 0;
  checks.forEach(([n, ok]) => { console.log((ok ? '[OK] ' : '[BAD] ') + n); if (!ok) bad++; });
  console.log('[推送工具自检] ' + (bad ? bad + ' 项红' : '全绿'));
  if (bad) process.exitCode = 1;
}

if (require.main === module) main();
module.exports = { localSha, currentBranch, proxyCandidates, remoteSha, probeConnection };

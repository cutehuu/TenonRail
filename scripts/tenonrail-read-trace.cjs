#!/usr/bin/env node
/**
 * 读路追踪（tenonrail-read-trace）—— 2026-12-08：鲁班锁工具，不用 tenonrail（鲁班锁）前缀
 *
 * 病：修一台机器时，改了调用方却发现读文件的是被调方（lib）。
 *     今天因此错了四次：draft-machine→analyze、island-build→island-build-lib、
 *     draft-rollback 的半隔离、code-tracer 的四处锚点。
 *     症状都一样：**报错里的路径一个字没变** —— 那就说明改错了层。
 *
 * 治：给一台机器 + 一个文件名（或路径片段），直接算出：
 *     ① 谁真的读了它（文件 + 行号 + 那行代码）
 *     ② 从那台机器到那个文件，经过哪条 require 链
 *
 * 用法：
 *   node scripts/tenonrail-read-trace.cjs --from=scripts/tenonrail-draft-machine.cjs --needle=tenonrailPlayerSource
 *   node scripts/tenonrail-read-trace.cjs --self-check
 *
 * 2026-12-08 二次修：ROOT 原先只从 __dirname 推，在 work-temp 里加载时会指向错的仓
 * （"在 work-temp 里验"的老陷阱）。现在支持 TENONRAIL_ROOT / --root= 覆盖，并加一条根自证。
 */
'use strict';
const fs = require('fs');
const path = require('path');

function resolveRoot(argv) {
  const a = (argv || []).find(function (x) { return x.indexOf('--root=') === 0; });
  return path.resolve(a ? a.slice(7) : (process.env.TENONRAIL_ROOT || path.resolve(__dirname, '..')));
}
let ROOT = resolveRoot(process.argv.slice(2));

function argOf(argv, n) { const p = '--' + n + '='; for (const a of argv) if (a.indexOf(p) === 0) return a.slice(p.length); return ''; }

/** 解析一次 require 的相对路径到仓内相对路径；解析不到返回 null。 */
function resolveRel(fromAbs, spec) {
  const t = path.resolve(path.dirname(fromAbs), spec);
  if (fs.existsSync(t) && fs.statSync(t).isFile()) return path.relative(ROOT, t).replace(/\\/g, '/');
  for (const ext of ['.cjs', '.js']) {
    if (fs.existsSync(t + ext)) return path.relative(ROOT, t + ext).replace(/\\/g, '/');
  }
  const idx = path.join(t, 'index.cjs');
  if (fs.existsSync(idx)) return path.relative(ROOT, idx).replace(/\\/g, '/');
  return null;
}

/** 从入口出发 BFS 收集 require 链：返回 Map<相对路径, 到达它的链>。 */
function requireChain(entryRel) {
  const seen = new Map();
  const queue = [{ rel: entryRel, via: [entryRel] }];
  while (queue.length) {
    const cur = queue.shift();
    if (seen.has(cur.rel)) continue;
    const abs = path.join(ROOT, cur.rel);
    let src = '';
    try { src = fs.readFileSync(abs, 'utf8'); } catch (e) { continue; }
    seen.set(cur.rel, cur.via);            /* 读到才记 —— 读不到不算在链上 */
    const re = /require\(\s*['"](\.[^'"]+)['"]\s*\)/g;
    let m;
    while ((m = re.exec(src))) {
      const t = resolveRel(abs, m[1]);
      if (t && !seen.has(t)) queue.push({ rel: t, via: cur.via.concat([t]) });
    }
  }
  return seen;
}

/** 找谁提到了 needle（读取行优先排序）。 */
function findReaders(chain, needle) {
  const hits = [];
  chain.forEach(function (via, rel) {
    const abs = path.join(ROOT, rel);
    let src = '';
    try { src = fs.readFileSync(abs, 'utf8'); } catch (e) { return; }
    src.split(/\r?\n/).forEach(function (ln, i) {
      if (ln.indexOf(needle) < 0) return;
      const isRead = /readFileSync|readdirSync|existsSync|writeFileSync|path\.join|path\.resolve|absOf|resolveTarget/.test(ln);
      hits.push({ rel: rel, line: i + 1, text: ln.trim().slice(0, 150), isRead: isRead, via: via });
    });
  });
  hits.sort(function (a, b) { return (b.isRead ? 1 : 0) - (a.isRead ? 1 : 0); });
  return hits;
}

function trace(entryRel, needle) {
  const chain = requireChain(entryRel);
  const hits = findReaders(chain, needle);
  return { entry: entryRel, needle: needle, filesInChain: chain.size, hits: hits };
}

function selfCheck() {
  const t = [];
  const ck = function (n, ok, reading) { t.push({ n: n, ok: !!ok, reading: String(reading || '').slice(0, 120) }); };

  /* ⓿ 根自证：ROOT 必须是一个真的 TenonRail 仓 —— 这条专治"在 work-temp 里验"的老陷阱 */
  const rootOk = fs.existsSync(path.join(ROOT, 'scripts')) && fs.existsSync(path.join(ROOT, 'regression', 'manifests', 'arch-parts.json'));
  ck('ROOT 指向真仓（有 scripts/ 与 arch-parts.json）', rootOk, ROOT);
  if (!rootOk) return { ok: false, checks: t };

  /* ① require 链必须跟到被调方，而不是只看入口 */
  const chain = Array.from(requireChain('scripts/tenonrail-draft-machine.cjs').keys());
  ck('require 链跟到了被调方', chain.some(function (r) { return r.indexOf('tenonrail-draft-analyze') >= 0; }), '链上 ' + chain.length + ' 个文件');

  /* ② 真机器上找得到 needle，且能指出所在文件与行 */
  const r2 = trace('scripts/tenonrail-draft-machine.cjs', 'tenonrailPlayerSource');
  ck('能找到 needle 的所在文件与行', r2.hits.length > 0 && !!r2.hits[0].rel && r2.hits[0].line > 0, (r2.hits[0] || {}).rel + ':' + (r2.hits[0] || {}).line);

  /* ③ 不存在的入口 ⇒ 空结果，不抛 */
  const r3 = trace('scripts/__no_such_machine__.cjs', 'anything');
  ck('不存在的入口返回空而不抛', r3.hits.length === 0 && r3.filesInChain === 0);

  /* ④ 找不到 needle ⇒ 空结果，不抛 */
  const r4 = trace('scripts/tenonrail-lock-boot.cjs', '__definitely_not_present__');
  ck('找不到 needle 时返回空', r4.hits.length === 0);

  /* ⑤ 必红夹具：根指错时必须红（证明 ⓿ 真的会拦） */
  const saved = ROOT;
  ROOT = path.join(saved, 'no-such-subdir');
  const bad = selfCheckRootOnly();
  ROOT = saved;
  ck('根指错时会红（自证不空转）', bad === false);

  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

function selfCheckRootOnly() {
  return fs.existsSync(path.join(ROOT, 'scripts')) && fs.existsSync(path.join(ROOT, 'regression', 'manifests', 'arch-parts.json'));
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.n + (c.reading ? '  ' + c.reading : '')); });
    process.exit(r.ok ? 0 : 1);
  }
  const from = argOf(argv, 'from');
  const needle = argOf(argv, 'needle');
  if (!from || !needle) { console.log('用法：--from=<入口机器> --needle=<文件名或路径片段> [--root=<仓根>] | --self-check'); process.exit(2); }
  const r = trace(from, needle);
  console.log('重跑根 ' + ROOT + '   入口 ' + r.entry + '   needle ' + r.needle);
  console.log('require 链上 ' + r.filesInChain + ' 个文件，命中 ' + r.hits.length + ' 处');
  r.hits.forEach(function (h) {
    console.log('  [' + (h.isRead ? '读' : '提及') + '] ' + h.rel + ':' + h.line + '  ' + h.text);
    if (h.via.length > 1) console.log('        经 ' + h.via.join(' → '));
  });
  process.exit(0);
}

module.exports = { trace: trace, requireChain: requireChain, selfCheck: selfCheck, setRoot: function (r) { ROOT = path.resolve(r); } };

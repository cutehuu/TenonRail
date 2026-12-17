#!/usr/bin/env node
'use strict';
/**
 * 清扫机宿主表（派生件，不是手写表）——2026-11-24 主人令「从根上让漏登记不可能」。
 *
 * 病根：`tenonrail-sweep.HOSTS` 与「谁 attach 了清扫机」是两处写。加一个新宿主时忘了补表，
 * 就要等 `sweep-machine` 的逐名对齐当场红（当晚 seal-machine 就是这样红的）。
 *
 * 现在表由 attach 点**扫描生成**：
 *   node scripts/tenonrail-sweep-hosts.cjs --check    # 判生成件是否新鲜（clean/提交前跑；不新鲜即红）
 *   node scripts/tenonrail-sweep-hosts.cjs --write    # 唯一修法：重生成（机械动作，不需要判断）
 *   node scripts/tenonrail-sweep-hosts.cjs --json      # 打印扫描结果（排障用）
 *
 * 宿主名 → 文件路径的映射完全由 `...sweep-hook.cjs').attach('x')` 所在文件决定，
 * 人只写 attach，不写表；表不新鲜时 `--check` 点名哪几个宿主缺/多，并给出 `--write`。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join('regression', 'manifests', 'sweep-hosts.json');
const SCAN_ROOTS = ['scripts'];

/** 扫 attach 点：返回 { host: relPath }（同名宿主重复 attach 视为错，直接红）。 */
function scan() {
  const r = cp.spawnSync('git', ['grep', '-n', "sweep-hook.cjs').attach(", '--'].concat(SCAN_ROOTS), {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
  const out = {};
  const dup = [];
  String(r.stdout || '').split(/\r?\n/).filter(Boolean).forEach(function (line) {
    const m = /^([^:]+):(\d+):(.*)$/.exec(line);
    if (!m) return;
    const rel = m[1].split('\\').join('/');
    /* 扫描器自己也会命中（它含 grep 模式串与注释里的 attach 示例）：自我排除，且只认代码行。 */
    if (rel === 'scripts/tenonrail-sweep-hosts.cjs') return;
    if (/^\s*(\/\/|\*)/.test(m[3]) || /git /.test(m[3])) return;
    const am = /attach\(\s*'([^']+)'/.exec(m[3]);
    if (!am) return;
    const host = am[1];
    if (out[host] && out[host] !== rel) dup.push(host + '（' + out[host] + ' 与 ' + rel + '）');
    out[host] = rel;
  });
  return { hosts: out, dup: dup };
}

function readManifest() {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, OUT), 'utf8')); } catch (e) { return null; }
}

function diff() {
  const s = scan();
  const m = readManifest();
  const listed = (m && m.hosts) || {};
  const missing = Object.keys(s.hosts).filter(function (h) { return !listed[h]; })
    .map(function (h) { return h + ' → ' + s.hosts[h]; });
  const extra = Object.keys(listed).filter(function (h) { return !s.hosts[h]; })
    .map(function (h) { return h + ' → ' + listed[h]; });
  const moved = Object.keys(s.hosts).filter(function (h) { return listed[h] && listed[h] !== s.hosts[h]; })
    .map(function (h) { return h + '：表 ' + listed[h] + ' / 实 ' + s.hosts[h]; });
  return { scan: s, manifest: m, missing: missing, extra: extra, moved: moved };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--help') >= 0 || argv.indexOf('-h') >= 0 || !argv.length) {
    console.log('用法：node scripts/tenonrail-sweep-hosts.cjs [--check|--write|--json]');
    return 0;
  }
  if (argv.indexOf('--json') >= 0) {
    const d = diff();
    process.stdout.write(JSON.stringify(d, null, 2) + '\n');
    return 0;
  }
  if (argv.indexOf('--write') >= 0) {
    const s = scan();
    if (s.dup.length) {
      console.error('[sweep-hosts] 同名宿主在多个文件 attach：' + s.dup.join('；') + ' ⇒ 先消重');
      return 1;
    }
    const hosts = {};
    Object.keys(s.hosts).sort().forEach(function (h) { hosts[h] = s.hosts[h]; });
    fs.mkdirSync(path.dirname(path.join(ROOT, OUT)), { recursive: true });
    /* 2026-11-29 幂等（同 ship-rail/tool-registry）：宿主表内容没变就不写盘、at 保持，
       不再让每次 --write 都产生新时间戳把发版三轮 add 拖死。 */
    const pen = require('./lib/tenonrail-derived-pen.cjs');
    const relOut = path.relative(ROOT, path.join(ROOT, OUT)).replace(/\\/g, '/');
    let oldHosts = null;
    try { oldHosts = JSON.parse(fs.readFileSync(path.join(ROOT, OUT), 'utf8')).hosts; } catch (e) {}
    const contentChanged = JSON.stringify(oldHosts || {}) !== JSON.stringify(hosts);
    const wr = pen.writeIfChanged(relOut, {
      at: pen.stableAt(relOut, contentChanged),
      note: '派生件：由 scripts/tenonrail-sweep-hosts.cjs --write 生成，不手改',
      hosts: hosts,
    });
    console.log('[sweep-hosts] 已重生成：' + Object.keys(hosts).length + ' 个宿主 → ' + OUT.split(path.sep).join('/')
      + (wr.changed ? '' : '（内容未变，at 保持，幂等）'));
    return 0;
  }
  /* 默认/--check：新鲜度判据 */
  const d = diff();
  if (!d.manifest) {
    console.error('[sweep-hosts] 红：派生表不存在 → node scripts/tenonrail-sweep-hosts.cjs --write');
    return 1;
  }
  if (d.scan.dup.length || d.missing.length || d.extra.length || d.moved.length) {
    console.error('[sweep-hosts] 红：派生表不新鲜（表与 attach 点不一致）');
    if (d.missing.length) console.error('  表里缺：' + d.missing.join('；'));
    if (d.extra.length) console.error('  表里多：' + d.extra.join('；'));
    if (d.moved.length) console.error('  路径不一致：' + d.moved.join('；'));
    if (d.scan.dup.length) console.error('  重复宿主：' + d.scan.dup.join('；'));
    console.error('  唯一修法：node scripts/tenonrail-sweep-hosts.cjs --write（机械动作，不需要手写表）');
    return 1;
  }
  console.log('[sweep-hosts] 绿：' + Object.keys(d.scan.hosts).length + ' 个宿主与 attach 点逐名一致');
  return 0;
}

module.exports = { scan: scan, diff: diff, OUT: OUT };
if (require.main === module) process.exit(main());

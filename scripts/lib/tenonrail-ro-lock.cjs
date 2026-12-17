/**
 * 鲁班锁 · 只读批量锁（2026-11-30 主人令：产品件/机器件全程只读）
 *
 *   node scripts/lib/tenonrail-ro-lock.cjs --lock     上锁（文件444+目录555）
 *   （全局解锁已废除 2026-12-01：没有 --unlock；改件只走 console 直写者）
 *   node scripts/lib/tenonrail-ro-lock.cjs --status   查锁状态
 *
 * 上锁后：agent 的 Edit/Write、裸 node 脚本写受保护文件 → EPERM；
 * 只有经中控台派发（NODE_OPTIONS 预加载 tenonrail-ro-guard）的受控进程能写（自动解锁写后恢复）。
 *
 * 受保护目录：content/api/includes/mobile/scripts/regression/tools
 * 排除：docs（稿/账本可写）、.git、node_modules、二进制文件（png/jpg/mp4/zip 等，避免误伤）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const DIRS = ['content', 'api', 'includes', 'mobile', 'scripts', 'regression', 'tools'];
/* 2026-11-30 施工稿纳入物理锁（主人令"施工文档主要指要喂落刀机的施工稿，其他不限"）：
   施工稿的精确定义 = scripts/knife-params/*.json 格位表里 draft 字段点名的 .md。
   动态从格位表提取，不硬编码目录——稿增删自动跟上，不会漏新稿、不会误锁其他文档。 */
const TEXT_EXT = /\.(js|cjs|mjs|ts|json|php|css|html|htm|md|xml|txt|gradle|properties|sh|py|java|kt|yml|yaml|conf|ini|sql)$/i;

function knifeDraftFiles(out) {
  const dir = path.join(ROOT, 'scripts/knife-params');
  if (!fs.existsSync(dir)) return;
  fs.readdirSync(dir).filter(function (n) { return n.endsWith('.json'); }).forEach(function (n) {
    let table;
    try { table = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')); }
    catch (e) { return; }
    /* 递归找所有 draft 字段（格位表结构可能嵌套在 lines/cells 里） */
    (function scan(node) {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach(scan); return; }
      Object.keys(node).forEach(function (k) {
        const v = node[k];
        if (k === 'draft' && typeof v === 'string' && /\.md$/i.test(v)) {
          const abs = path.resolve(ROOT, v.replace(/\\/g, '/'));
          if (abs.startsWith(ROOT + path.sep) && fs.existsSync(abs) && out.files.indexOf(abs) < 0) out.files.push(abs);
        } else if (v && typeof v === 'object') scan(v);
      });
    })(table);
  });
}

function walk(dir, out) {
  if (!fs.existsSync(dir)) return out;
  fs.readdirSync(dir).forEach(function (n) {
    if (n === 'node_modules' || n === '.git') return;
    const p = path.join(dir, n);
    const st = fs.statSync(p);
    if (st.isDirectory()) { out.dirs.push(p); walk(p, out); }
    else if (st.isFile() && TEXT_EXT.test(n)) out.files.push(p);
  });
  return out;
}

function main() {
  const argv = process.argv.slice(2);
  const cmd = argv[0] || '--status';
  const all = { files: [], dirs: [] };
  DIRS.forEach(function (d) { walk(path.join(ROOT, d), all); });
  knifeDraftFiles(all);   /* 施工稿（格位表点名的 .md）纳入物理锁 */

  if (cmd === '--status') {
    let locked = 0, unlocked = 0;
    all.files.forEach(function (f) {
      const m = fs.statSync(f).mode & 0o777;
      if (m & 0o222) unlocked += 1; else locked += 1;
    });
    console.log('[只读锁] 文件 ' + all.files.length + '：锁 ' + locked + ' / 未锁 ' + unlocked + '；目录 ' + all.dirs.length);
    return;
  }
  /* 定时回锁子进程入口：必须在用法检查之前，否则 cmd='--relock-after' 命中用法红提前退。 */
  if (cmd === '--relock-after') {
    setTimeout(function () {
      all.files.forEach(function (f) { try { fs.chmodSync(f, 0o444); } catch (e) {} });
      all.dirs.forEach(function (d) { try { fs.chmodSync(d, 0o555); } catch (e) {} });
    }, Number(argv[1]) || 120000);
    return;
  }
  const doLock = cmd === '--lock';
  /* 2026-12-01 主人令：彻底废除全局解锁——令牌不能解开，就没有'解令牌'这件事，
     不用令牌也不用主人口令。agent 永远没有全局解锁能力，只有直写者逐件临时解锁(写后恢复)。
     全仓无机器依赖 --unlock（已查证），删掉整个口子连绕路念头都不留。 */
  if (!doLock) {
    /* 2026-12-01 主人令：拒绝不说负面词（'废除'/'拒绝'），当场给正路指引把 agent 引回入口。 */
    console.error('[正路] 受保护文件只能通过鲁班锁唯一入口改，请从这里继续：');
    console.error('[正路]   node scripts/tenonrail-console.cjs "改机器件" --path=<件> --content=<内容> --why=<理由> --exec');
    console.error('[正路] 内容较长时先写到临时文件，再用 --file=<临时文件> 传给入口。');
    console.error('[正路] 直写者自带逐件临时解锁（写后恢复），不需要、也没有全局解锁。');
    process.exit(7);
  }

  let n = 0;
  all.files.forEach(function (f) {
    try { fs.chmodSync(f, doLock ? 0o444 : 0o644); n += 1; } catch (e) { /* 单个失败不挡全批 */ }
  });
  all.dirs.forEach(function (d) {
    try { fs.chmodSync(d, doLock ? 0o555 : 0o755); } catch (e) { /* 同上 */ }
  });
  console.log('[只读锁] ' + (doLock ? '已上锁' : '已解锁') + ' 文件 ' + n + ' 个，目录 ' + all.dirs.length + ' 个');
}

main();

/* unlock逃生口拆除验证 */

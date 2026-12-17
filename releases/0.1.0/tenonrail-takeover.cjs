/**
 * 架构机接管状态机（2026-11-30 主人令）
 *
 * 主人要的是"明确口令，随时分清是不是在用架构机"：
 *   ① 接管/取消一句话切换：node scripts/lib/tenonrail-takeover.cjs --takeover <项目> | --release <项目>
 *   ② 新窗口自动触发：.cursor/rules/tenonrail-takeover.mdc（alwaysApply）+ 本脚本 --notice
 *   ③ 口令固定：主人您好，{productName}现由架构机全面接管，接下来会按您的指令操作。
 *   ④ 口令一出=全项目架构机闭环：无手搓稿/文件，一切走架构机产出端。
 *
 * 用法：
 *   --notice [项目]     印接管口令（已接管才印；新窗口/每次会话第一句）
 *   --project-root [项目] 印已接管项目的实际根目录
 *   --status            列所有项目接管状态
 *   --takeover <项目>   接管一个项目（takenOver=true）
 *   --release <项目>    取消接管（takenOver=false）
 *   --is-taken <项目>   退出码 0=已接管 1=未接管（供规则/脚本判）
 *   --self-check        判据
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const REG = process.env.TENONRAIL_PROJECTS_FILE
  ? path.resolve(process.env.TENONRAIL_PROJECTS_FILE)
  : path.join(ROOT, 'config', 'projects', 'registry.json');

function readReg() {
  if (!fs.existsSync(REG)) throw new Error('接管登记表不存在：' + REG);
  return JSON.parse(fs.readFileSync(REG, 'utf8'));
}
function writeReg(reg) {
  reg.updatedAt = new Date().toISOString();
  fs.writeFileSync(REG, JSON.stringify(reg, null, 2) + '\n', 'utf8');
}
function find(reg, key) {
  return (reg.projects || []).filter(function (p) {
    return p.project === key || p.productName === key;
  })[0] || null;
}
// 无项目参数时按工作区归属选项目。嵌套登记取最近的根，同根多份登记无法判定。
function workspaceProject(reg, workspace) {
  if (!workspace || !path.isAbsolute(workspace)) return null;
  let dir;
  try { dir = fs.realpathSync(workspace); } catch { return null; }
  let selected = null;
  let bestDepth = -1;
  for (const project of reg.projects || []) {
    if (!project.projectHome || !path.isAbsolute(project.projectHome)) continue;
    let home;
    try { home = fs.realpathSync(project.projectHome); } catch { continue; }
    const rel = path.relative(home, dir);
    if (path.isAbsolute(rel) || rel === '..' || rel.startsWith('..' + path.sep)) continue;
    const depth = home.split(path.sep).length;
    if (depth > bestDepth) { selected = project; bestDepth = depth; }
    else if (depth === bestDepth) { selected = null; }
  }
  return selected;
}
function requestedProject(reg, argv) {
  const arg = argv[1];
  if (!arg) return workspaceProject(reg, process.cwd());
  if (arg.startsWith('--workspace=')) return workspaceProject(reg, arg.slice('--workspace='.length));
  return find(reg, arg);
}
function noticeOf(p) {
  return String(p.takeoverNotice || '主人您好，{productName}现由架构机全面接管，接下来会按您的指令操作。')
    .replace(/\{productName\}/g, p.productName)
    .replace(/\{project\}/g, p.project);
}

function main() {
  const argv = process.argv.slice(2);
  const cmd = argv[0] || '--status';
  let reg;
  try { reg = readReg(); } catch (e) { console.error('[接管] ' + e.message); process.exit(2); }

  if (cmd === '--status') {
    (reg.projects || []).forEach(function (p) {
      console.log(p.project + '（' + p.productName + '）：' + (p.takenOver ? '已接管 @' + p.since : '未接管'));
    });
    return;
  }
  if (cmd === '--project-root') {
    const project = requestedProject(reg, argv);
    if (!project?.takenOver) process.exit(1);
    console.log(fs.realpathSync(project.projectHome));
    return;
  }
  if (cmd === '--notice') {
    const p = requestedProject(reg, argv);
    if (p && p.takenOver) {
      console.log(noticeOf(p));
      if (p.closure) console.log('[闭环] ' + p.closure);
    }
    /* 未接管：不印口令（安静），让主会话正常回复 */
    return;
  }
  if (cmd === '--is-taken') {
    const p = requestedProject(reg, argv);
    process.exit(p && p.takenOver ? 0 : 1);
  }
  /* 2026-12-02 主人令推翻 11-30 旧口径：开窗即接续——新窗口分组指向项目目录，
     只要在该分组打开对话窗口（宿主传 workspace_roots/cwd），就自动注入接续账，不需要原话点名。
     --detect 仍保留：原话点名已接管项目（含别名/产品名）时也等价于开机，两条路都通。
     退出码 0=该注入（stdout 印项目名）；1=不注入（未接管/无项目指向）。
     不做语义猜——原话点名或工作区命中任一即按已接管处理（宁可多注入，不可漏接续）。 */
  if (cmd === '--detect') {
    const utter = argv.slice(1).join(' ');
    const hit = (reg.projects || []).filter(function (p) {
      const names = [p.project, p.productName].concat(p.aliases || []).filter(Boolean);
      return names.some(function (n) { return utter.indexOf(n) >= 0; });
    });
    const taken = hit.filter(function (p) { return p.takenOver; });
    if (taken.length) { console.log(taken[0].project); process.exit(0); }
    process.exit(1);
  }
  if (cmd === '--takeover' || cmd === '--release') {
    const key = argv[1];
    if (!key) { console.error('用法：--takeover <项目> | --release <项目>'); process.exit(2); }
    const p = find(reg, key);
    if (!p) { console.error('[接管] 登记表无此项目：' + key + '（先在 config/projects/registry.json 登记）'); process.exit(2); }
    p.takenOver = cmd === '--takeover';
    p.since = p.takenOver ? new Date().toISOString() : null;
    writeReg(reg);
    console.log('[接管] ' + p.productName + (p.takenOver ? ' 已接管：' + noticeOf(p) : ' 已取消接管'));
    return;
  }
  if (cmd === '--self-check') {
    let ok = true;
    function ck(n, c) { if (!c) { ok = false; console.log('  [FAIL] ' + n); } }
    ck('登记表含项目数组', Array.isArray(reg.projects));
    const keys = new Set();
    for (const p of reg.projects || []) {
      ck('项目有独立标识和产品名', !!p.project && !!p.productName && !keys.has(p.project));
      keys.add(p.project);
      ck('接管状态明确', typeof p.takenOver === 'boolean');
      ck('项目根是绝对路径', typeof p.projectHome === 'string' && path.isAbsolute(p.projectHome));
      ck('口令展开含本项目名', noticeOf(p).includes(p.productName));
    }
    ck('未登记工作区不触发接管', workspaceProject({ projects: [] }, process.cwd()) === null);
    console.log('[接管自检] ' + (ok ? '全绿' : '有红'));
    process.exit(ok ? 0 : 1);
  }
  console.error('[接管] 未知命令：' + cmd);
  process.exit(2);
}

if (require.main === module) main();
module.exports = { main };

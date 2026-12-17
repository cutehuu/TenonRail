/**
 * 鲁班锁接管状态机（2026-11-30 主人令）
 *
 * 主人要的是"明确口令，随时分清是不是在用鲁班锁"：
 *   ① 接管/取消一句话切换：node scripts/lib/tenonrail-takeover.cjs --takeover <项目> | --release <项目>
 *   ② 新窗口自动触发：.cursor/rules/tenonrail-takeover.mdc（alwaysApply）+ 本脚本 --notice
 *   ③ 口令固定：主人您好，{productName}现由鲁班锁全面接管，接下来会按您的指令操作。
 *   ④ 口令一出=全项目鲁班锁闭环：无手搓稿/文件，一切走鲁班锁产出端。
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
  const file = fs.realpathSync(REG);
  const temp = file + '.' + require('node:crypto').randomUUID();
  try {
    fs.writeFileSync(temp, JSON.stringify(reg, null, 2) + '\n', { flag: 'wx', mode: fs.statSync(file).mode });
    fs.renameSync(temp, file);
  } finally { fs.rmSync(temp, { force: true }); }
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
const DEFAULT_NOTICE = '主人您好，{productName}现由鲁班锁全面接管，接下来会按您的指令操作。';
const DEFAULT_CLOSURE = '接管后全项目进入鲁班锁闭环：无手搓稿、无手搓文件；修改与查询一律走鲁班锁产出端（写稿机/落刀机/直写者/中控台/入库机）。';

// 旧登记只迁移原厂模板，项目自定义文案和项目名按原样展开。
function currentTemplate(value, current) {
  return value === current.replaceAll('鲁班锁', '架构机') ? current : value;
}
function noticeOf(p) {
  return String(currentTemplate(p.takeoverNotice, DEFAULT_NOTICE) || DEFAULT_NOTICE)
    .replace(/\{productName\}/g, p.productName)
    .replace(/\{project\}/g, p.project);
}

// 登记表是多项目共用的；在锁内重新读取，再原子替换，只覆盖本次接管的一项。
async function changeRegistration(cmd, key) {
  const regPath = fs.realpathSync(REG);
  const lock = regPath + '.lock';
  const until = Date.now() + 5000;
  let fd;
  while (fd === undefined) {
    try { fd = fs.openSync(lock, 'wx', 0o600); }
    catch (error) {
      if (error.code !== 'EEXIST' || Date.now() >= until) throw error;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
  }
  try {
    fs.writeFileSync(fd, String(process.pid));
    const reg = readReg();
    const p = find(reg, key);
    if (!p) throw Error('登记表无此项目：' + key);
    const taking = cmd === '--takeover';
    if (taking) {
      /* 2026-12-06 主人令：接管即自动做一次完整造影（运行一次摸遍全项目）。
         旧的 capture 只做九项、只打印摘要；完整造影走 projectCapture 运行端：
         九项写项目账(recordProfile)、能力/行为/改动时间线写项目进化账，幂等可重入。 */
      const receipt = require('./tenonrail-project-capture.cjs').projectCapture({ project: p.project, registry: REG });
      if (receipt.ok) {
        console.log('[项目造影] ' + p.project + ' 完整造影：九项' + (receipt.profile ? '已录' : '')
          + '、时间线' + ((receipt.written && receipt.written.timeline) || 0)
          + '、运行账改动' + ((receipt.written && receipt.written.runChange) || 0)
          + '、能力/行为' + ((receipt.written && receipt.written.dims) || 0));
      } else {
        /* 造影失败不挡接管（接管是主动作），但要出声，别静默吞。 */
        console.log('[项目造影] 完整造影未成：' + (receipt.why || '未知'));
      }
    }
    if (p.takenOver !== taking) {
      p.takenOver = taking;
      p.since = taking ? new Date().toISOString() : null;
      writeReg(reg);
    }
    console.log('[接管] ' + p.productName + (taking ? ' 已接管：' + noticeOf(p) : ' 已取消接管'));
  } finally {
    fs.closeSync(fd);
    fs.unlinkSync(lock);
  }
}

function main() {
  const argv = process.argv.slice(2);
  const cmd = argv[0] || '--status';
  let reg;
  try { reg = readReg(); } catch (e) { console.error('[接管] ' + e.message); process.exit(2); }

  const checks = { '--draft-preview': 'anchor-check', '--cut-readiness': 'delivery-check', '--cut-replay': 'product-replay-check', '--release-preflight': 'frozen-input-check' };
  const receiptCommand = ['--export-draft-receipts','--receive-draft-receipt','--received-draft-receipts'].includes(cmd);
  if (Object.hasOwn(checks,cmd) || receiptCommand) {
    try {
      const native = ['--cut-readiness', '--release-preflight', '--cut-replay'].includes(cmd);
      const argc = cmd === '--cut-replay' ? 4 : 3;
      if ((native ? argv.length !== argc : argv.length > 2) || (argv[1] && !argv[1].startsWith('--workspace='))) throw Error('需要工作区和流程要求的参数');
      const project = requestedProject(reg,argv);
      if (!project?.takenOver || !Array.isArray(project.workflows)) throw Error('当前项目未启用所需流程');
      const flow = require('./tenonrail-draft.cjs');
      if (cmd === '--export-draft-receipts' || cmd === '--received-draft-receipts') {
        console.log(JSON.stringify(flow.receiptList(project,cmd === '--export-draft-receipts' ? 'outbox' : 'inbox')));
      } else if (cmd === '--receive-draft-receipt') {
        console.log(JSON.stringify(flow.storeReceipt(project,'inbox',JSON.parse(fs.readFileSync(0,'utf8')))));
      } else {
        const workflow = cmd.slice(2);
        if (!project.workflows.includes(workflow)) throw Error('当前项目未启用 '+workflow);
        const version = process.env.TENONRAIL_PACKAGE_VERSION;
        if (!version) throw Error('请从验签安装入口运行流程');
        const task = require('node:crypto').randomUUID();
        let result;
        try {
          result = native ? require('./tenonrail-readiness.cjs').check(project,reg,workflow,argv[2],argv[3])
            : flow.draftPreview(project,reg,fs.readFileSync(0,'utf8'));
        } catch (error) {
          flow.storeReceipt(project,'outbox',flow.receiptData(project.project,task,version,'rejected',workflow,checks[cmd]));
          throw error;
        }
        const evidence = workflow === 'cut-replay'
          ? require('node:crypto').createHash('sha256').update(JSON.stringify(result)).digest('hex')
          : undefined;
        result.receipt = flow.storeReceipt(project,'outbox',flow.receiptData(project.project,task,version,'ok',workflow,'passed',evidence));
        console.log(JSON.stringify(result));
      }
    } catch (error) { console.error('[项目流程] ' + error.message); process.exitCode = 2; }
    return;
  }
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
      if (p.closure) console.log('[闭环] ' + currentTemplate(p.closure, DEFAULT_CLOSURE));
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
  if (cmd === '--project-profile') {
    const project = requestedProject(reg, argv);
    if (!project?.takenOver) { console.error('[项目记忆] 当前项目未接管'); process.exitCode = 2; return; }
    const imaging = require('./tenonrail-project-imaging.cjs');
    const history = argv[2] === '--history';
    const info = imaging.lookup(project, history);
    console.log(JSON.stringify(info, null, 2));
    if (!info.hits.length) process.exitCode = 1;
    return;
  }
  if (cmd === '--takeover' || cmd === '--release') {
    const key = argv[1];
    if (!key) { console.error('用法：--takeover <项目> | --release <项目>'); process.exit(2); }
    return changeRegistration(cmd, key).catch(error => {
      console.error('[接管] ' + error.message);
      process.exitCode = 2;
    });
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
      ck('接管时调完整造影运行端', /tenonrail-project-capture\.cjs'\)\.projectCapture/.test(fs.readFileSync(__filename, 'utf8')));
    }
    const sample = { productName: '架构机示例', project: 'demo' };
    const expected = '主人您好，架构机示例现由鲁班锁全面接管，接下来会按您的指令操作。';
    ck('默认口令使用现名并保留项目原名', noticeOf(sample) === expected);
    ck('旧版默认口令自动更新', noticeOf({ ...sample, takeoverNotice: DEFAULT_NOTICE.replace('鲁班锁', '架构机') }) === expected);
    ck('项目自定义口令原样展开', noticeOf({ ...sample, takeoverNotice: '架构机团队 / {project}' }) === '架构机团队 / demo');
    ck('旧版默认闭环说明自动更新', currentTemplate(DEFAULT_CLOSURE.replaceAll('鲁班锁', '架构机'), DEFAULT_CLOSURE) === DEFAULT_CLOSURE);
    ck('保留自定义闭环说明', currentTemplate('架构机团队专用', DEFAULT_CLOSURE) === '架构机团队专用');
    ck('未登记工作区不触发接管', workspaceProject({ projects: [] }, process.cwd()) === null);
    console.log('[接管自检] ' + (ok ? '全绿' : '有红'));
    process.exit(ok ? 0 : 1);
  }
  console.error('[接管] 未知命令：' + cmd);
  process.exit(2);
}

if (require.main === module) main();
module.exports = { main };

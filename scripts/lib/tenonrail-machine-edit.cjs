#!/usr/bin/env node
'use strict';
if (require.main === module && require('./tenonrail-first-thought-guide.cjs').directEntry('machine')) process.exit(0);
/* 2026-11-30 只读哨兵：机器件全程 444，受控产出端写前自动解锁写后恢复（欠账22） */
require('./tenonrail-ro-guard.cjs').install(module, __filename);
/**
 * 机器件修改口（2026-11-28 主人令：所有修改都走生产口）。
 * —— 本件自身也经修改口落盘（dogfooding：改动作走生产口，产出即正确）。
 *
 * 产品件有写稿机→落刀机；机器件（scripts/regression/docs）此前靠 agent 用 Edit 手改、
 * 再补自证、再撞闸——那是"事后补票"，不是生产口。本件是机器件的**唯一修改口**：
 *   拿新内容 → 校验归属（拒产品件/稿）→ 落盘 → 当场用权威命令自证 → 当场记账 → 当场收口提交。
 * 产出那一刻就是对的：自证红就回滚落盘，不留残件；闸只看已落的凭据，不会拦。
 *
 * 用法：node scripts/lib/tenonrail-machine-edit.cjs --path=<机器件> --file=<新内容文件> [--why=<理由>]
 *   --dry-run 只校验+预览 diff，不落盘。用 --expect-source=<SHA-256|absent> 绑定候选的原件。
 */
const fs = require('fs');
const { createHash } = require('node:crypto');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

function norm(p) { return String(p || '').replace(/\\/g, '/'); }

// 与落刀使用同一份物理路径规则，避免先规范化再授权到另一件。
function ownFile(root,rel) {
  return require('./tenonrail-draft-anchor-scope.cjs').localTarget(root,rel);
}
function readSource(abs) {
  try { return fs.readFileSync(abs); }
  catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}
function sourceId(bytes) {
  return bytes === null ? 'absent' : createHash('sha256').update(bytes).digest('hex');
}
function sourceConflict(bytes, expected) {
  if (!expected || sourceId(bytes) === expected) return null;
  return { ok: false, code: 'source-changed', why: '目标原件身份已变，按现有内容重做候选；保留本次现场' };
}

// 单个脚本的在途记录保存在当前 Git 工作树自己的目录。记录先于改件落盘。
function transactionPath(root, rel) {
  const cp = require('node:child_process');
  const base = cp.execFileSync('git', ['rev-parse', '--absolute-git-dir'], {cwd:root, encoding:'utf8'}).trim();
  const key = process.platform === 'win32' ? rel.toLowerCase() : rel;
  return path.join(base, 'tenonrail-machine-edit', sourceId(Buffer.from(key)) + '.json');
}
function gitHead(root) {
  return require('node:child_process').execFileSync('git', ['rev-parse', 'HEAD'], {cwd:root, encoding:'utf8'}).trim();
}
function readRestoredCommit(root, rel, content) {
  return matchingCommit(root,rel,content,false)?.sha || '';
}
function matchingCommit(root,rel,content,missing) {
  const cp = require('node:child_process');
  const head = cp.spawnSync('git', ['rev-parse','--verify','HEAD'], {cwd:root,encoding:'utf8',windowsHide:true});
  if (head.status !== 0) return '';
  const sha = head.stdout.trim();
  const blob = cp.spawnSync('git', ['--no-replace-objects','cat-file','blob',sha+':'+rel], {cwd:root,windowsHide:true,maxBuffer:16*1024*1024});
  if (blob.status !== 0 || !blob.stdout.equals(Buffer.from(content))) return '';
  const status = cp.spawnSync('git',['--no-optional-locks','--literal-pathspecs','status','--porcelain=v1',
    '-z','--untracked-files=all','--ignored=matching','--',rel],{cwd:root,encoding:'utf8',windowsHide:true});
  if(status.status!==0 || status.stdout!==(missing?' D '+rel+'\0':'') || gitHead(root)!==sha)return;
  return {sha,source:blob.stdout.toString('utf8')};
}

function exclusiveRecord(file, row) {
  fs.mkdirSync(path.dirname(file), {recursive:true});
  const temp = file + '.' + require('node:crypto').randomUUID();
  try {
    fs.writeFileSync(temp, JSON.stringify(row), {flag:'wx', mode:0o600, flush:true});
    fs.linkSync(temp, file);
  } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
}
function readRecord(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
function recoverScript(root, rel, dryRun, cleanupOnly = false) {
  const file = transactionPath(root, rel);
  const row = readRecord(file);
  if (!row) return {ok:true, changed:false, why:'无在途记录'};
  if (row.rel !== rel || !Number.isInteger(row.pid) || !/^[a-f0-9-]{36}$/.test(row.id))
    throw Error('在途记录身份不可核对');
  const before = row.before === null ? null : Buffer.from(row.before, 'base64');
  if (sourceId(before) !== row.beforeId) throw Error('前像字节与记录不一致');
  let pid = row.pid;
  const claims = [];
  try {
    if (!dryRun) {
      while (claims.length < 32) {
        if (require('./tenonrail-deploy-state.cjs').pidMayBeAlive(pid)) throw Error('原写入或恢复进程仍在');
        const claim = file + '.' + row.id + '.' + pid;
        try { exclusiveRecord(claim, {pid:process.pid}); claims.push(claim); break; }
        catch (error) {
          if (error.code !== 'EEXIST') throw error;
          const owner = readRecord(claim);
          if (!owner || !Number.isSafeInteger(owner.pid) || owner.pid <= 0) throw Error('恢复进程身份不明');
          claims.push(claim); pid = owner.pid;
          if (claims.length === 32) throw Error('恢复认领未成功');
        }
      }
    }
    if (readRecord(file)?.id !== row.id) throw Error('在途身份已变');
    const abs = path.join(root, rel), now = sourceId(readSource(abs));
    const staged = require('./tenonrail-machine-ledger.cjs').stagedEntries(root);
    if (!staged || staged.length) throw Error('暂存面有变动或不可读');
    const head = gitHead(root);
    let completed = false;
    let originalUnchanged = false;
    if (head !== row.head) {
      const git = require('node:child_process');
      const status = git.execFileSync('git',['status','--porcelain','--',rel],{cwd:root,encoding:'utf8'});
      const tracked = git.spawnSync('git',['ls-files','--error-unmatch','--',rel],{cwd:root,encoding:'utf8'});
      if (status.trim() || tracked.status !== 0 ||
          git.spawnSync('git',['merge-base','--is-ancestor',row.head,head],{cwd:root}).status !== 0) {
        throw Error('提交已推进，保留后继现场');
      }
      completed = now === row.afterId;
      if (!completed && before !== null && now === row.beforeId) {
        const changed = git.execFileSync('git',['--literal-pathspecs','rev-list','-1',row.head+'..'+head,'--',rel],
          {cwd:root,encoding:'utf8'}).trim();
        originalUnchanged = !changed;
      }
      if (!completed && !originalUnchanged) throw Error('提交已推进，保留后继现场');
    } else if (now !== row.beforeId && now !== row.afterId) throw Error('工作区已有后继修改，保留原件');
    const needsRestore = !completed && now !== row.beforeId;
    if (cleanupOnly && needsRestore) throw Error('需要还原目标文件，请由中控点名恢复');
    if (dryRun) return {ok:true, changed:needsRestore, dryRun:true,
      why:completed?'已提交':originalUnchanged?'其他提交未改本件，前像已还原':'可恢复本次前像'};
    if (needsRestore) {
      if (sourceId(readSource(ownFile(root,rel))) !== row.afterId) throw Error('恢复前目标已变');
      if (before === null) fs.unlinkSync(abs);
      else fs.writeFileSync(abs, before, {flush:true});
    }
    if (!completed && sourceId(readSource(abs)) !== row.beforeId) throw Error('前像回读失败');
    if (!completed && !originalUnchanged && !cleanupOnly && before !== null) {
      const ledger = require('./tenonrail-machine-ledger.cjs');
      const saved = ledger.record(root,'apply',rel,{machine:'tenonrail-machine-edit',why:'write-rollback', reason:'中断后恢复已核实的前像'});
      if (saved?.hash !== ledger.hashOfFile(root,rel)) throw Error('前像的回写凭据未确认');
    }
    fs.unlinkSync(file);
    return {ok:true, changed:needsRestore, why:completed?'原目标已提交，结束在途记录':'已回读原始前像并结束在途记录'};
  } finally {
    // 只有实际认领成功的进程才释放自己的槽；别人的活动槽绝不清理。
    const last = claims.at(-1);
    if (last && readRecord(last)?.pid === process.pid) {
      if (!fs.existsSync(file)) { for (const c of claims.reverse()) if (fs.existsSync(c)) fs.unlinkSync(c); }
      else fs.unlinkSync(last);
    }
  }
}const {syntaxProblem, inspectSelfCheck, droppedRegisteredSuites, describeChange} = require('./tenonrail-edit-candidate.cjs');

const LESSONS = [
  '⑦ 补丁一律用文件写，不用内联 shell：shell 会吃掉管道符、与或符、@ 和反引号，JS 被悄悄改坏；文件写出来先 node --check。',
  '⑧ require 的相对路径按当前文件所在目录算：regression/local/x.cjs 引 scripts/lib/y.cjs 要 ../../scripts/lib/y.cjs，不是 ../lib/。',
  '⑨ 自检不许写进真账本或真台账：要写就写进自己建的临时目录并删掉。自检污染过的账，下游读到的就是坏数据。',
  '⑩ 自检里不要拿数量当质量（length === 15 之类）：加一个就红一次。断言必须包含什么，不写死总数。',
  '⑪ 两个量不同量纲就不要写成 a/b（observed 与 total 不是比例）；报数要说清它是什么。',
  '⑫ 补丁锚点先读原文再写，不靠记忆猜空白与换行；锚点命中数必须断言为 1，不是替换成功就算。',
  '⑬ 插入位置先想清楚在哪个作用域：插到函数外面，函数内的局部名就都不在作用域里了。',
  '⑭ 两次都失败时不要报结果相同——文件都没变当然相同；先看两次是不是真的都成功。',
  '⑮ H 无用防御：没人读取的校验和、为想象未来搭的兼容层一律不写；防御必须能导致拒绝、恢复或诊断，否则就是负担。',
  '⑯ T 任务打转：没有新信息就不要把读过、测过、审过的再来一遍；同样的失败重试第二次之前，先说清这次有什么不同。',
  '⑰ 补丁锚点必须是【字面】且命中数精确等于声明值：写成“命中了至少 N 处”就会漏掉关键行（12-08 改权限脚本时漏了 L8，把脚本改成半坏）。',
  '⑱ 打完补丁必须跑【行为探针】，而且探针要在【打之前】不通过：打之前就通过的探针没有区分力，等于没验（12-08 Apply 返回 0 却一项没加）。',
  '⑲ PowerShell 里 `$x=if(){@(...)}else{@()}` 在 else 分支产出 $null，`$null+\u0027a\u0027` 变成字符串拼接：数组一律显式 `$x=@()` 再赋值。',
];

/** Git 脏集（scripts/ 与 regression/ 下的相对路径）。给自检副作用哨兵用。 */
function dirtyTracked(root) {
  try {
    const r = require('node:child_process').spawnSync('git',
      ['--literal-pathspecs', 'status', '--porcelain=v1', '--untracked-files=all', '--', 'scripts', 'regression'],
      { cwd: root, env: Object.assign({}, process.env, { GIT_OPTIONAL_LOCKS: '0' }), encoding: 'utf8', windowsHide: true });
    if (r.status !== 0) return [];
    return String(r.stdout || '').split(/\r?\n/).filter(Boolean).map(function (l) { return l.slice(3).trim(); });
  } catch (e) { return []; }
}
function writeGuide() {
  let guide;
  try { guide = require('./tenonrail-draft-guide.cjs').thinkFirstGuide(); }
  catch (error) { guide = ['开工前：先从产生端想清楚正确产出长什么样，闸只兜万一。']; }
  try { guide = guide.concat(require('./tenonrail-change-mold.cjs').TRAPS['机器件改动'] || []); }
  catch (error) { /* 模具读不到不挡灌输 */ }
  /* 2026-12-03 主人令：改机器件常常就是修红——把'从根上防红'并入开工前正路，
     不再只在修红器 --ack 收单时说（那时代码早改完）。这是思考起点，不是检查答案。 */
  try { guide = guide.concat(require('./tenonrail-red-rootcause-guide.cjs').lines()); }
  catch (error) { /* 灌输不挡主流程 */ }
  /* 2026-12-03 主人最高令：第一念即路径——必须排在所有清单最前面，
     让"改件=用直写口"成为第一个念头，不是列完手段再选。 */
  try { guide = require('./tenonrail-first-thought-guide.cjs').prepend(guide, 'machine'); }
  catch (error) { /* 灌输不挡主流程 */ }
  /* 2026-12-08：把真实踩过的低级错误写成开工前清单——每条都对应一次真实返工，不是假想。 */
  guide = guide.concat(LESSONS);
  return guide;
}

function summarizeBrush(brush) {
  if (!brush) return null;
  if (brush.why) return {status:'unverified',why:brush.why};
  const {scanned,ran,remaining,reran}=brush;
  if (![scanned,ran,remaining,reran].every(Number.isSafeInteger) || scanned<1 || reran<0 ||
      ran!==scanned+reran || remaining<0 || remaining>scanned)
    return {status:'unverified',why:'影响复验计数不完整'};
  return {status:remaining ? 'red' : 'clear',scanned,ran,remaining,notes:brush.notes || [],
    ...(brush.attempts?.length ? {attempts:brush.attempts} : {})};
}

// 提交一旦产生不能回滚。CLI、库调用、收工账和中控共用同一个完工判断。
function finishEdit(r,options={},check) {
  if (!r.ok || !r.changed || options.dryRun || options.selfTest) return r;
  // 还原前像、清理未跟踪件不应产生新提交。真正的写入必须有本次提交凭据。
  if (!r.seal && (options.recover || r.restoredHead || r.cleaned)) return r;
  if (r.seal?.ok !== true || r.seal.skipped || !/^[a-f0-9]{7,40}$/.test(r.seal.sha || ''))
    return {...r,ok:false,code:'seal-unverified',why:'发生实际改动但没有有效入库回执'};
  // 判据刷内层只交件，完整复验由调用它的外层执行，不能递归。
  if (options.skipBrush) return {...r,committed:true,impactDelegated:true};
  const brush=r.brush || verifyImpact(options,r.files);
  const proof=summarizeBrush(brush);
  const saved={...r,committed:true,brush};
  if (proof?.status==='red') return {...saved,ok:false,code:'impact-red',
    why:'已入库 '+r.seal.sha+'，影响复验仍红 '+proof.remaining+' 处 '+(brush.recheckSuites || []).join('、')
      +(proof.attempts?.some(a=>a.kind==='broken'||a.kind==='missing')
        ? '。'+proof.notes.filter(note=>note.includes('[unverified]')).join('、') : '')};
  if (proof?.status!=='clear') return {...saved,ok:false,code:'impact-unverified',
    why:'已入库 '+r.seal.sha+'，影响复验缺证 '+(proof?.why || '')};
  if (check) {
    try {
      const sr=check();
      if (!sr?.ok) throw Error(sr?.fails?.map(f=>f.part+' '+(f.why || f.code)).join('、') || '无自证回执');
    } catch (error) {
      return {...saved,ok:false,code:'selfcheck-failed',why:'已入库 '+r.seal.sha+'，自证未通过 '+error.message};
    }
  }
  return saved;
}
function editExit(result) { return result.ok ? 0 : result.code==='impact-red' ? 3 : 1; }

function verifyImpact(options, changed) {
  if (options.skipBrush || options.selfTest) return null;
  try { return require('../tenonrail-suite-brush.cjs').brushAfter({ after: '直写者', base: 'HEAD~1', changed }); }
  catch (error) { return { scanned: 0, brushed: 0, remaining: 0, why: error.message }; }
}

/* 失败时只恢复这一件的文件与由本次入库留下的暂存内容。 */
/** 撞锁时回滚也要能重试：别人持 index.lock 时 git reset 会失败，
 *  失败就会留下「索引有、盘上没有」的半应用态，下一次写入直接 unsealed-candidate。
 *  有界重试（5 × 200ms），仍失败就如实报，不假装清干净。 */
function resetWithRetry(root, rel, tries) {
  const { execFileSync } = require("child_process");
  const n = tries || 5;
  let last = "";
  for (let i = 0; i < n; i += 1) {
    try {
      execFileSync("git", ["reset", "-q", "HEAD", "--", rel], { cwd: root, stdio: "ignore" });
      return { ok: true, tries: i + 1 };
    } catch (e) {
      last = String((e && e.message) || e);
      const until = Date.now() + 200;
      while (Date.now() < until) { /* 有界等待，不用定时器 */ }
    }
  }
  return { ok: false, tries: n, why: last };
}

function rollbackWrite(root, rel, abs, before, submitted) {
  const ledger = require('./tenonrail-machine-ledger.cjs');
  try {
    if (fs.readFileSync(ownFile(root,rel), 'utf8') !== submitted) return '工作区已变，保留现场';
    if (before === null) fs.unlinkSync(abs);
    else fs.writeFileSync(abs, before, 'utf8');

    const pendingHash = ledger.hashOfText(submitted.replace(/\r\n/g, '\n'));
    const staged = ledger.stagedEntries(root);
    if (!staged) return '文件已恢复，暂存面无法核对';
    if (staged.some(function (entry) { return entry.path === rel; })
        && ledger.hashOfIndex(root, rel, { lf: true }) === pendingHash) {
      const rs = resetWithRetry(root, rel);
      if (!rs.ok) {
        return '已恢复原文件，但索引仍留有本次暂存（锁被占 ' + rs.tries + ' 次重试未果）：' + String(rs.why || '').slice(0, 80);
      }
    }
    if (before !== null) ledger.record(root, 'apply', rel, { machine: 'tenonrail-machine-edit', why: 'write-rollback' });
    return '已恢复原文件';
  } catch (e) {
    return '恢复未完成：' + String(e && e.message || e);
  }
}

function updateSuiteRail(root, rels, testAdapter, journal) {
  // Existing suite edits may change the rail's static read fallback.
  const injected = !!(testAdapter && testAdapter.rail && typeof testAdapter.writeIfChanged === 'function');
  if ((!injected && path.resolve(root) !== ROOT)
      || ![].concat(rels).some(rel=>/^(regression\/local\/[^/]+\.cjs|regression\/suite-labels\.json)$/.test(rel))) return null;
  // 发布仓首次接管前、全部取消后没有产品根。保留现有三轨表，不能凭空推断产品读面。
  // 显式目标、默认项目及非空接管均走原派生流程，登记损坏照常报错。
  const registry = injected ? testAdapter.registry : require('./tenonrail-project-config.cjs').registry();
  const env = injected ? (testAdapter.env || {}) : process.env;
  if (registry && !env.TENONRAIL_PROJECT && !env.TENONRAIL_PROJECT_HOME && !registry.defaultProject
      && registry.projects.every(entry => entry?.takenOver === false)) return null;
  const rail = injected ? testAdapter.rail : require('../tenonrail-ship-rail.cjs');
  const abs = path.join(root, rail.OUT_REL);
  const before = fs.readFileSync(abs, 'utf8');
  const resumed=journal?.linked(rail.OUT_REL,abs);
  const plan = rail.writePlan(JSON.parse(before));
  if (resumed && plan.changed) throw Error('中断后派生表重新计算不一致，保留现场');
  if (!plan.changed) return resumed || null;
  const diff = require('node:child_process').spawnSync('git', ['status', '--porcelain', '--', rail.OUT_REL],
    { cwd: root, encoding: 'utf8' });
  if (diff.status !== 0 || diff.stdout.trim() || fs.readFileSync(abs, 'utf8') !== before) {
    throw new Error('三轨表已有他窗改动，源稿和派生表均保留原件');
  }
  journal?.link(rail.OUT_REL,before,JSON.stringify(plan.payload,null,2)+'\n');
  if (injected) testAdapter.writeIfChanged(rail.OUT_REL, plan.payload);
  else require('./tenonrail-derived-pen.cjs').writeIfChanged(rail.OUT_REL, plan.payload);
  return { rel: rail.OUT_REL, abs, before, submitted: JSON.stringify(plan.payload, null, 2) + '\n' };
}

/* commit --only 的钩子拿到的是临时索引。直写时先请原登记器产出，
   只将实际改过的登记文件交给同一轮自证、点名和有条件回滚。 */
function linkRegistrations(root, file, linked, afterCommit) {
  const registry = require('./tenonrail-part-registry.cjs');
  if (path.resolve(root) !== ROOT || !registry.scriptEntry(file)) return;
  const parts = require('./tenonrail-part-auto-register.cjs');
  const tools = require('./tenonrail-tool-register.cjs');
  const ledger = require('./tenonrail-machine-ledger.cjs');
  const plans = [];
  const partsPlan = parts.apply([file], {dryRun:true});
  if (!partsPlan.ok) {
    // 老内件有且仅有一个顶层调用方时，沿用登记处的正式归属判断。
    const internal = !partsPlan.failed.some(item=>/登记冲突/.test(item.why)) &&
      registry.check().internal.some(item=>item.file===file);
    if (!internal) throw Error(partsPlan.failed[0]?.why || '零件登记预演失败');
  }
  if (partsPlan.done.length) plans.push({
    producer:'tenonrail-part-registry', files:['regression/manifests/arch-parts.json','docs/鲁班锁技术手册.md']
  });
  if (!file.startsWith('scripts/lib/') && tools.apply([file], {dryRun:true}).done.length) plans.push({
    producer:'tenonrail-derived-pen', files:['regression/manifests/tenonrail-tools.json']
  });
  if (!plans.length) return;
  const names = plans.flatMap(plan=>plan.files);
  const originals = new Map(names.map(rel=>{
    const abs = path.join(root,rel);
    if (!fs.lstatSync(abs).isFile() || path.relative(root,fs.realpathSync.native(abs)) !== path.normalize(rel))
      throw Error('登记原件路径不符：'+rel);
    const before = fs.readFileSync(abs,'utf8');
    if (rel.endsWith('.json')) {
      const register=JSON.parse(before);
      if (rel.endsWith('/arch-parts.json') ? !Array.isArray(register.parts) : !register.tools)
        throw Error('登记原件结构不符：'+rel);
    }
    return [rel,{rel,abs,before}];
  }));
  const git = (...args)=>require('node:child_process').execFileSync('git',['--literal-pathspecs',...args],{cwd:root,encoding:'utf8',windowsHide:true});
  git('ls-files','--error-unmatch','--',...names);
  if (git('status','--porcelain=v1','-z','--',...names)) throw Error('登记文件已有改动，保留现场：'+names.join('、'));
  for (const plan of plans) {
    const rows = plan.files.map(rel=>originals.get(rel));
    if (rows.some(row=>fs.readFileSync(row.abs,'utf8')!==row.before)) throw Error('登记原件已变');
    // 工具册在钩子里会按调用点重生成。直接通过本次中控派发生成终稿，不能只写占位行。
    const derived = plan.producer==='tenonrail-derived-pen';
    const result = derived ? require('./tenonrail-derived-pen.cjs').syncStaged(plan.files) : parts.apply([file], {afterCommit});
    if (!result.ok || !(derived ? result.synced : result.done).length)
      throw Error(result.failed?.[0]?.why || result.why || '登记结果与预览不符：'+file);
    const writes = ledger.readLedger(root);
    for (const row of rows) {
      const submitted = fs.readFileSync(row.abs,'utf8');
      if (submitted===row.before) continue;
      const saved=writes.findLast(r=>r.path===row.rel && r.action==='apply' && r.machine===plan.producer);
      if (saved?.hash!==ledger.hashOfText(submitted)) throw Error('登记写后凭据不符，保留现场：'+row.rel);
      linked.push({...row,submitted});
    }
  }
}

function machineEditChangeSet(rel, linked) {
  const files = [rel];
  if (linked && linked.rel && files.indexOf(linked.rel) < 0) files.push(linked.rel);
  return files;
}

/**
 * 修改机器件：唯一写入点 + 当场自证 + 当场收口。
 * @param {object} input { path, content, why?, dryRun?, root? }
 * @returns {{ok:boolean, code?:string, why?:string, changed?:boolean, diff?:string, seal?:object}}
 */
function registerTrackedSuite(root,rel,expected,dryRun,io={}) {
  if (!/^regression\/local\/[\w.-]+\.cjs$/.test(rel) || !/^[a-f0-9]{64}$/.test(expected)) {
    return {ok:false,code:'suite-register-scope',why:'登记只接收点名且带原件 SHA-256 的本地套件'};
  }
  const source = readSource(path.join(root,rel));
  if (!source || sourceId(source)!==expected || !readRestoredCommit(root,rel,source.toString('utf8'))) {
    return {ok:false,code:'source-changed',why:'登记必须以现有 Git 提交中的同字节套件为原件'};
  }
  const book = require('./tenonrail-suite-count-lib.cjs');
  const subset = book.readSub(root);
  const run = fs.readFileSync(path.join(root,'regression/run.cjs'),'utf8');
  const load = "require('./local/"+path.basename(rel)+"')";
  if (subset.incloud.includes(rel) && run.includes(load)) return {ok:true,changed:false,why:'套件已在上云清单和运行入口'};
  const paths = book.pathsOf(subset);
  if (paths.localOnly.includes(rel)) return {ok:false,code:'suite-register-scope',why:'沿用已登记的只在本地运行类型'};
  book.assertRegisteredSuites(root,subset);
  if (dryRun) return {ok:true,changed:true,dryRun:true,why:'套件登记将交给 tenonrail-suite-count：'+rel};
  const staged = require('./tenonrail-machine-ledger.cjs').stagedEntries(root);
  if (!staged || staged.length) return {ok:false,code:'index-busy',why:'暂存面非空，等当前点名提交结束'};
  const spawn = io.spawn || require('node:child_process').spawnSync;
  const result = spawn(process.execPath,['scripts/tenonrail-suite-count.cjs','--add',rel],{
    cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:8*1024*1024,
    env:{...process.env,TENONRAIL_REGISTRY_SYNC_INNER:'1'},
  });
  const output = String(result.stdout || '')+'\n'+String(result.stderr || '');
  if (result.status !== 0) return {ok:false,code:'suite-registration',why:output.trim().slice(-1700)};
  const sha = /\[suite-count\] \[入库\] ([a-f0-9]{7,40})/.exec(output)?.[1];
  if (!sha || !book.readSub(root).incloud.includes(rel) ||
      !fs.readFileSync(path.join(root,'regression/run.cjs'),'utf8').includes(load)) {
    return {ok:false,code:'suite-registration-proof',why:'套件登记缺 Git 提交或运行入口回执'};
  }
  return {ok:true,changed:true,files:[rel,'regression/run.cjs',book.SUB_REL],
    seal:{ok:true,sha},why:'套件登记产出端已入库：'+rel+' @ '+sha};
}

// 写前只问归属。普通件在已跟踪和未跟踪两种分桶下都可入库时，无须启动 Git。
// 桶有分歧（发布记录、兼容联接等）仍按实况判断。提交时独立复核暂存面、原件和入库桶。
function eligibleForEdit(paths, bucket = require('./tenonrail-seal-bucket.cjs')) {
  const productJunctions = bucket.productJunctions(bucket.ROOT);
  const automatic = (p, ctx) => bucket.bucketMeta(bucket.classifyPath(p, ctx).bucket).autoApply;
  const stable = paths.every(p => automatic(p, {productJunctions})
    && automatic(p, {productJunctions, untrackedSet: {[p]:true}}));
  return stable || bucket.validateExplicitPaths(paths).ok;
}

function recordApply(root, rel) {
  let targetId = '';
  try { targetId = require('./tenonrail-target-task.cjs').current()?.id || ''; }
  catch { /* 目标账缺失时仍记本次写入 */ }
  require('./tenonrail-machine-ledger.cjs').record(root, 'apply', rel,
    { machine:'tenonrail-machine-edit', why:'tenonrail-machine-edit', targetId });
}

/** 标准化：直写者「能不能写」的单一闸（写权限 IR）。
 * 原先三组检查（文件类型 / 发版期 / 任务单）散在 machineEdit 内联，各写各的；
 * 收拢成一个 canWrite(rel, o, root)，返回 {ok:true} 或 {ok:false, code, why}。 */
function canWrite(rel, o, root) {
  /* ① 归属校验：只收灰区机器件（scripts/regression/docs），拒产品件与 docs/wip 脏稿。 */
  const owner = require('./tenonrail-edit-guard.cjs').whoOwns(rel).owner;
  const allowed = require('./tenonrail-edit-tail.cjs').filterTailPaths([rel], true);
  /* 2026-12-06 主人令：机器册（regression/manifests/*.json）直写口可直接写——
     账本没有独立写工具时，"owner 直接写"就是正路；--manifest 显式开启，不默认放开。 */
  const isManifestPath = /^regression\/manifests\/[^/]+\.json$/.test(rel);
  let generated;
  if (o.domainRepair) {
    if (owner!=='ledger' || pickMode(o)!=='write' || o.manifest || o.content || o.file
      || !/^regression\/domains\/[a-z][a-z0-9-]*\/deps\.json$/.test(rel))
      return {ok:false,code:'domain-repair-scope',why:'依赖声明仅接受原轮生成，不接收外部正文或其他模式'};
    try {
      generated=require('../tenonrail-domain-deps.cjs').releaseOutput(root,rel,o.domainRepair,o.expectSource);
    } catch (error) {
      return {ok:false,code:'domain-repair-proof',why:error.message};
    }
  }
  const ownerOk = owner === 'machine' || owner === 'suite' || (!!o.manifest && isManifestPath) || !!generated;
  if (!allowed.length || !ownerOk || !eligibleForEdit(allowed)) {
    return { ok: false, code: 'not-machine-file',
      why: '拒改：' + (rel || '(空)') + ' 不是可改的机器件（产品件走写稿机→落刀机；docs/wip 稿走写稿机）' };
  }
  /* ② 发版期拒改机器件（快照冻结，改件只污染工作树）。 */
  if (!o.dryRun) {
    const wg = require('./tenonrail-release-write-guard.cjs').check(!!o.duringReleaseRepair, { root });
    if (wg.blocked) return { ok: false, code: 'release-running', why: wg.why };
  }
  /* ③ 任务单未全绿拒改（先做完清单再动机器件）；dryRun 与自测不拦。 */
  if (!o.dryRun && !o.selfTest) {
    try {
      const sheet = require('./tenonrail-task-sheet.cjs');
      const act = sheet.activeForProject(root);
      if (act) {
        return { ok: false, code: 'task-sheet-open',
          why: '拒改：任务单 ' + act.taskId + ' 未全绿（' + act.done + '/' + act.total + '）— ' + act.next + '。做完清单再动机器件。' };
      }
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND' || fs.existsSync(path.join(__dirname, 'tenonrail-task-sheet.cjs'))) {
        return { ok: false, code: 'task-sheet-unreadable', why: '任务单无法核验：' + error.message };
      }
    }
  }
  return generated ? {ok:true,generated} : {ok:true};
}

/* 2026-12-06 主人令：直写者的模式登记表。
   四个模式的处理体体量差异极大（register/recover 各两行，delete 约 50 行，write 约 150 行），
   硬塞进同一张 handler 表会制造假统一。正解：只把「入参→模式」这一层收成表（注册表维度成立），
   处理体各自保留为独立段落。新增模式先登记，再写处理体。 */
const MODE_TABLE = [
  { id: 'register', test: function (o) { return !!o.registerSuite; } },
  { id: 'recover', test: function (o) { return !!o.recover; } },
  { id: 'delete', test: function (o) { return !!o.delete; } },
  { id: 'write', test: function () { return true; } },
];
function pickMode(o) {
  for (var i = 0; i < MODE_TABLE.length; i += 1) if (MODE_TABLE[i].test(o)) return MODE_TABLE[i].id;
  return 'write';
}

/**
 * 批量修改机器件（2026-12-09 主人令：迁移这类 N 件同源改写，不许一件一提交）。
 *
 * 为什么：单件口每次落盘都走一次收口提交，而提交的判据面要跑 5 把套件（约 30–60s）。
 * 494 件 ⇒ 约 6 小时，真正写盘只要毫秒。批量口把「N 次提交」压成「1 次提交」。
 *
 * 边界（不放水）：
 *   - 只受理 regression/ 与 docs/（scripts/ 有在途记录语义，仍走单件口）；
 *   - 暂存面必须空；原件已变则拒；
 *   - 写盘失败 / 收口失败且未出提交 → 全部回滚原字节；
 *   - 逐件自证由调用方负责（返回 verify:'caller'），修改口只保证写盘/记账/一次提交。
 */
function unchangedHead(root,base) {
  try { return gitHead(root)===base; } catch { return false; }
}
function matchesBatch(root,written,linked) {
  const matches=(rel,content)=>readSource(ownFile(root,rel))?.equals(Buffer.from(content));
  try { return written.every(p=>matches(p.rel,p.content)) && (!linked || matches(linked.rel,linked.submitted)); }
  catch { return false; }
}
function machineEditBatch(input) {
  return applyBatch(input,ROOT,opts=>require('./tenonrail-edit-tail.cjs').sealGrayEdit(opts));
}

const batchJournal=require('./tenonrail-batch-journal.cjs');
// 两个入口都按改前登记检查。批量先读齐原件，重入时沿用在途前像，不让同批改册掩盖漏项。
function runnerProblem(root,rel,before,content,items=[]) {
  const name=p=>process.platform==='win32'?p.toLowerCase():p;
  if (name(rel)!=='regression/run.cjs' || before===null) return;
  try {
    const file='regression/ci-subset.json';
    const entry=items.find(p=>name(p.rel)===file);
    const raw=entry?entry.before:readSource(ownFile(root,file));
    if (raw===null) throw Error('缺改前登记册');
    const missing=droppedRegisteredSuites(before.toString(),content,JSON.parse(raw.toString('utf8')));
    if (missing.length)
      return {ok:false,code:'suite-registry-lost',why:'候选跑器删除仍在册的套件：'+missing.join('、')};
  } catch (error) {
    return {ok:false,code:'suite-registry-unreadable',why:'套件登记不可核对：'+error.message};
  }
}
function planBatch(o,root) {
  const items = Array.isArray(o.items) ? o.items : [];
  if (!items.length) return { ok: false, code: 'batch-empty', why: '批量至少一件' };
  let prior;
  try { prior=batchJournal.pending(root,items.map(it=>norm(it.path))); }
  catch (error) {return {ok:false,code:'batch-pending',why:error.message};}
  const plan0 = [], keys=new Set(), sources=[];
  for (const it of items) {
    const rel = norm(it.path);
    const key=process.platform==='win32'?rel.toLowerCase():rel;
    if (keys.has(key)) return {ok:false,code:'batch-duplicate',why:'同一目标不得重复提交'};
    keys.add(key);
    if (rel!==path.posix.normalize(rel) || /^regression\/domains\/[^/]+\/deps\.json$/i.test(rel))
      return {ok:false,code:'batch-scope',why:'批量改件拒绝非规范路径和生成器专属的域依赖声明'};
    if (!/^(?:regression|docs)\//.test(rel)) {
      return { ok: false, code: 'batch-scope', why: '批量只受理 regression/ 与 docs/（scripts/ 走单件口保留在途记录）：' + rel };
    }
    if (typeof it.content!=='string' || !it.content.trim()) return {ok:false,code:'empty-content',path:rel,why:'批量改件不落空壳'};
    let abs,before,placed;
    try {
      abs=ownFile(root,rel);
      ({before,placed}=batchJournal.source(prior,rel,readSource(abs),it.content));
    } catch (error) {return {ok:false,code:prior?'batch-pending':'batch-scope',why:error.message};}
    if (Object.hasOwn(it,'expectSource')) {
      if (!/^(?:absent|[a-f0-9]{64})$/.test(it.expectSource || ''))
        return {ok:false,code:'source-invalid',why:'批量前像须为完整 SHA256 或 absent'};
      const mismatch=sourceConflict(before,it.expectSource);
      if (mismatch) return {...mismatch,path:rel};
    }
    sources.push({path:rel,expectSource:sourceId(before)});
    const content = it.content;
    if (before !== null && before.toString('utf8') === content) continue;
    const problem = syntaxProblem(rel, content);
    if (problem) return problem;
    plan0.push({rel,abs,before,content,placed,existed:before!==null});
  }
  if (prior && !batchJournal.matches(root,o,plan0,prior))
    return {ok:false,code:'batch-pending',why:'原批次、项目或候选集合不符，保留现场'};
  for (const p of plan0) {
    const loss=runnerProblem(root,p.rel,p.before,p.content,plan0);
    if (loss) return {...loss,path:p.rel};
  }
  return {ok:true,plan0,prior,sources};
}
function applyBatch(o={},targetRoot,sealAt) {
  const root=o.root || ROOT;
  const plan=planBatch(o,root);
  if (!plan.ok) return plan;
  const {plan0,prior,sources}=plan;
  if (o.dryRun) return {ok:true,dryRun:true,changed:!!plan0.length,files:plan0.map(p=>p.rel),sources,pending:prior?.row.id};
  if (!plan0.length) return { ok: true, changed: false, files: [], verify: 'caller' };
  if (path.resolve(root)!==targetRoot) return {ok:false,code:'batch-root',why:'批量写入和提交必须属于同一工作树'};

  const ledger = require('./tenonrail-machine-ledger.cjs');
  const staged = ledger.stagedEntries(root);
  if (!staged || staged.length) return { ok: false, code: 'index-busy', why: '暂存面非空，等当前提交结束' };

  let tx,result;
  try {
    tx=batchJournal.open(root,o,plan0,prior,gitHead(root),exclusiveRecord);
    const raw=writeBatch(o,root,plan0,tx,sealAt,ledger);
    result=finishEdit(prior?{...raw,recovered:tx.id}:raw,o);
  } catch (error) {
    result={ok:false,code:'batch-pending',why:'批量现场保留，请按原批重入。'+error.message};
  }
  if (!tx) return result;
  try {
    const restored=!result.committed && !['batch-pending','batch-unverified'].includes(result.code) &&
      plan0.every(p=>sourceId(readSource(ownFile(root,p.rel)))===sourceId(p.before));
    tx.close(result.committed || restored);
  } catch (error) {
    return {...result,ok:false,code:'batch-cleanup',why:(result.why || '')+' 结束批量记录失败。'+error.message};
  }
  return result;
}

function writeBatch(o,root,plan0,tx,sealAt,ledger) {
  const {id:batchId,base}=tx;
  const files=plan0.map(p=>p.rel);
  if (!unchangedHead(root,base)) {
    const rail=tx.existingLink(root);
    if (rail) files.push(rail.rel);
    const actual=require('./tenonrail-machine-commit.cjs').readBatchCommit(root,base,batchId,files);
    if (actual.state!=='committed' || !matchesBatch(root,plan0,rail))
      return {ok:false,code:'batch-unverified',why:'改前提交已变化，未确认原批，保留现场'};
    if (!tx.receipt(actual.sha)) return {ok:false,changed:true,committed:true,files,sha:actual.sha,
      code:'seal-unverified',why:'已确认原批提交，缺收口回执，未重复落盘或补签'};
    return {ok:true,changed:true,files,sha:actual.sha,seal:{ok:true,sha:actual.sha,source:'batch-receipt'},verify:'caller'};
  }
  const written = [];
  try {
    for (const p of plan0) {
      if (p.placed) {
        if (!matchesBatch(root,[p])) throw Error('恢复时已写目标又有变化 '+p.rel);
        written.push(p);
        recordApply(root,p.rel);
        continue;
      }
      if (!p.existed) fs.mkdirSync(path.dirname(p.abs), { recursive: true });
      // 一批中第二件也可能在第一件落盘期间被改。每件换入前复核初读字节。
      if (sourceConflict(readSource(ownFile(root,p.rel)),sourceId(p.before))) throw Error('批量前像已变 '+p.rel);
      tx.writing(p);
      ledger.replaceTrackedText(p.abs,p.before===null?null:p.before.toString('utf8'),p.content);
      written.push(p);
      recordApply(root, p.rel);
    }
  } catch (eW) {
    if (!unchangedHead(root,base)) return {ok:false,code:'batch-unverified',why:'写入中断且提交状态已变或不可读，保留现场'};
    const restored=written.map(p=>rollbackWrite(root,p.rel,p.abs,p.before,p.content));
    return {ok:false,code:'write-fail',why:'批量落盘失败：'+String(eW?.message || eW)+' '+restored.join('，')};
  }

  return sealBatch(o,root,written,files,tx,sealAt);
}

function sealBatch(o,root,written,files,tx,sealAt) {
  const {id:batchId,base}=tx;
  let seal, linked;
  const undoBatch = () => {
    const notes=[];
    for (const p of written) notes.push(rollbackWrite(root,p.rel,p.abs,p.before,p.content));
    if (linked) notes.push(rollbackWrite(root,linked.rel,linked.abs,linked.before,linked.submitted));
    return [...new Set(notes)].join('，');
  };
  try {
    // 所有套件写完才推导一次，原件、轨道表同笔收口，未提交时一并还原。
    linked=updateSuiteRail(root,files,null,tx);
    if (linked) files.push(linked.rel);
    if (!unchangedHead(root,base) || !matchesBatch(root,written,linked))
      throw Error('提交前批量目标或版本发生变化');
    seal = sealAt({
      files,
      allowMachineDocs: true,
      source: 'machine-edit:batch:' + String(o.why || '').slice(0, 80),
      message: '机器件批量修改口（' + written.length + ' 件）：' + String(o.why || '').slice(0, 60)
        + '\n\nTenonRail-Batch: '+batchId,
      /* 2026-12-10 主人令（先迁移再修）：批量口的「逐件自证由调用方负责」本来就有 requireVerify
         开关，但没透传 ⇒ 红件一定卡在 verify。透传后，调用方必须自己证明**红进红出**
         （迁移前就红、迁移后仍红），绿的变红仍然要拒。 */
      requireVerify: o.requireVerify === false ? false : undefined,
    });
  } catch (eS) {
    seal={ok:false,code:'seal-error',why:'收口抛错：'+String(eS?.message || eS)};
  }
  const actual=require('./tenonrail-machine-commit.cjs').readBatchCommit(root,base,batchId,files);
  if (actual.state==='unknown') return {ok:false,code:'batch-unverified',files,
    why:'无法确认本批提交，保留现场，禁止按未提交重写。'+actual.why};
  if (actual.state==='unchanged') {
    if (!seal || seal.ok || seal.sha) seal={...seal,ok:false,sha:'',code:'seal-unverified',why:'未产生本批提交'};
    const restoration=undoBatch();
    /* 把红件名单交回调用方：批量编排器据此剔红重提，而不是整批作废重来。 */
    const bad = Array.isArray(seal.fails) ? seal.fails.map(function (s) {
      return String(s).split(/[：:]/)[0].trim();
    }).filter(function (s) { return /^regression\//.test(s); }) : [];
    return { ok: false, code: seal.code || 'seal-fail', why: (seal.why || '收口红')+'，'+restoration, seal: seal, fails: bad };
  }
  if (!seal?.ok || seal.skipped || !/^[0-9a-f]{7,40}$/.test(seal.sha || '') ||
      !actual.sha.startsWith(seal.sha) || !matchesBatch(root,written,linked)) {
    const why='本批已入库，收口未验，保留提交及现场。'+(seal?.why || '回执或原件不符');
    return {ok:false,changed:true,committed:true,code:seal?.code || 'seal-unverified',why,sha:actual.sha,
      files,seal:{...seal,ok:false,sha:actual.sha}};
  }
  tx.sealed(actual.sha);
  return {
    ok: true,
    changed: true,
    files,
    sha: seal.sha || '',
    seal: seal,
    verify: 'caller',
  };
}

function machineEdit(input={}) {
  const timings = {};
  const start = performance.now();
  let last = start;
  function mark(stage) {
    const now = performance.now();
    timings[stage] = Math.round(now - last);
    last = now;
  }
  const result = applyEdit(input || {}, mark, start);
  const check = input?.reportSelfCheck && !input.delete ? () => {
    const startCheck = performance.now();
    try { return require('./tenonrail-selfcheck-runner.cjs')
      .runAndReport([input.path], {source:'machine-edit-tail', commit:result.seal.sha}); }
    finally { timings.postcheckMs = Math.round(performance.now()-startCheck); }
  } : null;
  const finished = finishEdit(result,input || {},check);
  return {...finished, timings: {...timings, ...result.seal?.timings,
    totalMs:Math.round(performance.now()-start)}};
}

function applyEdit(o, mark, started) {
  // 施工与收口不能被外部环境关闭。只允许显式预览免写。
  const root = o.root || ROOT;
  delete process.env.TENONRAIL_EDIT_TAIL_OFF;
  delete process.env.TENONRAIL_NO_MACHINE_COMMIT;
  process.env.TENONRAIL_EDIT_GUARD = 'enforce';
  const requested = norm(o.path);
  const rel = requested ? path.posix.normalize(requested) : '';
  if(requested!==rel)return {ok:false,code:'target-scope',why:'目标必须使用原始规范路径'};
  const expected = String(o.expectSource || '').toLowerCase();
  if (expected && !/^(?:absent|[a-f0-9]{64})$/.test(expected)) {
    return { ok: false, code: 'source-identity', why: '--expect-source= 需要原文件的 SHA-256 或 absent' };
  }
  const thinkingGuide = writeGuide();
  const perm = canWrite(rel, o, root);
  if (!perm.ok) return perm;
  const content = perm.generated ?? o.content;
  let abs;
  try { abs=ownFile(root,rel); }
  catch (error) {return {ok:false,code:'target-scope',why:error.message};}

  const mode = pickMode(o);
  if (mode === 'register') {
    if (o.recover || o.delete || content) return {ok:false,code:'suite-register-scope',why:'登记只交接已有套件'};
    try { return registerTrackedSuite(root,rel,expected,o.dryRun); }
    catch (error) { return {ok:false,code:'suite-registration',why:error.message}; }
  }

  if (mode === 'recover') {
    if (o.delete || !rel.startsWith('scripts/')) return {ok:false,code:'recovery-scope',why:'恢复仅受理有在途记录的单一脚本'};
    try { return recoverScript(root, rel, o.dryRun); }
    catch (error) { return {ok:false,code:'recovery-pending',why:error.message}; }
  }
  if (mode === 'delete') return retireFile(o, root, rel, abs, expected, thinkingGuide);
  const ctx = {o, root, rel, abs, expected, content, thinkingGuide, mark, started};
  const prepared = prepareCandidate(ctx);
  mark('prepareMs');
  if (o.dryRun) {
    const received=typeof content==='string'?sourceId(Buffer.from(content)):null;
    const reply={...prepared,received};
    if (/^[a-f0-9]{64}$/.test(o.firstObservation || '') && prepared.ok && prepared.changed && received)
      reply.observation=sourceId(JSON.stringify([o.firstObservation,rel,expected,received]));
    return reply;
  }
  if (!prepared.ready) return prepared;
  return writeCandidate(ctx, prepared);
}

function retireFile(o, root, rel, abs, expected, thinkingGuide) {
  const tail = require('./tenonrail-edit-tail.cjs');
  let bytes, fileMode;
  try {
    const current = fs.lstatSync(abs);
    if (!current.isFile()) return { ok: false, code: 'delete-type', why: '删件须是普通文件' };
    fileMode = current.mode & 0o777;
    bytes = fs.readFileSync(abs);
  } catch (e) {
    if (e.code === 'ENOENT') return { ok: false, code: 'delete-missing', why: '工具缺失，先核对 Git 与登记册' };
    return { ok: false, code: 'read-fail', why: e.message };
  }
  const stale = sourceConflict(bytes, expected);
  if (stale) return stale;
  if (o.dryRun) return { ok: true, changed: true, dryRun: true, diff: '[修改口] 删除 ' + rel };
  const ledger = require('./tenonrail-machine-ledger.cjs');
  const staged = ledger.stagedEntries(root);
  if (!staged || staged.length) return { ok: false, code: 'index-busy', why: '暂存面非空或读不到，拒绝删件' };
  /* 2026-12-06 主人令：未跟踪 + 未登记的「无账件」允许以清理名义退役。
     这类件走 planRetirement 必然被拒（没登记就没有位置），三个方向全堵死＝死锁，不是安全。
     只放这一种：未跟踪 且 未登记 且 --why 点名「无账件」；照样记机器账，可回读。 */
  try {
    const cp = require('node:child_process');
    const tracked = cp.spawnSync('git', ['ls-files', '--error-unmatch', '--', rel], { cwd: root, windowsHide: true }).status === 0;
    let registered = false;
    try {
      const reg = JSON.parse(fs.readFileSync(path.join(root, 'regression/manifests/tenonrail-tools.json'), 'utf8'));
      registered = !!(reg.tools && reg.tools[rel]);
    } catch (eReg) { /* 登记册读不到按未登记处理 */ }
    if (!tracked && !registered && /无账件/.test(String(o.why || ''))) {
      try {
        /* 先记账再删：record 内部用 hashOfFile 算 hash，文件先删掉就只剩 null，账会静默不落。
           hash 用删除前的字节算，和 tenonrail-machine-ledger.hashOfFile 同口径（sha256 前 16）。 */
        const preHash = require('node:crypto').createHash('sha256').update(bytes).digest('hex').slice(0, 16);
        ledger.record(root, 'apply', rel, { machine: 'tenonrail-machine-edit', why: 'clean-unaccounted', reason: o.why, hash: preHash });
        fs.unlinkSync(abs);
        return { ok: true, changed: true, cleaned: true, files: [rel], deletedPath: rel,
          why: '无账件清理：' + rel + '（未跟踪、未登记）——' + o.why };
      } catch (error) {
        return { ok: false, code: 'clean-fail', why: error.message };
      }
    }
  } catch (eClean) { /* 清理判定失败就退回原退役流程，不吞不绕 */ }
  let retired;
  try { retired = require('../tenonrail-tool-registry.cjs').planRetirement(root, rel, o.successor, o.why); }
  catch (error) { return { ok: false, code: 'retirement-plan', why: error.message }; }
  if (!retired.ok) return { ok: false, code: 'retirement-plan', why: retired.why };
  try {
    const drift = sourceConflict(readSource(ownFile(root,rel)), sourceId(bytes));
    if (drift) return drift;
    if (path.relative(ownFile(root,retired.registerPath),retired.abs) || fs.readFileSync(retired.abs, 'utf8') !== retired.before) {
      return { ok: false, code: 'source-changed', why: '工具登记册在取证后变更，保留两件原物' };
    }
  } catch (error) { return { ok: false, code: 'read-fail', why: error.message }; }
  const relock = require('./tenonrail-ro-guard.cjs').unlockSync(abs);
  let seal;
  try {
    fs.writeFileSync(retired.abs, retired.next, 'utf8');
    ledger.record(root, 'apply', retired.registerPath, { machine: 'tenonrail-machine-edit', why: 'tenonrail-machine-edit', reason: o.why });
    fs.unlinkSync(abs);
    seal = tail.sealGrayEdit({ files: [rel, retired.registerPath], deletedPath: rel,
      allowMachineDocs: true, source: 'machine-edit:delete:' + o.why, message: '退役工具：' + rel + '——' + o.why });
  } catch (error) { seal = { ok: false, code: 'delete-fail', why: error.message }; }
  if (!seal.ok || !seal.sha) {
    const restored = [];
    if (!seal.sha) {
      try {
        if (!fs.existsSync(abs)) { fs.writeFileSync(abs, bytes, { flag: 'wx' }); fs.chmodSync(abs, fileMode); }
        if (fs.readFileSync(abs).equals(bytes)) restored.push(rel);
        if (fs.readFileSync(retired.abs, 'utf8') === retired.next) {
          restored.push(rollbackWrite(root, retired.registerPath, retired.abs, retired.before, retired.next));
        }
      } catch (error) { restored.push('恢复未完整：' + error.message); }
    } else {
      restored.push('Git 已有提交 ' + seal.sha + '，保留现状待核对');
    }
    relock();
    return { ok: false, code: seal.code || 'seal-fail', why: String(seal.why || '') + '；' + restored.join('；'), seal };
  }
  return { ok: true, changed: true, diff: '[修改口] 已删除 ' + rel, seal,
    brush: verifyImpact(o, [rel, retired.registerPath]), thinkingGuide };
}

function prepareCandidate(ctx) {
  const {o, root, rel, abs, expected, content, thinkingGuide} = ctx;
  if (typeof content !== 'string' || !content.trim()) {
    return { ok: false, code: 'empty-content', why: '拒改：新内容为空——不落空壳' };
  }

  let source;
  try { source = readSource(abs); }
  catch (e) { return { ok: false, code: 'read-fail', why: '读原文件失败：' + e.message }; }
  const stale = sourceConflict(source, expected);
  if (stale) return stale;
  const before = source === null ? null : source.toString('utf8');
  const loss=runnerProblem(root,rel,before,content);
  if (loss) return loss;
  if (before === content) {
    const status = require('node:child_process').spawnSync('git',
      ['--literal-pathspecs', 'status', '--porcelain=v1', '--untracked-files=all', '--ignored=matching', '--', rel],
      { cwd: root, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' }, encoding: 'utf8', windowsHide: true });
    if (status.status !== 0) return { ok: false, code: 'source-unverified', why: '同字节目标的 Git 状态不可核对' };
    if (status.stdout.trim()) {
      return { ok: false, code: 'unsealed-candidate',
        why: '目标已有相同字节，但 Git 仍记录未入库改动；保留原物并核对本次事务' };
    }
    return { ok: true, changed: false, why: '内容无变化，不落盘（幂等）' };
  }

  const mold=require('./tenonrail-change-mold.cjs');
  let protection;
  try { protection=mold.preservationPlan(rel,root); }
  catch (error) {return {ok:false,code:'behavior-unverified',why:error.message};}
  const problem = syntaxProblem(rel, content);
  if (problem) return problem;
  if (before === null && require('./tenonrail-part-registry.cjs').scriptEntry(rel)) {
    const meta = require('./tenonrail-part-auto-register.cjs').previewCandidate(rel, content);
    if (!meta.ok) return {ok:false, code:'part-description', why:meta.why};
  }
  try { inspectSelfCheck(rel, content); }
  catch (error) { console.warn('[自检体检] 未能分析自检 ' + error.message); }
  const diff = describeChange(rel, before, content);
  const plan = mold.implementationPlan({root,rel,before,content,why:o.why});
  let restore;
  if (protection) {
    try {
      // 缺失原件仅能按同一提交完整恢复。改前行为取自 Git，不能让候选自证。
      if(before===null){
        restore=expected==='absent' && matchingCommit(root,rel,content,true);
        if(!restore)return {ok:false,code:'behavior-unverified',why:'保护件缺失，只能点名恢复已提交的原字节 '+rel};
      }
      plan.preservation=mold.compareBehavior(protection,restore?.source ?? before,content);
    } catch (error) {
      return {ok:false,code:'behavior-unverified',why:'写前无法复核 '+rel+' '+error.message};
    }
    const failed=plan.preservation.cases.filter(c=>!c.after);
    if (plan.preservation.status!=='passed') return {ok:false,code:'behavior-regression',
      why:rel+' 未保留原行为 '+failed.map(c=>c.name).join('、'),preservation:plan.preservation};
  }
  if (o.dryRun) return { ok: true, changed: true, dryRun: true, diff: diff, thinkingGuide: thinkingGuide,
    implementation:mold.implementationReceipt(plan,null,null,['仅预览，未落盘']) };
  return {ready:true, source, before, diff, plan,restoreHead:restore?.sha};
}

function writeCandidate(ctx, prepared) {
  const {o, root, rel, abs, expected, content, thinkingGuide, mark} = ctx;
  const {source, before} = prepared;
  const ledger = require('./tenonrail-machine-ledger.cjs');
  const staged = ledger.stagedEntries(root);
  if (!staged || staged.length) return { ok: false, code: 'index-busy', why: '暂存面非空或读不到，拒绝落盘' };

  let pending;
  if (rel.startsWith('scripts/')) {
    try {
      const file = transactionPath(root, rel);
      const row = {id:require('node:crypto').randomUUID(), pid:process.pid, rel, head:gitHead(root),
        before:source?.toString('base64') ?? null, beforeId:sourceId(source), afterId:sourceId(Buffer.from(content))};
      if(prepared.restoreHead && row.head!==prepared.restoreHead)
        return {ok:false,code:'source-changed',why:'恢复原件前提交已变化'};
      try { exclusiveRecord(file,row); }
      catch (error) {
        if (error.code !== 'EEXIST') throw error;
        // 自动清理只接受已经就位的字节。活动写者和需要实际还原的文件保留给点名恢复。
        recoverScript(root,rel,false,true);
        exclusiveRecord(file,row);
      }
      pending = {file, row};
    } catch (error) { return {ok:false,code:'transaction-open',why:'未能建立在途记录；已有记录可从中控 --recover 核对：'+error.message}; }
  }
  let committed = false;
  const transaction = {};
  try {
    // 只有本次写入成功且留有凭据，才继续关联登记和提交。
    try {
      const drift = sourceConflict(readSource(ownFile(root,rel)), sourceId(source));
      if (drift) return drift;
      if (source === null) fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(ownFile(root,rel), content, { encoding: 'utf8', flag: source === null ? 'wx' : 'w' });
    } catch (eW) { return { ok: false, code: 'write-fail', why: '落盘失败：' + String(eW && eW.message || eW) }; }
    try { recordApply(root, rel);
    } catch (eLedger) {
      const rollback = rollbackWrite(root, rel, abs, before, content);
      return { ok: false, code: 'ledger-fail', why: '机器账记账失败：' + eLedger.message + '；' + rollback };
    }
  
    if (source === null && expected === 'absent') {
      const restoredHead = readRestoredCommit(root,rel,content);
      if(prepared.restoreHead && restoredHead!==prepared.restoreHead)
        return {ok:false,code:'recovery-pending',why:'恢复后版本或原件已变化，保留现场，不创建新提交'};
      if (restoredHead) {
        committed = true;
        return {ok:true,changed:true,restoredHead,files:[rel],thinkingGuide,
          why:'工作树缺失件已按现有提交原字节恢复：'+rel+' @ '+restoredHead};
      }
    }
    mark('writeMs');
    const result = sealCandidate(ctx, prepared, transaction);
    if (!result.ok) return result;
    committed = true;
    mark('sealMs');
    const verified = verifyCandidate(ctx, prepared, result);
    mark('impactMs');
    return verified;
  } finally {
    const {seal} = transaction;
    /* 2026-12-02 主人令：提交已存在(seal.sha)即事务使命完成——收口红也要清在途，
       否则下次改同文件卡 transaction-open（今天手动 recover 过一次）。判据不兜底，产生端清。 */
    if (pending && (committed || seal?.sha || sourceId(readSource(abs)) === pending.row.beforeId)
        && readRecord(pending.file)?.id === pending.row.id) fs.unlinkSync(pending.file);
  }
}

function sealCandidate(ctx, prepared, transaction) {
  const {o, root, rel, abs, content} = ctx;
  const {before} = prepared;
  const tail = require('./tenonrail-edit-tail.cjs');
  let seal;
  /* 2026-12-08（C）：自检副作用哨兵——收口前后比 Git 脏集。 */
  const dirtyBefore = dirtyTracked(root);
  const linked = [], afterCommit = [];
  const changeSet = machineEditChangeSet(rel, null);
  const restoreAll = () => {
    const primary = rollbackWrite(root, rel, abs, before, content);
    return [primary,...linked.slice().reverse().map(f=>rollbackWrite(root,f.rel,f.abs,f.before,f.submitted))].join('；');
  };
  try {
    const rail = updateSuiteRail(root, rel);
    if (rail) linked.push(rail);
    linkRegistrations(root,rel,linked,afterCommit);
    changeSet.push(...linked.map(f=>f.rel));
    seal = tail.sealGrayEdit({
      files: changeSet,
      allowMachineDocs: true,
      source: 'machine-edit:' + (o.why || rel),
      message: '机器件修改口：' + rel + (o.why ? '——' + String(o.why).slice(0, 60) : ''),
    });
  } catch (eS) {
    const rollback = restoreAll();
    return { ok: false, code: 'seal-error', why: '收口抛错：' + eS.message + '；' + rollback };
  }
  transaction.seal = seal;
  if (seal?.sha && !seal.skipped) afterCommit.forEach(record=>record(seal.sha));
  if (seal.ok && (!seal.sha || seal.skipped) && !o.selfTest)
    seal={...seal,ok:false,code:'seal-unverified',why:'实际改件未收到有效提交凭据'};
  if (!seal.ok) {
    /* 提交已存在时绝不 restoreAll（那会回滚一个已完成的提交）；只说明事实。 */
    const rollback = seal.sha ? '提交已存在 ' + seal.sha + '（内容已入库；回执红属收口判据，不改提交）' : restoreAll();
    const diag = String(seal.why || '') || JSON.stringify({ code: seal.code, fails: seal.fails, verify: seal.verify, out: seal.out });
    console.error('[修改口] 收口红详情：' + diag.slice(0, 500));
    reportSealFailure(root, rel, diag);
    return { ok: false, code: seal.code || 'seal-fail', why: '收口红：' + diag + '；' + rollback, seal: seal };
  }
  return {ok:true, seal, changeSet, dirtyBefore};
}

function reportSealFailure(root, rel, diag) {
  try {
    const wr = require("./tenonrail-work-report.cjs");
    wr.end({
      machine: "machine-edit",
      phase: "seal",
      ok: false,
      head: gitHead(root),
      runId: process.env.TENONRAIL_CONSOLE_RUNID || ("machine-edit-seal-" + Date.now()),
      signals: [{ kind: "seal-mismatch", target: rel, text: String(diag).slice(0, 300) }],
      next: "node scripts/tenonrail-evolution-machine.cjs --heal --apply"
    }, {});
  } catch (eLedger) {
    console.warn("[修改口] 收口红未能落断点账（不挡主流程）：" + String(eLedger && eLedger.message || eLedger));
  }
  /* breakpoint-ledger */
}

function verifyCandidate(ctx, prepared, sealed) {
  const {o, root, content, thinkingGuide, started} = ctx;
  const {diff, plan} = prepared;
  const {seal, changeSet, dirtyBefore} = sealed;
  const mold = require('./tenonrail-change-mold.cjs');
  /* 自检副作用：收口期间新弄脏、且不属于本次改动的件。soft——只报不挡。 */
  const sideEffects = dirtyTracked(root).filter(function (p) {
    return dirtyBefore.indexOf(p) < 0 && changeSet.indexOf(p) < 0;
  });
  if (sideEffects.length) {
    console.error('[修改口] 自检副作用：以下件在收口期间被弄脏且不属于本次改动——' + sideEffects.slice(0, 8).join(', '));
  }
  /* 2026-12-08（对照 Ponytail）：回执必须交代「这次没验什么」——
     否则「改完了」会被读成「验过了」。取不到的项目如实列出，不留空。 */
  const brush = verifyImpact(o, changeSet);
  const notVerified = [];
  if (!brush) notVerified.push('判据未刷（skipBrush/selfTest）');
  else if (brush.why) notVerified.push('判据未验：' + String(brush.why).slice(0, 80));
  else if (brush.remaining > 0) notVerified.push('判据仍有 ' + brush.remaining + ' 处红');
  if (!/--self-check|selfCheck\s*\(/.test(content)) notVerified.push('本件无自检入口（只过了语法与收口判据）');
  if (sideEffects.length) notVerified.push('自检在收口期间留下 ' + sideEffects.length + ' 件脏件');
  if (o.skipBrush || o.selfTest) notVerified.push('跳过了影响判据（' + (o.selfTest ? 'selfTest' : 'skipBrush') + '）');
  return { ok: true, changed: true, diff, seal, files: changeSet, brush: brush,
    thinkingGuide: thinkingGuide, selfCheckSideEffects: sideEffects, notVerified: notVerified,
    implementation:mold.implementationReceipt(plan,seal,summarizeBrush(brush),notVerified),
    band: bandOf(started) };
}

// 没有签名派发的直接调用不认领任何宿主用量。
function bandOf(t0) {
  return {project:null,taskId:null,runId:null,commandMs:Math.round(performance.now()-t0),
    agentMs:null,inputTokens:null,outputTokens:null,tokens:null,cacheReadTokens:null,cacheWriteTokens:null,reuse:null,latestTest:null,
    coldHot:null,note:'commandMs 为本次命令实耗，宿主用量须按原派发归账'};
}
function checkWritePolicy(ck, os) {
  const buckets = require('./tenonrail-seal-bucket.cjs');
  const lookedUp = [];
  const probe = {...buckets, productJunctions:()=>new Set(['linked']),
    validateExplicitPaths(paths) { lookedUp.push(...paths); return {ok:false}; }};
  ck('普通脚本、套件和文档写前判归属不调用 Git',
    eligibleForEdit(['scripts/lib/example.cjs','regression/local/a.cjs','docs/demo.md'],probe) && !lookedUp.length);
  const runtime = 'docs/plan-exec/发布记录/example.stdout.txt';
  ck('状态相关路径必须查实况，不能借普通文件同行放过',
    !eligibleForEdit(['scripts/demo.cjs',runtime],probe) && lookedUp.includes(runtime));
  ck('在途稿和产品仍拒绝', !eligibleForEdit(['docs/wip/_drafts/a.md'],probe)
    && !eligibleForEdit(['content/js/a.js'],probe));
  {
    const seal={sha:'abc1234',ok:true}, sample={ok:true,changed:true,seal};
    const brush={scanned:2,ran:2,reran:0,remaining:0};
    const finish=(extra,check)=>finishEdit({...sample,brush:{...brush,...extra}},{},check);
    const red=finish({remaining:1,recheckSuites:['ci-subset']});
    ck('没有有效提交不得报告完工，显式还原和内部复验另记',
      [null,{ok:true},{ok:true,sha:'abc1234',skipped:true},{ok:true,sha:'bad'}].every(seal=>
        !finishEdit({...sample,seal,brush}).ok)
      && finishEdit({ok:true,changed:true,cleaned:true}).ok
      && finishEdit(sample,{skipBrush:true}).impactDelegated===true);
    ck('提交不抵复验红，保留 SHA 且不能成功退出',!red.ok && red.committed && red.seal===seal && editExit(red)===3);
    ck('影响复验异常或漏跑不能成功退出', [{why:'缺证'},{ran:1},{remaining:undefined},{scanned:0,ran:0}]
      .every(extra=>editExit(finish(extra))!==0));
    ck('自证红与异常均不能成功退出',editExit(finish({},()=>({ok:false})))!==0 &&
      editExit(finish({},()=>{throw Error('缺证')}))!==0);
    ck('完整复验才允许成功退出',editExit(finish({},()=>({ok:true})))===0);
  }
  const derived={path:'regression/domains/home/deps.json',dryRun:true,expectSource:'a'.repeat(64)};
  {
    const fixture=fs.mkdtempSync(path.join(os.tmpdir(),'tenonrail-batch-original-'));
    const rel='regression/local/a.cjs',file=path.join(fixture,rel);
    try {
      fs.mkdirSync(path.dirname(file),{recursive:true});
      fs.writeFileSync(file,'A\r\n');
      const original=sourceId(readSource(file));
      const submit=(...items)=>machineEditBatch({root:fixture,items});
      const p={path:rel,content:'A\r\n',expectSource:original};
      const ready=submit(p);
      const duplicate=submit(p,p);
      fs.writeFileSync(file,'A\n');
      const conflict=submit({path:'docs/b.md',content:'b',expectSource:'absent'},{...p,content:'A\n'});
      ck('批量逐件核原始字节，拒重复及同文错前像，前件也不写',ready.ok && !ready.changed
        && duplicate.code==='batch-duplicate' && conflict.code==='source-changed'
        && !fs.existsSync(path.join(fixture,'docs/b.md')) && fs.readFileSync(file,'utf8')==='A\n'
        && submit({...p,expectSource:''}).code==='source-invalid');
      const docs=path.join(fixture,'docs');
      fs.mkdirSync(docs);fs.linkSync(file,path.join(docs,'alias.md'));
      const linked={path:'docs/alias.md',content:'other'};
      const preview=path=>machineEdit({root:fixture,path,content:'other',dryRun:true});
      const blocked=submit({path:'docs/safe.md',content:'mine'},linked);
      ck('单件与批量均拒硬链、折返路径及夹带目标，原件不变且合法候选可交',
        preview(linked.path).code==='target-scope' && preview('docs/demo/../safe.md').code==='target-scope'
        && blocked.code==='batch-scope' && !fs.existsSync(path.join(docs,'safe.md'))
        && fs.readFileSync(file,'utf8')==='A\n' && preview('docs/safe.md').ok);
      const nested='docs/missing/sub/new.md';
      const caseFile=path.join(docs,'CaseCheck.md');
      fs.writeFileSync(caseFile,'owner');
      let folded=false;
      try{ownFile(fixture,'docs/missing/../CaseCheck.md');}catch{folded=true;}
      const alt='docs/casecheck.md';
      ck('中途缺目录仍指向完整新件，拒绝夹带折返及已存在文件的大小写别名',
        ownFile(fixture,nested)===path.join(fixture,nested) && folded && preview(nested).ok
        && (!fs.existsSync(path.join(fixture,alt)) || process.platform!=='win32' || preview(alt).code==='target-scope')
        && !fs.existsSync(path.join(docs,'missing')) && fs.readFileSync(caseFile,'utf8')==='owner');
    } finally { fs.rmSync(fixture,{recursive:true,force:true}); }
  }
  ck('批量口同样保留域声明归属',machineEditBatch({dryRun:true,items:[{rel:derived.path,content:'{}'}]}).code==='batch-scope');
  ck('派生依赖禁止普通编辑、外部正文、删除和跨归属借用',[
    {...derived,content:'{}'}, {...derived,domainRepair:'x',content:'{}'}, {...derived,domainRepair:'x',delete:true},
    {...derived,domainRepair:'x',path:'scripts/tenonrail-console.cjs'}, {...derived,domainRepair:'../x'},
  ].every(item=>!machineEdit(item).ok));
  ck('教训清单含补丁四判据（字面锚点/精确计数/语法检查/行为探针）', (function () {
    const src = require('fs').readFileSync(__filename, 'utf8');
    return src.indexOf('⑰ 补丁锚点必须是【字面】') >= 0
      && src.indexOf('⑱ 打完补丁必须跑【行为探针】') >= 0
      && src.indexOf('⑲ PowerShell 里') >= 0;
  })());
  ck('收口红但提交已存在时在途记录照样清（非手动recover）',
    /pending && \(committed \|\| seal\?\.sha/.test(require('fs').readFileSync(__filename, 'utf8')));
  ck('提交已存在时不回滚已完成提交',
    /const rollback = seal\.sha \? '提交已存在/.test(require('fs').readFileSync(__filename, 'utf8')));
}

function checkRecoveryAndGuide(ck, os) {
  (function () {
    const fixture = fs.mkdtempSync(path.join(os.tmpdir(),'tenonrail-recover-unrelated-'));
    const git = (...args) => require('node:child_process').execFileSync('git',
      ['-c','user.name=fixture','-c','user.email=fixture@localhost',...args],{cwd:fixture,stdio:'pipe',encoding:'utf8'}).trim();
    try {
      const rel='scripts/probe.cjs', prev=Buffer.from('module.exports = 1;\n');
      fs.mkdirSync(path.join(fixture,'scripts')); fs.writeFileSync(path.join(fixture,rel),prev);
      git('init','--quiet'); git('add','--',rel); git('commit','-qm','original');
      const original=git('rev-parse','HEAD'), tx=transactionPath(fixture,rel);
      const row={rel,id:require('node:crypto').randomUUID(),pid:2147483646,head:original,
        before:prev.toString('base64'),beforeId:sourceId(prev),afterId:sourceId(Buffer.from('candidate'))};
      exclusiveRecord(tx,row);
      fs.writeFileSync(path.join(fixture,'other'),'independent');git('add','--','other');git('commit','-qm','independent');
      const result=recoverScript(fixture,rel,false,true);
      ck('同件字节已恢复且后继提交只改其他件，自动清理本次记录', result.ok && !result.changed &&
        !fs.existsSync(tx) && fs.readFileSync(path.join(fixture,rel)).equals(prev));
      exclusiveRecord(tx,row);
      fs.writeFileSync(path.join(fixture,rel),'changed');git('add','--',rel);git('commit','-qm','successor');
      fs.writeFileSync(path.join(fixture,rel),prev);git('add','--',rel);git('commit','-qm','later restoration');
      let refused=false; try {recoverScript(fixture,rel,false,true);} catch {refused=true;}
      ck('后继提交曾动本件，即使内容已还原则保留记录',refused && fs.existsSync(tx));
    } finally { fs.rmSync(fixture,{recursive:true,force:true}); }
  })();
  {
    const fixture=fs.mkdtempSync(path.join(os.tmpdir(),'tenonrail-unreadable-sheet-'));
    const rel='scripts/lib/existing.cjs', target=path.join(fixture,rel), ledger=path.join(fixture,'docs','wip','_任务单账.jsonl');
    try {
      fs.mkdirSync(path.dirname(target),{recursive:true}); fs.mkdirSync(path.dirname(ledger),{recursive:true});
      fs.writeFileSync(target,'original');
      fs.writeFileSync(ledger,JSON.stringify({taskId:'open',action:'open',steps:['unfinished']})+'\n');
      const attempt=()=>machineEdit({root:fixture,path:rel,content:'candidate',duringReleaseRepair:true});
      const open=attempt();fs.appendFileSync(ledger,'invalid\n');const damaged=attempt();
      ck('未完任务与不可完整读取的任务账均在改件前拒绝',open.code==='task-sheet-open' && damaged.code==='task-sheet-unreadable'
        && fs.readFileSync(target,'utf8')==='original');
    } finally { fs.rmSync(fixture,{recursive:true,force:true}); }
  }
  const redBrush = summarizeBrush({ scanned: 2, ran: 2, reran: 0, remaining: 1, notes: ['本套件仍红'] });
  ck('改件已入库时复验仍红会保留具体结果', redBrush.status === 'red'
    && redBrush.remaining === 1 && redBrush.notes[0] === '本套件仍红');
  ck('未验与无直接读集都不会当成套件全绿',
    summarizeBrush({ why: '运行失败' }).status === 'unverified'
      && summarizeBrush({ scanned: 0, remaining: 0 }).status === 'unverified');

  const guide = require('./tenonrail-draft-guide.cjs').thinkFirstGuide().join('\n');
  ck('开工前引导含产生动作', /源头|产生动作|产生端/.test(guide));
  ck('开工前引导含兜底', /兜底|万一/.test(guide));
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-guide-'));
  try {
    const rel = 'scripts/lib/new/probe.cjs';
    const result = machineEdit({path:rel, content:'x', root:temp, dryRun:true});
    ck('新目录下的候选可预览且不建父目录', result.ok && result.dryRun && !fs.existsSync(path.join(temp,'scripts')));
    ck('machineEdit 返回开工前引导', Array.isArray(result.thinkingGuide) && result.thinkingGuide.length > 0);
  } finally { fs.rmSync(temp,{recursive:true,force:true}); }
}

function checkRail(ck, os) {
  const older = "require('./local/earlier.cjs')";
  const latest = older + "\nrequire('./local/registered-later.cjs')";
  (function () {
    const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-machine-rail-'));
    try {
      const sourceRel = 'regression/local/rail-fixture.cjs';
      const railRel = 'regression/manifests/ship-rail.json';
      const sourceAbs = path.join(fixture, sourceRel);
      const railAbs = path.join(fixture, railRel);
      fs.mkdirSync(path.dirname(sourceAbs), { recursive: true });
      fs.mkdirSync(path.dirname(railAbs), { recursive: true });
      fs.writeFileSync(sourceAbs, '// machine-only read\n', 'utf8');
      const initial = JSON.stringify({ fixture: 'machine' }, null, 2) + '\n';
      fs.writeFileSync(railAbs, initial, 'utf8');
      const git = require('node:child_process').spawnSync;
      const init = git('git', ['init', '--quiet'], { cwd: fixture, encoding: 'utf8' });
      const add = git('git', ['add', railRel], { cwd: fixture, encoding: 'utf8' });
      const commit = git('git', ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid',
        'commit', '--quiet', '-m', 'rail fixture'], { cwd: fixture, encoding: 'utf8' });
      const sourceChange = fs.writeFileSync(sourceAbs, '// PRODUCT_READ: includes/example.php\n', 'utf8');
      const adapter = {
        rail: {
          OUT_REL: railRel,
          writePlan: function () {
            const lane = fs.readFileSync(sourceAbs, 'utf8').indexOf('PRODUCT_READ:') >= 0 ? 'ship' : 'machine';
            return { changed: JSON.parse(fs.readFileSync(railAbs, 'utf8')).fixture !== lane,
              payload: { fixture: lane } };
          },
        },
        writeIfChanged: function (rel, payload) {
          fs.writeFileSync(path.join(fixture, rel), JSON.stringify(payload, null, 2) + '\n', 'utf8');
        },
      };
      const empty = {...adapter, registry:{projects:[]}};
      const inactive = {...adapter, registry:{projects:[{takenOver:false}]}};
      ck('没有接管项目时不按虚构产品重算三轨表',
        !updateSuiteRail(fixture, sourceRel, empty) && !updateSuiteRail(fixture, sourceRel, inactive)
        && fs.readFileSync(railAbs,'utf8')===initial);
      const rejected = {...empty, env:{TENONRAIL_PROJECT:'missing'},
        rail:{...adapter.rail,writePlan:()=>{throw Error('目标未登记');}}};
      let refused = false;
      try { updateSuiteRail(fixture,sourceRel,rejected); } catch (e) { refused = e.message==='目标未登记'; }
      ck('显式指定目标时保留产品归属检查', refused);
      adapter.registry = {projects:[{takenOver:true}]};
      const unrelated=updateSuiteRail(fixture,['docs/only.md'],adapter);
      const batched=updateSuiteRail(fixture,['docs/one.md',sourceRel,'regression/local/two.cjs'],adapter);
      ck('批量只对套件变化同步一次派生表，单改文档无旁写',!unrelated && batched?.before===initial
        && batched.submitted===fs.readFileSync(railAbs,'utf8') && !updateSuiteRail(fixture,[sourceRel],adapter));
      fs.writeFileSync(railAbs,initial,'utf8');
      const linked = updateSuiteRail(fixture, sourceRel, adapter);
      const files = machineEditChangeSet(sourceRel, linked);
      ck('套件源改变后轨道确实从 machine 转 ship', init.status === 0 && add.status === 0 && commit.status === 0
        && sourceChange === undefined && linked && JSON.parse(fs.readFileSync(railAbs, 'utf8')).fixture === 'ship');
      ck('变化源与轨道派生件进入同一提交清单', files.length === 2 && files[0] === sourceRel
        && files[1] === railRel && linked.before === initial && linked.submitted === fs.readFileSync(railAbs, 'utf8'));
    } finally { fs.rmSync(fixture, { recursive: true, force: true }); }
  })();
  const subset = { incloud: ['regression/local/earlier.cjs', 'regression/local/registered-later.cjs'] };
  ck('整文件候选拒绝冲掉刚登记仍在册的套件',
    droppedRegisteredSuites(latest, older, subset).join() === 'regression/local/registered-later.cjs'
    && droppedRegisteredSuites(latest, latest + '\n' + older, subset).length === 0);
}

function checkBatchRestart(ck,{root,items,bound,base,names,file}) {
  const child=require('node:child_process').spawnSync(process.execPath,['-e',[
    "const fs=require('node:fs'),journal=require(process.argv[1]),plan=JSON.parse(process.argv[2]);",
    "const put=(file,data)=>{fs.mkdirSync(require('node:path').dirname(file),{recursive:true});",
    "fs.writeFileSync(file,JSON.stringify(data),{flag:'wx'});};",
    "for(const p of plan)p.before=fs.readFileSync(p.rel);",
    "const tx=journal.open(process.cwd(),{},plan,null,process.argv[3],put);",
    "tx.writing(plan[0]);fs.writeFileSync(plan[0].rel,plan[0].content);process.exit(81);"
  ].join('\n'),require.resolve('./tenonrail-batch-journal.cjs'),
    JSON.stringify(items.map(p=>({rel:p.path,content:p.content}))),base],{cwd:root,windowsHide:true});
  const interrupted=machineEditBatch({root,items:bound,dryRun:true});
  const partial=machineEditBatch({root,items:bound.slice(0,1),dryRun:true});
  ck('前进程退出后预演仍以原批为准，拒绝只取已写的一件',child.status===81 && interrupted.pending &&
    interrupted.files.length===2 && partial.code==='batch-pending' && readSource(file(0)).toString()===items[0].content);
  fs.writeFileSync(file(1),'other');
  let submitted=false;
  const conflict=applyBatch({root,items:bound},root,()=>{submitted=true;});
  ck('中断后另一窗口已改未写件时整批保留',conflict.code==='batch-pending' && !submitted &&
    readSource(file(0)).toString()===items[0].content && readSource(file(1)).toString()==='other');
  fs.writeFileSync(file(1),'b');
  const original=fs.statSync(file(0),{bigint:true});
  const replay=applyBatch({root,items:bound},root,({files})=>{
    const current=fs.statSync(file(0),{bigint:true});
    submitted=files.join()===names.join() && original.ino===current.ino &&
      original.mtimeNs===current.mtimeNs && items.every((p,i)=>readSource(file(i)).toString()===p.content);
    return {ok:false,code:'fixture-fail'};
  });
  ck('重入只补未写件，同批收口失败时恢复原字节并清理在途',submitted && replay.code==='fixture-fail' &&
    replay.recovered===interrupted.pending && !batchJournal.pending(root,names) &&
    bound.every((p,i)=>sourceId(readSource(file(i)))===p.expectSource));
}

function checkBatchRecovery(ck, os) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'tenonrail-batch-recovery-'));
  const git=(...args)=>require('node:child_process').execFileSync('git',
    ['-c','user.name=fixture','-c','user.email=fixture@example.invalid','-c','core.autocrlf=false',...args],
    {cwd:root,windowsHide:true,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  const names=['docs/a.md','docs/b.md'], file=i=>path.join(root,names[i]);
  const items=names.map((p,i)=>({path:p,content:'new'+i+'\n'}));
  try {
    fs.mkdirSync(path.join(root,'docs'));
    fs.writeFileSync(file(0),'old\r\n');fs.writeFileSync(file(1),'b');
    git('init','-q');git('add','--',...names);git('commit','-qm','initial','--only','--',...names);
    const base=git('rev-parse','HEAD');
    const before=machineEditBatch({root,items,dryRun:true});
    const bound=items.map((item,i)=>({...item,expectSource:before.sources?.[i]?.expectSource}));
    ck('批量预演返回逐件原件身份，工作区与提交不动',before.ok && before.dryRun && before.files.length===2 &&
      bound.every((item,i)=>item.expectSource===sourceId(readSource(file(i)))) && git('status','--porcelain')==='');
    fs.writeFileSync(file(1),'other');
    ck('预演后他窗改第二件，整批拒写',machineEditBatch({root,items:bound}).code==='source-changed' &&
      readSource(file(0)).equals(Buffer.from('old\r\n')) && readSource(file(1)).toString()==='other');
    fs.writeFileSync(file(1),'b');
    ck('异根写入不能交本仓提交',machineEditBatch({root,items}).code==='batch-root');
    const reject=applyBatch({root,items:bound},root,()=>({ok:true,sha:base}));
    ck('伪成功回执不冒领原 HEAD，未提交还原两件原字节',reject.code==='seal-unverified' &&
      git('rev-parse','HEAD')===base && bound.every((p,i)=>sourceId(readSource(file(i)))===p.expectSource));
    checkBatchRestart(ck,{root,items,bound,base,names,file});
    const lost=applyBatch({root,items:bound},root,({message,files})=>{
      git('commit','-qm',message,'--only','--',...files);
      throw Error('回执丢失');
    });
    const sha=git('rev-parse','HEAD');
    ck('真提交后丢回执保留实物，未验不签收也不重复写',!lost.ok && lost.committed && lost.sha===sha && sha!==base &&
      !machineEditBatch({root,items}).changed && machineEditBatch({root,items:bound}).code==='source-changed' &&
      git('rev-parse','HEAD')===sha && items.every((p,i)=>readSource(file(i)).toString()===p.content));
    const wrong=applyBatch({root,items:[{path:names[0],content:'other\n'}]},root,({files})=>{
      git('commit','-qm','other batch','--only','--',...files);
      return {ok:true,sha:git('rev-parse','HEAD')};
    });
    ck('同路径同正文的他批提交不冒认也不回滚',wrong.code==='batch-unverified' && !wrong.committed &&
      readSource(file(0)).toString()==='other\n');
  } finally {
    if (path.dirname(root)===os.tmpdir()) fs.rmSync(root,{recursive:true,force:true});
  }
}

function checkTrackedSuite(ck, os) {
  {
    const fixture = fs.mkdtempSync(path.join(os.tmpdir(),'tenonrail-track-restore-'));
    const rel = 'regression/local/committed-suite.cjs';
    const abs = path.join(fixture,rel);
    const original = "module.exports = { name: 'local/committed-suite', run() {} };\n";
    const cp = require('node:child_process');
    const git = (...args) => cp.execFileSync('git',
      ['-c','user.name=fixture','-c','user.email=fixture@example.invalid',...args],{cwd:fixture,encoding:'utf8'}).trim();
    try {
      fs.mkdirSync(path.dirname(abs),{recursive:true});fs.writeFileSync(abs,original);
      const route='scripts/lib/tenonrail-knife-route.cjs',copy=path.join(fixture,route);
      const text=fs.readFileSync(path.join(ROOT,route),'utf8').replace(/\r\n/g,'\n');
      fs.mkdirSync(path.dirname(copy),{recursive:true});fs.writeFileSync(copy,text);
      git('init','-q');git('add','--',rel,route);git('commit','-qm','tracked');
      const head = git('rev-parse','HEAD');
      fs.unlinkSync(copy);
      const recover=content=>machineEdit({root:fixture,path:route,expectSource:'absent',content,selfTest:true});
      const wrong=recover(text+' ');
      ck('保护件恢复不允许夹带修改',wrong.code==='behavior-unverified' && !fs.existsSync(copy));
      const match=recover(text);
      ck('保护件从提交重放原行为后原样恢复，不产生新提交',match.ok && match.restoredHead===head &&
        git('rev-parse','HEAD')===head && fs.readFileSync(copy,'utf8')===text);
      ck('恢复已提交原件只认可 Git 原字节', readRestoredCommit(fixture,rel,original+' ') === '');
      fs.unlinkSync(abs);
      const restored = machineEdit({path:rel,root:fixture,expectSource:'absent',content:original,
        why:'隔离夹具恢复',selfTest:true,skipBrush:true});
      ck('用直写者恢复缺失的原件，工作树干净且提交号保持原样',
        restored.ok && restored.restoredHead === head && git('status','--porcelain','--',rel)==='' &&
        fs.readFileSync(abs,'utf8')===original && git('rev-parse','HEAD')===head);
    } finally {
      if (path.dirname(fixture)===os.tmpdir()) fs.rmSync(fixture,{recursive:true,force:true});
    }
  }
  {
    const fixture = fs.mkdtempSync(path.join(os.tmpdir(),'tenonrail-suite-registration-'));
    const rel = 'regression/local/committed.cjs';
    const cp = require('node:child_process');
    const git = (...args) => cp.execFileSync('git',
      ['-c','user.name=fixture','-c','user.email=fixture@example.invalid',...args],{cwd:fixture,encoding:'utf8'}).trim();
    try {
      const original = "module.exports = { name: 'local/committed', run() {} };\n";
      const abs = path.join(fixture,rel);
      const manifest = path.join(fixture,'regression','ci-subset.json');
      const runner = path.join(fixture,'regression','run.cjs');
      fs.mkdirSync(path.dirname(abs),{recursive:true});fs.writeFileSync(abs,original);
      fs.writeFileSync(manifest,JSON.stringify({incloud:[],localOnly:[]}));
      fs.writeFileSync(runner,'// original');
      git('init','-q');git('add','--',rel,manifest,runner);git('commit','-qm','tracked');
      const identity = sourceId(fs.readFileSync(abs));
      ck('登记已有套件必须点名原件，错误摘要零写', !registerTrackedSuite(fixture,rel,'0'.repeat(64),false).ok);
      let invoked = 0;
      const receipt = registerTrackedSuite(fixture,rel,identity,false,{spawn(_program,args){
        invoked++;
        if (args.join('|')!=='scripts/tenonrail-suite-count.cjs|--add|'+rel) return {status:1,stderr:'wrong producer'};
        fs.writeFileSync(manifest,JSON.stringify({incloud:[rel],localOnly:[]}));
        fs.writeFileSync(runner,"require('./local/committed.cjs');");
        git('add','--',manifest,runner);git('commit','-qm','registered');
        return {status:0,stdout:'[suite-count] [入库] '+git('rev-parse','HEAD')};
      }});
      const repeated = registerTrackedSuite(fixture,rel,identity,false,{spawn(){invoked++;return {status:1};}});
      ck('套件登记只委派既有产出端，双账入库，重跑零写',receipt.ok && receipt.seal.sha===git('rev-parse','HEAD') &&
        repeated.ok && !repeated.changed && invoked===1);
      const note={path:'docs/not-written.md',content:'note'};
      const loss={path:'regression/run.cjs',content:"'use strict';"};
      const drop={path:'regression/ci-subset.json',content:'{"incloud":[],"localOnly":[]}'};
      const attempt=(items,dryRun)=>machineEditBatch({root:fixture,items,dryRun});
      const originalRunner=fs.readFileSync(runner,'utf8');
      ck('单件与批量同拒漏挂，不受同批改册顺序影响，首件零写',
        machineEdit({...loss,root:fixture,dryRun:true}).code==='suite-registry-lost' &&
        [[note,loss],[note,drop,loss],[loss,drop]].every(items=>[true,false].every(dry=>
          attempt(items,dry).code==='suite-registry-lost')) &&
        !fs.existsSync(path.join(fixture,note.path)) && git('status','--porcelain')==='');
      ck('保留登记引用的批量改动仍能预演',attempt([note,{...loss,content:originalRunner+'\n'}],true).ok);
    } finally {
      if (path.dirname(fixture)===os.tmpdir()) fs.rmSync(fixture,{recursive:true,force:true});
    }
  }
}

function checkSingleEdit(ck, os) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-machine-edit-'));
  try {
    /* 真夹具：临时仓根 + 一个 scripts/ 机器件，改内容后验幂等/空内容/dry-run */
    const rel = 'scripts/lib/__probe_part.cjs';
    const abs = path.join(d, rel.replace(/\//g, path.sep));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, 'module.exports = 1;\n', 'utf8');
    const r1 = machineEdit({ path: rel, content: 'module.exports = 2;\n', root: d, dryRun: true });
    ck('dry-run 不落盘（内容原样）', r1.ok === true && r1.dryRun === true
      && fs.readFileSync(abs, 'utf8') === 'module.exports = 1;\n');
    const r2 = machineEdit({ path: rel, content: 'module.exports = 2;\n', root: d, why: '自测', dryRun: true });
    ck('预览耗时不冒充提交、自证或影响复验', r2.timings.totalMs >= 0 && r2.timings.prepareMs >= 0
      && !('commitMs' in r2.timings) && !('impactMs' in r2.timings) && !('postcheckMs' in r2.timings));
    const fresh = content => machineEdit({root:d, path:'scripts/lib/tenonrail-new-part-probe.cjs',content,dryRun:true});
    ck('新零件预验真实头注，拒绝无描述的候选', fresh('module.exports = 1;').code==='part-description'
      && fresh('/** 直写候选测试，验证登记 */\nmodule.exports = 1;').ok
      && !fs.existsSync(path.join(d,'scripts/lib/tenonrail-new-part-probe.cjs')));
    const invalid = dryRun => machineEdit({path:rel, content:'module.exports = ;', root:d, dryRun});
    ck('非法脚本在预览和落笔前同样拒绝，原件不变', invalid(true).code==='candidate-syntax'
      && invalid(false).code==='candidate-syntax' && fs.readFileSync(abs,'utf8')==='module.exports = 1;\n');
    const batch = machineEditBatch({root:d,items:[{path:'docs/first.md',content:'ok'},
      {path:'regression/local/second.cjs',content:'module.exports = ;'}]});
    ck('同批后件语法不通过，前件也不能落盘', batch.code==='candidate-syntax'
      && batch.path==='regression/local/second.cjs' && !fs.existsSync(path.join(d,'docs/first.md')));
    ck('预览声明未落盘，不以预览代签自证', r2.implementation?.tests.checks==='unverified'
      && r2.implementation.notVerified.includes('仅预览，未落盘'));
    ck('dry-run 报差异但不落盘（预览真实）', r2.ok === true && r2.changed === true && r2.dryRun === true
      && fs.readFileSync(abs, 'utf8') === 'module.exports = 1;\n');
    ck('拒产品件（产品走写稿机→落刀机，不绕）',
      machineEdit({ path: 'content/js/a.js', content: 'x', root: d }).code === 'not-machine-file');
    ck('拒空内容', machineEdit({ path: rel, content: '  ', root: d }).code === 'empty-content');
    const releaseFile = path.join(d, 'docs', 'plan-exec', '发布记录', '.deploy-state.json');
    fs.mkdirSync(path.dirname(releaseFile), { recursive: true });
    fs.writeFileSync(releaseFile, JSON.stringify({ state: 'running', runId: 'fixture-release', steps: [] }));
    const blocked = machineEdit({ path: rel, content: 'module.exports = 2;\n', root: d });
    ck('本仓发版期间实写被拒，原文件字节保持', blocked.code === 'release-running'
      && fs.readFileSync(abs, 'utf8') === 'module.exports = 1;\n');
    fs.unlinkSync(releaseFile);
    const original = sourceId(fs.readFileSync(abs));
    ck('候选绑定正确的原件时可以预览', machineEdit({ path: rel, content: 'changed', root: d,
      dryRun: true, expectSource: original }).ok);
    fs.writeFileSync(abs, 'other author', 'utf8');
    const stale = machineEdit({ path: rel, content: 'stale candidate', root: d,
      selfTest: true, expectSource: original });
    ck('旧候选实写拒绝，另一窗磁盘内容保持原样', stale.code === 'source-changed'
      && fs.readFileSync(abs, 'utf8') === 'other author');
    const reserved = machineEdit({ path: rel, content: 'would replace', root: d,
      selfTest: true, expectSource: 'absent' });
    ck('拟新建时发现同名现件则拒绝覆盖', reserved.code === 'source-changed');

    const route='scripts/lib/tenonrail-knife-route.cjs',copy=path.join(d,route);
    const routeSource=fs.readFileSync(path.join(ROOT,route),'utf8');
    fs.writeFileSync(copy,routeSource);
    const probe=content=>machineEdit({root:d,path:route,content,dryRun:true});
    const broken=probe(routeSource+'\nmodule.exports.checkMove=()=>({ok:true});\n');
    const good=probe(routeSource+'\n');
    ck('写前用同一批刀测输入识别错误放行，原件不变，等价候选仍可交付预演',
      broken.code==='behavior-regression' && broken.preservation.cases.some(c=>c.before&&!c.after) &&
      good.ok && good.implementation?.preservation?.status==='passed' &&
      fs.readFileSync(copy,'utf8')===routeSource);
    /* 变异自证：归属过滤失效时，产品件应被拒的断言翻假 */
    const mutant = 'content/js/a.js';
    ck('变异自证：产品件路径确实不在灰区',
      require('./tenonrail-edit-tail.cjs').filterTailPaths([mutant]).length === 0);
    /* 删除也是修改，走同一口；dry-run 只预览不真删 */
    const delRel = 'scripts/lib/__probe_del.cjs';
    const delAbs = path.join(d, delRel.replace(/\//g, path.sep));
    fs.writeFileSync(delAbs, 'module.exports = 1;\n', 'utf8');
    const dr = machineEdit({ path: delRel, delete: true, root: d, dryRun: true });
    ck('删除走同口：dry-run 不真删', dr.ok === true && dr.dryRun === true
      && fs.existsSync(delAbs));
  } finally {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* */ }
  }
}

function selfCheck() {
  const os = require('os');
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  for (const group of [checkWritePolicy, checkRecoveryAndGuide, checkRail, checkBatchRecovery, checkTrackedSuite, checkSingleEdit]) group(ck, os);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { machineEdit: machineEdit, machineEditBatch: machineEditBatch, selfCheck: selfCheck, ROOT: ROOT, norm: norm };

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    process.exit(r.ok ? 0 : 1);
  }
  /* 2026-11-30 主人令：内部命令只认中控台调配——直写者不再接受外部直接调用。
     令牌由 tenonrail-console.cjs --exec 派发时签发；绕过中控台直接调 → BLOCKED(7)。
     试跑与自检豁免：它们不改盘。 */
  const dryRun = argv.indexOf('--dry-run') >= 0;
  let runId = '', project = null, taskId = null;
  if (!dryRun) {
    const gate = require('./tenonrail-console-gate.cjs');
    const v = gate.verify(process.env, 'machine-edit');
    if (!v.ok) {
      console.error('[直写者·令牌门] ' + v.why + '　正路：node scripts/tenonrail-console.cjs "改机器件" --exec');
      process.exit(7);
    }
    const scoped = gate.verify({ TENONRAIL_CONSOLE_TOKEN: process.env.TENONRAIL_EDIT_REQUEST_TOKEN }, gate.editRequest(ROOT, argv));
    if (!scoped.ok || scoped.runId !== v.runId || scoped.runId !== process.env.TENONRAIL_CONSOLE_RUNID) {
      console.error('[直写者] 本项目、目标和动作需要同次中控派发的凭据');
      process.exit(7);
    }
    const action = gate.enterAction(ROOT, 'lib/tenonrail-machine-edit', argv);
    if (!action.ok || action.runId !== v.runId) {
      console.error('[直写者] ' + (action.why || '派发号不一致'));
      process.exit(7);
    }
    runId = v.runId;
    // --task-id 由中控签入本次动作，不能用可能继承自上层的 TENONRAIL_TASK_ID。
    const signedTask = JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION).taskId;
    if (typeof signedTask === 'string' && signedTask.trim()) {
      taskId = signedTask;
      project = require('./tenonrail-paths.cjs').currentProject()?.project || null;
    }
  }
  /* 2026-11-29 主人最高令：事前灌输——每次动机器件，进门口先把"什么是对的"端上桌。
     不是事后追问答案，是开工前就告诉他怎么想。放在所有校验之前，任何一次调用都先看到。 */
  if (!argv.some(function (x) { return x.indexOf('--quiet-guide') >= 0; })) {
    process.stderr.write('[开工前正路] ' + writeGuide().join(' ｜ ') + '\n');
  }
  const val = function (k) {
    const hit = argv.filter(function (a) { return a.indexOf('--' + k + '=') === 0; })[0] || '';
    return hit.slice(k.length + 3);
  };
  const rel = val('path');
  const isDelete = argv.indexOf('--delete') >= 0;
  const isManifest = argv.indexOf('--manifest') >= 0;
  const recover = argv.includes('--recover');
  const registerSuite = argv.includes('--register-suite');
  const file = val('file');
  const domainRepair=val('domain-repair');
  const ruleScope=argv.some(s=>/^--rule-report(?:=|$)/.test(s));
  if(ruleScope) {
    try { require('./tenonrail-rule-sources.cjs').checkArgs(argv,taskId); }
    catch(error) { console.error('[规则精简] '+error.message);process.exit(7); }
  }
  /* 2026-11-30 路径优化（主人令：直写者正路不该比 Edit 多两步）：
     旧版只有 --file=<新内容文件>，必须先写临时文件再派发——这正是我以前绕过直写者用 Edit 的借口。
     新增两种一步到位的输入，产出端链路（记账/自证/提交/判据刷）完全不变：
       ① --content=<文本>      小改动直接内联（注意 shell 转义，含引号用 stdin）
       ② stdin（不传 --file/--content 时从 stdin 读）  大改动/含特殊字符用管道，无需临时文件
     ③ --file 原有方式保留（兼容已有调用方）。
     三者互斥优先级：--content > --file > stdin。 */
  const inline = val('content');
  if (!rel || (!isDelete && !recover && !registerSuite && !domainRepair && !file && !inline && process.stdin.isTTY)) {
    console.error('用法：node scripts/lib/tenonrail-machine-edit.cjs --path=<机器件> [--recover | --register-suite | --domain-repair=<原失败轮> | --delete | --file=<文件> | --content=<文本> | <stdin>] [--expect-source=<SHA-256|absent>] [--why=<理由>] [--manifest] [--dry-run]');
    process.exit(2);
  }
  let content = '';
  if (domainRepair && (inline || file)) {
    console.error('[修改口] 依赖声明由登记生成器重建，拒绝指定正文');
    process.exit(2);
  }
  if (!isDelete && !recover && !registerSuite && !domainRepair) {
    if (inline !== '') {
      content = inline;
    } else if (file) {
      try {
        const bytes=fs.readFileSync(file);
        // 以签入动作的任务重新读取锁定值，核对本次真正消费的字节。
        const contract=taskId && require('./tenonrail-console-gate.cjs').taskContract(ROOT,taskId);
        const expected=contract?.policy?.hashes?.[file];
        if(expected && require('node:crypto').createHash('sha256').update(bytes).digest('hex')!==expected){
          console.error('[修改口] 候选已偏离任务锁定哈希');process.exit(7);
        }
        content=bytes.toString('utf8');
      }
      catch (e) { console.error('[修改口] 读新内容文件失败：' + String(e && e.message || e)); process.exit(2); }
    } else {
      /* stdin 同步读（Windows 管道可靠） */
      try { content = fs.readFileSync(0, 'utf8'); }
      catch (e) { console.error('[修改口] 读 stdin 失败：' + String(e && e.message || e)); process.exit(2); }
    }
  }
  const started = performance.now();
  const input={ reportSelfCheck:true, path:rel, content, domainRepair, delete:isDelete, recover, registerSuite, successor:val('successor'),
    why:val('why'),expectSource:val('expect-source'),dryRun,manifest:isManifest };
  let closeRules;
  if(ruleScope) {
    try { closeRules=require('./tenonrail-rule-sources.cjs').stage({...input,ruleReport:val('rule-report')}); }
    catch(error) { console.error('[规则精简] '+error.message);process.exit(7); }
  }
  let r = machineEdit(input);
  let resultCode;
  if(closeRules) {
    try { r=closeRules(r);console.log('[规则精简] '+JSON.stringify(r.ruleReport)); }
    catch(error) { r={...r,ok:false,code:'rule-ledger',why:'总账未完成 '+error.message}; }
  }
  if(!runId)console.log((r.ok ? '[修改口] OK ' : r.committed ? '[修改口] 已入库未完工 ' : '[修改口] 拒 ') + (r.why || r.diff || ''));
  if (dryRun && r.implementation) console.log('[改法预览] ' + JSON.stringify(r.implementation));
  if (runId) {
    const sha = (r.seal && r.seal.sha) || '';
    /* L3（2026-12-08）：失败解释跟着回执走。
       fails 一直在（见 L636 的「收口红详情」），但只打在 stderr；
       任何只读回执的消费方都看不到，于是"错了为什么错"变成猜。 */
    const receipt = { project, taskId, runId, path: rel, ok: r.ok, changed: r.changed === true,
      sha: sha, committed: !!sha, code: r.code || '', files: r.files || (r.changed ? [rel] : []),
      fails: (r.seal && r.seal.fails) || r.fails || [],
      why: String(r.why || '').slice(0, 400) };
    receipt.timings = r.timings;
    if (r.implementation) receipt.implementation = r.implementation;
    if (r.implementation || r.notVerified) receipt.notVerified = r.implementation?.notVerified || r.notVerified;
    if (r.restoredHead) receipt.restoredHead = r.restoredHead;
    const verification = r.code==='selfcheck-failed' ? {status:'red',notes:[r.why],remaining:1} : summarizeBrush(r.brush);
    if (verification) {
      receipt.verification = verification;
      if (verification.status === 'red') {
        console.error('[修改口复验] 提交 ' + sha + ' 已收口，影响面的判据仍红 ' + verification.remaining + ' 处');
      } else if (verification.status === 'unverified') {
        console.error('[修改口复验] 提交 ' + sha + ' 已收口，影响面未验：' + verification.why);
      }
    }
    try {
      const readings = require('./tenonrail-task-readings.cjs');
      // 命令计时只进 wallMs/commandMs。后到的用量由读数器按项目、任务、派发回读。
      const commandMs = Math.round(performance.now() - started);
      receipt.band = {...bandOf(started),project,taskId,runId,commandMs};
      receipt.readings = readings.summarizeEdit(r, verification, commandMs);
      receipt.readings.timings = r.timings;
      try {
        const sample = readings.taskBand({project,taskId,runId,readings:receipt.readings});
        if (!sample || sample.project!==project || sample.taskId!==taskId || sample.runId!==runId)
          throw Error('读数与原派发身份不符');
        receipt.band = {...receipt.band,...sample,commandMs};
      } catch (error) {
        console.error('[修改口读数] 本次用量缺证：' + error.message);
      }
      if(receipt.implementation) receipt.readings.implementation=receipt.implementation;
      if(sha && project && taskId) {
        const result=require('./tenonrail-task-result.cjs');
        const key={project,taskId,runId,version:sha};
        const proposal=result.writer(key,receipt.readings,editExit(r));
        resultCode=require('./tenonrail-writer-exit.cjs').outcomeCode(editExit(r),proposal,key);
        receipt.taskResult=resultCode===editExit(r)?proposal:result.writer(key,receipt.readings,resultCode);
      }
    } catch (error) {
      // 输入原件不可核对时仍保留提交，但不能用成功退出掩盖分项证据缺失。
      if(sha && taskId && project)resultCode=editExit(r)||3;
      console.error('[修改口读数] 未能保存：' + error.message);
    }
    const handoffFailed=()=>{ if (sha&&taskId&&project)resultCode=editExit(r)||3; };
    if (process.env.TENONRAIL_NO_WORK_REPORT !== '1') {
      const signals = [];
      if (!r.ok && r.code !== 'ledger-fail' && r.code !== 'seal-error') {
        signals.push({kind:'tool-anomaly',target:rel,text:'改件未完成（'+(r.code || 'unknown')+'）：'+String(r.why || '').slice(0,240)});
      }
      if (r.code === 'ledger-fail' || r.code === 'seal-error') {
        signals.push({ kind: 'tool-anomaly', target: 'scripts/lib/tenonrail-machine-edit.cjs', text: r.why });
      }
      if (verification && verification.status === 'red') {
        signals.push({ kind: 'ship-suite-red', target: rel, text: '改件已提交，判据刷剩余 ' + verification.remaining + ' 处红' });
      }
      if (verification && verification.status === 'unverified') {
        signals.push({ kind: 'tool-anomaly', target: rel, text: '改件已提交，影响面未验：' + verification.why });
      }
      try {
        const report = require('./tenonrail-work-report.cjs').end({
          ...(receipt.taskResult?{project,taskId,version:sha,taskResult:receipt.taskResult}:{}),
          machine: 'machine-edit', phase: r.restoredHead ? 'restore' : 'commit', runId: runId, head: sha || r.restoredHead,
          ok: r.ok && !resultCode && !signals.length, signals: signals, next: r.ok && !resultCode && !signals.length ? '' : 'node scripts/tenonrail-console.cjs --status ' + runId,
        });
        if (!report.ok) {handoffFailed(); console.error('[直写者→进化机] ' + report.why);}
      } catch (e) {
        handoffFailed();
        console.error('[直写者→进化机] 收工账写不进：' + e.message);
      }
    }
    if(receipt.readings)try {
      require('./tenonrail-console-bus.cjs').record({ kind: 'task-readings', machine: 'tenonrail-machine-edit',
        project, taskId, runId, path: rel, readings: receipt.readings,
        ...(receipt.taskResult?{resultVersion:1,taskResult:receipt.taskResult}:{}) });
    } catch {
      handoffFailed();
      console.error('[修改口读数] 无法保存原单读数，保留原提交');
    }
    if(resultCode && receipt.ok) {
      receipt.ok=false;
      receipt.taskResult=receipt.readings?require('./tenonrail-task-result.cjs').writer(receipt,receipt.readings,resultCode):undefined;
      receipt.code='handoff-unverified';
      receipt.why='已提交，收工回执缺失或不一致';
    }
    console.log((receipt.ok ? '[修改口] OK ' : receipt.committed ? '[修改口] 已入库未完工 ' : '[修改口] 拒 ') + (receipt.why || r.diff || ''));
    console.log('[修改口回执] ' + JSON.stringify(receipt));
  }
  process.exit(resultCode??editExit(r));
}





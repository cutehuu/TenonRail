#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 意图与依赖管家（tenonrail-intent-keeper，2026-12-05 主人令）
 *
 * 病：每次加意图都要手改 console-intents.json，而它是入口依赖件，直写被 provenance 门拒，
 *     中控代码里的「意图表 N 族」也要同步改，两处容易卡。
 * 法：本件是意图清单与族计数的**唯一写入口**——同笔写 manifest + 中控族计数，写完跑中控自检，
 *     红就整笔回滚。新增意图只走：
 *       node scripts/tenonrail-intent-keeper.cjs --add clean --title=清脏件 --say=清脏件,清脏 --machine=tenonrail-clean-desk --family=clean --exec
 *     --remove <id>、--list、--sync、--self-check。
 *
 * 边界：只碰 console-intents.json 和 tenonrail-console.cjs 的族计数；不写别的入口契约。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const J = path.join(ROOT, 'regression/manifests/console-intents.json');
const C = path.join(ROOT, 'scripts/tenonrail-console.cjs');

function chmod(p, m) { try { fs.chmodSync(p, m); } catch (e) { /* ignore */ } }
function readJ() { return JSON.parse(fs.readFileSync(J, 'utf8')); }
function writeJ(j) { chmod(J, 0o666); fs.writeFileSync(J, JSON.stringify(j, null, 2) + '\n', 'utf8'); chmod(J, 0o444); }
function readC() { return fs.readFileSync(C, 'utf8'); }
function writeC(s) { chmod(C, 0o666); fs.writeFileSync(C, s, 'utf8'); }

function counts() {
  const j = readJ();
  const s = readC();
  const m = /意图表 (\d+) 族/.exec(s);
  const n = /INTENTS\.intents\.length === (\d+)/.exec(s);
  return { manifest: j.intents.length, label: m ? Number(m[1]) : null, check: n ? Number(n[1]) : null };
}

// 只从已审核的内部调用关系取旗标，不能把扫描到的未知参数整表列为内部。
function chainFlags(data,source,caller) {
  const rows=data.intents.filter(i=>i.id==='chain');
  const item=rows[0], flag='--only-cut';
  if (rows.length!==1 || item.machine!=='tenonrail-chain-run' || !Array.isArray(item.internalFlags)
      || (item.manualFlags||[]).includes(flag) || Object.hasOwn(item.slots,'only-cut')
      || !source.includes("args.includes('--only-cut')") || !caller.includes("'走链','--exec','--run','--only-cut'"))
    throw Error('走链内部参数缺对应调用，或与既有分类冲突');
  if (item.internalFlags.includes(flag)) return false;
  item.internalFlags.push(flag);
  return true;
}
// 项目件的 --exec 是本地别名。中控消费 --exec，只把 --write 传给项目写者。
function projectFlags(data,source) {
  const rows=data.intents.filter(i=>i.id==='projdoc');
  const item=rows[0], flag='--exec';
  if (rows.length!==1 || item.machine!=='tenonrail-project-edit' || !item.slots?.write
      || (item.internalFlags||[]).includes(flag) || Object.hasOwn(item.slots,'exec')
      || !source.includes("a === '--exec' || a === '--write'")) throw Error('项目件执行别名缺少对应写口或分类冲突');
  if ((item.manualFlags||[]).includes(flag)) return false;
  (item.manualFlags ||= []).push(flag);
  return true;
}
// 两条接管意图共用同一脚本。独立查询、移交回执和发布包的位置参数不属于 --take/--release 的普通参数。
function takeoverFlags(data,source) {
  const commands = ['--notice','--project-root','--is-taken','--detect','--project-profile'];
  const receipts = ['--export-draft-receipts','--receive-draft-receipt','--received-draft-receipts'];
  const checks = ['--draft-preview','--cut-readiness','--cut-replay','--release-preflight'];
  if (!commands.every(k=>source.includes("cmd === '"+k+"'")) ||
    !receipts.every(k=>source.includes("cmd === '"+k+"'")) ||
    !checks.every(k=>source.includes("'"+k+"':")) ||
    !source.includes("argv[2] === '--history'") || !source.includes("!argv.includes('--no-acl')") ||
    !source.includes("argv[0] === '--takeover' || argv[0] === '--release'") ||
    !source.includes('workflowCommand(qcmd, argv)') || !source.includes('queryCommand(qcmd, argv)'))
    throw Error('接管查询、工作流或位置参数入口变化，请先核对调用');
  let changed=false;
  for (const id of ['takeover','untakeover']) {
    const rows=data.intents.filter(i=>i.id===id);
    const item=rows[0];
    if (rows.length!==1 || item.machine!=='tenonrail-takeover' || !Array.isArray(item.manualFlags) ||
      !item.slots?.[id==='takeover'?'take':'release']) throw Error('接管意图与项目命令不对应');
    // --release=<项目> 属于取消接管。--release <项目> 与 --takeover <项目> 为发布包调用形式。
    const flags=[...commands,'--history',...checks,...receipts,'--takeover','--no-acl'];
    if (id==='takeover') flags.push('--release');
    for (const flag of flags) {
      if ((item.internalFlags||[]).includes(flag) || Object.hasOwn(item.slots,flag.slice(2)))
        throw Error('接管命令重复分类 '+flag);
      if (!item.manualFlags.includes(flag)) { item.manualFlags.push(flag); changed=true; }
    }
  }
  return changed;
}
function syncInternal() {
  const before=fs.readFileSync(J,'utf8'), data=JSON.parse(before);
  const input=file=>fs.readFileSync(path.join(__dirname,file),'utf8');
  const changes=[];
  if (chainFlags(data,input('tenonrail-chain-run.cjs'),input('tenonrail-knife-line.cjs'))) changes.push('格位内部 --only-cut');
  if (projectFlags(data,input('tenonrail-project-edit.cjs'))) changes.push('项目写者本地别名 --exec');
  if (takeoverFlags(data,input('tenonrail-takeover.cjs'))) changes.push('接管查询、发布包兼容命令与工作流');
  if (!changes.length) return '已同步';
  require('./lib/tenonrail-machine-ledger.cjs').writeTrackedJson(ROOT,'regression/manifests/console-intents.json',
    'tenonrail-intent-keeper','中控内部参数',data,{expectedBefore:before});
  return '已登记 '+changes.join('、');
}

function selfCheck() {
  const c = counts();
  const ok = c.manifest === c.label && c.label === c.check;
  const source="args.includes('--only-cut')", caller="'走链','--exec','--run','--only-cut'";
  const trial={intents:[{id:'chain',machine:'tenonrail-chain-run',slots:{},manualFlags:['--run'],internalFlags:[]}]};
  const rejects=(a,b)=>{try {chainFlags(trial,a,b);return false;}catch{return true;}};
  const project={intents:[{id:'projdoc',machine:'tenonrail-project-edit',slots:{write:'写入'}}]};
  const alias="a === '--exec' || a === '--write'";
  let blocked=false;
  try {projectFlags(project,'');} catch {blocked=true;}
  const sourceTake=fs.readFileSync(path.join(__dirname,'tenonrail-takeover.cjs'),'utf8');
  const sample=readJ();
  let missing=false;
  try {takeoverFlags(sample,sourceTake.replace("cmd === '--project-profile'","cmd === '--unknown'"));} catch {missing=true;}
  takeoverFlags(sample,sourceTake);
  const known=sample.intents.filter(i=>['takeover','untakeover'].includes(i.id));
  const checked=missing && !takeoverFlags(sample,sourceTake) &&
    known.every(i=>i.manualFlags.includes('--notice') && i.manualFlags.includes('--cut-replay') &&
      !i.manualFlags.includes('--unknown') && i.manualFlags.includes('--release')===(i.id==='takeover'));
  return {ok:ok && checked && blocked && projectFlags(project,alias) && !projectFlags(project,alias)
    && project.intents[0].manualFlags.join()==='--exec' && rejects('',caller) && rejects(source,'') && chainFlags(trial,source,caller)
    && !chainFlags(trial,source,caller) && trial.intents[0].manualFlags.join()==='--run',counts:c};
}

function opt(argv, name) {
  const a = argv.find(function (x) { return x.indexOf('--' + name + '=') === 0; });
  return a ? a.slice(name.length + 3) : '';
}

function add(argv) {
  if (!argv.includes('--exec')) throw new Error('拒绝写入：--add 须带 --exec（防误改意图表）');
  const id = argv[argv.indexOf('--add') + 1];
  if (!id || id.indexOf('--') === 0) throw new Error('缺意图 id');
  const title = opt(argv, 'title');
  const machine = opt(argv, 'machine');
  const family = opt(argv, 'family');
  const say = opt(argv, 'say').split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean);
  if (!title || !machine || !family || !say.length) throw new Error('须给 --title= --say= --machine= --family=');
  const jBefore = readJ();
  const cBefore = readC();
  const j = JSON.parse(JSON.stringify(jBefore));
  const idx = j.intents.findIndex(function (i) { return i.id === id; });
  const item = { id: id, title: title, say: say, machine: machine, family: family, long: false,
    slots: {}, guard: opt(argv, 'guard') || ('只做' + title + '；越界停'),
    forbid: opt(argv, 'forbid') || '禁止绕开登记面', reply: opt(argv, 'reply') || (title + '：<一句话>') };
  if (idx>=0 && j.intents[idx].machine===machine) {
    const current=j.intents[idx];
    Object.assign(item,{slots:current.slots,manualFlags:current.manualFlags,internalFlags:current.internalFlags,long:current.long});
  }
  if (idx >= 0) j.intents[idx] = item; else j.intents.push(item);
  writeJ(j);
  let s = cBefore.replace(/意图表 \d+ 族/, '意图表 ' + j.intents.length + ' 族')
    .replace(/INTENTS\.intents\.length === \d+/, 'INTENTS.intents.length === ' + j.intents.length);
  writeC(s);
  const sc = cp.spawnSync(process.execPath, [C, '--self-check'], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  if (sc.status !== 0) {
    writeJ(jBefore); writeC(cBefore);
    throw new Error('中控自检红，已回滚：' + String(sc.stdout || '').split(/\r?\n/).filter(function (l) { return /FAIL|不符/.test(l); }).slice(0, 3).join(' | '));
  }
  return { ok: true, id: id, n: j.intents.length };
}

function remove(argv) {
  if (!argv.includes('--exec')) throw new Error('拒绝写入：--remove 须带 --exec');
  const id = argv[argv.indexOf('--remove') + 1];
  const jBefore = readJ();
  const cBefore = readC();
  const j = JSON.parse(JSON.stringify(jBefore));
  j.intents = j.intents.filter(function (i) { return i.id !== id; });
  if (j.intents.length === jBefore.intents.length) throw new Error('不在册：' + id);
  writeJ(j);
  writeC(cBefore.replace(/意图表 \d+ 族/, '意图表 ' + j.intents.length + ' 族')
    .replace(/INTENTS\.intents\.length === \d+/, 'INTENTS.intents.length === ' + j.intents.length));
  const sc = cp.spawnSync(process.execPath, [C, '--self-check'], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  if (sc.status !== 0) { writeJ(jBefore); writeC(cBefore); throw new Error('自检红，已回滚'); }
  return { ok: true, id: id, n: j.intents.length };
}

function main() {
  const argv = process.argv.slice(2);
  if (!argv.length) {
    console.log('意图与依赖管家 tenonrail-intent-keeper');
    console.log('  --list / --sync（只读）/ --self-check');
    console.log('  --add <id> --title= --say= --machine= --family= [--guard= --forbid= --reply=] --exec');
    console.log('  --sync --exec（同步已核对的内部调用、本地别名与接管工作流）');
    console.log('  --remove <id> --exec');
    return 2;
  }
  try {
    if (argv.includes('--self-check')) {
      const r = selfCheck();
      console.log('[意图管家] ' + (r.ok ? '全绿' : '红') + ' 清单=' + r.counts.manifest + ' 标题=' + r.counts.label + ' 断言=' + r.counts.check);
      return r.ok ? 0 : 1;
    }
    if (argv.includes('--sync') && argv.includes('--exec')) {
      if (argv.length!==2) return 2;
      console.log('[意图管家] '+syncInternal());return 0;
    }
    if (argv.includes('--list') || argv.includes('--sync')) {
      readJ().intents.forEach(function (i) { console.log(i.id + ' | ' + i.title + ' | ' + i.machine + ' | ' + i.family); });
      return 0;
    }
    if (argv.includes('--add')) {
      const r = add(argv);
      console.log('[意图管家] 已登记 ' + r.id + '，共 ' + r.n + ' 族');
      return 0;
    }
    if (argv.includes('--remove')) {
      const r = remove(argv);
      console.log('[意图管家] 已移除 ' + r.id + '，共 ' + r.n + ' 族');
      return 0;
    }
    console.log('未知动作');
    return 2;
  } catch (e) {
    console.error('[意图管家] ' + e.message);
    return 7;
  }
}

module.exports = { counts, selfCheck, add, remove };
if (require.main === module) process.exit(main());

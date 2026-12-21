#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 脏件清台（tenonrail-clean-desk，2026-12-05 主人令）
 *
 * 一句话：脏件按类分派到对应能力，能清的当场清，只留"在途/半成品"并点名。
 * 不是新扫器——输入直接用入库机 `--plan` 的分桶，责任表就是各能力的分工：
 *   清扫机  垃圾/缓存/过期侧车
 *   临时根  .worktrees/_e-root/_ximu-seed 等本机根排除
 *   文档管家 未交付稿归档、已交付补索引
 *   入库机  ledger/machine-code/machine-doc 自动桶
 *   落刀机/写稿机  产品岛、产品规格、已开刀稿、未交付稿（在途/半成品）
 *   人      根上用户文件
 *
 *   node scripts/tenonrail-clean-desk.cjs --check   只读：按类出表
 *   node scripts/tenonrail-clean-desk.cjs --apply   清可清的，跑清扫机/临时根/文档管家/入库机，出残差
 *   node scripts/tenonrail-clean-desk.cjs --self-check
 *
 * 安全：只删/搬本表点名的脏件；已开刀稿、产品件、手刀、根上用户文件一律不碰，只报。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const ARCHIVE = path.join(ROOT, '..', 'tenonrail-clean-archive');

const JUNK_RE = /^(?:=|_pw_node_write\..*|_sdyt_.*\.tmp|err\.txt|docs\/wip\/_int\/_msg-.*\.txt|docs\/wip\/_netease-expand-preview\.gif)$/;
const STATE_RE = /\.(?:knife-)?state\.json$/;

function readHead(abs) {
  try { return fs.readFileSync(abs, 'utf8').slice(0, 4000); } catch (e) { return ''; }
}

function decide(it, ctx) {  /* ctx.phaseOf 可注入（自检用桩，生产读账） */
  const p = String(it.path || '').replace(/\\/g, '/');
  const c = ctx || {};
  const exists = c.exists || function (x) { return fs.existsSync(path.join(ROOT, x)); };
  const head = c.head || function (x) { return readHead(path.join(ROOT, x)); };
  const bucket = it.bucket;
  if (c.noDraft && (['block-deliver','block-state'].includes(bucket) || /^docs\/wip\/(?:_drafts\/|02-在途-)/.test(p)))
    return {action:'keep',why:'发版清台保留稿件、状态及审结'};
  if (c.active?.has(p.replace(STATE_RE,''))) return {action:'keep',why:'其他任务仍可继续，保留稿和状态'};
  if (bucket === 'skip') {
    if (JUNK_RE.test(p)) return { action: 'delete', why: '清扫机脏件表' };
    if (/^\.cursor\//.test(p)) return { action: 'keep', why: '本机规则（临时根已排除）' };
    return { action: 'keep', why: it.why || '按设计 skip' };
  }
  if (bucket === 'machine-code') {
    if (/^docs\/wip\/_int\/_msg-.*\.txt$/.test(p)) return { action: 'delete', why: '清扫机脏件表' };
    if (/^regression\/local\//.test(p)) return { action: 'seal', why: '入库机 machine-code 批' };
    return { action: 'keep', why: '机器件，交入库机' };
  }
  if (bucket === 'block-state') {
    const base = p.replace(STATE_RE, '');
    return exists(base)
      ? { action: 'keep', why: '配对稿还在，续跑要用' }
      : { action: 'delete', why: '配对稿已不在，侧车残渣' };
  }
  if (bucket === 'block-deliver') {
    /* 2026-12-07：显式放弃信号（文首 `放弃：<原因>`）→ 作废归档。
       未成稿与刚开的新稿机器分不开，所以放弃只能由人显式声明。 */
    if (require('./lib/tenonrail-draft-check.cjs').headAbandoned(head(p))) {
      return { action: 'move', why: '已放弃（放弃行在文首）：作废归档' };
    }
    /* 2026-12-07 修（第二个扫走审结的口）：本行按前缀搬 02-在途-*，把 02-在途-…-review.md
       也搬走了；而 §4.2-712 要求「在册已开刀」的稿必须有那份审结（归档臂那侧已修，这是另一处）。
       凡 -review.md / *.lock，若其稿仍在册已开刀，判 keep。 */
    if (/^docs\/wip\/02-在途-/.test(p)) {
      const name = String(p).split('/').pop();
      if (/(?:-review\.md|\.lock)$/i.test(name)) {
        let stillNeeded = false;
        try {
          const kp = require('./lib/tenonrail-knife-process.cjs');
          const stem = name.replace(/(?:-review\.md|-gap3\.lock|-check3\.lock)$/i, '');
          const planAbs = require('path').join(__dirname, '..', 'docs', stem + '.md');
          if (require('fs').existsSync(planAbs)) {
            const src = require('fs').readFileSync(planAbs, 'utf8');
            stillNeeded = kp.declaresOpened(src) && kp.needsProcess(require('path').join(__dirname, '..'), src);
          }
        } catch (eRv) { stillNeeded = false; }
        if (stillNeeded) return { action: 'keep', why: '在册已开刀稿的闸面件（审结/锁件）留树' };
      }
      return { action: 'move', why: '在途评审归档' };
    }
    /* 2026-12-07：原为裸子串 /已开刀/ —— 正文引用判据字面会被读成状态槽。
       tenonrail-draft-check.cjs 在 2026-11-16m 已修过这个教训（只认文首 headOpened），本件没同步；
       实测 17 件命中里 12 件是误读。改调同一权威判据，消除双份实现。
       另：已开刀 的语义是「可进终局校验」，不是「刀已落」。 */
    /* 2026-12-07 治本：相位只认事件账（docs/wip/_稿状态事件账.jsonl），稿面文字降为展示。
       账由 tenonrail-draft-route.readState 维护；readState 会把「稿面文字推出来的 landed」降级，
       所以 状态：已开刀 这类自述不再能冒充相位。注入 ctx.phaseOf 以便自检传桩。 */
    const phaseOf = (ctx && ctx.phaseOf) || function (rel) {
      try { return require('./lib/tenonrail-draft-route.cjs').readState(rel, ROOT).state; }
      catch (e) { return 'missing'; }
    };
    const phase = String(phaseOf(p) || 'missing');
    if (phase==='delivered') return {action:'keep',why:'已有交付凭据，按原任务核对施工与刀测'};
    if (phase === 'landed') {
      /* 2026-12-07 用户定性：刀已落之后只该有一条路——走交付手续收口。
         已开刀而未交付＝手续债（刀落了、账没结），必须点名，不能叫「在途」永久 keep。 */
      return { action: 'manual', why: '已开刀未交付：走写稿机 --deliver 收口（不是在途）' };
    }
    if (!exists(p)) return {action:'keep',why:'稿已不在，保留删除记录供原任务核对'};
    return { action: 'manual', why: '未开刀未交付：写稿机 --deliver 或文档管家归档' };
  }
  /* 2026-12-07：机器件出身闸已于 2026-11-30 退场——见 tenonrail-machine-ledger.cjs D 段：
     「产生端已收敛，不必再事后查账猜出身」，只保留 A/B 稿面与 C 产品件出身。
     这里仍在卡 machine-doc 的出身，是旧闸遗留；而 docs/03-参考-* 是参考文档、不是落刀稿，
     出身对它本就没有意义。改为交入库机的 machine-doc 自动桶（与 machine-code 同形）。 */
  if (bucket === 'machine-doc') return { action: 'seal', why: '入库机 machine-doc 批（机器件出身闸已退场）' };
  if (bucket === 'block-hand-knife') return { action: 'keep', why: '产品岛在途，走落刀机' };
  if (bucket === 'block-product') return { action: 'keep', why: '产品规格，走写稿机→落刀机' };
  if (bucket === 'block-binary') {
    return JUNK_RE.test(p) ? { action: 'delete', why: '已登记的预览残渣' }
      : { action: 'keep', why: '二进制文件须点名确认归属' };
  }
  if (bucket === 'block-handwrite') return { action: 'move', why: '作废待办归档' };
  if (bucket === 'block-unknown') return { action: 'manual', why: '根上用户文件，人处理' };
  if (bucket === 'ledger') return { action: 'seal', why: '入库机 ledger 批' };
  if (bucket === 'phantom') return { action: 'delete', why: '幻影' };
  return { action: 'manual', why: '未分类' };
}

function loadPlan() {
  const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-seal-machine.cjs'), '--plan', '--json'], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
  const s = String(r.stdout || '');
  const i = s.indexOf('{');
  if (i < 0) throw new Error('入库机 --plan 没输出 JSON');
  return JSON.parse(s.slice(i));
}

// 文件名与修改时间不能证明任务归属。只有稿归档臂核过受理、替代或施工凭据才可收走。
function rowsOf(plan, options={}) {
  const ctx={...options};
  const items=plan.items || [];
  if (!ctx.noDraft && !ctx.active && items.some(it=>/^docs\/wip\/_drafts\//.test(String(it.path).replace(/\\/g,'/')))) {
    ctx.active=require('./tenonrail-drafts-archiver.cjs').activeDrafts(require('./lib/tenonrail-console-bus.cjs').inspect(),
      require('./lib/tenonrail-work-report.cjs').read({machine:'kickoff'}));
  }
  return items.map(it=>{
    const rel=String(it.path || '').replace(/\\/g,'/');
    const d=decide(it,ctx);
    // 显式放弃也由归档臂统一处理，不能只搬走正文而留下旁件。
    if (d.action==='move' && /^docs\/wip\/_drafts\//.test(rel))
      return {path:rel,bucket:it.bucket,action:'keep',why:'交给稿归档臂同批核对正文、状态及旁件'};
    return {path:rel,bucket:it.bucket,...d};
  });
}

function breakdown(rows) {
  const residual=residualRows(rows);
  const groups={};
  for (const row of residual) {
    const key=row.bucket+'/'+row.action;
    groups[key]=(groups[key] || 0)+1;
  }
  return {scanned:rows.length,count:residual.length,groups,items:residual};
}

function cleanupLocalPath(rel) {
  const target = path.resolve(ROOT,rel);
  const relative = path.relative(ROOT,target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw Error('清台路径越界');
  const actual = fs.realpathSync(target);
  if (path.relative(path.join(fs.realpathSync(ROOT),relative),actual)!=='') {
    throw Error('文件归属其他工作区或经过链接');
  }
  return target;
}

function restoreProductAssets(file) {
  if (!require('./lib/tenonrail-writer.cjs').isWriter()) throw Error('产品素材恢复须交登记写者');
  const root = fs.realpathSync(require('./lib/tenonrail-paths.cjs').projectHome());
  const rels = [...new Set(fs.readFileSync(file,'utf8').replace(/^\uFEFF/u,'').split(/\r?\n/).filter(Boolean))];
  if (!rels.length || rels.some(rel=> !/^(?:assets|content|images)\/.+\.(?:gif|jpe?g|png|webp)$/iu.test(rel)
      || path.posix.normalize(rel)!==rel || rel.includes('\\') || rel.includes(':') || rel.includes('\0'))) {
    throw Error('只接恢复清单内的产品图片');
  }
  const {gitAt} = require('./lib/tenonrail-project-git.cjs');
  const staged = gitAt(root,['diff','--cached','--name-only','-z']);
  if (staged.status!==0) throw Error('读取产品暂存状态失败');
  const changes = new Set(staged.stdout.split('\0'));
  if (rels.some(rel=>changes.has(rel))) throw Error('恢复清单内有其他操作的暂存修改');
  const missing = rels.filter(rel=>{
    const target = path.join(root,rel);
    const parent = path.dirname(target);
    if (path.relative(parent,fs.realpathSync(parent)) !== '') throw Error('产品素材父目录经过链接');
    try {
      if (!fs.lstatSync(target).isFile()) throw Error('恢复路径已有非普通文件');
      return false;
    } catch (error) {
      if (error.code==='ENOENT') return true;
      throw error;
    }
  });
  if (!missing.length) return 0;
  const restored = gitAt(root,['checkout-index','-z','--stdin'],missing.join('\0')+'\0');
  if (restored.status!==0 || missing.some(rel=>!fs.existsSync(path.join(root,rel)))) {
    throw Error('按索引恢复素材失败：'+String(restored.stderr || '').trim().slice(-450));
  }
  return missing.length;
}


function moveOut(rel) {
  const abs = cleanupLocalPath(rel);
  const dstDir = path.join(ARCHIVE, new Date().toISOString().slice(0, 10));
  fs.mkdirSync(dstDir, { recursive: true });
  const to = path.join(dstDir, path.basename(abs));
  fs.copyFileSync(abs, to);
  try { fs.chmodSync(to, 0o666); } catch (e) { /* ignore */ }
  fs.unlinkSync(abs);
  return to;
}

function run(plan, rows, opts) {
  const noSeal = !!(opts && opts.noSeal);
  const done = [];
  rows.forEach(function (r) {
    if (r.action === 'delete') {
      let abs;
      try { abs = cleanupLocalPath(r.path); }
      catch (error) { done.push({p:r.path,a:'保留：'+error.message}); return; }
      try {
        fs.chmodSync(abs, 0o666);
      } catch (e) { /* 可能没权限，交给下面 */ }
      try { fs.unlinkSync(abs); done.push({ p: r.path, a: '删' }); }
      catch (e) { done.push({ p: r.path, a: '删失败:' + e.code }); }
    } else if (r.action === 'move') {
      try { done.push({ p: r.path, a: '搬到 ' + moveOut(r.path) }); }
      catch (e) { done.push({ p: r.path, a: '搬失败:' + e.code }); }
    }
  });
  /* 2026-12-10（主人令：发版链不能被进稿收口拖死）：`--no-draft` 跳过进稿收口——
     实测清台在此逐份跑 tenonrail-draft-selfcheck（分钟级/份），而发版只需清本仓脏件。 */
  if (!opts?.noDraft) {
  /* 进稿收口（2026-12-05 主人令：一键全清）：未开刀稿判齐，齐的写交付凭据，不齐留半成品。
     走写稿机导出的 deliverOne/finishDeliver，不绕过它的判据。 */
  try {
    const dm = require('./lib/tenonrail-draft-machine.cjs');
    let delivered = 0, kept = 0;
    rows.filter(function (r) { return r.bucket === 'block-deliver' && r.action === 'manual'; }).forEach(function (r) {
      try {
        /* 便宜判据先行：施工语言不齐的直接归半成品，不 spawn 贵判据（199 份里大多数止步于此）。 */
        const shell = require('./lib/tenonrail-plan-write-shell.cjs');
        const md = fs.readFileSync(path.join(ROOT, r.path), 'utf8');
        if (!shell.checkWriteDraft(md).ok) { kept += 1; return; }
        const v = dm.deliverOne(r.path, {});
        if (v && v.deliverable && v.exitCode === 0) { dm.finishDeliver(r.path, v); delivered += 1; }
        else kept += 1;
      } catch (eOne) { kept += 1; }
    });
    done.push({ p: '进稿收口', a: '交付 ' + delivered + '，留半成品 ' + kept });
  } catch (eDlv) { done.push({ p: '进稿收口', a: '失败' }); }
  } else { done.push({ p: '进稿收口', a: '跳过（--no-draft）' }); }
  /* 2026-12-10（主人令：发版链不能被系统缓存清扫拖死）：`--no-sweep` 跳过清扫机的系统缓存那一段——
     实测它把发版入口卡在清台上 5+ 分钟（扫 Cursor/WorkBuddy/TEMP），而发版只需要清本仓脏件。 */
  if (!opts?.noSweep) {
  /* 清扫机一轮 */
  try {
    const sw = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-sweep-machine.cjs'), '--once'], { cwd: ROOT, encoding: 'utf8', timeout: 300000 });
    done.push({ p: '清扫机 --once', a: 'exit=' + sw.status });
  } catch (e) { done.push({ p: '清扫机 --once', a: '失败' }); }
  } else { done.push({ p: '清扫机 --once', a: '跳过（--no-sweep）' }); }
  /* 临时根补排除 */
  try {
    const roots = require('./tenonrail-ephemeral-roots.cjs');
    const m = roots.apply();
    done.push({ p: '临时根 --apply', a: '补 ' + m.length + ' 项' });
  } catch (e) { done.push({ p: '临时根 --apply', a: '失败' }); }
  /* 稿归档臂（2026-12-05 主人令：清脏件一键全清）：撤稿/已交付/副本/claims/记录/残渣一次归档并分批提交。
     发版机静默模式（--no-seal）不跑，避免发版中改动稿。 */
  if (!noSeal && !opts?.noDraft) {
    try {
      const arch = require('./tenonrail-drafts-archiver.cjs');
      const a = arch.apply({ yes: true, safeOnly: !!(opts && opts.safeOnly) });
      done.push({ p: '稿归档臂', a: a.summary });
    } catch (eArch) { done.push({ p: '稿归档臂', a: '失败:' + String(eArch.message).slice(0, 80) }); }
  }
  /* 入库机：自动桶（ledger/machine-doc/machine-code）收口；发版机调用时 --no-seal 跳过（避免发版中提交） */
  if (!noSeal) {
    try {
      const sm = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-seal-machine.cjs'), '--text=入库'], { cwd: ROOT, encoding: 'utf8', timeout: 600000 });
      done.push({ p: '入库机 --text=入库', a: 'exit=' + sm.status });
    } catch (e) { done.push({ p: '入库机 --text=入库', a: '失败' }); }
  }
  /* 稿的归档由 tenonrail-drafts-archiver 按引用统一负责，这里不再按天数搬。 */
  return done;
}

function usage() {
  return [
    '脏件清台 tenonrail-clean-desk：按类分派，一键清可清的，残差点名',
    '  --check [--json] [--no-draft] 只读查看，JSON 逐件列归属、动作、理由及分组数，发版预演加 --no-draft',
    '  --apply      执行删/搬 + 清扫机 + 临时根 + 文档管家，再出残差（--no-seal 跳过入库机；--if-dirty 无垃圾即退）',
    '  --safe       归档只搬 delivered/void/junk（不碰在途轮次依赖的 claims/record/review），供落刀后安全收一次',
    '  --self-check',
  ].join('\n');
}

function main() {
  const argv = process.argv.slice(2);
  if (!argv.length) { console.log(usage()); return 2; }
  if (argv.includes('--json')) {
    if (!argv.includes('--check') || argv.some(a=>!['--json','--check','--no-draft'].includes(a))) return 2;
    console.log(JSON.stringify(breakdown(rowsOf(loadPlan(),{noDraft:argv.includes('--no-draft')}))));
    return 0;
  }
  if (argv.indexOf('--self-check') >= 0) {
    const checks = [];
    const t = function (n, ok) { checks.push({ n: n, ok: !!ok }); };
    t('账上 landed 判落刀稿（不认稿面文字）', decide({ path: 'docs/wip/_drafts/x.md', bucket: 'block-deliver' }, { exists: function () { return true; }, head: function () { return '状态：未开刀\n'; }, phaseOf: function () { return 'landed'; } }).action === 'manual');
    /* 2026-12-07 回归断言：正文引用「已开刀」三个字不算相位（原裸子串判据会把规范引文读成状态）。 */
    t('稿面写「已开刀」但账上没 landed ⇒ 不算落刀', decide({ path: 'docs/wip/_drafts/x.md', bucket: 'block-deliver' }, { exists: function () { return true; }, head: function () { return '状态：已开刀\n'; }, phaseOf: function () { return 'seeded'; } }).action === 'manual');
    t('放弃行在文首 ⇒ 判作废归档（move）', decide({ path: 'docs/wip/_drafts/x.md', bucket: 'block-deliver' },
      { exists: function () { return true; }, head: function () { return '放弃：需求已被新轮覆盖\n状态：未开刀\n'; },
        phaseOf: function () { return 'seeded'; } }).action === 'move');
    /* 2026-12-07：放弃是显式声明，正文里提到「放弃：」不算（只认行首）。 */
    t('正文提及放弃不算信号', decide({ path: 'docs/wip/_drafts/x.md', bucket: 'block-deliver' },
      { exists: function () { return true; }, head: function () { return '状态：未开刀\n正文里说 放弃：这句是引用\n'; },
        phaseOf: function () { return 'seeded'; } }).action === 'manual');
    t('未开刀未交付不删只点名', decide({ path: 'docs/wip/_drafts/x.md', bucket: 'block-deliver' }, { exists: function () { return true; }, head: function () { return ''; } }).action === 'manual');
    const siblings={items:[1,2].map(i=>({path:'docs/wip/_drafts/a-2026120609385'+i+'-33d56a.md',bucket:'block-deliver'}))};
    const test={active:new Set(),exists:()=>true,head:()=>'',phaseOf:()=> 'seeded'};
    const copies=rowsOf(siblings,test);
    t('同名双稿没有取代证明，旧稿与新稿均不得按时间搬走',copies.length===2 && copies.every(row=>row.action==='manual'));
    t('同名双稿仍在受理或已交付，清台不重交不归档',
      rowsOf(siblings,{...test,active:new Set([siblings.items[0].path]),phaseOf:()=> 'delivered'}).every(row=>row.action==='keep'));
    const noDraft=rowsOf({items:[...siblings.items,{path:siblings.items[0].path+'.state.json',bucket:'block-state'}]},
      {noDraft:true,head:()=>{throw Error('不能触碰稿件');},exists:()=>false});
    t('发版跳过稿件覆盖第一遍及复查，缺配对旁件也不得删',noDraft.length===3 && noDraft.every(row=>row.action==='keep'));
    const audit=breakdown(noDraft);
    t('残差逐项可查且分类总数守恒',audit.count===3 && audit.groups['block-deliver/keep']===2
      && audit.groups['block-state/keep']===1 && audit.items.every(row=>row.path && row.why));
    t('侧车配对删/留', decide({ path: 'docs/wip/_drafts/a.md.state.json', bucket: 'block-state' }, { exists: function () { return false; } }).action === 'delete');
    t('_int/_msg 判垃圾', decide({ path: 'docs/wip/_int/_msg-1.txt', bucket: 'machine-code' }, {}).action === 'delete');
    t('产品岛不碰', decide({ path: 'tools/vue-home/x.js', bucket: 'block-hand-knife' }, {}).action === 'keep');
    t('产品二进制不按残渣清除，登记预览仍清',
      decide({ path:'assets/tenonrail-splash-mark.png',bucket:'block-binary' },{}).action==='keep'
      && decide({ path:'content/avasuiji/1.webp',bucket:'block-binary' },{}).action==='keep'
      && decide({ path:'docs/wip/_netease-expand-preview.gif',bucket:'block-binary' },{}).action==='delete');
    const { classifyPath } = require('./lib/tenonrail-seal-bucket.cjs');
    const product = 'content/js/new.js';
    const backup = 'docs/历史方案/旧案-待核文件/改前/scripts/old.cjs';
    const real = 'docs/历史方案/新文档.md';
    const ctx = { productJunctions: new Set(['content']), untrackedSet: { [product]: true, [backup]: true, [real]: true } };
    const rows = rowsOf({ items: [product, backup, real].map(rel => classifyPath(rel, ctx)) });
    t('产品兼容联接与归档副本保留原归属，实际新文档仍进入残差',
      rows[0].bucket === 'skip' && rows[1].bucket === 'skip'
      && residualRows(rows).length === 1 && residualRows(rows)[0].path === real);
    t('无登记产品联接时不跳过同名目录', classifyPath(product, { ...ctx, productJunctions: new Set() }).bucket !== 'skip');
    const bad = checks.filter(function (c) { return !c.ok; });
    checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.n); });
    return bad.length ? 1 : 0;
  }
  const restoreAssets = argv.find(arg=>arg.startsWith('--restore-product-assets='));
  if (restoreAssets) {
    try {
      console.log('[清台] 从登记项目 Git 索引恢复 '+restoreProductAssets(restoreAssets.slice('--restore-product-assets='.length))+' 个缺失素材');
      return 0;
    } catch (error) { console.error('[清台] '+error.message); return 7; }
  }
  const revokes = argv.filter(function (a) { return a.indexOf('--revoke=') === 0; }).map(function (a) { return a.slice(9); });
  if (revokes.length) {
    /* 2026-12-07 主人令：真落刀后稿必须有去处；未成稿的存量稿也必须点名清掉。
       只做点名撤稿，不给全局一刀切（那会误伤刚开的新稿）。moveOut 复制后删，可回溯。 */
    const why = (argv.filter(function (a) { return a.indexOf('--why=') === 0; })[0] || '').slice(6) || '点名撤稿';
    const moved = [];
    revokes.forEach(function (rel) {
      try { moved.push(moveOut(rel)); } catch (e) { console.error('[清台] 撤不动 ' + rel + '：' + e.message); }
    });
    console.log('[清台] 点名撤稿 ' + moved.length + ' 件（' + why + '）');
    return moved.length === revokes.length ? 0 : 1;
  }
  /* 2026-12-07：审结落盘 + 锁重签的正规转发口。docs/wip 的写权限在中控进程身上，
     裸进程跑归档臂 sealReview 一样 EPERM（实测），所以由清台机（中控「清脏件」）转发。 */
  /* 2026-12-07：从 git 恢复被删的审结（等价 git checkout；该目录 ACL 不允许，只能由本链写回）。 */
  const wpArgs = argv.filter(function (a) { return a.indexOf('--write-path=') === 0; }).map(function (a) { return a.slice('--write-path='.length); });
  if (wpArgs.length) {
    const bad = [];
    wpArgs.forEach(function (spec) {
      const x = require('./tenonrail-drafts-archiver.cjs').writePathFrom(spec);
      if (x.ok) console.log("[清台] 已写 " + x.rel + "（" + x.bytes + " 字）"); else bad.push(x.rel + ":" + x.why);
    });
    return bad.length ? 1 : 0;
  }
  const delArgs = argv.filter(function (a) { return a.indexOf('--delete-path=') === 0; }).map(function (a) { return a.slice('--delete-path='.length); });
  if (delArgs.length) {
    const bad = [];
    delArgs.forEach(function (rel) {
      const x = require('./tenonrail-drafts-archiver.cjs').deletePath(rel);
      if (x.ok) console.log("[清台] 已删 " + rel); else bad.push(x.why);
    });
    return bad.length ? 1 : 0;
  }
  const rpArgs = argv.filter(function (a) { return a.indexOf('--restore-path=') === 0; }).map(function (a) { return a.slice('--restore-path='.length); });
  if (rpArgs.length) {
    const bad = [];
    rpArgs.forEach(function (rel) { const x = require('./tenonrail-drafts-archiver.cjs').restorePathFromHead(rel); if (!x.ok) bad.push(x.why); });
    console.log('[清台] 从 HEAD 恢复 ' + (rpArgs.length - bad.length) + ' 件' + (bad.length ? '；失败：' + bad.join(' | ') : ''));
    return bad.length ? 1 : 0;
  }
  const restoreArg = argv.filter(function (a) { return a.indexOf('--restore-review=') === 0; })[0];
  if (restoreArg) {
    const r = require('./tenonrail-drafts-archiver.cjs').restoreReviewFromGit(restoreArg.slice('--restore-review='.length));
    if (!r.ok) { console.error('[清台] 审结未恢复：' + r.why); return 1; }
    console.log('[清台] 审结已从 git 恢复 ' + r.rel + '（' + r.bytes + ' 字节，取自 ' + String(r.from).slice(0, 10) + '）');
    return 0;
  }
  const sealArg = argv.filter(function (a) { return a.indexOf('--seal-review=') === 0; })[0];
  if (sealArg) {
    const planRel = sealArg.slice('--seal-review='.length);
    const from = (argv.filter(function (a) { return a.indexOf('--from=') === 0; })[0] || '').slice(7);
    const r = require('./tenonrail-drafts-archiver.cjs').sealReview(planRel, from);
    if (!r.ok) { console.error('[清台] 审结未落盘：' + r.why); return 1; }
    console.log('[清台] 审结已落盘 ' + r.wrote + '；锁已重签 ' + JSON.stringify(r.resigned) + ' → plan_blob=' + r.blob);
    return 0;
  }
  const apply = argv.indexOf('--apply') >= 0;
  const plan = loadPlan();
  const policy={noDraft:argv.includes('--no-draft')};
  const rows = rowsOf(plan,policy);
  if (argv.indexOf('--if-dirty') >= 0 && !rows.some(function (r) { return r.action === 'delete' || r.action === 'move'; })) {
    console.log('[清台] 无垃圾可清');
    return 0;
  }
  const by = {};
  rows.forEach(function (r) { by[r.action] = (by[r.action] || 0) + 1; });
  console.log('[清台] 共 ' + rows.length + ' 件：' + Object.keys(by).map(function (k) { return k + '=' + by[k]; }).join(' '));
  rows.filter(function (r) { return r.action !== 'keep' && r.action !== 'seal'; }).slice(0, 20)
    .forEach(function (r) { console.log('  [' + r.action + '] ' + r.path + ' —— ' + r.why); });
  if (!apply) return 0;
  const done = run(plan, rows, {
    noSeal: argv.includes('--no-seal'),
    noDraft: argv.includes('--no-draft'),
    noSweep: argv.includes('--no-sweep'),
    safeOnly: argv.includes('--safe'),
  });
  done.forEach(function (d) { console.log('  ' + d.a + '  ' + d.p); });
  const again = rowsOf(loadPlan(),policy);
  const left = residualRows(again);
  console.log('[残差] '+left.length+' 件 '+JSON.stringify(breakdown(again).groups));
  left.slice(0, 20).forEach(function (r) { console.log('  [' + r.action + '] ' + r.path + ' —— ' + r.why); });
  return 0;
}

function residualRows(rows) {
  return rows.filter(row => row.action === 'manual' || row.action === 'seal'
    || (row.action === 'keep' && row.bucket !== 'skip'));
}

module.exports = { decide, loadPlan, rowsOf, residualRows };
if (require.main === module) process.exit(main());

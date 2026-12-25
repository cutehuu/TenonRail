'use strict';
/**
 * 落刀机的路线单源 + 状态机（2026-11-24 主人令：落刀机也要同一套，只留一条路）
 *
 * 病（主人观察到的）：落刀时 agent 会"停下来想"——因为落刀机有多个入口、每个入口自己判断
 * 「现在能不能开、要不要 --supervisor、红了要不要派生维修稿」，规则散在 kickoff-cut／knife-machine／
 * knife-tester／emu-gate 各处，于是只能临场猜。
 *
 * 本件把「稿 → 刀」的状态与唯一路线收成一份表：
 *   draft-delivered  稿已交付（有凭据）        → 允许 open（kickoff-cut）
 *   draft-not-green  稿没交付绿                → 拒绝 open，指路回写稿机
 *   opened           已开刀（状态：已开刀／相位账） → 允许 test
 *   applied          已 apply（刀账有 apply）    → 允许 test
 *   tested-green     测绿                        → 允许 close
 *   tested-red       测红                        → 允许 derive（派生维修稿）
 *   closed           已结案                      → 只允许 renew/新一刀
 *
 * 用法：
 *   node scripts/lib/tenonrail-knife-route.cjs <稿>                 打印状态 + 唯一下一步
 *   node scripts/lib/tenonrail-knife-route.cjs <稿> --intent=open    该迁移是否允许（0 / 7）
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const STATE_SUFFIX = '.knife-state.json';

const ROUTE = {
  open: 'node scripts/tenonrail-kickoff-cut.cjs --supervisor <稿>（交付绿后监督可自决开工；末步 knife-test→emu-gate）',
  test: 'node scripts/tenonrail-knife-tester.cjs（或 kickoff 末步自动跑的 knife-test）',
  derive: 'node scripts/tenonrail-kickoff-cut.cjs --supervisor <维修稿>（测红派生维修稿，不是原地改产品）',
  close: '结案：docs/wip/_knife-test/*.jsonl 记绿；产品刀再在模拟器上验一遍',
  renew: 'node scripts/tenonrail-draft-machine.cjs --renew <稿>（改稿＝重钉，不是原地改产品）',
};

function draftPath(rel) { return path.resolve(process.cwd(), String(rel || '')); }
function statePath(rel) { return draftPath(rel) + STATE_SUFFIX; }
function read(rel) { try { return fs.readFileSync(draftPath(rel), 'utf8'); } catch (e) { return ''; } }

function sameAttempt(cut,id,testAt,reportAt) {
  const start=cut.findLast(r=>r.runId===id && r.kind==='dry'),end=cut.at(-1);
  return !!start && end.runId===id && end.kind==='completed' && end.exitCode===0 &&
    Date.parse(start.at)<=Date.parse(testAt) && Date.parse(testAt)<=Date.parse(reportAt) &&
    Date.parse(reportAt)<=Date.parse(end.at);
}

// 刀测通过先于正式收工。只有同稿、同一轮完成且实际交付仍在时才允许路线结案。
function confirmedClose(plan,test) {
  if (!/^docs\/wip\/_drafts\/[^/]+\.md$/.test(plan) || test.plan!==plan ||
      test.phase!=='knife-close' || test.pass!==true || !/^[a-f0-9]{40,64}$/.test(test.head || '')) return false;
  const report=require('./tenonrail-work-report.cjs').read({machine:'kickoff'}).findLast(r=>r.recovery?.draft===plan);
  const proof=report?.recovery, id=proof?.consoleRunId;
  if (!report?.ok || proof?.state!=='cut-verified' || !id || proof.cutEvidence?.machineSha!==test.head) return false;
  const project=require('./tenonrail-paths.cjs').currentProject()?.project;
  if (!project || report.project!==project) return false;
  if (!require('./tenonrail-kickoff-cut.cjs').validateCutEvidence(proof.cutEvidence,proof.commit)) return false;
  const book=require('./tenonrail-console-bus.cjs').inspect();
  const taskId=book.rows.findLast(r=>r.project===project && r.kind==='draft-accepted' && r.plan===plan)?.taskId;
  const cut=book.rows.filter(r=>r.project===project && r.taskId===taskId && r.intentId==='cut');
  if (!taskId || !sameAttempt(cut,id,test.at,report.at)) return false;
  const receipts=require('./tenonrail-cut-receipts.cjs');
  if (!receipts.completedCut(book,project,taskId,plan,id) ||
      receipts.recordedCut(taskId,project,plan,{runId:id})?.productHead!==proof.commit) return false;
  const saved=require('./tenonrail-project-git.cjs').gitAt(ROOT,['--no-replace-objects','show',test.head+':'+plan]);
  return saved.status===0 && saved.stdout.replace(/\r\n/g,'\n')===read(plan).replace(/\r\n/g,'\n') && appliedOf(plan);
}

/** 刀账：兼容旧 ok 记录；新 pass 记录不能单独代替本轮收工。 */
function knifeTestOf(rel) {
  const dir = path.join(ROOT, 'docs', 'wip', '_knife-test');
  let files = [];
  try { files = fs.readdirSync(dir).filter(function (f) { return /\.jsonl$/.test(f); }); } catch (e) { return ''; }
  const base = path.basename(String(rel));
  const plan=path.relative(ROOT,draftPath(rel)).split(path.sep).join('/');
  let last = '';
  files.forEach(function (f) {
    let t = '';
    try { t = fs.readFileSync(path.join(dir, f), 'utf8'); } catch (e) { return; }
    t.split(/\r?\n/).filter(Boolean).forEach(function (l) {
      if (l.indexOf(base) < 0) return;
      try {
        const r = JSON.parse(l);
        if (r?.plan && r.plan!==plan && r.plan!==String(rel) && r.plan!==base) return;
        if (r?.plan===plan && typeof r.pass==='boolean' && ['knife-close','knife-blocked'].includes(r.phase)) {
          last = r.phase==='knife-blocked' && !r.pass ? 'red' : r;
        } else if (r && (r.ok === true || r.ok === false)) last = r.ok ? 'green' : 'red';
      } catch (e) { /* 坏行跳过 */ }
    });
  });
  if (typeof last==='string') return last;
  try { return confirmedClose(plan,last) ? 'green' : ''; }
  catch { return ''; }
}

/** 稿里的落刀正文块（`块 N[（拍板 M）]：`路径`。原文：`＋围栏＋`换成：`＋围栏）。
 *  2026-11-28 根修：块头正则从写死的 `块 N：` 放宽到机器真实产出形态 `块 N（拍板 M）：`。
 *  真凶：写稿机 draftLandBlock（tenonrail-draft-analyze.cjs:504）为拍板对账写 `块 1（拍板 1）：`，
 *  本判据只认 `块 1：` ⇒ 解析 0 块 ⇒ appliedOf 回落账本 hash ⇒ 旧刀同名件的 apply 被读成
 *  「这一稿已开刀」⇒ 新稿出生即 opened、kickoff exit 7。产生端与消费端块头各写各的，这里对齐。
 *  其它形态（精确实现里的 diff）仍返回空，由账本兜底。 */
function landBlocks(src) {
  const sec = (String(src || '').replace(/\r\n/g,'\n').match(/## 落刀正文[^\n]*\n([\s\S]*?)(?=\n## |\s*$)/) || [])[1] || '';
  const out = [];
  const re = /块\s*\d+\s*(?:（拍板\s*\d+\s*）)?\s*[：:]\s*`([^`]+)`[^\n]*?原文[：:]\s*\n+```[a-zA-Z]*\n([\s\S]*?)\n```\s*\n+换成[：:]\s*\n+```[a-zA-Z]*\n([\s\S]*?)\n```/g;
  let m;
  while ((m = re.exec(sec))) {
    out.push({
      file: String(m[1]).replace(/\\/g, '/'),
      oldText: String(m[2]).replace(/\r\n/g, '\n'),
      newText: String(m[3]).replace(/\r\n/g, '\n'),
    });
  }
  return out;
}

/** 刀账：机器写账里有没有该稿的 apply（**真开刀的真相在账上，不在稿面**）
 *  2026-11-25b（全机审查 K1）：原实现拿**稿路径**做子串匹配账里的 path，
 *  而账记的是**产品文件路径**（content/…／includes/…），永不命中 ⇒ "已开刀"永远判不出。
 *  改为：稿面 `本刀产品文件清单` → 产品件集合 → 账里 apply 的 path 命中任一即已开刀。
 *  解析口径与 tenonrail-knife-machine.productFiles() 同源（行首锚 + 顿号分隔）。
 *
 *  2026-11-25c（本轮实证，仍是同一个错的两个方向）：只按**产品件路径**命中账里的 apply
 *  同样不成立——同名件在 11-19／11-24 被别的刀落过（`content/js/native/native-ota.js`、
 *  `includes/tenonrail_release_channel.php`），于是这份**新稿**一出生就被读成「已开刀」，
 *  kickoff 直接 exit 7（实测本稿 4 件里 3 件有旧 apply 记录）。账里的 hash 也不够：
 *  旧刀落完没再动过的件 hash 与盘上一致，一样误判。
 *  按原文与换文共同判定。删行时换文可能早已是原文的一部分，插入时原文可能仍在换文内部。
 *  与执行替换共用同一判断。只有无块形态的旧稿才查账本 hash。 */
function appliedOf(rel) {
  try {
    const src = read(rel);
    if (!src) return false;
    const blocks = landBlocks(src);
    if (blocks.length) {
      return blocks.every(function (b) {
        if (!b.newText) return false;
        const abs = require('./tenonrail-paths.cjs').absOf(b.file);
        let txt = '';
        try { txt = fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n'); } catch (eRead) { return false; }
        return require('./tenonrail-knife-machine.cjs').replacementApplied(txt,b);
      });
    }
    const m = String(src).match(/^本刀产品文件清单[：:]\s*([^\n]+)/m);
    const products = m ? m[1].split(/[、,，]/).map(function (s) {
      return s.trim().replace(/[。．.]+$/, '');
    }).filter(function (s) { return require('./tenonrail-product-surface.cjs').isDraftProductPath(s) || /^tools\//.test(s); }) : [];
    if (!products.length) return false;
    const mg = require('./tenonrail-machine-ledger.cjs');
    const applied = mg.readLedger(ROOT).filter(function (r) {
      return r && r.action === 'apply' && r.hash;
    }).map(function (r) {
      return { path: String(r.path || '').replace(/\\/g, '/'), hash: String(r.hash) };
    });
    return products.some(function (p) {
      const now = mg.hashOfFile(ROOT, p);
      if (!now) return false;
      return applied.some(function (a) { return a.path === p && a.hash === now; });
    });
  } catch (e) { return false; }
}

/** 稿面产品件在工作树／暂存面里还是脏的 ⇒ 这一刀的 apply 还没入库（链停在中途）。
 *  2026-11-25 第二轮实证：apply 成功、commit 被入库机 verify 的超时缺陷挡住 ⇒ 状态被读成
 *  opened，`open` 被拒，续跑只能派生维修稿——把「落了一半」和「落完入库了」混成同一态。
 *  判据只看稿面清单里的产品件在 git 里有没有未提交改动。 */
function productsDirty(rel) {
  try {
    const src = read(rel);
    const m = String(src).match(/^本刀产品文件清单[：:]\s*([^\n]+)/m);
    const products = m ? m[1].split(/[、,，]/).map(function (s) {
      return s.trim().replace(/[。．.]+$/, '');
    }).filter(function (s) { return require('./tenonrail-product-surface.cjs').isDraftProductPath(s) || /^tools\//.test(s); }) : [];
    if (!products.length) return false;
    const r = require('child_process').spawnSync('git', ['status', '--porcelain', '--'].concat(products), {
      cwd: require('./tenonrail-paths.cjs').projectHome() || ROOT, encoding: 'utf8',
    });
    if (!r || r.status !== 0) return false;
    return String(r.stdout || '').trim().length > 0;
  } catch (e) { return false; }
}

// 产品提交已落、机器入库或守卫中断时，只准续接同一稿的后半程。没有本轮证据就不开放重入。
function pendingSplitCommit(rel) {
  const draft=String(rel).replace(/\\/g,'/');
  const root=require('./tenonrail-paths.cjs').projectHome();
  if (!root || !path.relative(ROOT,root) || !/^docs\/wip\/_drafts\/[^/]+\.md$/.test(draft)) return '';
  const history=require('./tenonrail-work-report.cjs').read({machine:'kickoff'}).filter(row=>row.recovery?.draft===draft);
  const log=require('./tenonrail-console-bus.cjs').inspect();
  if (log.readError || log.damagedLines.length || !require('./tenonrail-deliver-receipt.cjs').verify(draft).ok) return '';
  const project=require('./tenonrail-paths.cjs').currentProject()?.project;
  const wanted=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION || '{}').taskId;
  let last=null, stopped=null, run=null;
  for (const row of history.slice().reverse()) {
    const rec=row.recovery, proof=rec?.cutEvidence;
    // 本刀复验中断允许重进提交后的核验段，沿用同一稿、同一产品提交。绝不以此重开产品刀。
    const recheck=rec?.step==='cut-evidence' && proof?.verified===false && proof.sync?.complete===true
      && /^[a-f0-9]{40,64}$/.test(rec.commit || '') && rec.commit===proof.productSha
      && proof.sync.productSha===rec.commit;
    if (row.ok || rec?.state!=='cut-stopped' || (!recheck && !['commit','cut-guard'].includes(rec.step))
      || !rec.consoleRunId) continue;
    const found=log.rows.findLast(r=>r.runId===rec.consoleRunId && r.intentId==='cut' && r.kind==='failed');
    if (!found?.taskId || found.project!==project || (wanted && found.taskId!==wanted)
      || log.rows.some(r=>r.kind==='skill-cancelled' && r.project===project && r.taskId===found.taskId)
      || log.rows.findLast(r=>r.kind==='draft-accepted' && r.project===project && r.taskId===found.taskId)?.plan!==draft) continue;
    last=row; stopped=rec; run=found; break;
  }
  if (!last) return '';
  const git = args => require('node:child_process').spawnSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true});
  const head=git(['log','-1','--format=%H%n%s']);
  const [sha,subject]=String(head.stdout||'').trim().split(/\r?\n/);
  if (head.status!==0 || !/^[a-f0-9]{40,64}$/.test(sha) || subject!=='落刀产品：'+path.basename(draft,'.md')
    || (last.recovery.commit && !sha.startsWith(last.recovery.commit))) return '';
  const diff=git(['diff-tree','--no-commit-id','--name-only','-r','-z',sha]);
  const files=String(diff.stdout||'').split('\0').filter(Boolean);
  const declared=require('./tenonrail-plan-cut-guard.cjs').parseProductList(read(draft));
  if (diff.status!==0 || !files.length || !declared.length || !files.every(f=>declared.includes(f))) return '';
  const state=git(['status','--porcelain','--',...declared]);
  if (state.status!==0 || state.stdout.trim() || !require('./tenonrail-plan-commit.cjs').assertProductFilesForCut(draft,files).ok) return '';
  return sha;
}

function pendingCutGuard(rel,md) {
  const draft = String(rel).replace(/\\/g,'/');
  const {read} = require('./tenonrail-work-report.cjs');
  const history = read({machine:'kickoff'}).filter(row=>row.recovery?.draft === draft);
  if (history.at(-1)?.ok) return false;
  const last = history.slice(history.findLastIndex(row=>row.ok)+1).findLast(row=>row.recovery.step === 'cut-guard');
  if (!last) return false;
  const files = require('./tenonrail-plan-cut-guard.cjs').parseProductList(md);
  if (!files.length) return false;
  const git = args => require('node:child_process').spawnSync('git',args,{cwd:ROOT,encoding:'utf8'});
  const committed = git(['log','--format=%H','--',draft]);
  if (committed.status !== 0) return false;
  const declared = last.recovery.commit;
  if (declared && !/^[a-f0-9]{7,64}$/.test(declared)) return false;
  for (const sha of committed.stdout.trim().split(/\s+/)) {
    if (!/^[a-f0-9]{40,64}$/.test(sha)) continue;
    if (declared && git(['merge-base','--is-ancestor',sha,declared]).status !== 0) continue;
    const paths = git(['-c','core.quotepath=false','diff-tree','--no-commit-id','--name-only','-r','-z',sha]);
    if (paths.status !== 0) return false;
    const changed = new Set(paths.stdout.split('\0'));
    if (!changed.has(draft) || !files.every(file=>changed.has(file))) continue;
    return git(['diff','--quiet',sha,'HEAD','--',...files]).status === 0;
  }
  return false;
}

/** 从稿面 + 刀账重建刀的状态 */
// 与原单核对完整批次，只返回可重入的位置，不给写入授权。写入仍由原中控核对之后另行派发。
function pendingBatch(plan,taskId) {
  const batch=require('./tenonrail-knife-batch.cjs');
  const scope=require('./tenonrail-draft-anchor-scope.cjs');
  const project=require('./tenonrail-paths.cjs').currentProject();
  const home=project?.projectHome;
  if(!home || !project.project || !taskId || !batch.queued(home))return null;
  const book=require('./tenonrail-console-bus.cjs').inspect();
  if(book.readError || book.damagedLines.length || !/^docs\/wip\/_drafts\/[^/\\]+\.md$/.test(plan))
    throw Error('无法核对落刀任务与原稿');
  const rows=book.rows.filter(r=>r.taskId===taskId && r.project===project.project);
  const accepted=rows.findLast(r=>r.kind==='draft-accepted');
  if(!accepted?.runId || accepted.plan!==plan || rows.some(r=>r.kind==='skill-cancelled'
    || r.kind==='draft-superseded' && r.previousPlan===plan))throw Error('原任务已撤销或换稿');
  const file=scope.localTarget(path.resolve(__dirname,'../..'),plan);
  const md=fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n');
  const head=require('./tenonrail-project-git.cjs').gitAt(home,['--no-replace-objects','rev-parse','HEAD']);
  if(head.status!==0)throw Error('无法确认产品基准');
  const grant=[project.project,taskId,accepted.runId,plan,head.stdout.trim()];
  const report=require('./tenonrail-knife-machine.cjs').inspect(md,home);
  if(!report.ok || !report.reviewed?.length)throw Error('当前稿与待续差异不符');
  return batch.position(home,report.reviewed,batch.identityOf(grant,md));
}


function inferState(rel) {
  const src = read(rel);
  if (!src) return 'missing-draft';
  const delivered = /交付：\s*绿|写作成稿：\s*齐/.test(src);
  const applied = appliedOf(rel);
  const tested = knifeTestOf(rel);
  if (tested === 'green') return 'tested-green';
  if (tested === 'red') return 'tested-red';
  /* apply 已落但产品件还没入库 ⇒ 链停在中途，允许再 open（续跑会跳过已完成步，只补入库＋测）。 */
  if (applied && delivered) return productsDirty(rel) ? 'opened-uncommitted' : 'opened';
  if (!delivered) return 'draft-not-green';
  return 'draft-delivered';
}

const ALLOWED = {
  'missing-draft': [],
  'draft-not-green': ['renew'],
  'draft-delivered': ['open'],
  'opened-uncommitted': ['open', 'test'],
  opened: ['test', 'derive'],
  'tested-red': ['derive', 'renew'],
  'tested-green': ['close'],
  closed: ['renew'],
};

function readState(rel) {
  const now = inferState(rel);
  let cache = null;
  try { cache = JSON.parse(fs.readFileSync(statePath(rel), 'utf8')); } catch (e) { cache = null; }
  const meta = (function () {
    const head = read(rel).split(/\r?\n/).slice(0, 30).join('\n');
    const g = /体裁：\s*([^\s|]+)/.exec(head);
    return { genre: g ? g[1].trim() : '' };
  })();
  const out = Object.assign({}, cache, {
    plan: String(rel), genre: meta.genre, state: now, allowed: now === 'opened' && (pendingSplitCommit(rel) || pendingCutGuard(rel,read(rel))) ? ['open'] : ALLOWED[now] || [],
    updated: new Date().toISOString(),
  });
  try { fs.writeFileSync(statePath(rel), JSON.stringify(out, null, 2) + '\n', 'utf8'); } catch (e) { /* 写不进不挡 */ }
  return out;
}

function checkMove(rel, intent) {
  const st = readState(rel);
  const want = String(intent || '');
  if (want==='open' && st.allowed.includes(want)) {
    const checked=require('../tenonrail-intent-map.cjs').assess(read(rel),undefined,String(rel));
    if (!checked?.ok || !checked.checked) return {plan:String(rel),state:'intent-incomplete',intent:want,
      allowed:st.allowed.filter(x=>x!==want),ok:false,why:checked?.missing?.join('、') || '原话对照未执行'};
  }
  return {
    plan: String(rel), state: st.state, intent: want,
    allowed: st.allowed, ok: st.allowed.indexOf(want) >= 0,
  };
}

function roadFor(rel) {
  const st = readState(rel);
  const steps = st.allowed.map(function (k) { return ROUTE[k]; }).filter(Boolean);
  return [
    '落刀唯一正路（' + rel + ' · 体裁：' + (st.genre || '（无）') + ' · 刀状态：' + st.state + '）：',
  ].concat(steps.map(function (s, i) { return (i + 1) + '. ' + s; }),
    ['—— 允许的迁移：' + (st.allowed.join(' / ') || '无（先修稿或开新一刀）')]);
}

function argVal(argv, name) {
  const hit = argv.filter(function (a) { return a.indexOf('--' + name + '=') === 0; })[0] || '';
  return hit ? hit.slice(name.length + 3) : '';
}

function selfCheck() {
  const stamp=n=>new Date(n*1000).toISOString();
  const dry={kind:'dry',runId:'a',at:stamp(1)};
  const done={kind:'completed',runId:'a',exitCode:0,at:stamp(4)};
  const rows=[dry,done];
  const check=(r=rows,t=2,end=3)=>sameAttempt(r,'a',stamp(t),stamp(end));
  const ok=check() && !check([done]) && !check([dry,{...done,exitCode:7}]) &&
    !check([...rows,{...dry,runId:'b'}]) && !check(rows,0) && !check(rows,4) && !check(rows,2,5) &&
    !check([dry,{...done,runId:'b'}]) && !check([dry,{...done,kind:'failed'}]) &&
    // 已落未提交仍可续办。已结案不许重开，测红只能修复，不能冒领结案。
    ALLOWED['opened-uncommitted'].includes('open') && !ALLOWED.opened.includes('open') &&
    ALLOWED['tested-green'].includes('close') && !ALLOWED['tested-green'].includes('open') &&
    ALLOWED['tested-red'].includes('derive') && !ALLOWED['tested-red'].includes('close');
  return {ok};
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.length===1 && argv[0]==='--self-check') {
    const result=selfCheck();
    console.log(JSON.stringify(result));
    return result.ok ? 0 : 1;
  }
  const plan = argv.filter(function (a) { return a && a.indexOf('--') !== 0; })[0] || argVal(argv, 'plan');
  if (!plan) {
    console.log([
      '用法：',
      '  node scripts/lib/tenonrail-knife-route.cjs <稿>                打印刀状态 + 唯一下一步',
      '  node scripts/lib/tenonrail-knife-route.cjs <稿> --intent=open   该迁移是否允许（0／7）',
    ].join('\n'));
    return 2;
  }
  const intent = argVal(argv, 'intent');
  if (intent) {
    const m = checkMove(plan, intent);
    if (argv.indexOf('--json') >= 0) { console.log(JSON.stringify(m, null, 2)); return m.ok ? 0 : 7; }
    if (!m.ok) {
      console.error('[knife-route] 拒绝：' + plan + ' 刀状态 ' + m.state + '，不允许「' + m.intent + '」');
      roadFor(plan).forEach(function (l) { console.error('  ' + l); });
      return 7;
    }
    console.log('[knife-route] 允许：' + m.intent + '（' + m.state + '）');
    return 0;
  }
  if (argv.indexOf('--json') >= 0) { console.log(JSON.stringify(readState(plan), null, 2)); return 0; }
  roadFor(plan).forEach(function (l) { console.log('  ' + l); });
  return 0;
}

module.exports = {
  selfCheck, pendingBatch,
  ROUTE: ROUTE, ALLOWED: ALLOWED, inferState: inferState, readState: readState,
  checkMove: checkMove, roadFor: roadFor, statePath: statePath, knifeTestOf: knifeTestOf,
  pendingSplitCommit, landBlocks: landBlocks, appliedOf: appliedOf,
};

if (require.main === module) process.exit(main());

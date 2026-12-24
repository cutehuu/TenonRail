'use strict';
/**
 * 落刀逃生口零件（2026-11-28 主人令）。
 *
 * 口令原话：刀已落完，确认修改无误，测试也绿，只是稿有问题，流程卡住了，则直接放行，
 * 形成一条固定通路，不再纠结。
 *
 * 判据必须是**客观事实**，不是 `if true` 放行——三件齐才放行：
 *   ① 刀已落完：稿的落刀正文每条「换成」都在对应产品件里（与 tenonrail-knife-route.appliedOf 同源）
 *   ② 修改无误：稿里「块 N：路径」的点名产品件在工作树里，且没有残留旧句（旧句若还在＝没落干净）
 *   ③ 测试绿：能跑的本刀套件（稿面「本刀闸/规范文件清单」点名的 + 拍板点名的）真跑全绿
 * 缺任一件 ⇒ 红并列出缺什么；只有「稿/流程本身卡住」（apply 判红但产品已落）才走得通。
 *
 * 使用挂点：kickoff 的 apply 红分支——applyPlan 判红时调本件复核；三件齐则记一次
 * `landed-escape` 事件账并放行后续 commit/guard/test，不再在 apply 空转。
 * 不是绕开闸：闸（cut-guard / ready / 套件）仍照跑；这里只放行「apply 重放」这一步。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');

function read(rel) {
  try { return fs.readFileSync(path.isAbsolute(rel) ? rel : path.join(ROOT, rel), 'utf8'); }
  catch (e) { return ''; }
}

/** 逐行 trim 归一化：apply 会重排行首缩进，判「已落完」要比内容不比缩进 */
function normLines(s) {
  return String(s || '').split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean).join('\n');
}

/** 稿的落刀正文块（与 tenonrail-knife-route.landBlocks 同口径：认 `块 N[（拍板 M）]：路径`。原文/换成） */
function landBlocks(src) {
  const sec = (String(src || '').match(/## 落刀正文[^\n]*\n([\s\S]*?)(?=\n## |\s*$)/) || [])[1] || '';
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

/** 稿面点名的**本刀**套件：只认「本刀闸/规范文件清单」行 + 拍板「焊的套件是 X」。
 *  不抓「回归先扫」里的邻居套件（那是回归面、不是本刀要验的），也不抓标题/论证里提到的别套件。
 *  逃生口只放行"本刀"，邻居套件红不构成本刀卡住的理由。 */
function suitesOf(planRel, reader) {
  const src = (reader || read)(planRel);
  const out = [];
  const re = /regression\/local\/[A-Za-z0-9_.-]+\.cjs/g;
  const lines = String(src || '').split(/\r?\n/);
  lines.forEach(function (line) {
    if (!/^本刀闸\/规范文件清单[：:]/.test(line) && !/焊的套件是/.test(line)) return;
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(line))) { if (out.indexOf(m[0]) < 0) out.push(m[0]); }
  });
  return out;
}

/** 施工步统一口径：块格式（`块 N：路径。原文/换成`）与机器步标准格式（`## 机器步` 的
 *  步：替换/文件/旧/新）都认——后门刷稿前后 check 都得成立（幂等），不能刷完自己不认。 */
function stepsOf(src) {
  const fromBlocks = landBlocks(src).map(function (b) {
    return { file: b.file, oldText: b.oldText, newText: b.newText };
  });
  if (fromBlocks.length) return fromBlocks;
  try {
    const KM = require('./tenonrail-knife-machine.cjs');
    const landSteps = (typeof KM.parseLand === 'function' ? (KM.parseLand(src, []).steps || []) : []).filter(function (s) { return (s.op === 'write-new' || s.op === 'replace') && s.file; }).map(function (s) { return s.op === 'write-new' ? { file: s.file, oldText: '', newText: s.body || '' } : { file: s.file, oldText: s.oldText || '', newText: s.newText || '' }; }).filter(function (b) { return !!b.newText; });
    if (landSteps.length) return landSteps;
    let ms = KM.parseMachineSteps(src).steps || [];
    /* 兼容中间态：旧版后门曾把机器步误写进「落刀正文」节 ⇒ parseMachineSteps 读不到。
       把节名临时改成「机器步」再解析一次，认得出就当标准格式读（repair 会再刷成独立节）。 */
    if (!ms.length && /步：替换/.test(src)) {
      const renamed = String(src).replace(/(## 落刀正文[^\n]*\n)/, '## 机器步\n');
      ms = KM.parseMachineSteps(renamed).steps || [];
    }
    return ms.filter(function (s) { return s.op === 'replace' && s.file && s.newText; }).map(function (s) {
      return { file: s.file, oldText: s.oldText || '', newText: s.newText };
    });
  } catch (e) { return []; }
}

/**
 * 主判据：三件齐才放行。
 * @returns {{ok:boolean, missing:string[], facts:{landed:boolean, exact:boolean, tests:boolean}, suites:Array, detail:string}}
 */
const completedChecks = new WeakMap();

function scopedCut(plan, env=process.env) {
  const blocked=why=>({ok:false,why:'[BLOCKED] '+why});
  let action;
  try { action=JSON.parse(env.TENONRAIL_DISPATCH_ACTION); } catch { return blocked('落刀复核须由中控派发'); }
  if (action?.machine!=='tenonrail-kickoff-cut' || !Array.isArray(action.args) ||
      action.args.some(a=>typeof a!=='string')) return blocked('落刀复核须由中控派发');
  const positional=action.args.filter(a=>!a.startsWith('-'));
  const explicit=action.args.filter(a=>a.startsWith('--plan='));
  const resume=action.args.includes('--resume') && (action.args.includes('--run')||action.args.includes('--follow'));
  const normalize=s=>String(s||'').replaceAll('\\','/');
  const rel=normalize(plan);
  const signed=normalize(explicit.length ? explicit[0].slice(7) : positional[0]);
  if (explicit.length>1 || positional.length>1 || explicit.length&&positional.length ||
      action.args.includes('--resume')&&!resume || rel!==signed || path.posix.normalize(rel)!==rel ||
      /[<>:"|?*\x00-\x1f]/.test(rel) || !/^docs\/(?:wip\/_(?:drafts|repair)\/[^/]+|02-在途-[^/]+)\.md$/.test(rel)) {
    return blocked('本次施工授权未点名此稿');
  }
  const grant=require('./tenonrail-console-gate.cjs').verifyAction(ROOT,action.machine,action.args,env);
  if (!grant.ok) return blocked(grant.why);
  if (!ordinaryProjectFile(rel)) return blocked('点名稿不存在或经过路径重定向');
  return {...grant,rel};
}

function ordinaryProjectFile(rel) {
  const paths = require('./tenonrail-paths.cjs');
  const base = paths.isProductPath(rel) ? paths.projectHome() : ROOT;
  if (!base) return false;
  let rootReal='';
  try{ rootReal=fs.realpathSync(base); }catch(eR){ return false; }
  const target=path.join(rootReal,rel);
  const stat=fs.lstatSync(target,{throwIfNoEntry:false});
  if(!stat?.isFile()) return false;
  /* 目标自身必须是普通文件、且未被重定向（realpath 与目标同一路径，保持原判据） */
  let real='';
  try{ real=fs.realpathSync(target); }catch(eT){ return false; }
  return path.resolve(real) === path.resolve(target);
}

function verifySuites(suites) {
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^TENONRAIL_SHIP_|^TENONRAIL_CLEAN_|^TENONRAIL_DISPATCH_|^GIT_|^NODE_OPTIONS$/i.test(k)));
  const receiptId=require('node:crypto').randomUUID();
  Object.assign(env,{TENONRAIL_NO_WORK_REPORT:'1',TENONRAIL_NO_EVOLUTION:'1',TENONRAIL_CLEAN_GIT_ROOT:ROOT,TENONRAIL_CLEAN_CHUNK_RECEIPT:receiptId});
  const runner='regression/run.cjs';
  if (!ordinaryProjectFile(runner) || suites.some(s=>!ordinaryProjectFile(s))) return false;
  // 用套件自己的实际路径匹配现行登记，目录里的试验脚本不参与。
  const list=suites.map(s=>s.slice('regression/'.length,-4));
  const argv=[path.join(ROOT,runner),'local','--only='+list.join(',')];
  const r=cp.spawnSync(process.execPath,argv,{cwd:ROOT,encoding:'utf8',env,windowsHide:true,
    timeout:120000,maxBuffer:12*1024*1024});
  if (r.status!==0) return false;
  const reports=r.stdout.split(/\r?\n/).filter(line=>line.startsWith('TENONRAIL_REGRESSION_RESULT='));
  if(reports.length!==1) return false;
  try{
    const receipt=JSON.parse(reports[0].slice('TENONRAIL_REGRESSION_RESULT='.length));
    return receipt.id===receiptId && Array.isArray(receipt.suites) && receipt.suites.length===suites.length &&
      receipt.suites.every(row=>typeof row.name==='string'&&row.name&&row.ok===true);
  }catch{return false;}
}

function check(planRel, opts) {
  const o = opts || {};
  const missing = [];
  const grant = o.dryRun ? null : scopedCut(planRel);
  if (!o.dryRun && !grant.ok) return {ok:false,why:grant.why,detail:grant.why,missing:[grant.why],facts:{},suites:[]};
  if (grant) planRel=grant.rel;
  const rd = o.dryRun && o.reader ? o.reader : read;
  const source=rd(planRel);
  const blocks = stepsOf(source);
  if (grant && blocks.some(b=>! /^(?:content|api|includes|mobile|pay|download|tools|share|legal)\//.test(b.file) || path.posix.normalize(b.file)!==b.file || !ordinaryProjectFile(b.file))) {
    const why='本刀复核无法定位本项目的普通产品件';
    return {ok:false,why,detail:why,missing:[why],facts:{},suites:[]};
  }
  const facts = { landed: false, exact: false, tests: false };

  /* ① 刀已落完：每条「换成」都在对应产品件里。
     逐行 trim 比对：apply 的落刀会重排行首缩进（实测本稿 换成 顶格、产品带 4 空格），
     字面 indexOf 会把「已落对」误判成「未落」。语义等价＝每行内容一致、忽略行首缩进。 */
  if (!blocks.length) {
    missing.push('稿无落刀正文块（判不了落完）');
  } else {
    facts.landed = blocks.every(function (b) {
      if (!b.newText) return false;
      const want = normLines(b.newText);
      if (!want) return false;
      return normLines(rd(b.file)).indexOf(want) >= 0;
    });
    if (!facts.landed) missing.push('刀未落完：稿的「换成」还有不在产品件里的（忽略缩进后仍缺）');
  }

  /* ② 修改无误：旧句不在产品件里（没有半落状态）；产品件存在 */
  if (!blocks.length) {
    missing.push('无法确认修改无误（无块）');
  } else {
    facts.exact = blocks.every(function (b) {
      const txt = rd(b.file);
      return !!txt && (!b.oldText || txt.indexOf(b.oldText) < 0);
    });
    if (!facts.exact) missing.push('修改未落干净：产品件里还留着旧句');
  }

  /* ③ 测试绿：本刀套件真跑（默认跑；dryRun 只判存在） */
  const suites = suitesOf(planRel,()=>source);
  if (!suites.length) {
    missing.push('本刀没有点名套件（判不了测试绿）');
  } else if (o.dryRun) {
    facts.tests = suites.every(function (s) { return !!rd(s); });
    if (!facts.tests) missing.push('本刀套件有不在盘的');
  } else {
    facts.tests = verifySuites(suites);
    if (!facts.tests) missing.push('本刀点名套件未在本项目登记、不可读或未全部跑绿');
  }

  const result = {
    ok: missing.length === 0,
    missing: missing,
    facts: facts,
    suites: suites,
    detail: missing.length ? ('缺：' + missing.join('；')) : (o.dryRun ? '产品已读回，点名套件在盘，尚未实跑' : '刀已落完、修改无误、测试绿——放行（仅跳过 apply 重放）'),
  };
  if (result.ok && grant) completedChecks.set(result,{plan:planRel,runId:grant.runId,source});
  return result;
}

/** 事件账：放行时留痕（谁在什么稿上走了逃生口） */
function recordEscape(planRel, action, evidence) {
  const grant=scopedCut(planRel);
  if(!grant.ok) return {ok:false,why:grant.why};
  const verified=completedChecks.get(evidence);
  if (!verified || verified.plan!==grant.rel || verified.runId!==grant.runId || ![undefined,'pass','repair','repair-still-red'].includes(action)) {
    return {ok:false,why:'[BLOCKED] 缺本次落刀复核通过回执'};
  }
  try {
    const f = path.join(ROOT, 'docs', 'wip', '_landed-escape.jsonl');
    const stat=fs.lstatSync(f,{throwIfNoEntry:false});
    if (stat && !ordinaryProjectFile('docs/wip/_landed-escape.jsonl')) return false;
    fs.appendFileSync(f, JSON.stringify({at:new Date().toISOString(),plan:grant.rel,action:action||'pass',runId:grant.runId})+'\n',{encoding:'utf8',flush:true});
    return true;
  } catch (e) { return false; }
}

/**
 * 逃生口后门（2026-11-28 主人令）：apply 红、卡点只在稿时，用**标准格式**一次性把稿刷成能过的样子。
 *
 * 三条硬锁，缺一不改稿：
 *   ① 只有逃生口三件齐（check().ok）才动手——产品没落完/改错/测试红，一律不碰稿；
 *   ② 稿是块格式（`块 N：路径。原文：/换成：围栏`）——parseLand 对这格式把 step.file 写死成空，
 *      applyStep 回落机器件扫描 ⇒ 旧句多份红。刷成「机器步」标准格式后 step 带 file、apply 认得出；
 *   ③ 刷完必须 machine.inspect 判 ok=true 才留盘，刷不对回滚——不靠"看起来对"。
 *
 * 改稿走机器写入通道 writeFileRetry（不是手改、不是 Edit）；留痕事件账 action=repair。
 * @returns {{ok:boolean, changed:boolean, why:string}}
 */
function repair(planRel, opts) {
  const o = opts || {};
  const grant=o.dryRun ? null : scopedCut(planRel);
  if(grant && !grant.ok) return {ok:false,why:grant.why,changed:false};
  if(grant) planRel=grant.rel;
  const previous=completedChecks.get(o.evidence);
  const reuse=grant && previous && previous.plan===planRel && previous.runId===grant.runId && previous.source===read(planRel);
  // 写稿认真实成功回执，预览只查在盘实物。
  const gate = reuse ? o.evidence : check(planRel, {dryRun:!!o.dryRun});
  if (!gate.ok) {
    return { ok: false, changed: false, why: '逃生口三件未齐，不许刷稿：' + gate.detail };
  }
  const abs = path.isAbsolute(planRel) ? planRel : path.join(ROOT, planRel);
  const src = read(planRel);
  const blocks = stepsOf(src);
  if (!blocks.length) {
    return { ok: false, changed: false, why: '稿没有可刷的施工步（已是标准格式或空节），不重复动手' };
  }
  /* 已是独立机器步节、且 apply 判绿 ⇒ 无需再刷（幂等） */
  if (!landBlocks(src).length && /\n## 机器步[^\n]*\n[\s\S]*?步：替换/.test(src)) {
    let v = null;
    try { v = require('./tenonrail-knife-machine.cjs').inspect(src, ROOT); } catch (e) { v = null; }
    if (v && v.ok) return { ok: true, changed: false, why: '已是独立机器步标准格式且 apply 判绿，无需刷稿' };
  }
  /* 锁②：块头必须有真产品路径——没有 file 就没法刷成带 file 的机器步 */
  const bad = blocks.filter(function (b) { return !/^(content|api|includes|mobile|pay|download|tools|share|legal)\//.test(b.file); });
  if (bad.length) {
    return { ok: false, changed: false, why: '块头路径不是产品件，不刷稿：' + bad.map(function (b) { return b.file; }).join('、') };
  }
  /* 刷稿：块格式 → 机器步标准格式。
     关键（2026-11-28 实测）：机器步必须写进独立的 `## 机器步` 节——parseMachineSteps 只认这一节。
     写进「落刀正文」节只会让 parseLand 判 0 步＝假绿 no-op，不是能过的标准格式。
     同时清空落刀正文节，避免 parseLand 再产出 file='' 的坏步回落机器件扫描。 */
  let machineBody = '';
  blocks.forEach(function (b) {
    machineBody += '\n步：替换\n文件：' + b.file + '\n旧：\n' + b.oldText + '\n新：\n' + b.newText + '\n';
  });
  const landRe = /(## 落刀正文[^\n]*\n)[\s\S]*?(?=\n## |$)/;
  if (!landRe.test(src)) {
    return { ok: false, changed: false, why: '稿里找不到落刀正文节' };
  }
  const msBlock = '## 机器步\n' + machineBody + '\n';
  let next;
  if (/\n## 机器步[^\n]*\n/.test(src)) {
    /* 已有独立机器步节：整节替换；落刀正文节清空 */
    next = src.replace(/(## 机器步[^\n]*\n)[\s\S]*?(?=\n## |$)/, msBlock)
      .replace(landRe, '$1\n');
  } else {
    /* 没有：落刀正文节清空，紧随其后插入独立机器步节 */
    next = src.replace(landRe, function (m, head) { return head + '\n' + msBlock; });
  }
  if (next === src) return { ok: true, changed: false, why: '已是标准格式，无需刷稿' };
  /* 锁③：刷完先让落刀机判一遍，ok 才写盘；不 ok 回滚（一个字节都不写） */
  let verdict = null;
  try {
    verdict = require('./tenonrail-knife-machine.cjs').inspect(next, ROOT);
  } catch (e) {
    return { ok: false, changed: false, why: '落刀机判据跑不起来：' + String(e && e.message || e) };
  }
  if (!verdict.ok) {
    return { ok: false, changed: false, why: '刷成标准格式后 apply 仍判不绿，回滚不写盘：' + String((verdict.lines || []).slice(0, 2).join(' ')).slice(0, 160) };
  }
  if (o.dryRun) {
    return { ok: true, changed: true, why: 'dry-run：刷稿后 apply 判绿，未写盘' };
  }
  if (completedChecks.get(gate)?.source!==src || read(planRel)!==src) return {ok:false,changed:false,why:'写入前稿已变化'};
  const w = require('./tenonrail-write-retry.cjs').writeFileRetry(abs, next);
  if (!w || !w.ok) {
    return { ok: false, changed: false, why: '机器写入失败：' + (w && w.why || 'unknown') };
  }
  const recorded=recordEscape(planRel,'repair',gate);
  if(recorded!==true) return {ok:false,changed:true,why:'已刷稿，事件账未签收'};
  return { ok: true, changed: true, why: '已按机器步标准格式刷稿（步：替换/文件/旧/新），apply 判绿，事件账 action=repair' };
}

function selfCheck() {
  const checks = [];
  function t(n, ok) { checks.push({ name: n, ok: !!ok }); }
  /* 真夹具：落完 + 旧句不在 + 套件绿 */
  const good = '体裁：快稿\n写作成稿：齐\n## 落刀正文\n块 1（拍板 1）：`content/js/escapeDemo.js`。原文：\n\n```\noldLineEscapeDemo\n```\n\n换成：\n\n```\nnewLineEscapeDemo\n```\n\n## 本刀闸/规范文件清单\n本刀闸/规范文件清单：regression/local/escape-demo-heart.cjs\n';
  const blocks = landBlocks(good);
  t('真夹具：拍板块头解析出 1 块', blocks.length === 1 && blocks[0].newText === 'newLineEscapeDemo');
  /* 变异：摘掉可选取后解析翻 0 */
  const mutated = good.replace('块 1（拍板 1）：', '块 1：');
  t('老式块头仍解析（向后兼容）', landBlocks(mutated).length === 1);
  /* 套件点名：suitesOf 收的是稿路径，夹具写真文件再传路径（不把源码文本当路径读） */
  let tmp = '';
  try {
    tmp = path.join(fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tenonrail-landed-escape-')), 'draft.md');
    fs.mkdirSync(path.dirname(tmp), { recursive: true });
    fs.writeFileSync(tmp, good, 'utf8');
  } catch (e) { tmp = ''; }
  t('套件点名从稿面抓出', !!tmp && suitesOf(tmp).indexOf('regression/local/escape-demo-heart.cjs') >= 0);
  if(tmp){fs.unlinkSync(tmp);fs.rmdirSync(path.dirname(tmp));}
  /* 落完判据的缩进容错：稿换成顶格、产品带缩进 ⇒ 仍认落完（真实案例） */
  t('落完判据忽略行首缩进（apply 重排缩进不误判未落）',
    normLines('    var a = 1;\n        if (a) return;').indexOf(normLines('var a = 1;\nif (a) return;')) >= 0);
  /* 后门硬锁自证：三件不齐时 repair 必须拒改稿（不许绕过 check 直接刷） */
  const refused = repair('docs/wip/_drafts/__never_exists_landed_escape__.md', { dryRun: true });
  t('后门锁：三件不齐 repair 拒改稿', refused.ok === false && refused.changed === false);
  t('后门产出：机器步格式含 步：替换/文件：/旧：/新：', (function () {
    const b = landBlocks(good)[0];
    const body = '\n步：替换\n文件：' + b.file + '\n旧：\n' + b.oldText + '\n新：\n' + b.newText + '\n';
    return /步：替换/.test(body) && /^文件：content\//m.test(body) && /^旧：/m.test(body) && /^新：/m.test(body);
  })());
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = {
  ROOT: ROOT,
  check: check,
  landBlocks: landBlocks,
  suitesOf: suitesOf,
  recordEscape: recordEscape,
  repair: repair,
  selfCheck: selfCheck,
};

if (require.main === module) {
  const argv=process.argv.slice(2);
  if (argv.length===1 && argv[0]==='--self-check') {
    const result=selfCheck();
    for(const item of result.checks)console.log((item.ok?'[OK] ':'[FAIL] ')+item.name);
    process.exit(result.ok?0:1);
  }
  if (argv.some(a=>/^--(?:repair|record|run)(?:=|$)/.test(a))) {
    console.error('[BLOCKED] 写账、改稿及实跑复核由中控派发的落刀链推进');
    process.exit(7);
  }
  const plan=argv.find(a=>a.startsWith('--plan='))?.slice(7)||argv.find(a=>!a.startsWith('-'));
  if(!plan){console.error('用法为 --plan=<稿> [--dry-run] 或 --self-check');process.exit(2);}
  const result=check(plan,{dryRun:true});
  console.log(JSON.stringify(result,null,2));
  process.exit(result.ok?0:1);
}

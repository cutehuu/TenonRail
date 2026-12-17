#!/usr/bin/env node
'use strict';
/**
 * 排障自动驾驶（2026-12-03 主人令）
 *
 * 主人：「让排障机自动一条线推着找根因，然后自动落稿自动修。不要一直跟我追问，
 *        更不要等我一次次提醒你该查什么该做什么。」
 *
 * 本件把散落的排障零件串成一条自动线，不用人喂参数、不用人提醒下一档：
 *   ① 症状 → 探针词（从症状/现网代码自动提取，不问人）
 *   ② 自动查日志（query-crash-logs --probe=词，自动选窗宽，聚合就收窄）
 *   ③ 日志里抽真机锚（key/id/url）→ 自动在线复现（curl 只读 GET）证伪
 *   ④ 现网锚（path:line 原文）→ 根因候选（机器只认硬证据：404/400/正则不符/HTTP差异）
 *   ⑤ 根因硬证据齐 → debug-handoff 落写稿机诉求；不齐 → 输出缺哪条证据（不反问人"该查什么"）
 *
 * 边界（不破排障机手册）：机器不硬编语义根因；证据不足时自动把所有能查的都查完，
 * 最后只报"缺 X 证据"，绝不说"请告诉我文件名/请重现一次"这类人该给的傻问题——
 * 能从日志/代码/在线取证拿到的，机器自己拿。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');

/** 从症状自动提取探针词（不问人）。产品域词 → crash log 探针前缀。 */
function probeWords(symptom) { return require('./tenonrail-log-auto-query.cjs').probeWords(symptom); }

/** 从日志明细抽真机锚：k=/key=/id= 的 URL 与值（机器自己拿证据，不问人）。 */
function extractAnchors(items) {
  const out = { keys: [], ids: [], urls: [], failures: [] };
  (items || []).forEach(function (r) {
    const raw = typeof r.extra==='object'?JSON.stringify(r.extra):String(r.extra||'');
    const s = JSON.stringify(r);
    let m;
    const kr = /[?&](?:k|key)=([^&"'\\ ]{4,200})|"(?:k|key)"\s*:\s*"([^"]{4,200})"/g;
    while ((m = kr.exec(raw))) out.keys.push(decodeSafe(m[1] || m[2]));
    const ir = /"id":(\d{2,})/g;
    while ((m = ir.exec(raw))) out.ids.push(m[1]);
    const ur = /https?:\/\/[^"'\\ ]+/g;
    while ((m = ur.exec(raw))) out.urls.push(m[0].replace(/\\u0026/g, '&'));
    /* 只认真失败信号：普通 accept（video.title parse / progress push 等）不算失败，
       否则 122 条全误报成失败，淹没真正 7 条 Failed to load IMG + 2 条 black。 */
    const msg = String(r.message || '');
    const isFail = /failed to load|black|bad key|error|HTTP 4\d\d|timeout|\b(?:cut-stuck|seek-miss|eng-lag|yp403-reload|load-fail|work-fail)\b|"reason"\s*:\s*"(?:http|fail|error)"/i.test(msg+' '+raw);
    if (isFail) {
      out.failures.push({ at: r.created_at || '', msg: msg.slice(0, 160), extra: raw.slice(0, 300) });
    }
  });
  out.keys = [...new Set(out.keys)];
  out.ids = [...new Set(out.ids)];
  out.urls = [...new Set(out.urls)];
  return out;
}
function decodeSafe(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }

/** 自动在线复现：只读 GET，看 HTTP 状态/类型，不写产品。 */
function probeUrl(url, timeoutMs) {
  const ms = Number(timeoutMs) || 15000;  /* 毫秒！默认15秒，别把15当毫秒→0.015s必超时 */
  try {
    const r = cp.spawnSync('curl', ['-s', '-o', 'NUL', '-w', '%{http_code}|%{content_type}|%{size_download}',
      '--max-time', String(ms / 1000), url], { cwd: ROOT, encoding: 'utf8', timeout: ms + 5000 });
    return { ok: r.status === 0, out: String(r.stdout || '').trim() };
  } catch (e) { return { ok: false, out: String(e && e.message || e) }; }
}

/** 自动查日志：调现成 query-crash-logs，不用人给参数。 */
function queryLogs(probe, hours) {
  return require('./tenonrail-log-auto-query.cjs').queryOnce(probe,hours||12,{},true);
}

/**
 * 根因候选：只从硬证据推（400/404/超时/正则形态），推不出就空——不硬编语义根因。
 * 机器给的是"候选"，最终根因由 agent 拍（排障机手册：机器不判根因）。
 */
function rootCauseCandidates(run) {
  const out = [];
  const repro = run.repro || [];
  const bad400 = repro.filter(function (x) { return /^400\|/.test(x.result || ""); });
  if (bad400.length) {
    /* 400 + 双层 key → 路径正则只认单层的强候选；这里是"候选"，不当定论 */
    const hasLayered = (run.anchors && run.anchors.keys || []).some(function (k) { return /^sp\/(portrait|landscape)\//.test(k); });
    out.push({ pattern: "http-400",
      why: "在线复现 " + bad400.length + " 个 URL 全 400" + (hasLayered ? "，且真机 key 是 sp/portrait|landscape/ 双层路径（疑似路径正则只认单层）" : ""),
      urls: bad400.slice(0, 3).map(function (x) { return x.url; }) });
  }
  if (repro.some(function (x) { return /^404\|/.test(x.result || ""); })) {
    out.push({ pattern: "http-404", why: "在线复现 404（路径/资源不存在）", urls: [] });
  }
  const black = (run.anchors && run.anchors.failures || []).filter(function (f) { return /black/i.test(f.msg || ""); });
  if (black.length) out.push({ pattern: "black-screen", why: "真机日志 " + black.length + " 条 video.land.mat black", urls: [] });
  return out;
}

/** 自动落稿：硬证据候选 → 排障机→写稿机直连（debug-handoff），不落刀、不提交。 */
function autoDraft(run, target) {
  const cands = rootCauseCandidates(run);
  if (!cands.length) return { ok: false, why: "无硬证据候选，不硬编根因落稿（证据不足时列缺什么，不追问人）" };
  if (!target) return { ok: false, why: "缺落点产品件（target）：从失败URL路径推不出时，列出候选让 agent 点一次，不猜" };
  try {
    const hd = require("./tenonrail-debug-handoff.cjs");
    const root = cands.map(function (c) { return c.pattern + "：" + c.why; }).join("；");
    return Object.assign({ ok: true, candidates: cands }, hd.handoff({ target: target, symptom: run.symptom, rootCause: root }));
  } catch (e) { return { ok: false, why: "落稿失败（不挡排障）：" + String(e && e.message || e) }; }
}

/** 一条线：症状 → 查日志 → 抽锚 → 在线复现 → 根因候选/缺证据。 */
// 一次运行只处理一份原话、一份同窗明细。报告只保留分组计数和代码位置，避免把身份、令牌、签名链接写回任务账。
function classify(items) {
  const {probeName}=require('./tenonrail-crash-log-probe.cjs');
  const counts=new Map();
  let stuck=0, previous=0, target=0;
  for (const r of items) {
    const probe=probeName(r);
    let ex;
    try { ex=typeof r.extra==='string'?JSON.parse(r.extra):r.extra; } catch { ex=null; }
    const reason=/^[a-zA-Z][\w.-]{0,60}$/.test(ex?.reason||'')?ex.reason:'other';
    const name=probe+':'+reason;
    counts.set(name,1+(counts.get(name)||0));
    if (probe==='native-play.cut' && reason==='cut-stuck') {
      stuck++;
      if(ex.engTid && String(ex.engTid)===String(ex.wantId)) target++;
      else if(ex.engTid && ex.wantId && String(ex.engTid)===String(ex.cutFromId)) previous++;
    }
  }
  return {counts:Object.fromEntries(counts),stuck,previous,target};
}

function requestedGroups(text) {
  const tests=[
    [/状态栏|状态条|系统栏/,'statusbar',/^statusbar\./],
    [/切曲|播错|错曲|漂移|点选|点播/,'selection',/^(native-play\.cut|player-start\.)/],
    [/播放列表|列表跳/,'playlist',/^(playlist\.(pick|window)|queue\.activate)/],
    [/迷你条|标题|续播|下一首|意[向象]链/,'advance',/^(mini-bar\.|player-keep\.|native-play\.(lock-end|prefetch)|queue\.activate)/]
  ];
  return tests.filter(([re])=>re.test(text));
}

function investigate(symptom,opts={}) {
  const paths=require('./tenonrail-paths.cjs');
  const selected=paths.currentProject();
  const project=selected?.project, cwd=paths.projectHome();
  const laq=require('./tenonrail-log-auto-query.cjs');
  const head=selected && cwd && cp.spawnSync('git',['rev-parse','HEAD'],{cwd,encoding:'utf8',timeout:6000}).stdout?.trim();
  const binding=project==='your-project' && selected.takenOver===true && selected.projectHome && cwd
    && fs.realpathSync(selected.projectHome)===fs.realpathSync(cwd);
  const scope={...opts,groups:requestedGroups(symptom).map(([,name,re])=>re)};
  let release;
  if (binding && !opts.ota && !opts.apk && !opts.dump && !opts.query && !laq.extraFilters(symptom).apk && !laq.extraFilters(symptom).ota
      && /最新|刚刚装|新版|这版|更新后/.test(symptom)) {
    const book=cp.execFileSync('git',['show','HEAD:docs/plan-exec/发布记录/deploy-runs.jsonl'],
      {cwd:ROOT,encoding:'utf8',timeout:15000,maxBuffer:48*1024*1024});
    const row=book.trim().split(/\r?\n/).filter(Boolean).map(JSON.parse)
      .findLast(r=>r.ok===true&&r.project===project&&r.shipIdentity?.productHead);
    if (/^\d+$/.test(row?.shipIdentity?.revision||'')&&/^[a-f0-9]{40}$/.test(row.shipIdentity.productHead)) {
      scope.ota=String(row.shipIdentity.revision);
      release={ota:scope.ota,head:row.shipIdentity.productHead,current:head===row.shipIdentity.productHead};
      if(/安卓|手机端|客户端|APP|Android/i.test(symptom)&&!/网页|iOS/i.test(symptom)){
        const gradle=cp.execFileSync('git',['show',release.head+':mobile/android/app/build.gradle'],
          {cwd,encoding:'utf8',timeout:10000});
        Object.assign(release,shellOf(gradle));
        scope.apk=release.apk;
      }
    } else throw Error('未能核实当前版本，不能借用其他版本的日志');
  }
  if(!binding && !opts.query) throw Error('当前项目没有对应的鲁班锁诊断数据源，禁止跨项目查库');
  const aq=laq.autoQuery(symptom,scope);
  const rows=aq.items||[];
  const observations=classify(rows);
  const groups=requestedGroups(symptom).map(([,name,re])=>({name,
    rows:rows.filter(r=>re.test(require('./tenonrail-crash-log-probe.cjs').probeName(r))).length}));
  const anchors=extractAnchors(rows);
  const repro=[];
  // 仅复验登记站点的只读媒体接口。不上报 URL，不执行日志中的任意地址。
  const base=selected?.server?.verifyBase;
  if(base && !opts.dump && !opts.query && /视频|黑屏|封面/.test(symptom)) {
    for(const url of anchors.urls) {
      let u;
      try{u=new URL(url);}catch{continue;}
      if(u.protocol!=='https:'||u.origin!==new URL(base).origin||u.username||u.password
          ||!/^\/api\/(?:[\w-]+\/)*(?:video-cover|get-video|video_proxy)\.php$/.test(u.pathname))continue;
      repro.push({url:u.pathname,result:probeUrl(url).out});
      if(repro.length===5) break;
    }
  }
  const findings=rootCauseCandidates({anchors,repro});
  if(observations.previous) findings.push({pattern:'old-engine-id',
    why:'卡住采样时引擎仍为原曲 '+observations.previous+' 条。不可由 seekHit 推定出声。'});
  if(observations.target) findings.push({pattern:'timeout-after-arrival',why:'采样时引擎已经是目标曲，须复核对齐与超时的先后'});
  const trace=opts.trace || require('./tenonrail-code-tracer.cjs').trace;
  const cites=[];
  const topics=groups.length?groups.map(x=>({statusbar:'statusbar.layer',selection:'_cutStuckExtra',playlist:'playlist.pick',advance:'_noteEngineTrack'})[x.name]):[aq.probes[0]];
  for(const probe of topics){
    const tr=trace({probe,symptom:groups.length?'':symptom},{top:1,maxCites:2});
    for(const c of tr.cites||[]) cites.push({probe,file:c.file,line:c.line,commit:c.git?.sha});
  }
  const playback=opts.query ? null : require('./tenonrail-debug-recurrence.cjs').playbackReplay(symptom,project,cwd);
  const incomplete=!aq.ok||aq.truncated||aq.noSource||['error','missing-detail','truncated'].includes(aq.status);
  const hard=!incomplete && (anchors.failures.length>0 || findings.length>0);
  const gaps=groups.filter((g,i)=>!g.rows || !cites.some(c=>c.probe===topics[i])).map(g=>g.name);
  const phase=incomplete?'query-incomplete':!hard||gaps.length||!cites.length||playback?.current?.unavailable||
    release?.current===false?'needs-evidence':'evidence-collected';
  const report={project,head,release,phase,confirmed:false,groups,missing:gaps,
    logs:{status:aq.status,since:aq.since,until:aq.until,total:aq.windowCount,read:aq.itemCount,
      matched:aq.matchedCount,digest:aq.sha256,windows:aq.windows,probes:aq.probes,failures:anchors.failures.length},
    observations,cites,playback,candidates:findings};
  const lines=['[排障取证] '+JSON.stringify(report)];
  if (incomplete) lines.push('[取证未完成] '+String(aq.why||aq.status).slice(0,160));
  else lines.push('[排障] '+(phase==='needs-evidence'?'尚缺同窗证据或代码锚点':'取证完成，需核对因果及反例')+'。未确认根因，未写稿。');
  return {symptom,words:aq.probes,evidence:aq.result,anchors,repro,hard,candidates:findings,report,lines};
}

function shellOf(gradle) {
  const apk=/^\s*versionName\s+["'](\d+\.\d+\.\d+)["']/m.exec(gradle)?.[1];
  const code=/^\s*versionCode\s+(\d+)/m.exec(gradle)?.[1];
  if(!apk||!code)throw Error('缺少发布提交对应的安装包版本');
  return {apk,code};
}

function run(symptom,opts={}) {
  try { return investigate(symptom,opts); }
  catch(e) {
    return {symptom,hard:false,report:{phase:'query-incomplete',confirmed:false},lines:['[排障取证失败] '+String(e.message).slice(0,180)]};
  }
}

// 已登记的可重放入口在这里复现并保存实物。原有日志诊断本身不签发首次改动。
async function beforeEdit(key,adapter,store) {
  if(!adapter || !Array.isArray(adapter.routes) || !adapter.routes.length ||
      new Set(adapter.routes.map(r=>r.name)).size!==adapter.routes.length ||
      typeof adapter.inspect!=='function' || typeof adapter.assess!=='function')throw Error('项目入口未登记完整');
  return require('./tenonrail-debug-baseline.cjs').collect(key,adapter,store);
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push([n, !!ok]); }
  ck('原入口改前取证与动作次序',require('./tenonrail-debug-baseline.cjs').selfCheck().ok);
  let rejected=false;
  try { shellOf('versionCode 37'); } catch { rejected=true; }
  ck('发布内容不能代替安装包版本',rejected && shellOf('versionCode 37\n versionName "1.2.3"').apk==='1.2.3');
  const rows=[
    {message:'[accept] native-play.cut cut-stuck',extra:{reason:'cut-stuck',cutFromId:1,engTid:1,wantId:2}},
    {message:'[accept] playlist.pick seek-miss',extra:'{"reason":"seek-miss"}'},
    {message:'[accept] native-play.cut cut-stuck',extra:'{"reason":"cut-stuck","engTid":2,"wantId":2}'}
  ];
  const replay=(symptom,input)=>run(symptom,{hours:2,query:()=>input,
    trace:()=>({cites:[{file:'content/js/fixture.js',line:1}]})});
  const input={ok:true,items:rows,windowCount:rows.length};
  const part=replay('状态栏白字，播放列表切曲漂移',input);
  ck('实报形态按症状分组，不能用播放命中补状态栏',part.report.phase==='needs-evidence'
    && part.report.observations?.previous===1 && part.report.observations?.target===1
    && part.report.missing?.join()==='statusbar'&&part.report.logs.failures===3);
  ck('只有切曲证据也不签根因',replay('切曲漂移',input).report.phase==='evidence-collected'&&!part.report.confirmed);
  ck('无源、截断和普通上报不能变成结案',
    replay('切曲漂移',{ok:false}).report.phase==='query-incomplete'
    && replay('切曲漂移',{...input,truncated:true}).report.phase==='query-incomplete'
    && replay('切曲漂移',{ok:true,items:[],windowCount:0}).report.phase==='needs-evidence');
  ck('视频症状自动提取video探针', probeWords('视频播放黑屏').indexOf('video') >= 0);
  ck('列表症状自动提取catalog探针', probeWords('古籍列表加载慢').indexOf('catalog') >= 0);
  ck('症状太泛不全查也不问人（非恒单）', probeWords('').length >= 2);
  ck('从日志抽真机key', extractAnchors([{ extra: '{"k":"sp/landscape/a.mp4"}' }]).keys.some(k => /a\.mp4/.test(k)));
  ck('失败样本被识别', extractAnchors([{ message: 'Failed to load IMG', extra: '400' }]).failures.length === 1);
  ck('decodeSafe 坏编码不抛', decodeSafe('%ZZ') === '%ZZ');
  ck('400+双层key推出正则候选', rootCauseCandidates({repro:[{result:'400|x|7'}],anchors:{keys:['sp/landscape/a.mp4']}}).some(c=>c.pattern==='http-400'));
  ck('无硬证据不硬编根因', rootCauseCandidates({repro:[],anchors:{keys:[],failures:[]}}).length===0);
  ck('缺target自动落稿拒绝（非恒绿）', autoDraft({symptom:'x',repro:[{result:'400|x|7'}],anchors:{keys:[],failures:[]}}).ok===false);
  return { ok: t.every(x => x[1]), checks: t };
}

function main() {
  const a = process.argv.slice(2);
  if (a.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(c => console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]));
    console.log('[排障自动驾驶] ' + (r.ok ? '全绿' : '有红'));
    process.exit(r.ok ? 0 : 1);
  }
  const x = a.find(v => v.indexOf('--symptom=') === 0);
  if (!x) { console.error('用法：--symptom="<症状>" | --self-check'); process.exit(2); }
  const r = run(x.slice('--symptom='.length));
  r.lines.forEach(l => console.log(l));
  if(r.report.phase!=='evidence-collected') process.exitCode=3;
  if (r.hard && a.indexOf('--to-draft') >= 0) {
    const tx = a.find(v => v.indexOf('--target=') === 0);
    const d = autoDraft(r, tx ? tx.slice('--target='.length) : '');
    console.log(d.ok ? '[排障自动驾驶] 候选交接预览，未落稿' : '[排障自动驾驶] '+d.why);
  }
}
module.exports = { beforeEdit, probeWords: probeWords, extractAnchors: extractAnchors, queryLogs: queryLogs, probeUrl: probeUrl, rootCauseCandidates: rootCauseCandidates, autoDraft: autoDraft, run: run, selfCheck: selfCheck };
if (require.main === module) main();

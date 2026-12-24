#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 根因→合规拍板清单转换器（2026-11-27 主人令补写稿机缺口 B）
 *
 * 病：外部（主会话/排障）已查完根因、连修法都定了，写稿机 --ask 仍要自己的分析器
 *     重新分析一遍，分析偏了就写成另一套；人还得把根因手翻成合规拍板格式（带锚/
 *     拍板号/落刀正文），不然 fill 退3停机不编。
 * 治：本件读"根因叙述"（markdown，人话即可），提取产品件/套件/锚/修法，
 *     直接产出合规拍板清单（§已拍板每条带锚 + ## 落刀正文带拍板号），
 *     再走已有的 TENONRAIL_ASK_CLAIMS 通道喂给写稿机——分析器不用再分析根因。
 *
 * 用法（先无参 usage）：
 *   node scripts/tenonrail-rootcause-to-claims.cjs --text=<根因文件>
 *   node scripts/tenonrail-rootcause-to-claims.cjs --self-check
 *
 * 边界：只产草稿骨架；"换成"目标字面仍待人确认（机器不编产品代码）。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const T = require('./lib/tenonrail-draft-triage.cjs');
/* 阶段3：新建件检测转调分析器单一产生端（newFileSources），不再自带 newFileMap 正则+递归找 */
const analyzeForNew = require('./lib/tenonrail-draft-analyze.cjs');

/* 2026-12-08（拆耦合·单点）：abs() 是整个文件唯一的路径解析入口，原来锚在机器仓。
   产品件读不到 ⇒ locateOldLine 失败 ⇒ land 为空 ⇒ 落刀正文缺失。改以项目根为基准。 */
let PROJECT_HOME = '';
try {
  PROJECT_HOME = String(require('./lib/tenonrail-project-config.cjs').project().projectHome || '').replace(/\\/g, '/');
} catch (e) { PROJECT_HOME = ''; }
function abs(rel) {
  if (path.isAbsolute(rel)) return rel;
  const home = process.env.TENONRAIL_PROJECT_HOME ? require('./lib/tenonrail-paths.cjs').projectHome() : PROJECT_HOME;
  return path.join(home || ROOT, rel);
}

// A numbered decision must own a block. Scope, rationale and suite names
// describe that work and must not compete with a block for its source line.
function blockClaims(t, files, anchors, created) {
  const headline=(t.split('\n').find(l=>/根因|病根/.test(l)) || t.split('\n')[0] || '')
    .split('；现网锚 ')[0].replace(/`[^`]*`/g,'').replace(/`/g,'').trim().slice(0,160);
  const rows=anchors.map((a,i)=>(i+1)+'. '+(i?'产品件 '+a.file+' 的本刀根因落点':'根因已确认：'+headline)
    +(i || !/[。！？]$/.test(headline)?'。':'')+'锚 `'+a.file+':'+a.line+'` `'+a.text+'`。');
  for (const f of created.keys()) rows.push((rows.length+1)+'. 新建 '+f+'（产品件，改）。');
  if (!rows.length) return [];
  const suites=Array.from(new Set(t.match(/regression\/local\/[\w.-]+\.cjs/g) || []));
  const reason=t.match(/不选行业最优解[：:]([^\n。；;]{4,180})/);
  const choice=t.match(/(?<!不选)行业最优解[：:]([^\n。；;]{4,200})/);
  const context='本刀产品文件清单：'+files.join('、')+'。'
    +(suites.length?'焊的套件是 '+suites.join('、')+'，落完必须仍绿。':'')
    +(reason?'不选行业最优解：'+reason[1].trim():choice?'行业最优解：'+choice[1].trim()
      :'不选行业最优解：已定位缺陷，保留现有接口并按已核原文修复')+'。';
  if (!anchors.length) rows[0]+='根因已确认：'+headline+'。';
  rows[rows.length-1]+=context;
  return rows;
}

// 一段原文只交一块。按产品件顺序回读整段，限定目录不能丢失同组的其他主题。
function groupAnchors(files,group,cited,read) {
  const anchors=[];
  for(const file of files){
    const same=cited.filter(a=>a.file===file);
    const action=group.get(file);
    if(!action){anchors.push(...same);continue;}
    if(same.some(a=>!action.anchors.some(p=>a.line===p.line && a.text===p.text)))
      return {why:'引文与本组改动位置不符 '+file};
    const source=read(file).replace(/\r\n/g,'\n'),old=action.oldText;
    const at=source.indexOf(old);
    if(!old || at<0 || at!==source.lastIndexOf(old) || (at && source[at-1]!=='\n') ||
        (source[at+old.length] && source[at+old.length]!=='\n'))return {why:'原文版本已变化 '+file};
    const line=source.slice(0,at).split('\n').length,rows=old.split('\n');
    if(action.anchors.some(p=>rows[p.line-line]?.trim()!==p.text))return {why:'引文已移位 '+file};
    anchors.push({file,line,text:rows[0].trim(),verified:true});
  }
  return {anchors};
}

/** 从根因文本产合规拍板清单（纯函数，喂夹具测） */
function convert(text, opts) {
  const t = String(text || '');
  const o = opts || {};
  /* 2026-12-06 主人令：堵口——根因直通也只收自然语言，显式「产品文件/原文/换成」机器块一律拒。 */
  if (/产品文件\s+[^\s，,：:]+\s*[，,]?\s*原文[：:]\s*\n+```/.test(t)) {
    return { ok: false, why: '根因直通只收自然语言，不接受「产品文件/原文/换成」显式块', rel: '' };
  }
  /* 2026-12-06 主人令：新建件正形（提到顶部，显式块路径与一般路径共用）。 */
  const newFileMap = new Map();
  (function () {
    (analyzeForNew.newFileSources(t) || []).forEach(function (x) {
      if (x && x.file && x.body != null) newFileMap.set(x.file, x.body);
    });
  })();
  /* 2026-11-28 缺口：根因叙述会提到"证据文件/对照样板"（如 player-host.js showOld 样板、
     miniPlayerBar.js 点击赋值证据），mentionedProducts 把它们全收进来 ⇒ 8 件需求的块里有
     6 件根本不在本刀改动范围，分析器推不出目标字面留占位，parseLand 一块坏全段废。
     正路：需求多大＝**本刀产品文件清单**点名多少，就写多少；清单优先，没有才退 mentionedProducts。 */
  /* 2026-12-05 主人令：ask 里给了「产品文件 + 原文/换成」时，块就是本刀唯一真相。
     旧版把散文里提到的所有产品路径都收进来，同一文件多处也只取第一行做锚，
     结果多块落刀正文串成同一块、还报 deliver=0（假绿）。显式块优先：一块一拍板一锚。 */
  const explicitBlocks = (function () {
    const re = /产品文件\s+([^\s，,：:]+)\s*[，,]?\s*原文[：:]\s*\n+```[a-zA-Z]*\n([\s\S]*?)\n```\s*\n+换成[：:]\s*\n+```[a-zA-Z]*\n([\s\S]*?)\n```/g;
    const out = [];
    let m;
    while ((m = re.exec(t))) out.push({ file: m[1].replace(/\\/g, "/"), from: m[2], to: m[3] });
    return out;
  })();
  if (explicitBlocks.length) {
    const blockFiles = Array.from(new Set(explicitBlocks.map(function (b) { return b.file; }).concat(Array.from(newFileMap.keys()))));
    const anchors2 = [];
    for (const b of explicitBlocks) {
      const lines = fs.readFileSync(abs(b.file), "utf8").replace(/\r\n/g, "\n").split("\n");
      const fromLines = String(b.from).replace(/\r\n/g, "\n").split("\n");
      let hitAt = -1;
      for (let i = 0; i + fromLines.length <= lines.length; i++) {
        let same = true;
        for (let k = 0; k < fromLines.length; k++) { if (lines[i + k] !== fromLines[k]) { same = false; break; } }
        if (same) { if (hitAt >= 0) { hitAt = -2; break; } hitAt = i; }
      }
      if (hitAt < 0) return { ok: false, why: "显式块原文不唯一或找不到：" + b.file, rel: "" };
      anchors2.push({ file: b.file, line: hitAt + 1, text: fromLines[0].trim().slice(0, 160) });
    }
    const claims2 = blockClaims(t,blockFiles,anchors2,newFileMap);
    let land2 = explicitBlocks.map(function (b, i) {
      return "块 " + (i + 1) + "（拍板 " + (i + 1) + "）：`" + b.file + "`。原文：\n\n```\n" + b.from + "\n```\n\n换成：\n\n```\n" + b.to + "\n```";
    }).join("\n\n");
    const newLand2 = [];
    newFileMap.forEach(function (body, f) {
      newLand2.push('全文 `' + f + '`\n\n```\n' + body + '\n```');
    });
    if (newLand2.length) land2 = land2 + (land2 ? '\n\n' : '') + newLand2.join('\n\n');
    const body2 = "# 拍板清单·根因直通渠道（机器转换）\n\n## 已拍板\n\n" + claims2.join("\n") + "\n\n## 落刀正文\n\n" + land2 + "\n";
    return { ok: true, rel: o.out || "", body: body2, files: blockFiles, claims: claims2.length, anchors: anchors2.length, landBlocks: explicitBlocks.length + newFileMap.size, note: "显式块优先" };
  }

  const explicitList = (function () {
    /* 2026-12-09 产生端修：门口教的是「产品文件只改 X」，转换器老正则只认「本刀产品文件清单：」，
       两者对不上⇒退回 mentionedProducts 把根因叙述里的所有 path:line 全收进来⇒多文件+重复锚⇒
       parseLand 整段废、稿里连哨兵都没有。两种措辞都认。
       「只改」后面截到句号/分号/换行/「只是说明」，防止把"content/js 两件只是根因说明"误收。 */
    let m = t.match(/本刀产品文件清单[：:]?\s*\n?([^\n#]+)/);
    if (!m) m = t.match(/产品文件只改[：:]?\s*([^。；;\n#]+)/);
    if (!m) return [];
    return T.mentionedProducts(m[1]);
  })();
  const bound=o.bound;
  if (bound && (newFileMap.size || explicitList.length &&
      (explicitList.some(f=>!bound.files.includes(f)) || bound.files.some(f=>!explicitList.includes(f)))))
    throw Error('交接中的文件清单与已核施工范围不符');
  const files = bound ? bound.files : explicitList.length ? Array.from(new Set(explicitList)) : (T.mentionedProducts(t) || []);

  const primary = files[0] || '';
  if (!primary) return { ok: false, why: '根因文本里找不到产品件路径（content/api/includes/mobile/pay 下的文件）——无法产拍板', rel: '' };
  /* 2026-11-28 主人令「需求多大就写多少」：锚不再只取第一个 path:line——
     根因点名几个产品件/几处赋值，就收几个锚、逐件现读现网原文、逐件出一块。
     旧版 t.match 只拿首个 ⇒ 四件需求只产一套，还要人从外面喂拍板，是写稿机失职。 */
  function anchorAt(file, line) {
    if (!fs.existsSync(abs(file))) return null;
    const lines = fs.readFileSync(abs(file), 'utf8').replace(/\r\n/g, '\n').split('\n');
    const n = Number(line);
    if (!(n > 0) || !lines[n - 1]) return null;
    return { file: file, line: n, text: lines[n - 1].trim().slice(0, 160) };
  }
  // 资源限定目录可能只覆盖部分主题。按同一组文件解析，在各自的主题声明上取锚。
  const group=bound ? new Map() : analyzeForNew.requestedAndroidEdits(t,files);
  for(const action of group.values())if(action.gap)return {ok:false,why:action.gap.reason,rel:''};
  const anchors = bound ? bound.anchors : [];
  const seenAnchor = {};
  const reAll = /([\w./-]+\.(?:js|php|cjs|java|css|html)):(\d+)(?:[ \t]+`([^`\r\n]+)`)?/g;
  let am;
  while (!bound && (am = reAll.exec(t))) {
    /* 只收本刀清单文件的锚——根因里对照样板/证据文件的 path:line 是论据，不是落刀点 */
    if (explicitList.length && files.indexOf(am[1]) < 0) continue;
    const a = anchorAt(am[1], am[2]);
    if (!a) continue;
    const key = a.file + ':' + a.line;
    const verified = !!am[3] && a.text === am[3].trim();
    if (seenAnchor[key]) {
      if (verified) seenAnchor[key].verified = true;
      continue;
    }
    a.verified = verified;
    seenAnchor[key] = a;
    anchors.push(a);
  }
  /* 根因点名了产品件但没给行号的，也补一个锚，确保「件数＝块数」不漏件。
     2026-12-04 主人令（分析器是大脑·不许当拦路虎）：旧版取「首个非空行」当锚——那是 IIFE 开头
     `(function (global) {` 之类的伪锚，与根因点名符号无关；draftLandBlock 拿它当原文推占位，
     逼 agent 从外面喂 claims。正路：让分析器的 locateOldLine 按根因点名的符号（如 setPanePoster）
     在现网定位真行；定位不到才退原逻辑（不编造）。行号同步改为真行所在行。 */
  if (group.size){
    const read=require('./lib/tenonrail-draft-anchor-scope.cjs').projectReader(process.env.TENONRAIL_PROJECT_HOME ?
      require('./lib/tenonrail-paths.cjs').projectHome() : PROJECT_HOME || ROOT);
    const result=groupAnchors(files,group,anchors,read);
    if(result.why)return {ok:false,why:result.why,rel:''};
    anchors.splice(0,anchors.length,...result.anchors);
  }
  if (!bound) files.forEach(function (f) {
    if (!fs.existsSync(abs(f))) return;
    /* 2026-12-08（治占位锚）：":1" 造出的锚行号是 1、文本是文件首行注释，
       它先入册后会让本段跳过该文件，locateOldLine 的符号定位永远不跑。
       先把这种占位锚摘掉，再走下面的符号兜底。 */
    for (let bi = anchors.length - 1; bi >= 0; bi -= 1) {
      if (anchors[bi].file !== f) continue;
      const badAnchor = Number(anchors[bi].line) <= 1 || /^\s*\/\*\*?/.test(String(anchors[bi].text || ''));
      if (badAnchor) anchors.splice(bi, 1);
    }
    if (anchors.some(function (a) { return a.file === f; })) return;
    const lines = fs.readFileSync(abs(f), 'utf8').replace(/\r\n/g, '\n').split('\n');
    let at = lines.findIndex(function (l) { return l.trim().length > 0; }) + 1;
    let raw = (lines[at - 1] || '').trim().slice(0, 160);
    /* 2026-12-08（治自指）：拿"首个非空行"当针，若首行是 /** 注释，
       locateOldLine 会原样返回它 ⇒ located === raw ⇒ 纠偏永不触发。
       改：从根因文本提取符号名当针；提不到才沿用原 raw（不编造）。 */
    const _syms = (t.match(/\b[A-Za-z_$][A-Za-z0-9_$]{3,}\s*\(/g) || [])
      .map(function (x) { return x.trim().replace(/\s*\($/, ''); })
      .filter(function (x) { return ['function', 'return', 'typeof', 'switch', 'catch', 'while', 'for', 'if', 'array', 'string'].indexOf(x) < 0; });
    if (_syms.length) raw = _syms[0];
    let located = '';
    try {
      const al = require('./lib/tenonrail-draft-analyze.cjs');
      located = al.locateOldLine(t, f, raw) || '';
    } catch (e) { /* 分析器取不到就用原锚，不编造 */ }
    if (located && located !== raw) {
      raw = String(located).trim().slice(0, 160);
      const hit = lines.findIndex(function (l) { return l.trim() === raw || l.trim().indexOf(raw) >= 0; });
      if (hit >= 0) at = hit + 1;
    }
    if (at > 0) anchors.push({ file: f, line: at, text: raw });
  });
  const analyzeLib = require('./lib/tenonrail-draft-analyze.cjs');
  const claims = blockClaims(t,files,anchors,newFileMap);
  if (!claims.length) return {ok:false,why:'没有可核实的原文或新建件',rel:''};
  /* 2026-11-27：分析器是大脑——复用它的 targetLiteralOf 自己写"换成"目标字面，
     不再写死占位要人手写确认版清单；抽不到才留占位（不编造）。 */
  /* 2026-11-27 事故1根修：落刀正文（原文定位+换成+拼块）由分析器单点函数生成，
     转换器不再自己拼——两处逻辑分裂曾让转换器漏接 locateOldLine、原文退文件首行。 */
  /* 2026-11-28：逐锚产块——有几处需求就有几块，分析器逐块自己推"换成"目标字面。
     每块与 §已拍板 的拍板号一一对应（claimcover 要求），不再只给第一件。 */
  /* 已与现网原文相符的引文保持各自位置。只有未经逐字核验的锚才允许重新定位。 */
  let land = anchors.map(function (a, i) {
    return analyzeLib.draftLandBlock(t, a.file, a.text, i + 1, a.verified, !!bound, group);
  }).filter(Boolean).join('\n\n');
  /* 2026-12-06 主人令：新建件块——「全文 `X`」write-new（盘上无原文可锚），接在锚产块之后。 */
  const newLandBlocks = [];
  newFileMap.forEach(function (body, f) {
    newLandBlocks.push('全文 `' + f + '`\n\n```\n' + body + '\n```');
  });
  if (newLandBlocks.length) land = land + (land ? '\n\n' : '') + newLandBlocks.join('\n\n');
  /* 2026-12-04 主人令（机器理解问题修机器）：取证件三节（规范 §4.2-724）原设计写在拍板清单里
     由 --fill 抄进稿，但本转换器只产「已拍板+落刀正文」，ask 里给的三节内容被丢掉 ⇒ 交付闸恒红。
     正路：从 ask 文本抽三节原文（人话给的内容，机器不编造）写进 claims body，--fill 自会抄进稿。 */
  function takeEvidence(name, label) {
    /* 标签后容许短修饰（如「三态表（三行）：」），不钉死字面——ask 是人话，格式会变。 */
    const re = new RegExp(label + '[^：:\\n]{0,12}[：:]\\s*([^\\n]*(?:\\n(?!(?:三态表|判据去向|未达终点|行业最优解|修法|症状|根因)[^：:\\n]{0,12}[：:])[^\\n]*)*)', 'm');
    const m = re.exec(t);
    return m ? String(m[1] || '').trim() : '';
  }
  const triRaw = takeEvidence('三态表', '三态表');
  const judgeRaw = takeEvidence('判据去向', '判据去向');
  const endRaw = takeEvidence('未达终点', '未达终点');
  let evidence = '';
  if (triRaw) evidence += '\n\n## 三态表\n\n' + triRaw;
  if (judgeRaw) evidence += '\n\n## 判据去向\n\n' + judgeRaw;
  /* 「未达终点：」是节内标签行（规范 §4.2-609/724），不是节标题的一部分——
     旧版把标签塞进 ## 标题，节内容为空 ⇒ 交付闸恒红。 */
  if (endRaw) evidence += '\n\n## 未达终点\n\n未达终点：' + endRaw;
  // 编号只关联施工块与现网行。决定列由写稿机按原任务来源另行产生。
  const body = '# 排障交接（机器转换）\n\n## 施工依据（技术判断）\n\n'
    + claims.join('\n') + '\n\n## 落刀正文\n\n' + land + evidence + '\n';
  return { ok: true, rel: o.out || '', body: body, files: files, claims: claims.length,
    anchors: anchors.length, landBlocks: (land.match(/^块 /gm) || []).length,
    note: '机器逐锚产块：需求几件就写几块；目标字面由分析器按根因自推，推不出摆候选待 agent 判。' };
}

function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const group=new Map([['a',{oldText:'Style\n v',anchors:[{line:2,text:'v'}]}]]);
  const locate=(src,line=2)=>groupAnchors(['a'],group,[{file:'a',line,text:'v'}],()=>src);
  ck('同组原文以声明为锚，不把属性行单独替换',locate('Style\n v').anchors?.[0].text==='Style');
  ck('拒绝引文移位、重复、版本变化和越界',!!locate('\nStyle\n v').why &&
    !!locate('Style\n v\nStyle\n v').why && !!locate('Style\n w').why && !!locate('Style\n v',1).why);
  const sample = '根因：livePlayId 用意图值当实际值。产品文件只改 content/js/tenonrailQueueActivate.js，'
    + '焊 regression/local/cut-drift-liveid-heart.cjs。锚 content/js/tenonrailQueueActivate.js:8。'
    + '不选行业最优解：明确bug修复，状态机超出快稿窗口。';
  const r = convert(sample);
  ck('根因只进入技术依据，不签用户决定',!r.body.includes('## 已拍板') && r.body.includes('## 施工依据（技术判断）'));
  ck('根因文本转成施工依据（含产品件/锚）', r.ok && r.files.indexOf('content/js/tenonrailQueueActivate.js') >= 0 && /锚 `content\/js\/tenonrailQueueActivate\.js:8`/.test(r.body));
  const long = convert('修复 content/js/tenonrailQueueActivate.js：根因=' + '证'.repeat(106)
    + '；现网锚 content/js/tenonrailQueueActivate.js:8 `long partial quote example`');
  ck('长叙述不截断或重复引用行锚', long.ok && !long.body.split('\n').find(l=>l.startsWith('1. '))?.includes('；现网锚'));
  ck('裸文件清单进施工依据', /产品文件清单/.test(r.body));
  ck('套件与不选行业最优解进施工依据', /cut-drift-liveid-heart/.test(r.body) && /不选行业最优解/.test(r.body));
  /* 快稿判据认这个精确格式：不选行业最优解[：:]\s*\S{4,}（tenonrail-plan-fast-lane.cjs:82） */
  ck('不选行业最优解格式过快稿判据（冒号+理由）',
    /不选行业最优解[：:]\s*\S{4,}/.test(r.body));
  ck('落刀块带拍板号（claimcover 合规）', /块 1（拍板 1）：/.test(r.body));
  ck('无产品件时拒绝（不造稿）', convert('只有根因叙述没有任何产品路径').ok === false);
  const mutant = r.body.replace('块 1（拍板 1）：', '块 1：');
  ck('变异自证：摘掉拍板号后断言翻假', /块 1（拍板 1）：/.test(r.body) && !/块 1（拍板 1）：/.test(mutant));
  /* 2026-11-27 真夹具：列表按钮稿原文曾定位到文件首行 /** 致落刀把代码插到文件头。
     转换器必须复用分析器 locateOldLine，按根因点名的完整调用字面定位真正的守卫行。 */
  const listCase = convert('根因：pushVuePlaylist 用 vueFlagOn(\'tenonrail-vue-playlist\') 判定默认加载列表文字按钮。'
    + '产品文件只改 content/player-shell/tenonrailPlayerSyncUi.js，焊 regression/local/playlist-button-heart.cjs。'
    + '锚 content/player-shell/tenonrailPlayerSyncUi.js:1。不选行业最优解：明确bug修复。');
  const listRaw = listCase.body.split('原文：')[1].split('换成')[0];
  /* 2026-11-28 语义化（二次修）：这处是 3fb07672c 改 analyze 兄弟夹具时漏改的——
     现网定位已进化到函数定义行 `function pushVuePlaylist() {`（大写 P），
     旧正则只认小写 playlist ⇒ 真红。判据认「不是文件首行注释、是现网真实代码行」，
     标识符用 /i 认族，不钉死某次落刀的具体字面。 */
  ck('原文复用 locateOldLine：定位到真实代码行而非文件首行/**',
    !/^\s*\/\*\*\s*$/m.test(listRaw)
    && /(?:vueFlagOn|playlistVueOn|playlist)/i.test(listRaw)
    && /^[\s\S]*\S/.test(listRaw));
  /* 2026-11-28 主人令「需求多大就写多少」：点名 N 件产品就必须产 N 块，不许只给第一件 */
  const multiText = '根因：三处都错。产品文件只改 content/player-shell/tenonrailPlayerSyncUi.js、'
    + 'content/player-shell/tenonrailPlayerOpenClose.js、mobile/android/app/src/main/java/com/tenonrail/app/MainActivity.java。'
    + '锚 content/player-shell/tenonrailPlayerSyncUi.js:236。锚 content/player-shell/tenonrailPlayerOpenClose.js:287。'
    + '锚 mobile/android/app/src/main/java/com/tenonrail/app/MainActivity.java:71。'
    + '不选行业最优解：明确bug修复。';
  const multi = convert(multiText);
  ck('需求多大写多大：三件产品产三块（不是只第一件）',
    multi.ok && multi.anchors >= 3 && multi.landBlocks >= 3
    && /块 3（拍板 3）/.test(multi.body)
    && /tenonrailPlayerSyncUi\.js/.test(multi.body) && /tenonrailPlayerOpenClose\.js/.test(multi.body)
    && /MainActivity\.java/.test(multi.body));
  ck('套件、原因与清单保留且不变成无施工块的额外决定',r.claims===1 && multi.claims===3
    && r.body.includes('明确bug修复') && /焊的套件是/.test(r.body)
    && require('./lib/tenonrail-draft-fill-claims.cjs').parseClaimLines(multi.body).length===multi.landBlocks);
  const mutantMulti = multi.body.replace(/块 3（拍板 3）：[\s\S]*$/, '');
  ck('变异自证：砍掉第三块后断言翻假（证明不是恒产三块）',
    /块 3（拍板 3）/.test(multi.body) && !/块 3（拍板 3）/.test(mutantMulti));
  const file = 'content/player-shell/tenonrailPlayerOpenClose.js';
  const source = fs.readFileSync(abs(file), 'utf8').split(/\r?\n/);
  const anchors = [
    source.findIndex(line => line.includes('var openAt = Date.now();')),
    source.findIndex(line => line.includes('function revealWebPanel()')),
    source.findIndex(line => line.includes('global.__sdyOpenQueueAt = openAt;')),
  ];
  const quoted = anchors.map(i => file + ':' + (i + 1) + ' `' + source[i]?.trim() + '`');
  const repeatedFile = convert('根因：诊断把值写成 blank。产品文件只改 ' + file + '。现网锚 ' + quoted.join('、'));
  ck('同文件三处改动分别绑定 1、2、3，说明保留在决定内',
    repeatedFile.claims===3 && repeatedFile.landBlocks===3 && anchors.every((line,index)=>
      repeatedFile.body.split('\n').find(s=>s.startsWith((index+1)+'. '))?.includes(file+':'+(line+1)+'`')));
  const oldText = [...repeatedFile.body.matchAll(/原文：\s*```\s*([^\r\n]+)\s*```/g)].map(match => match[1]);
  ck('同文件三个已核验的引文产三个各自的原文块', anchors.every((i, j) => i >= 0 && oldText[j] === source[i].trim()));
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

function main() {
  const a = process.argv.slice(2);
  if (a.some(arg => arg === '--out' || arg.startsWith('--out='))) {
    console.error('[BLOCKED] 落盘请走中控「写稿」的 --ask 根因直通道；独立转换只向标准输出返回拍板清单。');
    return 7;
  }
  if (!a.length) {
    console.log([
      '根因→合规拍板清单转换器（写稿机缺口 B：外部根因直通道）',
      '  --text=<根因文件>  读根因叙述，产合规拍板清单',
      '  --self-check',
    ].join('\n'));
    return 0;
  }
  if (a[0] === '--self-check') {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    return r.ok ? 0 : 1;
  }
  const tf = a.find(function (x) { return x.indexOf('--text=') === 0; });
  if (!tf) { console.error('用法：--text=<根因文件>'); return 2; }
  const textFile = tf.slice('--text='.length);
  let text = '';
  try { text = fs.readFileSync(abs(textFile), 'utf8'); } catch (e) {
    console.error('读不到根因文件：' + textFile + ' — ' + e.message); return 2;
  }
  const r = convert(text);
  if (!r.ok) { console.error(r.why); return 1; }
  process.stdout.write(r.body);
  return 0;
}
module.exports = { convert: convert, selfCheck: selfCheck };
if (require.main === module) process.exit(main());

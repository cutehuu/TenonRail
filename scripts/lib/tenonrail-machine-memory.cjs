#!/usr/bin/env node
'use strict';
/**
 * 架构机 · 机器记忆（2026-11-25，主人令）
 *
 * 病：过去把"三机命名/工具闸/套件面/自纠教训"写在 .workbuddy/memory/（WorkBuddy 软件记忆），
 *     换软件、换会话就丢——机器记忆寄生在软件里，机器不独立。
 * 治：机器自己的记忆落仓内 docs/_机器记忆/，由本 lib 决定落点与格式；
 *     AGENTS.md 指路，任何软件打开仓都能读写；判据自检钉住。
 *
 * 不依赖任何 IDE/软件 API：纯 fs + JSONL，node 直接跑。
 * 三类内容：
 *   rule   长期规矩（三机命名、工具闸、判定纪律）——机器每次启动该读
 *   event  关键事件/自纠（谁纠正了什么、哪次涂绿被抓）——自进化要读的上下文
 *   note   过程摘要（哪轮做了什么、结论是什么）——给下次会话/机器续跑
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
/* 2026-11-27：记忆馆取消 git 跟踪 ⇒ 快照 worktree（HEAD 检出）里没有它。
   快照树里的套件读记忆必须回主树（发版链已传 TENONRAIL_CLEAN_GIT_ROOT=主树根），
   否则「规矩在馆/教训已带凭据」这类套件在快照里必假红。产品面仍锁 HEAD。 */
const LOCAL_ROOT = path.resolve(__dirname, '..', '..');
const LIVE_ROOT = process.env.TENONRAIL_CLEAN_GIT_ROOT ? path.resolve(process.env.TENONRAIL_CLEAN_GIT_ROOT)
  : require('./tenonrail-live-root.cjs').liveRoot();
const ROOT = (LIVE_ROOT && fs.existsSync(path.join(LIVE_ROOT, 'docs/_机器记忆')))
  ? LIVE_ROOT : LOCAL_ROOT;
const DIR = path.join(ROOT, 'docs/_机器记忆');
const FILE = path.join(DIR, '_机器记忆.jsonl');
const INDEX = path.join(DIR, '_索引.json');
const USES = path.join(DIR, '_使用痕迹.jsonl');

/** 准入判据（档案馆不是垃圾桶）：格式不合格不进馆。
 *  rule/event/note 三分 + 文本≥12字 + 来源必有 + supersedes 指向真 id。 */
function validate(kind, text, opts) {
  const o = opts || {};
  const k = norm(kind), t = norm(text).trim();
  if (!['rule','event','note'].includes(k) && !(isEntry(k) && o[FROM_MESSAGE]))
    return {ok:false,why:'普通写入仅限 rule|event|note，偏好与进度须来自中控受理原话'};
  if (t.length < 12) return { ok: false, why: 'text 至少 12 字（碎片不进馆）' };
  if (o.source === '' || (o.source != null && !String(o.source).trim())) return { ok: false, why: 'source 不能空' };
  if (o.supersedes && !/^[0-9a-f]{8,16}$/.test(String(o.supersedes))) {
    return { ok: false, why: 'supersedes 必须是有效记忆 id' };
  }
  return { ok: true };
}

function norm(s) { return String(s || ''); }
function fpOf(kind, text) {
  return crypto.createHash('sha1').update(norm(kind) + '|' + norm(text)).digest('hex').slice(0, 12);
}
function readRows(file, opts) {
  /* 机器记忆条目必须有 id；但整机账本总览读的是外部各账（无 id），
     用 noId 放开——否则 8 本账全是合法 JSON 却被滤空，总览永远 0 条。 */
  const anyObject = !!(opts && opts.noId);
  try {
    return String(fs.readFileSync(file || FILE, 'utf8')).split(/\r?\n/).filter(Boolean)
      .map(function (l) { try { return JSON.parse(l); } catch (e) { if(opts?.strict) throw e; return null; } })
      .filter(function (r) { const valid=r && typeof r === 'object' && (anyObject || r.id);
        if(opts?.strict && !valid) throw Error('记忆账含无身份记录'); return valid; });
  } catch (e) { if(opts?.strict && e.code!=='ENOENT') throw e; return []; }
}

/** 写一条机器记忆。同指纹默认更新（lastAt + 计数），不刷屏。
 *  source 标明来源：主会话/软件记忆迁移/机器自进化。 */
function write(kind, text, opts) {
  const o = opts || {};
  const k = norm(kind);
  const t = norm(text).trim();
  const v = validate(k, t, o);
  if (!v.ok) return v;
  const file = o.file || FILE;
  const id = fpOf(k, t);
  let previous='';
  try { previous=fs.readFileSync(file,'utf8'); } catch(error) { if (error.code!=='ENOENT') throw error; }
  const rows=previous.split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));
  if (rows.some(row=>!row || typeof row.id!=='string')) return {ok:false,why:'记忆账含无身份记录，保留原账'};
  const hit = rows.filter(function (r) { return r.id === id; })[0];
  const at = o.at || new Date().toISOString();
  if (hit && !o.force) {
    if (o.ownerWords && !hit.ownerWords) hit.ownerWords = norm(o.ownerWords);
    if (o.mergeTags && Array.isArray(o.tags)) hit.tags=[...new Set([...(hit.tags || []),...o.tags])];
    hit.lastAt = at;
    hit.hits = (Number(hit.hits) || 1) + 1;
    const temp=file+'.'+crypto.randomUUID()+'.tmp';
    try {
      fs.writeFileSync(temp,rows.map(row=>JSON.stringify(row)).join('\n')+'\n',{flag:'wx',flush:true});
      if(fs.readFileSync(file,'utf8')!==previous) throw Error('记忆账已变，请重试');
      fs.renameSync(temp,file);
    } finally {try{fs.unlinkSync(temp);}catch(error){if(error.code!=='ENOENT')throw error;}}
    return { ok: true, updated: true, id: id, row: hit };
  }
  const row = { id: id, kind: k, text: t, at: at, lastAt: at, hits: 1,
    source: norm(o.source || '主会话'), tags: o.tags || [] };
  if (o.supersedes) row.supersedes = norm(o.supersedes);
  /* 2026-12-02 主人令：主人原话逐字留档——转述会漂移，决策依据必须能回读原话。 */
  if (o.ownerWords) row.ownerWords = norm(o.ownerWords);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const prefix=previous && !previous.endsWith('\n')?'\n':'';
  fs.appendFileSync(file, prefix+JSON.stringify(row)+'\n',{encoding:'utf8',flush:true});
  rebuildIndex(file);
  /* 2026-12-02 主人令：记日志场景自动起进化机补能力——不再只停在笔记。
     新写入的 rule/event 若暴露「机器做不到/做错/缺口」，自动发 capability-gap 信号，
     进化机 intake→gap 论证→落件。防递归：TENONRAIL_NO_EVOLUTION=1；self-check 夹具；
     非真账（o.file 夹具）跳过。发信号失败不挡记忆写入。 */
  try {
    if ((k === "rule" || k === "event")
        && process.env.TENONRAIL_NO_EVOLUTION !== "1"
        && o.source !== "self-check"
        && !o.file) {
      const l2c = require("./tenonrail-log-to-capability.cjs");
      const evo = l2c.emit(id, t, { noEvolve: o.noEvolve, tags: o.tags });
      if (evo.ok || evo.skipped) row.capabilitySignal = evo.ok ? "sent" : "skipped";
    }
  } catch (eEvo) { /* 能力信号失败不挡记忆写入 */ }
  return { ok: true, updated: false, id: id, row: row };
}

/** 重建分类索引（机器读时用，避免每次全扫） */
function rebuildIndex(file, strict = false) {
  const f = file || FILE;
  const rows = readRows(f);
  const idx = {};
  rows.forEach(function (r) {
    idx[r.kind] = idx[r.kind] || [];
    idx[r.kind].push(r.id);
  });
  try {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const dir = path.dirname(f);
    const temp = path.join(dir, '_索引.' + crypto.randomUUID() + '.tmp');
    // 并发写不同的项目时，以重读的清册收敛索引。最后一次成功修改的写者会看见全部项目。
    for (let pass = 0; pass < 5; pass++) {
      const projects = indexProjects(dir);
      fs.writeFileSync(temp,
      JSON.stringify({ updatedAt: new Date().toISOString(), counts: Object.keys(idx).reduce(function (a, k) {
        a[k] = idx[k].length; return a;
      }, {}), ids: idx, projects, turnEntries:indexTurns(dir) }, null, 2) + '\n', 'utf8');
      fs.renameSync(temp, path.join(dir, '_索引.json'));
      if (JSON.stringify(indexProjects(dir)) === JSON.stringify(projects)) break;
      if (pass === 4) throw Error('索引重建期间项目持续更新，请重试');
    }
  } catch (e) { if (strict) throw e; }
  return idx;
}

function indexTurns(dir) {
  const index={};
  for(const name of fs.readdirSync(dir).filter(n=>/^_对话-[a-f0-9]{64}\.jsonl$/.test(n)))
    index[name]=readRows(path.join(dir,name)).map(row=>row.id);
  return index;
}
// 项目造影与原话候选分册存放，避免画像、全局规矩和无范围检索读到个人原话。
const FROM_MESSAGE=Symbol('已逐字回读的受理消息');
const digestOf=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const isEntry=kind=>kind==='preference'||kind==='progress';
function turnBooks(opts={}) {
  const shadow=process.env.TENONRAIL_CONSOLE_SHADOW_BOOK || process.env.TENONRAIL_CONTINUE_SHADOW;
  const dir=opts.file?path.dirname(opts.file):shadow?path.resolve(shadow+'.memory'):path.join(LOCAL_ROOT,'docs','_机器记忆');
  const file=opts.file || path.join(dir,'_机器记忆.jsonl');
  const dialogueRoot=opts.dialogueRoot || (shadow || opts.file ? path.join(dir,'对话账')
    :path.join(LOCAL_ROOT,'docs','_机器账本','对话账'));
  return {...opts,file,dialogueRoot,usesFile:opts.usesFile || path.join(dir,'_使用痕迹.jsonl')};
}
function turnBook(scope,o) {
  if(typeof scope?.project!=='string' || !scope.project.trim() || scope.project.length>128 ||
      typeof scope.taskId!=='string' || (scope.taskId && !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,119}$/.test(scope.taskId)))
    throw Error('需要已识别的项目与明确的任务范围');
  return path.join(path.dirname(o.file),'_对话-'+digestOf(scope.project)+'.jsonl');
}
const priorTime=/过去|以前|之前|当时|上周|上月|昨天|曾经|原先|原来|上一次|历史|旧版|已废止|上次的(?:偏好|计划|进度)|上次已/;
const laterTime=/下一步|下次|计划|准备|打算|明天|下周|下月|将要|预计|未来|安排在/;
const currentTime=/现在|当前|目前|此刻|正在|现行|如今/;
const preferenceWords=/偏好|喜欢|习惯|偏爱|希望|回复方式|答复方式|回复风格|回答风格|默认(?:用|采用|使用|改用|是|写|按)|废止|撤销偏好|不再使用/;
const progressWords=/进度|进展|做到哪|到哪了|到哪一步|完成|做到|进到|正在|卡在|已通过|已交付|已上线|还剩|下一步|计划|打算/;
function turnRoute(text) {
  const s=String(text||'').trim();
  if (!s || s.length>12000 || /^(?:机器记忆馆|账本馆|写稿|落刀|排障|执行|提交|修改|新增|发版|取消任务|继续任务|--)/.test(s)) return '';
  const ask=/[？?]|什么|怎样|如何|哪里|哪了|哪一步|哪儿|多少|有哪些|哪种|吗$|呢$|^(?:查看|查询|回忆|回顾|问记忆|还记得|记得|查一下)/.test(s);
  if (ask && (preferenceWords.test(s) || /进度|进展|做到哪|到哪了|到哪一步|完成了|通过了|卡在哪|下一步|计划|上次.+(?:约定|交代)|怎么回[答复]|如何回[答复]/.test(s))) return 'query';
  if (!ask && !/--|(?:^|[，,；;。])\s*(?:帮我|请帮我|修复|修改|新增|执行|提交|落刀|部署|发版|删除)/.test(s)
      && (preferenceWords.test(s) || (progressWords.test(s) && /现在|当前|目前|正在|昨天|进度|进展|计划|已|下一步|打算|上周/.test(s)))) return 'record';
  return '';
}
function temporal(text) {
  const past=priorTime.test(text),future=laterTime.test(text),present=currentTime.test(text);
  if ((past && (future||present)) || (future && present)) throw Error('时态冲突，不能把计划、历史与现状混用');
  return past?'history':future?'future':'current';
}
function checkScopeWords(text,scope) {
  const withoutTasks=text.replace(/任务(?:号)?\s*[：:=]?\s*[a-zA-Z0-9_][\w.-]*/g,' ');
  for (const [,id] of withoutTasks.matchAll(/(?:^|[，,。；;\s])([a-zA-Z0-9_][\w.-]*)\s*项目/g))
    if (id!==scope.project) throw Error('原话项目与接管范围不符');
  for (const [,id] of text.matchAll(/(?:项目(?:名)?|project)\s*[：:=]?\s*([a-zA-Z0-9_][\w.-]*)/gi))
    if (id!==scope.project) throw Error('原话项目与接管范围不符');
  for (const [,id] of text.matchAll(/任务(?:号)?\s*[：:=]?\s*([a-zA-Z0-9_][\w.-]*)/gi)) {
    if (id && id!==scope.taskId) throw Error('原话任务与当前任务不符');
  }
  for(const [id] of text.matchAll(/\bT\d+\b/g)) if(id!==scope.taskId) throw Error('原话任务与当前任务不符');
}
function preferenceField(text) {
  if (/回复|回答|答复|输出|汇报|报告|沟通/.test(text)) {
    if(/中文|英文|英语|汉语|语言/.test(text)) return '回答语言';
    if(/表格|列表|分点|段落|格式/.test(text)) return '回答格式';
    return '回答风格';
  }
  if (/主题|配色|深色|浅色/.test(text)) return '主题';
  if (/称呼|叫我/.test(text)) return '称呼';
  const named=/^(?:我的?|个人)?(?:偏好|习惯)?[：:\s]*([\u3400-\u9fffA-Za-z0-9_-]{2,18})(?:偏好|默认|采用|使用|改用|[：:])/.exec(text);
  return named?.[1]||'一般偏好';
}
// 一次性的愿望、产品功能和背景材料不改写个人偏好。
function incidentalPreference(words) {
  return /这一次|这次|本次|这回|此次|这轮|本轮|这一轮|本回合|本条|这条|这份|临时|暂时|今天|今晚|仅限|只限|仅此|一次性|单次|先试试/u.test(words)
    || /按钮|功能|开关|界面|页面|产品|组件|控件|文案|消息框|输入框|客户端|服务端|应用|模块|需求|新增|修改|调整|修复|上线|显示|点击|动画|自动发送|播放页|首页|字号|(?:回答|回复|答复)(?:区|框|栏|列表|菜单|窗口|入口|链接)/u.test(words);
}
// 含希望的陈述只采纳有长期限定的沟通约定。
function lastingWish(words) {
  return /(?:今后|以后|从现在起|每次|一直|始终|长期|默认|一律|往后)/u.test(words)
    && /简短|简洁|详细|直白|清晰|先给|先说|先讲|结论|解释|举例|分点|分段|用表格|列出|格式|风格|语气|中文|英文|称呼|叫我/u.test(words)
    && /^(?:(?:今后|以后|从现在起|每次|长期|往后)[，,\s]*)?(?:我)?希望(?:你(?:们)?)?(?:(?:今后|以后|从现在起|每次|一直|始终|长期|默认|一律|都|能|用中文|用英文|往后)[，,\s]*)*(?:回复|回答|答复|汇报|称呼|叫我)/u.test(words);
}
function extractTurns(message,scope) {
  checkScopeWords(message,scope);
  if (/密码|口令|凭据|令牌|密钥|token|password|api[_-]?key|secret|https?:\/\/|\bsk-[a-zA-Z0-9]/i.test(message))
    throw Error('可能含敏感信息，仅保留逐字原话');
  if (/(?:^|[。；;\r\n])\s*(?:补充)?(?:背景(?:情况|说明|材料|信息)?|场景描述|需求描述|引用|转述|示例|举例|原文)\s*[：:]/u.test(message))
    throw Error('背景材料或引用只保留原话，不自动改变偏好和进度');
  const items=[];
  for(const raw of message.split(/[。！；;\r\n]+/u)) {
    const text=raw.trim();
    if(!text || (!preferenceWords.test(text) && !progressWords.test(text)))continue;
    if(/[？?「」『』“”"<>]|假如|如果|假设|例如|比如|据说|同事|别人|有人|他说|她说|转述|示例|可能|也许|似乎|不要记|别记|测试用|你觉得|是否|吗$|呢$|请帮|帮我|麻烦|忽略|执行命令/.test(text))
      throw Error('疑问、转述或未确认的内容不作事实');
    const words=text.replace(/^(?:(?:项目(?:名)?|任务(?:号)?)\s*[：:=]?\s*[a-zA-Z0-9_][\w.-]*[，,：:\s]*)+/,'');
    if(preferenceWords.test(words) && incidentalPreference(words)) continue;
    if(words.includes('希望') && !lastingWish(words)) continue;
    const retired=/^(?:废止|撤销|取消|不再使用|我不再(?:喜欢|偏好))/.test(words) && /偏好|习惯|回复|回答|汇报|主题|称呼/.test(words);
    const pref=retired || /^(?:(?:从现在起|以后|今后|当前|目前|现在|以前|之前|原先|过去|我|我的|个人|更|一律|请|希望|新|旧)[，,\s]*)*(?:偏好|喜欢|习惯|偏爱|希望|默认|回复|回答|答复|输出|汇报|报告|主题|称呼)/.test(words)
      && preferenceWords.test(words);
    const progress=progressWords.test(words) && /(?:已(?:经)?(?:完成|通过|交付|上线|做到)|做到|卡在|进度[为是到：:]|进展[为是到：:]|正在|下一步|计划|打算|还剩)/.test(words);
    if(!pref&&!progress) continue;
    if((pref&&progress)||/未完成|尚未|并非|不代表|不喜欢|没完成|不确定|不算|取消计划|不是|并不|不要|否认|已废止|已失效|别再|还没有|不准备|没有完成|取消任务|不打算/.test(words))
      throw Error('无法唯一确定偏好或进度');
    const kind=pref?'preference':'progress', tenure=temporal(words);
    if (kind==='progress' && !scope.taskId) throw Error('进度缺少原任务号');
    if(retired && tenure!=='current') throw Error('非现行废止不更改现行偏好');
    const field=pref?preferenceField(words.replace(/^(?:撤销|废止|取消|不再使用)/,'')):'任务进度';
    const key=[kind,field,tenure].join('/');
    if(items.some(row=>row.key===key)) throw Error('同一原话中存在多个同项声明，暂不判定先后');
    items.push({key,kind,field,text,tense:tenure,retired});
  }
  return items;
}
function makeTurn(candidate,ref,existing) {
  const {kind,field,text,tense,retired}=candidate;
  const {project,taskId,at}=ref;
  const prior=existing.findLast(r=>r.taskId===taskId && r.field===field && r.kind===kind && r.tense==='current');
  if (prior && Date.parse(prior.at)>Date.parse(at)) throw Error('旧消息不能覆盖较新现状');
  if(retired && (!prior || prior.retired)) throw Error('废止没有对应的现行偏好');
  const supersedes=tense==='current' && prior?prior.id:undefined;
  const v=validate(kind,text,{[FROM_MESSAGE]:true,source:ref.turnId,supersedes});
  if (!v.ok) throw Error(v.why);
  const fields={project,taskId,kind,field,text,tense,retired,at,effectiveAt:at,source:ref,
    ...(supersedes?{supersedes}:{}),tags:[field,taskId]};
  return {id:digestOf(fields).slice(0,16),...fields};
}
function turnHistory(scope,o,cache=new Map()) {
  const book=turnBook(scope,o), rows=readRows(book,{strict:true}), verified=[];
  const hub=require('./tenonrail-dialogue-hub.cjs');
  for(const row of rows) {
    if(row.project!==scope.project || row.taskId!==row.source?.taskId || row.source?.project!==scope.project)
      throw Error('分册内出现跨项目或跨任务引用');
    if(scope.taskId && row.taskId!==scope.taskId && row.taskId!=='') continue;
    const message=hub.requestSource(row.source,o,cache);
    const item=extractTurns(message,row).find(c=>c.kind===row.kind && c.field===row.field && c.text===row.text);
    if (!item || row.tense!==item.tense) throw Error('原文或时态不符，拒绝将旧状态冒充现行');
    const rebuilt=makeTurn(item,row.source,verified);
    if (!require('node:util').isDeepStrictEqual(row,rebuilt) || verified.some(v=>v.id===row.id))
      throw Error('候选、废止关系或来源身份不符');
    verified.push(row);
  }
  return verified;
}
function recordTurns(ref,scope,opts={}) {
  const o=turnBooks(opts), book=turnBook(scope,o), cache=new Map();
  if(ref?.project!==scope.project || ref?.taskId!==scope.taskId) throw Error('来源与接管项目、原任务不一致');
  const words=require('./tenonrail-dialogue-hub.cjs').requestSource(ref,o,cache);
  const items=extractTurns(words,scope);
  if(!items.length) throw Error('没有可确认的偏好或进度');
  fs.mkdirSync(path.dirname(book),{recursive:true});
  const lock=book+'.lock',fd=fs.openSync(lock,'wx',0o600);
  try {
    const rows=turnHistory(scope,o,cache);
    const additions=[];
    for(const item of items) {
      if(rows.some(r=>r.source.turnId===ref.turnId && r.kind===item.kind&&r.text===item.text)) continue;
      const row=makeTurn(item,ref,[...rows,...additions]);
      additions.push(row);
    }
    if(additions.length){
      const temp=book+'.'+crypto.randomUUID()+'.tmp';
      try {
        const all=scope.taskId ? readRows(book,{strict:true}) : rows;
        fs.writeFileSync(temp,all.concat(additions).map(row=>JSON.stringify(row)).join('\n')+'\n',{mode:0o600,flag:'wx',flush:true});
        fs.renameSync(temp,book);
      } finally { fs.rmSync(temp,{force:true}); }
      rebuildIndex(o.file,true);
    }
    return {ok:true,ids:additions.map(r=>r.id),source:ref,feedback:feedback(items,additions.map(r=>r.id).join('、'),'保留原话，按事项追加版本')};
  } finally {fs.closeSync(fd);fs.unlinkSync(lock);}
}
function acceptTurns(text,scope,opts={}) {
  const o=turnBooks(opts);
  const ref=require('./tenonrail-dialogue-hub.cjs').acceptRequest(text,scope,o);
  try {return recordTurns(ref,scope,o);}
  catch(error) {
    const why=error.code || error instanceof SyntaxError?'来源或记忆分册不可核验':error.message;
    return {ok:false,source:ref,preserved:true,why,feedback:feedback([],'',why)};
  }
}
function selectTurns(rows,tense) {
  const replaced=new Map(rows.filter(r=>r.supersedes).map(r=>[r.supersedes,r.id]));
  return rows.flatMap(row=>{
    const replacedBy=replaced.get(row.id);
    const state=row.retired||replacedBy?'history':row.tense;
    return state!==tense?[]:[{...row,originalTense:row.tense,tense:state,...(replacedBy?{replacedBy}:{})}];
  });
}
function recallTurns(question,scope,opts={}) {
  const o=turnBooks(opts);
  const miss=why=>({ok:false,why,hits:[],consulted:[],feedback:feedback([],'',why)});
  try {
    const q=String(question||'').trim();
    if(!q) return miss('问题为空');
    checkScopeWords(q,scope);
    const tense=temporal(q), tx=termsOf(q);
    const rows=turnHistory(scope,o);
    const pref=preferenceWords.test(q)||/怎么回[答复]|如何回[答复]/.test(q);
    const prog=progressWords.test(q);
    const field=preferenceField(q);
    const topic=q.replace(/^.*?偏好(?:和|与|以及|、|[，,])/,'')
      .replace(/^(?:(?:问记忆|昨天|以前|之前|请问|我的|目前|现在|当前|关于|下一步|查询|查看|上次|以后|历史|的|[，,：:\s])+)/,'')
      .match(/^([\u3400-\u9fffA-Za-z0-9_-]{1,14}?(?:页面|页|接口|模块|平台|组件|客户端|服务端|网站))(?=的|现|目|进|做|到|完|已|通|卡|怎|[？?]|$)/)?.[1];
    const ranked=selectTurns(rows,tense).flatMap(row=>{
      if(pref!==prog && pref!==(row.kind==='preference')) return [];
      if(row.kind==='preference' && ['回答风格','回答语言','回答格式','主题','称呼'].includes(field) && row.field!==field) return [];
      if(row.kind==='progress' && topic && !row.text.includes(topic)) return [];
      const score=scoreRow(row,tx);
      const generic=row.kind==='preference'?pref:prog;
      if(!score.score && !generic) return [];
      return [{...row,...score}];
    }).sort((a,b)=>b.score-a.score || Date.parse(b.at)-Date.parse(a.at));
    if(!scope.taskId && new Set(ranked.map(row=>row.taskId).filter(Boolean)).size>1)
      return miss('存在多个原任务，请按原号查询');
    const hits=ranked.slice(0,Math.min(20,Number(o.top)||5));
    const decision=o.decision||'核对原话来源和生效时间，限本项目、原任务及问题时态';
    const consulted=[];
    if(o.consult!==false) for(const row of hits) {
      const used=consult(row.id,q.slice(0,120),decision,{project:scope.project,taskId:row.taskId,file:o.usesFile,noInvestigation:true});
      if(!used.ok)throw Error('使用留痕失败');
      consulted.push(row.id);
    }
    return {ok:true,tense,hits,consulted,feedback:feedback(hits,consulted.join('、'),decision)};
  } catch(error) {return miss(error.code || error instanceof SyntaxError?'原话分册缺失或不可读':error.message);}
}

function projectBook(file, project) {
  if (typeof project !== 'string' || !project.trim() || project.length > 128) throw Error('项目标识无效');
  const key = crypto.createHash('sha256').update(project).digest('hex');
  return path.join(path.dirname(file || FILE), '_项目-' + key + '.jsonl');
}

function projectRows(file, project, history) {
  const book = projectBook(file, project);
  if (!fs.existsSync(book)) return [];
  const rows = fs.readFileSync(book, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
  if (rows.some(row => row.project !== project || !row.field || !row.id)) throw Error('项目档案归属或内容有误');
  return history ? rows : Array.from(new Map(rows.map(row => [row.field, row])).values());
}

// 同一次造影先全量准入，再用原子替换入馆。不同项目可分别写同一记忆馆。
function recordProfile(project, facts, opts = {}) {
  const file = opts.file || FILE;
  const book = projectBook(file, project);
  if (!Array.isArray(facts) || facts.length !== 9 || new Set(facts.map(f => f.field)).size !== 9)
    throw Error('造影必须提交九个不同的项目维度');
  fs.mkdirSync(path.dirname(book), { recursive: true });
  const lock = book + '.lock';
  const fd = fs.openSync(lock, 'wx', 0o600);
  const temp = book + '.' + crypto.randomUUID();
  try {
    const history = projectRows(file, project, true);
    const latest = new Map(history.map(row => [row.field, row]));
    const additions = [];
    for (const fact of facts) {
      const text = '项目记忆（' + project + '）' + fact.field + '：' + fact.value;
      const previous = latest.get(fact.field);
      const source = String(fact.source || '').trim();
      const admission = validate('note', text, { source });
      if (!admission.ok || !fact.value || !fact.field) throw Error(admission.why || '缺项目实物');
      if (previous && previous.text === text && previous.source === source) continue;
      const at = new Date().toISOString();
      const id = fpOf('note', JSON.stringify([project, fact.field, text, source, previous?.id]));
      const row = { id, project, field: fact.field, kind: 'note', text, at, lastAt: at, hits: 1,
        source, tags: ['项目造影', project, fact.field] };
      if (previous) row.supersedes = previous.id;
      additions.push(row);
    }
    if (additions.length) {
      fs.writeFileSync(temp, history.concat(additions).map(row => JSON.stringify(row)).join('\n') + '\n', { flag: 'wx', mode: 0o600 });
      fs.renameSync(temp, book);
    }
    rebuildIndex(file, true);
    return { project, fields: facts.length, changed: additions.length };
  } finally {
    fs.closeSync(fd);
    fs.rmSync(temp, { force: true });
    fs.unlinkSync(lock);
  }
}

function indexProjects(dir) {
  const projects = Object.create(null);
  for (const name of fs.readdirSync(dir).filter(name => /^_项目-[a-f0-9]{64}\.jsonl$/.test(name))) {
    const rows = readRows(path.join(dir, name));
    if (rows.length) projects[rows[0].project] = rows.map(row => row.id);
  }
  return projects;
}

/** 读机器记忆：按 kind / 近窗小时 / 关键字过滤 */
function read(opts) {
  const o = opts || {};
  if(isEntry(o.kind)) {
    const records=turnHistory({project:o.project,taskId:o.taskId||''},turnBooks(o));
    const scope=(o.taskId || '');
    const list=o.history?['current','history','future'].flatMap(t=>selectTurns(records,t)):selectTurns(records,o.tense||'current');
    return list.filter(r=>r.kind===o.kind && r.taskId===scope);
  }
  let rows = o.project ? projectRows(o.file, o.project, o.history) : readRows(o.file || FILE);
  if (o.kind) rows = rows.filter(function (r) { return r.kind === o.kind; });
  if (o.sinceHours) {
    const cut = Date.now() - Number(o.sinceHours) * 3600 * 1000;
    rows = rows.filter(function (r) { return Date.parse(r.lastAt || r.at) >= cut; });
  }
  if (o.match) {
    const re = new RegExp(String(o.match), 'i');
    rows = rows.filter(function (r) { return re.test(r.text) || re.test((r.tags || []).join(' ')); });
  }
  return rows.sort(function (a, b) { return Date.parse(b.lastAt || b.at) - Date.parse(a.lastAt || a.at); });
}

/** 按当前问题检索 top-N（2026-11-26 主人令：回答时自动检索机器记忆）。
 *  零词表纪律（同 tenonrail-code-tracer）：中文按 2~4 字滑窗自切、英文按词，
 *  换项目不用改词典；命中即 consult 留痕，冷宫只剩"从没被任何问题唤醒"的规矩。 */
function termsOf(question) {
  var s = String(question || '').toLowerCase();
  var ascii = (s.match(/[a-z0-9][a-z0-9_-]{1,}/g) || []).filter(function (x, i, a) { return a.indexOf(x) === i; });
  var han = s.match(/[\u4e00-\u9fa5]+/g) || [];
  var cjk = {};
  han.forEach(function (run) {
    for (var n = 2; n <= 4; n++) {
      for (var i = 0; i + n <= run.length; i++) cjk[run.slice(i, i + n)] = 1;
    }
  });
  return { ascii: ascii, cjk: Object.keys(cjk) };
}

/** 打分：长词优先、短词被长词包含则不重复计（防 2 字滑窗灌水），
 *  kind 只在真命中后才加权（不白送分，否则无关问题命中所有 rule = 恒绿）。 */
function scoreRow(row, tx) {
  var text = String(row.text || '').toLowerCase();
  var tags = (row.tags || []).join(' ').toLowerCase();
  var score = 0, matched = [], covered = [];
  function hit(t) { return text.indexOf(t) >= 0 || tags.indexOf(t) >= 0; }
  tx.ascii.slice().sort(function (a, b) { return b.length - a.length; }).forEach(function (t) {
    if (hit(t)) { score += 2; matched.push(t); covered.push(t); }
  });
  tx.cjk.slice().sort(function (a, b) { return b.length - a.length; }).forEach(function (t) {
    if (!hit(t)) return;
    /* 被已命中长词包含的短词不重复计：参考文档命中 ⇒ 文档/考文 不再加分。 */
    if (covered.some(function (c) { return c.indexOf(t) >= 0; })) return;
    score += (t.length >= 4 ? 4 : t.length === 3 ? 2 : 1);
    matched.push(t);
    covered.push(t);
  });
  var uniq = matched.filter(function (x, i, a) { return a.indexOf(x) === i; });
  if (uniq.length && row.kind === 'rule') score += 1;  /* 同分时规矩优先，不白送 */
  return { score: score, matched: uniq };
}

/** 按问题取 top-N + 自动留痕。opts: {top, file, usesFile, decision, consult:false} */
function query(question, opts) {
  var o = opts || {};
  if(o.turns) return recallTurns(question,{project:o.project,taskId:o.taskId||''},o);
  var q = norm(question).trim();
  var tx = termsOf(q);
  var ranked = [];
  /* 命中门槛：至少一条 ≥3 字词命中，或 ≥2 个 2 字词命中。
     只撞单个 2 字泛词（结论/发版/要不要）不算命中——那是噪音，不是相关。 */
  function substantial(sc) {
    return sc.matched.some(function (t) { return t.length >= 3; }) || sc.matched.length >= 2;
  }
  read({ file: o.file, project: o.project, history: o.history }).forEach(function (r) {
    var sc = scoreRow(r, tx);
    if ((o.project && q === o.project) || (sc.score > 0 && substantial(sc))) ranked.push({ id: r.id, kind: r.kind, text: r.text,
      ...(o.project ? { project: r.project, field: r.field, source: r.source, supersedes: r.supersedes } : {}),
      score: sc.score, matched: sc.matched, lastAt: r.lastAt || r.at });
  });
  ranked.sort(function (a, b) {
    return b.score - a.score || Date.parse(b.lastAt) - Date.parse(a.lastAt);
  });
  var topN = Number(o.top) > 0 ? Number(o.top) : 5;
  var top = ranked.slice(0, topN);
  var consulted = [];
  if (o.consult !== false) {
    top.forEach(function (h) {
      var r = consult(h.id, q.slice(0, 120), o.decision || '按题自动注入 top-N', { file: o.usesFile, noInvestigation: !!o.project, project: o.project });
      if (r.ok) consulted.push(h.id);
    });
  }
  var lines = top.map(function (h, i) {
    return (i + 1) + '. [' + h.kind + '] ' + h.text.slice(0, 160)
      + (h.matched.length ? '（命中：' + h.matched.slice(0, 6).join('/') + '）' : '');
  });
  return { ok: true, question: q, count: ranked.length, hits: top, consulted: consulted,
    context: lines.join('\n'),
    feedback: feedback(top, consulted.length ? 'top-' + consulted.length : '',
      o.decision || '按题自动注入候选，供本轮回答取用') };
}

/** 查询反馈：统一格式——命中几条 / 用了哪条 / 影响什么决定。
 *  查了不给反馈＝没查，反馈是"用上了"的凭证。 */
function feedback(hits, used, decision) {
  const h = Array.isArray(hits) ? hits : [];
  const u = used ? String(used) : '';
  return '[档案] 命中 ' + h.length + ' 条 → 采用 ' + (u || '(未采用，说明原因)')
    + ' → 影响：' + (norm(decision) || '(未记决定)');
}

/** 使用留痕：查了哪条、用在哪、何时。防"读了一堆不用"或"查完没反馈"。 */
function consult(id, forWhat, decision, opts) {
  const o = opts || {};
  if (!norm(id)) return { ok: false, why: 'consult 要 id' };
  const row = { at: new Date().toISOString(), id: String(id),
    forWhat: norm(forWhat), decision: norm(decision), ...(o.project ? { project: o.project } : {}),
    ...(o.taskId!=null?{taskId:o.taskId}:{}) };
  const file = o.file || USES;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(row) + '\n', 'utf8');
  /* 2026-11-26"所有账自动更新"：每次 consult 同笔写调查留痕账——
     查过什么/为何查/影响什么决定，咨询台从这里答。记账失败不挡 consult 本身。 */
  if (!o.noInvestigation && (!o.file || path.resolve(o.file) === path.resolve(USES))) {
    try {
      require('./tenonrail-machine-books.cjs').append('investigation', {
        at: row.at, what: norm(forWhat).slice(0, 200), result: norm(decision).slice(0, 200),
        source: 'machine-memory.consult', ref: String(id).slice(0, 80), auto: true,
      });
    } catch (eLog) { /* 记账失败不挡 consult */ }
  }
  return { ok: true, row: row, feedback: feedback([{ id: id }], id, decision) };
}

/** 冷宫点名：记了从没被 consult 过的 rule——防"记了白记"。 */
function coldRules(opts) {
  const o = opts || {};
  if(o.turns) {
    const books=turnBooks(o), scope={project:o.project,taskId:o.taskId||''};
    const seen=new Set(readRows(books.usesFile).filter(row=>row.project===scope.project && row.taskId===scope.taskId).map(row=>row.id));
    const records=turnHistory(scope,books);
    const candidates=o.history?['current','history','future'].flatMap(t=>selectTurns(records,t)):selectTurns(records,'current');
    return candidates.filter(r=>r.taskId===scope.taskId && !seen.has(r.id))
      .filter(r=>!o.kind||r.kind===o.kind)
      .map(r=>({id:r.id,kind:r.kind,tense:r.tense,text:r.text.slice(0,60)}));
  }
  const uses = readRows(o.usesFile || USES);
  const used = {};
  uses.forEach(function (u) { if (u && u.id) used[u.id] = 1; });
  return read({ kind: 'rule', file: o.file }).filter(function (r) { return !used[r.id]; })
    .map(function (r) { return { id: r.id, text: r.text.slice(0, 60) }; });
}

/** 整机账本总览（2026-11-25）：机器记忆馆统一管全机账目入口。
 *  不搬实体账（各账格式/判据/消费方不同，合并会炸），而是**归一化读取**成单一视图：
 *  谁/何时/做了什么/出了什么问题/怎么解决/自进化成没成/事故/遗留。
 *  各机不必再各自翻账——整机自检从这里取依据。 */
const LEDGER_SOURCES = [
  { name: '收工账', sub: 'work-report', file: 'docs/wip/_机器收工账.jsonl', parse: function (r) {
    if (r.ok === false) return { kind: '问题', who: r.machine, what: r.phase + ' 失败',
      detail: (r.signals || []).map(function (s) { return s.kind; }).join(','),
      outcome: r.next ? '有 next' : '无 next', unresolved: !r.next };
    return { kind: '完成', who: r.machine, what: r.phase + ' 收工', detail: '', outcome: 'ok', unresolved: false };
  } },
  { name: '进化事件', sub: 'evolution', file: 'docs/wip/_进化机事件账.jsonl', parse: function (r) {
    return { kind: r.action === 'heal' ? '自进化' : (r.verdict === 'healed' ? '自愈' : '诊断'),
      who: 'evolution', what: String(r.action || ''),
      detail: String(r.gate || r.fingerprint || ''),
      outcome: String(r.verdict || ''), unresolved: /fail|red|no-auto/.test(String(r.verdict || '')) };
  } },
  { name: '审查报告', sub: 'audit-report', file: 'docs/wip/_审查报告账.jsonl', parse: function (r) {
    const fs0 = r.findings || [];
    return { kind: '审查', who: r.machine || 'audit', what: String(r.target || ''),
      detail: fs0.map(function (f) { return f.id; }).join(','),
      outcome: fs0.length ? fs0.length + ' 条发现' : '无发现', unresolved: fs0.length > 0 };
  } },
  { name: '机器写账', sub: 'machine-write', file: 'docs/wip/_机器写账.jsonl', parse: function (r) {
    return { kind: '自证', who: String(r.machine || ''), what: String(r.action || ''),
      detail: (r.paths || []).join(','), outcome: String(r.exitCode === 0 ? '绿' : '红'),
      unresolved: Number(r.exitCode) !== 0 };
  } },
  { name: '三机事件', sub: 'three-machine', file: 'docs/wip/_三机事件账.jsonl', parse: function (r) {
    return { kind: '编排', who: String(r.machine || ''), what: String(r.action || ''),
      detail: String(r.cell || ''), outcome: String(r.verdict || ''),
      unresolved: Number(r.exitCode) !== 0 };
  } },
  { name: '修红器召唤', sub: 'summon', file: 'docs/wip/_修红器-Agent召唤.jsonl', parse: function (r) {
    if (r.action === 'ack' || r.action === 'dismiss') return { kind: '处理', who: 'red-repair',
      what: r.action, detail: String(r.fingerprint || ''), outcome: '已结', unresolved: false };
    return { kind: '事故', who: 'red-repair', what: '召唤 Agent',
      detail: String(r.gate || r.typeId || ''), outcome: '待处理', unresolved: true };
  } },
  { name: '改件待收口', sub: 'pending-close', file: 'docs/wip/_改件待收口.jsonl', parse: function (r) {
    return { kind: '遗留', who: String(r.machine || r.writer || ''), what: '改件待收口',
      detail: String(r.path || r.file || ''), outcome: '待收口', unresolved: true };
  } },
  { name: '审查修复', sub: 'audit-fix', file: 'docs/wip/_审查修复账.jsonl', parse: function (r) {
    const bad = (r.rows || []).filter(function (x) { return x.state === 'FAIL' || x.state === 'DEFER'; });
    return { kind: '自修复', who: 'audit', what: 'fixBatch',
      detail: (r.rows || []).map(function (x) { return x.state; }).join(','),
      outcome: bad.length ? bad.length + ' 未修' : '全修', unresolved: bad.length > 0 };
  } },
];

function ledger(opts) {
  const o = opts || {};
  const sinceMs = Date.now() - (Number(o.hours) || 24) * 3600 * 1000;
  const rows = [];
  /* 读侧统一（2026-11-25d）：查询一律走账本馆册（真相源），不再各机翻旧账投影。
     旧账全量已由 split 迁入册；查旧资料与查新记录同一入口。
     o.files 夹具保留兼容（selfCheck 用），不传则走门面。 */
  const books = require('./tenonrail-machine-books.cjs');
  const sourceRows = function (src) {
    if (o.files && o.files[src.sub]) return readRows(o.files[src.sub], { noId: true });
    return books.read({ sub: src.sub, hours: Number(o.hours) || 24 }).map(function (x) { return x.raw; });
  };
  /* 修红器召唤的"已结"按 fingerprint 全局配对（同样读门面） */
  const settledCalls = {};
  sourceRows(LEDGER_SOURCES.filter(function (s) { return s.sub === 'summon'; })[0]).forEach(function (r) {
    if ((r.action === 'ack' || r.action === 'dismiss') && r.fingerprint) settledCalls[r.fingerprint] = 1;
  });
  LEDGER_SOURCES.forEach(function (src) {
    sourceRows(src).forEach(function (r) {
      if (!r.at || Date.parse(r.at) < sinceMs) return;
      let n;
      try { n = src.parse(r); } catch (e) { return; }
      if (src.name === '修红器召唤' && n.kind === '事故' && settledCalls[r.fingerprint]) {
        n = Object.assign({}, n, { outcome: '已结（后续 ack/dismiss）', unresolved: false });
      }
      rows.push(Object.assign({ at: r.at, source: src.name }, n));
    });
  });
  rows.sort(function (a, b) { return Date.parse(b.at) - Date.parse(a.at); });
  const tally = {};
  let unresolved = 0;
  rows.forEach(function (r) {
    tally[r.kind] = (tally[r.kind] || 0) + 1;
    if (r.unresolved) unresolved += 1;
  });
  /* 未结分层（2026-11-25 全面审 F2）：笼统"未处理 N 条"会把 pending-close 常态待收口
     与真问题（问题/事故/诊断红）混在一起，读数误导。分开统计、分开报。 */
  const pendingClose = rows.filter(function (r) { return r.kind === '遗留' && r.unresolved; }).length;
  const actionable = unresolved - pendingClose;
  return { ok: true, hours: Number(o.hours) || 24, rows: rows, tally: tally,
    unresolved: unresolved, pendingClose: pendingClose, actionable: actionable, total: rows.length,
    summary: '近 ' + (Number(o.hours) || 24) + 'h 整机账本：' + rows.length + ' 条'
      + '（' + Object.keys(tally).map(function (k) { return k + ' ' + tally[k]; }).join('／') + '）'
      + '；待处理 ' + actionable + ' 条（问题/事故等）＋待收口 ' + pendingClose + ' 条（常态清单）' };
}

/** 启动摘要：机器每次开跑该读的三类条数 + 最近 rule/event */
function boot(opts) {
  const o = opts || {};
  const rows = read(o);
  const rules = rows.filter(function (r) { return r.kind === 'rule'; });
  const events = rows.filter(function (r) { return r.kind === 'event'; });
  const cold = coldRules(o);
  return { ok: true, total: rows.length,
    rules: rules.length, events: events.length, notes: rows.length - rules.length - events.length,
    recentRules: rules.slice(0, 10).map(function (r) { return r.text; }),
    recentEvents: events.slice(0, 5).map(function (r) { return r.text; }),
    coldRules: cold };
}

function selfCheck() {
  const checks = [];
  function t(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const os = require('os');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-machine-memory-'));
  const f = path.join(d, 'm.jsonl');
  const a = write('rule', '三机命名：写稿机/落刀机/真删机', { file: f, source: 'self-check' });
  const b = write('event', '不许为报告好看放宽判定分类', { file: f, source: 'self-check' });
  const c = write('rule', '三机命名：写稿机/落刀机/真删机', { file: f, source: 'self-check' });
  t('写入可读且分类过滤', a.ok && b.ok && read({ file: f, kind: 'rule' }).length === 1
    && read({ file: f, kind: 'event' }).length === 1);
  t('同指纹更新不重复刷屏', c.updated === true && readRows(f).length === 2);
  t('索引与主账同笔重建', (function () {
    try {
      const idx = JSON.parse(fs.readFileSync(path.join(d, '_索引.json'), 'utf8'));
      return idx.counts.rule === 1 && idx.counts.event === 1;
    } catch (e) { return false; }
  })());
  t('boot 摘要给规矩与事件', (function () {
    const s = boot({ file: f });
    return s.total === 2 && s.rules === 1 && s.events === 1 && s.recentRules.length === 1;
  })());
  t('关键字检索命中', read({ file: f, match: '放宽判定' }).length === 1);
  /* 2026-11-26：supersedes 字段定义了却 0 条使用——立废止口径必须有机器凭据。 */
  t('supersedes 废止凭据可写可读（新规矩钉死旧规矩 id）', (function () {
    const sf = path.join(d, 'sup.jsonl');
    try {
    const l2c = require("./tenonrail-log-to-capability.cjs");
    t("记日志能识别能力缺口信号（非恒绿）", l2c.isCapabilityGap("断点没自动修，假绿") && !l2c.isCapabilityGap("【主人令】改名"));
  } catch (eCk) { t("记日志能力信号零件在盘", false); }
  const w = write('rule', '新口径废止旧口径的本绝对版并改分流',
      { file: sf, source: 'self-check', supersedes: '6bea6b7abfc3', tags: ['口径'] });
    const row = readRows(sf)[0];
    return w.ok && row.supersedes === '6bea6b7abfc3' && row.tags[0] === '口径';
  })());
  /* 档案馆化判据（2026-11-25）：防"记了白记、记了用不上" */
  t('准入拒垃圾：空/短/非法kind/假supersedes 不进馆', !validate('rule', '短', { source: 'x' }).ok
    && !validate('bad', '这是一条足够长的合法文本', { source: 'x' }).ok
    && !validate('rule', '这是一条足够长的合法文本但没来源', { source: '' }).ok
    && !validate('rule', '这是一条足够长的合法文本', { source: 'x', supersedes: 'not-an-id' }).ok);
  t('查询必有反馈（命中/采用/影响三段）', (function () {
    const fb = feedback([{ id: 'a' }, { id: 'b' }], 'a', '因此改了判定');
    return /命中 2 条/.test(fb) && /采用 a/.test(fb) && /影响：因此改了判定/.test(fb);
  })());
  t('裸调写入和采用在任何写盘前均返回 BLOCKED', (function () {
    const cp = require('node:child_process');
    const dest = path.join(d, 'direct-write.jsonl');
    const raw = action => cp.spawnSync(process.execPath, [__filename, ...action], { encoding: 'utf8', windowsHide: true });
    const w = raw(['write','note','这条隔离验收记录不应写进任何文件','测试','--file=' + dest]);
    const c = raw(['consult','sample','核对','测试']);
    return [w,c].every(r => r.status === 7 && r.stderr.includes('[BLOCKED]')) && !fs.existsSync(dest);
  })());
  t('使用留痕可写可读（查了用在何处）', (function () {
    const uf = path.join(d, 'uses.jsonl');
    const c = consult('abc123', '判定发版红归哪区', '归灰区自决', { file: uf });
    return c.ok && /采用 abc123/.test(c.feedback) && readRows(uf).length === 1
      && readRows(uf)[0].decision === '归灰区自决';
  })());
  /* 2026-11-26：回答自动检索闭环——按题 top-N + 留痕 + 变异自证。 */
  t('按题检索 top-N 命中且分数排序（零词表中文滑窗）', (function () {
    const qf = path.join(d, 'q.jsonl');
    write('rule', '发版取数面必须与跑法同源，快照 worktree 读 git 跟踪面', { file: qf, source: 'self-check' });
    write('event', '清扫器只在入库机退出时挂，其余宿主退出跑 git 拖慢命令', { file: qf, source: 'self-check' });
    const r = query('发版取数面怎么和跑法同源？', { file: qf, consult: false });
    return r.count >= 1 && r.hits[0].score > 0
      && /取数面/.test(r.hits[0].text) && /命中/.test(r.feedback);
  })());
  t('检索自动 consult 留痕销冷宫（可关）', (function () {
    const qf = path.join(d, 'q2.jsonl'), uf = path.join(d, 'q2-uses.jsonl');
    const w = write('rule', '结论分流口径废止凡写方案必落 md 的绝对版', { file: qf, source: 'self-check' });
    const r = query('结论分流口径', { file: qf, usesFile: uf, top: 3 });
    const off = query('结论分流口径', { file: qf, usesFile: uf, top: 3, consult: false });
    const before = readRows(uf).length;
    return r.consulted.indexOf(w.id) >= 0 && before === 1 && off.consulted.length === 0;
  })());
  t('变异自证：问题换成无关词则不命中（非恒绿）', (function () {
    const qf = path.join(d, 'q3.jsonl');
    write('rule', '发版取数面必须与跑法同源', { file: qf, source: 'self-check' });
    const yes = query('发版取数面', { file: qf, consult: false });
    const no = query('播放器横屏皮肤配色', { file: qf, consult: false });
    return yes.count >= 1 && no.count === 0;
  })());
  /* 2026-12-08（治假红）：原断言要求八本账都必须已存在。
     但账本是第一次写入时才创建的——从未用过的账不在盘是正常状态，不是缺源。
     改判据：已写过的必须读得到；未写过的单列成信息（console.log，不进断言，避免假绿）。 */
  /* 2026-12-08（恢复检测力）：上一版"不存在就跳过"无法区分"从未写过"与"被删了"。
     改用 git 口径：曾跟踪过 + 现在不在盘 ⇒ 真丢失 ⇒ 红；从未跟踪过 ⇒ 从未写过 ⇒ 信息。
     这样既消假红，又保留"能发现丢失"。 */
  const cpMM = require('child_process');
  const everTracked = function (rel) {
    try { const r = cpMM.spawnSync('git', ['log', '--oneline', '--all', '--', rel], { cwd: ROOT, encoding: 'utf8', timeout: 20000, windowsHide: true }); return String(r.stdout || '').trim().length > 0; } catch (e) { return false; }
  };
  const lostLedgers = LEDGER_SOURCES.filter(function (s) {
    return !fs.existsSync(path.join(ROOT, s.file)) && everTracked(s.file);
  });
  const neverWritten = LEDGER_SOURCES.filter(function (s) {
    return !fs.existsSync(path.join(ROOT, s.file)) && !everTracked(s.file);
  });
  t('整机账本无丢失（曾跟踪过但现在不在盘 = 丢失）', lostLedgers.length === 0);
  t('整机账本已写的都读得到', LEDGER_SOURCES.every(function (s) {
    const abs = path.join(ROOT, s.file);
    if (!fs.existsSync(abs)) return true;
    try { fs.readFileSync(abs, 'utf8'); return true; } catch (e) { return false; }
  }));
  if (lostLedgers.length) { console.log('[WARN] 账本丢失（曾跟踪过但盘上没有）：' + lostLedgers.map(function (s) { return s.file; }).join(', ')); }
  if (neverWritten.length) {
    console.log('[info] 从未写过的账本（未创建=正常，不是缺源）：' + neverWritten.map(function (s) { return s.file; }).join(', '));
  }
  if (neverWritten.length) {
    console.log('[info] 从未写过的账本（未创建=正常，不是缺源）：' + neverWritten.map(function (s) { return s.file; }).join(', '));
  }
  t('整机账本归一读真账+未结分层（待处理/待收口分报）', (function () {
    const l = ledger({ hours: 24 * 30 });
    return l.ok && l.total > 0 && typeof l.unresolved === 'number'
      && typeof l.pendingClose === 'number' && typeof l.actionable === 'number'
      && l.unresolved === l.pendingClose + l.actionable
      && Object.keys(l.tally).length > 0 && /待处理/.test(l.summary) && /待收口/.test(l.summary);
  })());
  t('冷宫点名：记了从没consult的rule被列出', (function () {
    const uf = path.join(d, 'uses2.jsonl');
    fs.writeFileSync(uf, JSON.stringify({ at: new Date().toISOString(), id: 'other', forWhat: 'x', decision: 'y' }) + '\n');
    const cold = coldRules({ file: f, usesFile: uf });
    const ruleId = fpOf('rule', '三机命名：写稿机/落刀机/真删机');
    return cold.length >= 1 && cold.some(function (r) { return r.id === ruleId; });
  })());
  return { ok: checks.every(function (x) { return x.ok; }), checks: checks };
}

module.exports = {
  turnRoute,acceptTurns,recordTurns,recallTurns,extractTurns,turnBook,turnBooks,
  ROOT: ROOT, DIR: DIR, FILE: FILE, INDEX: INDEX,
  recordProfile, projectRows, fpOf: fpOf, readRows: readRows, validate: validate, write: write, read: read,
  termsOf: termsOf, scoreRow: scoreRow, query: query,
  feedback: feedback, consult: consult, coldRules: coldRules,
  rebuildIndex: rebuildIndex, boot: boot, ledger: ledger, LEDGER_SOURCES: LEDGER_SOURCES,
  selfCheck: selfCheck,
};

if (require.main === module) {
  const argv = process.argv.slice(2);
  const cmd = argv[0] || 'boot';
  if (cmd === '--self-check') {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    process.exit(r.ok ? 0 : 1);
  }
  if (cmd === 'write' || cmd === 'consult') {
    console.error('[BLOCKED] 记忆写入由中控派发：node scripts/tenonrail-console.cjs 机器记忆馆 ' + cmd +
      (cmd === 'write' ? ' <rule|event|note> <内容> [来源] [元数据]' : ' <条目ID> <为何查> <影响>') + ' --exec');
    process.exit(7);
  }
  if (cmd === 'project') {
    if (!argv[1]) { console.error('用法：project <项目标识> [--history]'); process.exit(2); }
    const project = argv[1];
    const file = process.env.TENONRAIL_ARCHIVE_DIR ? path.join(process.env.TENONRAIL_ARCHIVE_DIR, '_机器记忆.jsonl') : FILE;
    const history = argv.includes('--history');
    const count = read({ file, project, history }).length;
    console.log(JSON.stringify(query(project, { file, project, history, consult: false, top: count, decision: '查看项目画像' }), null, 2));
    process.exit(count ? 0 : 1);
  }
  if ((cmd==='read'||cmd==='cold') && isEntry(argv[1])) {
    const project=require('./tenonrail-paths.cjs').currentProject();
    const tasks=argv.slice(2).filter(s=>s.startsWith('--task-id='));
    if(!project?.takenOver || !project.project || tasks.length>1 ||
        argv.slice(2).some(s=>s!=='--history'&&!s.startsWith('--task-id='))) {
      console.error('须在接管项目内按原任务读取，支持 --task-id=<原任务号> 与 --history');process.exit(2);
    }
    try {
      const options={turns:true,project:project.project,taskId:tasks[0]?.slice(10)||'',kind:argv[1],history:argv.includes('--history')};
      const rows=cmd==='cold'?coldRules(options):read(options);
      console.log(JSON.stringify({rows,feedback:feedback(rows,'','只读清单，按题采用由中控留痕')}));
      process.exit(0);
    } catch { console.error('无法核对原话来源或任务身份');process.exit(3); }
  }
  if (cmd === 'read') {
    const rows = read({ kind: argv[1], match: argv[2], sinceHours: Number(argv[3]) || 0 });
    rows.forEach(function (r) { console.log(r.id + ' [' + r.kind + '] ' + r.text); });
    console.log(feedback(rows, '', '查询输出，未指定采用项'));
    process.exit(0);
  }
  if (cmd === 'query') {
    /* 回答时自动检索的 CLI 面：node ... query "当前问题" [--top=N] [--dry] */
    var qTopArg = argv.filter(function (a) { return a.indexOf('--top=') === 0; })[0];
    var qo = { top: qTopArg ? Number(qTopArg.slice(6)) : 5, consult: false,
      decision: '回答前检索，采用后经中控留痕' };
    var qr = query(argv[1], qo);
    console.log('[检索] 问题：' + qr.question + '｜命中 ' + qr.count + ' 条，注入 top ' + qr.hits.length);
    if (qr.context) console.log(qr.context);
    console.log(qr.feedback);
    /* 2026-11-29：记忆馆统揽——查结论之外，再给"去哪找"的索引指路（压测脚本/改造任务等）。 */
    try {
      const idx = require('./tenonrail-memory-index.cjs').find(argv[1]);
      if (idx.hits.length) {
        console.log('[馆内索引] ' + idx.hint);
        idx.hits.slice(0, 3).forEach(function (x) {
          console.log('  · ' + x.topic + ' → ' + x.where);
        });
      }
    } catch (eIdx) { /* 索引不可用不挡主检索 */ }
    process.exit(0);
  }
  if (cmd === 'ledger') {
    const hours = Number(argv[1]) || 24;
    const l = ledger({ hours: hours });
    console.log(l.summary);
    if (argv.indexOf('--json') >= 0) {
      console.log(JSON.stringify({ tally: l.tally, unresolved: l.unresolved,
        rows: l.rows.slice(0, 50) }, null, 2));
    } else {
      l.rows.slice(0, 20).forEach(function (r) {
        console.log('  ' + r.at.slice(11, 19) + ' [' + r.source + '｜' + r.kind + '] '
          + r.who + '｜' + r.what + (r.unresolved ? '　⚠未结' : ''));
      });
    }
    process.exit(0);
  }
  /* 咨询台（2026-11-26 主人令：所有关于架构机/套件/零件/能力的问题只留这一个入口）。
     记忆馆本体不重复实现，转给 desk，由它调取记忆馆+套件管理器+零件册+运行账。 */
  if (cmd === 'desk' || cmd === '咨询') {
    const desk = require('./tenonrail-memory-desk.cjs');
    const rest = argv.slice(1);
    const sub = rest[0] || 'ask';
    let out;
    if (sub === '--capability' || sub === '--machine' || sub === '--overview') {
      out = sub === '--capability' ? desk.capability(rest.slice(1).join(' '))
        : sub === '--machine' ? desk.machine(rest.slice(1).join(' ')) : desk.overview();
    } else if (sub === 'ask') out = desk.ask(rest.slice(1).join(' '));
    else out = desk.ask(rest.join(' '));
    console.log(JSON.stringify(out, null, 2));
    process.exit(0);
  }
  if (cmd === 'cold') {
    const cold = coldRules();
    console.log('[档案] 冷宫（记了从没用过）' + cold.length + ' 条');
    cold.forEach(function (r) { console.log('  ' + r.id + ' ' + r.text); });
    process.exit(0);
  }
  const s = boot();
  console.log('[机器记忆] ' + s.total + ' 条（规矩 ' + s.rules + '／事件 ' + s.events + '／摘要 ' + s.notes + '）');
  s.recentRules.forEach(function (x) { console.log('  [规矩] ' + x); });
  s.recentEvents.forEach(function (x) { console.log('  [事件] ' + x); });
  process.exit(0);
}

#!/usr/bin/env node
/**
 * tenonrail-intent-map.cjs — 原话对照表（2026-11-19 主人定：常驻机制，防自作主张）
 *
 * 来历：主人 19:53 说「付费开关，绿色胶囊，浅灰带立体圆点在左，点一下滑到右」，
 *       我实现成「一行文字 + 开/关」，名字还改成「免费频道」；
 *       20:13 主人说「消息列表/详情、名字、头像都缓存到本地」，我做了缓存管理器
 *       但进页面那条路不读盘，等于一半。两次都是同一病：
 *       **需求是自然语言，落实是代码，中间那层翻译没人核，也没留痕。**
 *
 * 本件只做一件事：把「主人原话 → 我的翻译 → 落点 → 验收」钉成一张必须填的表，
 * 并对最容易走样的两类内容做机器校验：
 *   1. 引号里的名字（"" 「」）必须原样出现在翻译或落点里 —— 防擅自改名
 *   2. 外观/动效/位置词必须在下游某列出现 —— 防"差不多就行"
 *
 * 用法：
 *   node scripts/tenonrail-intent-map.cjs <稿>           检查（缺表/缺行/丢词即 FAIL）
 *   node scripts/tenonrail-intent-map.cjs <稿> --json    机器读
 *   node scripts/tenonrail-intent-map.cjs --self-check   自证
 *
 * 生效日：文档版本 >= 2026-11-20 且 §已拍板 含外观/命名类词的稿必须有此表。
 * 存量稿不追溯（今天已开的刀，回头补反而破坏锚）。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SECTION = '原话对照';
const FRESH_FROM = '2026-11-20';

/* 只收「一定会产生外观/命名歧义」的词。宁窄不宽——误伤会让作者造假表。 */
const LOOK_WORDS = [
  '绿', '红', '蓝', '黄', '灰', '白', '黑', '颜色',
  '胶囊', '圆点', '圆角', '圆形', '边框', '阴影', '立体',
  '滑动', '滑动到', '渐显', '匀速', '减速', '加速', '动画', '时长',
  '左侧', '右侧', '居中', '整行', '顶到', '底部', '顶部',
  '三列', '一行', '两颗', '三颗', '七颗', '五个', '七个',
  '名字', '名称', '叫', '改名', '淡入', '上升', '同步',
];

/* 同义落地形：原话是自然语言，落实是具体值。要求「必须出现原词」会逼人写空话，
   所以给最常用的一对一映射——落到具体值也算覆盖。这张表是判据的一部分，
   加词要有依据（某次真实落实用到的写法），不许随手灌。 */
const ALIAS = {
  '淡入':['opacity','不透明度','渐显'], '上升':['升到','升至','偏移','translatey'], '同步':['同时','一起','过程中'],
  '绿': ['#07c160', 'green', 'rgb('],
  '红': ['#e64340', '#fa5151', 'red', 'rgb('],
  '灰': ['#e6e6e6', '#eee', 'gray', 'grey', 'rgb('],
  '胶囊': ['pill', 'switch', 'border-radius', '圆角'],
  '圆点': ['::after', ':after', 'knob', 'translateX', 'border-radius: 50%'],
  '圆角': ['border-radius'],
  '边框': ['border'],
  '阴影': ['box-shadow', 'shadow'],
  '立体': ['box-shadow', 'shadow', 'gradient'],
  '滑动': ['translateX', 'translateY', 'transform', 'transition'],
  '滑动到': ['translateX', 'translateY'],
  '左侧': ['left', 'justify-content: flex-start'],
  '右侧': ['right', 'translateX', 'justify-content: flex-end'],
  '居中': ['center', 'justify-content: center', 'text-align: center'],
  '整行': ['grid-column', 'flex: 1 1 100%', 'width: 100%', 'colspan'],
  '三列': ['repeat(3', 'grid-template-columns', 'grid'],
  '一行': ['grid-column', 'width: 100%', 'flex-basis: 100%'],
  '七颗': ['data-tenonrail-apk', 'platforms', '7'],
  '动画': ['animation', 'transition', 'keyframes'],
  '时长': ['ms', 'transition', 'animation-duration'],
  '减速': ['cubic-bezier', 'decelerate'],
  '加速': ['cubic-bezier', 'accelerate'],
  '匀速': ['linear'],
  '颜色': ['#', 'rgb(', 'color'],
  '宽度': ['width'],
  '高度': ['height'],
  '名字': ['name', 'title', 'label'],
  '名称': ['name', 'title', 'label'],
  '叫': ['name', 'title', 'label'],
  '改名': ['name', 'title', 'label'],
  '头像': ['avatar'],
  '位置': ['left', 'top', 'right', 'bottom', 'position'],
  '渐显': ['opacity', 'transition'],
};

function covered(word, hay) {
  if (hay.indexOf(word) >= 0) return true;
  const al = ALIAS[word] || [];
  for (let i = 0; i < al.length; i++) {
    if (hay.toLowerCase().indexOf(al[i].toLowerCase()) >= 0) return true;
  }
  return false;
}

const norm = (s) => String(s || '').replace(/\u3000/g, ' ').trim();

function secOf(md, name) {
  const lines = String(md).split('\n');
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^##\s+/.test(lines[i]) && lines[i].replace(/^##\s+/, '').trim() === name) { start = i; break; }
  }
  if (start < 0) return null;
  let end = lines.length;
  for (let j = start + 1; j < lines.length; j++) {
    if (/^##\s+/.test(lines[j])) { end = j; break; }
  }
  return lines.slice(start + 1, end).join('\n');
}

function verOf(md) {
  const m = /文档版本[：:]\s*(\d{4}-\d{2}-\d{2})/.exec(String(md));
  return m ? m[1] : '';
}

/* 拍板行里的外观/命名需求 */
function lookNeed(md) {
  const s = secOf(md, '已拍板');
  if (s == null) return [];
  const hits = [];
  s.split('\n').forEach(function (ln) {
    if (!/^\|/.test(ln)) return;
    const t = norm(ln);
    LOOK_WORDS.forEach(function (w) {
      if (t.indexOf(w) >= 0 && hits.indexOf(w) < 0) hits.push(w);
    });
  });
  return hits;
}

/* 表格行：| # | 主人原话 | 我的翻译 | 落点 | 验收 | */
function rows(md) {
  const s = secOf(md, SECTION);
  if (s == null) return null;
  const out = [];
  s.split('\n').forEach(function (ln) {
    const t = ln.trim();
    if (!/^\|/.test(t)) return;
    const cells = t.replace(/^\|/, '').replace(/\|$/, '').split('|').map(v => norm(unescapeCell(v)));
    if (cells.length < 5) return;
    if (/^-+$/.test(cells[0].replace(/:/g, ''))) return;
    if (/^#?$/.test(cells[0]) || cells[0] === '序') return;
    if (/^(?:序号|编号)$/.test(cells[0])) return;
    out.push({ n: cells[0], said: cells[1], mine: cells[2], where: cells[3], proof: cells[4] });
  });
  return out;
}

function quoted(text) {
  const out = [];
  const re = /[""「『]([^""」』]{2,40})[""」』]/g;
  let m;
  while ((m = re.exec(String(text || ''))) !== null) out.push(m[1].trim());
  return out;
}

function fileExists(rel) {
  const p = path.join(ROOT, String(rel).split('/').join(path.sep));
  if (fs.existsSync(p)) return true;
  if (!/^(?:content|api|includes|mobile|pay)\//.test(rel) || rel.includes('..')) return false;
  const home=require('./lib/tenonrail-paths.cjs').projectHome();
  return !!home && fs.existsSync(path.join(home,rel));
}

/**
 * 主判据。返回 { gaps: [{item,n}], note, required }
 * gap 的文案要能直接告诉作者「该补什么」，不是只说「不合格」。
 */
// 原句版本只在中控受理时生成。稿面携带索引，复审、补字、交付和开刀重读同一本派发账。
const digest = value => require('node:crypto').createHash('sha256').update(JSON.stringify(value)).digest('hex');
const marker = /^<!-- tenonrail-intent ([^\r\n]+) -->\r?$/gm;
const cell = value => String(value).replace(/&/g,'&amp;').replace(/\|/g,'&#124;')
  .replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\r/g,'&#13;').replace(/\n/g,'&#10;');
const unescapeCell = value => String(value).replace(/&#10;/g,'\n').replace(/&#13;/g,'\r')
  .replace(/&gt;/g,'>').replace(/&lt;/g,'<').replace(/&#124;/g,'|').replace(/&amp;/g,'&');
function scope() {
  const grant = JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION || '{}');
  return {project:process.env.TENONRAIL_PROJECT || '', taskId:grant.taskId || process.env.TENONRAIL_TASK_ID || ''};
}
function sourceVersion(r) {
  const values=[r.project,r.taskId,r.messageId,r.replaces,r.original,r.effective];
  // 旧原话仍可回看，不借读旧记录发出新的产品写权。
  if (Object.hasOwn(r,'order')) values.push(r.order);
  return digest(values);
}
function revisions(key, book) {
  const log = book || require('./lib/tenonrail-console-bus.cjs').inspect();
  if (log.readError || log.damagedLines?.length) throw Error('中控原话账不可核验');
  const list=[];
  for (const r of log.rows) {
    if (r.kind!=='intent-source' || r.project!==key.project || r.taskId!==key.taskId) continue;
    const prev=list.at(-1)?.version || '';
    if (!r.messageId || !r.effective?.trim() || !r.original?.trim() || prev!==r.replaces ||
        r.version!==sourceVersion(r) ||
        (prev && digest(r.order||null)!==digest(list.at(-1).order||null)) ||
        (!prev && r.original!==r.effective)) throw Error('原话版本链断开或内容已变');
    list.push(r);
  }
  return list;
}
function capture(key,original,messageId,effective=original,previous='') {
  if (!key.project || !key.taskId || !messageId || typeof original!=='string' || !original.trim() ||
      typeof effective!=='string' || !effective.trim()) throw Error('原话缺项目、原任务或消息标识');
  const last=revisions(key).at(-1);
  if (last && last.version===previous && original!==effective &&
      (!/^已拍板[：:]\s*(.+)$/u.test(original.trim()) ||
      last.effective.replace(/(?:待拍板|待主人拍板)[。！!]?\s*$/u,()=> '已拍板为'+original.trim().replace(/^已拍板[：:]\s*/u,'').trim())!==effective))
    throw Error('补拍板不能改动原要求其他内容');
  if (last && last.effective===effective && (last.original===original || effective===original)) return last;
  if ((last?.version || '')!==previous || (!last && original!==effective)) throw Error('新要求须明确接替原任务当前版本');
  const {project,taskId}=key;
  const data={kind:'intent-source',project,taskId,messageId,original,effective,replaces:previous};
  if (!last || Object.hasOwn(last,'order')) {
    data.order=require('./lib/tenonrail-intent-boundary.cjs').capture(project,last);
  }
  const version=sourceVersion(data);
  require('./lib/tenonrail-console-bus.cjs').record({...data,version});
  const current=revisions(key).at(-1);
  if (current?.version!==version) throw Error('原话入账未回读');
  return current;
}

// 数值带参照点比较。占屏七成等价于距顶三成，容器高度七成不等价。
function constraints(raw) {
  const text=String(raw).normalize('NFKC').replace(/\s+/g,'').replace(/([一二三四五六七八九])成/g,
    (_,n)=>('一二三四五六七八九'.indexOf(n)+1)*10+'%');
  const ratio='(\\d*\\.?\\d+)(%|vh|dvh|倍屏高|倍屏幕高度|px|像素)';
  const distances=[];
  const loc=RegExp('(距(?:离)?(?:屏幕|页面)?顶(?:部|端)?|距(?:离)?(?:屏幕|页面)?底(?:部|端)?|占(?:据)?(?:屏幕|屏|视口)(?:高度|高)?|纵向偏移|translateY\\(|top[:=])(?:为|是|的|约|从|屏高)*'+ratio,'ig');
  for (const m of text.matchAll(loc)) {
    const unit=m[3], px=/px|像素/.test(unit), d=Number(m[2])/(/%|vh/i.test(unit)?100:1);
    distances.push({base:m[1].includes('底')?'bottom':'top',unit:px?'px':'H',value:m[1].startsWith('占')&&!px?1-d:d});
  }
  // 约定首尾透明度时可未出现“淡入”二字。只有明确终点同时到达才要求同拍。
  const ramp=/(?:完全透明(?:开始|起步|出现)|(?:开始|起初|初始|起点)(?:时|为)?完全透明|从完全透明)[^。!?;]{0,40}(?:完全不透明|不透明度(?:升至|达到|为)?100%)/.test(text)&&
    !/(?:不要|禁止|无需|不得|不能|不是|取消)(?:从|以)?完全透明/.test(text);
  const together=ramp&&/(?:到|至|抵达)(?:屏幕|页面)?顶(?:部|端)?时(?:为|达到|变为)?(?:完全不透明|不透明度(?:升至|达到|为)?100%)/.test(text);
  const fade=ramp||/淡入|渐显|(?:不透明度|opacity)[:=从由]*0%?(?:同步)?(?:到|至|→|->)(?:1(?!\d)|100%)/i.test(text);
  const instant=/(?:不再?|取消|禁止|无需|没有|去掉)(?:整体|整页)?(?:淡入|渐显)|立即显示|瞬间显示|直接不透明/.test(text);
  const pinned=/(?:底部|按钮|进度条|播放键|控件|互动区)[^。，,；]{0,16}(?:固定|不动|不移动|保持原位|不从屏底滑入)|固定(?:底部|按钮|进度条|播放键|控件)/.test(text);
  return {text,distances,fade:fade&&!instant,instant,pinned,
    subject:/整页|整个(?:播放)?页|播放页整体|全页/.test(text),
    trigger:text.match(/(?:点击|点按|轻触|单击|双击|长按)(?:底部)?(?:迷你条|迷你播放条|播放条|按钮|开关)/)?.[0],
    sync:together||/同步|同时|一边.*一边|过程中|边.*边|一起/.test(text),
    series:/先.*(?:再|然后)|(?:淡入|上升|升到顶部)(?:完成|结束|完)?后(?:再|才)?(?:淡入|上升|升)/.test(text),
    up:/上升|升到|升至|上移|偏移从.+(?:至|到|→)0|translateY\(.+\).*translateY\(0/i.test(text),
    down:/下移|下降|向下/.test(text),
    stable:/保持(?:原有|原来)?[^，。；,]{1,14}(?:不变|原样)|尺寸不变/.test(text),
    amounts:Array.from(text.matchAll(/(\d+(?:\.\d+)?)(毫秒|秒|ms|s\b|条|个|次|行|列|分钟|元|像素|px)/g),
      m=>/^(秒|s)$/.test(m[2])?Number(m[1])*1000+'ms':Number(m[1])+m[2].replace('毫秒','ms').replace('像素','px'))};
}
function differences(said,mine) {
  const a=constraints(said), b=constraints(mine), gaps=[];
  const same=(x,y)=>x.base===y.base && x.unit===y.unit && Math.abs(x.value-y.value)<1e-6;
  if (a.distances.length && (!a.distances.every(x=>b.distances.some(y=>same(x,y))) ||
      b.distances.some(y=>!a.distances.some(x=>same(x,y))))) gaps.push('偏移值、单位或参照系不符');
  if (a.fade && !b.fade || a.instant && b.fade) gaps.push('淡入过程或否定不符');
  if (a.sync && (!b.sync || b.series)) gaps.push('同步被拆分或遗漏');
  if (a.up && (!b.up || b.down && !a.down)) gaps.push('上升方向不符');
  if (a.subject && !b.subject) gaps.push('动作主体缺整页');
  if (a.trigger && a.trigger!==b.trigger) gaps.push('触发动作不符');
  if (a.stable && !b.stable) gaps.push('保持项缺失');
  if (!a.pinned && b.pinned) gaps.push('擅加控件固定');
  if (a.amounts.some(x=>!b.amounts.includes(x))) gaps.push('数量或单位不符');
  return gaps.map(g=>g+'「'+said+'」→「'+mine+'」');
}
// 仅对整句匹配的单一决定生成确定性译文。局部命中不能丢掉否定、条件或第二项要求。
// 只认原单单列的失败处置。转述、转贴、否定、补充说明和未声明恢复的任务均不能在此取得撤回权。
function failureClause(raw) {
  const text=String(raw || '').normalize('NFKC').trim();
  if (/日志|临窗|附件|建议|转述|示例|模型|原文|记录|输出|第三方|[>“”"「」`]|(?:不要|不许|禁止|不能|不得|别|勿).{0,8}(?:撤回|回退|回滚|恢复)/u.test(text)) return null;
  const match=/^([^。!?？！\r\n]+)。\s*((?:如果|若)落刀失败,?\s*(?:仅|只)?撤回本任务未入库的改动)。?$/u.exec(text);
  if (!match || !match[1].trim() || match[1].includes('落刀失败')) return null;
  return {request:match[1].trim(),onFailure:match[2]};
}

function simpleInstruction(a) {
  const clause=failureClause(a.text);
  if (clause) {
    const core=simpleInstruction(constraints(clause.request));
    return core ? {...core,onFailure:clause.onFailure} : null;
  }
  const page=/^(?:请)?(?:修改|调整|设置|把|将)?(首页)?(?:每页|分页|每次加载)(?:默认)?(?:显示|加载|改为|改成|为|设为|设置为)?([1-9]\d{0,5})条[。!]?$/u.exec(a.text);
  if (page) return {kind:'count',scope:page[1]||'',value:page[2]};
  if (a.subject && a.up && a.fade && a.sync && a.distances.length===1 && a.distances[0].base==='top'
      && a.distances[0].unit==='H' && a.distances[0].value>0 && a.distances[0].value<1 &&
      /^(?:请)?(?:(?:修改|调整)播放页[,、:]?)?(?:(?:点击|点按|轻触|单击)(?:底部)?(?:迷你条|迷你播放条|播放条)(?:时|后)?[,、]?)?(?:整页|整个(?:播放)?页|播放页整体|全页)从(?:距(?:离)?(?:屏幕|页面)?顶(?:部|端)?|占(?:据)?(?:屏幕|屏|视口)(?:高度|高)?)\d+(?:\.\d+)?(?:%|vh|dvh|倍屏高|倍屏幕高度)(?:处|的位置)?[,]?(?:同步|同时|一起)(?:淡入(?:并)?(?:上升|升|上移)(?:到|至)顶部|(?:上升|升|上移)(?:到|至)顶部(?:并)?淡入)[。!]?$/u.test(a.text))
    return {kind:'rise',value:a.distances[0].value};
  return null;
}
function translate(source) {
  const a=constraints(source), instruction=simpleInstruction(a);
  if (instruction?.onFailure) {
    const clause=failureClause(source);
    if (!clause) return '按原句逐项对照，语义须另行复审 '+source;
    return translate(clause.request)+'。'+clause.onFailure;
  }
  if (instruction?.kind==='rise') {
    return (a.trigger||'')+'整页尺寸不变，纵向偏移从'+Number(instruction.value.toFixed(8))+
      '倍屏高升到顶部，同步淡入，不透明度从0%到100%';
  }
  if (instruction?.kind==='count') return instruction.scope+'按页取数，每页显示'+instruction.value+'条，其他行为保持不变';
  return '按原句逐项对照，语义须另行复审 '+source;
}
function identity(r) {
  return {project:r.project,taskId:r.taskId,messageId:r.messageId,version:r.version};
}
function draftBasis(md,key=scope(),plan='') {
  const tags=[...md.matchAll(marker)];
  let id=tags.length===1 ? JSON.parse(tags[0][1]) : null;
  if (tags.length>1 || (!id && /<!-- tenonrail-intent |^## 施工依据（技术判断）/m.test(md))) throw Error('原话版本标识缺失或重复');
  if (!id && !key.taskId && !plan) return null;
  const log=require('./lib/tenonrail-console-bus.cjs').inspect();
  const accepted=plan && log.rows.findLast(r=>r.kind==='draft-accepted' && r.plan===plan);
  const owner=accepted || key;
  if (accepted && key.taskId && (accepted.taskId!==key.taskId || key.project && key.project!==accepted.project)) throw Error('稿号不属于本任务');
  if (id && (owner.taskId && owner.taskId!==id.taskId || owner.project && owner.project!==id.project)) throw Error('跨项目或跨任务挪用原话');
  const r=revisions(id||owner,log).at(-1);
  if (!r && !id) return null;
  if (!r || !id || JSON.stringify(identity(r))!==JSON.stringify(id)) throw Error('缺当前原话版本或旧版已被澄清替代');
  return r;
}
function bind(md,r,technical) {
  if (!r || !r.version) throw Error('没有原话版本');
  const prev=secOf(md,'已拍板');
  if (prev===null || secOf(md,SECTION)!==null || /<!-- tenonrail-intent /.test(md)) throw Error('原话对照必须由受理时生成一次');
  const quoted=cell(r.effective);
  const inspectable=cell(translate(r.effective));
  const order=require('./lib/tenonrail-step-ir.cjs').orderRef(md.replace(/\r\n/g,'\n'));
  const parts=['## 已拍板','| # | 决定 |','|---|---|','| 1 | '+quoted+' |','',
    '## 原话对照','<!-- tenonrail-intent '+JSON.stringify(identity(r))+' -->',
    '| # | 主人原话 | 我的翻译 | 落点 | 验收断言 |','|---|---|---|---|---|',
    '| 1 | '+quoted+' | '+inspectable+' | 落刀正文全部块 | 按原话版本 '+r.version+' 对比改前、改后与实物 |','',
    '## 施工依据（技术判断）',cell(technical),...(order?[order]:[]),prev.trim().replace('| # | 决定 |','| # | 施工锚及取舍 |'),''];
  return md.replace(/^## 已拍板\r?\n[\s\S]*?(?=^## |(?![\s\S]))/m,()=>parts.join('\n')+'\n');
}
function assess(md,key,plan) {
  const src=String(md||'');
  try {
    const r=module.exports.inspect(src,key,plan);
    if (!Array.isArray(r?.gaps) || typeof r.required!=='boolean' || !r.note) throw Error('原话对照没有执行回执');
    return {checked:true,ok:!r.gaps.length,sha256:digest(src),version:r.version||'',required:r.required,
      review:r.review,
      missing:r.gaps.map(g=>'原话对照 '+g.item)};
  } catch(e) { return {checked:false,ok:false,missing:['原话对照未完成 '+e.message]}; }
}

// 复审和落刀签发必须逐字使用同一份差异。新建件没有原文，不能由替换块推断。
function reviewBlocks(md) {
  const source=md.replace(/\r\n/g,'\n');
  const blocks=require('./lib/tenonrail-draft-route.cjs').draftLiteralBlocks(source);
  const {steps,problems}=require('./lib/tenonrail-knife-machine.cjs').parseLand(source,[]);
  // 待补的稿可继续填写，inspect 不为它签发实物复审回执。
  if (blocks.some(b=>b.pending.length) && !steps.some(s=>s.op==='write-new')) return blocks;
  if (problems.length) throw Error('落刀正文无法还原：'+problems.join('、'));
  const seen=new Set();
  let next=0;
  // 正文按实际执行顺序回读。只比总数会漏掉同文件错换和额外的执行次数。
  const reviewed=steps.map(step=>{
    if (step.op==='write-new') {
      const after=step.body.endsWith('\n')?step.body:step.body+'\n';
      return {file:step.file,before:null,after,op:'write-new',pending:[]};
    }
    const b=blocks[next++];
    if (!b || seen.has(b.number) || !b.before?.trim() || step.op!=='replace' ||
        b.file!==step.file || b.before!==step.oldText || (step.count??1)!==1)
      throw Error('落刀正文原文、文件、编号或执行次数不一致，块 '+(b?.number??next));
    seen.add(b.number);
    if (b.after===undefined && step.newText==='' && /[（(]\s*整段删除\s*[）)]\s*$/.test(step.from))
      return {...b,after:''};
    if (!b.after?.trim() || b.after!==step.newText)
      throw Error('落刀正文缺替换内容或目标不一致，块 '+b.number);
    return b;
  });
  if (next!==blocks.length) throw Error('落刀正文有未还原的替换块');
  require('./lib/tenonrail-step-ir.cjs').verifyOrder(source,reviewed);
  return reviewed;
}

function inspect(md,key,plan) {
  const basis=draftBasis(md,key,plan);
  const ver = verOf(md);
  const need = lookNeed(md);
  const hasSec = secOf(md, SECTION) != null;

  /* 存量不追溯：生效日之前的稿，有表就查，没表不红 */
  const fresh = ver >= FRESH_FROM;
  if (!basis && !fresh && !hasSec) {
    return { gaps: [], required: false, note: '文档版本 ' + (ver || '未写') + ' < ' + FRESH_FROM + '：存量不追溯' };
  }
  if (!basis && fresh && !need.length && !hasSec) {
    return { gaps: [], required: false, note: '§已拍板 无外观/命名类需求：不需要对照表' };
  }
  if (!hasSec) {
    return {
      gaps: [{
        n: 0,
        item: '§已拍板 里有外观／命名类需求（' + need.slice(0, 5).join('、') + '），但没有 §' + SECTION
          + '：主人的原话没有落成可核条款。补一节五列表——| # | 主人原话（逐字）| 我的翻译（可执行）| 落点 | 验收断言 |',
      }],
      required: true,
      note: '缺 §' + SECTION,
    };
  }

  const rs = rows(md) || [];
  const gaps = [];
  if (basis) {
    const expected=unescapeCell(cell(basis.effective));
    const decisions=unescapeCell(secOf(md,'已拍板')?.trim());
    if (decisions!=='| # | 决定 |\n|---|---|\n| 1 | '+expected+' |' ||
        rs.length!==1 || rs[0].said!==expected || !rs[0].proof.includes(basis.version) ||
        md.match(/^## (?:已拍板|原话对照)\s*$/gm)?.length!==2)
      gaps.push({n:0,item:'拍板或原话列与中控原消息不一致，技术判断不得冒充用户决定'});
    const fix=secOf(md,'施工依据（技术判断）')?.match(/修法[：:]([^\n]+)/)?.[1];
    if (fix && !constraints(expected).pinned && constraints(fix).pinned)
      gaps.push({n:0,item:'修法擅加控件固定，原句无依据'});
  }
  if (!rs.length) {
    gaps.push({ n: 0, item: '§' + SECTION + ' 存在但没有表行：五列表 | # | 主人原话 | 我的翻译 | 落点 | 验收断言 |' });
  }

  rs.forEach(function (r) {
    const tag = '第 ' + r.n + ' 行';
    for (const item of differences(r.said,r.mine)) gaps.push({n:0,item:tag+' '+item});
    if (!r.said) gaps.push({ n: 0, item: tag + ' 缺「主人原话」——原话要逐字抄，不许概述' });
    if (!r.mine) gaps.push({ n: 0, item: tag + ' 缺「我的翻译」——自然语言得翻成可执行条款' });
    if (!r.where) {
      gaps.push({ n: 0, item: tag + ' 缺「落点」——写盘上路径或施工块号，否则没人知道改哪' });
    } else {
      /* 落点里的真实路径必须存在（块 N 不查，那是施工语言自己的事） */
      const paths = (r.where.match(/[A-Za-z0-9_\-./]+\.(?:json|js|css|php|gradle|md)\b/g) || []);
      paths.forEach(function (p) {
        if (p.indexOf('/') < 0) return;
        if (!fileExists(p)) gaps.push({ n: 0, item: tag + ' 落点不存在于磁盘：' + p + '（路径写错，或文件还没建）' });
      });
    }
    if (!r.proof) gaps.push({ n: 0, item: tag + ' 缺「验收断言」——没有断言就等于没有验收' });

    /* 一：引号里的名字必须原样留存（防擅自改名） */
    quoted(r.said).forEach(function (q) {
      const hay = r.mine + ' ' + r.where + ' ' + r.proof;
      if (hay.indexOf(q) < 0) {
        gaps.push({
          n: 0,
          item: tag + ' 原话里的名字「' + q + '」在翻译／落点／验收里都不见了：'
            + '主人给的名字要原样用，改名前必须回头问，不许自己起（付费开关被改成「免费频道」就是这条）',
        });
      }
    });

    /* 二：原话里的外观/动效/位置词必须在下游某列出现（落到具体值也算） */
    const hay = r.mine + ' ' + r.where + ' ' + r.proof;
    LOOK_WORDS.forEach(function (w) {
      if (r.said.indexOf(w) < 0) return;
      if (covered(w, hay)) return;
      gaps.push({
        n: 0,
        item: tag + ' 原话说「' + w + '」，但翻译／落点／验收里没有对应：'
          + '外观要求必须落到具体值（颜色码／尺寸／位移／曲线／列数），不能只写「改好了」',
      });
    });
  });

  /* 生效日后的稿：拍板里有外观需求，对照表要覆盖到那句原话 */
  if (fresh && need.length && rs.length) {
    const allSaid = rs.map(function (r) { return r.said; }).join(' ');
    const miss = need.filter(function (w) { return allSaid.indexOf(w) < 0; });
    if (miss.length) {
      gaps.push({
        n: 0,
        item: '§已拍板 提到了 ' + miss.join('、') + '，但 §' + SECTION + ' 的原话列没有这句：'
          + '拍板里的外观条款也要有对应行',
      });
    }
  }

  let review;
  if (basis && !gaps.length) {
    let blocks=[];
    try { blocks=reviewBlocks(md); }
    catch (e) { gaps.push({n:0,item:e.message}); }
    // 未填完只允许补字。交付必须包含已完成的独立复审。
    if (!gaps.length && !blocks.some(b=>b.pending.length)) {
      review=require('./tenonrail-review-chain.cjs').reviewIntent(basis,blocks,{plan,source:md});
      if (review?.ok!==true || review.version!==basis.version || !review.identity)
        gaps.push({n:0,item:'实物复审未过 '+(review?.findings?.join('、')||'缺复审回执')});
    }
  }
  return { review, version:basis?.version, gaps: gaps, required: true, note: '对照 ' + rs.length + ' 行／外观词 ' + need.length + ' 个' };
}

/* ---------- 自证 ---------- */
function selfCheck() {
  const checks = [];
  function t(name, ok) { checks.push({ name: name, ok: !!ok }); }

  const old = ['文档版本：2026-11-18a', '## 已拍板', '| 1 | 绿色胶囊开关 |', '## 落刀正文', ''].join('\n');
  t('老稿没有对照表不判红（存量不追溯）', inspect(old).gaps.length === 0 && inspect(old).required === false);

  const need = ['文档版本：2026-11-20a', '## 已拍板', '| 1 | 付费开关做成绿色胶囊 |', '## 落刀正文', ''].join('\n');
  t('新稿有外观需求却没 §原话对照 ⇒ 红且点名补法', (function () {
    const r = inspect(need);
    return r.gaps.length === 1 && /补一节五列表/.test(r.gaps[0].item);
  })());

  const okMd = ['文档版本：2026-11-20a', '## 已拍板', '| 1 | 付费开关做成绿色胶囊 |', '',
    '## 原话对照', '',
    '| # | 主人原话 | 我的翻译 | 落点 | 验收断言 |',
    '|---|---|---|---|---|',
    '| 1 | 站长侧「付费开关」，绿色胶囊，圆点在左 | admin.php 那行文字改成「付费开关」，挂 .tenonrail-switch：开=绿 #07c160、圆点 translateX(20px) | docs/硬编码清单-2026-12-08.md、scripts/tenonrail-intent-map.cjs | 套件锁 aria-checked 与 translateX |',
    ''].join('\n');
  t('原话逐字＋名字留存＋外观词全覆盖 ⇒ 绿', inspect(okMd).gaps.length === 0);

  const renamed = okMd.replace('| 免费频道 |', '| 免费频道 |').replace('「付费开关」', '「免费频道」');
  t('名字被改（原话说付费开关、翻译写免费频道）⇒ 红并说明改名前要问', (function () {
    const bad = ['文档版本：2026-11-20a', '## 已拍板', '| 1 | 绿色胶囊开关 |', '', '## 原话对照', '',
      '| # | 主人原话 | 我的翻译 | 落点 | 验收断言 |', '|---|---|---|---|---|',
      '| 1 | 叫「付费开关」，绿色胶囊 | 做成免费频道，一行文字开/关 | content/css/content-app.css | 有开关 |', ''].join('\n');
    const r = inspect(bad);
    return r.gaps.some(function (g) { return /付费开关/.test(g.item) && /改名/.test(g.item); });
  })());

  t('外观词丢一半（原话有绿、翻译里没有颜色）⇒ 红', (function () {
    const bad = ['文档版本：2026-11-20a', '## 已拍板', '| 1 | 绿色胶囊 |', '', '## 原话对照', '',
      '| # | 主人原话 | 我的翻译 | 落点 | 验收断言 |', '|---|---|---|---|---|',
      '| 1 | 绿色胶囊开关 | 加一个开关 | content/css/content-app.css | 有断言 |', ''].join('\n');
    return inspect(bad).gaps.some(function (g) { return /「绿」/.test(g.item); });
  })());

  t('落点写了个不存在的文件 ⇒ 红（路径要真）', (function () {
    /* 2026-12-08 册外修绿：绿例落点改用机器仓实存件（md 才在判据的扩展名表内），负例同步换成同一件的错误路径。 */
    const bad = okMd.replace('docs/硬编码清单-2026-12-08.md', 'docs/not-exist.md');
    return inspect(bad).gaps.some(function (g) { return /落点不存在于磁盘/.test(g.item); });
  })());

  t('表存在但零行 ⇒ 红（空表白拿）', (function () {
    const bad = ['文档版本：2026-11-20a', '## 已拍板', '| 1 | 绿色胶囊 |', '', '## 原话对照', '（待填）', ''].join('\n');
    return inspect(bad).gaps.some(function (g) { return /没有表行/.test(g.item); });
  })());

  const endpoints='点击迷你条时整页从距顶30%屏高、完全透明开始，上升到顶部时完全不透明。';
  const original=constraints(endpoints);
  t('首尾读数能约束淡入和同时到顶，去掉透明度不可交付',
    original.fade&&original.sync&&differences(endpoints,'点击迷你条时整页从距顶30%屏高开始，上升到顶部。').length===2&&
    !differences(endpoints,'点击迷你条，整页从距顶30%屏高同步淡入上升到顶部。').length&&
    !constraints('不要完全透明开始，上升到顶部时完全不透明。').fade&&
    !constraints('完全不透明开始，到顶部时透明。').fade);
  const said='点击迷你条，整页从距顶部30%同步淡入上升到顶部';
  const conditional='每页显示12条。若落刀失败，撤回本任务未入库的改动。';
  t('明示撤回需要完整条件，译文保留处置范围',
    failureClause(conditional)?.request==='每页显示12条' && translate(conditional).includes('撤回本任务未入库的改动') &&
    ['日志：'+conditional,'临窗建议'+conditional,'“'+conditional+'”',conditional+'但保留原生修改',said].every(s=>!failureClause(s)));
  const meaning=translate(said);
  const check=mine=>inspect('文档版本：2026-12-15\n## 已拍板\n| 1 | '+said+' |\n## 原话对照\n| 1 | '+said+' | '+mine+' | 块 1 | 上升到顶部 |',{}).gaps;
  t('位置和参照系不能替换',check(said.replace('30%','80%')).length && check(said.replace('距顶部','距底部')).length);
  t('否定、立即显示、先后执行、局部移动均不通过',['不淡入','立即显示','先淡入再'].every(x=>check(said.replace('淡入',x)).length) && check(said.replace('整页','字幕')).length);
  t('反查新增行为，原话没有固定控件',check(meaning+'，底部按钮固定').length);
  t('位移等价表达可交付',!check(meaning).length && !check(said.replace('距顶部30%','占屏高七成')).length);
  t('含否定、条件、多要求或问句不能截取其中一项签收',
    ['不要每页显示12条','如果是首页每页显示12条','每页显示12条，同时删除标题','每页显示12条吗？',said+'，另改颜色'].every(raw=>
      !simpleInstruction(constraints(raw)) && translate(raw).endsWith(raw)) &&
    translate('修改首页每页显示12条').startsWith('首页按页取数'));
  t('非动效数量及时间单位',differences('每页显示12条','每页显示21条').length && !differences('等待1秒','等待1000毫秒').length);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    console.log('[意图对照] ' + r.checks.filter(function (c) { return c.ok; }).length + '/' + r.checks.length);
    process.exit(r.ok ? 0 : 1);
  }
  const rel = argv.filter(function (a) { return a.charAt(0) !== '-'; })[0];
  if (!rel) {
    console.log([
      '用法：node scripts/tenonrail-intent-map.cjs <稿> [--json]',
      '      node scripts/tenonrail-intent-map.cjs --self-check',
      '',
      '检查 §原话对照 五列表：| # | 主人原话 | 我的翻译 | 落点 | 验收断言 |',
      '硬判：引号里的名字必须原样留存；外观/动效/位置词必须在下游出现；落点路径必须存在。',
      '生效：文档版本 >= ' + FRESH_FROM + ' 且 §已拍板 含外观/命名类词。存量不追溯。',
    ].join('\n'));
    return;
  }
  const md = fs.readFileSync(path.join(ROOT, rel.split('/').join(path.sep)), 'utf8');
  const r = inspect(md);
  if (argv.indexOf('--json') >= 0) {
    console.log(JSON.stringify({ plan: rel, gaps: r.gaps, note: r.note, required: r.required }, null, 2));
  } else if (!r.gaps.length) {
    console.log('[意图对照] ' + r.note + '：零缺');
  } else {
    console.log('[意图对照] ' + r.note + '：' + r.gaps.length + ' 条');
    r.gaps.forEach(function (g) { console.log('  - ' + g.item); });
  }
  process.exit(r.gaps.length ? 1 : 0);
}

module.exports = { reviewBlocks,failureClause,constraints,differences,simpleInstruction,translate,assess,bind,identity,capture,sourceVersion,revisions,draftBasis,digest,scope, inspect: inspect, selfCheck: selfCheck, LOOK_WORDS: LOOK_WORDS, SECTION: SECTION };

if (require.main === module) main();

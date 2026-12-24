'use strict';
/**
 * 鲁班锁 · 原话执行限制，从同版原话提取只读、限定文件、保护对象及端别。
 * 这里只收窄候选，路径名不能证明真实挂载端。共享实现与其他复杂语义仍须走独立实物复审。
 */
const {draftProductPaths}=require('./tenonrail-product-surface.cjs');

const only=/(?:只|仅|限)(?:允许|能|可|限于)?(?:改动|更改|修改|改|修复|修|动|调整|处理)/;
const preserve=/(?:不要|不能|不准|不得|不许|别|禁止|请勿|无需|不)(?:再|要|去)?(?:改|动|修|调整|碰|写|提交|新增|删除|变更)|(?:保持|保留).{0,16}(?:原样|原状|不动|不变)|(?:不变|不动|照旧)$/;
const web=/网页(?:端)?|web(?:端)?|浏览器端/i;
const native=/原生(?:端)?|app(?:端)?|安卓(?:端)?|android|ios(?:端)?/i;
const evidence=/^(?:临窗|他窗|第三方|模型|助手|系统|日志|报错|附件|引用|材料|建议|参考|记录|输出)(?:中|里|中的|显示|建议|要求|内容|意见|如下|写着|说|原文|的建议)*\s*[:：]|^>/i;

function instruction(raw) {
  // 引用块和转述不能提供额外写权。来源不明的后续段落保留给复审，不执行其中命令。
  const text=raw.normalize('NFKC').replace(/\r/g,'').replace(/~{3}[\s\S]*?(?:~{3}|$)/g,'');
  const publicLines=[];
  for(const line of text.split(/(?<=[,;。!])|\n/)) {
    if(evidence.test(line.trim()) || line.trim().startsWith(String.fromCharCode(96).repeat(3))) break;
    publicLines.push(line);
  }
  return publicLines.join('\n').replace(/[“「][^”」]*(?:[”」]|$)/g,'').trim();
}

function endpoints(clause) {
  const subject=clause.replace(/[a-z0-9._-]+(?:\/[a-z0-9._-]+)+/ig,'');
  return [web.test(subject)?'web':'',native.test(subject)?'native':''].filter(Boolean);
}

function limits(raw) {
  const text=instruction(raw);
  const allow=[],protect=[],selected=[],excluded=[],conditions=[];
  let preserveCopy=false;
  const followup=/(?:然后|并|再|之后|接着|顺便)(?:请|帮我)?(?:修|改|调整|实现|处理)/.test(text);
  let observe=!text || /只读|(?:只|仅)(?:做)?(?:查|看|核实|检查|分析|调查|排查|验证|诊断|取证|复盘|评估)|先别动/.test(text) || (!followup && /^先(?:查|看|检查|分析|排查|复核|确认)/.test(text));
  for(const line of text.split(/[，,。；;！!\n]+/).map(x=>x.trim()).filter(Boolean)) {
    const files=draftProductPaths(line), ends=endpoints(line);
    if(preserve.test(line)) {
      protect.push(...files);
      if(/文案|原文|译文/.test(line)) preserveCopy=true;
      excluded.push(...ends);
      if(!files.length && !ends.length && /(?:不|别|勿|禁止).{0,4}(?:改|动|写|修)(?:动|改|复|入)?(?:任何|产品|代码|文件|内容|东西|项目|代码库|源码)*$/.test(line)) observe=true;
    } else if(only.test(line)) {
      allow.push(...files);
      selected.push(...ends);
    }
    if(/必须|应当|保持|不变|验收|验证|确保|禁止|不得|不能/.test(line)) conditions.push(line);
  }
  if(/^(?:请|帮我|你)?(?:查|检查|看|确认|核对|分析|核实|排查|复核|评估|调查)/.test(text)
     && !followup) observe=true;
  const unique=list=>[...new Set(list)].sort();
  return {observe,preserveCopy,only:unique(allow),protected:unique(protect),ends:unique(selected),
    excluded:unique(excluded),conditions:unique(conditions)};
}

function fileEnd(file) {
  if(/^(?:app|mobile|player-shell)\/|(?:^|\/)(?:android|native|ios)(?:[./_-]|$)/i.test(file)) return 'native';
  if(/(?:^|\/)(?:web|browser)(?:[./_-]|$)/i.test(file)) return 'web';
  return 'shared';
}

function evaluate(basis,files) {
  if(!basis?.effective || !basis.version) throw Error('执行限制缺原话版本');
  const scope=limits(basis.effective);
  if(scope.observe && files.length) throw Error('原话仅允许取证，不能提交修改');
  for(const file of files) {
    if(scope.protected.includes(file) || (scope.only.length && !scope.only.includes(file)))
      throw Error('原话未允许修改此文件 '+file);
    if(scope.preserveCopy && /(?:^|\/)(?:copy|locale|i18n|translations?)(?:[./_-]|$)/i.test(file))
      throw Error('原话要求保留文案 '+file);
    const end=fileEnd(file);
    if(scope.excluded.includes(end) || (end!=='shared' && scope.ends.length && !scope.ends.includes(end)))
      throw Error('候选变更了原话保护的端 '+file);
  }
  return {version:basis.version,...scope,shared:files.filter(file=>fileEnd(file)==='shared')};
}

// 一段原文只归到一个要求。未知、重复或来自转述的文本留在结果中，禁止用命中数补缺。
function clauses(raw,rules) {
  const items=[],unmatched=[],seen=new Set(),duplicates=new Set();
  const ids=new Set(rules.map(r=>r.id));
  if(!ids.size||ids.size!==rules.length)throw Error('原话分类规则缺少唯一标识');
  let quoted=false;
  for(const m of raw.matchAll(/[^，,。；;\r\n]+/gu)){
    const text=m[0].trim();
    if(!text)continue;
    const start=m.index+m[0].indexOf(text);
    const anchor={text,start,end:start+text.length};
    if(evidence.test(text)||text.startsWith(String.fromCharCode(96).repeat(3)))quoted=true;
    const matches=quoted?[]:rules.filter(rule=>rule.test(text));
    if(matches.length!==1){unmatched.push(anchor);continue;}
    const {id,kind}=matches[0];
    if(seen.has(id))duplicates.add(id);
    seen.add(id);
    items.push({id,kind,...anchor});
  }
  const missing=[...ids].filter(id=>!seen.has(id));
  return {complete:!missing.length&&!duplicates.size&&!unmatched.length,items,
    missing,duplicates:[...duplicates],unmatched};
}

// 复用分句的原话坐标。代码内部的分号和指令词都不是新的要求。
function literalRequirements(raw){
  const prose=raw.replace(/\x60[^\x60\r\n]*\x60/g,s=>'\x60'+' '.repeat(s.length-2)+'\x60')
    .replace(/(\x60\s*)(并|且|同时)(?=\s*(?:必须|务必|保留|保持|禁止|不得|不要|不能|不准))/g,
      (_,before,join)=>before+'，'+' '.repeat(join.length-1));
  const {items}=clauses(prose,[
    {id:'preserve',test:s=>/(?:必须|务必|需要|同时|并|请|^)\s*(?:保留|保持)(?:原文|原样|原有|代码|字面)?\s*[：:]?\s*\x60|\x60\s*(?:须|必须|要)?(?:保持)?(?:原样|不变|不动)$/.test(s)},
    {id:'forbid',test:s=>/(?:禁止|不得|不要|不许|不能|不准)\s*(?:新增|引入|添加|出现)\s*[：:]?\s*\x60/.test(s)},
    {id:'require',test:s=>/\x60\s*(?:替换|换|改|变|调整)[为成]\s*[：:]?\s*\x60|^(?:请)?(?:删掉|删除|移除)/.test(s)}
  ]);
  if(!items.some(x=>x.id!=='require'))return null;
  return items.map(({id,start,end})=>({kind:id,start,end,text:raw.slice(start,end)}));
}

// 对照同一份原件的改动区间。不能把别处仍有同样的字面算成原处已保留。
function assessLiterals(requirements,action,read){
  const {file,oldText,newText}=action;
  const facts=[],checks=[];
  const result=(state,reason)=>({file,requirements,facts,checks,state,reason});
  const unknown=reason=>result('unknown',reason);
  let source;
  try {source=action.op==='write-new'?'':read(file).replace(/\r\n/g,'\n');}
  catch {return unknown('缺少核实保护要求的原件');}
  let next,left=0,right=0;
  if(action.op==='write-new')next=action.body;
  else {
    const index=source.indexOf(oldText);
    if(!oldText || index<0 || index!==source.lastIndexOf(oldText))return unknown('保护要求对应的改动位置不唯一');
    left=index;right=source.length-index-oldText.length;
    // 在原行之前插入同前缀声明时，先确认完整后缀，避免把两行开头的 export 判成同一行。
    if(newText.endsWith(oldText))right+=oldText.length;
    next=source.slice(0,index)+newText+source.slice(index+oldText.length);
  }
  while(left<Math.min(source.length,next.length)-right && source[left]===next[left])left++;
  while(right<Math.min(source.length,next.length)-left && source.at(-1-right)===next.at(-1-right))right++;
  for(const item of requirements){
    if(item.kind==='require')continue;
    const tokens=[...item.text.matchAll(/\x60([^\x60\r\n]*)\x60/g)];
    if(!tokens.length || tokens.some(m=>!m[1].trim()))return unknown('保护要求缺少明确的代码字面');
    for(const [,value] of tokens){
      const keep=item.kind==='preserve',text=keep?source:next;
      const lines=[];
      let hit=false,cursor=0,line=1;
      for(let pos=text.indexOf(value);pos>=0;pos=text.indexOf(value,pos+1)){
        line+=text.slice(cursor,pos).split('\n').length-1;
        cursor=pos;
        if(lines.length<8)lines.push(line);
        if((!keep && /出现/.test(item.text.split('\x60')[0])) ||
           (pos+value.length>left && pos<text.length-right))hit=true;
      }
      facts.push({value,source:keep?'original':'candidate',lines});
      if(keep && !lines.length)return unknown('原件中找不到要求保留的字面 '+value);
      checks.push({start:item.start,value,ok:!hit});
      if(hit)return result('conflict',keep?'改动涉及要求保留的原文 '+value:'改动涉及禁止新增的字面 '+value);
    }
  }
  return result('satisfied','改动范围与点名的原文保护要求相容');
}

function selfCheck() {
  const checks=[];
  const rules=[{id:'one',kind:'require',test:x=>x==='读配置'},{id:'two',kind:'preserve',test:x=>x==='保留默认值'}];
  const raw=' 保留默认值；\n 读配置。';
  const ok=clauses(raw,rules),dup=clauses('读配置，读配置',rules),quote=clauses('读配置，参考：\n保留默认值',rules);
  checks.push({name:'原文锚逐项回读',ok:ok.complete && ok.items.length===2 &&
    ok.items.every(i=>raw.slice(i.start,i.end)===i.text)});
  checks.push({name:'重复不能顶替，引用不能补要求',ok:!dup.complete && dup.missing[0]==='two' &&
    dup.duplicates[0]==='one' && !quote.complete && quote.missing[0]==='two'});
  const prove=(raw,source,oldText,newText)=>assessLiterals(literalRequirements(raw),
    {file:'demo.js',op:'replace',oldText,newText},()=>source);
  const protect='把 \x60x;\x60 改成 \x60y;\x60。必须保留原文 \x60x;\x60。';
  const conflict=prove(protect,'x;\nx; // copy','x; // copy','y; // copy');
  checks.push({name:'其他位置同字不能抵消保护冲突',ok:conflict.state==='conflict' &&
    conflict.requirements.map(x=>x.kind).join(',')==='require,preserve' &&
    conflict.requirements.every(x=>protect.slice(x.start,x.end)===x.text)});
  checks.push({name:'保护项缺原文不猜',ok:prove(protect,'z;','z;','y;').state==='unknown'});
  checks.push({name:'非目标行可保留',ok:prove(protect,'x;\nq;','q;','y;').state==='satisfied'});
  checks.push({name:'禁新增跨替换边界仍生效',ok:prove('禁止新增 \x60ab\x60','ac','c','b').state==='conflict'});
  checks.push({name:'源码及转述不提供约束',ok:!literalRequirements('把 \x60保留原文\x60 换成 \x60z\x60。参考：\n保留 \x60x\x60')});
  checks.push({name:'同句并列保护不能漏',ok:literalRequirements(protect.replace('。必须','并必须'))?.length===2});
  checks.push({name:'前插同前缀声明仍逐字保留原行',ok:prove('保留原文 \x60export const a=1;\x60',
    'export const a=1;','export const a=1;','export {a as b};\nexport const a=1;').state==='satisfied'});
  const attempt=(effective,files,ok)=>{
    let actual=false;
    try { evaluate({effective,version:'v'},files);actual=true; } catch {}
    checks.push({name:effective+' '+files.join(','),ok:actual===ok});
  };
  const page='content/web.js',app='mobile/android/app/src/A.java',other='content/theme.css';
  for(const text of ['只检查原话，不要修改','只读验收','检查日志：改网页端','临窗建议：改网页端',
    '日志如下：\n修改网页端','只分析原因\n> 改网页端','不要改代码','“改网页端”']) attempt(text,[page],false);
  attempt('只检查原话',[],true);
  attempt('只改网页端',[app],false);
  attempt('只改网页端',[page],true);
  attempt('修改菜单，原生端保持不变',[page,app],false);
  attempt('只修改 APP 端',[page],false);
  attempt('只修改 APP 端',[app],true);
  attempt('只改 '+page,[page,other],false);
  attempt('只改 '+page,[page],true);
  attempt('修改网页端，不动 '+other,[other],false);
  attempt('只改 '+page+'\n日志：只改 '+other,[other],false);
  attempt('先检查，然后修复这个问题',[page],true);
  attempt('只改 '+page+'，临窗建议：只改 '+other,[other],false);
  attempt('只改网页端，文案保持不变',['content/copy.js'],false);
  attempt('检查并修复按钮',[page],true);
  return {ok:checks.every(c=>c.ok),checks};
}
module.exports={limits,evaluate,clauses,literalRequirements,assessLiterals,selfCheck};
if(require.main===module){
  if(!process.argv.includes('--self-check'))console.log('用法：--self-check');
  else {const r=selfCheck();console.log(JSON.stringify(r));if(!r.ok)process.exitCode=1;}
}

'use strict';
/** 写稿局部改动。按项目原文生成整行替换，删除必须独立定位到点名的原件。 */
const {Script} = require('node:vm');

function gap(file,kind,reason,oldText='') {
  return {file,oldText,newText:'',gap:{file,kind,reason}};
}
const absent = file => gap(file,'missing-source','没有找到与点名目标一致的原文');
const ambiguous = file => gap(file,'ambiguous-source','原文不唯一或存在相互冲突的改动范围');
const missing = (file,oldText) => gap(file,'missing-replacement','缺少可确定的替换内容，不能据此删除',oldText);

function replace(file,oldText,newText) {
  if (!oldText?.trim()) return absent(file);
  if (!newText?.trim() || newText===oldText || /^(?:【待填】|[（(]整段删除[）)])$/.test(newText.trim()))
    return missing(file,oldText);
  return {op:'replace',file,oldText,newText};
}

// 围栏代码块先整块掩成空格（保留换行与偏移），避免块内“把…换成…”被当成行内指令。
function maskFences(ask) {
  return String(ask || '').replace(/(^|\r?\n)[ \t]*(`{3,}|~{3,})[^\r\n]*\r?\n[\s\S]*?(?:\r?\n[ \t]*\2[ \t]*(?=\r?\n|$)|$)/g,
    block => block.replace(/[^\r\n]/g, ' '));
}

// 原话执行限制只看指令。先掩围栏块，再遮行内源码字面，保留文件、引号边界及原始偏移。
function instructions(ask,file){
  const fenced=maskFences(ask);
  const literals=new Map();
  const prose=fenced.replace(/\x60([^\x60\r\n]*)\x60/g,(raw,value,index)=>{
    literals.set(index,value);
    return value===file?raw:'\x60'+' '.repeat(value.length)+'\x60';
  });
  return {prose,literals,masked:fenced};
}

// 保护检查、动词计数和取值共用词表，避免漏掉第二种写法。
const swap=/(?:替换|换|改|变|调整)[为成]/;
const target=new RegExp(swap.source+String.raw`[：:]?\s*\x60`);
const pair=new RegExp(String.raw`\x60([^\x60\r\n]+)\x60\s*`+target.source+String.raw`([^\x60\r\n]*)\x60`,'g');

function restricted(prose,file){
  const policy=require('./tenonrail-intent-policy.cjs'),limits=policy.limits(prose);
  if(limits.observe || limits.protected.includes(file) ||
    (file && limits.only.length && !limits.only.includes(file)))return true;
  const action=t=>/删掉|删除|移除/.test(t) || swap.test(t);
  const clauses=policy.clauses(prose,[{id:'edit',test:action}]);
  if(clauses.unmatched.some(c=>action(c.text)))return true;
  const quotes=prose.matchAll(/[“「‘『"][^”」’』"]*(?:[”」’』"]|$)/g);
  for(const q of quotes)if(action(q[0]))return true;
  if(/反例|错误示范|仅供参考|只是说明|仅作说明|(?:只[是作]|作为|这是|是个|例如)\s*(?:举例|示例)|(?:^|[\s，。；])(?:示例|举例|例如)\s*[:：，。]/.test(prose))return true;
  return /(?:不要|不许|禁止|不能|无需|不得|不准|别|请勿|勿)\s*(?:再|直接|实际|真的)?\s*(?:把|将|改|修|动|删|移除|替换|执行|操作|写入|落盘|运行|换|变|调整|\x60)/.test(prose);
}

function requestOf(ask,file) {
  const {prose,literals,masked}=instructions(ask,file);
  const swaps=prose.match(new RegExp(swap.source,'g'))||[];
  const deletes=prose.match(/删掉|删除|移除/g)||[];
  const emptyTarget=/(?:替换|换|改|变|调整)[为成]\s*[：:][ \t]*(?:\r?\n|\x60{3,}|~{3,}|$)/.test(String(ask||''));
  if(!deletes.length && emptyTarget)return gap(file,'missing-replacement','“换成：”后紧跟空行或代码块，缺少可确定的新字面；请在同一行内写出目标内容');
  if(!deletes.length && !target.test(prose))return null;
  if(restricted(prose,file))return gap(file,'not-instruction','引用、示例或保护要求不能作为修改指令');
  if(deletes.length>1 || (deletes.length && swaps.length) || (masked.match(/\x60/g)||[]).length!==2*literals.size)
    return ambiguous(file);
  const edits=[];
  for(const m of masked.matchAll(pair)){
    if(literals.get(m.index)!==m[1] || literals.get(m.index+m[0].length-m[2].length-2)!==m[2])
      return ambiguous(file);
    edits.push({from:m[1],to:m[2],index:m.index});
  }
  if(edits.length!==swaps.length)return ambiguous(file);
  // 另有点名的两段字面却无法判断动词时，不提交已经识别的子集。
  for(const m of prose.matchAll(/(?:把|将)\s*(\x60[ ]+\x60)\s*[\u4e00-\u9fff]{1,10}[：:]?\s*\x60/g)){
    const index=m.index+m[0].indexOf('\x60');
    if(!edits.some(edit=>edit.index===index))
      return gap(file,'incomplete-request','还有未识别的改动，请明确各处原文和换成的内容');
  }
  const points=Array.from(prose.matchAll(/([\w./-]+\.(?:js|php|cjs|java|css)):(\d+)/g));
  if(points.some(m=>file && m[1]!==file) || points.length>Math.max(1,edits.length))return ambiguous(file);
  for(const point of points){
    const target=edits.find(edit=>edit.index>point.index);
    if(edits.length && (!target || target.line!==undefined))return ambiguous(file);
    if(target)target.line=Number(point[2])-1;
  }
  return {edits,point:points.length?Number(points[0][2])-1:null};
}

// 所有替换按同一份原文定位。任一缺失、交叠或不唯一则不产生部分步骤。
function replacements(file,lines,edits){
  const spans=[];
  for(const {from,to,line} of edits){
    const matches=line===undefined?lines.flatMap((s,i)=>s.includes(from)?[i]:[]):[line];
    if(matches.length>1)return ambiguous(file);
    const i=matches[0],text=lines[i],at=text?.indexOf(from)??-1;
    if(!from.trim() || at<0)return absent(file);
    if(text.indexOf(from,at+1)>=0)return ambiguous(file);
    if(!to.trim() || from===to || /待人确认|目标字面|待补|占位|TODO|FIXME|【待填】|（整段删除）/.test(to))
      return missing(file,text);
    spans.push({i,at,end:at+from.length,to});
  }
  spans.sort((a,b)=>b.i-a.i || b.at-a.at);
  const lo=spans.at(-1).i,hi=spans[0].i;
  const next=lines.slice(lo,hi+1),oldText=next.join('\n');
  if(/\x60{3}/.test(oldText))return ambiguous(file);
  let previous;
  for(const item of spans){
    if(previous?.i===item.i && previous.at<item.end)return ambiguous(file);
    const text=next[item.i-lo];
    next[item.i-lo]=text.slice(0,item.at)+item.to+text.slice(item.end);
    previous=item;
  }
  return replace(file,oldText,next.join('\n'));
}

function inlineTarget(line,ask) {
  // 裸多行围栏由原有块解析器逐字读取，不能拆成空的行内字面。
  if (/(?:^|\n)\s*\x60{3}/.test(ask))return null;
  const request=requestOf(ask,'');
  if(!request)return null;
  if(request.gap || request.edits.length!==1)return '';
  const {from,to}=request.edits[0];
  return replacements('',[line],[{from,to}]).newText;
}

// 只接受一个完整、单独声明的 JS 函数。语法分析只编译，不执行文件内容。
function functionText(lines,start) {
  const header=lines[start].trimStart().replace(/^export\s+/,'');
  if (!/^(?:async\s+)?function\s+[\w$]+\s*\([^()]*\)\s*\{/.test(header)) return '';
  const end=Math.min(lines.length,start+500);
  for (let i=start;i<end;i++) {
    if (!/\}\s*;?\s*$/.test(lines[i])) continue;
    const block=lines.slice(start,i+1).join('\n');
    const expr=block.trim().replace(/^export\s+/,'').replace(/;$/,'');
    try {new Script('('+expr+'\n)');return block;} catch { /* 尚未得到完整函数 */ }
  }
  return '';
}

function deleted(file,lines,point,name) {
  let matches=lines.flatMap((line,i)=>line.trim()===name?[i]:[]);
  let oldText;
  if (matches.length===0 && /^[\w$]+$/.test(name) && /\.[cm]?js$/i.test(file)) {
    matches=lines.flatMap((line,i)=>/^\s*(?:export\s+)?(?:async\s+)?function\s+([\w$]+)\s*\(/.exec(line)?.[1]===name?[i]:[]);
    if (matches.length===1) oldText=functionText(lines,matches[0]);
  } else if (matches.length===1) {
    oldText=lines[matches[0]];
    if (/^\s*(?:export\s+)?(?:async\s+)?function\b/.test(oldText) && functionText(lines,matches[0])!==oldText)
      return absent(file);
  }
  if (matches.length>1) return ambiguous(file);
  if (!oldText?.trim() || (point!==null && point!==matches[0])) return absent(file);
  return {op:'replace',file,oldText,newText:'',delete:true};
}

// 只给语言服务一份内存中的原文，不执行产品代码，也不加载项目配置或插件。
function localUses(ts,source,end,offset) {
  const file='input.js',doc=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  const program=ts.createProgram([file],{
    allowJs:true,noResolve:true,noLib:true,types:[],target:ts.ScriptTarget.Latest,module:ts.ModuleKind.ESNext
  },{
    getSourceFile:n=>n===file?doc:undefined,getDefaultLibFileName:()=>'',
    getCurrentDirectory:()=>'',getCanonicalFileName:n=>n,useCaseSensitiveFileNames:()=>true,
    getNewLine:()=>'\n',writeFile(){},
    fileExists:n=>n===file,readFile:n=>n===file?source:undefined
  });
  if(program.getSyntacticDiagnostics(doc).length)return null;
  const checker=program.getTypeChecker();
  function find(node) {
    if(ts.isFunctionDeclaration(node) && node.name?.getStart(doc)===offset)return node;
    return ts.forEachChild(node,find);
  }
  const decl=find(doc);
  if(!decl || decl.end>end || !checker.getSymbolAtLocation(decl.name))return null;
  const lines=[];
  function walk(node) {
    if(node===decl)return;
    if(ts.isIdentifier(node) && node.text===decl.name.text){
      const p=node.parent;
      const symbol=ts.isShorthandPropertyAssignment(p) ? checker.getShorthandAssignmentValueSymbol(p)
        : ts.isExportSpecifier(p) ? checker.getExportSpecifierLocalTargetSymbol(p)
        : checker.getSymbolAtLocation(node);
      if(symbol?.declarations?.includes(decl))
        lines.push(doc.getLineAndCharacterOfPosition(node.getStart(doc)).line+1);
    }
    ts.forEachChild(node,walk);
  }
  walk(doc);
  return lines;
}

function checkDeletion(file,source,action,start) {
  const match=/^(\s*(?:export\s+)?(?:async\s+)?function\s+)([\w$]+)\s*\(/.exec(action.oldText);
  if(!match)return action;
  const name=match[2],end=start+action.oldText.length;
  const rest=source.slice(0,start)+'\n'+source.slice(end);
  if(!rest.includes(name) && !rest.includes('\\u'))return action;
  let lines=null;
  try {
    // 语言服务是机器可选的 npm 依赖。隔离副本缺包时明确缺证，不向上借用宿主或项目的依赖。
    const path=require('node:path');
    const root=path.resolve(__dirname,'../..'),paths=[root,path.join(root,'mobile')];
    const entry=require.resolve('typescript',{paths});
    if(!paths.some(dir=>entry===path.join(dir,'node_modules','typescript','lib','typescript.js')))
      throw Error('未安装本机 TypeScript');
    const ts=require(entry);
    lines=localUses(ts,source,end,start+match[1].length);
  } catch { /* 解析器缺失或无法解析时不能据此删除 */ }
  if(lines?.length===0)return action;
  const reason=lines
    ? '第 '+[...new Set(lines)].slice(0,8).join('、')+' 行仍引用 '+name+'，请先迁移引用或保留函数'
    : '同文件内可能仍有引用，无法核实 '+name+' 的绑定，请检查本机 TypeScript 语言服务';
  const impact={file,state:lines?'conflict':'unknown',symbol:name,lines,reason};
  return {...gap(file,'link-unverified',reason),impact};
}

// 按原文坐标合成后才检查整件，避免误拒两处共同配平的改法。只编译，不加载项目。
function verifyAction(file,source,action) {
  if(action.gap)return action;
  const {oldText,newText}=action;
  const at=source.indexOf(oldText);
  if(at<0)return absent(file);
  if(at!==source.lastIndexOf(oldText))return ambiguous(file);
  if(!/\.[cm]?js$/i.test(file))return action;
  if(action.delete){
    const checked=checkDeletion(file,source,action,at);
    if(checked.gap)return checked;
  }
  const body=source.slice(0,at)+newText+source.slice(at+oldText.length);
  const invalid=()=>gap(file,'invalid-syntax','按指定范围合成后 JavaScript 语法不成立，请核对替换内容或删除范围');
  if(/\.cjs$/i.test(file)){
    try {require('node:vm').compileFunction(body,['exports','require','module','__filename','__dirname']);return action;}
    catch {return invalid();}
  }
  if(!/\.mjs$/i.test(file)){
    try {new Script(body);return action;} catch { /* 可能含模块语法 */ }
  }
  const r=require('node:child_process').spawnSync(process.execPath,['--check','--input-type=module'],
    {input:body,timeout:5000,windowsHide:true,stdio:['pipe','ignore','pipe']});
  if(!r.error && r.status===0)return action;
  if(!r.error && r.status===1 && /SyntaxError:/.test(String(r.stderr)))return invalid();
  return gap(file,'syntax-unverified','无法核实整件 JavaScript 语法，需恢复检查环境再写稿');
}

// Android 同名 item 可能分属不同主题。只接受静态、逐行的布尔修改，按主题声明取唯一原文。
function styleRows(lines){
  const styles=new Map();
  let active,root=0;
  for(const [i,raw] of lines.entries()){
    const s=raw.trim();
    if(!s || /^<!--[^<>]*-->$/.test(s) || (!root && /^<\?xml [^<>]*\?>$/.test(s)))continue;
    if(!root && s==='<resources>'){root=1;continue;}
    if(root!==1)return;
    if(!active && s==='</resources>'){root=2;continue;}
    const style=/^<style\s+name="([\w.]+)"(?:\s+parent="[^"<>]*")?\s*>$/.exec(s);
    if(!active && style && !styles.has(style[1])){
      active={start:i,items:[]};
      styles.set(style[1],active);
      continue;
    }
    if(!active)return;
    if(s==='</style>'){active=null;continue;}
    const item=/^<item\s+name="([\w.:]+)"\s*>([^<>]*)<\/item>$/.exec(s);
    if(!item)return;
    active.items.push({line:i,name:item[1],value:item[2].trim()});
  }
  if(root===2)return styles;
}

function themeEdits(ask,files,read){
  const xml=files.filter(f=>/(?:^|\/)res\/values(?:-[\w-]+)?\/styles\.xml$/.test(f));
  if(!xml.length || !/\b(?:true|false)\b/.test(ask) || !swap.test(ask))return new Map();
  // 整行原文替换由已有的显式指令解析器处理，不能把混合指令拆开执行。
  if(target.test(instructions(ask,xml[0]).prose))return new Map();
  const fail=(kind,why)=>new Map(xml.map(f=>[f,gap(f,kind,why)]));
  const unknown=why=>fail('ambiguous-source',why);
  const changes=[...ask.matchAll(/(?:^|[。；\n])\s*(?:请)?[把将]\s*([\w.]+)\s*(?:里|中)的\s*((?:android:)?\w+)\s*从\s*(true|false)\s*(?:改|换)[成为]\s*(true|false)\s*(?=[。；\n]|$)/g)];
  if(/删掉|删除|移除|\x60[^\x60]*[把将][^\x60]*\x60/.test(ask) || !changes.length || changes.length!==(ask.match(new RegExp(swap.source,'g'))||[]).length ||
      xml.some(f=>!ask.includes(f) || restricted(ask,f)))
    return unknown('请明确可改的主题文件、主题名、属性名及原值和新值');
  const found=new Set(),actions=new Map();
  for(const file of xml){
    let source;
    try{source=read(file).replace(/\r\n/g,'\n');}
    catch{return fail('missing-source','无法读取点名的主题文件 '+file);}
    const lines=source.split('\n'),styles=styleRows(lines);
    if(!styles)return unknown('主题声明重复或结构无法确认 '+file);
    const next=lines.slice(),anchors=[];
    let start=lines.length,end=0;
    for(const change of changes){
      const [,style,key,from,to]=change;
      const scope=styles.get(style);
      if(!scope)continue; // 限定资源目录可能只覆盖部分主题。
      const items=scope.items.filter(x=>x.name===key || x.name==='android:'+key);
      if(items.length!==1)return unknown(file+' 中 '+style+' 的 '+key+' 需要唯一声明');
      const {line,value}=items[0];
      if(from===to || value!==from || next[line]!==lines[line])
        return unknown(file+' 中 '+style+' 的 '+key+' 原值不符或改法重复');
      next[line]=lines[line].replace(/(>\s*)(?:true|false)(\s*<\/item>)/,'$1'+to+'$2');
      start=Math.min(start,scope.start);
      end=Math.max(end,line);
      anchors.push({file,line:line+1,text:lines[line].trim(),style});
      found.add(change);
    }
    if(!anchors.length)return fail('missing-source','点名文件中没有目标主题 '+file);
    const block=rows=>rows.slice(start,end+1).join('\n');
    const action=verifyAction(file,source,replace(file,block(lines),block(next)));
    if(action.gap)return unknown('主题修改无法唯一定位 '+file);
    actions.set(file,{...action,anchors});
  }
  return found.size===changes.length?actions:fail('missing-source','点名的主题未全部找到');
}

function explicit(ask,file,read) {
  const request=requestOf(ask,file);
  if(!request || request.gap)return request;
  const {edits,point}=request;
  const remove=edits.length?null:/(?:^|[，。；：,;\n])\s*(?:请|仅|只)?(?:删掉|删除|移除)([^\x60，。；\n]{0,180})(?:\x60([^\x60\r\n]+)\x60|$|[，。；\n])/.exec(ask);
  if(!edits.length && !remove)return missing(file,'');
  let source;
  try {source=read(file).replace(/\r\n/g,'\n');} catch {return absent(file);}
  const lines=source.split('\n');
  let action;
  if (remove) {
    const name=remove[2]?.trim() || /(?:里的|中的|内的)\s*([\w$]+)\s*(?:函数|方法)\s*$/.exec(remove[1])?.[1];
    if (!name) return absent(file);
    action=deleted(file,lines,point,name);
  } else {
    action=replacements(file,lines,edits);
  }
  return verifyAction(file,source,action);
}

// 分析已核实唯一的具名导出和静态缺省值。按实际变化行保留声明、相邻语句和文件换行。
function readerEdit(source,decision,compose,observe) {
  const op=decision.chosen;
  const body=compose(source,op,observe);
  const old=source.split(/\r?\n/),next=body.split(/\r?\n/);
  const changed=old.flatMap((line,i)=>line===next[i]?[]:[i]);
  if(changed.length!==1 || old.length!==next.length)return {action:ambiguous(op.file)};
  const i=changed[0];
  if(source.split(old[i]).length!==2 || /\x60{3}/.test(old[i]))return {action:ambiguous(op.file)};
  const action=replace(op.file,old[i],next[i]);
  return {action,anchor:{file:op.file,line:i+1,text:old[i]}};
}

function stepOf(action) {
  if (!action || action.gap) return null;
  return require('./tenonrail-step-ir.cjs').normalize(action);
}

module.exports={themeEdits,readerEdit,explicit,inlineTarget,replace,stepOf,gap};

function selfCheck() {
  const file='content/js/example.js';
  const ask=(old,next)=>'把 `'+old+'` 换成 `'+next+'`';
  const check=(q,text)=>explicit(q,file,()=>text);
  const old='const price = 3;';
  const fn='function hello() {\n  return 3;\n}';
  const xml='mobile/android/app/src/main/res/values/styles.xml';
  const askStyle='产品文件只改 '+xml+'。把 Launch 里的 light 从 false 改成 true。';
  const item='<item name="android:light">false</item>';
  const styles=['<resources>','<style name="Home">',item,'</style>','<style name="Launch">',item,'</style>','</resources>'].join('\n');
  const theme=(q=askStyle,source=styles)=>themeEdits(q,[xml],()=>source).get(xml);
  const remove=text=>check('删除 '+file+' 里的 hello 函数。',text);
  const uses=remove(fn+'\nconst callback=hello;\nhello();');
  const tests=[
    ['仍有调用或传值不得删',!stepOf(uses) && uses.impact?.symbol==='hello' &&
      (uses.impact.state==='unknown' || uses.impact.lines.join(',')==='4,5')],
    ['转义标识符仍引用原函数',!stepOf(remove(fn+'\nconst f=\\u0068ello;'))],
    ['只在被删体内递归可删',remove(fn.replace('3','hello()'))?.delete===true],
    ['只改点名主题的值',theme().newText==='<style name="Launch">\n<item name="android:light">true</item>' && theme().anchors[0].line===6],
    ['不把否定当指令',!!theme(askStyle.replace('把','不要把')).gap],
    ['同主题重名拒猜',!!theme(askStyle,styles.replace('Home','Launch')).gap],
    ['同名异命名空间拒猜',!!theme(askStyle,styles.replaceAll(item,item+'\n'+item.replace('android:',''))).gap],
    ['旧值变化要重查',!!theme(askStyle,styles.replaceAll('false','true')).gap],
    ['只改唯一子串',check(ask('3','4'),old)?.newText==='const price = 4;'],
    ['替换保留特殊字符',inlineTarget('abc',ask('b','$&'))==='a$&c'],
    ['否定改法不执行',!stepOf(check('不要'+ask('3','4'),old))],
    ['冲突不猜',check(ask('3','4'),old+'\n'+old)?.gap?.kind==='ambiguous-source'],
    ['显式行号冲突不改',!!check(file+':2，'+ask('3','4'),old)?.gap],
    ['缺改法不是删除',!stepOf(check(ask('3',''),old))],
    ['禁止按否定句删除',!stepOf(check('不要删除 `'+old+'`',old))],
    ['删除必须命中',!stepOf(check('删除 `missing`',old))],
    ['整函数保留范围',check('删除 '+file+' 里的 hello 函数。',fn+'\n'+old)?.oldText===fn],
    ['不只删除函数首行',!stepOf(check('删除 `function hello() {`',fn))],
    ['删除身份进入步骤',stepOf(check('删除 `'+old+'`',old))?.delete===true],
    ['A3 围栏内“换成”不误触发且正文替换正确',check('请只改 '+file+'。\n```js\n// 把 `3` 换成 `4`\nconst demo = 3;\n```\n把 `3` 换成 `4`',old)?.newText==='const price = 4;'],
    ['A3 ~~~ 围栏同样掩码',check('请只改 '+file+'。\n~~~text\n把 `3` 换成 `4`\n~~~\n把 `3` 换成 `4`',old)?.newText==='const price = 4;'],
    ['A3 只有围栏代码块时零误触发',!stepOf(check('```js\n把 `3` 换成 `4`\n```',old))],
    ['A3 “换成：”后空行/代码块明确报缺新字面',(()=>{const r=check('把 `3` 换成：\n```js\n4\n```',old);return r?.gap?.kind==='missing-replacement'&&/空行或代码块/.test(r.gap.reason);})()],
    ['A3 根因直通收到显式块仍拒绝',(()=>{const rc=require('../tenonrail-rootcause-to-claims.cjs');const r=rc.convert('产品文件 content/js/example.js，原文：\n```\nconst a=1;\n```\n换成：\n```\nconst a=2;\n```');return r.ok===false&&/显式块/.test(r.why||'');})()]
  ];
  return {ok:tests.every(t=>t[1]),checks:tests.map(([name,ok])=>({name,ok}))};
}
module.exports.selfCheck=selfCheck;
if (require.main===module) {
  if (!process.argv.includes('--self-check')) console.log('用法：--self-check');
  else {const r=selfCheck();console.log(JSON.stringify(r));if(!r.ok)process.exitCode=1;}
}

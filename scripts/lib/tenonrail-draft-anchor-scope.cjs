'use strict';
/**
 * 鲁班锁 · 施工锚范围：核对已批准的替换区间，区分引用证据和实际落刀步骤
 */
const path=require('node:path');
const fs=require('node:fs');
const lf=value=>value.replace(/\r\n/g,'\n');

// 只从已选项目取产品文本。读证据和读施工原文用同一份快照。
function projectReader(home) {
  const base=fs.realpathSync(home);
  return file=>{
    const target=path.resolve(base,file);
    const rel=path.relative(base,target);
    if (path.isAbsolute(rel) || rel==='..' || rel.startsWith('..'+path.sep)
        || path.relative(target,fs.realpathSync(target))!=='') throw Error('产品路径越界');
    const stat=fs.statSync(target);
    if (!stat.isFile() || stat.nlink!==1) throw Error('产品路径须为独立文件');
    return fs.readFileSync(target,'utf8');
  };
}

// 每个已核替换项只出一个施工锚。其他行保留在交接原句与原单取证中。
function projectAnchors({changes,anchors,target},readProduct,draftAnchorIn) {
  const seen=new Map();
  function snapshot(file) {
    if (typeof file!=='string' || !/^(?:content|api|includes|mobile|pay|download|share|legal)\/[\w./-]+$/.test(file)
        || file.split('/').some(s=>!s || s.startsWith('.') || s.endsWith('.'))) throw Error('非规范产品路径');
    if (!seen.has(file)) {
      const text=lf(readProduct(file));
      seen.set(file,{text,lines:text.split('\n')});
    }
    return seen.get(file);
  }
  if (!changes.length || !changes.some(c=>c.file===target)) throw Error('原施工清单没有主目标');
  const refs=anchors.map(({path:file,line,quote})=>{
    const live=snapshot(file).lines[line-1];
    if (!Number.isSafeInteger(line) || line<1 || !live || !quote?.trim() || !live.includes(quote.trim()))
      throw Error('取证行已变化 '+file+':'+line);
    return {file,line,text:live.trim(),quote:quote.trim()};
  });
  const intervals=[];
  for (const change of changes) {
    const file=change.file, before=lf(change.before), source=snapshot(file).text;
    const start=source.indexOf(before), end=start+before.length;
    if (!before.trim() || before===lf(change.after) || start<0 || source.indexOf(before,start+1)>=0
        || intervals.some(i=>i.file===file && start<i.end && i.start<end))
      throw Error('原文缺失、不唯一或重叠 '+file);
    intervals.push({file,before,start,end,first:source.slice(0,start).split('\n').length,lines:before.split('\n')});
  }
  const selected=intervals.map((span,i)=>{
    const candidates=refs.filter(a=>a.file===span.file && a.quote===a.text
      && span.lines[a.line-span.first]?.trim()===a.text && draftAnchorIn(a.text,span.before)
      && !intervals.some(other=>other!==span && other.file===a.file && other.lines.some(line=>line.trim()===a.text)));
    // 同一区间多个锚时按源码行序选代表。相同字面的不同区间须补区分用的行锚。
    const hit=candidates.sort((a,b)=>a.line-b.line)[0];
    if (!hit) throw Error('第 '+(i+1)+' 个改动缺与其他施工项可区分的整行取证');
    return {file:hit.file,line:hit.line,text:hit.text,verified:true};
  });
  if (selected.some((a,i)=>selected.some((b,j)=>i!==j && a.file===b.file && b.text.includes(a.text))))
    throw Error('同文件施工锚相互包含，不能唯一绑定施工步');
  return {files:[...new Set(selected.map(a=>a.file))],anchors:selected};
}

// 只接受能够单独替换的规范文件。原稿中的引用、链接和大小写别名都不能扩大写入范围。
function localTarget(root,rel) {
  if(typeof rel!=='string' || path.isAbsolute(rel) || /[\\:\0]/.test(rel)) throw Error('文件路径须为仓内规范相对路径');
  const base=path.resolve(root);
  const parts=rel.split('/');
  for(const name of parts) {
    if(!name || /[. ]$/.test(name) || /^(con|prn|nul|aux|com[1-9]|lpt[1-9])(\.|$)/i.test(name))
      throw Error('含非规范路径段 '+rel);
  }
  let current=base;
  // 尚不存在的目录不缩短目标，后续每一段也必须通过上面的规范化。
  for(const [i,name] of parts.entries()) {
    current=path.join(current,name);
    const stat=fs.lstatSync(current,{throwIfNoEntry:false});
    if(!stat) return path.join(base,...parts);
    if(i===parts.length-1 ? !stat.isFile() || stat.nlink!==1 : !stat.isDirectory())
      throw Error('目标须为本仓独立文件 '+rel);
    if(process.platform==='win32' && path.basename(fs.realpathSync.native(current))!==name)
      throw Error('路径大小写或别名与实际目标不符 '+rel);
  }
  return current;
}

// 复审与施工共用正文。执行步只能表达已审差异，不能自行追加或换件。
function exactSteps(md,land,extra,declared) {
  const blocks=/<!-- tenonrail-intent /.test(md) ? require('../tenonrail-intent-map.cjs').reviewBlocks(lf(md))
    : require('./tenonrail-draft-route.cjs').draftLiteralBlocks(lf(md));
  if(!/<!-- tenonrail-intent /.test(md) && (!blocks.some(b=>b.file && b.before!==undefined)
      || !/## 步骤/.test(md) && land.some(step=>(step.count??1)!==1))) return null;
  if(!blocks.length || extra.length || land.length!==blocks.length)
    throw Error('已审正文与执行步数不一致');
  const seen=new Set();
  return blocks.map((b,i)=>{
    const step=land[i];
    if (b.op==='write-new') {
      if (step?.op!=='write-new' || !declared.includes(b.file) || step.file!==b.file ||
          typeof step.body!=='string' || !step.body.trim() || (step.body.endsWith('\n')?step.body:step.body+'\n')!==b.after ||
          (step.count??1)!==1 || blocks.some(other=>other!==b && other.file.toLowerCase()===b.file.toLowerCase()))
        throw Error('已审新建与执行动作不一致 '+b.file);
      return {op:'write-new',file:b.file,body:b.after,from:step.from};
    }
    if(seen.has(b.number) || !declared.includes(b.file) || b.pending.length || !b.before?.trim()
      || typeof b.after!=='string' || b.after===b.before || step?.op!=='replace' || step.file!==b.file
      || step.oldText!==b.before || step.newText!==b.after || (step.count??1)!==1)
      throw Error('已审字面与执行动作不一致，块 '+b.number);
    seen.add(b.number);
    return {op:'replace',file:b.file,oldText:b.before,newText:b.after,count:1,from:step.from};
  });
}

const digest=data=>require('node:crypto').createHash('sha256').update(data).digest('hex');
// 用改前文本上的精确区间拼接目标，不把前一个替换产生的新文本当成下一步的改动依据。
function projectWrites(root,steps) {
  const files=new Map(),names=new Set();
  for(const {file,oldText,newText,op,count,body} of steps) {
    if (op==='write-new') {
      const key=file.toLowerCase();
      if (names.has(key) || !body?.trim() || !body.endsWith('\n') || fs.lstatSync(localTarget(root,file),{throwIfNoEntry:false}))
        throw Error('新建正文缺失或目标已占用 '+file);
      names.add(key);
      files.set(file,{creation:body});
      continue;
    }
    if (files.get(file)?.creation) throw Error('同批禁止改写新建件 '+file);
    if(op!=='replace' || count!==1 || !oldText || typeof newText!=='string' || oldText===newText)
      throw Error('需要唯一替换');
    if(!files.has(file)) {
      const key=file.toLowerCase();
      if(names.has(key))throw Error('重复文件别名 '+file);
      names.add(key);
      const bytes=fs.readFileSync(localTarget(root,file)),raw=bytes.toString('utf8');
      if(!Buffer.from(raw).equals(bytes))throw Error('替换原文不是无损文本 '+file);
      files.set(file,{raw,source:lf(raw),edits:[]});
    }
    const {source,edits}=files.get(file);
    const start=source.indexOf(oldText),end=start+oldText.length;
    if(start<0 || source.indexOf(oldText,start+1)>=0 || edits.some(s=>s.start<end && start<s.end))
      throw Error('原文缺失、不唯一或重叠 '+file);
    edits.push({start,end,newText});
  }
  const writes=[];
  for(const [file,{raw,source,edits,creation}] of files) {
    if (creation) { writes.push({file,before:null,after:digest(creation)}); continue; }
    const nl=raw.includes('\r\n')?'\r\n':'\n';
    if(source.split('\n').join(nl)!==raw) throw Error('混合换行，不能连带重写未审行 '+file);
    let next=source;
    for(const edit of edits.sort((a,b)=>b.start-a.start))
      next=next.slice(0,edit.start)+edit.newText+next.slice(edit.end);
    if(next===source)throw Error('空替换 '+file);
    writes.push({file,before:digest(raw),after:digest(next.split('\n').join(nl))});
  }
  return writes;
}

function matchWrites(expected,files) {
  const dirty=Object.keys(files).filter(name=>files[name].dirty);
  if(dirty.length!==expected.length)throw Error('待写文件数量与复审不符');
  for(const {file,before,after} of expected) {
    const item=files[file];
    if(!dirty.includes(file) || (before===null ? item.seenExists!==false : !item.seenExists || digest(item.raw)!==before)
        || digest(item.text.split('\n').join(item.nl))!==after)
      throw Error('最终写入超出原单复审的差异 '+file);
  }
}

module.exports={projectAnchors,projectReader,localTarget,exactSteps,projectWrites,matchWrites};

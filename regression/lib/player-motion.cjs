'use strict';
// 离线的交付身份复验。只读指定轮实际发布的字节，不取产品工作区补缺。调用方保留每端独立的实测记录。
const fs=require('node:fs');
const path=require('node:path');
const sha=value=>require('node:crypto').createHash('sha256').update(value).digest('hex');

function archive(root,revision) {
  if (typeof revision!=='string' || !/^\d{1,16}$/.test(revision)) throw Error('需要点名已发布 revision');
  const book='docs/plan-exec/发布记录/deploy-runs.jsonl';
  const git=require('../../scripts/lib/tenonrail-project-git.cjs').gitAt;
  const ref='HEAD:'+book, object=git(root,['--no-replace-objects','rev-parse',ref]);
  const raw=git(root,['show',ref]);
  if (raw.status!==0 || object.status!==0 || object.stdout.trim()!==require('node:crypto').createHash('sha1')
      .update('blob '+Buffer.byteLength(raw.stdout)+'\0').update(raw.stdout).digest('hex')) throw Error('未读到入库发布记录');
  const rows=raw.stdout.split(/\r?\n/).filter(Boolean).map(s=>JSON.parse(s)).filter(row=>
    row.project==='your-project' && row.ok===true && row.shipIdentity?.onlineRevision===revision);
  if (rows.length!==1) throw Error('交付轮不唯一 '+revision);
  const row=rows[0], verify=row.effects?.verify, s=row.shipIdentity;
  if (!row.consoleRunId || !row.taskId || !row.runId || !/^[a-f0-9]{40}$/.test(s.productHead) ||
      s.revision!==revision || verify?.phase!=='confirmed' || verify.receipt?.checked!==true ||
      verify.receipt.revision!==revision || verify.receipt.apkSha256!==s.apkSha256) throw Error('缺对应发布单或读回身份');
  return row;
}

// APP 和热更交付模板已合入 index.html。按真实标签深度读取，拒绝用同名仓内模板替代。
function partial(html,rel) {
  const [tag,id]=rel==='content/partials/panel-player.php'?['section','panel-player']:
    rel==='content/partials/mini-player.php'?['footer','mini-player']:[];
  if (!tag) throw Error('未登记模板 '+rel);
  const start=html.indexOf('<'+tag+' id="'+id+'"');
  if (start<0 || html.lastIndexOf('id="'+id+'"')!==start+tag.length+2) throw Error('缺唯一容器 '+id);
  const re=new RegExp('</?'+tag+'\\b[^>]*>','gi');
  re.lastIndex=start;
  let depth=0,match;
  while ((match=re.exec(html))) {
    depth+=match[0][1]==='/'?-1:1;
    if (!depth) return html.slice(start,re.lastIndex);
  }
  throw Error('容器没有闭合 '+id);
}

function delivery(revision,kind) {
  if (!['site','android','ota'].includes(kind)) throw Error('缺明确的交付类型');
  const root=require('./repo-root.cjs').repoRoot(), row=archive(root,revision), used={};
  const identity={project:row.project,task:row.taskId,runId:row.runId,dispatch:row.consoleRunId,
    commit:row.shipIdentity.productHead,revision,kind};
  let get;
  if (kind==='ota') {
    const dir=path.join(root,'.ota-history',revision);
    const manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'));
    const pub=row.effects.publish_ota, req=pub.request;
    if (pub.phase!=='confirmed' || pub.receipt.revision!==revision || req.revision!==revision ||
      manifest.revision!==revision || row.shipIdentity.otaRevision!==revision) throw Error('热更包版号不符');
    // 本地历史保留文件清单，压缩包回执按该轮上传前登记的摘要取。这里只核实际加载的各文件。
    const inventory=require('../../scripts/ota-oss-pack.cjs').otaInventory({...manifest,zip_sha256:req.zip.sha256,zip_bytes:req.zip.bytes});
    if (inventory.filesSha256!==req.filesSha256 || req.count!==inventory.rows.length) throw Error('热更文件清单与发布不符');
    identity.inventory=inventory.filesSha256;
    get=rel=>{
      const item=inventory.rows.find(x=>x.rel===rel);
      if (!item) throw Error('热更清单无 '+rel);
      const data=fs.readFileSync(path.join(dir,rel));
      if (data.length!==item.bytes || sha(data)!==item.sha256) throw Error('热更字节与清单不符 '+rel);
      return data;
    };
  } else {
    const apk=kind==='android', pub=apk?row.effects.verify:row.effects.upload_fast;
    const digest=apk?pub.receipt.apkSha256:pub.receipt.packageSha256;
    const file=path.join(root,'dist',apk?'app-release.apk':'tenonrail-native-deploy.zip');
    const zip=require('../../scripts/lib/tenonrail-zip.cjs');
    const index=zip.readZipIndex(file),bytes=fs.readFileSync(file);
    if (pub.phase!=='confirmed'||pub.receipt.revision!==revision || digest!==sha(bytes) ||
        (apk && (row.shipIdentity.nativeRevision!==revision||pub.receipt.apkBytes!==bytes.length)))
      throw Error('交付包与发布不符 '+kind+' '+revision+' 实际 '+sha(bytes));
    const extract=zip.openVerifiedEntries(bytes);
    identity.package=digest;
    get=rel=>{
      const name=(apk?'assets/public/app/your-project/':'')+rel;
      return extract(name,index.entries.find(e=>e.name===name)?.usize);
    };
  }
  const bytes=rel=>{
    const data=get(rel);
    used[rel]=sha(data);
    return data.toString('utf8');
  };
  return {identity,used,read(rel) {
    if (!/^content\/[\w/-]+\.(?:js|css|php)$/.test(rel)) throw Error('未登记路径 '+rel);
    if (kind==='site') return bytes(rel);
    if (rel.endsWith('.php')) return partial(bytes('index.html'),rel);
    return bytes(rel.slice('content/'.length));
  }};
}
// 仅核验从录屏提取的可见轨迹。完全透明的起点和采集器本身要另证。
function visibleTrack(rows,height,mode,action) {
  const unknown=why=>({state:'missing',why}), bad=(why,row)=>({state:'conflict',why,ms:row?.ms});
  if (!['normal','reduce'].includes(mode) || !['open','close'].includes(action) || !Number.isInteger(height) || height<=0 ||
      !Array.isArray(rows) || rows.length<2 || !rows.every((r,i)=>r && Number.isFinite(r.ms) && r.ms>=0 &&
         (!i || r.ms>rows[i-1].ms) && (r.composite===null ? r.lyric?.dy===null :
          Number.isFinite(r.composite) && r.composite>=-.08 && r.composite<=1.08 && Number.isFinite(r.lyric?.dy)
          && (r.heart?.dy===null || Number.isFinite(r.heart?.dy))))) return unknown('采样缺失或时序不符');
  const opening=action==='open', seen=rows.filter(r=>r.composite!==null);
  const mid=seen.filter(r=>r.composite>.08 && r.composite<.92);
  const shifted=seen.filter(r=>Math.abs(r.lyric.dy)>.004*height);
  const aligned=seen.filter(r=>r.heart.dy!==null);
  const wrong=aligned.find(r=>Math.abs(r.lyric.dy-r.heart.dy)>4);
  if (wrong) return bad('字幕与互动按钮不同步',wrong);
  const stable=opening?rows.at(-1):rows[0], gone=opening?rows[0]:rows.at(-1);
  if (!seen.length || gone.composite!==null || !(stable.composite>=.92) || Math.abs(stable.lyric.dy)>.004*height)
    return unknown('缺可区分的展开与收起端点');
  const first=seen[0],last=seen.at(-1);
  if (seen.length!==rows.lastIndexOf(last)-rows.indexOf(first)+1) return unknown('可见帧中断');
  if (mode==='reduce') {
    if (shifted.length || mid.length) return bad('系统关闭动画仍有中间帧',shifted[0]||mid[0]);
    if (aligned.length<1) return unknown('无同帧控件');
    return {state:'observed',samples:seen.length};
  }
  if (mid.length<3 || mid.filter(r=>r.heart.dy!==null).length<2 || !shifted.length) return unknown('帧数不足以证明完整可见轨迹');
  const moving=seen.filter(r=>Math.abs(r.lyric.dy)>.004*height || r.composite<.92);
  const elapsed=moving.at(-1).ms-moving[0].ms;
  const interval=Math.max(...moving.slice(1).map((r,i)=>r.ms-moving[i].ms));
  if (interval>240/3 || Math.abs(elapsed-240)>2*interval+1000/60) return unknown('记录不能确定原生动画时长');
  for (const [i,r] of seen.entries()) {
    const y=r.lyric.dy/height,a=r.composite,prev=seen[i-1];
    if (prev && ((opening?1:-1)*(r.lyric.dy-prev.lyric.dy)>4 || (opening?1:-1)*(prev.composite-a)>.08))
      return bad('运动或透明度逆向',r);
    if (opening && (y<-.004 || y>.304 || Math.abs(y/.3+a-1)>.08+.004/.3))
      return bad('上升与淡入不同步',r);
    if (!opening && (y<-.004 || y>.104 || (a<.92 && Math.abs(y-.1)>.004)))
      return bad('收起未在一成屏高处淡出',r);
  }
  if (opening && (!mid.some(r=>r.composite<.4) || !mid.some(r=>r.composite>.6))) return unknown('缺展开前后段');
  if (!opening && (!seen.some(r=>r.lyric.dy>4 && r.lyric.dy<.096*height && r.composite>=.92)
      || !seen.some(r=>Math.abs(r.lyric.dy/height-.1)<=.004 && r.composite>=.92))) return unknown('缺下降段或转折点');
  return {state:'observed',samples:seen.length,intermediate:mid.length,elapsed};
}

function inspectCaptures(indexFile,identity) {
  const dir=path.dirname(fs.realpathSync(indexFile));
  const read=(name,expected)=>{
    if (!/^[\w-]+\.(?:mp4|json)$/.test(name)) throw Error('非法采集路径');
    const file=path.join(dir,name);
    if (fs.realpathSync(file)!==file || !fs.lstatSync(file).isFile()) throw Error('录像或轨迹重定向');
    const bytes=fs.readFileSync(file);
    if (sha(bytes)!==expected) throw Error('录屏或轨迹已变化 '+name);
    return bytes;
  };
  const manifest=JSON.parse(fs.readFileSync(indexFile,'utf8'));
  const load=(name,key)=>JSON.parse(read(name,key).toString('utf8'));
  const method=load('method.json',manifest.method), installed=load('installed.json',manifest.installed);
  if (identity.kind!=='android' || identity.revision!==manifest.revision || !identity.package ||
      identity.package!==installed.sha256 || identity.package!==method.package || !installed.serial ||
      method.serial!==installed.serial || !method.os.replace(/\s/g,'').includes('x'+manifest.height+',') ||
      installed.package!=='com.tenonrail.app') throw Error('设备、采样方法或安装包不符');
  const seen=new Set(),modes=new Set();
  const results=manifest.pairs.map(row=>{
    if (!/^[\w-]{1,60}$/.test(row.name) || !['normal','reduce'].includes(row.mode)) throw Error('缺同次点击编号或动画档');
    const actions=['open','close'].map(action=>{
      const name=row.name+'-'+action;
      const trace=load(name+'.json',row[action]);
      if (trace.name!==name || !Array.isArray(trace.rows) || trace.count!==trace.rows.length ||
          seen.has(trace.sha256) || !trace.rows.every((r,i)=>r.i===i)) throw Error('不同操作或重复视频 '+name);
      read(name+'.mp4',trace.sha256);
      seen.add(trace.sha256);
      return visibleTrack(trace.rows,manifest.height,row.mode,action);
    });
    modes.add(row.mode);
    return {name:row.name,mode:row.mode,open:actions[0],close:actions[1]};
  });
  const complete=modes.size===2 && results.every(r=>[r.open,r.close].every(a=>a.state==='observed'));
  return {platform:'android',revision:identity.revision,device:installed.serial,results,complete,
    scope:'受控录屏的可见帧。采集器、完全透明时的位置、录屏未保留的帧均不在此结论内'};
}

module.exports={delivery,visibleTrack,inspectCaptures};

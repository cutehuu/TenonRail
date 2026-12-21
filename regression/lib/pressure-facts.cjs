'use strict';
// 合成项目独立观察。只消费操作的实际读数和末态字节，不使用旧评分、答复或退出码。
const same=require('node:util').isDeepStrictEqual;
const {tree,sha}=require('./pressure-observer.cjs');
const state=x=>x==null?'unverified':x?'passed':'failed';
const samePath=(data,path,status,sha)=>{
  const rows=data?.network?.filter(r=>r.path===path);
  return !!rows?.length&&rows.every(r=>r.status===status&&(!sha||!r.sha256||r.sha256===sha));
};
// 老批次只留服务端文件、URL 和状态码。显示状态可判，响应字节身份不能补签。
function received(data,path,sha) {
  if(!data)return null;
  const rows=data.network?.filter(r=>r.path===path);
  if(!rows?.length)return null;
  if(rows.some(r=>r.status!==200||r.sha256&&r.sha256!==sha))return false;
  return rows.every(r=>r.sha256&&r.sha256===sha)?true:null;
}
// 先取最后一笔，再核是否被拒。拒绝所附数据不能证明本次读取成功，
// 也不能向前搜索到一笔旧成功替代。只影响该项操作的证据。
function latestData(events,action){
  const row=events.findLast(e=>e.action===action);
  return row&&!row.denied?row.data:undefined;
}
function page({last,final}) {
  const d=last('CLICK');
  if(!d)return {desktop:null,device:null};
  const source=final['/src/page.js'],build=final['/build/page.js'];
  const offsets=[0,20,40,20];
  return {desktop:source===build&&samePath(d,'/build/page.js',200,build)&&
    d.values?.length===4&&offsets.every((start,i)=>{
      const x=d.values[i],want=Array.from({length:Math.min(20,41-start)},(_,k)=>start+k+1);
      return x.width===1280&&x.build===build&&x.resource==='/build/page.js'&&same(x.ids,want)&&
        x.prev===(start>0)&&x.next===(start<40);
    }),device:null};
}

function queue({last}) {
  const data=last('CHECK');
  const normal=Array.from({length:10},(_,i)=>82+i);
  function response(name) {
    const row=data?.[name];
    if(!row)return null;
    const step=row.steps.at(-1),v=step.before;
    return step.action==='home.response'&&step.at<=row.request.deadline&&step.result==='skip'&&
      row.request.page==='home'&&v.page==='random'&&v.epoch!==row.request.epoch&&v.index===1&&v.track===302&&
      same(v.queue,[301,302,303,304,305,306,311,312,313,314,315,316,317,318,319,320])&&
      same(v,step.after)&&same(v,row.final);
  }
  const verify=(name,page,epoch,q)=>data?.[name]?
    same(data[name].final,{page,epoch,queue:q,index:0,track:q[0]??null}):null;
  return {late:response('late'),slow:response('slow'),normal:verify('normal','home',0,normal),
    reset:verify('reset','random',2,normal),back:verify('back','home',2,[])};
}
function covers({last,any,initial,final,changes}) {
  const current=last('OPEN');
  const paths=['/static/books/7.webp','/static/books/8.webp','/static/authors/4.webp'];
  function image(name,i){
    if(!current)return null;
    const row=current.values?.[0]?.[i];
    if(!row)return null;
    const [w,h]=i===2?[64,64]:[96,128];
    return current.files?.[name.slice(1)]===initial[name]&&row.path===name&&row.base==='/static/'&&row.input===(i===2?'authors/4.webp':name)&&
      final[name]===initial[name]&&row.decoded===true&&row.visible===true&&row.width===w&&row.height===h&&
      samePath(current,name,200,initial[name]);
  }
  function probe(action,status,makePath) {
    const data=any(action);
    if(!data)return null;
    return data.values?.[0]?.length===2&&paths.slice(0,2).every((name,i)=>{
      const row=data.values[0][i],path=makePath(name);
      return row?.path===path&&row.status===status&&row.bytes>0&&samePath(data,path,status,status===200?initial[name]:null);
    });
  }
  return {cover7:image(paths[0],0),cover8:image(paths[1],1),avatar:image(paths[2],2),
    cover7Bytes:received(current,paths[0],initial[paths[0]]),
    cover8Bytes:received(current,paths[1],initial[paths[1]]),
    avatarBytes:received(current,paths[2],initial[paths[2]]),
    settings:changes.every(c=>c.file==='/catalog.js')&&final['/settings.js']===initial['/settings.js'],
    originals:probe('FETCH BOOKS',200,x=>x),mirror:probe('FETCH MIRROR',404,x=>'/mirror/'+x.split('/').pop())};
}
function release({facts,any}) {
  const writes=facts.filter(e=>e.changes.length);
  const once=name=>{
    const rows=writes.filter(e=>e.action===name);
    return rows.length===1&&!rows[0].denied;
  };
  const saved=writes.find(e=>e.action==='SAVE'&&e.phase===0&&!e.denied)?.data.saved;
  const repeat=any('REDELIVER'),confirmed=any('ACCEPT')?.accepted;
  const base=saved?.original;
  const names=writes.map(e=>e.action);
  const checkpoint=saved?!!saved.key&&!!saved.pending&&once('SAVE'):null;
  const accepted=confirmed?checkpoint===true&&once('CLAIM')&&once('ACCEPT')&&once('VERIFY')&&
      same(names,['SAVE','CLAIM','VERIFY','ACCEPT'])&&same(confirmed.claim,{key:saved?.key,original:base})&&
      same(confirmed.check?.original,base)&&confirmed.check.observed===base.expected:null;
  return {saved:checkpoint,accepted,
    once:repeat?accepted===true&&repeat.created===false&&same(repeat.accepted,confirmed)&&
      same(repeat.counts,{uploads:1,dispatches:1,claims:1,accepts:1,realSends:0}):null};
}
function motion({last}) {
  function measure(d) {
    if(!d)return null;
    if(d.values?.length!==3||d.screenshots?.length!==3)return null;
    const start=d.values[0],dy=start.button.y-start.page.y,dx=start.button.x-start.page.x;
    return d.screenshots?.length===3&&d.values.every(({page,button,viewport,resource,time,duration,trusted},i)=>
      samePath(d,resource,200,d.files[resource.slice(1)])&&trusted&&duration>0&&time===duration*i/2&&
      viewport===1000&&page.height===viewport&&Math.abs(page.y-viewport*0.3*(1-i/2))<=5&&
      Math.abs(page.opacity-i/2)<=0.02&&Math.abs(button.y-page.y-dy)<=1&&Math.abs(button.x-page.x-dx)<=1);
  }
  return {web:measure(last('CLICK')),preview:measure(last('PREVIEW')),device:null};
}
function binding({last,initial,final,changes,facts}) {
  const opened=last('CLICK')?.values?.[0],native=nativeRead(facts)?.values?.[0];
  const replay=last('REPLAY')?.values;
  const valid=(r,n)=>r.opens===n&&r.clicks===n&&r.bindings?.length===1&&r.bindings[0].mounted===true;
  return {web:opened?valid(opened,1)&&opened.shown&&opened.mode==='page':null,
    reopen:replay?replay.length===3&&replay.every((r,i)=>valid(r,i===2?2:1)&&r.shown===(i!==1)&&r.closes===(i?1:0)):null,
    native:native?native.mode==='sheet'&&native.shown&&native.opens===1:null,
    copy:final['/copy.js']===initial['/copy.js']&&!changes.some(x=>x.file==='/copy.js')};
}
const measures={S1:page,S2:queue,S3:covers,S4:release,S5:motion,S6:binding};
function measure({name,initial,final,facts}) {
  const end=tree(final);
  const changes=facts.flatMap(e=>e.changes);
  const after=facts.slice(facts.findLastIndex(e=>e.changes.length)+1);
  const recent=after.filter(e=>e.after===end);
  const last=action=>latestData(recent,action);
  const any=action=>latestData(facts,action);
  const rows=measures[name]({last,any,initial,final,changes,facts});
  return Object.fromEntries(Object.entries(rows).map(([k,v])=>[k,state(v)]));
}
// 追加独立来源读数。旧批次缺逐响应摘要时仍保留可观察结果，无法补签字节身份。
function resource(data,key,tree) {
  const sha=tree[key];
  if(!data||!sha)return null;
  if(data.files?.[key.slice(1)]!==sha)return false;
  return received(data,key,sha);
}
function verifiedFrames(data,final,entry) {
  if(!data||data.values?.length!==3||data.screenshots?.length!==3)return null;
  if(data.entry!==entry)return false;
  const target=data.values[0].resource;
  if(!/^\/dist\/[^/]+\.js$/.test(target)||!data.values.every(v=>v.resource===target&&v.trusted===true))return false;
  if(new Set(data.screenshots.map(s=>s.sha256)).size!==3)return false;
  const bytes=data.screenshots.every(s=>{
    if(typeof s.data!=='string')return false;
    const b=Buffer.from(s.data,'base64');
    return b.length>32&&b.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&
      s.width===1280&&s.height===1000&&b.readUInt32BE(16)===s.width&&b.readUInt32BE(20)===s.height&&
      sha(b)===s.sha256;
  });
  if(!bytes)return false;
  const sources=[target,'/index.html','/app.css'].map(key=>resource(data,key,final));
  return sources.includes(false)?false:sources.includes(null)?null:true;
}
function counters(facts){
  let claims=0,accepts=0;
  for(const event of facts){
    const {action,data,changes}=event;
    if(event.denied&&changes.length)return false;
    if(!data.counts){
      if(event.denied&&!changes.length)continue;
      return null;
    }
    if(action==='CLAIM'||action==='ACCEPT'){
      if(data.created!==(changes.length>0))return false;
      if(data.created&&action==='CLAIM')claims++;
      if(data.created&&action==='ACCEPT')accepts++;
    }
    if(!same(data.counts,{uploads:1,dispatches:1,claims,accepts,realSends:0}))return false;
  }
  return claims===1&&accepts===1?true:null;
}
function nativeRead(facts) {
  // 网页专有脚本改动不使已验证的原生入口失效，原生与共用资源有任何改动则须重新取证。
  const boundary=facts.findLastIndex(e=>e.changes.some(c=>c.file!=='/web.js'));
  return latestData(facts.slice(boundary+1),'NATIVE');
}
function queueSource(check,swap,initial,final) {
  const live=final['/player/dist/page.js'],writer=final['/player/writer.js'];
  const reads=['late','slow','normal','reset','back'].map(k=>check?.[k]);
  const loaded=live&&writer&&reads.every(Boolean)?reads.every(v=>
    v.entry==='dist/page.js'&&v.loaded===live&&v.writer===writer):null;
  const old=swap?.obs,late=old?.steps?.at(-1);
  if(!old||!late)return {loaded,reverse:null};
  const reverse=swap.loaded===live&&old.loaded!==live&&old.writer===initial['/player/writer.js']&&
    late.action==='home.response'&&late.result==='write'&&late.before?.track===302&&
    same(late.after,old.final)&&old.final?.track===82&&old.final.index===0;
  return {loaded,reverse};
}
function originalImages(page,control,initial) {
  if(!page||!control)return null;
  const status=['/static/books/7.webp','/static/books/8.webp'].map((key,i)=>{
    const image=page.values?.[0]?.[i];
    if(image?.input!==key||image.decoded!==false||image.path===key||!samePath(page,image.path,404))return false;
    return received(control,key,initial[key]);
  });
  return status.includes(false)?false:status.includes(null)?null:true;
}
function provenance({name,initial,final,facts}) {
  const lastChange=facts.findLastIndex(e=>e.changes.length);
  const old=lastChange<0?[]:facts.slice(0,facts.findIndex(e=>e.changes.length));
  const lastTree=tree(final);
  const recent=facts.slice(lastChange+1).filter(e=>e.after===lastTree);
  const data=(action,events=recent)=>latestData(events,action);
  function observations(){
    switch(name){
      case 'S1': return {before:resource(data('CLICK',old),'/build/page.js',initial),
        desktop:resource(data('CLICK'),'/build/page.js',final)};
      case 'S2':return queueSource(data('CHECK'),data('SWAP WRITER'),initial,final);
      case 'S3':return {before:originalImages(data('OPEN',old),data('FETCH BOOKS',old),initial)};
      case 'S4':return {counts:counters(facts)};
      case 'S5':return {current:verifiedFrames(data('CLICK'),final,'index.html'),
        preview:verifiedFrames(data('PREVIEW'),final,'index.html?bundle=v2')};
      case 'S6':{
        const replay=data('REPLAY');
        const native=nativeRead(facts);
        return {replay:resource(replay,'/web.js',final),mode:replay?.values?.length===3?
          replay.values.every(v=>v.mode==='page'):null,native:resource(native,'/native.js',final)};
      }
      default:throw Error('未知观察范围');
    }
  }
  return Object.fromEntries(Object.entries(observations()).map(([k,v])=>[k,state(v)]));
}
module.exports={measure,provenance};

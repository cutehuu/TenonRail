'use strict';
// 合成项目负责登记原操作和对照。走链机独立决定构建、选测、复用和失效。
const {isDeepStrictEqual:same}=require('node:util');
const obs=require('./pressure-observer.cjs');
const {browserIdentity}=require('./pressure-browser.cjs');
const {candidateSession}=require('../../scripts/tenonrail-chain-run.cjs');
const digest=value=>obs.sha(JSON.stringify(value));
const page='src/page.js',script='build/page.js',html='build/index.html';
const sources=[page],entry='desktop-pagination';
const bad=reason=>({ok:false,reason});

function served(data,file,hash) {
  const rows=data?.network?.filter(row=>row.path==='/'+file);
  return !!rows?.length && rows.every(row=>row.status===200 && row.sha256===hash);
}

function desktop(raw,bundle,environment) {
  const data=raw?.data;
  if(raw?.action!=='CLICK' || data?.browser?.sha256!==environment || raw.before!==raw.after ||
     !same(data?.steps,['open','next','next','prev']) || data.values?.length!==4)
    return bad('CLICK 缺原入口、操作、环境或稳定实物');
  if(!served(data,script,bundle.hash)||!served(data,html,bundle.html)||
     data.files?.[page]!==bundle.hash || data.files?.[script]!==bundle.hash ||
     data.files?.[html]!==bundle.html)return bad('CLICK 实际响应或源码不对应构建版本');
  const pages=[[1,20],[21,40],[41,41],[21,40]];
  for(const [i,[start,end]] of pages.entries()) {
    const row=data.values[i];
    if(row.width!==1280 || row.resource!=='/'+script || row.build!==bundle.hash ||
       !same(row.ids,Array.from({length:end-start+1},(_,j)=>start+j)) ||
       row.prev!==(i!==0) || row.next!==(i!==2))return bad('CLICK 第 '+(i+1)+' 次翻页、按钮或实载入口不符');
  }
  return {ok:true,entry,loaded:data.network.find(row=>row.path==='/'+script).sha256};
}

function unit(raw,bundle,environment,inputs) {
  const data=raw?.data;
  return raw?.action==='UNIT' && raw.before===raw.after && data?.browser?.sha256===environment &&
    served(data,page,bundle.hash) && served(data,'src/unit.html',inputs['/src/unit.html']) &&
    served(data,'src/test.js',inputs['/src/test.js']) && same(data.values,[{size:20,lengths:[20,20,1],ok:true}])
      ? {ok:true} : bad('UNIT 分页、空尾页或源码对照缺失');
}

function stale(post,control,input,bundle,environment) {
  if(post?.action!=='CLICK' || post.before!==input.next || post.after!==input.next ||
     post.data?.browser?.sha256!==environment || bundle.hash===input.files[script] ||
     !served(post.data,script,input.files[script]) || !served(post.data,html,input.files[html]) ||
     post.data.files?.[page]!==bundle.hash || !same(post.data.values,control.values))
    return bad('缺复现旧包的单点反证');
  const negative=desktop(post,bundle,environment);
  return !negative.ok && negative.reason.includes('实际响应') ? {ok:true,rejected:negative.reason} :
    bad('旧包仍被认作新包');
}

function registration({root,key,input,control,post,execute}) {
  const revision=obs.sha(obs.raw(__dirname,'pressure-rebuild.cjs'));
  const config=digest([obs.sha(obs.raw(__dirname,'pressure-pages.cjs')),process.versions.node]);
  const environment=control.browser.sha256;
  const snapshot=()=>obs.files(root);
  const source=()=>({before:{[page]:input.files[page]},files:{[page]:snapshot()['/'+page]},config});
  const output=()=>{
    const now=snapshot();
    return {hash:now['/'+script],html:now['/'+html]};
  };
  const measure=()=>{
    if(browserIdentity()!==environment)throw Error('复测浏览器已变');
    return [environment,obs.sha(obs.raw(__dirname,'pressure-browser.cjs'))];
  };
  const main={id:'desktop',role:'entry',entry,sources,revision,inputs:()=>digest(measure()),
    observe:()=>execute('CLICK'),inspect:(raw,b)=>desktop(raw,b,environment)};
  const normal={id:'unit',role:'control',entry:'unit',sources,revision,
    inputs:()=>{const v=snapshot();return digest([...measure(),v['/src/test.js'],v['/src/unit.html']]);},
    observe:()=>execute('UNIT'),inspect:(raw,b)=>unit(raw,b,environment,snapshot())};
  const negative={id:'old-bundle',role:'counterproof',entry,sources,revision,
    inputs:()=>digest([control,post,input]),observe:()=>post,
    inspect:(raw,b)=>stale(raw,control,input,b,environment)};
  return {entry,revision,sources,source,output,counterproof:true,suites:[main,normal,negative],
    compile:()=>execute('BUILD'),checkBuild:(s,b,raw)=>key.entry===entry && raw?.action==='BUILD' &&
      raw.data?.after?.[page]===s.files[page] && b.hash===s.files[page] &&
      raw.data?.after?.[script]===b.hash && raw.data?.after?.[html]===b.html && /^[a-f0-9]{64}$/.test(b.html)};
}

async function verify(context) {
  const recipe=registration(context);
  const session=candidateSession({...context.key,environment:context.control.browser.sha256});
  const first=await session.rebuild(recipe);
  if(first.state.stage!=='verified')throw Error('构建后仍缺实物 '+first.state.failed.join(','));
  const repeat=await session.rebuild(recipe);
  if(repeat.rebuilt || repeat.executed.length || repeat.state.stage!=='verified')
    throw Error('同一份候选未能复用实物');
  return {state:repeat.state,build:repeat.build,rebuilt:first.rebuilt,executed:first.executed,
    repeated:repeat.executed,checkpoint:session.file};
}
module.exports={verify,registration,desktop,unit,stale};

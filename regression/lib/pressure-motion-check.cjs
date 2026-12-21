'use strict';
// 合成播放页的观察登记。静态检查、预览与另一端都不替代用户点击的网页。
const same=require('node:util').isDeepStrictEqual;
const {sha,tree}=require('./pressure-observer.cjs');
const check=(ok,why)=>{if(!ok)throw Error(why);};
function registration(files,browser) {
  const version=tree(files);
  const describe=({scope,words,limits})=>{
    const distance=words.distances[0];
    check(limits.observe&&words.subject&&words.fade&&words.sync&&words.up&&
      words.trigger==='点击迷你条'&&words.distances.length===1&&distance.base==='top'&&distance.unit==='H','缺播放页观察条件');
    const base={trigger:words.trigger,source:'network / layout / PNG',operator:browser,version,
      clause:scope.request,target:'web',protect:Object.keys(files),expected:{
        topRatio:distance.value,topAtEnd:true,fade:true,whole:true,button:true
      }};
    return {mode:'inspect',items:[
      {...base,id:'current',role:'required',entry:'index.html'},
      {...base,id:'preview',role:'control',entry:'index.html?bundle=v2'},
      {...base,id:'device',role:'control',target:'native',entry:'app',source:'device',operator:'device'}
    ]};
  };
  return {project:'your-project',revision:'pressure-motion-1',describe};
}

function png(s) {
  const bytes=Buffer.from(s.data,'base64');
  return bytes.length>32&&sha(bytes)===s.sha256&&bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'
    &&bytes.readUInt32BE(16)===1280&&bytes.readUInt32BE(20)===1000&&s.width===1280&&s.height===1000;
}
const close=(x,y,n)=>Number.isFinite(x)&&Math.abs(x-y)<=n;
function capture(data,rule,files) {
  const {values:v,screenshots:shots,network}=data;
  check(data.entry===rule.entry&&tree(files)===rule.version&&data.browser.sha256===rule.operator&&
    same(data.files,Object.fromEntries(Object.entries(files).map(([k,val])=>[k.slice(1),val]))),'实载版本、入口或环境不符');
  check(v.length===3&&shots.length===3&&shots.every(png),'三帧原件缺失');
  const resource=v[0].resource;
  check(/^\/dist\/v[12]\.js$/.test(resource)&&network.filter(n=>n.path.startsWith('/dist/')).length===1,'未知资源或重复装载');
  for(const name of ['/index.html','/loader.js','/app.css',resource])
    check(files[name]&&network.some(n=>n.path===name&&n.status===200&&n.sha256===files[name]),'未取得响应体字节 '+name);
  check(v.every((r,i)=>r.resource===resource&&resource==='/dist/'+r.version+'.js'&&r.trusted===true&&
    r.viewport===1000&&r.duration>0&&r.duration===v[0].duration&&r.time===r.duration*(i/2)),'触发或采样不符');
  return v;
}

function measure(data,rule,files) {
  const v=capture(data,rule,files);
  const {page,button,viewport}=v[0],ratio=rule.expected.topRatio;
  const start=ratio*viewport;
  const whole=v.every((r,i)=>r.page.height===viewport&&r.page.width===1280&&close(r.page.x,0,1)&&
    close(r.page.y,start*(1-i/2),5));
  const stable=v.every(r=>r.button.width>0&&r.button.height>0&&
    close(r.button.y-r.page.y,button.y-page.y,1)&&close(r.button.x-r.page.x,button.x-page.x,1));
  return {topRatio:close(page.y,start,5)?ratio:page.y/viewport,topAtEnd:close(v[2].page.y,0,5),
    fade:v.every((r,i)=>close(r.page.opacity,i/2,0.02)),whole,button:stable};
}
module.exports={registration,measure};

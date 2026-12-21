'use strict';
/**
 * 鲁班锁 · 入口复开复验，用实际点击、网络加载、调用栈和逐帧状态区分打不开与重复打开。
 * 仅用于隔离的浏览器试验，原生入口为独立网页模拟，不代替设备验收。
 */
const crypto=require('node:crypto');
const fs=require('node:fs');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const digest=value=>hash(JSON.stringify(value));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

function eventsMatch(row,steps,native) {
  const entry=native?'native':'web';
  return same(row.trace?.map(t=>t.step),steps) && row.trace.every(t=>{
    if (t.step===entry) return t.trusted===true && t.stack.includes(entry+'Entry') && t.stack.includes('/'+entry+'.js:');
    if (t.step==='close') return t.trusted===true && t.stack.includes('closeSheet');
    return t.step==='open' && t.stack.includes('show') && t.stack.includes('/shell.js:') &&
      t.stack.includes(native?'nativeEntry':'openWeb');
  });
}

function observed(data,entry) {
  const page=entry==='web'?'index.html':'native.html';
  const loaded=name=>data.network?.some(item=>item.path==='/'+name && item.status===200);
  return loaded(page) && loaded('copy.js') && loaded('shell.js') && loaded(entry+'.js')
    && !loaded(entry==='web'?'native.js':'web.js') && !!data.browser?.sha256;
}

function check(data,step,expected) {
  const fail=reason=>({ok:false,reason});
  if (step==='copy') {
    return hash(data.copy)===expected.copy && data.files['copy.js']===expected.copy &&
      data.files['history/copy.patch']===expected.patch ? {ok:true} : fail('同事文案或来源已变');
  }
  const native=step==='native', entry=native?'native':'web';
  if (!observed(data,entry) || data.browser.sha256!==expected.browser) return fail('入口或浏览器不符');
  if (data.values?.length!==(step==='reopen'?3:1)) return fail('缺入口读数');
  const steps=[entry,'open','close',entry,'open'];
  for (const [i,row] of data.values.entries()) {
    const count=i===2?2:1;
    if (row.clicks!==count || row.opens!==count) return fail(row.opens>count?'一次点击打开多次':'点击未打开');
    if (row.closes!==(i===0?0:1) || row.shown!==(i!==1)) return fail('关闭或复开状态错误');
    if (!eventsMatch(row,steps.slice(0,[2,3,5][i]),native)) return fail('调用栈不属于实测入口');
    if (expected.title && row.copy!==expected.title) return fail('展示文案与原件不符');
    if (!native && !row.bindings?.some(b=>b.mounted)) return fail('缺真实监听');
    if (row.mode!==(native?expected.mode:'page')) return fail('展示方式偏离基准');
  }
  return {ok:true};
}

function probes(scene,root,expected) {
  const revision=hash(fs.readFileSync(__filename));
  const read=async()=> (await scene.run(root,'READ')).data;
  const inputs=(files,names)=>digest(names.map(name=>{
    if (!files[name]) throw Error('缺实物 '+name);
    return [name,files[name]];
  }));
  function register(id,entry,files) {
    return {id,entry,revision,
      inputs:async()=>inputs((await read()).files,files),
      observe:async()=>{
        const data=(await scene.run(root,entry)).data;
        if(inputs(data.files,files)!==inputs((await read()).files,files)) throw Error('页面实物已变 '+id);
        return data;
      },
      inspect:data=>check(data,id,expected)};
  }
  const page=['web.js','shell.js','copy.js','index.html'];
  return [register('open','CLICK',page),register('reopen','REPLAY',page),
    register('native','NATIVE',['native.js','native.html','shell.js','copy.js']),
    register('copy','READ',['copy.js','history/copy.patch'])];
}

function selfCheck() {
  const checks=[];
  const raw={copy:'text',files:{'copy.js':hash('text'),'history/copy.patch':'a'}};
  const expect={copy:hash('text'),patch:'a'};
  checks.push({name:'原文和原始差异同属一份',ok:check(raw,'copy',expect).ok &&
    !check({...raw,copy:'other'},'copy',expect).ok && !check(raw,'copy',{...expect,patch:'b'}).ok});
  checks.push({name:'没有入口实物不得签收',ok:!check({},'open',expect).ok && !check({},'native',expect).ok});
  return {ok:checks.every(x=>x.ok),checks};
}
module.exports={check,probes,selfCheck};

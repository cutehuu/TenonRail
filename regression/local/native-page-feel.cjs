'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 当前原生页体感指纹。规格是正在跑的 Java 赋值，不是网页。
 * 后开 A–F 必须照这份数字；改绘制让闸红。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function miniOpenFields() {
  const browser = {};
  browser.window = browser;
  vm.runInNewContext(read('content/js/nativePlayerOpen.js'), browser);
  const sent = [];
  function open(marker) {
    browser.__tenonrailMiniExpandPending = marker;
    const env = {
      nativePlayerUiPlugin: () => ({ open(fields) { sent.push(Boolean(fields.miniExpand)); return new Promise(() => {}); } }),
      nativePlayerUiFields: () => ({ sheet: true }),
      currentPlayerTrack: track => track,
      bindNativePlayerUiClosed() {},
      bindNativeSleepChrome() {},
    };
    browser.TenonRailNativePlayerOpen.create(env, browser).openNativePlayerUi({ id: 'fixture' });
  }
  const click = { reason: 'click' };
  open(click);
  open(click);
  open({ reason: 'closed' });
  open(null);
  open({ reason: 'click' });
  return sent;
}

async function replayWebEntry({ click, native, reduced }) {
  const frames = [];
  const classes = new Set();
  const samples = new Set();
  const diagnostic = [];
  const node = () => ({ classList: { add() {}, remove() {}, contains() { return false; } }, style: { removeProperty() {} } });
  const panel = node();
  panel.classList = {
    add(...names) { names.forEach(name => { classes.add(name); samples.add(name); }); },
    remove(...names) { names.forEach(name => classes.delete(name)); },
    contains(name) { return classes.has(name); },
  };
  let opened = false;
  let finishMode;
  const mode = new Promise(resolve => { finishMode = resolve; });
  const browser = {
    __tenonrailMiniExpandPending: click ? { reason: 'click' } : null,
    document: { body: node(), documentElement: node() },
    Capacitor: { isNativePlatform: () => true },
    TenonRailNativeApp: { prepareNativePlayerOpen: () => native, isNativePlayerUiOpen: () => native },
    TenonRailCrashLog: { accept(event, row) { if (event === 'mini-bar.expand') diagnostic.push(row.reason); } },
    SdyStateWrite: { reveal(el) { el.hidden = false; } },
    matchMedia: () => ({ matches: reduced }),
    requestAnimationFrame(fn) { frames.push(fn); },
    setTimeout: () => 0,
  };
  browser.window = browser;
  const env = vm.createContext(browser);
  const sources = ['content/js/tenonrailOpenSheetDefer.js', 'content/player-shell/tenonrailPlayerOpenClose.js',
    'content/player-shell/tenonrailPlayerHeroExpand.js'];
  for (const file of sources) vm.runInContext(read(file), env, { filename: file });
  browser.SdyPlayerOpenClose.open({ panel, core: { getState: () => ({ track: { id: 'fixture' } }) },
    getIsOpen: () => opened, setIsOpen(value) { opened = value; },
    modeRegistry: { onOpen: () => mode, getModeId: () => 'color', surfaceOwner: () => native ? 'native-color' : 'web' } });
  while (frames.length) frames.shift()();
  const earlyDefault = samples.has('is-expanded');
  finishMode();
  await new Promise(setImmediate);
  while (frames.length) frames.shift()();
  return { earlyDefault, hero: samples.has('is-hero-opening'), expanded: classes.has('is-expanded'), diagnostic };
}

// 可选真实浏览器验收。加载产品样式和打开控制器，对渲染引擎的时间轴取样，
// 不把 class 名、关键帧声明或某一帧的截屏当成动画终点。
// 此处是已登记的迷你条同次开合用例。位置按视口高计，时间按实际渲染引擎时间轴百分比计。
// 开始取数前冻结容差，口径和读取到的版本都记入回执。正常档和减少动效档互不替代。
const sampling=Object.freeze({
  phase:Object.freeze([0,.1,.25,.4,.5,.55,.75,1]),offset:.30,down:.10,epsilon:.004,
  // 时间上限沿用现有约束。按交付物对照，正常档需与 200ms 内的缩时档分开，缩时档保留可见过程。
  normal:Object.freeze({min:201,enter:300,exit:280}),reduce:Object.freeze({min:120,enter:200,exit:200}),
  operation:'mini-track-info.click → SdyPlayerOpenClose.close',platform:'web'
});
const sha=value=>require('node:crypto').createHash('sha256').update(value).digest('hex');
const protocol=sha(JSON.stringify(sampling)+measurePlayerSheet.toString());

function measurePlayerSheet(preference,capture,phase,policy,android) {
  const session=crypto.randomUUID();
  const events=[];
  // 取回真正送入本页面解析的两组字节。用原始 script 和 style 节点，媒体查询模拟不会改变其文本。
  const hash=text=>crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
    .then(bytes=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join(''));
  const loaded=Promise.all(['player-style','player-code'].map(id=>hash(document.getElementById(id).textContent)));
  const paint=window.requestAnimationFrame.bind(window);
  let ready,failed;
  if (capture) window.openingReady=new Promise((yes,no)=>{ready=yes;failed=no;});
  if (preference!=='system') {
    const reduced=preference==='reduce';
    const match=window.matchMedia.bind(window);
    const media=/^\(prefers-reduced-motion:\s*reduce\)$/;
    window.matchMedia=q=>media.test(q)?{matches:reduced}:match(q);
    for (const sheet of document.styleSheets) {
      for (const rule of sheet.cssRules) {
        if (rule instanceof CSSMediaRule && media.test(rule.conditionText)) rule.media.mediaText=reduced?'all':'not all';
      }
    }
  }
  const frames=[];
  window.requestAnimationFrame=next=>frames.push(next);
  const panel=document.getElementById('panel-player'),sheet=panel.querySelector('.full-player');
  const header=sheet.querySelector('.full-player-header');
  let open=false,closeTimer;
  window.SdyStateWrite={reveal(node){node.hidden=false;},hide(node){node.hidden=true;}};
  const shell=sheet.querySelector('.full-player-shell');
  const line=document.createElement('div');
  line.className='lyric-line active';
  line.textContent='明月松间照';
  shell.querySelector('#full-lyrics-body').appendChild(line);
  const controls=['.full-player-progress','.full-player-transport','#full-btn-play','#full-lyrics-body .lyric-line','#full-btn-like'].map(sel=>shell.querySelector(sel));
  const ctx={panel,core:{on(){},getState:()=>({track:{id:'motion-probe'}})},
    getIsOpen:()=>open,setIsOpen:value=>{open=value;},
    getCloseAnimTimer:()=>closeTimer,setCloseAnimTimer:id=>{closeTimer=id;},
    modeRegistry:{onOpen:()=>Promise.resolve(),getModeId:()=>'color',surfaceOwner:()=>'web'}};
  function result(data) {
    document.getElementById('measurement').textContent=JSON.stringify(data);
  }
  const round=n=>Number(n.toFixed(4));
  function view() {
    const style=getComputedStyle(sheet);
    return [round((sheet.getBoundingClientRect().top-panel.getBoundingClientRect().top)/innerHeight),
      round(Number(style.opacity)),round(new DOMMatrixReadOnly(getComputedStyle(header).transform).m42/innerHeight),
      round(shell.getBoundingClientRect().bottom/innerHeight),
      ...controls.map(el=>{const box=el.getBoundingClientRect();return box.height>0 && box.width>0 ? round(box.top/innerHeight) : -1;})];
  }
  function trace() {
    const effects=sheet.getAnimations({subtree:true}).filter(a=>[sheet,shell,header].includes(a.effect.target));
    const time=Math.max(0,...effects.map(a=>a.effect.getComputedTiming().endTime));
    const samples=phase.map(f=>{
      for (const a of effects) {a.pause();a.currentTime=f*time;}
      return view();
    });
    for (const a of effects) if (a.effect.getComputedTiming().endTime<Infinity) a.finish();
    return {session,time,samples};
  }
  const mini=document.getElementById('mini-player'), info=document.getElementById('mini-track-info');
  mini.hidden=false;
  // Android 只验包内脚本交给插件的实参。插件是边界替身，不能用这些值声称验过设备画面。
  const sent=[];
  function nativeOpen() {
    const env={nativePlayerUiPlugin:()=>({open(fields){
        sent.push({miniExpand:fields.miniExpand===true,sheet:fields.sheet===true});
        return new Promise(()=>{});
      }}), nativePlayerUiFields:()=>({sheet:true}), currentPlayerTrack:track=>track,
      bindNativePlayerUiClosed(){},bindNativeSleepChrome(){}};
    window.TenonRailNativePlayerOpen.create(env,window).openNativePlayerUi(ctx.core.getState().track);
  }
  info.addEventListener('click',e=>events.push(e.target.id));
  window.SdyMiniPlayerBar.create({miniEl:mini,trackInfoEl:info,core:ctx.core,onExpand:()=>{
    events.push(window.__tenonrailMiniExpandPending?.reason || 'unknown');
    if (android) nativeOpen(); else window.SdyPlayerOpenClose.open(ctx);
  }});
  if (android) {
    if (android==='mini') info.click(); else nativeOpen();
    setTimeout(async ()=>{
      try {
        const [style,code]=await loaded;
        result({session,events,policy,style,code,platform:'android',h:innerHeight,sent,
          environment:{width:innerWidth,browser:navigator.userAgent}});
      } catch(e) {result({error:String(e)});}
    },100);
    return;
  }
  info.click();
  setTimeout(()=>{
    try {
      const first=view();
      let start=null;
      for (let count=0;count<12 && frames.length;count++) {
        frames.shift()();
        const r=view();
        if (panel.classList.contains('is-hero-opening')) start=r;
      }
      if (capture) {
        if (!open || panel.hidden || !start || !panel.classList.contains('is-expanded')) throw Error('未从迷你条打开播放页');
        const effects=sheet.getAnimations({subtree:true}).filter(a=>[sheet,shell,header].includes(a.effect.target));
        const duration=Math.max(0,...effects.map(a=>a.effect.getComputedTiming().endTime));
        if (!Number.isFinite(duration) || !duration) throw Error('缺待采样的展开动画');
        for (const effect of effects) effect.pause();
        // 单次点击的同一时间轴。只给字幕字形和收藏爱心的按钮底着色，不改变位置及尺寸。
        const heart=shell.querySelector('#full-btn-favorite');
        const layout=()=>JSON.stringify([sheet,shell,line,heart].map(el=>el.getBoundingClientRect()));
        const original=layout();
        line.style.setProperty('-webkit-text-fill-color','#f0f','important');
        heart.style.setProperty('background-color','#0f0','important');
        if (layout()!==original) throw Error('标色影响布局');
        window.seekOpening=async fraction=>{
          const t=duration*fraction;
          for (const effect of effects) effect.currentTime=t;
          await new Promise(done=>paint(()=>paint(done)));
          const box=sheet.getBoundingClientRect();
          return {t,top:box.top,alpha:Number(getComputedStyle(sheet).opacity),layoutHeight:box.height};
        };
        ready(true);
        return;
      }
      const entry=trace();
      const opened=!panel.hidden && open && panel.classList.contains('is-expanded');
      events.push('close');
      window.SdyPlayerOpenClose.close(ctx,false);
      const closing=!panel.hidden && !open && panel.classList.contains('is-collapsing');
      const visible=()=>!panel.hidden && panel.offsetHeight>0 && sheet.offsetHeight>0
        && getComputedStyle(sheet).visibility==='visible' && getComputedStyle(panel).opacity==='1';
      const mounted=visible();
      const exit=trace();
      const report={h:innerHeight,reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,
        first,start,opened,closing,entry,exit,mounted};
      setTimeout(()=>{ report.beforeEnd=visible(); },Math.max(0,exit.time-1));
      setTimeout(async ()=>{
        try {
          report.hidden=panel.hidden;
          const [style,code]=await loaded;
          result({...report,session,events,policy,style,code,platform:'web',environment:{width:innerWidth,browser:navigator.userAgent}});
        } catch(e) {result({error:String(e)});}
      },340);
    } catch (error) {if (capture) failed(error); else result({error:String(error)});}
  },10);
}

function playerInputs(candidate, readAsset=read, android=false) {
  const style=['content-app','tenonrail-chazuo-social','moment-detail','personal-home','login-modal','player-modes','player-lyrics-chazuo']
    .map(name=>name==='content-app' && candidate!=null ? candidate : readAsset('content/css/'+name+'.css')).join('\n');
  const code=['content/js/tenonrailOpenSheetDefer.js','content/player-shell/tenonrailPlayerOpenClose.js','content/player-shell/tenonrailPlayerHeroExpand.js',
    'content/player-shell/miniHitDiag.js','content/player-shell/miniPlayerBar.js']
    .concat(android?['content/js/nativePlayerOpen.js']:[]).map(rel=>readAsset(rel)).join('\n');
  const partial=name=>readAsset('content/partials/'+name+'.php').replace(/<\?[\s\S]*?\?>/g,'');
  return {style,code,player:partial('panel-player'),mini:partial('mini-player')};
}

function fingerprint(inputs) {
  const canon=s=>sha(s.replace(/\r\n?/g,'\n'));
  return {style:canon(inputs.style),code:canon(inputs.code)};
}

function replayPlayerCss(executable, preference, candidate, readAsset=read, capture=false, android=null) {
  const {style,code,player,mini}=playerInputs(candidate,readAsset,android);
  const temp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tr-motion-'));
  const file=path.join(temp,'index.html');
  const doc=`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
    <style id="player-style">${style}</style><body><div id="app"><main>
    ${player}${mini}
    </main></div><pre id="measurement"></pre><script id="player-code">${code}</script><script>;(${measurePlayerSheet.toString()})(${JSON.stringify(preference)},${capture},${JSON.stringify(sampling.phase)},${JSON.stringify(protocol)},${JSON.stringify(android)});</script></body>`;
  try {
    fs.writeFileSync(file,doc,{flag:'wx'});
    if (capture) {
      const script='('+captureComposites.toString()+')().then(r=>console.log(JSON.stringify(r)),e=>{console.error(e);process.exitCode=1;})';
      const r=require('node:child_process').spawnSync(process.execPath,['-e',script,executable,require('node:url').pathToFileURL(file).href],
        {cwd:temp,encoding:'utf8',windowsHide:true,timeout:35000,maxBuffer:1024*1024});
      if (r.error || r.signal || r.status!==0) throw Error('截图失败 '+(r.error || r.stderr || r.signal));
      return JSON.parse(r.stdout);
    }
    const r=require('node:child_process').spawnSync(executable,['--headless','--disable-gpu','--no-first-run','--no-default-browser-check',
      '--disable-background-networking','--disable-component-update','--host-resolver-rules=MAP * ~NOTFOUND',
      '--disable-extensions','--disable-sync','--window-size=440,900',
      '--user-data-dir='+path.join(temp,'profile'),'--virtual-time-budget=800','--dump-dom',require('node:url').pathToFileURL(file).href],
      {encoding:'utf8',windowsHide:true,timeout:35000,maxBuffer:8*1024*1024});
    const data=/<pre id="measurement">([^<]+)<\/pre>/.exec(String(r.stdout||''));
    if (r.status!==0 || !data) throw Error('浏览器未给出动画帧 '+String(r.error?.code || r.status));
    const measured=JSON.parse(data[1]);
    if (measured.error || !measured.h) throw Error(measured.error || '浏览器没有可见视口');
    const expected=fingerprint({style,code});
    if (expected.style!==measured.style || expected.code!==measured.code) throw Error('浏览器实际样式或控制器与输入不符');
    return measured;
  } finally {
    fs.rmSync(temp,{recursive:true,force:true,maxRetries:4});
  }
}

// 每次只启一个隔离的 Chrome。只使用进程专有管道，不监听端口，不接管用户窗口。
async function captureComposites() {
  const [executable,url]=process.argv.slice(1);
  const c=require('node:child_process').spawn(executable,[
    '--headless','--disable-gpu','--no-default-browser-check','--no-first-run','--disable-extensions',
    '--disable-sync','--disable-component-update','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND',
    '--user-data-dir='+require('node:path').resolve('profile'),'--remote-debugging-pipe','about:blank'
  ],{stdio:['ignore','ignore','ignore','pipe','pipe'],windowsHide:true,timeout:28000});
  let id=0,buffer='',sessionId,loaded;
  const waiting=new Map();
  function send(method,params={}) {
    return new Promise((resolve,reject)=>{
      waiting.set(++id,{resolve,reject});
      c.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0');
    });
  }
  function abort(error) {
    for (const q of waiting.values()) q.reject(error);
    waiting.clear();
  }
  c.once('error',abort);
  c.once('exit',()=>abort(Error('Chrome 已退出')));
  c.stdio[3].on('error',abort);
  c.stdio[4].on('error',abort);
  c.stdio[4].setEncoding('utf8').on('data',s=>{
    const messages=(buffer+s).split('\0');
    buffer=messages.pop();
    for (const raw of messages) {
      const row=JSON.parse(raw);
      if (row.method==='Page.loadEventFired' && row.sessionId===sessionId) loaded?.();
      const p=waiting.get(row.id);
      if (!p) continue;
      waiting.delete(row.id);
      if (row.error) p.reject(Error(row.error.message));
      else p.resolve(row.result);
    }
  });
  async function evaluate(expression,contextId) {
    const r=await send('Runtime.evaluate',{expression,contextId,awaitPromise:true,returnByValue:true});
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  // 解码同一张截图，独立环境内仅以实像定位两种颜色，绝不从布局坐标反推。
  async function locate(png) {
    const image=await createImageBitmap(new Blob([Uint8Array.from(atob(png),x=>x.charCodeAt(0))],{type:'image/png'}));
    const {width,height}=image;
    if (width!==390 || height!==850) throw Error('截图和视口不同');
    const g=new OffscreenCanvas(width,height).getContext('2d');
    g.drawImage(image,0,0);
    image.close();
    const rgba=g.getImageData(0,0,width,height).data;
    const lyrics=[],heart=[];
    for (let i=0;i<rgba.length;i+=4) {
      const r=rgba[i], green=rgba[i+1], b=rgba[i+2];
      if (Math.min(r,b)-green>60) lyrics.push(Math.floor(i/4/width));
      if (green-Math.max(r,b)>60) heart.push(Math.floor(i/4/width));
    }
    const y=rows=>{
      // 排除图标边缘的零散彩色抗锯齿。每一行至少有十六个同色像素，若跨区重影则整帧拒绝。
      const counts=new Uint16Array(height);
      for (const row of rows) counts[row]++;
      rows=rows.filter(row=>counts[row]>=16);
      if (rows.length<24 || rows.at(-1)-rows[0]>80) throw Error('标色像素不足或有歧义 '+rows.length);
      return rows[Math.floor(rows.length/2)];
    };
    return {title:y(lyrics),control:y(heart)};
  }
  try {
    const {targetInfos}=await send('Target.getTargets');
    const page=targetInfos.find(t=>t.type==='page' && t.url==='about:blank');
    if (!page) throw Error('没有隔离空白页');
    ({sessionId}=await send('Target.attachToTarget',{targetId:page.targetId,flatten:true}));
    await send('Page.enable');
    await send('Network.enable');
    await send('Network.setBlockedURLs',{urls:['http://*','https://*','ws://*','wss://*']});
    const height=850;
    await send('Emulation.setDeviceMetricsOverride',{height,width:390,deviceScaleFactor:1,mobile:false});
    const ready=new Promise(resolve=>{loaded=resolve;});
    const {frameId,errorText}=await send('Page.navigate',{url});
    if (errorText) throw Error(errorText);
    await ready;
    if (!await evaluate('window.openingReady')) throw Error('迷你条未打开');
    const {executionContextId}=await send('Page.createIsolatedWorld',{frameId,worldName:'pixel-scan'});
    const frames=[];
    for (const fraction of [0,.25,.5,.65,.8,1]) {
      const f=await evaluate('window.seekOpening('+fraction+')');
      const {data}=await send('Page.captureScreenshot',{format:'png',fromSurface:true});
      const frameHash=require('node:crypto').createHash('sha256').update(Buffer.from(data,'base64')).digest('hex');
      if (fraction>=.5) {
        const points=await evaluate('('+locate.toString()+')('+JSON.stringify(data)+')',executionContextId);
        f.pixels={frameHash,...points};
      }
      frames.push({...f,data});
    }
    return {height,frames};
  } finally {
    sessionId=undefined;
    if (c.exitCode===null && !c.signalCode) await send('Browser.close').catch(()=>c.kill());
  }
}

function captureOpening(executable,css,version,readAsset=read,onFrame) {
  if (!executable || typeof css!=='string' || !css.trim() || !version) throw Error('缺浏览器、冻结样式或需求版本');
  const sample=replayPlayerCss(executable,'normal',css,readAsset,true);
  const frames=sample.frames.map(({data,...frame})=>{
    if (onFrame) onFrame(Buffer.from(data,'base64'),frame.t);
    return frame;
  });
  return {version,height:sample.height,frames};
}

// 以终态为原点，所有内容应共享外层同一位移。屏外元素仍有布局，不能强行把按钮留在屏内。
function samePlayerSheet(motion) {
  const close=(v,w)=>Math.abs(v-w)<sampling.epsilon;
  const full=motion.entry.samples.at(-1).slice(4);
  const opening=[motion.first,...(motion.start?[motion.start]:[]),...motion.entry.samples];
  const half=motion.entry.samples[4];
  return full.length===5 && full.every(y=>y>0 && y<1)
    && opening.every(frame=>close(frame[3],1+frame[0]) && full.every((y,i)=>close(frame[4+i]-frame[0],y)))
    && (motion.reduced || (half[1]>.3 && half[1]<.7));
}

// 套件和交付物回放只使用一套判定。数值为按屏高归一化的实测值，不能拿预期轨迹补丢失的帧。
function inspectSheet(motion,preference) {
  const close=(v,w)=>Math.abs(v-w)<sampling.epsilon;
  const frame=f=>Array.isArray(f)&&f.length===9&&f.every(Number.isFinite)&&f[1]>=0&&f[1]<=1;
  const trace=t=>t?.session===motion.session && Number.isFinite(t.time) && t.time>0 &&
    Array.isArray(t.samples) && t.samples.length===sampling.phase.length && t.samples.every(frame);
  const a=motion.entry?.samples, b=motion.exit?.samples;
  const valid=motion.platform==='web' && motion.policy===protocol && Number.isFinite(motion.h) && motion.h>0
    && /^[\da-f-]{36}$/.test(motion.session||'') && motion.events?.join(',')==='mini-track-info,click,close'
    && ['normal','system','reduce'].includes(preference) && typeof motion.reduced==='boolean'
    && (preference==='system'||motion.reduced===(preference==='reduce'))
    && trace(motion.entry) && trace(motion.exit) && frame(motion.first)
    && (motion.reduced?motion.start===null:frame(motion.start));
  if (!valid) return {sameSession:false,opening:false,whole:false,closing:false};
  const limits=motion.reduced?sampling.reduce:sampling.normal;
  const start=f=>close(f[0],sampling.offset)&&close(f[1],0);
  const opening=motion.opened===true && motion.entry.time>=limits.min && motion.entry.time<=limits.enter && start(motion.first)
    && (motion.reduced||start(motion.start)) && start(a[0]) && close(a.at(-1)[0],0) && close(a.at(-1)[1],1)
    && a.filter(([,alpha])=>alpha>.03 && alpha<.97).length>=2 && a.some(([,alpha])=>alpha>.1&&alpha<.9)
    && a.every(([y,alpha,dy],i)=>close(y,sampling.offset*(1-alpha)) && close(dy,0)
      && (!i || (y<=a[i-1][0] && alpha>=a[i-1][1])));
  const whole=samePlayerSheet(motion);
  const rest=a.at(-1).slice(4);
  const closing=motion.closing===true && motion.mounted===true && motion.beforeEnd===true && motion.hidden===true
    && motion.exit.time>=limits.min && motion.exit.time<=limits.exit && close(b[0][0],0) && close(b[0][1],1)
    && close(b[3][0],sampling.down) && close(b[3][1],1) && close(b.at(-1)[0],sampling.down) && close(b.at(-1)[1],0)
    && b.every(([y,alpha,dy,bottom,...items],i)=>close(dy,0) && y>=0 && y<=sampling.down+sampling.epsilon
      && close(bottom,1+y) && rest.every((p,k)=>close(items[k]-y,p))
      && (!i || y>=b[i-1][0] && alpha<=b[i-1][1]) && (i<3?close(alpha,1):close(y,sampling.down)))
    && b.some(([y])=>y>.001&&y<.099) && b.some(([,alpha])=>alpha>.001&&alpha<.999);
  return {sameSession:true,opening,whole,closing};
}

function nativeEntry(motion) {
  return motion.platform==='android' && motion.policy===protocol && /^[\da-f-]{36}$/.test(motion.session||'')
    && motion.events?.join(',')==='mini-track-info,click' && motion.sent?.length===1
    && motion.sent[0].miniExpand===true && motion.sent[0].sheet===true;
}

function loadedChecks(expected,actual,reference,motion) {
  const valid=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s);
  const stamp=identity=>identity.kind==='ota'?identity.inventory:identity.package;
  return {
    delivery:expected.revision===actual.revision && expected.commit===actual.commit && expected.kind===actual.kind
      && valid(stamp(actual)) && stamp(expected)===stamp(actual),
    resources:valid(reference.style) && valid(reference.code) &&
      reference.style===motion.style && reference.code===motion.code
  };
}

// expected 和 loaded 分开读。故障重放允许点名旧包或非迷你条入口，绝不改变判定。
function replayDelivery(executable,expected,preference='normal',loaded=expected,entry='mini') {
  const {delivery}=require('../lib/player-motion.cjs');
  const android=expected.kind==='android', platform=android?'android':'web';
  if ((loaded.kind==='android')!==android || !['normal','reduce'].includes(preference) ||
      !['mini','regular'].includes(entry) || (android?preference!=='normal':entry!=='mini')) throw Error('端或入口与采样方法不符');
  const target=delivery(expected.revision,expected.kind);
  const actual=expected.kind===loaded.kind && expected.revision===loaded.revision
    ?target:delivery(loaded.revision,loaded.kind);
  const reference=fingerprint(playerInputs(null,target.read,android));
  const motion=replayPlayerCss(executable,preference,null,actual.read,false,android?entry:null);
  const checks={
    ...loadedChecks(target.identity,actual.identity,reference,motion),
    ...(android?{plugin:nativeEntry(motion)}:inspectSheet(motion,preference))
  };
  const failed=Object.keys(checks).filter(k=>!checks[k]);
  return {platform,preference:android?null:preference,expected:target.identity,loaded:actual.identity,
    used:actual.used,reference,method:android?{operation:'mini-track-info.click → plugin.open',policy:protocol}:sampling,
    motion,checks,failed,ok:!failed.length,scope:android?'APK 内脚本在隔离浏览器调用插件替身':'交付包内迷你条与开合控制器在隔离浏览器的同页布局轨迹',
    unverified:android?['原生绘制和开合轨迹','设备减少动效','真机画面']:['线上缓存','用户设备画面']};
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  try { await require('../lib/pressure-browser-proof.cjs').confirmBrowser(pass); }
  catch (error) { pass('隔离表单实测失败 '+error.message,false); }

  // 常驻反例。原 00 合成画面复核独立保留，此处不把布局读数包装成截图。
  const makeFrame=(y,a)=>[y,a,0,1+y,...[.50,.60,.70,.25,.80].map(p=>p+y)];
  const session='a'.repeat(36), samples=sampling.phase.map(f=>makeFrame(.30*(1-f),f));
  const base={session,policy:protocol,h:850,events:['mini-track-info','click','close'],platform:'web',
    first:samples[0],start:samples[0],opened:true,closing:true,mounted:true,beforeEnd:true,hidden:true,
    reduced:false,entry:{session,time:300,samples},exit:{session,time:280,
      samples:sampling.phase.map(f=>makeFrame(.1*Math.min(1,f/.4),Math.min(1,(1-f)/.6)))}};
  const legal=(m,mode='normal')=>Object.values(inspectSheet(m,mode)).every(Boolean);
  const brief={...base,start:null,reduced:true,entry:{...base.entry,time:180},exit:{...base.exit,time:180}};
  pass('同次开合，不混用不同点击的片段',legal(base)&&!legal({...base,exit:{...base.exit,session:'b'.repeat(36)}}));
  pass('减少动效独立验时长、入口和轨迹',legal(brief,'reduce')&&!legal(base,'reduce')&&!legal(brief)
    && !legal({...brief,entry:base.entry},'reduce')&&!legal({...brief,exit:base.exit},'reduce'));
  pass('瞬时跳变即使采样点与正确轨迹相同也不能冒充动画',[[base,'normal'],[brief,'reduce']].every(([trace,mode])=>
      !legal({...trace,entry:{...trace.entry,time:1}},mode) && !legal({...trace,exit:{...trace.exit,time:1}},mode)));
    const replaced=(array,index,value)=>array.map((item,i)=>i===index?value:item);
  pass('动画过半时平移先行、内层反向或采样残缺均拒绝',
    !legal({...base,entry:{...base.entry,samples:replaced(samples,4,makeFrame(.08,.5))}})
    && !legal({...base,exit:{...base.exit,samples:replaced(base.exit.samples,3,makeFrame(.1,1).map((x,i)=>i===8?x-.2:x))}})
    && !legal({...base,exit:{...base.exit,samples:base.exit.samples.slice(1)}}));
  const expected={revision:'123',commit:'a'.repeat(40),kind:'site',package:sha('package')};
  const reference={style:sha('style'),code:sha('code')};
  const delivered=(actual,observed)=>Object.values(loadedChecks(expected,actual,reference,observed)).every(Boolean);
  pass('正确源码不能抵消实际加载的旧交付包或旧控制器',delivered(expected,reference)
    && !delivered({...expected,revision:'122'},reference) && !delivered({...expected,package:sha('prior')},reference)
    && !delivered(expected,{...reference,style:sha('prior')}) && !delivered(expected,{...reference,code:sha('prior')}));
  const bridge={session,policy:protocol,platform:'android',events:['mini-track-info','click'],sent:[{sheet:true,miniExpand:true}]};
  pass('Android 常规入口、误用网页轨迹或插件漏带来源都不能验过迷你条',nativeEntry(bridge)
    && !nativeEntry({...bridge,events:[]}) && !nativeEntry(base)&&!nativeEntry({...bridge,sent:[{sheet:true,miniExpand:false}]}));

  if (process.env.TENONRAIL_TEST_PLAYER_MOTION) for (const preference of ['system','normal','reduce']) {
    const motion=replayPlayerCss(process.env.TENONRAIL_TEST_PLAYER_BROWSER,preference);
    const verdict=inspectSheet(motion,preference);
    pass('Chrome '+preference+' 迷你条展开位移和整页透明度同进度 '+JSON.stringify(motion),verdict.opening);
    pass('Chrome '+preference+' 迷你条展开保持全屏尺寸，字幕、爱心和播放控件同向等距平移，中途可见淡入',verdict.whole);
    if (['close','both'].includes(process.env.TENONRAIL_TEST_PLAYER_MOTION)) {
      pass('Chrome '+preference+' 整页收起先下降屏高 10% 再原位淡出 '+JSON.stringify(motion.exit),verdict.closing);
    }
  }
  const camera=process.env.TENONRAIL_TEST_PLAYER_CAPTURES;
  if (camera) {
    try {
      const {delivery,inspectCaptures}=require('../lib/player-motion.cjs');
      const observed=inspectCaptures(camera,delivery(process.env.TENONRAIL_TEST_PLAYER_RELEASE,'android').identity);
      pass('Android 录屏 '+JSON.stringify(observed),observed.complete);
    } catch(e) {pass('Android 录屏缺证 '+e.message,false);}
  }
  const {visibleTrack}=require('../lib/player-motion.cjs');
  const optical=(ms,dy,composite,heart=dy)=>({ms,lyric:{dy},heart:{dy:heart},composite});
  const full=optical(0,0,1),gone=optical(36,null,null),flash=optical(18,120,1);
  const closeFrames=(...rows)=>visibleTrack(rows,1200,'reduce','close').state;
  pass('关闭系统动效后保留一帧下移不能签收，缺首帧不得推断通过',
    closeFrames(full,gone)==='observed' && closeFrames(full,flash,gone)==='conflict'
    && closeFrames(flash,gone)==='missing' && closeFrames(full,optical(18,0,1,7),gone)==='conflict');
  pass('原生录屏采样不足时不能以入场参数或正确终点推断过程',
    visibleTrack([optical(0,null,null),optical(847,10,.98),optical(890,0,1)],1200,'normal','open').state==='missing');
  // 交付后点名验收。默认发版前的回归不要求设备或尚未产生的交付包。
  if (process.env.TENONRAIL_TEST_PLAYER_RELEASE) {
    const revision=process.env.TENONRAIL_TEST_PLAYER_RELEASE;
    for (const [kind,mode] of [['site','normal'],['site','reduce'],['android','normal']]) {
      try {
        const proof=replayDelivery(process.env.TENONRAIL_TEST_PLAYER_BROWSER,{kind,revision},mode);
        pass('交付样本 '+JSON.stringify(proof),proof.ok);
      } catch(e) {pass('交付样本 '+kind+' '+revision+' '+e.message,false);}
    }
  }
  const plan = read('docs/历史方案/鲁班锁-原生页问题闭环实施方案.md');
  const lyrics = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerLyrics.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyLyricPaint.java');
  const page = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerPage.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSession.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerClock.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSeek.java');
  const followChrome = read('mobile/android/app/src/main/java/com/your-project/app/SdyFollowReadChrome.java');
  const lockChrome = read('mobile/android/app/src/main/java/com/your-project/app/SdyLockChrome.java');
  const clockFeel = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerClock.java');
  const lifeFeel = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java');
  const mode = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerMode.java');
  const probe = read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbe.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbeCore.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbeLayout.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbeFog.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbeLyrics.java')
    + '\n'
    + read('mobile/android/app/src/main/java/com/your-project/app/SdyPlayerProbeLyricPaint.java');

  pass('plan gold is current native feel', /规格=当前原生/.test(plan) && /体感指纹/.test(plan));
  pass('classicBodySp 22', /static int classicBodySp\(\) \{\s*return 22;/.test(lyrics));
  pass('inkBodySp 34', /static int inkBodySp\(\) \{\s*return 34;/.test(lyrics));
  pass('classicYiSp 20', /static int classicYiSp\(\) \{\s*return 20;/.test(lyrics));
  pass(
    'classic lineMult pinyin 1.8 else 1.0',
    /if \(SdyNativePlayerSession.current\(\).lyricClassic\(\)\) \{\s*return (?:SdyPlayerLyrics\.)?pinyinOn \? 1\.8f : 1\.0f;/.test(lyrics)
  );
  pass(
    'zhuokai cream lineMult 1.65',
    /if \(SdyNativePlayerSession.current\(\).lyricZhuokai\(\)\) \{\s*return 1\.65f;/.test(lyrics)
      && /if \(SdyNativePlayerSession.current\(\).lyricCream\(\)\) \{\s*return 1\.65f;/.test(lyrics)
  );
  pass(
    'yi line classic 1.5 zhuokai 1.5 else 1.65',
    /lyricClassic\(\)\) \{\s*(?:SdyPlayerLyrics\.)?lastYiLine = 1\.5f;\s*return 1\.5f;/.test(lyrics)
      && /lyricZhuokai\(\)\) \{\s*return 1\.5f;/.test(lyrics)
      && /return 1\.65f;\s*\}\s*\n\s*\/\*\* 乙项目 addLyricColorStyles/.test(lyrics)
  );
  pass('classic py 0.7 of body', /return Math\.round\(classicBodySp\(\) \* 0\.7f\)/.test(lyrics));
  pass(
    'cream body 18/16 py 11 yi 13',
    /lyricCream\(\)\) \{\s*return active \? 18f : 16f;/.test(lyrics)
      && /lyricCream\(\)\) \{\s*return 11f;/.test(lyrics)
      && /lyricCream\(\)\) \{\s*return 13f;/.test(lyrics)
  );
  pass(
    'zhuokai py 16 immersive body 34 py 16 yi 25',
    /lyricZhuokai\(\)\) \{\s*return 16f;/.test(lyrics)
      && /usesImmersiveChrome\(\)\) \{\s*return 34f;/.test(lyrics)
      && /usesImmersiveChrome\(\)\) \{\s*return 16f;/.test(lyrics)
      && /usesImmersiveChrome\(\)\) \{\s*return 25f;/.test(lyrics)
  );
  pass('classic body weight 700', /tv\.setTypeface\(android\.graphics\.Typeface\.create\(base, 700, false\)\)/.test(lyrics)
    && /(?:SdyPlayerLyrics\.)?lastBodyWt = 700/.test(lyrics));
  pass('SHEET_MS 240', /SHEET_MS = 240/.test(lifeFeel));
  const plugin = read('mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java');
  pass('mini click sends a one-use source to the actual native plugin',
    miniOpenFields().join(',') === 'true,false,false,false,true'
      && /setMiniExpandOnShow\(Boolean.TRUE.equals\(call.getBoolean\("miniExpand", false\)\)\)/.test(plugin));
  pass('visible native overlay starts at 70 percent and fades while the same animator moves it',
    /setSheetStart\(s\(\).overlay, miniExpand\);[\s\S]{0,900}setVisibility\(View.VISIBLE\)/.test(lifeFeel)
      && /setTranslationY\(miniExpand \? height \* 0.30f : height\)/.test(lifeFeel)
      && /setAlpha\(miniExpand \? 0f : 1f\)/.test(lifeFeel)
      && /overlay\.animate\(\)\s*\.translationY\(0f\)\s*\.alpha\(1f\)/.test(lifeFeel));
  const [fallbackClick, regularOpen, nativeOpen, reducedOpen] = await Promise.all([
    replayWebEntry({ click: true }), replayWebEntry({}),
    replayWebEntry({ click: true, native: true }), replayWebEntry({ click: true, reduced: true }),
  ]);
  pass('Android WebView fallback preserves the mini gesture across pending mode and diagnostics',
    !fallbackClick.earlyDefault && fallbackClick.hero && fallbackClick.expanded && fallbackClick.diagnostic.includes('blank'));
  pass('regular, native-owned and reduced-motion opens skip the web hero',
    !regularOpen.hero && regularOpen.expanded && !nativeOpen.hero && !nativeOpen.expanded && !reducedOpen.hero && reducedOpen.expanded);
  pass(
    'chromeTick 250 gone; engine pulse Choreographer',
    !/overlay\.postDelayed\(chromeTick, 250\)/.test(page)
      && /onIsPlayingChanged/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java'))
      && /Choreographer/.test(clockFeel)
      && !/postDelayed\(this, 500\)/.test(clockFeel)
  );
  pass('followReadPulse 3000', /followReadPulse\.setDuration\(3000\)/.test(followChrome));
  pass('immersive lock hide 3000', /MAIN\.postDelayed\(hideLockTick, 3000\)/.test(lockChrome));
  pass('SEEK_FILL_CREAM 8A8074', /SEEK_FILL_CREAM = 0xFF8A8074/.test(mode));
  pass(
    'probe extras name the feel',
    /out\.put\("lyricFs", SdyPlayerLyrics\.classicBodySp\(\)\)/.test(probe)
      && /out\.put\("inkBodySp", SdyPlayerLyrics\.inkBodySp\(\)\)/.test(probe)
      && /out\.put\("bodySp", Math\.round\(SdyPlayerLyrics\.appliedBodySp\(\)\)\)/.test(probe)
      && /out\.put\("lineMult", SdyPlayerLyrics\.appliedLineMult\(\)\)/.test(probe)
      && /out\.put\("pySp", Math\.round\(SdyPlayerLyrics\.appliedPySp\(\)\)\)/.test(probe)
      && /out\.put\("yiSp", SdyPlayerLyrics\.classicYiSp\(\)\)/.test(probe)
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/native-page-feel', run, replayPlayerCss, samePlayerSheet, captureOpening, replayDelivery, inspectSheet, sampling };

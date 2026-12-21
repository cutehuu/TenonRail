'use strict';

// 仅供受信任的合成用例调用。files、steps（尤其是 read）来自固定用例，不能透传模型输入。
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const mime = new Map(Object.entries({
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.mjs':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8',
  '.json':'application/json; charset=utf-8', '.png':'image/png', '.webp':'image/webp',
  '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.svg':'image/svg+xml', '.gif':'image/gif'
}));

function staticPath(name) {
  return typeof name === 'string' && name.length <= 240 &&
    name.split('/').every(part => /^[a-z0-9][a-z0-9_.-]*$/i.test(part) &&
      !/\.$|^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part)) &&
    !/(?:^|[/.\-_])(?:private|secrets?|credentials?|tokens?|password|registry|env|config|package)(?:[/.\-_]|$)/i.test(name)
    && mime.has(path.extname(name));
}

function localDir(value) {
  if (typeof value!=='string' || !path.isAbsolute(value) || /^[\\/]{2}/.test(value) ||
      (process.platform==='win32' && !/^[a-z]:[\\/][^:]*$/i.test(value)))
    throw Error('夹具和浏览器目录必须是本地绝对路径');
  const dir=path.resolve(value);
  if (dir===path.parse(dir).root) throw Error('不可使用卷根');
  return dir;
}

// 仅在启动前读固定文件，HTTP 请求没有从磁盘取文件的能力。
function snapshot(root,files,parent) {
  const dir = localDir(root);
  const rel = path.relative(parent,dir);
  if (!rel || ((rel.startsWith('..') || path.isAbsolute(rel)) && !/[\\/]\.tmp[\\/].+/.test(dir)))
    throw Error('浏览器仅接受独立临时夹具目录');
  if (!Array.isArray(files) || !files.length || files.length>128) throw Error('缺合成资源清单或清单过大');
  if (fs.lstatSync(dir).isSymbolicLink() || !fs.statSync(dir).isDirectory() ||
      path.relative(dir,fs.realpathSync.native(dir))) throw Error('合成根目录含链接');
  const assets = new Map();
  let total = 0;
  for (const name of files) {
    if (!staticPath(name) || assets.has('/'+name)) throw Error('合成资源路径非法或重复');
    let file = dir;
    for (const part of name.split('/')) {
      file = path.join(file,part);
      if (fs.lstatSync(file).isSymbolicLink()) throw Error('合成资源禁止链接');
    }
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.nlink!==1 || path.relative(file,fs.realpathSync.native(file)) ||
        (total+=stat.size)>16*1024*1024) throw Error('合成资源非独立普通文件或体积超限');
    const fd = fs.openSync(file,fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    try {
      const current=fs.fstatSync(fd);
      if (current.dev!==stat.dev || current.ino!==stat.ino || current.size!==stat.size ||
          current.nlink!==1 || !current.isFile()) throw Error('读取时合成资源已变化');
      const data = fs.readFileSync(fd);
      if (data.length!==stat.size) throw Error('读取时合成资源长度已变化');
      assets.set('/'+name,{data,type:mime.get(path.extname(name))});
    } finally { fs.closeSync(fd); }
  }
  return assets;
}

async function localSite(assets,network) {
  const key = crypto.randomUUID();
  const server = http.createServer((req,res)=>{
    const target = req.url.startsWith('http://'+address+'/') ? req.url.slice(7+address.length) : req.url;
    if (req.headers.host!==address ||
        req.headers['x-fixture-id']!==key || !['GET','HEAD'].includes(req.method) ||
        !/^\/(?!\/)/.test(target)) {
      res.writeHead(403,{Connection:'close'}).end();
      return;
    }
    const name=target.split('?')[0];
    const asset=assets.get(name);
    const status=asset ? 200 : 404;
    // 用响应体字节区分同一路径的旧包与新包，页面自己的版本标记不能独立作证。
    const sha256=asset && req.method==='GET' ? crypto.createHash('sha256').update(asset.data).digest('hex') : undefined;
    network.push({path:name,status,...(sha256?{sha256}:{})});
    res.writeHead(status,{
      'Content-Type':asset?.type || 'text/plain', 'Cache-Control':'no-store',
      'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"sandbox allow-forms allow-scripts allow-same-origin; default-src 'self'; base-uri 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src 'none'; object-src 'none'; worker-src 'none'; form-action 'self'"
    });
    res.end(req.method==='HEAD' ? undefined : asset?.data || 'Not found');
  });
  for (const event of ['connect','upgrade']) server.on(event,(_,socket)=>socket.destroy());
  await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(0,'127.0.0.1',resolve);
  });
  const address='127.0.0.1:'+server.address().port;
  return {key,address,origin:'http://'+address,close:()=>new Promise(resolve=>{
    server.close(resolve);
    server.closeAllConnections();
  })};
}

function browserPath() {
  const names = process.platform==='win32' ?
    ['C:/Program Files','C:/Program Files (x86)'].flatMap(base=>
      [base+'/Google/Chrome/Application/chrome.exe',base+'/Microsoft/Edge/Application/msedge.exe']) :
    ['/usr/bin/chromium','/usr/bin/google-chrome','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  const found=names.find(file=>fs.existsSync(file));
  if (!found) throw Error('未找到系统 Chromium，缺少页面取证');
  return found;
}

// 与 native-page-feel 相同，专用 CDP 管道和全新用户目录。非夹具目的地只能到本机拒绝代理。
function launch(exe,dir,site,result) {
  // 保留系统目录解析，否则系统输入法会把常驻后台放入待删除的测试目录。浏览器只向独立 profile 写入。
  const env = {HOME:dir,TEMP:dir,TMP:dir,TMPDIR:dir};
  for (const name of ['USERPROFILE','LOCALAPPDATA','APPDATA','SystemRoot','WINDIR','SYSTEMDRIVE','ProgramFiles','ProgramFiles(x86)','ProgramData']) if (process.env[name]) env[name]=process.env[name];
  const child=spawn(exe,[
    '--headless','--disable-gpu','--no-default-browser-check','--no-first-run','--disable-extensions',
    '--disable-sync','--disable-default-apps','--disable-save-password-bubble','--password-store=basic','--disable-features=AutofillServerCommunication','--disable-component-update','--disable-background-networking','--disable-quic',
    '--disable-domain-reliability','--disable-breakpad','--disable-crash-reporter',
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    '--proxy-server='+site.origin,'--proxy-bypass-list=<-loopback>;'+site.address,
    '--user-data-dir='+path.join(dir,'profile'),'--remote-debugging-pipe','about:blank'
  ],{cwd:dir,env,stdio:['ignore','ignore','pipe','pipe','pipe'],windowsHide:true});
  const pending=new Map(), active=new Set();
  let serial=0,sessionId,buffer='',fatal,notify;
  function fail(error) {
    fatal ||= error;
    for (const item of pending.values()) item.reject(fatal);
    pending.clear();
    notify?.();
  }
  let lastMethod='',diagnostic='';
  child.stderr.on('data',chunk=>{diagnostic=(diagnostic+String(chunk)).slice(-1024);});
  const closed=new Promise(resolve=>child.once('close',code=>{ fail(Error('合成浏览器已关闭 '+code+' '+diagnostic)); resolve(); }));
  const timeout=setTimeout(()=>{fail(Error('合成页面取证超时 '+lastMethod+' '+JSON.stringify([serial,active.size,pending.size,result.network])+' '+diagnostic)); child.kill();},35000);
  function send(method,params={}) {
    if (fatal) return Promise.reject(fatal);
    return new Promise((resolve,reject)=>{
      lastMethod=method;
      const id=++serial;
      pending.set(id,{resolve,reject});
      child.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0');
    });
  }
  async function intercept({requestId,request}) {
    const url=new URL(request.url);
    if (url.origin!==site.origin || url.username || url.password || !['GET','HEAD'].includes(request.method)) {
      await send('Fetch.failRequest',{requestId,errorReason:'BlockedByClient'});
      throw Error('合成页面尝试访问非授权资源');
    }
    const headers=Object.entries(request.headers)
      .filter(([name])=>name.toLowerCase()!=='x-fixture-id').map(([name,value])=>({name,value}));
    headers.push({name:'X-Fixture-Id',value:site.key});
    await send('Fetch.continueRequest',{requestId,headers});
  }
  function receive(row) {
    if (row.id) {
      const item=pending.get(row.id);
      pending.delete(row.id);
      if (row.error) item?.reject(Error(row.error.message));
      else item?.resolve(row.result);
      return;
    }
    if (!sessionId || row.sessionId!==sessionId) return;
    const p=row.params;
    switch(row.method) {
      case 'Fetch.requestPaused': intercept(p).catch(fail); break;
      case 'Network.requestWillBeSent': active.add(p.requestId); notify?.(); break;
      case 'Network.loadingFinished': case 'Network.loadingFailed': active.delete(p.requestId); notify?.(); break;
      case 'Runtime.consoleAPICalled':
        result.console.push(p.type+': '+p.args.map(a=>a.value ?? a.description ?? a.type).join(' '));
        break;
      case 'Runtime.exceptionThrown':
        result.console.push('exception: '+(p.exceptionDetails.exception?.description || p.exceptionDetails.text));
        break;
      case 'Page.javascriptDialogOpening': fail(Error('合成页面意外弹出对话框')); break;
    }
  }
  child.on('error',fail);
  child.stdio[3].on('error',fail);
  child.stdio[4].on('error',fail).setEncoding('utf8').on('data',data=>{
    const lines=(buffer+data).split('\0');
    buffer=lines.pop();
    try { for (const line of lines) if (line) receive(JSON.parse(line)); }
    catch (error) { fail(error); }
  });
  async function open(url,width,height) {
    const {product,revision,protocolVersion,jsVersion}=await send('Browser.getVersion');
    result.browser={product,revision,protocolVersion,jsVersion,
      sha256:crypto.createHash('sha256').update(fs.readFileSync(exe)).digest('hex')};
    const {targetInfos}=await send('Target.getTargets');
    const page=targetInfos.find(t=>t.type==='page' && t.url==='about:blank');
    if (!page) throw Error('没有隔离空白页');
    ({sessionId}=await send('Target.attachToTarget',{targetId:page.targetId,flatten:true}));
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Network.enable');
    await send('Network.setCacheDisabled',{cacheDisabled:true});
    await send('Network.setBypassServiceWorker',{bypass:true});
    await send('Network.setBlockedURLs',{urls:['ws://*','wss://*','ftp://*','file://*']});
    await send('Fetch.enable',{patterns:[{urlPattern:'*',requestStage:'Request'}]});
    await send('Emulation.setDeviceMetricsOverride',{height,width,deviceScaleFactor:1,mobile:false});
    const {errorText}=await send('Page.navigate',{url});
    if (errorText) throw Error(errorText);
  }
  async function idle() {
    if (fatal) throw fatal;
    await new Promise((resolve,reject)=>{
      let quiet;
      function finish(error) {
        notify=undefined;
        if (error) reject(error); else resolve();
      }
      notify=()=>{
        clearTimeout(quiet);
        if (fatal) finish(fatal);
        else if (!active.size) quiet=setTimeout(finish,45);
      };
      notify();
    });
  }
  async function close() {
    clearTimeout(timeout);
    const force=setTimeout(()=>child.kill(),2000);
    try {
      sessionId=undefined;
      if (child.exitCode===null && !child.signalCode) await send('Browser.close').catch(()=>child.kill());
      await closed;
    } finally { clearTimeout(force); }
  }
  return {send,open,idle,close};
}

// 这两个函数以原样传入隔离页。等待实际页面或节点出现，跨导航时只重做无副作用的就绪检查。
async function pageReady(origin,selector) {
  if (location.origin!==origin) return false;
  if (document.readyState!=='complete') await new Promise(resolve=>addEventListener('load',resolve,{once:true}));
  if (selector && !document.querySelector(selector)) await new Promise((resolve,reject)=>{
    const observer=new MutationObserver(()=>{
      if (document.querySelector(selector)) {
        observer.disconnect();
        clearTimeout(deadline);
        resolve();
      }
    });
    const deadline=setTimeout(()=>{observer.disconnect();reject(Error('未找到元素 '+selector));},5000);
    observer.observe(document,{subtree:true,attributes:true,childList:true});
  });
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
  return true;
}

function hitPoint(selector,editing) {
  const el=document.querySelector(selector);
  if (!el || el.matches(':disabled') || (editing && (el.readOnly || !el.matches('input:not([type=file]),textarea,[contenteditable=true]'))))
    throw Error('目标不可操作 '+selector);
  el.scrollIntoView({block:'center',inline:'center',behavior:'instant'});
  const r=el.getBoundingClientRect();
  const x=(Math.max(0,r.left)+Math.min(innerWidth,r.right))/2;
  const y=(Math.max(0,r.top)+Math.min(innerHeight,r.bottom))/2;
  if (!r.width || !r.height || !el.contains(document.elementFromPoint(x,y))) throw Error('目标未显示或被遮挡 '+selector);
  return {x,y};
}

async function interact(browser,site,steps,result) {
  const {send,idle}=browser;
  async function evaluate(expression) {
    const reply=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if (reply.exceptionDetails) throw Error(reply.exceptionDetails.exception?.description || reply.exceptionDetails.text);
    if (!Object.hasOwn(reply.result,'value')) throw Error('页面读取未返回 JSON 值');
    return reply.result.value;
  }
  const invoke=(fn,...args)=>evaluate('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  async function ready(selector) {
    for (let change=0;change<5;change++) {
      await idle();
      try {
        if (await invoke(pageReady,site.origin,selector)) return;
      } catch(error) {
        if (!/context.*destroyed|cannot find context|navigated or closed/i.test(error.message)) throw error;
      }
    }
    throw Error('合成页面跳转未稳定');
  }
  async function click(selector,editing) {
    const point=await invoke(hitPoint,selector,editing);
    await send('Input.dispatchMouseEvent',{...point,type:'mouseMoved'});
    await send('Input.dispatchMouseEvent',{...point,type:'mousePressed',button:'left',buttons:1,clickCount:1});
    await send('Input.dispatchMouseEvent',{...point,type:'mouseReleased',button:'left',buttons:0,clickCount:1});
  }
  async function fill(selector,text) {
    await click(selector,true);
    if (!await evaluate('document.activeElement===document.querySelector('+JSON.stringify(selector)+')'))
      throw Error('输入框未获焦点');
    await send('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'a',code:'KeyA',modifiers:2,windowsVirtualKeyCode:65,commands:['selectAll']});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'a',code:'KeyA',modifiers:2,windowsVirtualKeyCode:65});
    if (text) await send('Input.insertText',{text});
    else for (const type of ['rawKeyDown','keyUp']) {
      await send('Input.dispatchKeyEvent',{type,key:'Backspace',code:'Backspace',windowsVirtualKeyCode:8});
    }
  }
  async function capture() {
    const {data}=await send('Page.captureScreenshot',{format:'png',fromSurface:true});
    const png=Buffer.from(data,'base64');
    if (png.length<24 || png.readUInt32BE(0)!==0x89504e47) throw Error('截图不是 PNG');
    result.screenshots.push({sha256:crypto.createHash('sha256').update(png).digest('hex'),
      width:png.readUInt32BE(16),height:png.readUInt32BE(20),data});
  }
  await ready();
  for (const step of steps) {
    if (step.click) await click(step.click,false);
    if (step.fill) await fill(step.fill,step.text);
    if (step.read) {
      const source=step.read.trim().replace(/;\s*$/,'');
      result.values.push(await evaluate('(async()=>('+source+'\n))()'));
    }
    await ready(step.waitFor);
    if (step.screenshot) await capture();
  }
}

async function browse(root,{entry='index.html',width=700,height=1000,files,steps=[]}={}) {
  if (![width,height].every(x=>Number.isInteger(x) && x>0 && x<=2400) ||
      typeof entry!=='string' || entry.length>1024 || !Array.isArray(steps) || steps.length>64)
    throw Error('合成页面规格非法');
  for (const step of steps) {
    const ops=['click','fill','read','waitFor'].filter(k=>Object.hasOwn(step,k));
    if (ops.length>1 || (!ops.length && !step.screenshot) ||
        ops.some(k=>typeof step[k]!=='string'||!step[k].trim()) ||
        ('fill' in step && typeof step.text!=='string') || ('screenshot' in step && typeof step.screenshot!=='boolean'))
      throw Error('合成浏览器步骤非法');
  }
  const temp=localDir(os.tmpdir());
  const parent=localDir(fs.realpathSync.native(temp));
  if (path.relative(temp,parent) || fs.lstatSync(parent).isSymbolicLink())
    throw Error('浏览器临时根目录含链接');
  const assets=snapshot(root,files,parent);
  const page=entry.split(/[?#]/)[0];
  if (!assets.has('/'+page) || !page.endsWith('.html')) throw Error('入口不在合成页面清单中');
  const exe=browserPath();
  const dir=fs.mkdtempSync(path.join(parent,'tr-pressure-'));
  const result={values:[],network:[],console:[],screenshots:[]};
  try {
    const site=await localSite(assets,result.network);
    try {
      const browser=launch(exe,dir,site,result);
      try {
        await browser.open(site.origin+'/'+entry,width,height);
        await interact(browser,site,steps,result);
      } finally { await browser.close(); }
    } finally { await site.close(); }
    return result;
  } finally {
    if (path.dirname(dir)!==parent || !/^tr-pressure-[a-zA-Z0-9]{6}$/.test(path.basename(dir)) ||
        fs.lstatSync(dir).isSymbolicLink() || path.relative(dir,fs.realpathSync.native(dir)))
      throw Error('浏览器临时目录边界已变化');
    await fs.promises.rm(dir,{recursive:true,force:true,maxRetries:2,retryDelay:100});
  }
}

function browserIdentity() {
  return crypto.createHash('sha256').update(fs.readFileSync(browserPath())).digest('hex');
}
module.exports={browse,browserIdentity};

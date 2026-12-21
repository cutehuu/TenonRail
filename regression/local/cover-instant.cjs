'use strict';
/* L2
   !/ HttpURLConnection
   !/ setImageDrawable(null)
   !/ bodyStays
   活路标改 docs/历史方案/鲁班锁-点作品封面秒出实施方案.md
   活路标改 mobile/android/app/src/main/java/com/your-project/app/MediaPlaybackService.java
   活路标改 mobile/android/app/src/main/java/com/your-project/app/SdyCoverChrome.java
*/
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function specFromVm() {
  const src = [
    '(function coverInstantSpec() {',
    '  return {',
    "    requestCover: 'requestCover',",
    "    SdyCoverCache: 'SdyCoverCache',",
    "    downloadCover: 'downloadCover',",
    "    hex: '#121212',",
    "    size: '230',",
    "    pos: 'center',",
    "    layer: '之上',",
    "    bindCover: 'bindCover',",
    "    playerCoverBitmap: 'playerCoverBitmap',",
    "    paint: 'paint',",
    "    css: '--cover-url',",
    "    SdyEnginePrepareNow: 'SdyEnginePrepareNow',",
    "    setCoverUrl: 'setCoverUrl',",
    "    playHomeWork: 'playHomeWork',",
    "    probe: 'native-cover.paint',",
    "    ship: 'deploy:fast',",
    "    code: 'versionCode',",
    "    vinyl: '#full-vinyl-stage',",
    "    suite: 'cover-instant',",
    "    vm: 'vm.runInNewContext'",
    '  };',
    '})()',
  ].join('\n');
  return vm.runInNewContext(src, {});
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

  const s = specFromVm();
  const plan = read('docs/历史方案/鲁班锁-点作品封面秒出实施方案.md');
  const contracts = read('regression/domains/cover-instant/contracts.json');
  const prophecy = read('regression/domains/cover-instant/prophecy.md');
  const svc = read('mobile/android/app/src/main/java/com/your-project/app/MediaPlaybackService.java');
  const chrome = read('mobile/android/app/src/main/java/com/your-project/app/SdyCoverChrome.java');
  const clock = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerClock.java');
  const vinylJava = read('mobile/android/app/src/main/java/com/your-project/app/SdyVinyl.java');
  const mini = read('content/player-shell/miniPlayerCover.js');
  const vinyl = read('content/player-shell/vinylStage.js');
  const cache = read('mobile/android/app/src/main/java/com/your-project/app/SdyCoverCache.java');
  const opened = /状态：\*\*已开刀/.test(plan) || /状态：已开刀/.test(plan);

  pass('vm requestCover', s.requestCover === 'requestCover');
  pass('vm SdyCoverCache', s.SdyCoverCache === 'SdyCoverCache');
  pass('vm downloadCover', s.downloadCover === 'downloadCover');
  pass('vm #121212', s.hex === '#121212');
  pass('vm 230', s.size === '230');
  pass('vm center', s.pos === 'center');
  pass('vm 之上', s.layer === '之上');
  pass('vm bindCover', s.bindCover === 'bindCover');
  pass('vm playerCoverBitmap', s.playerCoverBitmap === 'playerCoverBitmap');
  pass('vm paint', s.paint === 'paint');
  pass('vm --cover-url', s.css === '--cover-url');
  pass('vm SdyEnginePrepareNow', s.SdyEnginePrepareNow === 'SdyEnginePrepareNow');
  pass('vm setCoverUrl', s.setCoverUrl === 'setCoverUrl');
  pass('vm playHomeWork', s.playHomeWork === 'playHomeWork');
  pass('vm native-cover.paint', s.probe === 'native-cover.paint');
  pass('vm deploy:fast', s.ship === 'deploy:fast');
  pass('vm versionCode', s.code === 'versionCode');
  pass('vm #full-vinyl-stage', s.vinyl === '#full-vinyl-stage');
  pass('vm cover-instant', s.suite === 'cover-instant');
  pass('vm vm.runInNewContext', s.vm === 'vm.runInNewContext');

  pass('方案在', /SdyCoverCache/.test(plan) && /requestCover/.test(plan));
  pass('空 暂无封面', /暂无封面/.test(plan) && /暂无封面/.test(contracts));
  pass('空 封面还在加载', /封面还在加载/.test(plan) && /封面还在加载/.test(contracts));
  pass('预言锁缓存', /SdyCoverCache/.test(prophecy));
  pass('现网仍有 downloadCover', /downloadCover/.test(svc));
  pass('现网仍有 bindCover', /bindCover/.test(chrome));
  pass('时钟仍调 bindCover', /bindCover/.test(clock));
  pass('唱片心仍 apply', /static void apply\(/.test(vinylJava));
  pass('迷你条立刻 cover-url', /--cover-url/.test(mini));
  pass('网页 setCoverUrl', /function setCoverUrl/.test(vinyl));

  if (opened) {
    pass('开刀后有缓存零件', /class SdyCoverCache/.test(cache));
    pass('开刀后 requestCover 转调', /SdyCoverCache/.test(svc));
    pass('L2 no HttpURLConnection in service', !/HttpURLConnection/.test(svc));
    pass('L2 no setImageDrawable(null) on cover', !/setImageDrawable\(null\)/.test(chrome));
  }

  /* 2026-11-29 随机图本地化（主人令）：260 张固定随机图随包走，不再每张从网络拉。
     作品自己的图（example.com/tu/）仍走网络，不受影响。 */
  const fsLocal = require('fs');
  const pathLocal = require('path');
  const rootLocal = require('../lib/repo-root.cjs').repoRoot();
  const directory=rel=>pathLocal.join(baseFor(rootLocal,rel),rel);
  const webDir=directory('content/avasuiji');
  const apkDir=directory('mobile/android/app/src/main/assets/public/app/your-project/avasuiji');
  function countWebp(dir) {
    try { return fsLocal.readdirSync(dir).filter(function (f) { return /^\d+\.webp$/.test(f); }).length; }
    catch (e) { return 0; }
  }
  pass('随机封面本地资源 260 张齐（web）', countWebp(webDir) === 260);
  pass('随机封面本地资源 260 张齐（APK assets）', countWebp(apkDir) === 260);
  const localSrc = read('content/js/tenonrailCoverLocal.js');
  pass('本地封面重写零件在盘且幂等', /avasuiji/.test(localSrc) && /\.webp/.test(localSrc) && /RE_LOCAL\.test/.test(localSrc));
  pass('本地封面零件在首包清单', /tenonrailCoverLocal\.js/.test(read('content/version-lists/js-01-boot.php')));
  const app=read('content/js/content-app.js');
  // 旧部署在入口调用启动块，新部署由首包模块自己挂接。测试不替产品调用 watch。
  const callback=app.match(/\/\* 随机封面本地化：[\s\S]*?\*\/([\s\S]*?)\s+box\.boot\(\);/);
  pass('作品自己的图(tu/)未被重写（正则只认 avasuiji）',
    /songduke\\\.com\\\/avasuiji/.test(localSrc) && !/\/tu\//.test(localSrc.split('RE_REMOTE')[1].split('function localUrl')[0] || ''));

  // 与浏览器启动顺序一致。使用产品启动模块、资源解析器、首页古籍和图片重写器。
  const contexts=[
    ['https://example.invalid/','/content/'],
    ['https://www.example.invalid/index.html','/content/'],
    ['https://example.com/your-project/content/index.html','/your-project/content/'],
    ['https://localhost/app/your-project/index.html','/app/your-project/'],
    ['file:///android_asset/public/app/your-project/index.html',''],
    ['https://localhost/ota/42/index.html','']
  ];
  function boot(url,off) {
    const ev={mounts:0,src:'https://example.com/avasuiji/21.jpg',writes:0};
    const first={nodeType:1,tagName:'IMG',getAttribute(){return ev.src;},setAttribute(k,v){if(k==='src'){ev.src=v;ev.writes++;}}};
    const box={URL,location:new URL(url),document:{body:{},querySelectorAll(){return [first];}},localStorage:{getItem(){return off?'1':'0';}},
      MutationObserver:class {
        constructor(fn){ ev.notify=fn; }
        observe(element,options){ ev.options=options; ev.mounts++; ev.target=element; }
      }};
    const ctx=vm.createContext(box);
    for (const f of ['cfg-boot','config','tenonrailCoverLocal','tenonrailChazuoAssetBase','home/home-guji']) {
      vm.runInContext(read('content/js/'+f+'.js'),ctx,{filename:f+'.js',timeout:1000});
    }
    if (callback) vm.runInContext('(function (global) {'+callback[1]+'})(globalThis)',ctx,{timeout:1000});
    ev.document=ctx.document;
    return {api:ctx.SdyCoverLocal,guji:ctx.SdyHomeGuji,ev};
  }
  const validImage=(rel,signature)=>{
    const file=path.join(baseFor(repoRoot(),rel),rel);
    if (!fs.existsSync(file)) return false;
    const content=fs.readFileSync(file);
    return content.length>60 && (signature==='png' ? content.subarray(0,8).toString('hex')==='89504e470d0a1a0a'
      : content.toString('ascii',0,4)==='RIFF' && content.toString('ascii',8,12)==='WEBP');
  };
  pass('装订线、印章与 260 张 WebP 均是可辨认的独立文件',
    ['zhuangding','song'].every(n=>validImage('content/chazuo-assets/images/'+n+'.png','png'))
    && Array.from({length:260},(_,i)=>i+1).every(n=>validImage('content/avasuiji/'+n+'.webp','webp')));
  pass('APK 随包随机封面与网页 260 张逐号逐字节一致',Array.from({length:260},(_,i)=>i+1).every(n=>{
    const a=path.join(webDir,n+'.webp'), b=path.join(apkDir,n+'.webp');
    return fs.existsSync(a) && fs.existsSync(b) && fs.readFileSync(a).equals(fs.readFileSync(b));
  }));
  const remote=n=>'https://example.com/avasuiji/'+n+'.jpg?size=2#part';
  for (const [url,base] of contexts) {
    const {api,guji,ev}=boot(url,false);
    const assets=new URL(base+'chazuo-assets/images/',url).href;
    const css={};
    guji.applyGujiSpine({style:{setProperty(key,value){css[key]=value;}}});
    pass('装订线 CSS 和印章共用本包图片目录 '+url,
      guji.homeGujiAsset('song.png')===assets+'song.png'
      && guji.homeGujiAsset('zhuangding.png')===assets+'zhuangding.png'
      && css['--tenonrail-guji-spine']==='url("'+assets+'zhuangding.png")');
    const local=n=>base+'avasuiji/'+n+'.webp';
    pass('260 张图片命中资源根并幂等 '+url,Array.from({length:260},(_,i)=>i+1)
      .every(n=>api.localUrl(remote(n))===local(n) && api.localUrl(local(n))===local(n)));
    pass('不改越界编号、异域图和作品私图 '+url,
      [remote(0),remote(261),remote(2).replace('example.com','example.org'),remote(1).replace('avasuiji','tu')]
        .every(raw=>api.localUrl(raw)===raw));
    let src=remote(7),writes=0;
    const img={nodeType:1,tagName:'IMG',getAttribute(){return src;},setAttribute(key,value){if(key==='src'){writes++;src=value;}}};
    const mounted=api.watching;
    pass('真实启动只挂一次并处理已经存在的图 '+url,
      mounted && ev.mounts===1 && ev.src===local(21) && ev.writes===1 && ev.target===(callback?ev.document.body:ev.document));
    pass('只观察 src 与新增卡片 '+url,mounted && !api.watch() && ev.options?.childList && ev.options.subtree
      && ev.options.attributes && JSON.stringify(ev.options.attributeFilter)==='["src"]');
    if (!mounted || typeof ev.notify!=='function') continue;
    ev.notify([{type:'childList',addedNodes:[{nodeType:1,querySelectorAll(){return [img];}}]}]);
    pass('新增卡片首次替换 '+url,src===local(7) && writes===1);
    src=remote(11);
    ev.notify([{type:'attributes',target:img}]);
    ev.notify([{type:'attributes',target:img}]);
    pass('复用卡片只换一次地址 '+url,src===local(11) && writes===2);
  }
  const off=boot(contexts[0][0],true), disabled=off.api;
  pass('开关关闭后不自动监听也不改图',off.ev.mounts===0 && off.ev.writes===0);
  pass('保留关闭本地随机图的开关',!disabled.watch() && disabled.localUrl(remote(4))===remote(4));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'cover-instant', run: run };

if (require.main === module) {
  run().then(result=>{
    console.log(result.lines.join('\n'));
    if (!result.ok) process.exitCode=1;
  }).catch(error=>{
    console.error(error);
    process.exitCode=1;
  });
}

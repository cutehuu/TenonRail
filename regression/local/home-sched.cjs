'use strict';
const cssRules = require('../lib/css-rules.cjs');

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

// 实跑首页入口和网络调度。只替换网络、浏览器节点与无关渲染器，不以函数名代替行为。
function homeModules(mode) {
  const modules = ['tenonrailFetchAbort', 'tenonrailFetchLane', 'tenonrailPageDirectFetch', 'tenonrailHomePageLoad',
    'tenonrailHomeRecommend', 'tenonrailHomeRecommendApply', 'home/home-recommend', 'home/home-tabs', 'home/home-dirs',
    'home/home-strips', 'home/home-guji', 'homeHejiTypeRec', 'homeTabCardRec', 'tenonrailHomeVideo',
    'home/home-video', 'tenonrailAudioLeave', 'homeShell'];
  if (mode !== 'fallback') modules.unshift('tenonrailHomeLaneHold');
  return modules;
}

function homeSession(mode, setup) {
  const vm = require('node:vm');
  const hits = Object.create(null), parts = {}, noop = () => {};
  const tick = () => new Promise(setImmediate);
  const mark = name => (hits[name] = (hits[name] || 0) + 1);
  let resume, ptr, budget, sync = 0, aborted = 0, click;
  const wait = new Promise(resolve => { resume = resolve; });
  const element = () => ({
    children: [], addEventListener: noop, getAttribute: noop, setAttribute: noop,
    set innerHTML(value) { this.children = []; },
    appendChild(child) { this.children.push(child); },
    querySelectorAll() { return this.children; },
    querySelector(q) { return q === '.home-empty-inline' ? null : this.children[0]; }
  });
  const grid = element(), rows = element(), more = { addEventListener(_, fn) { click = fn; } };
  const nodes = { 'home-work-grid': grid, 'home-load-more': more, 'home-video-grid': element(),
    'home-foryou': element(), 'home-foryou-scroller': rows, 'panel-home': { hidden: false } };
  const door = { register(name, api) { parts[name] = api; }, part(name) { return parts[name]; } };
  const catalog = parts['home.catalog'] = {
    init: noop, bindCatalogUi: noop, catalogUrl: id => id, openCatalogFromList: noop,
    async catalogGet() {
      if (mark('dir') === 1) {
        if (mode === 'list') await wait;
        throw Error('测试目录首取失败');
      }
      return { groups: [], items: [] };
    }
  };
  const slideshow = parts['home.slideshow'] = {
    init: noop, startSlideshow: noop, stopSlideshow: noop, renderSlideshow: noop
  };
  const world = {
    Promise, URLSearchParams, AbortController, location: {}, addEventListener: noop,
    setTimeout(fn, ms) { if (ms === 2500) budget = fn; if (ms === 400) queueMicrotask(fn); return fn; },
    clearTimeout(fn) { if (budget === fn) budget = null; },
    requestAnimationFrame: queueMicrotask, requestIdleCallback: queueMicrotask,
    document: {
      getElementById: id => nodes[id] || null, createElement: element,
      querySelectorAll: () => [], querySelector: q => q === '[data-home-page="video"]' ? {} : null,
      documentElement: { style: { setProperty: noop } }
    },
    SdyHomeDoor: door, SdyShellDoor: door, SdyRandomRoomDoor: door,
    SdyHomeCatalog: catalog, SdyHomeSlideshow: slideshow, SdyHomeRecStripVis: { extra: noop },
    SdyHomeGrid: { init: noop, fillGrid: noop, applyRecommendPlaying() { sync++; }, renderWorkGridItem: item => item },
    SdyPullRefresh: { register(spec) { ptr = spec; }, reset: noop },
    async fetch(url, options) {
      const name = url.split('?')[0].split('/').pop().replace(/^home-|\.php$/g, '');
      const n = mark(name);
      if (name === 'works' && n === 1) {
        if (mode === 'fail') throw Error('测试推荐首取失败');
        if (mode === 'slow' || mode === 'abort') {
          const signal = options.signal;
          await Promise.race([wait, new Promise((_, reject) => signal.addEventListener('abort', () => {
            aborted++;
            reject(Error('abort'));
          }))]);
        }
      }
      if (name === 'get-videos' && n <= 2) throw Error('测试视频首取与自动重试失败');
      const items = name === 'works' || name === 'foryou' ? [{ id: n }] : [];
      return { json: async () => ({ success: true, pool: 'all', items }) };
    }
  };
  if (mode === 'ssr') {
    world.TENONRAIL_RECOMMEND_BOOTSTRAP = { items: [{ id: 9 }] };
    grid.appendChild({ id: 9 });
  }
  world.window = world;
  const context = vm.createContext(world);
  const modules = homeModules(mode);
  for (const name of modules) {
    const filename = 'content/js/' + name + '.js';
    vm.runInContext(read(filename), context, { filename });
  }
  if (setup) setup(world, context);
  const shell = world.SdyHomeShell, lane = world.SdyFetchLane;
  lane.setFocus('home');
  const init = () => shell.init({ api: '/api/content', fetchJson: noop, toast: noop, escapeHtml: String });
  init();
  const leave = world.SdyAudioLeave.attach({ getOnce: () => false });
  function show() { lane.setFocus('home'); shell.onHomeTabShow(); }
  function hide() { lane.setFocus('mine'); shell.onHomeTabHide(); }
  function close() { leave.webClose(null, tab => { if (tab === 'home') show(); }, { tab: 'player', tabBeforePlayer: 'home' }); }
  return {
    hits, grid, rows, more, shell, tick, init, show, hide, close, resume, retry: () => click(), pull: () => ptr.refresh(),
    expire() { if (budget) budget(); }, abort: () => world.SdyPageDirectFetch.abortScope('home'),
    pending: () => world.SdyPageDirectFetch.liveN(), paint: () => world.SdyHomeLaneHold.firstPaintState(),
    aborted: () => aborted, sync: () => sync, snapshot: () => JSON.stringify(hits)
  };
}

// 可选的无网浏览器复核。真实的浏览器节点、首页调度、推荐行和作品格子，网络给出前后不同的内容。
async function measureReturn() {
  const result = value => { document.getElementById('observed').textContent = JSON.stringify(value); };
  try {
    const hits = {}, noop = () => {}, tick = () => new Promise(resolve => setTimeout(resolve, 50));
    let refresh;
    window.SdyPullRefresh = { register(spec) { refresh = spec.refresh; }, reset: noop };
    window.SdyRandomRoomDoor = window.SdyShellDoor = SdyHomeDoor;
    SdyHomeDoor.register('shell.fetchLane', SdyFetchLane);
    window.SdyHomeRecStripVis = { extra: noop };
    window.SdyHomeCatalog = { init: noop, bindCatalogUi: noop, openCatalogFromList: noop };
    window.SdyHomeSlideshow = { init: noop, renderSlideshow: noop, startSlideshow: noop, stopSlideshow: noop };
    SdyHomeDoor.register('home.slideshow', SdyHomeSlideshow);
    SdyHomeDoor.register('home.catalog', SdyHomeCatalog);
    window.requestIdleCallback = fn => setTimeout(fn, 1);
    window.fetch = async url => {
      const key = url.split('?')[0].split('/').pop().replace(/^home-|\.php$/g, '');
      const n = hits[key] = (hits[key] || 0) + 1;
      const items = ['works','foryou'].includes(key) ? [{ id:n, title:'推荐作品'+n }] : [];
      return { json: async () => ({success:true, pool:'all', items}) };
    };
    const shell = SdyHomeShell, leave = SdyAudioLeave.attach({getOnce:()=>false});
    const home = document.getElementById('panel-home');
    const keys = ['works','foryou','tingdan','guji','author','heji','type','ticai'];
    const tracked = () => keys.map(k=>hits[k] || 0);
    function show() { home.hidden = false; SdyFetchLane.setFocus('home'); shell.onHomeTabShow(); }
    SdyFetchLane.setFocus('home');
    shell.init({api:'/api/content', fetchJson:noop, toast:s=>{hits.hint=s;}, escapeHtml:String});
    await tick();
    const grid = document.querySelector('.home-work-item');
    const row = document.querySelector('.home-foryou-row');
    if (!row || !grid) throw Error([!!row,!!grid,...Object.entries(hits).flat(),String(shell.state.recommendState.loading),String(shell.state.loaded.recommend)].join(','));
    const position = el => [el.offsetWidth, el.offsetHeight, el.getBoundingClientRect().top];
    const rect = () => [...position(grid), ...position(row)];
    const initial = rect(), counts = tracked();
    let writes = 0, redirects = 0;
    const observer = new MutationObserver(batch=>{writes+=batch.length;});
    observer.observe(home,{childList:true, subtree:true, characterData:true});
    for (const tab of ['player','mine','player','library']) {
      shell.onHomeTabHide(); home.hidden = true; SdyFetchLane.setFocus(tab);
      if (tab==='player') leave.webClose(null, destination=>{
        if (destination!=='home') throw Error('关闭播放器未返回首页');
        redirects++; show();
      },{tab,tabBeforePlayer:'home'});
      else show();
      await tick();
    }
    observer.disconnect();
    const stable = grid.isConnected && row.isConnected && rect().join()===initial.join()
      && grid.dataset.workId==='1' && row.dataset.workId==='1';
    const back = tracked();
    await refresh();
    await tick();
    const updated = [document.querySelector('.home-work-item'), document.querySelector('.home-foryou-row')]
      .every(el=>el && el.dataset.workId==='2');
    result({counts,back,after:tracked(),initial,writes,redirects,stable,updated});
  } catch (e) { result({error:String(e),stack:String(e.stack).slice(0,280)}); }
}

function browserReturn(executable) {
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tr-home-return-'));
  const file = path.join(tmp,'index.html');
  try {
    const code = ['home/home-grid','homeWorkGridItem',...homeModules('normal')]
      .map(name=>read('content/js/'+name+'.js')).join('\n;\n');
    const html = '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'">'
      + '<body><section id="panel-home"><div id="home-foryou"><div id="home-foryou-scroller"></div></div>'
      + '<div id="home-work-grid"></div><button id="home-load-more"></button></section><pre id="observed"></pre>'
      + '<script>'+code+'\n;('+measureReturn.toString()+')();</script></body>';
    fs.writeFileSync(file,html,{flag:'wx'});
    const r = require('node:child_process').spawnSync(executable,['--headless','--disable-gpu','--no-first-run',
      '--no-default-browser-check','--disable-extensions','--disable-background-networking','--disable-sync',
      '--user-data-dir='+path.join(tmp,'profile'),'--virtual-time-budget=1200','--window-size=440,900',
      '--dump-dom',require('node:url').pathToFileURL(file).href],{encoding:'utf8',windowsHide:true,timeout:35000,maxBuffer:8*1024*1024});
    const found = /<pre id="observed">([^<]+)<\/pre>/.exec(String(r.stdout||''));
    if (r.status!==0 || !found) throw Error('缺浏览器首页回读 '+String(r.error?.code||r.status));
    const data = JSON.parse(found[1]);
    if (data.error) throw Error(data.error+' '+data.stack);
    return data;
  } finally {
    fs.rmSync(tmp,{recursive:true,force:true,maxRetries:4});
  }
}

async function homeReentry(pass) {
  const strips = ['foryou', 'tingdan', 'guji', 'author', 'heji', 'type', 'ticai'];
  const counts = (s, grid, n) => (s.hits.works || 0) === grid && strips.every(key => s.hits[key] === n);
  const s = homeSession('slow');
  s.show();
  const noPrematureGrid = !s.hits.works;
  await s.tick();
  pass('首挂同拍重入只发一组请求，首屏等待慢格子', noPrematureGrid && counts(s, 1, 1) && s.paint().started && !s.paint().done && s.pending() === 1);
  const old = s.rows.children[0];
  s.hide(); s.show();
  await s.tick();
  pass('首屏未齐切走再回不取消在途请求、不重绘横条', s.aborted() === 0 && s.pending() === 1 && counts(s, 1, 1) && !!old && s.rows.children[0] === old);
  s.expire();
  await s.tick();
  s.close();
  await s.tick();
  pass('首屏超时揭示后收起播放页不补发', s.paint().done && counts(s, 1, 1) && s.pending() === 1);
  s.resume();
  await s.tick();
  const first = s.grid.children[0], sync = s.sync();
  for (let i = 0; i < 3; i++) { s.close(); s.hide(); s.show(); await s.tick(); }
  pass('播放页、其他页多次返回只同步播放状态，保留原格子和推荐行', counts(s, 1, 1) && !!first && s.grid.children[0] === first && s.rows.children[0] === old && s.sync() === sync + 6);
  await s.pull();
  await s.tick();
  s.show();
  await s.tick();
  pass('显式下拉只刷新一组，后续回访稳定', counts(s, 2, 2) && s.shell.state.recommendLoadGen === 1 &&
    !!s.grid.children[0] && s.grid.children[0] !== first && !!s.rows.children[0] && s.rows.children[0] !== old);
  for (const mode of ['ssr', 'fallback']) {
    const t = homeSession(mode);
    await t.tick();
    t.close();
    await t.tick();
    pass(mode + ' 首挂不漏条、回访不重抽', counts(t, mode === 'ssr' ? 0 : 1, 1) && !!t.grid.children[0] && !!t.rows.children[0]);
  }
  const a = homeSession('abort');
  await a.tick();
  a.hide(); a.abort();
  await a.tick();
  const interrupted = a.aborted() === 1 && !a.shell.state.loaded.recommend && !a.shell.state.recommendState.loading;
  a.show();
  await a.tick();
  pass('在途首屏被取消后回访仅重试缺失的推荐格', interrupted && counts(a, 2, 1) && a.shell.state.loaded.recommend && !!a.grid.children[0]);
  const f = homeSession('fail');
  await f.tick();
  const failed = /重试/.test(f.more.textContent) && !f.more.disabled;
  f.retry();
  await f.tick();
  pass('推荐失败的点击重试保留，已加载横条不重抽', failed && counts(f, 2, 1) && !!f.grid.children[0]);
  const list = homeSession('list');
  await list.tick();
  list.shell.goToPage('tingdan', false);
  list.hide(); list.show();
  await list.tick();
  const single = list.hits.dir === 1 && list.hits.tingdan === 2;
  list.resume();
  await list.tick();
  await list.pull();
  await list.tick();
  pass('听单首取在途不重发，失败后下拉可重试', single && list.hits.dir === 2 && list.hits.tingdan === 3 && list.shell.state.loaded.tingdan === true);
  for (const page of ['author', 'ancient', 'genre', 'type', 'collection', 'tingdan', 'video']) {
    const t = homeSession('normal');
    await t.tick();
    const key = page === 'video' ? 'get-videos' : 'dir';
    const cards = { ancient: 'guji', author: 'author', tingdan: 'tingdan', genre: 'ticai', type: 'type', collection: 'heji' }[page];
    t.shell.goToPage(page, false);
    await t.tick();
    const before = t.hits[key], once = !cards || t.hits[cards] === 2;
    const failedOnce = !t.shell.state.loaded[page] && before === (page === 'video' ? 2 : 1);
    t.hide(); t.show();
    await t.tick();
    const retried = t.shell.state.loaded[page] && t.hits[key] === before + 1 && (!cards || t.hits[cards] === 2);
    const stable = t.snapshot();
    t.hide(); t.show();
    await t.tick();
    pass(page + ' 仅重试失败数据，已挂卡片及已加载内容保持稳定', once && failedOnce && retried && t.snapshot() === stable);
    await t.pull();
    await t.tick();
    pass(page + ' 下拉可重取数据及卡片', t.hits[key] === before + 2 && (!cards || t.hits[cards] === 3));
  }
  s.init();
  await s.tick();
  pass('重新初始化首页实例会重新装载', counts(s, 3, 3));
}

// 登录路径复用真实首页、请求车道、播放格和 PlayerCore，仅替代网络、音频 I/O 与系统时钟。
function warmPlayers() { return ['js/tenonrailPlaySlots','player-shell/tenonrailPlayerHtml','player-shell/playerCore','js/tenonrailHomeWarmPull','js/tenonrailHomeWarm']; }
function warmRandom() { return ['tenonrailFetchLaneReserve','tenonrailRandomCueSkip','tenonrailRandomCue','tenonrailActCommit',
        'tenonrailRandomFinishOpen','tenonrailRandomOpen','tenonrailRandomRefillAhead','tenonrailRandomRefill','tenonrailRandomPoolFetch']; }

function warmSession(mode) {
  const noop = () => {}, queued = [], loads = [], requests = [], owners = [], prefetched = [], standby = [];
  let world, core, start, release;
  const deferred = new Promise(resolve => { release = resolve; });
  const session = homeSession('warm', (app, context) => {
    world = app;
    const schedule = app.setTimeout, ordinary = app.fetch;
    const user = { logged_in:true, user_id:101, id:101 };
    app.TENONRAIL_BOOTSTRAP = {user};
    app.TenonRailNativeApp = { currentUser: () => app.TENONRAIL_BOOTSTRAP.user, apiBase:'/fixture' };
    app.TenonRailAudioAccess = { prefetchTrackUrl: t=>prefetched.push(t.id) };
    app.setTimeout = (fn, ms) => {
      if (ms===1800) start=fn;
      return schedule(fn, ms);
    };
    app.fetch = async (url, options) => {
      const name = url.split('?')[0].split('/').pop();
      if (!['history.php','pool.php'].includes(name)) return ordinary(url, options);
      // 在发请求时固定响应归属，两位用户可命中完全相同的历史地址和池地址。
      const id = app.TenonRailNativeApp.currentUser()?.id;
      const other = mode.startsWith('change-') && id===202;
      requests.push(url);
      owners.push([id,name]);
      const hist = name==='history.php';
      const phase = (mode==='random-late' || mode==='native-late') ? 'pool' : (mode==='chosen' ? 'empty' : mode.replace(/^change-/,''));
      // 用户已打开随机页后的翻页补队走第二个真实请求，首页第一份池仍在途。
      if (!hist && mode==='random-late' && app.SdyPlaySlots.owner()==='random') {
        const items=Array.from({length:10},(_,i)=>({id:311+i}));
        return {ok:true,json:async()=>({success:true,items})};
      }
      if (!other && (hist ? phase==='history' : phase==='pool')) await deferred;
      if (!hist && mode==='retry' && owners.filter(o=>o[1]==='pool.php').length===1) throw Error('首次拉池失败');
      const data = hist
        ? (phase==='empty' || phase==='pool' || phase==='bar-late' ? [] : [{id:other ? 141 : 41}])
        : Array.from({length:mode==='chosen' ? Number(new URLSearchParams(url.split('?')[1]).get('n')) : 11},(_,i)=>({id:(other ? 181 : 81)+i}));
      return { json: async () => ({success:true,items:data}) };
    };
    Object.assign(app, {
      SdyPlayerUtils: { readStoredLoopMode:()=>0,writeQueueSnapshot:noop },
      SdyAudioBuffered: {bind:noop,end:()=>0}, SdyStateWrite:{cutPending:noop},
      SdyPlayerSource:{install:noop}, SdyPlayerNative:{install:noop}
    });
    if (mode.startsWith('native-')) {
      const filename='content/player-shell/tenonrailPlayerNative.js';
      require('node:vm').runInContext(read(filename),context,{filename});
      app.SdyAudioStandby = {warm(t){standby.push(t.id);}};
      app.SdyRandomRoomDoor.register('rand.standby',app.SdyAudioStandby);
    }
    for (const name of warmPlayers()) {
      const filename='content/'+name+'.js';
      require('node:vm').runInContext(read(filename),context,{filename});
    }
    if (mode==='random-late') {
      for (const name of warmRandom()) {
        const filename='content/js/'+name+'.js';
        require('node:vm').runInContext(read(filename),context,{filename});
      }
    }
    core = app.SdyPlayerCore.getCore({addEventListener:noop,paused:true,pause(){this.paused=true;}});
    if (mode.startsWith('native-')) core._usingNative=true;
    core.on('queue', items=>queued.push(items.map(item=>item.id).join(',')));
    core.load = async (track, opts) => {
      loads.push([track.id,opts.autoplay]);
      if (mode==='bar-late') await deferred;
      core.audio.src='/fixture/audio/'+track.id;
      core.audio.paused=opts.autoplay===false;
      return true;
    };
  });
  const count = file => requests.filter(url=>url.split('?')[0].endsWith('/'+file+'.php')).length;
  const account = id=>{ world.TENONRAIL_BOOTSTRAP.user = id ? { logged_in:true, id, user_id:id } : null; };
  const select = () => {
    core.submitQueue([{id:71},{id:72}],1,'play');
    return core.playAt(1,{autoplay:true});
  };
  const selected = () => core.getState().track?.id===72 && core.index===1 && core.queue.length===2
    && queued.join('|')==='71,72' && loads.length===1 && loads[0][0]===72 && loads[0][1]===true;
  const untouched = () => !queued.length && !loads.length && !core.getState().track
    && !prefetched.length && !world.SdyPlaySlots.slotRandom().items.length && !world.SdyHomeWarm.takeRandom();
  const slot = () => world.SdyPlaySlots.slotRandom().items;
  const openRandom=()=>world.SdyRandomOpen.play({
    player:core, isAppLoggedIn:()=>true,
    openFullPlayer:()=>{world.document.body={classList:{contains:name=>name==='tenonrail-mode-random'}};}
  });
  return {...session,slots:world.SdyPlaySlots,standby,openRandom,queued,loads,requests,owners,prefetched,slot,count,core,account,select,selected,untouched,release,
    timer:()=>{ if (start) start(); }, random:()=>world.SdyHomeWarm.takeRandom() };
}

async function warmReentry(pass) {
  const cold = warmSession('normal');
  cold.show();
  await cold.tick();
  cold.timer();
  await cold.tick();
  pass('登录首挂及延时入口只拉一次历史和随机池，迷你条不自动播放',
    cold.count('history')===1 && cold.count('pool')===1 && cold.queued.join('|')==='41'
    && cold.loads.length===1 && cold.loads[0][0]===41 && cold.loads[0][1]===false);
  cold.hide(); cold.close(); await cold.tick();
  cold.hide(); cold.show(); await cold.tick();
  pass('登录后关闭播放页和切回首页不重复预热',
    cold.count('history')===1 && cold.count('pool')===1 && cold.queued.length===1 && cold.loads.length===1);
  const empty=warmSession('empty');
  empty.timer(); await empty.tick();
  const pack=empty.random();
  pass('历史为空时原池首曲装条，随机格有曲且排除装条曲',
    empty.count('history')===1 && empty.count('pool')===1 && empty.queued.join('|')==='81'
    && empty.loads.length===1 && empty.loads[0][1]===false && pack?.items[0]?.id===82
    && pack.items.every(t=>t.id!==81));
  for (const phase of ['history','pool']) {
    const active=warmSession(phase);
    active.show(); await active.tick();
    const started=active.count(phase)===1 && !active.queued.length;
    await active.select();
    active.release(); await active.tick();
    pass(phase+' 在途时用户主动选曲，旧响应不能替换播放队列或重播',started && active.selected());
    const signedOut=warmSession(phase);
    signedOut.show(); await signedOut.tick();
    const pending=signedOut.count(phase)===1 && !signedOut.queued.length;
    signedOut.account(null); signedOut.release(); await signedOut.tick();
    pass(phase+' 在途时退出登录，旧响应不写条、不写池、不预签', pending && signedOut.untouched());
  }
  const guest=warmSession('normal');
  guest.account(null); guest.show(); guest.timer(); await guest.tick();
  const skipped=!guest.requests.length && guest.untouched();
  guest.account(202); guest.show(); await guest.tick();
  pass('游客不预热，首次登录能正常装条', skipped && guest.count('history')===1 && guest.count('pool')===1
    && guest.queued.join('|')==='41');
}

async function warmOwnership(pass) {
  for (const phase of ['history','pool']) {
    const s=warmSession('change-'+phase), track=phase==='history' ? 141 : 181;
    const belongsToB = items => items?.[0]?.id===(phase==='history' ? 181 : 182)
      && items.every(t=>t.id>=181 && t.id<=191);
    const isolated = () => s.queued.join('|')===String(track) && s.core.getState().track?.id===track
      && s.loads.length===1 && s.loads[0][0]===track && s.loads[0][1]===false
      && belongsToB(s.slot()) && s.prefetched.every(id=>id>=181 && id<=191);
    s.show(); await s.tick();
    const started=s.count(phase)===1 && !s.queued.length && !s.slot().length;
    s.hide(); s.account(202); s.show(); await s.tick();
    const b=s.owners.filter(([id])=>id===202).map(([,name])=>name);
    pass('A 的 '+phase+' 未返回时 B 独立完成预热，不复用 A 的请求',
      started && b.join('|')==='history.php|pool.php' && isolated());
    s.release(); await s.tick();
    pass('A 的 '+phase+' 晚到不污染 B 的迷你条、预签和随机池',
      started && isolated() && belongsToB(s.random()?.items));
  }
  const waiting=warmSession('normal');
  waiting.core.submitQueue([{id:61},{id:62}],-1,'play');
  const queueOnly=() => {
    const st=waiting.core.getState();
    return !st.track && st.index===-1 && st.queue.map(t=>t.id).join(',')==='61,62'
      && waiting.queued.join('|')==='61,62' && !waiting.loads.length;
  };
  const present=queueOnly();
  waiting.show(); await waiting.tick();
  waiting.hide(); waiting.show(); await waiting.tick();
  pass('尚未指向曲目的已有队列也不被首页预热覆盖', present && queueOnly());
  const paused=warmSession('empty');
  await paused.select();
  const playing=paused.core.getState().playing;
  paused.core.audio.currentTime=37;
  await paused.core.pause();
  const stopped=()=>!paused.core.getState().playing && paused.core.getState().currentTime===37 && paused.selected();
  const wasPaused=stopped();
  paused.show(); await paused.tick();
  paused.hide(); paused.close(); await paused.tick();
  pass('暂停后没有历史也不拿随机曲替换已选曲或重置进度', playing && wasPaused && stopped());
  pass('已有队列及暂停时不查私人历史', waiting.count('history')===0 && paused.count('history')===0);
  const late=warmSession('bar-late');
  late.show(); await late.tick();
  const loading=late.queued.join('|')==='81' && late.loads.length===1 && !late.slot().length;
  late.account(null); late.release(); await late.tick();
  pass('随机种子已经装条但音源未就绪时登出，不再写回旧随机池',
    loading && !late.slot().length && !late.random() && !late.prefetched.length);
  const intent=warmSession('history');
  intent.show(); await intent.tick();
  intent.core._playWantId='72'; intent.release(); await intent.tick();
  pass('收到手选意图但队列尚未写入时不抢曲', intent.count('history')===1 &&
    !intent.queued.length && !intent.loads.length && !intent.core.getState().track);
  const mid=warmSession('pool');
  mid.show(); await mid.tick();
  const inFlight=mid.count('history')===1 && mid.count('pool')===1 && !mid.queued.length;
  mid.hide(); mid.show(); await mid.tick();
  mid.release(); await mid.tick();
  pass('历史空且随机池在途时回访仍只取一份，最终仅装条一次',
    inFlight && mid.count('history')===1 && mid.count('pool')===1 && mid.queued.join('|')==='81');
  const retry=warmSession('retry');
  const once=()=>retry.queued.join('|')==='41' && retry.loads.length===1
    && retry.loads[0][0]===41 && retry.loads[0][1]===false && retry.core.getState().track?.id===41;
  retry.show(); await retry.tick();
  const failed=retry.count('pool')===1 && !retry.slot().length && !retry.random() && once();
  retry.hide(); retry.show(); await retry.tick();
  pass('随机池失败后回访能重试拉池且原迷你条只装一次',
    failed && retry.count('pool')===2 && retry.random()?.items[0]?.id===81 && once());
  retry.hide(); retry.show(); await retry.tick();
  pass('拉池重试成功后回访不再重复取历史和池',
    failed && retry.count('history')===1 && retry.count('pool')===2 && once());
}

async function warmPoolIntegrity(pass) {
  const ids = items => items?.map(t=>t.id).join(',');
  const consecutive = (start, n) => Array.from({length:n},(_,i)=>start+i).join(',');
  const empty=warmSession('empty');
  empty.show(); await empty.tick();
  const rest=consecutive(82,10);
  pass('历史空时取十一首，装条一首后随机格和待取包都完整保留另十首',
    empty.count('pool')===1 && empty.requests.some(url=>/[?&]n=11(?:&|$)/.test(url))
    && empty.queued.join('|')==='81' && ids(empty.slot())===rest && ids(empty.random()?.items)===rest);

  const chosen=warmSession('chosen');
  await chosen.select(); chosen.show(); await chosen.tick();
  const full=consecutive(81,10);
  pass('已有手选曲时未拿池首装条，随机格和待取包都从池首起保留十首',
    chosen.selected() && chosen.count('pool')===1 && ids(chosen.slot())===full
    && ids(chosen.random()?.items)===full);

  // 空随机格会等待首页 pending。重现的是已有缓存队列的用户先进入随机页、切歌并补队。
  const live=warmSession('random-late');
  live.slots.seed(Array.from({length:6},(_,i)=>({id:301+i})));
  live.show(); await live.tick();
  const pending=live.count('pool')===1 && !live.queued.length;
  const opened=await live.openRandom();
  await live.core.playAt(1,{autoplay:true});
  await live.slots.afterStable(live.core);
  const expected=consecutive(301,6)+','+consecutive(311,10);
  const playing=() => live.slots.owner()==='random' && live.slots.slotRandom().index===1
    && ids(live.slot())===expected && ids(live.core.getState().queue)===expected
    && live.core.getState().track?.id===302 && live.core.getState().playing;
  const ready=pending && opened && live.count('pool')===2 && playing();
  pass('首页池未回时已有随机格能真开播、切至第二首并补队', ready);
  live.release(); await live.tick();
  pass('旧首页池迟到不覆盖正在使用的随机列表，不把随机格索引重置成零',ready && playing());
  const active=warmSession('normal');
  active.core.submitQueue([{id:490},{id:491}],1,'random');
  active.show(); await active.tick();
  pass('打开首页之前随机队列已接管，预热不另拉历史或池，不重置索引',
    !active.requests.length && ids(active.slot())==='490,491' && active.slots.slotRandom().index===1);
  const back=warmSession('pool');
  back.show(); await back.tick();
  back.core.submitQueue([{id:510},{id:511}],1,'random');
  back.core.submitQueue([{id:520}],0,'play');
  back.release(); await back.tick();
  pass('进入随机页又退出，旧请求不能按现在的普通播放身份覆盖随机格',
    back.count('pool')===1 && ids(back.slot())==='510,511' && back.slots.slotRandom().index===1
    && !back.random() && !back.prefetched.length);
  const native=warmSession('native-normal');
  native.show(); await native.tick();
  pass('原生分支冷启动仍调用预备曲接口',native.standby.join(',')==='81');
  const joined=warmSession('native-late');
  joined.show(); await joined.tick();
  joined.core.submitQueue([{id:600},{id:601}],1,'random');
  joined.core._nativeTrackId='601';
  joined.release(); await joined.tick();
  pass('原生播放已经接管，旧池不得改预备曲或随机格',
    joined.count('pool')===1 && joined.core.getState().track?.id===601 && ids(joined.slot())==='600,601'
    && !joined.standby.length && !joined.prefetched.length && !joined.random());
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
  const shell = require('../lib/home-shell-src.cjs').bundle();
  const leave = read('content/js/tenonrailFetchLaneLeave.js');
  const start = read('content/js/tenonrailRandomOpen.js');
  const plan = read('docs/鲁班锁-首页加载与随机开页实施方案.md');
  pass('L2 未点开目录零 catalog 预取', !/SdyFetchLane\.run\(catalogUrl\(kind\), 0/.test(shell)
    && /function prefetchDirectories\(\) \{ \/\* 点分类才拉 catalog.php \*\/ \}/.test(read('content/js/tenonrailHomePageLoad.js'))
    && !/function prefetchDirectories[\s\S]{0,350}fetchDirectory\(kind\)\.catch/.test(shell)
    && !/function prefetchDirectories[\s\S]{0,400}catalogGet\(/.test(shell));
  pass('L2 同 URL pool.php 不 abort', /keepPool/.test(leave)
    && /pool\.php/.test(leave)
    && !/if \(fly\[i\]\.pri === 0\) \{\s*try/.test(leave));
  pass('L2 预热等迷你条并带标签，点击用这一首', /bar\(\)\.then\(pull, pull\)/.test(read('content/js/tenonrailHomeWarm.js'))
    && /appendQuery/.test(read('content/js/tenonrailHomeWarmPull.js'))
    && /takeRandom/.test(start)
    && !/tagged \? null/.test(start)
    && /openUrl/.test(start));
  pass('L2 先出声再开页', /finishOpen\(null/.test(start)
    && (/SdyRandomFinishOpen\.go/.test(read('content/js/tenonrailActCommit.js')) || /part\('rand\.finishOpen'\)\.go/.test(read('content/js/tenonrailActCommit.js')))
    && /return playP\.then/.test(read('content/js/tenonrailRandomFinishOpen.js'))
    && /var poolP/.test(start)
    && !/fullView\.open\(true\)/.test(start)
    && !/tenonrail-random-await/.test(start));
  pass('L2 迷你条不跟随机池', /function bar\(/.test(read('content/js/tenonrailHomeWarm.js'))
    && /history\.php'\), 1\)/.test(read('content/js/tenonrailHomeWarm.js'))
    && !/Promise\.all\(/.test(read('content/js/tenonrailHomeWarm.js')));
  pass('L2 历史空种子装条且不同首', /barDone \? 10 : 11/.test(read('content/js/tenonrailHomeWarmPull.js'))
    && /!st\.barDone && items\[0\]/.test(read('content/js/tenonrailHomeWarmPull.js'))
    && /showBar\(items\[0\]\)/.test(read('content/js/tenonrailHomeWarmPull.js'))
    && /items\.slice\(1, 11\)/.test(read('content/js/tenonrailHomeWarmPull.js')));
  const miniStyle=cssRules(read('content/css/content-app.css'));
  pass('L2 迷你条贴底栏顶', miniStyle.has('.mini-player',{bottom:'calc(56px + var(--tenonrail-sab))'},'')
    && !miniStyle.any(cssRules.scope('.mini-player'),'bottom',/56px \+ 8px/));
  pass('L2 首页导航条仅首页', /showNav\(!\(\$\('panel-home'\) && \$\('panel-home'\)\.hidden\)\)/.test(shell)
    && !/function setCatalogOpen[\s\S]{0,500}showNav\(true\)/.test(shell));
  pass('空文案在方案', /还没有可播的随机作品/.test(plan)
    && /推荐加载失败/.test(plan)
    && /随机失败/.test(plan));
  await homeReentry(pass);
  await warmReentry(pass);
  await warmOwnership(pass);
  await warmPoolIntegrity(pass);
  if (process.env.TENONRAIL_TEST_HOME_BROWSER) {
    const r = browserReturn(process.env.TENONRAIL_TEST_HOME_BROWSER);
    pass('Chrome 返回后原节点保留且不补发 '+JSON.stringify(r),
      r.counts.length===8 && r.counts.every(n=>n===1) && r.back.every(n=>n===1)
      && r.initial.every((n,i)=>i%3===2 || n>0) && r.redirects===2 && !r.writes && r.stable);
    pass('Chrome 下拉只请求一轮且可见内容已替换',r.after.every(n=>n===2) && r.updated);
  }
  return { ok: ok, lines: lines };
}

// 排障重放共用这把套件的装载顺序和同一组延时请求。产品原件按各自提交读取。
function warmReplay() {
  const files = [...homeModules('warm').map(n=>'js/'+n), ...warmPlayers(), ...warmRandom().map(n=>'js/'+n)]
    .map(n=>'content/'+n+'.js');
  return {files, setup:[homeModules,homeSession,warmPlayers,warmRandom,warmSession].map(fn=>fn.toString()).join('\n')};
}

module.exports = { name: 'local/home-sched', run, warmReplay };

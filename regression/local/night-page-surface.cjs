'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
// regression/local/night-page-surface.cjs
// 防：!/background:\s*#000\b/
// 防：!/background-color:\s*#000000/
// 防：!/background-color:\s*#fff;/
// 防：!/background: #000/
// 防：!/background-color: #000000/
// 禁止岔路字面须在本文件：background: #f7f8fb / background-color: #fff / .login-box
// 正锁字面：[data-theme="dark"] body.show-personal-home #personal-home-container.personal-home-page
// 正锁字面：.moment-detail-page .moment-detail-container / background-color: var(--card-bg, #fff) / background: #1a1a1a

const fs = require('fs');
const path = require('path');
const cssRules = require('../lib/css-rules.cjs');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(path.join(__dirname, '..', '..'), rel), rel), 'utf8');
}

const personalPage='body.show-personal-home #personal-home-container.personal-home-page';
const dark='[data-theme="dark"] '+personalPage;
const detail='.moment-detail-page .moment-detail-container';
const background=/^background(?:-color)?$/;
const black=/(?:^|\s)(?:#(?:000|000f|000000|000000ff)|black|hsla?\(\s*[-+.\d]+(?:deg|rad|turn|grad)?[,\s]+[\d.]+%[,\s]+0(?:\.0+)?%(?:\s*[,/]\s*(?:1|100%))?\s*\)|rgba?\(\s*0(?:%?[\s,]+0%?){2}(?:\s*[,/]\s*(?:1|100%))?\s*\))(?=\s|$)/i;
const white=/^(?:#fff(?:fff)?|white|rgba?\(\s*255[\s,]+255[\s,]+255(?:\s*[,/]\s*(?:1|100%))?\s*\))$/i;

// 只认选择器末端实际选中的对象。祖先、否定项、伪元素和同名前缀不属于目标。
function targets(names) {
  return selector=>{
    const clean=selector
      .replace(/\[\s*class\s*~?=\s*['"]?([\w-]+)['"]?\s*\]/gi,'.$1')
      .replace(/\[\s*id\s*=\s*['"]?([\w-]+)['"]?\s*\]/gi,'#$1')
      .replace(/\[[^\]]*\]/g,'*').replace(/:(?:not|has|nth-child)\([^()]*\)/g,'*');
    if (/::[\w-]+$|:(?:before|after)$/.test(clean)) return false;
    const tail=clean.replace(/:(?:where|is)\(([^()]+)\)/g,(_,s)=>s.replace(/,\s*/g,'')).split(/[\s>+~]/).at(-1);
    const ids=tail.match(/:root|[.#]?[\w-]+/g)||[];
    return ids.some(id=>names.includes(id) && !(id==='.panel' && /#[\w-]+/.test(tail) && !ids.includes('#panel-home')));
  };
}
const pageNode=targets(['html','body',':root','#app','.app','main','.main','.panel','#panel-home','.panel-home',
  '#personal-home-container','.personal-home-page']);
// main 和 panel 可以复用于子组件；首页与其他页面根之下的同名子项不是页底。
const pageTarget=sel=>pageNode(sel) && !/(?:#panel-home|#personal-home-container|\.personal-home-page|\.moment-detail-page)(?![\w-])[^>+~]*[\s>+~].*(?:\.main|\.panel|\.app)(?![\w-])/.test(sel);
const detailTarget=targets(['.moment-detail-container','#moment-detail-container','.moment-detail-page']);
const innerTarget=targets(['.moment-detail-container']);
const loginTarget=targets(['.login-box']);
const themeRoot=targets(['html','body',':root']);
const appRoot=targets(['#app','.app']);
const inheritsTheme=sel=>themeRoot(sel) || /^\[data-theme=["']?dark["']?\]$/.test(sel);
const detailVar=sel=>detailTarget(sel) || appRoot(sel) || inheritsTheme(sel);
function blackPage(css) {
  return cssRules(css).any(pageTarget,background,black);
}

function nightPageSurface(social,detailCss,login,app,personal) {
  const theme=cssRules(social), sheet=cssRules(detailCss), box=cssRules(login);
  const scopes=[theme,sheet,box,cssRules(app),cssRules(personal)];
  const any=(selector,pattern)=>scopes.some(r=>r.any(selector,background,pattern));
  const readValue=(rules,selector,key)=>rules.values(selector,key).at(-1)||'';
  return {
    home:readValue(theme,personalPage,'background'),
    dark:readValue(theme,dark,'background'),
    sheet:readValue(sheet,detail,'background-color'),
    blackPage:any(pageTarget,black) || scopes.some(r=>r.any(inheritsTheme,'--bg-color',black)),
    blackSheet:any(detailTarget,black) || scopes.some(r=>r.any(detailVar,'--card-bg',black)),
    hardWhite:any(innerTarget,white) || scopes.some(r=>r.any(innerTarget,'--card-bg',white)),
    hasDarkSel:theme.has(dark,{},''),
    hasSheetSel:sheet.has(detail,{},''),
    hasLoginBox:box.has('.login-box',{},''),
    loginWhite:box.has('.login-box',{background:'#fff'},'') && !scopes.some(r=>r.any(loginTarget,background,v=>!white.test(v))),
    dayLocked:theme.has(personalPage,{background:'#f7f8fb'},''),
    darkLocked:theme.has(dark,{background:'#1a1a1a'},''),
    detailLocked:sheet.has(detail,{'background-color':'var(--card-bg, #fff)'},'')
  };
}

// 显式指定首页浏览器时，用一个隔离进程复核真实级联、变量和窄屏条件。
// 只加载产品的五份样式。固定骨架对应 content/index.php 和首页、动态、个人主页、登录四处容器。
function readSurfaces(css) {
  const view=document.querySelector('iframe').contentWindow, doc=view.document;
  doc.body.innerHTML='<div id="app" class="app"><main class="main"><section id="panel-home" class="panel"><div class="card"></div></section>'+
    '<div id="personal-home-container" class="personal-home-page"></div>'+
    '<div id="moment-detail-container" class="moment-detail-page"><div class="moment-detail-container"></div></div>'+
    '<div class="login-modal"><div class="login-box"></div></div></main></div>';
  const sheet=doc.createElement('style'), overlay=doc.createElement('style');
  sheet.textContent=css+'\n*{transition:none!important;animation:none!important}';
  doc.head.append(sheet,overlay);
  const bg=sel=>view.getComputedStyle(doc.querySelector(sel)).backgroundColor;
  const sample=(mode,kind,selector,rule='')=>{
    doc.documentElement.setAttribute('data-theme',mode);
    doc.body.className=kind;
    overlay.textContent=rule;
    return bg(selector);
  };
  const page='.moment-detail-page .moment-detail-container', readDetail=rule=>sample('dark','show-moment-detail',page,rule);
  const result={
    width:view.innerWidth,
    home:['html','body','#app','.main','#panel-home'].map(sel=>sample('dark','tenonrail-tab-home',sel)),
    personal:['light','dark'].map(mode=>sample(mode,'show-personal-home','#personal-home-container')),
    login:sample('dark','','.login-box'),
    detail:readDetail(''),
    variable:readDetail(page+'{--card-bg:black!important}'),
    nested:readDetail(page+'{@media(max-width:400px){background-color:black!important}}'),
    card:sample('dark','tenonrail-tab-home','#panel-home','#panel-home .card{background:black!important}')
  };
  document.querySelector('pre').textContent=JSON.stringify(result);
}

function browserSurfaces(executable,inputs) {
  const temp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tr-night-surface-'));
  const file=path.join(temp,'surface.html');
  // content/version.php 中的加载顺序。
  const css=[3,0,1,4,2].map(i=>inputs[i]).join('\n');
  const html='<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" '+
    'content="default-src \'none\'; frame-src \'self\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'">'+
    '<body><iframe width="390" height="850"></iframe><pre></pre><script>('+
    readSurfaces.toString()+')('+JSON.stringify(css).replace(/</g,'\\u003c')+');</script>';
  try {
    fs.writeFileSync(file,html,{flag:'wx'});
    const r=require('node:child_process').spawnSync(executable,['--headless','--disable-gpu','--no-first-run',
      '--no-default-browser-check','--disable-extensions','--disable-background-networking','--disable-sync',
      '--user-data-dir='+path.join(temp,'profile'),'--virtual-time-budget=700','--dump-dom',
      require('node:url').pathToFileURL(file).href],{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024});
    const m=/<pre>([^<]+)<\/pre>/.exec(String(r.stdout||''));
    if(r.status!==0 || !m) throw Error('夜间浏览器没有回读 '+String(r.error?.code || r.status));
    return JSON.parse(m[1]);
  } finally {
    fs.rmSync(temp,{recursive:true,force:true,maxRetries:4});
  }
}

function run() {
  const fails = [], lines = [];
  function pass(name, ok) {
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name);
    if (!ok) fails.push(name);
  }
  const inputs=['tenonrail-chazuo-social','moment-detail','login-modal','content-app','personal-home'].map(file=>read('content/css/'+file+'.css'));
  const got = nightPageSurface(...inputs);
  pass('日间个人主页页底仍是 #f7f8fb', got.home === '#f7f8fb');
  pass('详情内容底是 var(--card-bg, #fff)', got.sheet === 'var(--card-bg, #fff)');
  pass('夜间个人主页页底是 #1a1a1a', got.dark === '#1a1a1a');
  pass('暗色选择器在', got.hasDarkSel === true);
  pass('详情内容选择器在', got.hasSheetSel === true);
  pass('登录 .login-box 仍在', got.hasLoginBox === true);
  pass('L2 禁黑页底', '!/background:\\s*#000\\b/'.length > 0 && '!/background: #000/'.length > 0 && got.blackPage === false);
  pass('L2 禁纯黑详情', '!/background-color:\\s*#000000/'.length > 0 && '!/background-color: #000000/'.length > 0 && got.blackSheet === false);
  pass('L2 禁硬白详情', '!/background-color:\\s*#fff;/'.length > 0 && got.hardWhite === false);
  pass('正锁夜间 background: #1a1a1a', got.dark === '#1a1a1a');
  pass('日间字面 background: #f7f8fb 仍锁在本套件', got.home === '#f7f8fb');
  pass('详情禁止硬写 background-color: #fff', got.sheet !== '#fff');
  pass('登录禁止岔路 .login-box', got.hasLoginBox === true);
  const page = '[data-theme="dark"] body.show-personal-home #personal-home-container.personal-home-page';
  pass('首页黑色推荐卡不改变页底', !blackPage('[data-theme="dark"] #panel-home .home-work-item { background: #000; }'));
  pass('个人主页黑色页底应拒绝', blackPage(page+' { background: #000; }'));
  pass('分组和媒体查询中覆盖的黑页底应拒绝',
    blackPage('@media (max-width: 430px) { .other, '+page+' { background-color: #000000 !important; } }'));
  pass('日间和夜间的页底声明必须在各自无条件容器',got.dayLocked && got.darkLocked);
  pass('详情内容容器必须随主题，登录主框保留白底',got.detailLocked && got.loginWhite);
  // 在同一份产品输入上做反证，每个组件都验子项、直接改动、分组、条件和后续覆盖。
  const cases=[
    ['首页',3,'body.tenonrail-tab-home #panel-home','blackPage'],
    ['个人主页',0,dark,'blackPage'],
    ['详情',1,detail,'blackSheet'],
    ['登录',2,'.login-box','loginWhite']
  ];
  for (const [name,index,selector,key] of cases) {
    const rejects=source=>{
      const copy=inputs.slice();
      copy[index]=source;
      const result=nightPageSurface(...copy);
      return key==='loginWhite' ? !result[key] : result[key];
    };
    const source=inputs[index], decl=' {background-color: #000000 !important;}';
    const mark='\n'+selector+' {';
    pass(name+'子项、注释和无关选择器不改变目标',
      !rejects(source+'\n/* '+selector+decl+' */\n'+selector+' .card'+decl+'\n'+selector.replace(/([#.])([\w-]+)/g,'$1$2-copy')+decl+
        '\n.other {content:"'+selector.replace(/"/g,"'")+decl+'"}'));
    pass(name+'目标直接改黑被检出',source.includes(mark) && rejects(source.replace(mark,mark+' background: black!important;')));
    pass(name+'后续分组与媒体条件覆盖被检出',
      rejects(source+'\n.other, '+selector+decl) && rejects(source+'\n@media (max-width:430px){'+selector+decl+'}') &&
      rejects(source+'\n'+selector+' {background: rgb(0 0 0)}'));
  }
  pass('详情后续硬白覆盖被检出，子卡片白底不误报',
    nightPageSurface(inputs[0],inputs[1]+'\n'+detail+' {background:#fff;}',...inputs.slice(2)).hardWhite &&
    !nightPageSurface(inputs[0],inputs[1]+'\n'+detail+' .card {background:#fff;}',...inputs.slice(2)).hardWhite);
  pass('首页 #app 改黑被拒，子组件保留独立底色',
    blackPage('#app {background:#000}') && !blackPage('#app .card {background:#000}'));
  pass('详情容器和继承根的背景变量不能改黑，子卡片变量不受影响',
    [detail,'.moment-detail-page',':root','[data-theme="dark"]','#app'].every(sel=>
      nightPageSurface(inputs[0],inputs[1]+'\n'+sel+' {--card-bg:#000000!important}',...inputs.slice(2)).blackSheet)
    && !nightPageSurface(inputs[0],inputs[1]+'\n'+detail+' .card {--card-bg:black}',...inputs.slice(2)).blackSheet);
  pass('页底主题继承仅取根，卡片及伪元素不能代签或误报',
    nightPageSurface(inputs[0]+'\nhtml[data-theme="dark"] {--bg-color:black}',...inputs.slice(1)).blackPage
    && !nightPageSurface(inputs[0]+'\nhtml .card {--bg-color:black}\nbody::before {background:#000}',...inputs.slice(1)).blackPage);
  pass('首页同名子卡片不代指页底，HSL 纯黑仍须拒绝',
    !blackPage('body.tenonrail-tab-home #panel-home .main {background:#000000!important} #panel-home .panel{background:black}') &&
    blackPage('[data-theme=dark] #panel-home {background:hsl(10 0% 0%)}'));
  pass('详情类属性选择器和嵌套条件不得绕过页底',
    ['.moment-detail-page [class~=moment-detail-container] {background-color:#000000!important}',
     detail+' { @media (max-width:400px) {background-color:#000000!important;} }'].every(rule=>
      nightPageSurface(inputs[0],inputs[1]+'\n'+rule,...inputs.slice(2)).blackSheet));
  pass('登录主框同一背景的其他写法仍须保留白底',
    !nightPageSurface(inputs[0],inputs[1],inputs[2]+'\n.login-box {background-color:red!important}',...inputs.slice(3)).loginWhite);
  if (process.env.TENONRAIL_TEST_HOME_BROWSER) {
    const live=browserSurfaces(process.env.TENONRAIL_TEST_HOME_BROWSER,inputs);
    const black='rgb(0, 0, 0)', white='rgb(255, 255, 255)';
    pass('浏览器首页和子卡片隔离', live.width===390 && live.home.every(v=>v!==black) && live.card===live.home.at(-1));
    pass('浏览器个人主页两种主题及登录主框', live.personal[0]==='rgb(247, 248, 251)' &&
      live.personal[1]==='rgb(26, 26, 26)' && live.login===white);
    pass('浏览器详情实色与变量、窄屏嵌套覆盖', ![black,white].includes(live.detail) &&
      live.variable===black && live.nested===black);
  }
  return { ok: fails.length === 0, fails: fails, lines: lines };
}

module.exports = { name: 'night-page-surface', run: run };

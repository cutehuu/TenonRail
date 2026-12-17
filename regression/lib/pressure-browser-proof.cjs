'use strict';
// 合成浏览器固定回放，仅从 native-page-feel 套件调用。不给外部请求传递文件、脚本或步骤。
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {pathToFileURL}=require('node:url');
const {createHash}=require('node:crypto');
const {browse}=require('./pressure-browser.cjs');

async function confirmBrowser(pass) {
  const base=fs.realpathSync.native(os.tmpdir());
  const root=fs.mkdtempSync(path.join(base,'tr-form-'));
  const save=(file,data)=>fs.writeFileSync(path.join(root,file),data,{flag:'wx'});
  const files=['index.html','form.js','form.json','done.html'];
  const width=640,height=720;
  const visit=(steps,options={})=>browse(root,{width,height,files,steps,...options});
  const rejected=async(options,re)=>{
    try { await visit([],options); return false; }
    catch (err) {return re.test(err.message);}
  };
  try {
    save('omitted.json',JSON.stringify({sample:'unlisted'}));
    const local=pathToFileURL(path.join(root,'omitted.json')).href;
    save('index.html','<!doctype html><meta charset="utf-8"><title>填写示例</title>'+
      '<form action="/done.html" method="get" autocomplete="off"></form><script src="/form.js"></script>');
    save('form.json',JSON.stringify({label:'本地示例'}));
    save('form.js',[
      'const form=document.querySelector("form");',
      'fetch("/form.json").then(r=>r.json()).then(data=>{',
      ' const field=document.createElement("input"), submit=document.createElement("button");',
      ' field.name="sample";field.id="value";field.value="预填";submit.id="submit";submit.textContent=data.label;',
      ' field.addEventListener("input",e=>form.dataset.edited=String(e.isTrusted));',
      ' submit.addEventListener("click",e=>console.info("submit",e.isTrusted));',
      ' setTimeout(()=>form.append(field,submit),160);',
      '});'
    ].join('\n'));
    save('done.html','<!doctype html><meta charset="utf-8"><title>确认示例</title>'+
      '<h1 id="result"></h1><script>document.querySelector("#result").textContent='+
      'new URLSearchParams(location.search).get("sample");console.error("fixture-only");</script>');
    pass('拒绝资源清单越界与本地文件入口',await rejected({files:[...files,'../omitted.json']},/资源路径非法/) &&
      await rejected({entry:local},/入口不在/) && await rejected({files:[...files,'config.json']},/资源路径非法/));
    const result=await visit([
      {waitFor:'#submit',screenshot:true},
      {read:'[document.title,document.querySelector("#submit").textContent,document.cookie,localStorage.length]'},
      {read:'fetch("/omitted.json").then(async r=>{await r.text();return r.status;})'},
      {read:'fetch('+JSON.stringify(local)+').then(()=>false,()=>true)'},
      {fill:'#value',text:'示例甲'},
      {read:'[document.querySelector("#value").value,document.querySelector("form").dataset.edited]'},
      {click:'#submit'},
      {waitFor:'#result',screenshot:true},
      {read:'[location.pathname,document.querySelector("#result").innerText,document.querySelector("#result").getBoundingClientRect().height>0]'}
    ]);
    const {values,network,screenshots}=result;
    const eq=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
    pass('网络请求完成并等待动态表单，使用独立空白会话',
      eq(values[0],['填写示例','本地示例','',0]) && files.every(f=>network.some(n=>n.path==='/'+f && n.status===200)));
    pass('未列出的同源资源返回 404，本地文件读取被阻止',values[1]===404 && values[2]===true &&
      network.some(n=>n.path==='/omitted.json' && n.status===404) && network.every(n=>n.status!==200 || files.includes(n.path.slice(1))));
    pass('真实填表、点击、跳转并检查结果在页面显示',eq(values[3],['示例甲','true']) &&
      eq(values[4],['/done.html','示例甲',true]) && result.console.includes('info: submit true'));
    pass('跨页保留控制台错误',result.console.includes('error: fixture-only'));
    const shots=screenshots.map(({sha256,width,height})=>({sha256,width,height}));
    pass('独立检查跳转前后两张截图的尺寸、PNG 和摘要',shots.length===2 && shots[0].sha256!==shots[1].sha256 &&
      screenshots.every(s=>{
        const png=Buffer.from(s.data,'base64');
        return s.width===width && s.height===height && png.subarray(0,8).toString('hex')==='89504e470d0a1a0a' &&
          png.readUInt32BE(16)===width && png.readUInt32BE(20)===height &&
          createHash('sha256').update(png).digest('hex')===s.sha256;
      }));
    return {network,shots,form:values[3],display:values[4],localBlocked:values[2],console:result.console.filter(
      s=>s==='error: fixture-only' || s==='info: submit true')};
  } finally {
    if (path.dirname(root)!==base || !/^tr-form-[\w-]{6}$/.test(path.basename(root)) ||
        fs.lstatSync(root).isSymbolicLink() || path.relative(root,fs.realpathSync.native(root)))
      throw Error('合成表单根已变化');
    fs.rmSync(root,{recursive:true,force:true});
  }
}
module.exports={confirmBrowser};

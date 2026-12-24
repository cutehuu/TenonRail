'use strict';
/** 对话框状态栏取舍。按点名原文追到对话框窗口与已有兼容接口，只改变这个窗口的前景色。
 * @partWhen 写稿前区分对话框与页面的状态栏归属，已有写入方或原文变化时不生成第二写入点
 * @partCaller scripts/lib/tenonrail-draft-analyze.cjs#dialogStatus
 */
const edits=require('./tenonrail-draft-edit.cjs');
const policy=require('./tenonrail-intent-policy.cjs');

function request(ask,file){
  const limits=policy.limits(ask);
  if(limits.observe || limits.protected.includes(file) || (limits.only.length && !limits.only.includes(file)) ||
     /禁止|不要|不许|无需|不得|不能|请勿|示例|反例|仅供参考|举例|假设|如果|暂不|先不|改为删除|移除|删掉|删除/.test(ask))return;
  const clauses=[...ask.matchAll(/(?:^|[。；\n])\s*(?:请)?(?:开场|启动)?对话框(?:设完|设置|设为)透明状态栏后(?:使用|改用|显示)(深色|浅色)状态栏(?:字|文字|图标)\s*(?=[。；\n]|$)/g)];
  if(clauses.length!==1 || (ask.match(/(?:深色|浅色)状态栏/g)||[]).length!==1)return;
  const points=[...ask.matchAll(/(?:^|[\s，。：；])([-\w./]+\.java):([1-9]\d*)\s+(\w+)\.setStatusBarColor\(Color\.TRANSPARENT\);(?=[\s。；]|$)/g)];
  if(points.length!==1 || points[0][1]!==file)return;
  return {line:Number(points[0][2]),win:points[0][3],dark:clauses[0][1]==='深色'};
}

// 严格识别普通 Dialog 局部变量、取窗和非空分支。注释和字面量不提供证据。
function locate(source,{line,win}){
  if(/"""|\\u+[0-9a-fA-F]{4}/.test(source))return;
  const code=source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g,
    m=>m.replace(/[^\n]/g,' '));
  const rows=code.split('\n'),idx=line-1,raw=source.split('\n')[idx];
  if(!raw || raw!==rows[idx] || raw.trim()!==win+'.setStatusBarColor(Color.TRANSPARENT);' ||
      source.indexOf(raw)!==source.lastIndexOf(raw))return;
  if(!['android.app.Dialog','android.view.Window','android.graphics.Color','androidx.core.view.WindowCompat']
    .every(name=>rows.some(s=>s.trim()==='import '+name+';')))return;
  if(/\b(?:setAppearanceLightStatusBars|SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|setSystemUiVisibility|APPEARANCE_LIGHT_STATUS_BARS)\b/.test(code))return;
  const prefix=rows.slice(0,idx).join('\n');
  const get=/(?:^|\n)[ \t]*Window\s+(\w+)\s*=\s*(\w+)\.getWindow\(\);\s*if\s*\(\s*\1\s*!=\s*null\s*\)\s*\{([^{}]*)$/;
  // 末尾必须紧邻锚，不能越过作用域或沿用另一个窗口。
  const scope=prefix.match(get);
  if(!scope || scope[1]!==win)return;
  const [, ,box,body]=scope;
  if(!body.includes('WindowCompat.setDecorFitsSystemWindows('+win+', false);') ||
      /\b(?:if|for|while|else|switch|return|throw|try|do)\b|(?:^|[^=])=(?!=)|->/.test(body) ||
      !body.trim().endsWith(';'))return;
  const left=prefix.slice(0,scope.index);
  const local=left.slice(Math.max(left.lastIndexOf('{'),left.lastIndexOf('}'))+1);
  const declaration=local.match(/^\s*Dialog\s+(\w+)\s*=\s*new Dialog\([^;\n]*\);/m);
  if(!declaration || declaration[1]!==box ||
      new RegExp('\\b'+box+'\\s*=(?!=)').test(local.slice(declaration.index+declaration[0].length)))return;
  if(!local.includes(box+'.setContentView('))return;
  return {raw,box,origin:left.split('\n').length+1};
}

function dialogStatus(ask,files,read){
  const java=files.filter(f=>f.endsWith('.java'));
  if(!java.length || !/对话框[^。；\n]*透明状态栏/.test(ask))return new Map();
  const fail=reason=>new Map(java.map(file=>[file,edits.gap(file,'ambiguous-source',reason)]));
  const file=java[0],change=request(ask,file);
  if(java.length!==1 || !change)return fail('需明确唯一可改的对话框、透明状态栏原文行和前景色');
  let source;
  try{source=read(file).replace(/\r\n/g,'\n');}catch{return fail('点名的对话框源码无法读取');}
  const site=locate(source,change);
  if(!site)return fail('核对对话框取窗、非空范围、已有兼容接口、状态栏写入点及原文版本');
  const {win,line,dark}=change,{raw,box,origin}=site;
  const call='WindowCompat.getInsetsController('+win+', '+win+'.getDecorView()).setAppearanceLightStatusBars('+dark+');';
  const action=edits.replace(file,raw,raw+'\n'+raw.match(/^\s*/)[0]+call);
  return new Map([[file,{...action,anchors:[{file,line,text:raw.trim()}],
    choice:{file,line,origin,receiver:box+'.getWindow()',selected:call,
      reason:'复用本文件已使用的 WindowCompat，在对话框窗口设置'+(dark?'深色':'浅色')+'前景',
      excluded:'页面窗口与对话框窗口不同，保留页面采样和导航栏设置'}}]]);
}

function selfCheck(){
  const file='mobile/android/app/src/main/java/demo/Hello.java';
  const src=['import android.app.Dialog;','import android.view.Window;','import android.graphics.Color;',
    'import androidx.core.view.WindowCompat;','class Hello { void show() {','Dialog d = new Dialog(ctx);',
    'd.setContentView(view);','Window w = d.getWindow();','if (w != null) {',
    'WindowCompat.setDecorFitsSystemWindows(w, false);','  w.setStatusBarColor(Color.TRANSPARENT);','} } }'].join('\n');
  const ask='现网锚 '+file+':11 w.setStatusBarColor(Color.TRANSPARENT);。对话框设完透明状态栏后使用深色状态栏字。';
  const get=(q=ask,s=src)=>dialogStatus(q,[file],()=>s).get(file);
  const checks=[
    ['只写对话框',get()?.newText?.endsWith('getInsetsController(w, w.getDecorView()).setAppearanceLightStatusBars(true);')],
    ['反向前景',get(ask.replace('深色','浅色'))?.newText?.endsWith('StatusBars(false);')],
    ['禁止改动',!!get('不要改。'+ask)?.gap],
    ['拒绝过期位置',!!get(ask.replace(':11',':12'))?.gap],
    ['不改页面',!!get(ask,src.replace('d.getWindow','act.getWindow'))?.gap],
    ['断开非空检查',!!get(ask,src.replace('!= null','== null'))?.gap],
    ['注释不能证明归属',!!get(ask,src.replace('Dialog d','// Dialog d'))?.gap],
    ['拒绝第二写入方',!!get(ask,src.replace('} } }','bar.setAppearanceLightStatusBars(false); } } }'))?.gap]
  ].map(([name,ok])=>({name,ok}));
  return {ok:checks.every(t=>t.ok),checks};
}
module.exports={dialogStatus,selfCheck};
if(require.main===module){
  if(!process.argv.includes('--self-check'))console.log('用法：--self-check');
  else {const r=selfCheck();console.log(JSON.stringify(r));if(!r.ok)process.exitCode=1;}
}

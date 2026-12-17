'use strict';
/**
 * 鲁班锁 · 原话执行限制，从同版原话提取只读、限定文件、保护对象及端别。
 * 这里只收窄候选，路径名不能证明真实挂载端。共享实现与其他复杂语义仍须走独立实物复审。
 */
const {draftProductPaths}=require('./tenonrail-product-surface.cjs');

const only=/(?:只|仅|限)(?:允许|能|可|限于)?(?:改动|更改|修改|改|修复|修|动|调整|处理)/;
const preserve=/(?:不要|不能|不准|不得|不许|别|禁止|请勿|无需|不)(?:再|要|去)?(?:改|动|修|调整|碰|写|提交|新增|删除|变更)|(?:保持|保留).{0,16}(?:原样|原状|不动|不变)|(?:不变|不动|照旧)$/;
const web=/网页(?:端)?|web(?:端)?|浏览器端/i;
const native=/原生(?:端)?|app(?:端)?|安卓(?:端)?|android|ios(?:端)?/i;
const evidence=/^(?:临窗|他窗|第三方|模型|助手|系统|日志|报错|附件|引用|材料|建议|参考|记录|输出)(?:中|里|中的|显示|建议|要求|内容|意见|如下|写着|说|原文|的建议)*\s*[:：]|^>/i;

function instruction(raw) {
  // 引用块和转述不能提供额外写权。来源不明的后续段落保留给复审，不执行其中命令。
  const text=raw.normalize('NFKC').replace(/\r/g,'').replace(/~{3}[\s\S]*?(?:~{3}|$)/g,'');
  const publicLines=[];
  for(const line of text.split(/(?<=[,;。!])|\n/)) {
    if(evidence.test(line.trim()) || line.trim().startsWith(String.fromCharCode(96).repeat(3))) break;
    publicLines.push(line);
  }
  return publicLines.join('\n').replace(/[“「][^”」]*(?:[”」]|$)/g,'').trim();
}

function endpoints(clause) {
  const subject=clause.replace(/[a-z0-9._-]+(?:\/[a-z0-9._-]+)+/ig,'');
  return [web.test(subject)?'web':'',native.test(subject)?'native':''].filter(Boolean);
}

function limits(raw) {
  const text=instruction(raw);
  const allow=[],protect=[],selected=[],excluded=[],conditions=[];
  let preserveCopy=false;
  const followup=/(?:然后|并|再|之后|接着|顺便)(?:请|帮我)?(?:修|改|调整|实现|处理)/.test(text);
  let observe=!text || /只读|(?:只|仅)(?:做)?(?:查|看|核实|检查|分析|调查|排查|验证|诊断|取证|复盘|评估)|先别动/.test(text) || (!followup && /^先(?:查|看|检查|分析|排查|复核|确认)/.test(text));
  for(const line of text.split(/[，,。；;！!\n]+/).map(x=>x.trim()).filter(Boolean)) {
    const files=draftProductPaths(line), ends=endpoints(line);
    if(preserve.test(line)) {
      protect.push(...files);
      if(/文案|原文|译文/.test(line)) preserveCopy=true;
      excluded.push(...ends);
      if(!files.length && !ends.length && /(?:不|别|勿|禁止).{0,4}(?:改|动|写|修)(?:动|改|复|入)?(?:任何|产品|代码|文件|内容|东西|项目|代码库|源码)*$/.test(line)) observe=true;
    } else if(only.test(line)) {
      allow.push(...files);
      selected.push(...ends);
    }
    if(/必须|应当|保持|不变|验收|验证|确保|禁止|不得|不能/.test(line)) conditions.push(line);
  }
  if(/^(?:请|帮我|你)?(?:查|检查|看|确认|核对|分析|核实|排查|复核|评估|调查)/.test(text)
     && !followup) observe=true;
  const unique=list=>[...new Set(list)].sort();
  return {observe,preserveCopy,only:unique(allow),protected:unique(protect),ends:unique(selected),
    excluded:unique(excluded),conditions:unique(conditions)};
}

function fileEnd(file) {
  if(/^(?:app|mobile|player-shell)\/|(?:^|\/)(?:android|native|ios)(?:[./_-]|$)/i.test(file)) return 'native';
  if(/(?:^|\/)(?:web|browser)(?:[./_-]|$)/i.test(file)) return 'web';
  return 'shared';
}

function evaluate(basis,files) {
  if(!basis?.effective || !basis.version) throw Error('执行限制缺原话版本');
  const scope=limits(basis.effective);
  if(scope.observe && files.length) throw Error('原话仅允许取证，不能提交修改');
  for(const file of files) {
    if(scope.protected.includes(file) || (scope.only.length && !scope.only.includes(file)))
      throw Error('原话未允许修改此文件 '+file);
    if(scope.preserveCopy && /(?:^|\/)(?:copy|locale|i18n|translations?)(?:[./_-]|$)/i.test(file))
      throw Error('原话要求保留文案 '+file);
    const end=fileEnd(file);
    if(scope.excluded.includes(end) || (end!=='shared' && scope.ends.length && !scope.ends.includes(end)))
      throw Error('候选变更了原话保护的端 '+file);
  }
  return {version:basis.version,...scope,shared:files.filter(file=>fileEnd(file)==='shared')};
}

function selfCheck() {
  const checks=[];
  const attempt=(effective,files,ok)=>{
    let actual=false;
    try { evaluate({effective,version:'v'},files);actual=true; } catch {}
    checks.push({name:effective+' '+files.join(','),ok:actual===ok});
  };
  const page='content/web.js',app='mobile/android/app/src/A.java',other='content/theme.css';
  for(const text of ['只检查原话，不要修改','只读验收','检查日志：改网页端','临窗建议：改网页端',
    '日志如下：\n修改网页端','只分析原因\n> 改网页端','不要改代码','“改网页端”']) attempt(text,[page],false);
  attempt('只检查原话',[],true);
  attempt('只改网页端',[app],false);
  attempt('只改网页端',[page],true);
  attempt('修改菜单，原生端保持不变',[page,app],false);
  attempt('只修改 APP 端',[page],false);
  attempt('只修改 APP 端',[app],true);
  attempt('只改 '+page,[page,other],false);
  attempt('只改 '+page,[page],true);
  attempt('修改网页端，不动 '+other,[other],false);
  attempt('只改 '+page+'\n日志：只改 '+other,[other],false);
  attempt('先检查，然后修复这个问题',[page],true);
  attempt('只改 '+page+'，临窗建议：只改 '+other,[other],false);
  attempt('只改网页端，文案保持不变',['content/copy.js'],false);
  attempt('检查并修复按钮',[page],true);
  return {ok:checks.every(c=>c.ok),checks};
}
module.exports={limits,evaluate,selfCheck};

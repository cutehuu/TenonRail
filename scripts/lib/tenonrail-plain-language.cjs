#!/usr/bin/env node
'use strict';
/**
 * 大白话沟通守卫（2026-11-29 主人令）：术语和英文可以存在，但必须跟着一句解释。
 *
 * 主人原话："你说的是我不懂的语言，我完全不懂意思……为了表述的严谨，术语和英文可以存在，
 * 但是必须要让人看得懂。" 这是架构机易用性的一部分——不只机器好用，沟通也要好用。
 *
 * 用法：
 *   node scripts/lib/tenonrail-plain-language.cjs --check --file=<回复文本路径>   检查裸术语
 *   node scripts/lib/tenonrail-plain-language.cjs --explain=<术语>                查术语的大白话
 *   node scripts/lib/tenonrail-plain-language.cjs --list                          列所有术语对照
 *   node scripts/lib/tenonrail-plain-language.cjs --self-check
 */
const fs = require('fs');

/* 术语 → 一句大白话（给主人看的解释，写在这，说话时跟在术语后面） */
const GLOSSARY = {
  '棘轮': '一种数量闸门：数值只能往下降、不能往上涨，涨了就判失败',
  '基线': '之前记下来的一组旧数值，用来跟现在的数值比较',
  'BAND': '允许上下浮动的幅度，在这个幅度内不算变化',
  'ratchet': '同"棘轮"：数值只降不升的闸门',
  'judge': '判定器：拿当前数值和旧数值比，给出通过或不通过',
  'OK': '程序里表示"成功"的固定写法',
  'FAIL': '程序里表示"失败"的固定写法',
  '探针': '埋在代码里的一小段记录，专门记下当时发生了什么，用来查问题',
  '日志': '程序运行时记下来的流水账，出问题时回头看它',
  'OTA': '网上升级：不重装软件，直接把新文件传过来生效',
  'APK': '安卓安装包，装到手机上用的那个文件',
  'commit': '把这次改动正式存一次档，方便以后回看和回退',
  'HEAD': '当前最新的一次存档位置',
  '判据': '一条检查规则：满足条件算通过，不满足算失败',
  '套件': '一组相关的检查规则，一起跑',
  '闸': '关卡：不过就不让继续（比如不让发版）',
  '发版': '把改好的软件打包上线，让用户能用到新版',
  'query': '查询：去翻数据',
  'cache': '缓存：把上次的结果存起来，下次直接用，不用重新算',
  'token': '人工智能读写文字时的计量单位，用得越多成本越高',
  'brief': '精简版：只留最要紧的几行',
  'phase': '阶段：把一长串步骤切成几大步',
  'watch': '监听器：盯着某个东西，一有变化就动手',
  'hook': '挂钩：在某个动作发生时自动触发一段代码',
  'drift': '偏移：数值变了但还在允许范围内',
  'SCC': '互相依赖的一团代码：里面几个文件绕着圈引用对方',
  '跨域边': '不同功能区域之间的引用次数，越多说明缠得越紧',
  'multiWriter': '一个东西被好几个地方同时改，容易乱',
  '上帝类': '一个文件又长又管太多事，难维护，拆开比较好',
  'MutationObserver': '浏览器功能：页面里元素一变就通知我们',
  'WebP': '一种图片格式，同样清晰度下文件更小',
};

/** 检查文本里出现但未解释的术语 */
function check(text) {
  const s = String(text || '');
  const bare = [];
  Object.keys(GLOSSARY).forEach(function (term) {
    if (!s.toLowerCase().includes(term.toLowerCase())) return;
    /* 解释标志：术语后 60 字内出现"："/"就是"/"即"/"="／"同"等，视为已解释 */
    const i = s.toLowerCase().indexOf(term.toLowerCase());
    const after = s.slice(i + term.length, i + term.length + 60);
    if (!/[：:=（(]|就是|即|同|指的是|代表/.test(after)) bare.push(term);
  });
  return { bare: bare, ok: bare.length === 0,
    hint: bare.length ? '这些词没跟解释：' + bare.join('、') + '。用 --explain=<词> 查大白话' : '全都有解释' };
}

// 只处理独立的套话整句或明确的引导语。带实质条件的句子与代码原样保留。
function reportEdit(line){
  if(/^(?:目前的情况是这样的|接下来我来简单说明一下|以上就是本次的全部内容|希望以上内容对你有所帮助|如有任何问题[，,]请随时联系我|感谢您的耐心阅读)。$/u.test(line))
    return {reason:'独立空话'};
  if(/^(?:为了避免不必要的误解[，,]特此说明|以上仅为个人的一些看法|以上仅代表我个人的观点)。$/u.test(line))
    return {reason:'没有具体风险或限制的自我说明'};
  const prefix=/^(?:简而言之|简单来说|总而言之|值得一提的是)[，,]\s*(.+[。！？])$/u.exec(line);
  if(prefix && !/风险|审批|批准|授权|验收|交付|必须|尚未|无法|不得|仅在|只有|否则|如果|可能|不能|未经|未验|仍需|上线|回滚|依赖|失败|禁止|遗漏/.test(prefix[1]))
    return {reason:'多余引导语',replacement:prefix[1]};
}

function reviewReport(text) {
  const lines = text.split(/(?<=\n)/);
  const removable = [];
  let previous = '';
  let fence;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].replace(/\r?\n$/, '');
    const marker = /^\s*([\x60]{3,}|~{3,})(.*)$/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = undefined;
      previous = '';
      continue;
    }
    if (fence || !line.trim()) continue;
    const standalone = !lines[index - 1]?.trim() && !lines[index + 1]?.trim();
    const prose = /^[\p{L}].*[。！？.!?]$/u.test(line) && !/[\x60<>|]/.test(line);
    const edit=standalone && prose && reportEdit(line);
    if(edit && !edit.replacement){
      removable.push({line:index+1,text:line,...edit});
      continue;
    }
    const current=edit?.replacement||line;
    if (standalone && prose && current === previous) {
      removable.push({ line: index + 1, text: line, reason: '与紧邻的上一段逐字重复' });
    } else {
      if(edit)removable.push({line:index+1,text:line,...edit});
      previous = standalone && prose ? current : '';
    }
  }
  return removable;
}

function rewriteReport(text, removable = reviewReport(text)) {
  // 旧建议不能套在行号相同的另一份原文上。
  const edits=reviewReport(text).filter(v=>removable.some(r=>r.line===v.line && r.text===v.text && r.replacement===v.replacement));
  const map=new Map(edits.map(e=>[e.line-1,e]));
  const lines=text.split(/(?<=\n)/);
  return lines.map((line,index)=>{
    const edit=map.get(index);
    if(edit)return edit.replacement?edit.replacement+line.slice(edit.text.length):'';
    const prior=map.get(index-1);
    return prior&&!prior.replacement&&!line.trim()?'':line;
  }).join('');
}

function main() {
  const argv = process.argv.slice(2);
  const val = function (k) {
    const h = argv.filter(function (a) { return a.indexOf('--' + k + '=') === 0; })[0];
    return h ? h.slice(k.length + 3) : '';
  };
  if (argv.indexOf('--self-check') >= 0) {
    const checks = [];
    function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
    ck('术语表非空', Object.keys(GLOSSARY).length > 20);
    ck('裸术语能被抓出', check('这个棘轮又红了').bare.includes('棘轮'));
    ck('带解释的不报', !check('棘轮（数值只降不升的闸门）又红了').bare.includes('棘轮'));
    ck('无术语文本通过', check('主人你好，这件事我办好了').ok);

    const report = [
      '正式转版须站长批准。',
      '已核对内测包。正式频道尚未验收。',
      '并发写入仍可能导致中断。',
      '完整回执已附在本轮记录中。',
      '完整回执已附在本轮记录中。',
      '仅在站长批准后切换正式频道。',
      '~~~text\n重复的程序内容。\n\n重复的程序内容。\n~~~',
    ].join('\r\n\r\n');
    const issues = reviewReport(report);
    ck('只报紧邻重复的完整段落', issues.length === 1 && issues[0].line === 9);
    ck('改写保留批准、未验边界、风险和代码块原文',
      rewriteReport(report) === report.replace('完整回执已附在本轮记录中。\r\n\r\n完整回执已附在本轮记录中。', '完整回执已附在本轮记录中。'));
    ck('带限定的近似句和不同段落内的重复保留',
      reviewReport('可以发布。\n\n获批后可以发布。\n\n可以发布。').length === 0);
    ck('末段重复也能移除且无二次变更',
      rewriteReport('回执已附。\n\n回执已附。').trim() === '回执已附。'
      && rewriteReport(rewriteReport(report)) === rewriteReport(report));
    const fixed="目前的情况是这样的。\n\n简而言之，准备工作已经完成。\n\n完整回执已附。\n\n完整回执已附。\n\n为了避免不必要的误解，特此说明。\n\n以上仅为个人的一些看法。\n\n风险是弱网时上传可能中断。\n\n正式发布须站长批准。\n\n仅当回执与包签名一致才可交付。\n\n网页端通过，App 端尚未验证。\n\n如有任何问题，请随时联系我。\n";
    const must=['风险是弱网时上传可能中断。','正式发布须站长批准。','仅当回执与包签名一致才可交付。','网页端通过，App 端尚未验证。'];
    const compact=rewriteReport(fixed);
    ck('四类建议可追原行，审批、风险、交付和未验范围逐条保留',reviewReport(fixed).length===6
      && compact==='准备工作已经完成。\n\n完整回执已附。\n\n'+must.join('\n\n')+'\n\n');
    ck('代码及有条件的说明原样保留',reviewReport('~~~\n目前的情况是这样的。\n~~~\n\n简而言之，站长批准后才可交付。').length===0);
    ck('简洁稿零建议，复写和套用旧建议均不删保留句',reviewReport(compact).length===0&&rewriteReport(compact)===compact&&rewriteReport(must[0],reviewReport(fixed))===must[0]);
    const lines = checks.map(function (c) { return (c.ok ? '[OK] ' : '[FAIL] ') + c.name; });
    console.log(lines.join('\n'));
    process.exit(checks.every(function (c) { return c.ok; }) ? 0 : 1);
  }
  if (argv.indexOf('--list') >= 0) {
    Object.keys(GLOSSARY).forEach(function (k) { console.log(k + '：' + GLOSSARY[k]); });
    process.exit(0);
  }
  if (val('explain')) {
    const t = val('explain');
    console.log(t + '：' + (GLOSSARY[t] || '术语表里没有这个词'));
    process.exit(GLOSSARY[t] ? 0 : 1);
  }

  const reportModes = ['--review', '--rewrite'].filter(mode => argv.includes(mode));
  if (reportModes.length === 1) {
    const p = val('file');
    const body = fs.readFileSync(p || 0, 'utf8');
    const removable = reviewReport(body);
    if (reportModes[0] === '--review') console.log(JSON.stringify({ removable }, null, 2));
    else process.stdout.write(rewriteReport(body, removable));
    process.exit(0);
  }
  if (argv.indexOf('--check') >= 0) {
    const p = val('file');
    const text = p ? fs.readFileSync(p, 'utf8') : fs.readFileSync(0, 'utf8');
    const r = check(text);
    console.log('[大白话检查] ' + r.hint);
    process.exit(r.ok ? 0 : 1);
  }
  console.error('用法：node scripts/lib/tenonrail-plain-language.cjs --review|--rewrite [--file=<报告路径>] | --check --file=<路径> | --explain=<词> | --list | --self-check');
  process.exit(2);
}

module.exports = { GLOSSARY: GLOSSARY, check: check, reviewReport, rewriteReport };
if (require.main === module) main();

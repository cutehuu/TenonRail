'use strict';
/**
 * 鲁班锁 · 直写候选检查，预验语法与在册套件引用并定位改动范围。
 * 只读候选文本，不执行候选，不提交、不签发完工结论。
 */
const vm = require('node:vm');
const {redact} = require('./tenonrail-redact.cjs');

// 与 CommonJS 的函数包装一致。只编译正文，保留顶层 return、hashbang 和模块参数约束。
function syntaxProblem(rel, content) {
  try {
    if (/\.cjs$/i.test(rel)) {
      vm.compileFunction(content, ['exports','require','module','__filename','__dirname'], {filename:rel});
    } else if (/\.json$/i.test(rel)) {
      JSON.parse(content.replace(/^\uFEFF/, ''));
    } else if (/\.m?js$/i.test(rel)) {
      // .js 可能是 ESM，沿用独立语法检查，不套用 CJS 规则。
      const checked = require('./tenonrail-safe-patch.cjs').syntaxCheck(rel, content);
      if (!checked.ok) throw Error(checked.why);
    }
    return null;
  } catch (error) {
    const position = String(error.stack || '').split('\n')[0].match(/:(\d+)(?::\d+)?$/);
    const line = position ? ' 第' + position[1] + '行' : '';
    return {ok:false, code:'candidate-syntax', path:rel,
      why:rel + line + ' 候选语法检查失败 ' + redact(error.message).slice(0,200)};
  }
}

function inspectSelfCheck(rel, content) {
  const hints = require('../tenonrail-selfcheck-lint.cjs').lintText(content).hits || [];
  if (!hints.length) return;
  console.error('[自检体检] ' + rel + ' 候选有 ' + hints.length + ' 处疑似项（只提示，不拦）');
  for (const hit of hints.slice(0,5)) console.error('  [' + hit.rule + '] ' + redact(hit.text));
}

function droppedRegisteredSuites(before, next, book) {
  const localReq = /\brequire\(\s*['"]\.\/(local\/[\w.-]+\.cjs)['"]\s*\)/g;
  const paths = source => new Set(Array.from(source.matchAll(localReq), match => 'regression/' + match[1]));
  const previous = paths(before);
  const candidate = paths(next);
  const entries = (book.incloud || []).concat((book.localOnly || []).map(item => typeof item === 'string' ? item : item.path));
  return entries.filter(rel => previous.has(rel) && !candidate.has(rel));
}

function describeChange(rel, before, content) {
  const oldLines = before === null ? [] : before.split(/\r?\n/);
  const newLines = content.split(/\r?\n/);
  let pfx = 0;
  while (pfx < oldLines.length && pfx < newLines.length && oldLines[pfx] === newLines[pfx]) pfx += 1;
  let sfx = 0;
  while (sfx < oldLines.length - pfx && sfx < newLines.length - pfx
    && oldLines[oldLines.length - 1 - sfx] === newLines[newLines.length - 1 - sfx]) sfx += 1;
  const oldMid = oldLines.length - pfx - sfx;
  const newMid = newLines.length - pfx - sfx;
  const place = before === null ? ('新建 ' + newLines.length + ' 行')
    : (oldMid === 0 && newMid === 0 ? '无实质差异'
      : ('替换点 L' + (pfx + 1) + '：删 ' + oldMid + ' 行 / 增 ' + newMid + ' 行'));
  return '[修改口] ' + rel + '：' + oldLines.length + '行 → ' + newLines.length + '行；' + place;
}

function selfCheck() {
  const check = (content,rel='scripts/entry.cjs') => syntaxProblem(rel,content);
  const cases = [
    ['拒绝非法 CJS 和重复模块参数', check('module.exports = ;')?.code==='candidate-syntax'
      && check('let require = 2;')?.code==='candidate-syntax'],
    ['合法脚本只编译，绝不运行正文', !check('#!/usr/bin/env node\nthrow Error("不可执行");\nreturn 1;')],
    ['JSON 解析失败与合法 BOM 输入', check('{"v":}', 'a.json')?.code==='candidate-syntax'
      && !check('\uFEFF{"v":true}', 'a.json')],
    ['文档不套用程序语法', !check('module.exports = ;', 'docs/note.md')],
    ['只定位变化的中段', describeChange('a','1\r\n2\r\n3','1\nx\n3').includes('L2：删 1 行 / 增 1 行')],
    ['删除已登记套件引用会报出原件', droppedRegisteredSuites("require('./local/a.cjs')", '',
      {incloud:['regression/local/a.cjs']})[0]==='regression/local/a.cjs']
  ];
  return {ok:cases.every(([,ok])=>ok), checks:cases.map(([name,ok])=>({name,ok}))};
}
if (require.main===module) {
  if (process.argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    for (const c of r.checks) console.log((c.ok?'[OK] ':'[FAIL] ')+c.name);
    process.exitCode = r.ok ? 0 : 1;
  } else console.log('直写者候选检查，命令行仅支持 --self-check');
}
module.exports = {syntaxProblem, inspectSelfCheck, droppedRegisteredSuites, describeChange, selfCheck};

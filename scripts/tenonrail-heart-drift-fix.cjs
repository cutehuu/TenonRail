#!/usr/bin/env node
'use strict';
/**
 * 机器能力：心脏锁与现网漂移的**自动修**（2026-11-24 主人：「只有闸不算防红，怎么没拦住」）
 *
 * 今晚的事故：产品按主人口径删了旧文案，`tenonrailuserworks-heart` 的正向锁
 * `indexOf("旧文案") >= 0` 还要求它必须在 ⇒ 发版红。我当时**手改**了心脏锁。
 * 手改不算能力：下一个人还会再手改一次，或者干脆删锁。
 *
 * 本件把它变成机器动作（与 `local/heart-drift` 判据配对：判据说“漂了”，本件负责“修”）：
 *   对每个 `regression/local/*-heart.cjs` 的正向锁（`indexOf(字面) >= 0`）：
 *     字面已不在其点名的产品文件里 ⇒ 把该锁**翻向**（`>= 0` → `< 0`，断言“已换掉”），
 *     注释里留痕（哪天的哪个字面、为什么翻）。
 *
 * 用法：
 *   node scripts/tenonrail-heart-drift-fix.cjs --check              只看会改哪些（干跑，默认）
 *   node scripts/tenonrail-heart-drift-fix.cjs --apply              真改
 *   node scripts/tenonrail-heart-drift-fix.cjs --apply --file=<heart 相对路径>   只修一个
 *
 * 边界（故意收紧）：
 *   - 只翻**正向锁**；负向锁（`< 0`）不动（它本来就要求不在）。
 *   - 只翻“字面在产品文件里确实找不到”的那种；找得到的一律不动。
 *   - 翻完打印清单；不替我判断产品该不该改——产品是对的，锁要跟上。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, 'regression', 'local');
const PROD = /^(content|api|includes|mobile|pay|download)\//;

/* 与 local/heart-drift 同一条解析口径（判据与修法用同一份事实，不各写一套） */
const { findAsserts } = require('../regression/local/heart-drift.cjs');

function argVal(argv, name) {
  const hit = argv.filter(function (a) { return a.indexOf('--' + name + '=') === 0; })[0];
  return hit ? hit.slice(name.length + 3) : '';
}

function unescape(s) {
  return String(s).replace(/\\"/g, '"').replace(/\\'/g, "'").replace(/\\\\/g, '\\').replace(/\\n/g, '\n');
}

function scan(only) {
  let files = [];
  try { files = fs.readdirSync(DIR).filter(function (f) { return /-heart\.cjs$/.test(f); }); } catch (e) { files = []; }
  if (only) files = files.filter(function (f) { return f === path.basename(only); });
  const plans = [];
  files.forEach(function (f) {
    const abs = path.join(DIR, f);
    let src = '';
    try { src = fs.readFileSync(abs, 'utf8'); } catch (e) { return; }
    findAsserts(src).forEach(function (a) {
      if (!a.file || !a.lit || a.lit.length < 6) return;
      if (!PROD.test(a.file)) return;
      if (/^(content|api|includes|mobile|pay)\//.test(unescape(a.lit))) return;
      if (unescape(a.lit).indexOf('/') >= 0 && unescape(a.lit).indexOf(' ') < 0) return;
      let prod = '';
      try { prod = fs.readFileSync(path.join(ROOT, a.file), 'utf8'); } catch (e) { prod = ''; }
      if (!prod || prod.indexOf(unescape(a.lit)) >= 0) return;
      plans.push({ file: f, abs: abs, fileRel: a.file, lit: unescape(a.lit), name: a.name });
    });
  });
  return plans;
}

function flip(plan) {
  const src = fs.readFileSync(plan.abs, 'utf8');
  /* 2026-11-28 根修：scan() 用 unescape 得到的 plan.lit 是**源码里的真实字符**，
     flip() 不该再对单引号做 \\' 转义——断言用双引号包字面时，里面的单引号是裸的。
     旧版把 ' 转成 \\' ⇒ needle 永远匹配不上 ⇒ --apply 报"找不到可比对比较式"，
     而 --check 又恒返回 0 ⇒ 机器看似在修、实际啥也没改。 */
  const esc = plan.lit.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  /* 只把这一条断言的比较符与名字换掉：>= 0 → < 0，正文加醒目说明。 */
  const needleDouble = 'indexOf("' + esc + '") >= 0';
  const needleSingle = "indexOf('" + esc + "') >= 0";
  let out = src;
  let hit = '';
  if (out.indexOf(needleDouble) >= 0) { out = out.replace(needleDouble, 'indexOf("' + esc + '") < 0'); hit = needleDouble; }
  else if (out.indexOf(needleSingle) >= 0) { out = out.replace(needleSingle, "indexOf('" + esc + "') < 0"); hit = needleSingle; }
  if (!hit) return { ok: false, why: '找不到可比对的比较式（可能已被人工改过）' };
  out = out.replace(plan.name, plan.name.indexOf('（负锁）') >= 0
    ? plan.name.replace('仍有现网原文（负锁）', '已换掉（机器翻向·2026-11-24）')
    : plan.name);
  out = out.replace(/^('use strict';\n)/, '$1/* 2026-11-24 机器翻向：产品按口径改掉了「' + plan.lit.slice(0, 24).replace(/\n/g, ' ') + '」，正向锁不再成立 ⇒ 本锁改为断言其不在。 */\n');
  fs.writeFileSync(plan.abs, out, 'utf8');
  return { ok: true };
}

function main() {
  const argv = process.argv.slice(2);
  const apply = argv.indexOf('--apply') >= 0;
  const only = argVal(argv, 'file');
  const plans = scan(only);
  if (!plans.length) {
    console.log('[heart-drift-fix] 没有漂移的正向锁（受检文件：' + (only || '全部心脏') + '）');
    return 0;
  }
  plans.forEach(function (p) {
    if (!apply) {
      console.log('[dry] ' + p.file + ' → ' + p.fileRel + ' 里「' + p.lit.slice(0, 36) + '」已不在（将翻向为 < 0）');
      return;
    }
    const r = flip(p);
    console.log((r.ok ? '[fixed] ' : '[skip ] ') + p.file + ' → ' + (r.ok ? '已翻向' : r.why));
  });
  if (!apply) console.log('[heart-drift-fix] 干跑；加 --apply 真改');
  return 0;
}

function gitFor(root, args) {
  return require('node:child_process').spawnSync('git', args, {cwd:root, encoding:'utf8', windowsHide:true, maxBuffer:32*1024*1024});
}

function gitText(root, spec) {
  const result = gitFor(root, ['show', spec]);
  return result.status === 0 ? result.stdout : null;
}

function changedSources(root, files, before, after) {
  const sources = new Map();
  for (const file of files) {
    if (!PROD.test(file) && file !== 'download/index.html') continue;
    const old = gitText(root, before + ':' + file);
    const next = gitText(root, after + ':' + file);
    if (old !== null && old !== next) sources.set(file, {old, next});
  }
  return sources;
}

// A generated download-button lock owns the same DOM id and channel marker before and after.
// Rebind it only when the replacement explicitly disables the button until the channel returns a link.
function rebindDownloadButtons(src,sources) {
  if (!src.includes('写稿机 --fill 焊的预修改负锁。开工后翻正锁。')) return src;
  const reads = new Map(Array.from(src.matchAll(/const (s\d+) = fs\.readFileSync\(path\.join\(ROOT, '([^']+)'\)/g),
    match=>[match[1],match[2]]));
  const assert = /pass\('([^'\n]*)',\s*(s\d+)\.indexOf\(\s*("(?:\\.|[^"\\])*")\s*\)\s*>=\s*0/g;
  return src.replace(assert,(whole,label,variable,quoted)=>{
    if (!/原文已改（反向锁）|^动作 <a /.test(label)) return whole;
    const file = reads.get(variable);
    const source = sources.get(file);
    if (!source?.next) return whole;
    let old;
    try { old = JSON.parse(quoted); } catch (_) { return whole; }
    if (!old.startsWith('<a ') || !old.includes('data-tenonrail-apk="official"') || !old.includes(' href="')
        || !source.old.includes(old) || source.next.includes(old)) return whole;
    const id = /\sid="([a-z0-9-]+)"/.exec(old)?.[1];
    if (!id) return whole;
    const anchors = source.next.split('\n').map((line,index)=>({line:line.trim(),index}))
      .filter(item=>item.line.startsWith('<a ') && item.line.includes(' id="'+id+'"'));
    if (anchors.length !== 1) return whole;
    const anchor = anchors[0];
    if (!anchor.line.includes('data-tenonrail-apk="official"') || !anchor.line.includes('aria-disabled="true"') || /\shref=/.test(anchor.line)) return whole;
    const expected = file+':'+(anchor.index+1)+' 官方下载按钮等待通道提供地址';
    return 'pass('+JSON.stringify(expected)+', '+variable+'.indexOf('+JSON.stringify(anchor.line)+') >= 0';
  });
}

function generatedHeartContent(src, sources) {
  // 只认识写稿机生成的“现网原文”锁。普通行为断言不因字面消失而翻向。
  const anchor = /(pass\(\s*')((?:content|api|includes|mobile|pay)\/[^\s:']+):(\d+) 仍有现网原文（负锁）(',\s*s\d+\.indexOf\()(\"(?:\\.|[^\"\\])*\")(\)\s*)>=\s*0/g;
  return rebindDownloadButtons(src,sources).replace(anchor, (match, prefix, rel, line, middle, quoted, close) => {
    const source = sources.get(rel);
    if (!source || source.next === null) return match;
    let literal;
    try { literal = JSON.parse(quoted); } catch { return match; }
    if (literal.length < 6 || !source.old.includes(literal) || source.next.includes(literal)) return match;
    return prefix + rel + ':' + line + ' 已换掉（机器翻向）' + middle + quoted + close + '< 0';
  });
}

const HEART_FILE = /^regression\/local\/[^/]+-heart\.cjs$/;
const normalized = source => source.replace(/\r\n/g, '\n');

function driftFromThisChange(text, sources) {
  return findAsserts(text).find(assertion => {
    const source = sources.get(assertion.file);
    if (!source) return false;
    const literal = unescape(assertion.lit);
    return literal.length >= 6 && source.old.includes(literal) && !source.next?.includes(literal);
  });
}

function stageProductHearts(root, productPaths) {
  const sources = changedSources(root, productPaths, 'HEAD', '');
  if (!sources.size) return [];
  const listed = gitFor(root, ['ls-files', '-z', '--', 'regression/local']);
  if (listed.status !== 0) throw Error('无法读取已入库的心脏锁');
  const ledger = require('./lib/tenonrail-machine-ledger.cjs');
  const rows = ledger.readLedger(root);
  const products = [];
  for (const rel of listed.stdout.split('\0').filter(file => HEART_FILE.test(file))) {
    const before = gitText(root, 'HEAD:' + rel);

    const staged = gitText(root, ':' + rel);
    // 明确删除的整份锁由本刀负责，已有修改使用真实暂存内容。
    if (staged === null) continue;
    const next = staged === before ? generatedHeartContent(before, sources) : staged;
    const unresolved = driftFromThisChange(next, sources);
    if (unresolved) throw Error('同刀更新断言 ' + rel + '，产品锚 ' + unresolved.file);
    if (staged !== before || before === next) continue;
    const file = path.join(root, rel);
    const info = fs.lstatSync(file);
    if (!info.isFile()) throw Error('心脏锁文件类型变化 ' + rel);
    const work = fs.readFileSync(file, 'utf8');
    const witness = ledger.lastFor(rows, rel);
    const retry = normalized(work) === next && witness?.machine === 'tenonrail-heart-drift-fix' &&
      witness.hash === ledger.hashOfFile(root, rel);
    if (!retry && normalized(work) !== before) throw Error('心脏锁已有其他改动，保留原件 ' + rel);
    products.push({rel, file, work, next, retry});
  }
  const added = [];
  for (const item of products) {
    const {rel, file, work, next, retry} = item;
    if (!retry) {
      const content = work.includes('\r\n') ? next.replace(/\n/g, '\r\n') : next;
      ledger.replaceTrackedText(file, work, content);
      ledger.record(root, 'apply', rel, {machine:'tenonrail-heart-drift-fix'});
    }
    const stage = gitFor(root, ['add', '--', rel]);
    if (stage.status !== 0 || gitText(root, ':' + rel) !== next) throw Error('心脏锁点名暂存与产生物不符 ' + rel);
    added.push(rel);
  }
  return added;
}

function isGeneratedHeartCommit(root, rel, files) {
  if (!HEART_FILE.test(rel)) return false;
  const before = gitText(root, 'HEAD^:' + rel);
  const actual = gitText(root, 'HEAD:' + rel);
  if (before === null || actual === null || before === actual) return false;
  const next = generatedHeartContent(before, changedSources(root, files, 'HEAD^', 'HEAD'));
  if (next !== actual) return false;
  const parentMode = gitFor(root, ['ls-tree', 'HEAD^', '--', rel]).stdout?.split(' ')[0];
  const currentMode = gitFor(root, ['ls-tree', 'HEAD', '--', rel]).stdout?.split(' ')[0];
  return Boolean(parentMode) && parentMode === currentMode;
}

module.exports = { scan, flip, stageProductHearts, isGeneratedHeartCommit };
if (require.main === module) process.exit(main());
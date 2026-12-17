'use strict';

/**
 * 行号零件。审结与稿里的 path:line 漂了，就按引号到目标文件里找唯一那一行，把行号改准。
 * 引号对上不止一行，或一行都没有，就不猜。不改产品文件。
 * 闸门看的是引用行上下各 3 行。窗口里已经有这句引文，就不动。
 *
 * 2026-11-17：原先只钉审结（docs/wip/<base>-review.md），稿本身（docs/wip/_drafts/<base>.md）
 * 的锚漂了要人手改——今晚就手改了一次。现在两个面都钉，稿被改动时同笔记一笔
 * `renew` 到机器写账，否则提交会被「手改稿」判死（哈希不符）。
 */

const fs = require('fs');
const path = require('path');
const ledger = require('../tenonrail-machine-ledger.cjs');

const CITE_RE = /((?:[\w.\-\u4e00-\u9fff]+\/)+[\w.\-\u4e00-\u9fff]+\.[A-Za-z0-9]+):(\d+)/;
const QUOTE_RE = /`([^`]{8,200})`/g;
// 反引号里就是 `path:line` 自身时，它不是「原文」，是锚的另一种写法。
// 2026-11-16n 实证：审结把锚反引起来（`` `x.cjs:394` ``）后，这一整段被当成引文去正文找，
// 永远 0 命中 ⇒ 自打「对不上唯一行」。与 `tenonrail-draft-anchors.cjs` 的第 ② 条同口径。
const CITE_SELF_RE = /^[\w.\-\u4e00-\u9fff\/]+\.[A-Za-z0-9]+:\d+(-\d+)?$/;

function reviewRel(planRel) {
  const base = path.basename(String(planRel || '')).replace(/\.md$/i, '');
  return 'docs/wip/' + base + '-review.md';
}

function windowHas(lines, line, quote) {
  if (!line || line < 1 || line > lines.length) return false;
  const from = Math.max(0, line - 4);
  const to = Math.min(lines.length, line + 3);
  return lines.slice(from, to).join('\n').indexOf(quote) >= 0;
}

function quoteLines(lines, quote) {
  const hits = [];
  lines.forEach(function (row, i) {
    if (row.indexOf(quote) >= 0) hits.push(i + 1);
  });
  return hits;
}

/** 活路「不改」且无落刀步的文件：不自动「补原文」（仅提示级跳过，不占交付尾巴）。 */
function driftContextFromPlan(planMd) {
  const noChange = {};
  const landFiles = {};
  const replacements=[];
  if (!planMd) return { noChange: noChange, landFiles: landFiles };
  const planSection = require('../tenonrail-plan-section.cjs');
  const liveSec = planSection.sectionBody(planMd, /活路/);
  try {
    const { liveCites } = require('../tenonrail-plan-live.cjs');
    liveCites(liveSec).forEach(function (c) {
      if (c.mark === '不改') noChange[c.file] = 1;
    });
  } catch (e) { /* 夹具可无活路 */ }
  try {
    const { parseLand } = require('../tenonrail-knife-machine.cjs');
    const land=parseLand(planMd,[]);
    for (const s of land.steps || []) {
      if (s.file) landFiles[s.file]=1;
    }
    if (!land.problems?.length && land.steps?.length
        && require('../tenonrail-draft-check.cjs').headOpened(planMd)
        && land.steps.every(s=>s.file && s.op==='replace' && s.count===1
          && s.oldText?.trim() && s.newText?.trim() && s.oldText!==s.newText)) {
      replacements.push(...land.steps);
    }
  } catch (e) { /* 无落刀正文 */ }
  return { noChange,landFiles,replacements };
}

// 已开刀件的原始交接标题对应开刀前的行。只在本件的每个替换块都可唯一反推时使用。
function verifiesPriorAnchor(body,steps,file,line,quote) {
  const edits=(steps || []).filter(s=>s.file===file);
  if (!edits.length || !quote || !edits.some(s=>s.oldText.split(/\r?\n/).some(x=>x.trim()===quote.trim()))) return false;
  let text=body.join('\n');
  for (const edit of edits.reverse()) {
    const before=edit.oldText.replace(/\r\n/g,'\n');
    const after=edit.newText.replace(/\r\n/g,'\n');
    const pos=text.indexOf(after);
    if (pos<0 || pos!==text.lastIndexOf(after)) return false;
    text=text.slice(0,pos)+before+text.slice(pos+after.length);
    if (text.indexOf(before)!==text.lastIndexOf(before)) return false;
  }
  return text.split('\n')[line-1]?.trim()===quote.trim();
}

/** 对一份已按 \n 拆行的文本原地钉锚。返回 {notes, changed, bad}。 */
function driftLines(root, lines, opts) {
  opts = opts || null;
  const notes = [];
  let changed = false;
  let bad = false;
  const cache = {};
  function bodyOf(fileRel) {
    if (Object.prototype.hasOwnProperty.call(cache, fileRel)) return cache[fileRel];
    if (fileRel.split('/').some(p=>p==='..' || !p)) return null;
    const owner=!path.relative(root,path.resolve(__dirname,'../../..'))
      && require('../tenonrail-product-surface.cjs').isDraftProductPath(fileRel)
      ? require('../tenonrail-paths.cjs').projectHome() : root;
    if (!owner) return null;
    const fileAbs = path.join(owner, fileRel.split('/').join(path.sep));
    cache[fileRel] = fs.existsSync(fileAbs) && fs.statSync(fileAbs).isFile()
      ? fs.readFileSync(fileAbs, 'utf8').replace(/\r\n/g, '\n').split('\n')
      : null;
    return cache[fileRel];
  }
  for (let i = 0; i < lines.length; i++) {
    // Markdown 表格转义竖线。仅还原表格语法这一层，不改代码围栏、普通反斜线或源文件。
    const table = /^\s*\|/.test(lines[i]);
    const decode = value => require('../tenonrail-draft-anchors.cjs').sourceQuote(value,lines,i);
    // 旧版将正文连同行锚截到 160 字，可能在反引号中间断开。仅在同一行有完整重复锚、
    // 残引逐字为其前缀、且指定行确有完整引文时，才能恢复这条机械截断。
    if (table && lines[i].includes('根因已确认：')) {
      lines[i] = lines[i].replace(/(；现网锚 )([\w./-]+):(\d+) `([^`\r\n]+?)。锚 `\2:\3` `([^`\r\n]+)`/g,
        (whole, mark, file, n, prefix, quote) => {
          if (!/^(?:content|api|includes|mobile|pay|download|share|legal)\//.test(file)
              || file.split('/').some(p=>!p || p==='..' || p==='.')) return whole;
          const src = bodyOf(file);
          if (!src || !prefix.trim()
              || !quote.startsWith(prefix) || !src[Number(n)-1]?.includes(decode(quote))) return whole;
          changed = true;
          notes.push('[行号] 已核实并补全同一引文 '+file+':'+n);
          return mark+file+':'+n+' `'+quote+'`。锚 `'+file+':'+n+'` `'+quote+'`';
        });
    }
    const quotes = [];
    QUOTE_RE.lastIndex = 0;
    let qm;
    while ((qm = QUOTE_RE.exec(lines[i]))) {
      if (CITE_SELF_RE.test(qm[1])) continue;
      quotes.push(decode(qm[1]));
    }
    if (!quotes.length) continue;
    /* 一条行里出现多个 path:line 时，**按出现顺序一一配对**，不再拿全行引文去套每个锚。
       2026-11-16y 实证：`A.js:34 `原文A` 置 1、由 `B.js:218` `原文B` 在…` 这种写法，
       旧版把 [原文A,原文B] 同时要求落在 A:34 的窗口里，必然对不上 ⇒ 自报「对不上唯一行」，
       再连带整份审结不写盘（`!bad` 才写），一条坏锚拖死全部可钉的锚。
       配对规则：第 k 个锚配第 k 条引文；配不上再回退到「全行任一条命中」，保住倒装写法。 */
    /* 锚的配对口径与 `--anchors` 同源：只认「本锚之后、中间仅空白」的那一段。
       旧版拿全行引文套每个锚 ⇒ 一行两锚必错位，还连带整份不写盘。
       本版按列位绑定：绑不上就当场把该行原文抄进去（补不了就留 bare，不猜）。 */
    const origRow = lines[i];
    const tickPositions = [];
    QUOTE_RE.lastIndex = 0;
    let tm;
    while ((tm = QUOTE_RE.exec(origRow))) {
      if (CITE_SELF_RE.test(tm[1])) continue;
      tickPositions.push({ text: decode(tm[1]), start: tm.index });
    }
    const citeCount = (origRow.match(new RegExp(CITE_RE.source, 'g')) || []).length;
    lines[i] = lines[i].replace(new RegExp(CITE_RE.source, 'g'), function (full, fileRel, lineStr, offset) {
      const line = Number(lineStr);
      const body = bodyOf(fileRel);
      if (!body) return full;
      const citeEnd = offset + full.length;
      const bound = tickPositions.filter(function (t) {
        return t.start >= citeEnd && /^[\s`'"]*$/.test(origRow.slice(citeEnd, t.start));
      })[0] || null;
      const own = bound ? bound.text : null;
      if (i===0 && origRow.startsWith('# 修复 ') && opts?.replacements?.length
          && require('../tenonrail-draft-triage.cjs').confirmedRepairAction(origRow.slice(2))
          && verifiesPriorAnchor(body,opts.replacements,fileRel,line,own)) return full;
      if (own == null && citeCount) {
        if (opts && opts.noChange && opts.noChange[fileRel] && !(opts.landFiles && opts.landFiles[fileRel])) {
          return full;
        }
        const rowText = String(body[line - 1] || '').trim();
        if (rowText.length >= 8 && rowText.length <= 200 && rowText.indexOf('`') < 0) {
          changed = true;
          notes.push('[行号] ' + fileRel + ':' + line + ' 补原文');
          return full + ' `' + rowText + '`';
        }
        return full;
      }
      const missing = (function () {
        if (own != null) {
          if (windowHas(body, line, own)) return [];
          /* 单锚行才允许回退到「全行任一条命中」（倒装写法：见 `原文` 于 path:line）。
             多锚行不许回退——2026-11-16y 实证：回退会把「另一个锚的引文」当成自己的，
             两个锚都被判命中，漂移就此静默漏掉。 */
          const anyHit = quotes.length === 1 && quotes.some(function (q) { return windowHas(body, line, q); });
          return anyHit ? [] : [own];
        }
        return quotes.filter(function (q) { return !windowHas(body, line, q); });
      })();
      if (!missing.length) return full;
      let target = 0;
      for (let q = 0; q < missing.length; q++) {
        const hits = quoteLines(body, missing[q]);
        if (hits.length !== 1) {
          bad = true;
          notes.push('[行号] 对不上唯一行 ' + fileRel + ':' + line + ' 「' + missing[q].slice(0, 40) + '」');
          return full;
        }
        if (!target) target = hits[0];
        else if (target !== hits[0]) {
          bad = true;
          notes.push('[行号] 同一处引文不在同一行 ' + fileRel + ':' + line);
          return full;
        }
      }
      changed = true;
      notes.push('[行号] ' + fileRel + ':' + line + ' → ' + target);
      return fileRel + ':' + target;
    });
  }
  return { notes: notes, changed: changed, bad: bad };
}

function readSplit(abs) {
  const raw = fs.readFileSync(abs, 'utf8');
  const nl = raw.indexOf('\r\n') >= 0 ? '\r\n' : '\n';
  return { lines: raw.replace(/\r\n/g, '\n').split('\n'), nl: nl };
}

function writeSplit(abs, nl, lines) {
  const out = lines.join('\n');
  fs.writeFileSync(abs, nl === '\r\n' ? out.replace(/\n/g, '\r\n') : out, 'utf8');
}

function seat(root, planRel, write, guard) {
  const rel = String(planRel || '').replace(/\\/g, '/');
  const notes = [];
  let changed = false;
  let bad = false;

  /* ① 稿本身：稿里的锚（文首实现点、逐刀锚）同样会漂。今晚手改一次的那个就在这里。 */
  const planAbs = path.join(root, rel.split('/').join(path.sep));
  if (rel && fs.existsSync(planAbs) && fs.statSync(planAbs).isFile()) {
    const p = readSplit(planAbs);
    const planMd = p.lines.join('\n');
    const changedPlan = () => ({ok:false,changed:false,lines:['[行号] 交付后稿已变化，不覆盖新稿']});
    if (guard && guard.before !== planMd) return changedPlan();
    let driftOpts = null;
    try {
      driftOpts = driftContextFromPlan(planMd);
    } catch (e) { driftOpts = null; }
    const d = driftLines(root, p.lines, driftOpts);
    d.notes.forEach(function (n) { notes.push('[稿] ' + n); });
    if (d.changed) {
      changed = true;
      /* 写盘必须记账：稿面_hash 与账本不符会被 pre-commit 判「手改稿」。 */
      if (write) {
        // 只允许从已核对的那份稿钉锚。交还本次产生的文本，不能拿其他写者的更新作依据。
        if (guard && readSplit(planAbs).lines.join('\n') !== planMd) return changedPlan();
        writeSplit(planAbs, p.nl, p.lines);
        if (guard) guard.after = p.lines.join('\n');
        ledger.record(root, 'renew', rel, { by: 'line-drift' });
      }
    }
    if (d.bad) bad = true;
  }

  /* ② 审结：原口径不变。 */
  const revRel = reviewRel(rel);
  const revAbs = path.join(root, revRel.split('/').join(path.sep));
  if (!fs.existsSync(revAbs)) {
    if (!notes.length) notes.push('[行号] 无审结，跳过');
    return { ok: !bad, changed: changed && !bad, lines: notes };
  }
  const r = readSplit(revAbs);
  const dr = driftLines(root, r.lines);
  dr.notes.forEach(function (n) { notes.push(n); });
  if (dr.changed) changed = true;
  if (dr.bad) bad = true;
  /* 写盘不再被 bad 拦住：能钉的钉掉，钉不动的留原样并报红。
     旧版 `!bad` 才写 ⇒ 一条原文失效就把同一份稿里几十条可钉的锚一起卡住，
     下一轮人还得手改，正是「一次改不完」的来源。 */
  if (dr.changed && write) writeSplit(revAbs, r.nl, r.lines);
  if (!notes.length) notes.push('[行号] 无漂移');
  return { ok: !bad, changed: changed && !bad, lines: notes };
}

function selfCheck() {
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-line-'));
  const planRel = 'docs/wip/_drafts/p.md';
  fs.mkdirSync(path.join(dir, 'docs', 'wip', '_drafts'), { recursive: true });
  const body = [];
  for (let i = 0; i < 19; i++) body.push('行' + (i + 1));
  body.push('明确不做：离线、慢网、403、登录、下一首、关页、热更。');
  fs.writeFileSync(path.join(dir, 'docs', 'wip', '_drafts', 'p.md'), body.join('\n'), 'utf8');
  const review = 'docs/wip/p-review.md';
  const quote = '`明确不做：离线、慢网、403、登录、下一首、关页、热更。`';
  fs.writeFileSync(path.join(dir, 'docs', 'wip', 'p-review.md'), '离线：不涉及。' + planRel + ':1 ' + quote + '\n', 'utf8');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  const moved = seat(dir, planRel, true);
  pass('漂了就改到唯一行', moved.ok && moved.changed && fs.readFileSync(path.join(dir, review), 'utf8').indexOf(planRel + ':20 ') >= 0);
  const held = seat(dir, planRel, true);
  pass('对准之后不再改', held.ok && !held.changed);
  fs.appendFileSync(path.join(dir, 'docs', 'wip', '_drafts', 'p.md'), '\n明确不做：离线、慢网、403、登录、下一首、关页、热更。\n');
  fs.writeFileSync(path.join(dir, review), '离线：不涉及。' + planRel + ':1 ' + quote + '\n', 'utf8');
  const ambiguous = seat(dir, planRel, true);
  pass('两处就不猜', !ambiguous.ok && fs.readFileSync(path.join(dir, review), 'utf8').indexOf(planRel + ':1 ') >= 0);
  /* 一行两个锚各配各的（2026-11-16y）：旧版把全行引文同时套到每个锚上，必报「对不上唯一行」，
     再因 `!bad` 不写盘 ⇒ 一条坏锚拖死整份稿的全部可钉锚。 */
  fs.mkdirSync(path.join(dir, 'content'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'content', 'a.js'), 'var alpha = 1;\nA\nB\nC\nD\nE\nF\nG\nvar beta = 2;\n', 'utf8');
  const title='# 修复 content/a.js：为什么没变化。深层根因=初值错误。；现网锚 content/a.js:1 `var alpha = 0;`。修法：快稿小改。更新初值。';
  const one={file:'content/a.js',oldText:'var alpha = 0;',newText:'var alpha = 1;'};
  const checkTitle=(row,steps)=>driftLines(dir,[row],{replacements:steps});
  pass('开刀前的历史标题只认原行及完整替换块，正文仍查现网',
    !checkTitle(title,[one]).bad && !checkTitle(title,[one]).changed
    && checkTitle(title,[]).bad && checkTitle(title.replace(':1 ',':2 '),[one]).bad
    && checkTitle(title.replace('alpha = 0','alpha = 3'),[one]).bad
    && checkTitle(title.slice(2),[one]).bad && checkTitle(title,[{...one,file:'content/b.js'}]).bad
    && checkTitle(title,[{...one,newText:'gone'}]).bad
    && !verifiesPriorAnchor([one.newText,one.newText],[one],one.file,1,one.oldText));
  /* 稿面也清空，免得稿里上一轮的锚干扰审结用例 */
  fs.writeFileSync(path.join(dir, 'docs', 'wip', '_drafts', 'p.md'), body.join('\n'), 'utf8');
  fs.writeFileSync(path.join(dir, review), '两处。content/a.js:1 `var alpha = 1;` 置 1、由 content/a.js:2 `var beta = 2;` 在此清。\n', 'utf8');
  const two = seat(dir, planRel, true);
  const twoRaw = fs.readFileSync(path.join(dir, review), 'utf8');
  pass('一行两个锚各配各的', two.ok && two.changed &&
    twoRaw.indexOf('content/a.js:1 `var alpha = 1;`') >= 0 && twoRaw.indexOf('content/a.js:9 `var beta = 2;`') >= 0);

  /* 锚后没紧邻原文 ⇒ 机器把该行原文抄进去（2026-11-16y）。这条消掉写稿时「抄原文」与
     「对不上唯一行」两桩人工作业：人只写 path:line，原文由机器从现网取。 */
  fs.writeFileSync(path.join(dir, review), '两处。content/a.js:1 置 1、由 content/a.js:9 `var beta = 2;` 在此清。\n', 'utf8');
  const filled = seat(dir, planRel, true);
  const filledRaw = fs.readFileSync(path.join(dir, review), 'utf8');
  pass('锚后没原文就自动抄该行', filled.ok && filled.changed &&
    filledRaw.indexOf('content/a.js:1 `var alpha = 1;` 置 1') >= 0 && filledRaw.indexOf('content/a.js:9 `var beta = 2;`') >= 0);

  // 锚自身被反引号包住时不许当引文（2026-11-16n）：否则它去正文找 0 命中，自打「对不上唯一行」。
  fs.writeFileSync(path.join(dir, review), '离线：不涉及。`' + planRel + ':20` ' + quote + '\n', 'utf8');
  const ticked = seat(dir, planRel, true);
  pass('锚自身带反引号不算引文', ticked.ok && !ticked.changed &&
    fs.readFileSync(path.join(dir, review), 'utf8').indexOf('`' + planRel + ':20`') >= 0);

  /* 稿本身也钉（2026-11-17）：稿文首的实现点锚漂了，原先要人手改。 */
  fs.writeFileSync(path.join(dir, 'docs', 'wip', '_drafts', 'p.md'),
    '实现点：content/a.js:9 `var alpha = 1;` 在此置 1。\n' + body.join('\n'), 'utf8');
  fs.writeFileSync(path.join(dir, review), '无锚。\n', 'utf8');
  const planAt = path.join(dir,planRel), before=readSplit(planAt).lines.join('\n');
  const rejected=seat(dir,planRel,true,{before:before+'旧'});
  pass('交付原稿与锚点输入不符就保留现稿',!rejected.ok && readSplit(planAt).lines.join('\n')===before);
  const bind={before,after:before};
  const planSeat = seat(dir, planRel, true,bind);
  pass('重钉只认本轮由原稿产生的改动', bind.before!==bind.after && readSplit(planAt).lines.join('\n')===bind.after);
  const planRaw = fs.readFileSync(path.join(dir, 'docs', 'wip', '_drafts', 'p.md'), 'utf8');
  pass('稿里的锚也钉（手改的那次）', planSeat.ok && planSeat.changed && planRaw.indexOf('content/a.js:1 `var alpha = 1;`') >= 0);
  const rows = ledger.readLedger(dir);
  const last = ledger.lastFor(rows, planRel);
  pass('改稿后同笔记一笔 renew（否则被判手改稿）', !!last && last.action === 'renew' && last.hash === ledger.hashOfFile(dir, planRel));
  /* 活路「不改」且无落刀步：稿里 bare 锚不刷「补原文」（2026-11-20 咬合） */
  fs.writeFileSync(path.join(dir, 'docs', 'wip', '_drafts', 'p.md'), [
    '## 活路',
    '| # | 本站 | 出处 | 动作 | 标 |',
    '|---|---|---|---|---|',
    '| 1 | 站 | `content/hold.js:5` `var only = 1;` | - | 不改 |',
    '',
    '实现点：content/hold.js:5\n'
  ].join('\n'), 'utf8');
  fs.writeFileSync(path.join(dir, 'content', 'hold.js'), 'var only = 1;\nanchor line two\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'content', 'choice.js'), 'if (first || second) {\n', 'utf8');
  const proof = '| 1 | 根因已确认：分支；现网锚 content/choice.js:1 `if (first。锚 `content/choice.js:1` `if (first \\|\\| second) {` |';
  const migrated = [proof];
  const clean = driftLines(dir, migrated);
  pass('表格转义和同源残引逐字回读且幂等', clean.changed && !clean.bad && !driftLines(dir, migrated).changed);
  pass('错误残引或错误原文不放行', driftLines(dir, [proof.replace('first。', 'other。')]).bad
    && driftLines(dir, [proof.replace('second', 'third')]).bad);
  const source = '<i class="fas fa-envelope">&lt;</i> || a && b';
  fs.writeFileSync(path.join(dir, 'content', 'icon.php'), source+'\n');
  const anchors = require('../tenonrail-draft-anchors.cjs');
  const html = ['## 施工依据（技术判断）',
    '现网锚 content/icon.php:1 `&lt;i class="fas fa-envelope"&gt;&amp;lt;&lt;/i&gt; &#124;&#124; a &amp;&amp; b`',
    '| # | 施工锚及取舍 |'];
  const audit = rows => anchors.auditAnchors(rows.join('\n'),dir,{scopePaths:[]}).anchors[0];
  const wrong = html.map(s=>s.replace('fa-envelope','fa-bell'));
  pass('施工说明只还原一层，模板原文与转义文字可区分，两处同判',
    !driftLines(dir,html.slice()).bad && audit(html).status==='ok' && audit(html).quote===source
      && driftLines(dir,wrong.slice()).bad && audit(wrong).status==='ambiguous'
      && driftLines(dir,[html[1]]).bad && audit([html[1]]).status==='ambiguous');
  const skipFill = seat(dir, planRel, true);
  pass('不改且无落刀步不补原文', skipFill.ok && skipFill.lines.every(function (n) { return n.indexOf('hold.js:5 补原文') < 0; }));
  return { ok: ok, lines: lines };
}

module.exports = { seat: seat, reviewRel: reviewRel, driftLines: driftLines, driftContextFromPlan: driftContextFromPlan, selfCheck: selfCheck };

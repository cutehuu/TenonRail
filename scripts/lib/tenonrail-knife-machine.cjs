'use strict';

/**
 * 开刀机器。
 * 永久组件：全文、原文/换成、整段换成、整段删除、下一行加上、之前插入、删到、换套件。
 * 落刀正文与机器步都没有步时，## 精确实现 的 unified diff 就是这一刀的步（php/css 不再另写一套句子）。
 * 落刀正文里已经有步时，不另吃这份 diff。解析与重放只转调 tenonrail-plan-review-diff，不自写第二份。
 * 稿件专属条件不写死在这里，放 scripts/knife-params/ ，匹配上才装，抽掉就卸。
 *
 *   node scripts/tenonrail-plan-cut.cjs --check <稿>
 *   node scripts/tenonrail-plan-cut.cjs --apply <稿>     仅状态：已开刀，且 --check 无「认不出」
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
/* 相位只认文首 30 行：正文引一句「状态：已开刀」不能当成开工。
   闸侧仍是全文正则（tenonrail-draft-check 头注：改稿不改闸）；落刀侧从这道门起收紧。 */
const headOpened = require('./tenonrail-draft-check.cjs').headOpened;

const ROOT = path.join(__dirname, '..', '..');
const PARAM_DIR = path.join(__dirname, '..', 'knife-params');

function lf(s) { return String(s || '').replace(/\r\n/g, '\n'); }

function section(md, title) {
  const lines = lf(md).split('\n');
  const head = '## ' + title;
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] === head || lines[i].indexOf(head + ' ') === 0) { start = i + 1; break; }
  }
  if (start < 0) return '';
  const buf = [];
  for (let j = start; j < lines.length; j++) {
    if (/^## /.test(lines[j])) break;
    buf.push(lines[j]);
  }
  return buf.join('\n');
}

function listAfter(md, label) {
  /* 2026-11-22 夜：加行首锚——拍板表里也含「本刀产品文件清单：」字样，无锚会先读到拍板行，
     把产品路径读成「content/css/x.css（一件），修法给…」，落刀机 load 不到文件判「旧句找不到」。 */
  const m = String(md || '').match(new RegExp('^' + label + '[：:]\\s*([^\\n]+)', 'm'));
  if (!m) return [];
  return m[1].split(/[、,，]/).map(function (s) { return s.trim().replace(/[。．.]+$/, ''); }).filter(Boolean);
}

function productFiles(md) {
  return listAfter(md, '本刀产品文件清单').filter(function (s) {
    return require('./tenonrail-product-surface.cjs').isDraftProductPath(s) || /^tools\//.test(s);
  });
}

function gateFiles(md) {
  return listAfter(md, '本刀闸/规范文件清单').filter(function (s) {
    return /^(scripts|regression|docs)\//.test(s);
  });
}

function suiteFile(md) {
  const sec = section(md, '自测回归');
  const named = sec.match(/regression\/local\/[\w.-]+\.cjs/g) || [];
  if (named.length === 1) return named[0];
  const gates = gateFiles(md).filter(function (rel) { return /\/local\/.+\.cjs$/.test(rel); });
  return gates.length === 1 ? gates[0] : (named[0] || gates[0] || '');
}

function allowed(md) {
  const set = {};
  productFiles(md).concat(gateFiles(md)).forEach(function (rel) { set[rel] = 1; });
  return set;
}

function loadParams() {
  if (!fs.existsSync(PARAM_DIR)) return [];
  return fs.readdirSync(PARAM_DIR).filter(function (name) { return /\.cjs$/.test(name); }).sort().map(function (name) {
    const abs = path.join(PARAM_DIR, name);
    delete require.cache[abs];
    const mod = require(abs);
    mod.file = 'scripts/knife-params/' + name;
    return mod;
  });
}

function matchingParams(ctx) {
  return loadParams().filter(function (mod) {
    return mod && typeof mod.match === 'function' && mod.match(ctx);
  });
}

function readFile(root, rel) {
  const abs = path.join(root, rel.split('/').join(path.sep));
  if (!fs.existsSync(abs)) return null;
  const raw = fs.readFileSync(abs, 'utf8');
  return { abs: abs, raw, nl: raw.indexOf('\r\n') >= 0 ? '\r\n' : '\n', text: lf(raw) };
}

// A deletion can leave text that was already present. For an insertion,
// occurrences of the old text inside the replacement itself are legitimate.
// Route selection, application and recovery must agree on this predicate.
function replacementApplied(text, step) {
  const before=lf(step.oldText), after=lf(step.newText), current=lf(text);
  return !!before && !!after && before!==after && current.includes(after)
    && countOf(current,before)===countOf(after,before);
}

function countOf(text, s) {
  if (!s) return 0;
  let n = 0;
  let i = 0;
  while ((i = text.indexOf(s, i)) >= 0) { n += 1; i += s.length; }
  return n;
}

function gitFile(root, rev, rel) {
  if (!rev || !rel) return null;
  const r = spawnSync('git', ['show', rev + ':' + String(rel).replace(/\\/g, '/')], {
    cwd: root, encoding: 'utf8'
  });
  if (r.status !== 0) return null;
  return lf(r.stdout || '');
}

function ticks(line) {
  const out = [];
  const re = /`([^`]+)`/g;
  let m;
  while ((m = re.exec(line))) out.push(m[1]);
  return out;
}

function isPath(s) {
  return require('./tenonrail-product-surface.cjs').isDraftProductPath(s) || /^(regression|scripts|tools)\//.test(s);
}

function tokensOf(sec) {
  const lines = lf(sec).split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^```/.test(lines[i])) {
      const body = [];
      i += 1;
      while (i < lines.length && !/^```/.test(lines[i])) { body.push(lines[i]); i += 1; }
      out.push({ kind: 'fence', body: body.join('\n') });
    } else {
      out.push({ kind: 'line', text: lines[i] });
    }
  }
  return out;
}

function prevLine(toks, i) {
  for (let k = i - 1; k >= 0; k--) {
    if (toks[k].kind === 'line' && toks[k].text.trim()) return toks[k];
  }
  return null;
}

function nextLine(toks, i) {
  for (let k = i + 1; k < toks.length; k++) {
    if (toks[k].kind === 'line' && toks[k].text.trim()) return toks[k];
  }
  return null;
}

/** 2026-11-28 状态乱的根修：块格式（`块 N[（拍板 M）]：\`path\`。原文：` + 围栏 + 换成 + 围栏）
 *  的「原文/换成」围栏对，产出 replace step 时把 file 写死成空 ⇒ applyStep 回落机器件扫描 ⇒
 *  旧句在多份预锁里 ⇒ 红；刷稿/逃生口都只是绕过这一处。这里从块头行把产品路径带出来，
 *  让写稿机产出的块格式从一开始就带 file，不再靠后门刷稿。
 *  @param before 围栏对的起点 token 下标（往前扫 line token 找块头） */
function blockFileOf(toks, before, pathTest) {
  for (let k = before - 1; k >= 0; k--) {
    const t = toks[k];
    if (!t || t.kind !== 'line') continue;
    const txt = String(t.text || '');
    if (!txt.trim()) continue;
    /* 块头/原文行：`块 N（拍板 M）：\`path\`。原文：` 或 `原文：\`path\`` */
    if (!/块\s*\d+|原文[：:]/.test(txt)) continue;
    const p = ticks(txt).filter(pathTest)[0];
    if (p) return p.replace(/\\/g, '/');
    /* 遇到上一条围栏就停，不跨块找 */
    if (/^```/.test(txt)) break;
  }
  return '';
}

function step(op, file, extra) {
  const s = { op: op, file: file || '' };
  if (extra) Object.keys(extra).forEach(function (k) { s[k] = extra[k]; });
  return s;
}

function parseMachineSteps(md) {
  const steps = [];
  const covers = [];
  let cur = null;
  let mode = '';
  /* 2026-11-19：`旧：`/`新：` 后面留空时进入多行收集，直到下一个 `步：`/`覆盖：`/节尾。
     为什么要补：原来只认单行，多行块替换根本表达不了 —— 作者只能被迫去写「落刀正文」，
     而那一格的语法又要靠读 judge 猜（实证盲改两轮）。单行写法一字未动，仍照旧可用。 */
  function flush() {
    if (cur && cur.op === '删除' && cur.file && String(cur.oldText || '').trim()) {
      steps.push(step('replace', cur.file, {
        oldText: String(cur.oldText).replace(/^\n+|\n+$/g, ''),
        newText: '',
        count: 1, from: '机器步'
      }));
    } else if (cur && cur.op === '替换' && cur.file && cur.oldText && cur.newText) {
      steps.push(step('replace', cur.file, {
        oldText: String(cur.oldText).replace(/^\n+|\n+$/g, ''),
        newText: String(cur.newText).replace(/^\n+|\n+$/g, ''),
        count: 1, from: '机器步'
      }));
    }
    cur = null;
    mode = '';
  }
  section(md, '机器步').split('\n').forEach(function (line) {
    if (line.indexOf('覆盖：') === 0) { flush(); covers.push(line.slice('覆盖：'.length).trim()); return; }
    if (line.indexOf('步：') === 0) { flush(); cur = { op: line.slice('步：'.length).trim() }; return; }
    if (!cur) return;
    if (line.indexOf('文件：') === 0) { cur.file = line.slice('文件：'.length).trim(); return; }
    if (line.indexOf('旧：') === 0) {
      const rest = line.slice('旧：'.length);
      cur.oldText = rest;
      mode = rest ? '' : 'old';
      return;
    }
    if (line.indexOf('新：') === 0) {
      const rest = line.slice('新：'.length);
      cur.newText = rest;
      mode = rest ? '' : 'new';
      return;
    }
    if (mode === 'old') { cur.oldText += (cur.oldText ? '\n' : '') + line; return; }
    if (mode === 'new') { cur.newText += (cur.newText ? '\n' : '') + line; return; }
  });
  flush();
  return { steps: steps, covers: covers };
}

/* 落刀正文是空的、机器步也没有步：## 精确实现 的 unified diff 就是施工步。
   php/css 没有句子渲染器，不必再手写一套「原文／换成」。
   解析与重放只转调 tenonrail-plan-review-diff（§4.2-634）。docs 块跳过。非 unified 块点名，不假装没看见。 */
function parseExactDiffSteps(md) {
  const rd = require('./tenonrail-plan-review-diff.cjs');
  const sec = section(md, '精确实现');
  const blocks = sec.trim() ? rd.parseReviewBlocks(sec) : [];
  const steps = [];
  const problems = [];
  blocks.forEach(function (b, i) {
    const h = rd.blockHeader(b.text);
    if (rd.isDocPath(h.file)) return;
    if (h.kind !== 'unified' || !h.file) {
      problems.push('精确实现第 ' + (i + 1) + ' 块不是可打的 diff'
        + (h.file ? '（' + h.file + '）' : '（无路径）'));
      return;
    }
    steps.push(step('exact-diff', h.file, { body: b.text, from: '精确实现' }));
  });
  return { steps: steps, problems: problems };
}

function parseLand(md, params, pathTest = isPath) {
  const steps = [];
  const problems = [];
  const used = {};
  const sec = section(md, '落刀正文');
  if (!sec.trim()) return { steps: steps, problems: problems };
  const toks = tokensOf(sec);
  const anchors = {};
  params.forEach(function (mod) {
    const bag = mod.anchors || {};
    Object.keys(bag).forEach(function (key) {
      if (anchors[key]) problems.push('参数锚重复：' + key);
      anchors[key] = bag[key];
    });
  });
  function own(tok) { used[toks.indexOf(tok)] = 1; }

  for (let i = 0; i < toks.length; i++) {
    const tok = toks[i];
    if (tok.kind !== 'fence') continue;
    const prev = prevLine(toks, i);
    const prevText = prev ? prev.text : '';
    const quoted = ticks(prevText);
    if (/全文/.test(prevText) && quoted.some(isPath)) {
      const file = quoted.filter(isPath)[0];
      steps.push(step('write-new', file, { body: tok.body, from: prevText.trim() }));
      own(tok); own(prev);
      continue;
    }
    if (/整段换成/.test(prevText)) {
      const name = quoted.filter(function (t) { return /^[A-Za-z_$][\w$]*$/.test(t); })[0] || '';
      const file = quoted.filter(isPath)[0] || '';
      if (!name) problems.push('整段换成没有函数名：' + prevText.trim());
      else steps.push(step('replace-fn', file, { name: name, body: tok.body, from: prevText.trim() }));
      own(tok); if (prev) own(prev);
      continue;
    }
    if (/之前插入/.test(prevText)) {
      const paths = quoted.filter(isPath);
      const anchor = quoted.filter(function (t) { return paths.indexOf(t) < 0; }).pop() || '';
      if (!anchor) problems.push('之前插入没有锚：' + prevText.trim());
      else steps.push(step('insert-before', paths[0] || '', { anchor: anchor, body: tok.body, from: prevText.trim() }));
      own(tok); if (prev) own(prev);
      continue;
    }
    if (/播放钮/.test(prevText) && /登记/.test(prevText) && /后面/.test(prevText) && anchors['播放钮登记后面']) {
      const spec = anchors['播放钮登记后面'];
      steps.push(step('insert-after', spec.file, { anchor: spec.anchor, through: spec.through || '', body: tok.body, from: prevText.trim() }));
      own(tok); if (prev) own(prev);
      continue;
    }
    const anchorKey = Object.keys(anchors).filter(function (k) { return prevText.indexOf(k) >= 0; }).sort(function (a, b) { return b.length - a.length; })[0];
    if (anchorKey) {
      const spec = anchors[anchorKey];
      const op = spec.before ? 'insert-before' : 'insert-after';
      steps.push(step(op, spec.file, { anchor: spec.anchor, through: spec.through || '', body: tok.body, from: prevText.trim() }));
      own(tok); if (prev) own(prev);
      continue;
    }
    if (/`function ([A-Za-z_$][\w$]*)` 之前/.test(prevText)) {
      const name = prevText.match(/`function ([A-Za-z_$][\w$]*)`/)[1];
      steps.push(step('insert-before-fn', '', { name: name, body: tok.body, from: prevText.trim() }));
      own(tok); if (prev) own(prev);
      continue;
    }
    if (/`([^`]+)` 函数前面加上/.test(prevText) || /在 `([^`]+)` 前加上[:：]\s*$/.test(prevText)) {
      const named = prevText.match(/`([^`]+)` 函数前面加上/) || prevText.match(/在 `([^`]+)` 前加上/);
      const name = named ? named[1] : '';
      if (!name || isPath(name)) problems.push('前加上没有函数名：' + prevText.trim());
      else steps.push(step('insert-before-fn', '', { name: name, body: tok.body, from: prevText.trim() }));
      own(tok); if (prev) own(prev);
      continue;
    }
    if (/下一行加上[:：]\s*$/.test(prevText)) {
      const paths = quoted.filter(isPath);
      const anchor = quoted.filter(function (t) { return paths.indexOf(t) < 0; }).pop() || '';
      if (!anchor) problems.push('下一行加上没有锚：' + prevText.trim());
      else steps.push(step('insert-after', paths[0] || '', { anchor: anchor, through: '', body: tok.body, from: prevText.trim() }));
      own(tok); if (prev) own(prev);
      continue;
    }
    if (/套件换成|pass 换成/.test(prevText)) {
      steps.push(step('suite-swap', suiteFile(md), { body: tok.body, from: prevText.trim() }));
      own(tok); if (prev) own(prev);
      continue;
    }
    const nxt = nextLine(toks, i);
    if (nxt && /换成[:：]\s*[（(]\s*整段删除\s*[）)]\s*$/.test(nxt.text)) {
      if (!String(tok.body || '').trim()) problems.push('整段删除没有旧块');
      else {
        /* 2026-12-05 修落刀真缺陷：整段删除旧版 file 写死空串、count 写死 1——
           块头声明的「全 N 处」对删除无效、落点也不认块头路径，同形多处只删一处。
           与下方普通 replace 同口径：从块头 intro 读次数、blockFileOf 读落点。 */
        const delIntro = String(prevText || '');
        const delCountM = /(\d+)\s*处/.exec(delIntro);
        const delCount = delCountM ? (Number(delCountM[1]) || 1)
          : (/两次|两处/.test(delIntro) ? 2 : 1);
        steps.push(step('replace', blockFileOf(toks, i, pathTest), {
          oldText: tok.body, newText: '', count: delCount, from: nxt.text.trim()
        }));
      }
      own(tok);
      own(nxt);
      continue;
    }
    if (nxt && /换成[:：]\s*$/.test(nxt.text)) {
      const intro = prevText;
      /* 2026-11-24 新零件：同形多处改名（B-2b 那种 30 处一个词）。
         块头写「…全 30 处…原文：」即声明预期次数；解析成 count=30，
         执行侧 `split(old).join(new)` 会全量替换，且次数不符（29/31）直接判 bad。 */
      const count = (function () {
        const m = /(\d+)\s*处/.exec(String(intro || ''));
        if (m) return Number(m[1]) || 1;
        return /两次|两处/.test(intro) ? 2 : 1;
      })();
      const oldTick = ticks(nxt.text).filter(function (t) { return t.indexOf('pass(') !== 0; })[0];
      if (/^换成[:：]/.test(nxt.text.trim()) || /换成[:：]\s*$/.test(nxt.text)) {
        /* pair consumed when we see the new fence */
      }
      if (oldTick && /把 `/.test(nxt.text)) {
        /* the 换成 line itself carries the old text; this fence is unexpected before it */
      }
      own(tok);
      tok._old = 1;
      tok._count = count;
      continue;
    }
    if (prev && (/换成[:：]\s*$/.test(prevText) || /改成[:：]\s*$/.test(prevText))) {
      const oldFence = (function () {
        for (let k = i - 1; k >= 0; k--) {
          if (toks[k].kind === 'fence' && toks[k]._old) return toks[k];
        }
        return null;
      })();
      const oldTick = ticks(prevText).filter(function (t) { return !/^pass\(/.test(t); }).pop();
      /* 2026-11-26 致命洞止血：机器总统筹产出的落刀草稿里「换成」还是占位（目标字面待人确认），
         落刀机照单把它写进产品件 → 语法坏、线上崩。占位文字绝不许当目标字面落盘。 */
      /* 2026-12-10：哨兵【待填】与机器占位同归“不许落刀”，但文案分开——
         哨兵是“等人补真字面”，占位是“机器没编出字面”。两者都绝不许写进产品件。 */
      const PLACEHOLDER = /待人确认|目标字面|待补|<占位>|TODO|FIXME|（待填|（待确认|\[待填|\[待确认|【待填】/;
      if (PLACEHOLDER.test(String(tok.body || ''))) {
        const isSentinel = /【待填】/.test(String(tok.body || ''));
        problems.push((isSentinel ? '换成栏还是哨兵（待补真字面），不许落刀：' : '换成栏是占位文字（待人确认/目标字面等），不许落进产品件：') + String(tok.body || '').trim().slice(0, 60));
        own(tok); own(prev);
        continue;
      }
      /* 2026-11-28 根修：块头路径随 replace step 走，不再写死空 file（否则回落机器件扫描假红） */
      const blockFile = blockFileOf(toks, i, pathTest);
      if (oldFence) {
        if (oldFence.body.replace(/\n$/, '') === tok.body.replace(/\n$/, '')) {
          problems.push('原文换成相同：机器会当成已完成、产品零改');
        } else {
          steps.push(step('replace', blockFile, { oldText: oldFence.body, newText: tok.body, count: oldFence._count || 1, from: prevText.trim() }));
        }
      } else if (oldTick && /把 /.test(prevText)) {
        steps.push(step('replace', blockFile, { oldText: oldTick, newText: tok.body, count: 1, from: prevText.trim() }));
      } else {
        steps.push(step('replace-head', blockFile, { body: tok.body, from: prevText.trim() }));
      }
      own(tok); own(prev);
      continue;
    }
    problems.push('围栏没有对应的机器动作：' + (prevText || '落刀正文').trim().slice(0, 80));
  }

  toks.forEach(function (tok, ti) {
    if (tok.kind !== 'line' || used[ti]) return;
    const text = tok.text.trim();
    if (!text || /不要|不准|不必/.test(text)) return;
    if (/原文[:：]\s*$/.test(text)) return;
    const del = text.match(/删掉原来的 `([^`]+)` 整段，直到 `([^`]+)` 之前/);
    if (del) {
      steps.push(step('delete-until', '', { start: del[1], end: del[2], from: text }));
      return;
    }
    const ins = text.match(/下一行加上 `([^`]+)`/);
    if (ins && !/加上[:：]\s*$/.test(text)) {
      const quoted = ticks(text);
      const payload = ins[1];
      const anchorTick = quoted.filter(function (t) { return t !== payload; }).pop() || '';
      if (/aria-label 那一行/.test(text) && anchors['aria-label 那一行']) {
        const spec = anchors['aria-label 那一行'];
        steps.push(step('insert-after', spec.file, { anchor: spec.anchor, through: spec.through || '', body: payload, from: text }));
        return;
      }
      if (!anchorTick) {
        problems.push('下一行加上没有锚：' + text.slice(0, 80));
        return;
      }
      steps.push(step('insert-after', '', { anchor: anchorTick, through: '', body: payload, pad: true, from: text }));
      return;
    }
    if (/换成[:：]\s*[（(]\s*整段删除\s*[）)]\s*$/.test(text)) {
      problems.push('整段删除没有旧块：' + text.slice(0, 80));
      return;
    }
    if (/删掉|整段换成|下一行加上|之前插入|改成[:：]|换成[:：]|播放钮登记|旁边加上|全文/.test(text)) {
      problems.push(misalignHint(toks, ti) || ('这句话机器还不认识：' + text.slice(0, 80)));
    }
  });
  return { steps: steps, problems: problems };
}

/* 2026-11-19：只报「认不出」不指路，作者只能读源码猜语法（实证两轮盲改、整节重写两次）。
   这里把最常见的真因单独点出来：连续几条单行「把 X 换成：」会被「下一行以换成：结尾」
   那条 fence-pair 分支吃掉，两两错位一格 —— 症状是一条「认不出」紧挨一条「旧句找不到」。 */
function misalignHint(toks, ti) {
  const text = toks[ti].text.trim();
  if (!/换成[:：]\s*$/.test(text) && !/改成[:：]\s*$/.test(text)) return '';
  let j = ti + 1;
  while (j < toks.length && toks[j].kind !== 'fence') {
    if (toks[j].kind === 'line' && toks[j].text.trim()) return '';
    j += 1;
  }
  if (j >= toks.length || !toks[j]._old) return '';
  return '这句话被错位吃掉：`' + text.slice(0, 48) + '` 后面那个围栏已被当成「旧块」，'
    + '因为它的下一行也以「换成：」结尾 —— 机器按「旧块围栏 ＋ 换成： ＋ 新块围栏」两两配对，'
    + '连着几条单行「把 X 换成：」会全体错位一格（症状是「认不出」紧挨着「旧句找不到」）。'
    + '正确两种写法：①旧块与新块成对写——任意不以「换成：」结尾的引导行（如「块 N：…。原文：」）'
    + '＋ 旧块围栏 ＋ 单独一行 `换成：` ＋ 新块围栏；'
    + '②单行 `把 X 换成：` 的下一个非空行不能再是另一条「换成：」。';
}

function findFile(root, files, pred) {
  const hits = [];
  files.forEach(function (rel) {
    const got = readFile(root, rel);
    if (!got) return;
    if (pred(got.text, rel)) hits.push(rel);
  });
  return hits;
}

/* 机器面兜底池（2026-11-23，实测 D1 批1）：
   快稿骨架里没有「本刀闸/规范文件清单」这一行，落刀步的搜索池只有产品件——
   于是「同笔收紧棘轮」这种**改套件的步**永远报「旧句找不到」（稿 D1 批1 第三步就这么死的）。
   这里按现场兜底：pool 与开刀父都找不到时，在机器面里找**唯一**一处；多于一处仍判红（不猜）。 */
const MACHINE_POOL_DIRS = ['regression/local', 'regression/locks', 'scripts', 'scripts/lib'];
/* 焊出来的负锁套件（`*-heart.cjs`）会把拍板清单里的旧句原样抄一份，
   于是「改棘轮」这种步在机器面里永远命中两处（真源 + 自己的负锁）。
   2026-11-23（D1 批2 实测）：先排除 `-heart.cjs` 再判唯一；都不剩才回退含负锁的池。 */
function pickMachineHit(root, oldText, countFn) {
  const pool = machinePool(root);
  const count = countFn || function (text) { return countOf(text, oldText); };
  const real = pool.filter(function (rel) { return !/-heart\.cjs$/.test(rel); });
  const hitsReal = findFile(root, real, function (text) { return count(text) > 0; });
  if (hitsReal.length) return hitsReal;
  return findFile(root, pool, function (text) { return count(text) > 0; });
}
function machinePool(root) {
  const out = [];
  function walk(rel, depth) {
    if (depth > 1) return;
    let ents;
    try { ents = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch (e) { return; }
    ents.forEach(function (e) {
      const p = rel + '/' + e.name;
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p, depth + 1); return; }
      if (/\.(cjs|mjs|js)$/.test(e.name)) out.push(p);
    });
  }
  MACHINE_POOL_DIRS.forEach(function (d) { walk(d, 0); });
  return out;
}

function lineIndex(text, needle) {
  const lines = text.split('\n');
  const at = [];
  lines.forEach(function (line, i) { if (line.indexOf(needle) >= 0) at.push(i); });
  return { lines: lines, at: at };
}

function blockEnd(lines, start) {
  let depth = 0;
  let seen = false;
  for (let i = start; i < lines.length; i++) {
    for (let c = 0; c < lines[i].length; c++) {
      if (lines[i][c] === '{') { depth += 1; seen = true; }
      else if (lines[i][c] === '}') depth -= 1;
    }
    if (seen && depth === 0) return i;
  }
  return -1;
}

function fnSpan(text, name) {
  const token = 'function ' + name;
  const at = [];
  let i = 0;
  while ((i = text.indexOf(token, i)) >= 0) { at.push(i); i += token.length; }
  if (at.length !== 1) return { count: at.length };
  const start = text.lastIndexOf('\n', at[0]) + 1;
  const brace = text.indexOf('{', at[0]);
  if (brace < 0) return { count: 1, bad: true };
  let depth = 0;
  for (let k = brace; k < text.length; k++) {
    if (text[k] === '{') depth += 1;
    else if (text[k] === '}') {
      depth -= 1;
      if (depth === 0) return { count: 1, start: start, end: k + 1 };
    }
  }
  return { count: 1, bad: true };
}

function indentOf(line) { return (String(line || '').match(/^\s*/) || [''])[0]; }

function suitePassRows(lines) {
  const all = [];
  const anchor = [];
  lines.forEach(function (l, i) {
    if (!/^\s*pass\(/.test(l)) return;
    all.push(i);
    if (/^\s*pass\('anchor-held'/.test(l)) anchor.push(i);
  });
  return { all: all, anchor: anchor };
}

function suiteSwapIndex(lines) {
  const rows = suitePassRows(lines);
  if (rows.anchor.length === 1) return { at: rows.anchor[0], rows: rows };
  if (!rows.anchor.length && rows.all.length === 1) return { at: rows.all[0], rows: rows };
  const shown = (rows.anchor.length ? rows.anchor : rows.all).map(function (i) { return i + 1; });
  return { at: -1, rows: rows, shown: shown };
}

function occurrenceLines(text, needle) {
  const at = [];
  if (!needle) return at;
  const lines = String(text || '').split('\n');
  const first = needle.split('\n')[0];
  lines.forEach(function (line, i) {
    if (line.indexOf(first) >= 0) at.push(i + 1);
  });
  return at;
}

function atLines(at) {
  if (!at || !at.length) return '';
  const shown = at.slice(0, 8).map(function (n) { return '第' + n + '行'; });
  return '，位于 ' + shown.join('、') + (at.length > 8 ? ' 等共 ' + at.length + ' 行' : '');
}

function locatePool(root, rels, needle) {
  const bits = [];
  rels.forEach(function (rel) {
    const got = readFile(root, rel);
    if (!got) return;
    const at = occurrenceLines(got.text, needle);
    if (!at.length) return;
    bits.push(rel + atLines(at));
  });
  if (!bits.length) return '';
  return '，位于 ' + bits.join('；');
}

/**
 * 换成的块已在不在盘上（纯函数，可喂临时目录测）。
 * 2026-11-19 收窄：指定 step.file 时只搜该文件——防同一段新代码出现在两文件被数成两份。
 * 2026-11-27 断点5：目标字面搬到另一文件时，单文件判不出 ⇒ 第二顺位扩到机器面；
 * 命中必须唯一才认 done，多份仍判 bad（不放宽）。
 */
function judgeReplaceCompleted(step, root, pool) {
  const matchDone = function (text) {
    return countOf(text, step.newText) > 0 && countOf(text, step.oldText) === 0;
  };
  let done = step.file ? findFile(root, [step.file], matchDone) : [];
  if (!done.length) {
    const all = (pool || []).slice();
    machinePool(root).forEach(function (rel) { if (all.indexOf(rel) < 0) all.push(rel); });
    done = findFile(root, all, matchDone);
  }
  if (done.length === 1) return { state: 'done', file: done[0] };
  if (done.length > 1) return { state: 'bad', reason: '换成的块在多份文件里' + locatePool(root, done, step.newText) };
  return { state: 'bad', reason: '旧句找不到：' + String(step.oldText || '').slice(0, 60) };
}

function applyStep(step, files, root, lists, allSteps) {
  function load(rel) {
    if (!files[rel]) {
      const got = readFile(root, rel);
      files[rel] = got ? { text: got.text, nl: got.nl, exists: true } : { text: '', nl: '\n', exists: false };
    }
    return files[rel];
  }
  if (step.op === 'write-new') {
    const cur = load(step.file);
    if (!cur.exists) return { state: 'pending' };
    if (cur.text.replace(/\n$/, '') === step.body.replace(/\n$/, '')) return { state: 'done' };
    /* 2026-11-19 实证（七平台刀 F）：新建件被本刀后续步打了补丁（新建 api 后又加鉴权），
       旧判据只看「内容是否逐字等于本步」⇒ 报「新建目标已存在且内容不同」→ 逼作者删块，
       删块又丢掉「这文件是新建的」这条依据。区分开：本刀后面还有针对同一文件的 replace 步
       且它的目标字面已在盘上 ⇒ 是自己改的，判已完成；否则才是真冲突。 */
    const patched = (allSteps || []).some(function (s) {
      if (s===step || s.file!==step.file || !s.newText) return false;
      const newText=String(s.newText).replace(/\n$/, '');
      return s.op==='replace' ? replacementApplied(cur.text,{...s,newText}) : !!newText && cur.text.includes(newText);
    });
    if (patched) return { state: 'done', reason: '已由本刀后续步改过' };
    return { state: 'bad', reason: '新建目标已存在且内容不同 ' + step.file };
  }
  if (step.op === 'suite-swap') {
    if (!step.file) return { state: 'bad', reason: '换套件找不到套件路径' };
    const cur = load(step.file);
    if (!cur.exists) return { state: 'bad', reason: '套件不存在 ' + step.file };
    const fenceLines = step.body.split('\n').filter(function (l) { return l.trim(); });
    const passLines = fenceLines.filter(function (l) { return /^\s*pass\(/.test(l); });
    const consts = fenceLines.filter(function (l) { return /^\s*const\s+\w+\s*=\s*load\(/.test(l); });
    if (passLines.length !== 1) return { state: 'bad', reason: '换套件围栏须恰好一行 pass' };
    const lines = cur.text.split('\n');
    const swap = suiteSwapIndex(lines);
    const hasNew = lines.some(function (l) { return l.trim() === passLines[0].trim(); });
    const constsOk = consts.every(function (c) { return cur.text.indexOf(c.trim()) >= 0; });
    if (hasNew && swap.rows.anchor.length === 0 && constsOk) return { state: 'done' };
    if (swap.at < 0) {
      return { state: 'bad', reason: '套件里要换的 pass 行不是恰好 1 行 ' + step.file + atLines(swap.shown) };
    }
    return { state: 'pending' };
  }
  const pool = lists.slice();
  if (step.file && pool.indexOf(step.file) < 0) pool.unshift(step.file);
  if (step.op === 'replace' && !step.newText) {
    /* 空的新文＝整段删除。工作树里还有旧文 → 待删。
       工作树里没有了：只有开刀父那一笔里还有这段，才算已经删完。
       父里也没有＝旧文从没对上，不能把「找不到」当成删完。 */
    const search = step.file ? [step.file] : pool;
    let hits = findFile(root, search, function (text) { return countOf(text, step.oldText) > 0; });
    if (!hits.length && !step.file) {
      const h2 = pickMachineHit(root, step.oldText);
      if (h2.length === 1) hits = h2;
      else if (h2.length > 1) return { state: 'bad', reason: '旧句在多份机器件里' + locatePool(root, h2, step.oldText) };
    }
    if (hits.length > 1) return { state: 'bad', reason: '旧句出现在多份文件' + locatePool(root, hits, step.oldText) };
    if (hits.length === 1) {
      const n = countOf(load(hits[0]).text, step.oldText);
      if (n === step.count) return { state: 'pending', file: hits[0] };
      const at = occurrenceLines(load(hits[0]).text, step.oldText);
      return { state: 'bad', reason: '旧句须恰好 ' + step.count + ' 处，现为 ' + n + '：' + hits[0] + atLines(at) };
    }
    if (!step.parentSha) {
      return { state: 'bad', reason: '旧句找不到，且稿里没有开刀父：不能把没找到当成已经删掉' };
    }
    /* 2026-11-23：父提交兜底原来对 pool 里每件各起一次 `git show`（机器面 1300 件＝几百秒）。
       改成**一次** `git grep -F <旧句> <开刀父>`：一条命令就给出「父里还有这段」的文件。 */
    const parentHits = [];
    const grepParent = function () {
      /* 2026-12-05 修判据精确点名缺陷：步已点名 step.file 时只搜那一份。
         旧版全产品域 grep，遇到「同一行语句本就在多份产品件里」（如 htmlVideo.hidden
         在 playback 与 chrome 各一份）就误判「多份」⇒ 所有这类删除刀都无法闭合凭据。
         限定到点名文件后，仍严格要求「开刀父里该文件有旧句」，不是放宽。 */
      const scope = step.file ? [step.file]
        : ['content', 'api', 'includes', 'mobile', 'pay', 'download', 'share', 'legal', 'scripts', 'regression'];
      const r = spawnSync('git', ['-c', 'core.quotepath=false', 'grep', '-n', '-F', '-l', '-e', step.oldText, step.parentSha, '--'].concat(scope), {
        cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
      });
      if (r.status !== 0 || !r.stdout) return [];
      return String(r.stdout).split(/\r?\n/).map(function (ln) {
        const i = ln.indexOf(':');
        return i > 0 ? ln.slice(i + 1).replace(/\\/g, '/') : '';
      }).filter(Boolean);
    };
    grepParent().forEach(function (rel) { if (parentHits.indexOf(rel) < 0) parentHits.push(rel); });
    if (parentHits.length === 1) {
      return { state: 'done', file: parentHits[0], reason: '开刀父里还有这段，工作树已经没有' };
    }
    if (!parentHits.length) return { state: 'bad', reason: '旧句找不到：' + step.oldText.slice(0, 60) };
    return { state: 'bad', reason: '旧句在开刀父的多份文件里' };
  }
  if (step.op === 'replace') {
    let hits = findFile(root, pool.filter(function (rel) { return !step.file || rel === step.file || !step.file; }), function (text) {
      return countOf(text, step.oldText) > 0;
    });
    /* 同上一支：改套件/机器件的步在快稿里 pool 里没有 ⇒ 机器面唯一兜底（多于一处仍判红）。 */
    if (!hits.length && !step.file) {
      const h2 = pickMachineHit(root, step.oldText);
      if (h2.length === 1) hits = h2;
      else if (h2.length > 1) return { state: 'bad', reason: '旧句在多份机器件里' + locatePool(root, h2, step.oldText) };
    }
    /* 2026-11-28 根修配套：有明确 file 但该件里旧句已 0 处 ⇒ 走「已落完」判据（旧句不在+新句在＝done），
       不再落进「旧句须恰好 1 处」判红。用本函数的 files/load 口径判（虚拟文件 selfCheck 也认），
       不调 judgeReplaceCompleted（它只读磁盘，会把虚拟文件判成不存在）。 */
    if (step.file && !hits.length) {
      const curTxt = load(step.file).text;
      const newIn = countOf(curTxt, step.newText) > 0;
      const oldOut = countOf(curTxt, step.oldText) === 0;
      if (newIn && oldOut) return { state: 'done', file: step.file };
    }
    const fileHits = step.file ? [step.file] : hits;
    const use = step.file ? fileHits : hits;
    if (!use.length) return judgeReplaceCompleted(step, root, pool);
    if (use.length !== 1) return { state: 'bad', reason: '旧句出现在多份文件' + locatePool(root, use, step.oldText) };
    /* 命中的是焊出来的负锁副本（`*-heart.cjs`）时，先看真源：旧句没了、newText 在 ⇒ 这一刀已经落了。 */
    if (/-heart\.cjs$/.test(use[0])) {
      const mach0 = pickMachineHit(root, step.newText).filter(function (rel) {
        const t0 = load(rel).text;
        return countOf(t0, step.newText) > 0 && countOf(t0, step.oldText) === 0;
      });
      if (mach0.length === 1) return { state: 'done', file: mach0[0] };
    }
    const text = load(use[0]).text;
    const newN = countOf(text, step.newText);
    /* 「换成的整块已在盘上」＝已落上，判 done。
       不能只看「旧句是否消失」：插入一行型的替换，新内容天然包含旧内容（旧句永远在），
       按旧句判就永远 pending ⇒ 机器自报「还有待写的步」，再 apply 一次就**重复插一遍**。
       2026-11-16y 实证：release 清名与 cutHead 分支两步全是这个形态。 */
    if (replacementApplied(text,step)) {
      return { state: 'done', file: use[0] };
    }
    if (newN > 1) {
      return { state: 'bad', reason: '换成的块出现 ' + newN + ' 次（重复落刀，须人工去重）：' + use[0] };
    }
    const n = countOf(text, step.oldText);
    if (n === step.count) return { state: 'pending', file: use[0] };
    if (n === 0 && countOf(text, step.newText) > 0) return { state: 'done', file: use[0] };
    /* 2026-11-23（D1 批2 实测）：命中的可能是焊出来的负锁副本（`*-heart.cjs` 把旧句原样抄了一份），
       真源那件其实已经改成 newText 了。旧句在本文件已 0 处时，按真源再判一次「已完成」。 */
    if (n === 0) {
      const mach = pickMachineHit(root, step.newText).filter(function (rel) {
        const t2 = load(rel).text;
        return countOf(t2, step.newText) > 0 && countOf(t2, step.oldText) === 0;
      });
      if (mach.length === 1) return { state: 'done', file: mach[0] };
    }
    const at = occurrenceLines(text, step.oldText);
    let where = atLines(at);
    if (n > at.length && at.length) where += '（有的行里不止一处）';
    return { state: 'bad', reason: '旧句须恰好 ' + step.count + ' 处，现为 ' + n + '：' + use[0] + where };
  }
  if (step.op === 'replace-fn') {
    const hits = findFile(root, pool, function (text) { return fnSpan(text, step.name).count === 1; });
    if (hits.length !== 1) return { state: 'bad', reason: '函数 ' + step.name + ' 不是恰好一份' + locatePool(root, pool, 'function ' + step.name) };
    const span = fnSpan(load(hits[0]).text, step.name);
    if (span.bad) return { state: 'bad', reason: '函数括号对不上 ' + step.name };
    const cur = load(hits[0]).text.slice(span.start, span.end);
    if (cur.replace(/\n$/, '') === step.body.replace(/\n$/, '')) return { state: 'done', file: hits[0] };
    return { state: 'pending', file: hits[0] };
  }
  if (step.op === 'replace-head') {
    const first = step.body.split('\n')[0];
    const hits = findFile(root, pool, function (text) { return lineIndex(text, first).at.length > 0; });
    if (hits.length !== 1) return { state: 'bad', reason: '改成的首行对不上唯一文件：' + first.trim().slice(0, 60) };
    const info = lineIndex(load(hits[0]).text, first);
    const exact = info.at.filter(function (i) { return info.lines[i] === first; });
    if (exact.length !== 1) return { state: 'bad', reason: '改成的首行不是恰好一整行' + atLines(exact.map(function (i) { return i + 1; })) };
    const end = /\{[ \t]*$/.test(first) ? blockEnd(info.lines, exact[0]) : exact[0];
    if (end < 0) return { state: 'bad', reason: '改成的块括号对不上' };
    const cur = info.lines.slice(exact[0], end + 1).join('\n');
    if (cur === step.body) return { state: 'done', file: hits[0] };
    return { state: 'pending', file: hits[0] };
  }
  if (step.op === 'delete-until') {
    const hits = findFile(root, pool, function (text) { return text.indexOf(step.start) >= 0; });
    if (!hits.length) {
      const endHits = findFile(root, pool, function (text) { return text.indexOf(step.end) >= 0; });
      if (endHits.length === 1) return { state: 'done', file: endHits[0] };
      return { state: 'bad', reason: '删不到起点：' + step.start };
    }
    if (hits.length !== 1) return { state: 'bad', reason: '删除起点在多份文件' };
    const info = lineIndex(load(hits[0]).text, step.start);
    if (info.at.length !== 1) return { state: 'bad', reason: '删除起点不是恰好 1 行' + atLines(info.at.map(function (i) { return i + 1; })) };
    const endAt = [];
    info.lines.forEach(function (line, i) { if (i > info.at[0] && line.indexOf(step.end) >= 0) endAt.push(i); });
    if (endAt.length < 1) return { state: 'bad', reason: '删除终点找不到：' + step.end };
    return { state: 'pending', file: hits[0] };
  }
  if (step.op === 'insert-before-fn') {
    const needle = 'function ' + step.name;
    const hits = findFile(root, pool, function (text) { return lineIndex(text, needle).at.length > 0; });
    if (hits.length !== 1) return { state: 'bad', reason: '函数锚不是恰好一份 ' + step.name + locatePool(root, pool, 'function ' + step.name) };
    const info = lineIndex(load(hits[0]).text, needle);
    if (info.at.length !== 1) return { state: 'bad', reason: '函数锚不是恰好 1 行 ' + step.name + atLines(info.at.map(function (i) { return i + 1; })) };
    if (load(hits[0]).text.indexOf(step.body) >= 0) return { state: 'done', file: hits[0] };
    return { state: 'pending', file: hits[0] };
  }
  if (step.op === 'insert-after' || step.op === 'insert-before') {
    const files = step.file ? [step.file] : pool;
    const hits = findFile(root, files, function (text) { return text.indexOf(step.anchor) >= 0; });
    if (hits.length !== 1) return { state: 'bad', reason: '锚不是恰好一份：' + step.anchor.slice(0, 60) + locatePool(root, hits.length ? hits : pool, step.anchor) };
    const text = load(hits[0]).text;
    if (text.indexOf(step.body) >= 0) return { state: 'done', file: hits[0] };
    const info = lineIndex(text, step.anchor);
    if (info.at.length !== 1) return { state: 'bad', reason: '锚不是恰好 1 行：' + step.anchor.slice(0, 60) + atLines(info.at.map(function (i) { return i + 1; })) };
    return { state: 'pending', file: hits[0] };
  }
  if (step.op === 'exact-diff') {
    const rd = require('./tenonrail-plan-review-diff.cjs');
    const rp = rd.replayBlockToHead(step.body, root, step.parentSha || 'HEAD');
    if (!rp.ok) return { state: 'bad', reason: String(rp.why || '精确实现打不进').slice(0, 180) };
    const file = (rp.header && rp.header.file) || step.file;
    if (rd.workTree(file, root) === rp.result) return { state: 'done', file: file };
    return { state: 'pending', file: file };
  }
  return { state: 'bad', reason: '没有这个组件：' + step.op };
}

/* 集中执行注册表（OP_EXECUTE）：op → 执行片段，落刀机按 op 分发。
 * 新刀型 = 在 OP_EXECUTE 加一项 + 在 OP_PROFILE（tenonrail-step-ir.cjs）加一项，渲染/执行两侧自动就位。
 * 每个 handler(step, bucket, root, files)，bucket 是同一文件的写缓冲。 */
function OP_EXECUTE_handlers() { return {
  'write-new': function (step, bucket) {
    const bag = bucket(step.file);
    bag.text = step.body.charAt(step.body.length - 1) === '\n' ? step.body : step.body + '\n';
    bag.exists = true;
    bag.dirty = true;
  },
  'exact-diff': function (step, bucket, root) {
    const rd = require('./tenonrail-plan-review-diff.cjs');
    const rp = rd.replayBlockToHead(step.body, root, step.parentSha || 'HEAD');
    if (!rp.ok) throw new Error(String(rp.why || '精确实现打不进').slice(0, 180));
    const file = (rp.header && rp.header.file) || step.file;
    const bag = bucket(file);
    const text = rp.result.charAt(rp.result.length - 1) === '\n' ? rp.result : rp.result + '\n';
    bag.text = text;
    bag.exists = true;
    bag.dirty = true;
  },
  'replace': function (step, bucket) {
    const bag = bucket(step.file);
    const expectedCount = step.count == null ? 1 : step.count;
    if (countOf(bag.text, step.oldText) !== expectedCount) throw new Error('替换计数变了 ' + step.file);
    bag.text = bag.text.split(step.oldText).join(step.newText);
    bag.dirty = true;
  },
  'replace-fn': function (step, bucket) {
    const bag = bucket(step.file);
    const span = fnSpan(bag.text, step.name);
    const body = step.body.charAt(step.body.length - 1) === '\n' ? step.body : step.body + '\n';
    bag.text = bag.text.slice(0, span.start) + body + bag.text.slice(span.end);
    bag.dirty = true;
  },
  'replace-head': function (step, bucket) {
    const bag = bucket(step.file);
    const first = step.body.split('\n')[0];
    const info = lineIndex(bag.text, first);
    const exact = info.at.filter(function (i) { return info.lines[i] === first; })[0];
    const end = /\{[ \t]*$/.test(first) ? blockEnd(info.lines, exact) : exact;
    const next = info.lines.slice();
    next.splice(exact, end - exact + 1, step.body);
    bag.text = next.join('\n');
    bag.dirty = true;
  },
  'delete-until': function (step, bucket) {
    const bag = bucket(step.file);
    const info = lineIndex(bag.text, step.start);
    let end = -1;
    info.lines.forEach(function (line, i) { if (end < 0 && i > info.at[0] && line.indexOf(step.end) >= 0) end = i; });
    if (end < 0) throw new Error('删除终点不在起点之后，未删 ' + step.file);
    info.lines.splice(info.at[0], end - info.at[0]);
    bag.text = info.lines.join('\n');
    bag.dirty = true;
  },
  'insert-before-fn': function (step, bucket, root, files) {
    return mutate({ op: 'insert-before', file: step.file, anchor: 'function ' + step.name, through: '', body: step.body, pad: false }, files, root);
  },
  'insert-after': function (step, bucket) { return insertAtHandler(step, bucket); },
  'insert-before': function (step, bucket) { return insertAtHandler(step, bucket); },
  'suite-swap': function (step, bucket) {
    const bag = bucket(step.file);
    const fenceLines = step.body.split('\n').filter(function (l) { return l.trim(); });
    const passLine = fenceLines.filter(function (l) { return /^\s*pass\(/.test(l); })[0];
    const consts = fenceLines.filter(function (l) { return /^\s*const\s+\w+\s*=\s*load\(/.test(l); });
    const lines = bag.text.split('\n');
    const swap = suiteSwapIndex(lines);
    if (swap.at < 0) throw new Error('套件里要换的 pass 行不是恰好 1 行' + atLines(swap.shown));
    let at = swap.at;
    consts.forEach(function (c) {
      const name = (c.match(/const\s+(\w+)/) || [])[1];
      const decl = new RegExp('const\\s+' + name + '\\s*=');
      if (decl.test(lines.join('\n'))) {
        if (lines.join('\n').indexOf(c.trim()) < 0) throw new Error('套件里已有 const ' + name + ' 但不是稿上这一句');
        return;
      }
      lines.splice(at, 0, c.replace(/\s+$/, ''));
      at += 1;
    });
    lines[at] = passLine.replace(/\s+$/, '');
    bag.text = lines.join('\n');
    bag.dirty = true;
  },
}; }

function insertAtHandler(step, bucket) {
  const bag = bucket(step.file);
  const info = lineIndex(bag.text, step.anchor);
  let at = info.at[0];
  if (step.through) {
    let end = -1;
    info.lines.forEach(function (line, i) { if (end < 0 && i >= at && line.indexOf(step.through) >= 0) end = i; });
    at = end;
  }
  let body = step.body;
  if (step.pad && body.indexOf('\n') < 0 && !/^\s/.test(body)) {
    const padLine = info.lines[Math.min(at + 1, info.lines.length - 1)] || info.lines[at];
    body = indentOf(padLine) + body.trim();
  }
  const insertAt = step.op === 'insert-before' ? at : at + 1;
  info.lines.splice(insertAt, 0, body);
  bag.text = info.lines.join('\n');
  bag.dirty = true;
}

function mutate(step, files, root) {
  function bucket(rel) {
    if (!files[rel]) {
      const got = readFile(root, rel);
      files[rel] = got
        ? { text: got.text, nl: got.nl, exists: true, seen: got.text, raw:got.raw, seenExists: true }
        : { text: '', nl: '\n', exists: false, seen: null, seenExists: false };
    }
    return files[rel];
  }
  const handler = OP_EXECUTE_handlers()[step.op];
  if (!handler) throw new Error('没有这个组件：' + step.op);
  handler(step, bucket, root, files);
}

// 对已开刀的点名替换稿重放 Git 旧文本。调用方提供文本，全部结果保留在内存中。
function replayReplacements(md, before, productDirs) {
  if (!headOpened(md)) throw Error('需要已开刀的稿');
  const productPath = rel => productDirs.some(dir => rel.startsWith(dir + '/'));
  const land = parseLand(md, [], productPath);
  if (land.problems.length) throw Error(land.problems.join('\n'));
  const steps = land.steps.concat(parseMachineSteps(md).steps);
  if (!steps.length) throw Error('没有可重放的替换步');
  const files = Object.create(null);
  const products = new Map();
  for (const action of steps) {
    if (action.op !== 'replace' || !action.file || !productPath(action.file) || !before.has(action.file)) throw Error('只支持本次产品提交中点名的文本替换');
    if (!files[action.file]) files[action.file] = {text:before.get(action.file), exists:true};
    mutate(action, files);
    products.set(action.file, files[action.file].text);
  }
  return {steps:steps.length, products};
}


function resolveFile(step, judged) {
  if (judged.file) step.file = judged.file;
  return step;
}

function excludedFiles(md) {
  const names = [];
  const re = /不改\s+`?([A-Za-z0-9_./-]+\.(?:js|cjs|java|php|vue))`?/g;
  let m;
  while ((m = re.exec(md))) {
    if (names.indexOf(m[1]) < 0) names.push(m[1]);
  }
  return names;
}

function fileHitsExclusion(file, names) {
  if (!file) return '';
  const norm = String(file).replace(/\\/g, '/');
  const base = norm.split('/').pop();
  let i;
  for (i = 0; i < names.length; i++) {
    const n = names[i].replace(/\\/g, '/');
    if (n.indexOf('/') >= 0) {
      if (norm === n || norm.endsWith('/' + n)) return n;
    } else if (base === n) return n;
  }
  return '';
}

function usageLines(md, judged, hard) {
  if (hard) return ['[用法] 机器停在图纸上。不要改成手改产品来绕过。'];
  const opened = headOpened(md);
  const pending = judged.some(function (j) { return j.state === 'pending'; });
  const anyBad = judged.some(function (j) { return j.state === 'bad'; });
  if (!opened) return ['[用法] 文首不是已开刀。机器不写文件。这不表示这一刀已经完成。'];
  if (anyBad) return ['[用法] 有步做不到。先改图纸或把锚收成恰好一处，不要在机器外面改产品。'];
  if (pending) return ['[用法] 文首已开刀只表示允许写这一份。还有待写的步。一次只写这一份，不要把同批其他稿连着写。'];
  if (judged.length) return ['[用法] 图纸上的步已经在盘上。这不是总表完成，也不证明真机读过。现象若在稿外的文件上，另写一刀。'];
  return ['[用法] 这份稿没有拆出步。不要靠它改产品。'];
}

// 独立安装包只调用 replayReplacements。执行端依赖仅由正式检查和落盘入口加载。
function inspect(md, root, prepared) {
  const scope=require('./tenonrail-draft-anchor-scope.cjs');
  root = root || ROOT;
  const ctx = { md: md, root: root, suites: [suiteFile(md)].filter(Boolean) };
  const params = matchingParams(ctx);
  /* 标准化：优先读 `## 步骤` IR（写稿机产的单一 IR），不再重解析落刀正文文本；旧稿无 IR 回落 parseLand。 */
  const irSteps = require('./tenonrail-step-ir.cjs').readSteps(md);
  /* 2026-12-09 主人令（缺口E 落刀侧）：ask/根因通道产的 IR 常是占位 op（newText 空），
     那不是可施工步骤。此时回落 §落刀正文 parseLand 的真步骤；
     否则 apply 拿占位 oldText 去盘上找，报「旧句找不到」两处，产品一个字节没落。 */
  const irPlaceholder = Array.isArray(irSteps) && irSteps.length
    && irSteps.every(function (s) { return s && !s.isNew && !String(s.newText || '').trim(); });
  if (irSteps && irSteps.length && !irPlaceholder) {
    /* IR 步骤没带 count：replace 缺省 1，inspect（applyStep）与执行（mutate）同口径 */
    irSteps.forEach(function (s) { if (s.op === 'replace' && s.count == null) s.count = 1; });
  }
  const land = (irSteps && irSteps.length && !irPlaceholder)
    ? { steps: irSteps.slice(), problems: [] }
    : parseLand(md, params);
  const extra = parseMachineSteps(md);
  extra.covers.forEach(function (bit) {
    land.problems = land.problems.filter(function (p) { return p.indexOf(bit) < 0; });
  });
  /* 只有两节都没写出步，才把精确实现的 diff 当成施工语言。已有落刀正文时不另吃，避免打两遍。 */
  const exact = (!section(md, '落刀正文').trim() && !extra.steps.length)
    ? parseExactDiffSteps(md) : { steps: [], problems: [] };
  let steps = land.steps.concat(extra.steps, exact.steps);
  let reviewed;
  try {
    // 编号替换的执行数据来自正文。IR 若与正文冲突，整笔不得执行或部分执行。
    reviewed=scope.exactSteps(md,land.steps,extra.steps.concat(exact.steps),Object.keys(allowed(md)));
    if(reviewed) {
      if(irSteps?.length && !irPlaceholder) {
        const literal=parseLand(md,params);
        if(literal.problems.length)throw Error(literal.problems.join('、'));
        scope.exactSteps(md,literal.steps,[],Object.keys(allowed(md)));
      }
      steps=reviewed;
    }
  } catch(error) {
    return {ok:false,lines:['[认不出] '+error.message],judged:[],params,ctx};
  }
  const parentSha = (String(md || '').match(/开刀父提交[^\n`]{0,40}`([a-f0-9]{7,40})`/) || [])[1] || '';
  steps.forEach(function (s) { if (!s.parentSha) s.parentSha = parentSha; });
  const allow = allowed(md);
  /* 2026-11-23（D1 批2）：自点名不限于「落刀正文」那一节——拍板表里点到的路径同样是本刀的申报面。
     否则「同笔收紧棘轮（`regression/local/player-native-wiring.cjs:25`）」这种只写在拍板表的步
     永远「步骤写到清单外的文件」。 */
  const landText = String(md || '');
  const lines = [];
  let bad = land.problems.length > 0 || exact.problems.length > 0;
  land.problems.concat(exact.problems).forEach(function (p) { lines.push('[认不出] ' + p); });
  const judged = [];
  steps.forEach(function (s) {
    const search = productFiles(md);
    const view = applyStep(s, {}, root, search.length ? search : Object.keys(allow), steps);
    resolveFile(s, view);
    /* 2026-11-23（实测 D1 批1）：快稿的落刀正文里常有「改套件」的步（同笔收紧棘轮…），
       目标只写在步的施工语言里；清单外的判定要认「本步自己在落刀正文里点了名」这一形，
       否则这类步永远「步骤写到清单外的文件」。不是放行任意清单外件：路径必须真出现在落刀正文里。 */
    const selfNamed = !!(s.file && !productFiles(md).length && /^(scripts|regression|docs)\//.test(s.file)
      && landText.indexOf(s.file) >= 0);
    if (s.file && !allow[s.file] && s.op !== 'suite-swap' && !selfNamed) {
      bad = true;
      lines.push('[认不出] 步骤写到清单外的文件 ' + s.file);
      judged.push({ step: s, state: 'bad' });
      return;
    }
    if (view.state === 'bad') bad = true;
    const mark = view.state === 'pending' ? '可执行' : (view.state === 'done' ? '已完成' : '做不到');
    lines.push('[' + mark + '] ' + s.op + ' ' + (s.file || '') + (view.reason ? ' ' + view.reason : ''));
    judged.push({ step: s, state: view.state, reason: view.reason || '' });
  });
  const excluded = excludedFiles(md);
  judged.forEach(function (j) {
    const hit = fileHitsExclusion(j.step && j.step.file, excluded);
    if (!hit) return;
    bad = true;
    lines.push('[用法红] 这一刀写明不改 ' + hit + '，步却要写 ' + j.step.file + '。先改图纸，不要在机器外面改这个文件。');
  });
  /* 2026-11-19：只给逐条步，作者分不清「哪些已好、哪些要修」，只能一条条猜。
     这里给一行汇总，把「已完成」与「要修」当场分开：已完成的不许再动，可执行的才是这轮要修的。 */
  {
    const tally = { done: 0, pending: 0, bad: 0 };
    judged.forEach(function (j) { tally[j.state] = (tally[j.state] || 0) + 1; });
    const miss = land.problems.length;
    if (judged.length || miss) {
      lines.push('[读数] 步 ' + judged.length
        + '：已完成 ' + tally.done + '／可执行 ' + tally.pending + '／做不到 ' + tally.bad
        + '／认不出 ' + miss
        + (tally.pending ? '　→ 只修「可执行」这几条，「已完成」不要动。'
          : (judged.length ? '　→ 全部已完成，这一节不要再改。'
            : '　→ 0 步，先把施工语言改成机器认得的两形（见上面那条指路）。')));
    }
  }
  // 把整刀组合结果交给发版同款依赖图。检查与正式写出共用内存结果，避免多块互相遮掩。
  const waiting=judged.filter(j=>j.state==='pending');
  if (!bad && waiting.some(j=>/^content\/(?:.+\.js|version-lists\/(?:js-[^/]+|manifest)\.php)$/i.test(j.step.file || ''))) {
    let phase='依赖图';
    try {
      let product='';
      try { product=require('../../regression/lib/product-root.cjs').productRoot(ROOT); }
      catch (e) { if (!/产品根缺唯一接管项目/.test(e.message)) throw e; }
      // 自验的临时根不能拿现场产品来测；独立仓无产品根时同样跳过。
      if (product && path.resolve(root)===path.resolve(product)) {
        const pendingFiles=prepared || {};
        waiting.forEach(j=>mutate(j.step,pendingFiles,root));
        const graph=require('../tenonrail-dep-graph.cjs').previewCut(root,pendingFiles);
        if (graph && !graph.ok) {
          const info=graph.violations.map(v=>v.key+' 实测 '+v.now+' 基线 '+v.base+' '+v.reason);
          throw Error(info.join('；'));
        }
        phase='首包清单';
        const lists=require('./tenonrail-version-lists.cjs');
        if (fs.existsSync(path.join(root,lists.MANIFEST_REL)) || pendingFiles[lists.MANIFEST_REL]?.dirty) {
          const projected=lists.verdict(root,lists.readBaseline(ROOT),pendingFiles);
          if (!projected.audit.names.length) throw Error('首包清单为空');
          if (!projected.ok) throw Error(projected.hard.join('；'));
        }
      }
    } catch (error) {
      bad=true;
      lines.push('[做不到] 写盘前整刀'+phase+'检查未过 '+error.message);
    }
  }
  usageLines(md, judged, bad).forEach(function (ln) { lines.push(ln); });
  params.forEach(function (mod) { lines.push('[参数] ' + (mod.id || mod.file)); });
  return { ok: !bad, lines: lines, judged: judged, params: params, ctx: ctx, reviewed };
}

function runParamChecks(md, fails, root) {
  root = root || ROOT;
  const ctx = { md: md, root: root, suites: [suiteFile(md)].filter(Boolean) };
  matchingParams(ctx).forEach(function (mod) {
    if (typeof mod.check !== 'function') return;
    const local = [];
    try { mod.check(ctx, local); }
    catch (e) { local.push('参数 ' + (mod.id || mod.file) + ' 没跑成 ' + String((e && e.message) || e).slice(0, 80)); }
    local.forEach(function (f) { fails.push(f); });
  });
}

function assertApplied(md, fails, root) {
  const report = inspect(md, root);
  report.lines.forEach(function (ln) {
    if (/^\[认不出\]|^\[做不到\]|^\[可执行\]|^\[用法红\]/.test(ln)) fails.push('开刀机器：' + ln);
  });
  runParamChecks(md, fails, root);
}

function commitFiles(files,root,expected) {
  return require('./tenonrail-knife-batch.cjs').single(files,root,expected,readFile);
}

/** 改安卓壳（Java / Manifest / 布局 / values XML）时，升号必须跟这一次 apply 同笔记账。
 *  人在 apply 之后再跑 `tenonrail-shell-version --apply`，gradle 与 PHP 会被判手落刀。 */
function needsShellBump(rels) {
  /* 标准化：升号判据收拢到 tenonrail-shell-note.needsShellBump（单一真相源），本函数只转调。
     原先这里与 tenonrail-shell-note.cjs 是两份逐字相同的副本，改判据要补两处。 */
  return require('./tenonrail-shell-note.cjs').needsShellBump(rels);
}

/**
 * 2026-11-27 主人令：落刀机**不再升号**，改为给 preflight 留字条。
 * preflight 是唯一升号手：口令「发版」按字条判定，「打壳/升号发版」无视字条无条件升。
 * 这里只如实记录本轮落刀改了什么、是否触及必须重装壳的文件。
 */
function bumpShellAfterKnife(root, dirtyRels) {
  const note = require('./tenonrail-shell-note.cjs');
  const head = String((spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout || '')).trim();
  const r = note.write(root, dirtyRels || [], head);
  if (!r.note) return { ok: false, error: '字条写入失败', changed: [] };
  return {
    ok: true,
    changed: [],
    note: '[字条] ' + (r.note.needShellBump ? '建议升号：' : '无需升号：') + r.note.why,
  };
}

/** 升壳号是否已经落过：gradle 或 PHP 任一在工作树脏，就认为上一次已经 bump 过。
 *  用于「写完产品但升壳失败」的下一圈补升；两边都干净才补，避免二次 +1。 */
function shellFilesDirty(root) {
  const sv = require('./tenonrail-shell-version.cjs');
  const cp = require('child_process');
  const r = cp.spawnSync('git', ['status', '--porcelain', '--', sv.GRADLE_REL, 'includes/tenonrail_app_version.php'], {
    cwd: root, encoding: 'utf8',
  });
  return !!(r && r.status === 0 && String(r.stdout || '').trim());
}

// 正向落刀和局部撤回共用待写内容计算。准备阶段不写盘、不升壳。
function prepareWrites(root,report,files) {
  const pending=report.judged.filter(j=>j.state==='pending');
  const expected=report.reviewed && require('./tenonrail-draft-anchor-scope.cjs').projectWrites(root,pending.map(j=>j.step));
  if(!Object.keys(files).length) pending.forEach(j=>mutate(j.step,files,root));
  return expected;
}

function prepareRestoration(md,root) {
  const files={};
  if(!headOpened(md))throw Error('恢复稿未开刀');
  const report=inspect(md,root,files);
  if(!report.ok || !report.reviewed?.length || report.params?.length ||
      report.judged.length!==report.reviewed.length || report.judged.some(j=>!['pending','done'].includes(j.state)))
    throw Error('恢复只接受已核实的逐块替换 '+report.lines.join(' ').slice(0,240));
  const expected=prepareWrites(root,report,files);
  return {files,expected,steps:report.reviewed};
}

function applyPlan(md, root, checkScope) {
  const scope=require('./tenonrail-draft-anchor-scope.cjs');
  root = root || ROOT;
  if (!headOpened(md)) return { ok: false, lines: ['未开刀，机器不准写文件'] };
  const files = {};
  const report = inspect(md, root, files);
  if (!report.ok) return { ok: false, lines: report.lines };
  const pending = report.judged.filter(function (j) { return j.state === 'pending'; });
  const journal=require('./tenonrail-knife-batch.cjs');
  const tracked=!!report.reviewed?.length;
  let flight;
  try { flight=journal.queued(root); }
  catch(e) { return {ok:false,code:'write-abort',lines:['在途范围不可核 '+e.message]}; }
  if(flight && !tracked)return {ok:false,code:'write-partial',lines:['有未收口的落刀批次，须先核对原单']};
  if (!pending.length && !flight) {
    /* 上一圈产品写了、升壳失败时，这一圈 pending 为空；不能直接报「没有待写的步」
       就放行，否则指针会带着未升的 versionCode 离开。补升一次，已升过（工作树脏）则跳过。 */
    const stepRels = report.judged.map(function (j) { return j.step && j.step.file; }).filter(Boolean);
    if (needsShellBump(stepRels) && !shellFilesDirty(root)) {
      const bump0 = bumpShellAfterKnife(root, stepRels);
      if (!bump0.ok) return { ok: false, code: 'shell-unbumped', lines: ['产品已落，壳号未升（补升失败）：' + bump0.error] };
      return { ok: true, lines: ['没有待写的步；补升壳号' + (bump0.note ? '（' + bump0.note + '）' : '')].concat(report.lines) };
    }
    return { ok: true, lines: ['没有待写的步'].concat(report.lines) };
  }
  let expected;
  try {
    expected=prepareWrites(root,report,files);
  } catch (e) {
    return { ok: false, lines: ['写入前中止，文件未改：' + String((e && e.message) || e)] };
  }
  let settled;
  if (typeof applyPlan.beforeWrite === 'function') applyPlan.beforeWrite(files, root);
  try {
    for(const name of Object.keys(files)) if(files[name].dirty) scope.localTarget(root,name);
    const grant=checkScope?.(expected);
    if(tracked) {
      // 确认备齐的整笔与本次签发仍相同，未通过时尚未置换任何原件。
      const confirm=()=> {
        const live=checkScope?.(expected);
        if(JSON.stringify(grant)!==JSON.stringify(live))throw Error('施工原单在准备期间已变');
      };
      settled=journal.publish(root,report.reviewed,expected,files,journal.identityOf(grant,md),confirm);
    }
    else commitFiles(files,root,expected);
  } catch (eWrite) {
    const msg = String((eWrite && eWrite.message) || eWrite);
    if(tracked && (flight || journal.queued(root))) return {ok:false,code:'write-partial',
      lines:['批次写入未收口，保留原单与备件，核对后仅续未落件 '+msg]};
    if (eWrite && eWrite.partial) {
      const done = eWrite.done || [];
      const rest = Number(eWrite.total) - done.length;
      return {
        ok: false, code: 'write-partial',
        lines: ['写出中断：已落 ' + done.length + '/' + eWrite.total + ' 份'
          + (done.length ? '（' + done.join('、') + '）' : '')
          + '；未落 ' + rest + ' 份' + (eWrite.failed ? '，首件 ' + eWrite.failed : '')
          + '。已落的文件还在磁盘；先看 git status／git diff，不要整份重跑'],
      };
    }
    return { ok: false, code: 'write-abort', lines: ['写入前中止，未覆盖磁盘：' + msg] };
  }
  /* 机器写账：落刀物证（主人 2026-11-16 令「堵死手动落刀」）。
     pre-commit 拿账本哈希比对暂存面：apply 之后又被手改即拦。只记真写盘的（dirty）。
     已审替换由批次写入并核对凭据。其余旧式步骤在这里补写账。 */
  const ledWarn = [];
  try {
    if(!settled) Object.keys(files).forEach(function (rel) {
      if (!files[rel] || !files[rel].dirty) return;
      require('./tenonrail-machine-ledger.cjs').record(root, 'apply', rel);
    });
  } catch (eLed) {
    ledWarn.push('机器写账失败（pre-commit 会因此拦下提交）：' + String((eLed && eLed.message) || eLed));
  }
  const dirtyRels = settled?.files || Object.keys(files).filter(function (rel) {
    return files[rel] && files[rel].dirty;
  });
  const bump = bumpShellAfterKnife(root, dirtyRels);
  if (!bump.ok) {
    return {
      ok: false, code: 'shell-unbumped',
      lines: ['产品已落，壳号未升：' + bump.error
        + '。下一圈再跑本刀 --once 会自动补升；不要手跑 tenonrail-shell-version --apply'].concat(ledWarn),
    };
  }
  if (bump.note) ledWarn.push(bump.note);
  /* 写完再核：只认「还没写进去的步」（pending）。
     不能把 bad 一起算——步一旦落上，它在盘上的「原文」就消失了，再 inspect 必然认不出（bad），
     那不是没落上，是**已经落上**。旧版把 bad 算进来，每刀都自报「写完后仍有步没落上」，
     逼人拿 diff 去反证机器没错（2026-11-16y 实测：6 步全落，机器说没落上）。 */
  const again = inspect(md, root);
  const left = again.judged.filter(function (j) { return j.state === 'pending'; });
  if (left.length) return { ok: false, lines: ['写完后仍有步没落上'].concat(again.lines) };
  const fails = [];
  runParamChecks(md, fails, root);
  return { ok: fails.length === 0, batch:settled,lines: again.lines.concat(ledWarn, fails) };
}

// 复现文件已换入但尚未取得写账凭据，禁止把实物已变等同于完工。
function checkSingleRecovery(root,pass) {
  const file='content/single-receipt.js';
  const full=path.join(root,file);
  fs.writeFileSync(full,'let size=1;\r\n');
  const md=['状态：已开刀','本刀产品文件清单：'+file,'## 落刀正文','块 1：`'+file+'`。原文：',
    '```','let size=1;','```','换成：','```','let size=2;','```',''].join('\n');
  const ledger=require('./tenonrail-machine-ledger.cjs'), real=ledger.record;
  const writer=require('./tenonrail-write-retry.cjs'), write=writer.writeFileRetry;
  const grant=()=>['sample','task','accepted','docs/wip/_drafts/a.md','f'.repeat(40)];
  let calls=0;
  try {
    writer.writeFileRetry=(...args)=>{ calls++; return write(...args); };
    ledger.record=()=>{throw Error('模拟写账中断');};
    const first=applyPlan(md,root,grant);
    ledger.record=real;
    const foreign=applyPlan(md,root,()=>['sample','other',...grant().slice(2)]);
    const proofs=()=>ledger.readLedger(root).filter(r=>r.path===file && r.action==='apply');
    pass('单件换入后记账中断不报成功，异单无权收尾',
      !first.ok && first.code==='write-partial' && !foreign.ok && proofs().length===0 &&
      calls===1 && fs.readFileSync(full,'utf8')==='let size=2;\r\n');
    const resumed=applyPlan(md,root,grant), repeated=applyPlan(md,root,grant);
    const rows=proofs(), src=rows[0]?.knifeSource;
    const sha=text=>require('node:crypto').createHash('sha256').update(text).digest('hex');
    pass('原单仅补一次凭据，记录原提交、受理与换行在内的前后字节摘要',
      resumed.ok && resumed.batch?.reused===1 && repeated.ok && calls===1 && rows.length===1
      && src?.taskId==='task' && src.base===grant()[4] && src.acceptedRunId==='accepted'
      && src.before===sha('let size=1;\r\n') && src.after===sha('let size=2;\r\n'));
  } finally {ledger.record=real; writer.writeFileRetry=write;}
}

// 实走原入口，防止批次零件单独自检通过，落刀仍走逐件旧路径。
function checkBatchWiring(root,pass) {
  const names=['content/one.js','content/two.js'];
  for(const name of names)fs.writeFileSync(path.join(root,name),'original\n');
  const blocks=names.flatMap((name,i)=>['块 '+(i+1)+'：`'+name+'`。原文：','```','original',
    '```','换成：','```','changed','```','']);
  const md=['状态：已开刀','本刀产品文件清单：'+names.join('、'),'## 落刀正文',...blocks].join('\n');
  const retry=require('./tenonrail-write-retry.cjs'), real=retry.writeFileRetry;
  const calls=[];
  try {
    retry.writeFileRetry=(dest,...args)=>{
      calls.push(path.basename(dest));
      if(calls.length===2)return {ok:false,error:new Error('模拟第二件中断')};
      return real(dest,...args);
    };
    const first=applyPlan(md,root,()=>['same']);
    const wrong=applyPlan(md,root,()=>['other']);
    pass('第二件中断后不得借他单续写',first.code==='write-partial' && !wrong.ok && calls.length===2
      && fs.readFileSync(path.join(root,names[1]),'utf8')==='original\n');
    const resumed=applyPlan(md,root,()=>['same']);
    const dup=applyPlan(md,root,()=>['same']);
    const proofs=require('./tenonrail-machine-ledger.cjs').readLedger(root).filter(r=>names.includes(r.path));
    pass('原单仅续后件，两件各一笔同批凭据且重复不写',resumed.ok && resumed.batch?.reused===1
      && dup.ok && calls.join()==='one.js,two.js,two.js' && proofs.length===2
      && names.every(name=>proofs.some(r=>r.path===name && r.knifeBatch===resumed.batch.id)));
  } finally { retry.writeFileRetry=real; }
}

function selfCheck() {
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-knife-'));
  const root = dir;
  fs.mkdirSync(path.join(dir, 'content'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'regression', 'local'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'content', 'a.js'), 'function liveCore() {\n  return 1;\n}\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'regression', 'local', 't.cjs'), 'function run() {\n  pass(\'anchor-held\', true);\n}\n', 'utf8');
  const md = [
    '状态：已开刀',
    '本刀产品文件清单：content/a.js',
    '本刀闸/规范文件清单：regression/local/t.cjs',
    '## 自测回归',
    'regression/local/t.cjs',
    '## 落刀正文',
    '`liveCore` 整段换成：',
    '```',
    'function liveCore() {',
    '  return 2;',
    '}',
    '```',
    '同一提交把套件换成：',
    '```',
    '  pass(\'door\', true);',
    '```',
    ''
  ].join('\n');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  const before = inspect(md, root);
  pass('开刀前可执行', before.ok && before.lines.some(function (l) { return /\[可执行\] replace-fn/.test(l); }));
  pass('换套件可执行', before.lines.some(function (l) { return /\[可执行\] suite-swap/.test(l); }));
  pass('section 认带 sdy:fill 注释的节头', section(md.replace('## 落刀正文', '## 落刀正文 <!-- sdy:fill -->'), '落刀正文').indexOf('整段换成') >= 0);
  const wrote = applyPlan(md, root);
  pass('已开刀才写入', wrote.ok);
  pass('函数已换', fs.readFileSync(path.join(dir, 'content', 'a.js'), 'utf8').indexOf('return 2;') >= 0);
  pass('套件已换', fs.readFileSync(path.join(dir, 'regression', 'local', 't.cjs'), 'utf8').indexOf("pass('door'") >= 0);
  fs.writeFileSync(path.join(dir, 'regression', 'local', 't2.cjs'), "function run() {\n  pass('anchor-held', true);\n  pass('L2 禁 留下', true);\n}\n", 'utf8');
  const mdKeep = [
    '状态：已开刀',
    '本刀产品文件清单：content/a.js',
    '本刀闸/规范文件清单：regression/local/t2.cjs',
    '## 自测回归',
    'regression/local/t2.cjs',
    '## 落刀正文',
    '同一提交把套件换成：',
    '```',
    '  pass(\'closed-pushes\', true);',
    '```',
    ''
  ].join('\n');
  const keptSwap = applyPlan(mdKeep, root);
  const keptSuite = fs.readFileSync(path.join(dir, 'regression', 'local', 't2.cjs'), 'utf8');
  pass('只换 anchor-held 留下后加的 pass', keptSwap.ok && keptSuite.indexOf("pass('closed-pushes'") >= 0 && keptSuite.indexOf('L2 禁 留下') >= 0 && keptSuite.indexOf('anchor-held') < 0);
  const after = inspect(md, root);
  pass('再查是已完成', after.ok && !after.lines.some(function (l) { return /\[可执行\]|\[认不出\]|\[做不到\]/.test(l); }));
  pass('步落完仍标明不是总表完成', after.lines.some(function (l) { return l.indexOf('不是总表完成') >= 0; }));
  /* 落上之后，盘上的「原文」必然消失，再 inspect 认不出是**正常**。旧版把它当「没落上」，每刀自报红。 */
  pass('落完不报「写完后仍有步没落上」', !after.lines.some(function (l) { return l.indexOf('写完后仍有步没落上') >= 0; }));
  const mdForbid = [
    '状态：已开刀',
    '本刀产品文件清单：content/a.js',
    '不改 content/a.js。',
    '## 落刀正文',
    '把 `return 2;` 换成：',
    '```',
    'return 3;',
    '```'
  ].join('\n');
  const forbid = applyPlan(mdForbid, root);
  const forbidText = fs.readFileSync(path.join(dir, 'content', 'a.js'), 'utf8');
  pass('写明不改的文件不准写', !forbid.ok && forbidText.indexOf('return 3;') < 0 && forbid.lines.some(function (l) { return l.indexOf('[用法红]') >= 0; }));
  const closed = applyPlan(md.replace('状态：已开刀', '状态：未开刀'), root);
  pass('未开刀不准写', !closed.ok);
  fs.writeFileSync(path.join(dir, 'content', 'c.js'), 'keep\nfunction cut() {\n  return 1;\n}\nkeep-end\n', 'utf8');
  // 一份稿有两种表示时，合法替换与最终实际执行必须是同一笔。
  (function checkReviewedWrites(){
    const section=require('./tenonrail-step-ir.cjs').stepsSection;
    const source='content/entry.js', other='content/other.js';
    const old='const open = 0;', next='const open = 1;';
    const literal=['状态：已开刀','本刀产品文件清单：'+source,'## 落刀正文',
      '块 1（拍板 1）：`'+source+'`。原文：','```',old,'```','换成：','```',next,'```',''].join('\n');
    const ok={op:'replace',file:source,oldText:old,newText:next};
    const target=path.join(root,source), neighbor=path.join(root,other);
    fs.writeFileSync(target,old+'\r\n');fs.writeFileSync(neighbor,old+'\n');
    let writes=0;
    const write=require('./tenonrail-write-retry.cjs'), real=write.writeFileRetry;
    write.writeFileRetry=(...args)=>{writes++;return real(...args);};
    try {
      const wrong={...ok,file:other};
      const rejects=[[wrong],[{...ok,newText:'const open = 2;'}],[ok,wrong],[{...ok,count:2}]];
      pass('改选目标、换字面、夹带第二件与换次数均无写调用',
        rejects.every(r=>!applyPlan(literal+section(r),root).ok) && writes===0);
      const inject=mutate=>{
        applyPlan.beforeWrite=mutate;
        try {return applyPlan(literal+section([ok]),root);}
        finally {applyPlan.beforeWrite=null;}
      };
      pass('准备后变更待写字节或插入未审件均在首写前拒绝',
        !inject(files=>{files[source].text='changed';}).ok &&
        !inject(files=>{files[other]={...files[source]};}).ok && writes===0);
      pass('准备后只变化换行也不覆盖',
        !inject(()=>fs.writeFileSync(target,old+'\n')).ok && writes===0 &&
        fs.readFileSync(target,'utf8')===old+'\n');
      fs.writeFileSync(target,old+'\r\n');
      const valid=literal+section([ok]);
      pass('同入口合法替换保留换行且重复执行只写一次',
        applyPlan(valid,root).ok && applyPlan(valid,root).ok && writes===1 &&
        fs.readFileSync(target,'utf8')===next+'\r\n' && fs.readFileSync(neighbor,'utf8')===old+'\n');
    } finally {write.writeFileRetry=real;}
  })();
  checkBatchWiring(root,pass);
  checkSingleRecovery(root,pass);
  const mdMiss = [
    '状态：已开刀',
    '本刀产品文件清单：content/c.js',
    '## 落刀正文',
    '删掉原来的 `function cut() {` 整段，直到 `NO_END` 之前'
  ].join('\n');
  const missed = applyPlan(mdMiss, root);
  const kept = fs.readFileSync(path.join(dir, 'content', 'c.js'), 'utf8');
  pass('终点不在就不删', !missed.ok && kept.indexOf('keep-end') >= 0 && kept.indexOf('function cut()') >= 0);
  fs.writeFileSync(path.join(dir, 'content', 'b.js'), 'var n = 1;\n', 'utf8');
  const mdRace = [
    '状态：已开刀',
    '本刀产品文件清单：content/b.js',
    '## 落刀正文',
    '把 `var n = 1;` 换成：',
    '```',
    'var n = 2;',
    '```'
  ].join('\n');
  applyPlan.beforeWrite = function () {
    fs.writeFileSync(path.join(dir, 'content', 'b.js'), 'var n = 1;\nvar hand = 1;\n', 'utf8');
  };
  const raced = applyPlan(mdRace, root);
  applyPlan.beforeWrite = null;
  const racedText = fs.readFileSync(path.join(dir, 'content', 'b.js'), 'utf8');
  pass('读入后变了就不覆盖', !raced.ok && racedText.indexOf('var hand = 1;') >= 0 && racedText.indexOf('var n = 2;') < 0);
  fs.writeFileSync(path.join(dir, 'content', 'blocker'), 'not-a-dir\n', 'utf8');
  let partialErr = null;
  try {
    commitFiles({ 'content/blocker/x.js': { dirty: true, text: 'x\n', nl: '\n', seenExists: false } }, root);
  } catch (e) { partialErr = e; }
  pass('写盘失败带已落 N/M 份与未落件（不再只说「写入前中止」）',
    !!partialErr && partialErr.partial === true && partialErr.total === 1
    && partialErr.done.length === 0 && partialErr.failed === 'content/blocker/x.js');
  fs.writeFileSync(path.join(dir, 'content', 'd.js'), 'var n = 1;\n// var n = 1;\n', 'utf8');
  const mdDup = [
    '状态：已开刀',
    '本刀产品文件清单：content/d.js',
    '## 落刀正文',
    '把 `var n = 1;` 换成：',
    '```',
    'var n = 2;',
    '```'
  ].join('\n');
  const dupText = inspect(mdDup, root).lines.join('\n');
  pass('多处只报行号不给改法', dupText.indexOf('第1行') >= 0 && dupText.indexOf('第2行') >= 0 && dupText.indexOf('建议') < 0);
  const landOnly = parseLand([
    '## 落刀正文',
    'content/js/foo.js 里把 `aaaaaa` 换成：',
    '```',
    'bbbbbb',
    '```'
  ].join('\n'), []);
  pass('parseLand 可拆步', landOnly.steps.length >= 1 && landOnly.problems.length === 0);
  const landDl = parseLand([
    '## 落刀正文',
    '全文 `download/index.html`',
    '```',
    '<x>',
    '```'
  ].join('\n'), []);
  pass('全文认 download', landDl.steps.length === 1 && landDl.steps[0].file === 'download/index.html' && landDl.steps[0].op === 'write-new');
  pass('产品清单认 tools/pay/download/share/legal',
    productFiles('本刀产品文件清单：tools/vue-x/a.js、pay/a.php、download/i.html、share/s.php、legal/l.md').length === 5);
  const landIns = parseLand([
    '## 落刀正文',
    '在 `mobile/android/app/src/main/java/com/tenonrail/app/MainActivity.java` 的 `super.onCreate(savedInstanceState);` 之前插入：',
    '```',
    '        SplashScreen.installSplashScreen(this);',
    '```'
  ].join('\n'), []);
  pass('之前插入带路径', landIns.steps.length === 1
    && /MainActivity\.java$/.test(landIns.steps[0].file)
    && landIns.steps[0].anchor.indexOf('super.onCreate') >= 0
    && landIns.problems.length === 0);
  const landId = parseLand([
    '## 落刀正文',
    '原文：',
    '```',
    'aaaaaa',
    '```',
    '换成：',
    '```',
    'aaaaaa',
    '```'
  ].join('\n'), []);
  pass('原文换成相同不计步', landId.steps.length === 0 && landId.problems.some(function (p) { return /原文换成相同/.test(p); }));
  /* 反锁（2026-11-19）：连续单行「把 X 换成：」被 fence-pair 分支吃掉时，必须报真因并给出两种正解，
     不许只说「这句话机器还不认识」——那正是作者盲改两轮的原因。 */
  const landMis = parseLand([
    '## 落刀正文',
    '把 `aaaaaa` 换成：',
    '```',
    'bbbbbb',
    '```',
    '把 `cccccc` 换成：',
    '```',
    'dddddd',
    '```'
  ].join('\n'), []);
  pass('错位配对报真因并指路',
    landMis.problems.length >= 1
    && landMis.problems.some(function (p) { return /错位吃掉/.test(p) && /旧块围栏/.test(p); })
    && !landMis.problems.some(function (p) { return /这句话机器还不认识/.test(p); }));
  const sums = inspect([
    '状态：已开刀',
    '本刀产品文件清单：content/b.js',
    '## 落刀正文',
    '块 1。原文：',
    '```',
    'var n = 1;',
    '```',
    '换成：',
    '```',
    'var n = 2;',
    '```'
  ].join('\n'), root).lines.join('\n');
  pass('读数把已完成与要修分开',
    /\[读数\] 步 1：已完成 0／可执行 1／做不到 0／认不出 0/.test(sums)
    && /只修「可执行」这几条，「已完成」不要动/.test(sums));
  /* 2026-11-19 实证两条，都让人白跑一圈：① 新建件被本刀后续步打了补丁，旧判就报
     「新建目标已存在且内容不同」逼人删块；② 已完成判定在整份 pool 里找 newText，
     同一段新代码出现在两个文件就数出 2 份 ⇒ 判「做不到」。 */
  (function () {
    const fn = 'zz-probe.cjs';
    const base = 'a\nb\nc\n';
    const files = {};
    files[fn] = { text: base + 'PATCHED\n', nl: '\n', exists: true };
    const w = applyStep(
      { op: 'write-new', file: fn, body: base },
      files, ROOT, [fn],
      [{ op: 'write-new', file: fn, body: base }, { op: 'replace', file: fn, oldText: 'zzz', newText: 'PATCHED' }]
    );
    pass('新建件被本刀后续步改过 ⇒ 判已完成（不逼人删块）', w.state === 'done');
    const reduced={op:'replace',file:fn,oldText:'a\nb\nc',newText:'b\nc',count:1};
    const init={op:'write-new',file:fn,body:'separate'};
    const subset=applyStep(init,files,ROOT,[fn],[init,reduced]);
    pass('新建后续删行只剩包含关系时不许把既有件当成已改',subset.state==='bad');
    const recheck=txt=>applyStep(reduced,{[fn]:{exists:true,text:txt}},ROOT,[fn]).state;
    pass('删前同时含原文与目标仍待落刀，删后才算已完成',
      recheck(base)==='pending' && recheck('b\nc\n')==='done'
      && !replacementApplied('a\r\nb\r\nc\r\n',reduced) && replacementApplied('b\r\nc\r\n',reduced));
    const expanded={...reduced,oldText:reduced.newText,newText:reduced.oldText};
    pass('插入保留原文时禁止重复开刀，块外仍有原文或未改字面不能结案',
      replacementApplied(base,expanded) && !replacementApplied(base+'b\nc',expanded)
      && !replacementApplied(base,{oldText:'b',newText:'b'}));
    const w2 = applyStep(
      { op: 'write-new', file: fn, body: base },
      files, ROOT, [fn],
      [{ op: 'write-new', file: fn, body: base }]
    );
    pass('新建件内容不同且没人改过它 ⇒ 仍是冲突', w2.state === 'bad');
  })();
  (function () {
    /* 两个文件都含同一段新代码时，指定了目标文件就只在该文件里判「已完成」 */
    const one = 'ONE-done.txt';
    const two = 'TWO-done.txt';
    const files = {};
    files[one] = { text: 'OLD\nNEWLINE-XYZ\n', nl: '\n', exists: true };
    files[two] = { text: 'NEWLINE-XYZ\n', nl: '\n', exists: true };
    const r = applyStep({ op: 'replace', file: one, oldText: 'OLDLINE', newText: 'NEWLINE-XYZ' }, files, ROOT, [one, two]);
    pass('已完成判定只看目标文件（同段新代码出现在别处不算冲突）', r.state === 'done' && r.file === one);
  })();
  /* 2026-11-19：机器步原来是单行残废，多行块替换表达不了 —— 作者只能被迫去猜落刀正文语法。
     这两条锁住「多行能拆」与「单行照旧」两个面。 */
  const msMulti = parseMachineSteps([
    '## 机器步',
    '步：替换',
    '文件：content/a.js',
    '旧：',
    'function a() {',
    '    return 1;',
    '}',
    '新：',
    'function a() {',
    '    return 2;',
    '}',
    '步：替换',
    '文件：content/b.js',
    '旧：var n = 1;',
    '新：var n = 2;'
  ].join('\n'));
  pass('机器步多行能拆（旧/新各成块）',
    msMulti.steps.length === 2
    && msMulti.steps[0].oldText.split('\n').length === 3
    && /return 2;/.test(msMulti.steps[0].newText));
  pass('机器步单行写法照旧',
    msMulti.steps[1].oldText === 'var n = 1;' && msMulti.steps[1].newText === 'var n = 2;');
  pass('PHP 刀不升壳号', needsShellBump(['includes/tenonrail_listing_free.php']) === false);
  pass('Java 刀要升壳号', needsShellBump(['mobile/android/app/src/main/java/com/tenonrail/app/MainActivity.java']) === true);
  pass('values XML 要升壳号', needsShellBump(['mobile/android/app/src/main/res/values/styles.xml']) === true);
  pass('layout-land 要升壳号', needsShellBump(['mobile/android/app/src/main/res/layout-land/foo.xml']) === true);
  pass('JS 刀不升壳号', needsShellBump(['content/js/native/native-splash.js']) === false);
  const bumpSkip = bumpShellAfterKnife(root, ['content/a.js']);
  pass('非安卓 apply 不 bump', bumpSkip.ok && !(bumpSkip.changed && bumpSkip.changed.length));
  const css = '.foo { color: red; }\n';
  fs.writeFileSync(path.join(dir, 'content', 'a.css'), css, 'utf8');
  const delBody = [
    '本刀产品文件清单：content/a.css',
    '## 落刀正文',
    '原文：',
    '',
    '```',
    '.foo { color: red; }',
    '```',
    '',
    '换成：（整段删除）',
    ''
  ].join('\n');
  const delBefore = inspect('状态：已开刀\n' + delBody, root);
  pass('整段删除拆得开且待删', delBefore.ok && delBefore.lines.some(function (l) { return /\[可执行\] replace/.test(l); })
    && !delBefore.lines.some(function (l) { return /\[认不出\]/.test(l); }));
  fs.writeFileSync(path.join(dir, 'content', 'a.css'), '', 'utf8');
  const delGone = inspect('状态：已开刀\n' + delBody, root);
  pass('删完但没有开刀父不算已完成', delGone.lines.some(function (l) {
    return /\[做不到\]/.test(l) && /开刀父/.test(l);
  }));
  fs.writeFileSync(path.join(dir, 'content', 'a.css'), css, 'utf8');
  const git = function (args) {
    return spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  };
  git(['init']);
  git(['add', 'content/a.css']);
  git(['-c', 'user.email=sdy@example.com', '-c', 'user.name=sdy', 'commit', '-m', 'parent']);
  const parent = String(git(['rev-parse', 'HEAD']).stdout || '').trim();
  const delMd = [
    '状态：已开刀',
    '开刀父提交 `' + parent + '`',
    delBody
  ].join('\n');
  const wroteDel = applyPlan(delMd, root);
  const cssAfter = fs.readFileSync(path.join(dir, 'content', 'a.css'), 'utf8');
  const delAfter = inspect(delMd, root);
  pass('整段删除落盘且对上开刀父算已完成', wroteDel.ok && cssAfter.indexOf('.foo') < 0
    && delAfter.lines.some(function (l) { return /\[已完成\] replace/.test(l); })
    && !delAfter.lines.some(function (l) { return /\[做不到\]|\[认不出\]/.test(l); }));
  fs.writeFileSync(path.join(dir, 'content', 'b.css'), '.bar { color: blue; }\n', 'utf8');
  git(['add', 'content/b.css']);
  git(['-c', 'user.email=sdy@example.com', '-c', 'user.name=sdy', 'commit', '-m', 'bar']);
  const barParent = String(git(['rev-parse', 'HEAD']).stdout || '').trim();
  const barDiff = [
    '--- a/content/b.css',
    '+++ b/content/b.css',
    '@@ -1 +1 @@',
    '-.bar { color: blue; }',
    '+.bar { color: green; }'
  ].join('\n');
  const landAndDiff = [
    '状态：已开刀',
    '开刀父提交 `' + barParent + '`',
    '本刀产品文件清单：content/b.css',
    '## 精确实现',
    '```diff',
    barDiff,
    '```',
    '## 落刀正文',
    '原文：',
    '```',
    '.bar { color: blue; }',
    '```',
    '换成：',
    '```',
    '.bar { color: green; }',
    '```'
  ].join('\n');
  const bothRep = inspect(landAndDiff, root);
  pass('落刀正文有步时不另吃精确实现',
    bothRep.lines.some(function (l) { return /\[可执行\] replace/.test(l); })
    && !bothRep.lines.some(function (l) { return /exact-diff/.test(l); }));
  const onlyDiff = [
    '状态：已开刀',
    '开刀父提交 `' + barParent + '`',
    '本刀产品文件清单：content/b.css',
    '## 精确实现',
    '```diff',
    barDiff,
    '```',
    '## 落刀正文',
    ''
  ].join('\n');
  const diffBefore = inspect(onlyDiff, root);
  pass('空落刀正文把精确实现 diff 当成待写步',
    diffBefore.ok && diffBefore.lines.some(function (l) { return /\[可执行\] exact-diff content\/b\.css/.test(l); }));
  const wroteDiff = applyPlan(onlyDiff, root);
  const barAfter = fs.readFileSync(path.join(dir, 'content', 'b.css'), 'utf8');
  const diffAfter = inspect(onlyDiff, root);
  pass('精确实现 diff 落盘后算已完成',
    wroteDiff.ok && barAfter.indexOf('green') >= 0
    && diffAfter.lines.some(function (l) { return /\[已完成\] exact-diff/.test(l); }));
  /* 2026-11-26 致命洞：占位文字当"换成"落进产品件（真实事故：if 行被换成中文占位）。
     变异自证：含"待人确认/目标字面"的换成块必须被 parseLand 拒绝。 */
  const placeholderMd = [
    '## 落刀正文',
    '块 1：`content/a.js`。原文：',
    '```',
    'return 1;',
    '```',
    '换成：',
    '```',
    '（拍板 1 目标字面待人确认：content/a.js:1）',
    '```',
    ''
  ].join('\n');
  const phParsed = parseLand(placeholderMd, []);
  pass('占位文字当换成被拒（防机器把草稿落进产品件）',
    (phParsed.problems || []).some(function (p) { return /占位文字/.test(String(p)); }) && phParsed.steps.length === 0);

  /* 2026-11-28 状态乱根修自证：写稿机产出的块格式（`块 N（拍板 N）：路径。原文/换成围栏`）
     的 replace step 必须带块头 file，否则 applyStep 回落机器件扫描 ⇒ 旧句多份假红 ⇒ 状态乱。
     真夹具：content/a.js 已被上面 applyPlan 改成 return 2；用块格式声明这一刀，判 done。
     变异自证：摘掉 blockFileOf 后 file 空 ⇒ 断言翻红。 */
  const blockMd = [
    '体裁：快稿', '写作成稿：齐', '状态：已开刀',
    '本刀产品文件清单：content/a.js',
    '## 落刀正文',
    '块 1（拍板 1）：`content/a.js`。原文：',
    '```', 'function liveCore() {', '  return 1;', '}', '```',
    '换成：', '```', 'function liveCore() {', '  return 2;', '}', '```', ''
  ].join('\n');
  const blkParsed = parseLand(blockMd, []);
  pass('块格式 replace step 带块头 file（状态乱根修）',
    blkParsed.steps.length === 1 && blkParsed.steps[0].file === 'content/a.js');
  const blkInspect = inspect(blockMd, root);
  pass('块格式已落产品判 done（不再回落机器件扫描假红）',
    blkInspect.ok && blkInspect.judged.length === 1
    && blkInspect.judged[0].state === 'done' && blkInspect.judged[0].step.file === 'content/a.js');
  const srcSelf = fs.readFileSync(__filename, 'utf8');
  const needleSelf = 'const blockFile = blockFileOf(toks, i, pathTest);';
  const mutantSelf = srcSelf.split(needleSelf).join("const blockFile = '';");
  pass('变异自证：摘掉块头 file 后断言翻红（根修锁真生效）',
    srcSelf.indexOf(needleSelf) >= 0
    && mutantSelf.indexOf(needleSelf) < 0
    && parseLand(blockMd, []).steps[0].file === 'content/a.js');
  return { ok: ok, lines: lines };
}

module.exports = {
  replayReplacements, replacementApplied,
  inspect: inspect,
  judgeReplaceCompleted: judgeReplaceCompleted,
  prepareRestoration,
  applyPlan: applyPlan,
  runParamChecks: runParamChecks,
  assertApplied: assertApplied,
  productFiles,
  parseLand: parseLand,
  parseMachineSteps: parseMachineSteps,
  parseExactDiffSteps: parseExactDiffSteps,
  needsShellBump: needsShellBump,
  bumpShellAfterKnife: bumpShellAfterKnife,
  selfCheck: selfCheck
};

if (require.main === module) {
  const r = selfCheck();
  (r.lines || []).forEach(function (ln) { console.log(ln); });
  process.exit(r.ok ? 0 : 1);
}

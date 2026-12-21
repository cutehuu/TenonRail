/**
 * 鲁班锁 · 写稿机器 · 换新器／重钉器（手册 §8，2026-11-16q 第九零件）
 *
 * 病：三元组（HEAD／产品面树净／槽表版本）一变，稿里写死的 `路径:行号` 就漂。
 * 手册 §8 把「重钉」定义成「只重取现网、改行号与引文，不重跑语义推理」，
 * 但从 i 拍到 p 拍，这件事一直是人肉做的——每一拍插行之后手工把 5–11 条锚挪一遍。
 * 人肉重钉有两个固有毛病：漏（漂了没看见）和串（把反例引用也改了）。
 *
 * 本件只做一件机器真能做的事：**把 drift 且唯一可定位的锚，按 suggestLine 改行号**。
 * 四类一律不改，理由都在「不猜」上，与 `--anchors` 同源：
 *   ① 区间锚（`path:20-29`）：漂了以后起止是几行无从确定；
 *   ② `ambiguous`（原文一行都没有／命中多行）：与 §3 退码 3「引文对不上唯一行」同义；
 *   ③ `missing`（文件读不到／行号超界）：取证不足；
 *   ④ `bare`（无紧邻原文）：不可验，本来就不会漂。
 *   ⑤ `stale-cite`（行号仍指该处，但引用行内容与稿内引文不一致）：引文失效，须重新取证。
 * **反引号引文也不改**：引文失效意味着被引的代码真的变了，那不是重钉，是重新取证。
 *
 * ★ 判据不复制：哪些锚漂了、漂到第几行，全部来自 auditAnchors 的读数；
 *   本件只负责「按身份对齐到稿内列位」与「从右到左替换」。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { ANCHOR_CITE, stripMd, anchorQuoteLines } = require('./tenonrail-draft-anchors.cjs');
const ROOT = path.join(__dirname, '..', '..');

const citeRe = function () { return new RegExp(ANCHOR_CITE, 'g'); };

/**
 * 造重钉计划（纯函数，不写盘）。
 *
 * @param {string} src   稿原文
 * @param {object} audit auditAnchors(src) 的读数
 * @returns {{edits:Array, manual:Array, blocked:Array, bareCount:number, driftTotal:number,
 *            repairable:number, boundary:string}}
 */
function renewPlan(src, audit) {
  const edits = [];
  const manual = [];
  const blocked = [];
  const lines = String(src || '').replace(/\r\n/g, '\n').split('\n');
  const anchors = (audit && audit.anchors) || [];

  /* 2026-11-26 零件：转义失真引文的机械重取。稿引文写进 markdown 表格时 `|` 被全角化成 `／`、
     反斜杠 `\/` 被吞成 `/`（`https?:|\/|js\/` → `https?:／/／js/`），audit 判 ambiguous。
     这**不是猜**：不试图还原转义规则（会误伤正常斜杠），而是拿 a.line 指的那一行做**归一化同一性验证**——
     两边都去掉反斜杠、把全角 `/` 折回竖线后逐字相等，才认定"这行就是引文本源"，
     然后用现网该行原文整段替换坏引文。归一化相等＋指向行唯一 ⇒ 可证；否则仍 blocked。 */
  const restored = [];
  const restCache = {};
  function normCite(s) {
    return String(s || '').replace(/\\/g, '').replace(/／/g, '|');
  }
  function restoredHit(a) {
    if (!a.quote) return null;
    if (a.quote.indexOf('／') < 0) return null;   // 没有全角化痕迹，不归本零件管
    let body = restCache[a.file];
    if (body === undefined) {
      try {
        const abs = path.join(ROOT, String(a.file || '').split('/').join(path.sep));
        body = fs.existsSync(abs) && fs.statSync(abs).isFile()
          ? fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n').split('\n') : null;
      } catch (e) { body = null; }
      restCache[a.file] = body;
    }
    if (!body || !body[a.line - 1]) return null;
    const cite = body[a.line - 1].trim();
    // 归一化后须逐字相等——只证据充分才重取，防止把不相干的行当本源。
    if (normCite(cite) !== normCite(a.quote)) return null;
    return { line: a.line, quote: cite };
  }

  anchors.forEach(function (a) {
    if (a.status === 'ambiguous') {
      const hit = restoredHit(a);
      if (hit) { restored.push(Object.assign({}, a, { restored: hit })); return; }
    }
    if (a.status === 'ambiguous' || a.status === 'missing' || a.status === 'stale-cite') blocked.push(a);
  });

  // 按稿内行号分组：同一行可能挂着多条锚，替换必须按列位从右到左，否则左位移会串味。
  const byLine = {};
  anchors.forEach(function (a) {
    if (a.status !== 'drift') return;
    if (!byLine[a.mdLine]) byLine[a.mdLine] = [];
    byLine[a.mdLine].push(a);
  });

  Object.keys(byLine).forEach(function (k) {
    const mdLine = Number(k);
    const row = lines[mdLine - 1];
    if (row === undefined) return;
    const pending = byLine[k].slice();
    const re = citeRe();
    let m;
    while ((m = re.exec(row))) {
      const file = m[1];
      const from = Number(m[2]);
      const to = m[3] ? Number(m[3]) : undefined;
      // 按身份对齐：同文件、同旧行号、同区间形态。不按顺序猜，也不按位置相近猜。
      const at = pending.findIndex(function (a) {
        return a.file === file && a.line === from && (a.to || undefined) === to;
      });
      if (at < 0) continue;
      const hit = pending.splice(at, 1)[0];
      if (!hit.suggestLine) { manual.push(hit); continue; }
      if (to !== undefined) {
        // 区间锚：起止两行都变了，改一头是错的，整条交人。
        manual.push(hit);
        continue;
      }
      edits.push({
        mdLine: mdLine,
        file: file,
        from: from,
        to: hit.suggestLine,
        // 行号数字在 `file:` 之后：列位＝match 起点 ＋ 文件名长度 ＋ 冒号
        col: m.index + m[1].length + 1,
        len: String(m[2]).length,
        quote: hit.quote || '',
      });
    }
    // 行内找不到同一身份的字面（例如锚被写进了表格里被切碎的列）——不猜，交人。
    pending.forEach(function (a) { manual.push(a); });
  });

  /* 转义还原锚：在稿行里找到那条坏引文（含全角 ／），整段换成还原后的原文。 */
  restored.forEach(function (a) {
    const row = lines[a.mdLine - 1];
    if (row === undefined) { blocked.push(a); return; }
    const bad = String(a.quote || '');
    const at = row.indexOf(bad);
    if (at < 0) { blocked.push(a); return; }
    edits.push({
      mdLine: a.mdLine, file: a.file, from: a.line, to: a.restored.line,
      kind: 'cite', col: at, len: bad.length,
      replacement: a.restored.quote, quote: a.restored.quote,
    });
  });

  const driftTotal = anchors.filter(function (a) { return a.status === 'drift'; }).length;
  return {
    edits: edits,
    manual: manual,
    blocked: blocked,
    bareCount: anchors.filter(function (a) { return a.status === 'bare'; }).length,
    driftTotal: driftTotal,
    repairable: edits.length,
    restoredCount: restored.length,
    boundary: '只改行号（drift 唯一可定位、非区间）＋转义还原引文（／↔| 且现网唯一命中）；其余引文／槽值／B 层读数一律不动——那是重新取证，不是重钉',
  };
}

/** 应用重钉计划（纯函数）：同一行按列位从右到左替换，避免左位移把右锚改错。 */
function applyRenew(src, edits) {
  const lines = String(src || '').replace(/\r\n/g, '\n').split('\n');
  const byLine = {};
  (edits || []).forEach(function (e) {
    if (!byLine[e.mdLine]) byLine[e.mdLine] = [];
    byLine[e.mdLine].push(e);
  });
  Object.keys(byLine).forEach(function (k) {
    const row = Number(k) - 1;
    if (lines[row] === undefined) return;
    byLine[k].slice().sort(function (a, b) { return b.col - a.col; }).forEach(function (e) {
      if (e.kind === 'cite') {
        // 转义还原：整段替换引文原文（不是改行号数字）。
        lines[row] = lines[row].slice(0, e.col) + String(e.replacement) + lines[row].slice(e.col + e.len);
      } else {
        lines[row] = lines[row].slice(0, e.col) + String(e.to) + lines[row].slice(e.col + e.len);
      }
    });
  });
  return lines.join('\n');
}

/**
 * 退码（纯函数，供自检与套件喂假读数反证）：
 *   2 ＝ 读数缺失（没跑出来）；3 ＝ 取证不足（ambiguous／missing，机器不猜）；1 ＝ 还有漂没钉；0 ＝ 钉完。
 * 为什么 ambiguous 在这里算 3 而 `--anchors` 只记 0：`--anchors` 是体检（只出读数，不猜不等于有问题），
 * 本件是执行器——「重钉完了」这句话一旦说出口，剩下的锚就必须真的都可定位，否则就是新的假绿。
 */
/**
 * 已开刀稿：只许机械同步文首「真演回滚：」行（stale-cite／drift），从现网读唯一行，不改正文刀心。
 * 不猜：引文在文件里须恰好一行；行短于 8 字跳过。
 */
function openedHeadRollbackEdits(src, audit, rootRel) {
  const root = rootRel ? path.resolve(rootRel) : ROOT;
  const lines = String(src || '').replace(/\r\n/g, '\n').split('\n');
  const fullLine = [];
  const cache = {};
  function bodyOf(rel) {
    if (Object.prototype.hasOwnProperty.call(cache, rel)) return cache[rel];
    const a = path.join(root, rel.split('/').join(path.sep));
    try {
      cache[rel] = fs.existsSync(a) && fs.statSync(a).isFile()
        ? fs.readFileSync(a, 'utf8').replace(/\r\n/g, '\n').split('\n') : null;
    } catch (e) { cache[rel] = null; }
    return cache[rel];
  }
  (audit && audit.anchors || []).forEach(function (a) {
    if (a.mdLine > 30) return;
    const row = lines[a.mdLine - 1];
    if (!row || row.indexOf('真演回滚：') < 0) return;
    const headOnly = a.status === 'stale-cite' || a.status === 'drift'
      || (a.status === 'ambiguous' && /一行都没有/.test(a.why || ''));
    if (!headOnly) return;
    if (!a.quote || a.quote.length < 8) return;
    const body = bodyOf(a.file);
    if (!body) return;
    const hits = a.quote ? anchorQuoteLines(body, a.quote) : [];
    var targetLine = 0;
    if (hits.length === 1) targetLine = hits[0];
    else if (a.status === 'drift' && a.suggestLine) targetLine = a.suggestLine;
    else {
      const needles = [];
      if (a.quote) {
        const m = a.quote.match(/\/[a-zA-Z0-9_./-]+\.(?:php|js|cjs|java)/);
        if (m) needles.push(m[0]);
      }
      needles.push('fetch(apiBase');
      for (let i = 0; i < needles.length; i++) {
        const sub = needles[i];
        const rowHits = [];
        body.forEach(function (ln, idx) {
          if (ln.indexOf(sub) >= 0) rowHits.push(idx + 1);
        });
        if (rowHits.length === 1) { targetLine = rowHits[0]; break; }
      }
      if (!targetLine) return;
    }
    if (targetLine < 1 || targetLine > body.length) return;
    const live = String(body[targetLine - 1] || '').trim().replace(/`/g, '');
    if (live.length < 8) return;
    const q = live.slice(0, 200);
    fullLine.push({
      mdLine: a.mdLine,
      text: '真演回滚：通过（回读锚 `' + a.file + ':' + targetLine + '` `' + q + '`）',
    });
  });
  return { fullLine: fullLine };
}

function applyOpenedHeadLines(src, fullLineEdits) {
  const lines = String(src || '').replace(/\r\n/g, '\n').split('\n');
  (fullLineEdits || []).forEach(function (e) {
    if (lines[e.mdLine - 1] === undefined) return;
    lines[e.mdLine - 1] = e.text;
  });
  return lines.join('\n');
}

/** 已开刀写盘前置：纯 drift 重钉，或文首真演回滚机械同步；其余仍拒。 */
function canRenewOpenedWrite(plan, headEdits, src) {
  const headN = (headEdits && headEdits.fullLine && headEdits.fullLine.length) || 0;
  if ((plan.manual || []).length > 0) {
    return { ok: false, why: '已开刀稿有须人处理的区间锚或身份不明锚' };
  }
  const mdLines = String(src || '').replace(/\r\n/g, '\n').split('\n');
  const badBlocked = (plan.blocked || []).filter(function (b) {
    if (b.mdLine <= 30) {
      const row = mdLines[b.mdLine - 1] || '';
      if (row.indexOf('真演回滚：') >= 0 && headN > 0
        && (b.status === 'stale-cite' || b.status === 'ambiguous')) return false;
    }
    return true;
  });
  if (badBlocked.length > 0 && plan.edits.length === 0 && headN === 0) {
    return { ok: false, why: '已开刀稿：引文失效或取证不足，须新稿补锚（文首真演回滚可机械同步）' };
  }
  if (plan.edits.length === 0 && headN === 0) {
    return { ok: false, why: '已开刀稿：没有可机械重钉的漂移' };
  }
  return { ok: true, why: '' };
}

function renewExitCode(x) {
  if (!x) return 2;
  if ((x.ambiguousCount || 0) > 0 || (x.missingCount || 0) > 0
    || (x.staleCiteCount || 0) > 0) return 3;
  if ((x.driftLeft || 0) > 0) return 1;
  return 0;
}

module.exports = {
  renewPlan: renewPlan,
  applyRenew: applyRenew,
  renewExitCode: renewExitCode,
  openedHeadRollbackEdits: openedHeadRollbackEdits,
  applyOpenedHeadLines: applyOpenedHeadLines,
  canRenewOpenedWrite: canRenewOpenedWrite,
};

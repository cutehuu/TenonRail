/**
 * 译文整理 · 引擎
 *
 * 主路径（每章）：
 *   1. 碎行拼段 + 错字表 + 章末补译（作品配置）
 *   2. 只改标点的补丁（汉字序列必须不变，否则拒绝）
 *   3. 整章按正文标点串重挂（拆句读自动过；先齐前面，避免后面「错位」）
 *   4. 审计：标点个数 / 断句段数 / 标点序列；停在首处对不上并对照正译句
 *
 * 硬闸：译文汉字不动。须改字 →「须你决定」，禁止静默换用词/贴文言。
 *
 * 由 scripts/译文整理.cjs 调用：exports.run(cfg, opts)
 */
'use strict';

const fs = require('fs');
const path = require('path');

let CHECK_ONLY = false;
let VERBOSE = false;
let REPORT_ALL = false;
let DUMP_PREPATCH = 0;

function applyCliFlags(flags) {
  CHECK_ONLY = !!flags.CHECK_ONLY;
  VERBOSE = !!flags.VERBOSE;
  REPORT_ALL = !!flags.REPORT_ALL;
  DUMP_PREPATCH = flags.DUMP_PREPATCH || 0;
}

function buildCli(args, baseCfg) {
  function argVal(name, def) {
    const hit = args.find((a) => a.startsWith('--' + name + '='));
    return hit ? hit.slice(name.length + 3) : def;
  }
  return {
    CHECK_ONLY: args.includes('--check'),
    VERBOSE: args.includes('--verbose'),
    REPORT_ALL: args.includes('--all'),
    DUMP_PREPATCH: Number(argVal('dump-prepatch', '0')) || 0,
    cfg: {
      ...baseCfg,
      zheng: path.resolve(argVal('zheng', baseCfg.zheng)),
      yi: path.resolve(argVal('yi', baseCfg.yi)),
      out: path.resolve(argVal('out', baseCfg.out)),
    },
  };
}

const END_MAJOR = /[。！？]/;
const WEAK_END = /[，、]$/;

/** 不计为「汉字」的符号（标点/空白/引号等）——改这些不算改译文原文 */
const LETTER_GATE_STRIP = new Set([
  '。', '！', '？', '；', '：', '，', '、',
  '「', '」', '『', '』', '"', '“', '”', "'",
  '（', '）', '(', ')', '∶', '—', '…', '《', '》',
]);

function readUtf8(p) {
  return fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
}

/** 抽出汉字/实义字符序列（去标点空白）。用于改字闸。 */
function lettersOnly(s) {
  return [...String(s || '')].filter((c) => !LETTER_GATE_STRIP.has(c) && !/\s/.test(c)).join('');
}

/** 是否「只改标点」：去标点后字符串完全一致 */
function isPunctOnlyEdit(from, to) {
  return lettersOnly(from) === lettersOnly(to);
}

function sentenceUnits(text) {
  const t = String(text || '').replace(/\s+/g, '');
  if (!t) return [];
  const parts = t.split(/(?<=[。！？])/).map((x) => x.trim()).filter(Boolean);
  // 把落单的收引号并回上一句（正文「……自朴。」+「”」）
  const out = [];
  for (const p of parts) {
    if (/^[」』"”']+$/.test(p) && out.length) out[out.length - 1] += p;
    else out.push(p);
  }
  return out;
}

function countChar(s, ch) {
  return (String(s).match(new RegExp(ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
}

/** 正文 → 章列表（去标题） */
function parseZhengChapters(text, titleRe, expectN) {
  const blocks = text
    .split(/\r?\n\s*\r?\n/)
    .map((b) => b.replace(/^[\s\u3000]+/, '').trim())
    .filter(Boolean);
  if (expectN && blocks.length !== expectN) {
    throw new Error(`正文章数 ${blocks.length}，期望 ${expectN}`);
  }
  return blocks.map((b, i) => {
    let body = b;
    if (titleRe) {
      if (!titleRe.test(b)) throw new Error(`正文第 ${i + 1} 块标题异常: ${b.slice(0, 24)}`);
      body = b.replace(titleRe, '');
    }
    return { no: i + 1, raw: b, body };
  });
}

/** 译文碎行 → 干净行 */
function collectYiLines(text, dropExact) {
  const drop = new Set(dropExact || []);
  const lines = [];
  for (const row of text.split(/\r?\n/)) {
    let t = row.replace(/^[\s\u3000]+/, '').trim();
    if (!t || drop.has(t)) continue;
    if (lines.length && lines[lines.length - 1] === t) continue; // 连续重复
    lines.push(t);
  }
  return lines;
}

/** 起句表切章 */
function splitByStarts(lines, starts) {
  if (!starts || !starts.length) {
    throw new Error('CONFIG.chapterStarts 不能为空（碎行译文靠起句切章）');
  }
  const idxs = [];
  let cursor = 0;
  for (let c = 0; c < starts.length; c++) {
    const needle = starts[c];
    let found = -1;
    for (let i = cursor; i < lines.length; i++) {
      if (lines[i].startsWith(needle)) {
        found = i;
        break;
      }
    }
    if (found < 0) throw new Error(`找不到第 ${c + 1} 章起句: ${needle}`);
    idxs.push(found);
    cursor = found + 1;
  }
  return idxs.map((from, c) => {
    const to = c < idxs.length - 1 ? idxs[c + 1] : lines.length;
    return lines.slice(from, to);
  });
}

function fixAsciiPunct(s) {
  let t = s
    .replace(/;/g, '；')
    .replace(/\?/g, '？')
    .replace(/!/g, '！')
    .replace(/,/g, '，');
  if (/[:：]$/.test(t)) {
    const body = t.replace(/[:：]$/, '');
    if (/(说|曰|云|归属|有之|而言之)$/.test(body)) t = body + '：';
    else if (/形容他$/.test(body)) t = body + '。';
    else t = body + '；';
  }
  return t.replace(/:/g, '：');
}

function applyTypos(s, typos) {
  let t = s;
  for (const [re, to] of typos || []) t = t.replace(re, to);
  return t;
}

function isQuestionTail(s) {
  return /[呢吗麼么乎]$/.test(s);
}

/**
 * 新句起笔倾向（用于把误粘的「；」升成「。」）
 * 换作品时可扩这张表，或关掉 autoAlign。
 */
/** 按 marks 切成「短句 + 尾标点」 */
function splitPhrases(text, marks) {
  const set = new Set(marks);
  const phrases = [];
  const puncts = [];
  let buf = '';
  for (const ch of String(text || '')) {
    if (set.has(ch)) {
      phrases.push(buf);
      puncts.push(ch);
      buf = '';
    } else if (!/\s/.test(ch)) {
      buf += ch;
    }
  }
  if (buf) phrases.push(buf);
  // …朴。” → 收引号并进上一短语，避免「短语比标点多 1」对不齐
  if (phrases.length === puncts.length + 1 && /^[」』"”']+$/.test(phrases[phrases.length - 1] || '')) {
    const q = phrases.pop();
    if (phrases.length) phrases[phrases.length - 1] += q;
    else phrases.push(q);
  }
  return { phrases, puncts };
}

function joinPhrases(phrases, puncts) {
  let out = '';
  for (let i = 0; i < phrases.length; i++) {
    out += phrases[i] || '';
    if (i < puncts.length) out += puncts[i];
  }
  return out;
}

function phraseLengthDistance(yPhrases, zPhrases) {
  const yTot = yPhrases.reduce((a, p) => a + p.length, 0) || 1;
  const zTot = zPhrases.reduce((a, p) => a + p.length, 0) || 1;
  let d = 0;
  const n = Math.max(yPhrases.length, zPhrases.length);
  for (let i = 0; i < n; i++) {
    d += Math.abs((yPhrases[i] || '').length / yTot - (zPhrases[i] || '').length / zTot);
  }
  return d;
}

/** 译文短语偏少时，按正文各段字数比例切开 */
function splitByLengthRatios(text, zPhrases) {
  if (zPhrases.length <= 1) return [text];
  const zTot = zPhrases.reduce((a, p) => a + Math.max(1, p.length), 0);
  const out = [];
  let cursor = 0;
  for (let i = 0; i < zPhrases.length; i++) {
    if (i === zPhrases.length - 1) {
      out.push(text.slice(cursor));
      break;
    }
    const remainParts = zPhrases.length - i;
    const targetLen = Math.round(
      (text.length - cursor) * (Math.max(1, zPhrases[i].length) / zPhrases.slice(i).reduce((a, p) => a + Math.max(1, p.length), 0))
    );
    const minCut = cursor + 1;
    const maxCut = text.length - (remainParts - 1);
    const cut = Math.max(minCut, Math.min(maxCut, cursor + Math.max(1, targetLen)));
    out.push(text.slice(cursor, cut));
    cursor = cut;
    void zTot;
  }
  return out;
}

/**
 * 全书（或一章）按短语对齐标点：先对齐前面句读，后面就不会整章错位。
 * 只动标点（拆/并句读），汉字序列不变 → 直接过，不进「须你决定」。
 *
 * - 译短语更多：合并相邻段（去掉中间标点）
 * - 一样多：直接挂正文标点串
 * - 译更少：按正文段长比例切开（拆句读；禁止切出空段）
 */
function alignPhrasesToZhengPunct(zhengText, yiText, marks, opt = {}) {
  const z = splitPhrases(zhengText, marks);
  const y = splitPhrases(yiText, marks);
  if (!z.phrases.length || z.puncts.length !== z.phrases.length) {
    return { text: yiText, ok: false, why: '正文短语/标点不成对' };
  }

  let yPhrases = y.phrases.filter((p) => p.length > 0);
  if (!yPhrases.length) return { text: yiText, ok: false, why: '译文无短语' };

  const lettersBefore = lettersOnly(yiText);

  while (yPhrases.length > z.phrases.length) {
    let bestI = 0;
    let bestScore = Infinity;
    for (let i = 0; i < yPhrases.length - 1; i++) {
      const trial = yPhrases.slice();
      trial[i] = trial[i] + trial[i + 1];
      trial.splice(i + 1, 1);
      const score = phraseLengthDistance(trial, z.phrases);
      if (score < bestScore) {
        bestScore = score;
        bestI = i;
      }
    }
    yPhrases[bestI] = yPhrases[bestI] + yPhrases[bestI + 1];
    yPhrases.splice(bestI + 1, 1);
  }

  if (yPhrases.length < z.phrases.length) {
    // 拆句读：汉字不动，只插入标点位置
    const joined = yPhrases.join('');
    if (joined.length < z.phrases.length) {
      return { text: yiText, ok: false, why: `译文字数(${joined.length})少于正文短语数(${z.phrases.length})，无法只拆句读` };
    }
    const trial = splitByLengthRatios(joined, z.phrases);
    if (trial.length !== z.phrases.length || trial.some((p) => !p.length)) {
      return { text: yiText, ok: false, why: '拆句读后段数仍不齐' };
    }
    yPhrases = trial;
  }

  if (yPhrases.length !== z.phrases.length) {
    return { text: yiText, ok: false, why: `短语数正${z.phrases.length}/译${yPhrases.length}` };
  }

  const out = joinPhrases(yPhrases, z.puncts);
  if (lettersOnly(out) !== lettersBefore) {
    return { text: yiText, ok: false, why: '对齐后汉字序列变化（已拒绝）' };
  }
  if (opt.verbose && out !== yiText) {
    console.log(`  全书重挂标点 正序「${z.puncts.join('')}」`);
  }
  return { text: out, ok: true, why: '' };
}

/**
 * 按正文标点序列重挂译文（整章一次，避免「后面错位其实是前面句读错了」）。
 * 拆句读自动过；对不上才把 why 交给须你决定。
 */
function alignPunctSeqToSource(zhengBody, yiText, marks, opt = {}) {
  const r = alignPhrasesToZhengPunct(zhengBody, yiText, marks, opt);
  if (!r.ok && opt.onAlignFail) opt.onAlignFail(r.why);
  return r.ok ? r.text : yiText;
}

function mergeChapter(parts, zhengBody, chapterNo, cfg, opt) {
  let text = parts.map((p) => fixAsciiPunct(applyTypos(p.trim(), cfg.typos))).filter(Boolean).join('');

  text = text.replace(/([呢吗])(?=[\u4e00-\u9fff「（(])/g, '$1？');
  if (isQuestionTail(text) && !END_MAJOR.test(text.slice(-1)) && !WEAK_END.test(text)) text += '？';

  const append = cfg.append && cfg.append[chapterNo];
  if (append && !text.includes(append.slice(0, 8))) {
    if (WEAK_END.test(text)) text = text.replace(WEAK_END, '。');
    else if (!END_MAJOR.test(text.slice(-1))) text += '。';
    text += append;
  }

  if (WEAK_END.test(text)) text = text.replace(WEAK_END, '。');
  if (text && !END_MAJOR.test(text.slice(-1))) text += '。';

  const audit = cfg.audit || {};
  const seqMarks = audit.seqMarks && audit.seqMarks.length
    ? audit.seqMarks
    : [...new Set([...(audit.punctFail || []), ...(audit.punctWarn || [])])];
  const defaultSeq = seqMarks.length ? seqMarks : ['。', '！', '？', '；', '：', '，', '、'];

  // 补丁（只许改标点）→ 整章按正文标点串重挂（拆句读自动过，从章首对齐避免后面错位）
  if (DUMP_PREPATCH === chapterNo) {
    console.log(`—— 第${chapterNo}章 补丁前 ——\n${text}\n`);
  }
  const lettersBefore = lettersOnly(text);
  const pairs = (cfg.patches && cfg.patches[chapterNo]) || [];
  for (const [from, to] of pairs) {
    if (!isPunctOnlyEdit(from, to)) {
      if (!opt.blockedPatches) opt.blockedPatches = [];
      opt.blockedPatches.push({
        no: chapterNo,
        reason: '补丁改动了汉字，已拒绝应用',
        from: from.slice(0, 80),
        to: to.slice(0, 80),
        fromLetters: lettersOnly(from).slice(0, 40),
        toLetters: lettersOnly(to).slice(0, 40),
      });
      continue;
    }
    if (text.includes(from)) text = text.split(from).join(to);
    else if (opt.verbose || DUMP_PREPATCH === chapterNo) {
      console.warn(`  patch miss #${chapterNo}: ${from.slice(0, 48)}`);
    }
  }

  // 折叠重复句读
  text = text.replace(/。{2,}/g, '。').replace(/！{2,}/g, '！').replace(/？{2,}/g, '？');
  text = text.replace(/([。！？])([」』"”'])。+$/g, '$1$2');
  if (WEAK_END.test(text)) text = text.replace(WEAK_END, '。');
  if (text && !END_MAJOR.test(text.slice(-1)) && !/[」』"”']$/.test(text)) text += '。';
  text = text.replace(/。{2,}/g, '。').replace(/！{2,}/g, '！');
  text = text.replace(/([。！？])([」』"”'])。+$/g, '$1$2');

  if (opt.verbose) console.log(`对齐第 ${chapterNo} 章标点（整章）…`);
  const beforeAlign = text;
  text = alignPunctSeqToSource(zhengBody, text, defaultSeq, {
    verbose: opt.verbose,
    onAlignFail: (why) => {
      if (!opt.alignFails) opt.alignFails = [];
      opt.alignFails.push({ no: chapterNo, why });
    },
  });
  if (lettersOnly(text) !== lettersBefore) {
    if (!opt.letterGateHits) opt.letterGateHits = [];
    opt.letterGateHits.push({
      no: chapterNo,
      reason: '对齐后汉字序列变化，已回滚',
    });
    text = beforeAlign;
  }

  return cfg.indent + text;
}

/**
 * 统计文本里各标点出现次数。
 * @param {string} text
 * @param {string[]} marks
 */
function punctCounts(text, marks) {
  const t = String(text || '');
  const out = {};
  for (const m of marks) out[m] = countChar(t, m);
  return out;
}

/**
 * 按出现次序抽出全部标点（只保留 marks 里的字）。
 * 例：`天地，不仁。` → ['，','。']
 */
function extractPunctSeq(text, marks) {
  const set = new Set(marks);
  const out = [];
  for (const ch of String(text || '')) {
    if (set.has(ch)) out.push(ch);
  }
  return out;
}

/**
 * 逐位比对两串标点序列。
 * @returns {{ ok: boolean, at: number, zLen: number, yLen: number, zAt: string, yAt: string, zNear: string, yNear: string }}
 */
function comparePunctSeq(zSeq, ySeq) {
  const zLen = zSeq.length;
  const yLen = ySeq.length;
  const n = Math.max(zLen, yLen);
  let at = -1;
  for (let i = 0; i < n; i++) {
    if (zSeq[i] !== ySeq[i]) {
      at = i;
      break;
    }
  }
  const ok = at < 0 && zLen === yLen;
  const window = 8;
  const sliceNear = (arr, i) => {
    if (i < 0) return arr.join('');
    const a = Math.max(0, i - 2);
    const b = Math.min(arr.length, i + window);
    return arr.slice(a, b).join('');
  };
  return {
    ok,
    at,
    zLen,
    yLen,
    zAt: at >= 0 ? zSeq[at] || '∅' : '',
    yAt: at >= 0 ? ySeq[at] || '∅' : '',
    zNear: sliceNear(zSeq, at < 0 ? 0 : at),
    yNear: sliceNear(ySeq, at < 0 ? 0 : at),
  };
}

/**
 * 按强句号切开后，逐句抽出句内标点序列（含句末）。
 * 用于定位「第几句」错位：正句1「，，，。」↔ 译句1「，，，。」
 */
function punctSeqBySentence(text, seqMarks) {
  const units = sentenceUnits(text);
  return units.map((u) => extractPunctSeq(u, seqMarks));
}

/**
 * 标点序列下标（0-based）→ 所在强句（正文或译文各自定位）。
 */
function punctIndexToSentence(text, seqMarks, punctIndex0) {
  const units = sentenceUnits(text);
  if (!units.length) {
    return {
      sent: 0,
      sentence: '',
      localAt: -1,
      mark: '∅',
      sentPunct: '',
      totalSents: 0,
      pastEnd: true,
    };
  }
  let offset = 0;
  for (let i = 0; i < units.length; i++) {
    const seq = extractPunctSeq(units[i], seqMarks);
    if (punctIndex0 < offset + seq.length) {
      const local = punctIndex0 - offset;
      return {
        sent: i + 1,
        sentence: units[i],
        localAt: local,
        mark: seq[local] || '∅',
        sentPunct: seq.join(''),
        totalSents: units.length,
        pastEnd: false,
      };
    }
    offset += seq.length;
  }
  const last = units[units.length - 1];
  return {
    sent: units.length,
    sentence: last,
    localAt: -1,
    mark: '∅',
    sentPunct: extractPunctSeq(last, seqMarks).join(''),
    totalSents: units.length,
    pastEnd: true,
  };
}

/**
 * 首处标点对不上时：停下来看的正/译原句对照。
 */
function buildStopView(zBody, yBody, seqMarks, seqCmp, sentCmp) {
  const at = seqCmp && !seqCmp.ok ? seqCmp.at : -1;
  let zLoc = null;
  let yLoc = null;
  if (at >= 0) {
    zLoc = punctIndexToSentence(zBody, seqMarks, at);
    yLoc = punctIndexToSentence(yBody, seqMarks, at);
  } else if (sentCmp && !sentCmp.ok) {
    const zUnits = sentenceUnits(zBody);
    const yUnits = sentenceUnits(yBody);
    const si = sentCmp.sent - 1;
    zLoc = {
      sent: sentCmp.sent,
      sentence: zUnits[si] || '',
      localAt: 0,
      mark: '',
      sentPunct: sentCmp.zSeq,
      totalSents: zUnits.length,
      pastEnd: !zUnits[si],
    };
    yLoc = {
      sent: sentCmp.sent,
      sentence: yUnits[si] || '',
      localAt: 0,
      mark: '',
      sentPunct: sentCmp.ySeq,
      totalSents: yUnits.length,
      pastEnd: !yUnits[si],
    };
  }
  if (!zLoc && !yLoc) return null;

  // 邻句：同序号前后各一句，便于看错位
  const zUnits = sentenceUnits(zBody);
  const yUnits = sentenceUnits(yBody);
  const zSent = (zLoc && zLoc.sent) || 1;
  const ySent = (yLoc && yLoc.sent) || 1;
  const neighbor = (units, sent1) => ({
    prev: sent1 > 1 ? units[sent1 - 2] || '' : '',
    cur: units[sent1 - 1] || '',
    next: units[sent1] || '',
  });

  return {
    at: at >= 0 ? at + 1 : 0,
    zAt: seqCmp ? seqCmp.zAt : '',
    yAt: seqCmp ? seqCmp.yAt : '',
    z: zLoc,
    y: yLoc,
    zNear: neighbor(zUnits, zSent),
    yNear: neighbor(yUnits, ySent),
  };
}

/**
 * 逐句比对标点串；返回首处错位句号（1-based）与两串。
 */
function compareSentencePunctSeqs(zList, yList) {
  const n = Math.max(zList.length, yList.length);
  for (let i = 0; i < n; i++) {
    const zs = (zList[i] || []).join('');
    const ys = (yList[i] || []).join('');
    if (zs !== ys) {
      return {
        ok: false,
        sent: i + 1,
        zN: zList.length,
        yN: yList.length,
        zSeq: zs || '∅',
        ySeq: ys || '∅',
        zSentence: '', // 由 buildStopView 填句子
        ySentence: '',
      };
    }
  }
  return { ok: true, sent: 0, zN: zList.length, yN: yList.length, zSeq: '', ySeq: '' };
}

/**
 * 用给定标点集切开后的段数（连续标点不产生空段）。
 * 例：segmentBy=['。','！','？'] → 强断句段数。
 */
function segmentCount(text, marks) {
  // 收引号不计入断句段（正文 …朴。” 的尾「”」不是第 5 段）
  const t = String(text || '')
    .replace(/\s+/g, '')
    .replace(/[」』"”']+$/g, '');
  if (!t) return 0;
  const esc = marks.map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('');
  const re = new RegExp(`[^${esc}]+[${esc}]`, 'g');
  const parts = t.match(re);
  const tail = t.replace(re, '').replace(/[」』"”']+/g, '');
  return (parts ? parts.length : 0) + (tail ? 1 : 0);
}

function sumCounts(a, b) {
  const out = { ...a };
  for (const k of Object.keys(b)) out[k] = (out[k] || 0) + b[k];
  return out;
}

function formatSeqDiff(cmp, sentCmp) {
  const parts = [];
  if (!cmp.ok) {
    if (cmp.zLen !== cmp.yLen) {
      parts.push(`标点序列长正${cmp.zLen}/译${cmp.yLen}`);
    }
    if (cmp.at >= 0) {
      parts.push(
        `序列第${cmp.at + 1}位正「${cmp.zAt}」译「${cmp.yAt}」（正…${cmp.zNear}… / 译…${cmp.yNear}…）`
      );
    }
  }
  if (sentCmp && !sentCmp.ok) {
    parts.push(`第${sentCmp.sent}句标点正「${sentCmp.zSeq}」译「${sentCmp.ySeq}」`);
  }
  return parts.join('；');
}

/**
 * 全书 + 逐章：标点个数、断句段数、标点序列对照。
 */
function auditPunctAndSegments(zhengChapters, yiChapters, auditCfg) {
  const failMarks = auditCfg.punctFail || ['。', '！', '？'];
  const warnMarks = auditCfg.punctWarn || ['；', '：', '，', '、'];
  const allMarks = [...new Set([...failMarks, ...warnMarks])];
  const segMarks = auditCfg.segmentBy || failMarks;
  const segSemiMarks = auditCfg.segmentBySemi || [...failMarks, '；'];
  const seqMarks =
    auditCfg.seqMarks && auditCfg.seqMarks.length ? auditCfg.seqMarks : allMarks;
  const seqFail = auditCfg.seqFail !== false;

  const issues = [];
  let zAll = {};
  let yAll = {};
  for (const m of allMarks) {
    zAll[m] = 0;
    yAll[m] = 0;
  }
  let zSeg = 0;
  let ySeg = 0;
  let zSegSemi = 0;
  let ySegSemi = 0;
  const zSeqBook = [];
  const ySeqBook = [];
  let seqFailChapters = 0;

  for (let i = 0; i < zhengChapters.length; i++) {
    const zBody = zhengChapters[i].body;
    const yBody = yiChapters[i].replace(/^[\s\u3000]+/, '');
    const zc = punctCounts(zBody, allMarks);
    const yc = punctCounts(yBody, allMarks);
    zAll = sumCounts(zAll, zc);
    yAll = sumCounts(yAll, yc);

    const zs = segmentCount(zBody, segMarks);
    const ys = segmentCount(yBody, segMarks);
    const zss = segmentCount(zBody, segSemiMarks);
    const yss = segmentCount(yBody, segSemiMarks);
    zSeg += zs;
    ySeg += ys;
    zSegSemi += zss;
    ySegSemi += yss;

    const zSeq = extractPunctSeq(zBody, seqMarks);
    const ySeq = extractPunctSeq(yBody, seqMarks);
    zSeqBook.push(...zSeq);
    ySeqBook.push(...ySeq);
    const seqCmp = comparePunctSeq(zSeq, ySeq);
    const sentCmp = compareSentencePunctSeqs(
      punctSeqBySentence(zBody, seqMarks),
      punctSeqBySentence(yBody, seqMarks)
    );
    const stopView = buildStopView(zBody, yBody, seqMarks, seqCmp, sentCmp);
    const seqWhy = formatSeqDiff(seqCmp, sentCmp);

    const miss = [];
    for (const m of failMarks) {
      if (zc[m] !== yc[m]) miss.push(`${m}正${zc[m]}/译${yc[m]}`);
    }
    if (zs !== ys) miss.push(`强断句段正${zs}/译${ys}`);
    if (!seqCmp.ok && seqFail) {
      seqFailChapters += 1;
      if (seqWhy) miss.push(seqWhy);
    }

    const soft = [];
    for (const m of warnMarks) {
      if (zc[m] !== yc[m]) soft.push(`${m}正${zc[m]}/译${yc[m]}`);
    }
    if (zss !== yss) soft.push(`含；段正${zss}/译${yss}`);
    if (!seqCmp.ok && !seqFail && seqWhy) soft.push(seqWhy);

    const row = {
      no: i + 1,
      zCounts: zc,
      yCounts: yc,
      zSeg: zs,
      ySeg: ys,
      zSeq: zSeq.join(''),
      ySeq: ySeq.join(''),
      seqCmp,
      sentCmp,
      stopView,
      zBody,
      yBody,
    };
    if (miss.length) {
      issues.push({ ...row, level: 'FAIL', why: miss.join('；') });
    } else if (soft.length) {
      issues.push({ ...row, level: 'WARN', why: soft.join('；') });
    }
  }

  // 全书合计（与逐章叠加一致；再单独报一眼）
  const globalMiss = [];
  for (const m of failMarks) {
    if (zAll[m] !== yAll[m]) globalMiss.push(`${m}正${zAll[m]}/译${yAll[m]}`);
  }
  if (zSeg !== ySeg) globalMiss.push(`强断句段正${zSeg}/译${ySeg}`);

  const bookSeqCmp = comparePunctSeq(zSeqBook, ySeqBook);
  const bookSentWhy = formatSeqDiff(bookSeqCmp, null);
  if (!bookSeqCmp.ok && seqFail) {
    if (bookSentWhy) globalMiss.push('全书' + bookSentWhy);
  }

  const globalSoft = [];
  for (const m of warnMarks) {
    if (zAll[m] !== yAll[m]) globalSoft.push(`${m}正${zAll[m]}/译${yAll[m]}`);
  }
  if (zSegSemi !== ySegSemi) globalSoft.push(`含；段正${zSegSemi}/译${ySegSemi}`);
  if (!bookSeqCmp.ok && !seqFail && bookSentWhy) {
    globalSoft.push('全书' + bookSentWhy);
  }

  return {
    issues,
    global: {
      zAll,
      yAll,
      zSeg,
      ySeg,
      zSegSemi,
      ySegSemi,
      failMarks,
      warnMarks,
      globalMiss,
      globalSoft,
      bookSeqCmp,
      seqFailChapters,
      zSeqBookLen: zSeqBook.length,
      ySeqBookLen: ySeqBook.length,
      seqFail,
    },
  };
}

/**
 * 结构报告：逐章对比正/译句单位 + 标点/段数。
 */
function auditStructure(zhengChapters, yiChapters, auditCfg) {
  const issues = [];
  for (let i = 0; i < zhengChapters.length; i++) {
    const zBody = zhengChapters[i].body;
    const yBody = yiChapters[i].replace(/^[\s\u3000]+/, '');
    const zu = sentenceUnits(zBody);
    const yu = sentenceUnits(yBody);
    const delta = yu.length - zu.length;
    if (delta !== 0) {
      issues.push({
        level: 'FAIL',
        no: i + 1,
        why:
          delta < 0
            ? `译句单位少 ${-delta}（正${zu.length}/译${yu.length}）`
            : `译句单位多 ${delta}（正${zu.length}/译${yu.length}）`,
        zUnits: zu,
        yUnits: yu,
        kind: 'units',
      });
    }
  }

  const punct = auditPunctAndSegments(zhengChapters, yiChapters, auditCfg || {});
  // 合并同章 issues
  const byNo = new Map();
  for (const it of [...issues, ...punct.issues]) {
    const prev = byNo.get(it.no);
    if (!prev) {
      byNo.set(it.no, { ...it });
      continue;
    }
    const level = prev.level === 'FAIL' || it.level === 'FAIL' ? 'FAIL' : 'WARN';
    byNo.set(it.no, {
      ...prev,
      ...it,
      level,
      why: [prev.why, it.why].filter(Boolean).join('｜'),
      zUnits: prev.zUnits || it.zUnits,
      yUnits: prev.yUnits || it.yUnits,
    });
  }
  return { issues: [...byNo.values()].sort((a, b) => a.no - b.no), global: punct.global };
}

function printGlobalAudit(global) {
  console.log('—— 全书标点个数 ——');
  const marks = [...global.failMarks, ...global.warnMarks];
  for (const m of marks) {
    const z = global.zAll[m] || 0;
    const y = global.yAll[m] || 0;
    const tag = z === y ? 'OK' : global.failMarks.includes(m) ? 'FAIL' : 'WARN';
    console.log(`  [${tag}] ${m}  正文 ${z}  译文 ${y}`);
  }
  console.log('—— 全书断句段数 ——');
  const segOk = global.zSeg === global.ySeg;
  console.log(
    `  [${segOk ? 'OK' : 'FAIL'}] 强断句(。！？)  正文 ${global.zSeg}  译文 ${global.ySeg}`
  );
  const semiOk = global.zSegSemi === global.ySegSemi;
  console.log(
    `  [${semiOk ? 'OK' : 'WARN'}] 含分号(。！？；)  正文 ${global.zSegSemi}  译文 ${global.ySegSemi}`
  );
  console.log('—— 全书标点序列（按出现次序） ——');
  const sc = global.bookSeqCmp;
  if (sc) {
    const tag = sc.ok ? 'OK' : global.seqFail ? 'FAIL' : 'WARN';
    console.log(
      `  [${tag}] 长度 正文 ${global.zSeqBookLen}  译文 ${global.ySeqBookLen}` +
        (sc.ok
          ? '  逐位一致'
          : `  首异位第${sc.at + 1}：正「${sc.zAt}」译「${sc.yAt}」 正…${sc.zNear}… / 译…${sc.yNear}…`)
    );
    if (global.seqFailChapters != null) {
      console.log(`  序列未齐章数：${global.seqFailChapters}`);
    }
  }
  if (global.globalMiss.length) {
    console.log('全书 FAIL：' + global.globalMiss.join('；'));
  }
  if (global.globalSoft.length) {
    console.log('全书 WARN：' + global.globalSoft.join('；'));
  }
  console.log('');
}

function printStopView(it) {
  const sv = it.stopView;
  if (!sv) return;
  console.log('');
  console.log('======== 停在首处对不上 ========');
  console.log(`第${it.no}章  标点序列第${sv.at || '?'}位  正「${sv.zAt || '∅'}」↔ 译「${sv.yAt || '∅'}」`);
  if (sv.z) {
    console.log(
      `正第${sv.z.sent}句` +
        (sv.z.pastEnd ? '（序列已尽）' : `（句内标点「${sv.z.sentPunct}」，错在句内第${sv.z.localAt + 1}个）`) +
        '：'
    );
    console.log(`  ${sv.z.sentence || '（无）'}`);
  }
  if (sv.y) {
    console.log(
      `译第${sv.y.sent}句` +
        (sv.y.pastEnd ? '（序列已尽/偏短）' : `（句内标点「${sv.y.sentPunct}」，对齐位句内第${sv.y.localAt + 1}个）`) +
        '：'
    );
    console.log(`  ${sv.y.sentence || '（无）'}`);
  }
  // 邻句对照（同序号）
  if (sv.zNear && sv.zNear.prev) {
    console.log(`正上一句：${sv.zNear.prev}`);
  }
  if (sv.yNear && sv.yNear.prev) {
    console.log(`译上一句：${sv.yNear.prev}`);
  }
  if (sv.zNear && sv.zNear.next) {
    console.log(`正下一句：${sv.zNear.next}`);
  }
  if (sv.yNear && sv.yNear.next) {
    console.log(`译下一句：${sv.yNear.next}`);
  }
  console.log('================================');
  console.log('');
}

function printReport(issues, verbose, global) {
  if (global) printGlobalAudit(global);
  if (!issues.length) {
    console.log('逐章审计：无 FAIL/WARN。');
    return;
  }
  const fails = issues.filter((x) => x.level === 'FAIL');
  const warns = issues.filter((x) => x.level === 'WARN');
  console.log(`逐章审计：FAIL ${fails.length} 章，WARN ${warns.length} 章`);

  // --check 默认：只停在第一个对不上的地方，打出正/译原句
  const stopFirst = CHECK_ONLY && !REPORT_ALL;
  if (stopFirst) {
    const first =
      fails.find((x) => x.stopView) ||
      fails[0] ||
      warns.find((x) => x.stopView) ||
      warns[0];
    if (first) {
      console.log(`（默认只看首处；其余 ${issues.length - 1} 章用 --check --all）\n`);
      console.log(`[${first.level}] 第${first.no}章 — ${first.why}`);
      if (first.zSeq != null) {
        const zShow = first.zSeq.length > 80 ? first.zSeq.slice(0, 80) + '…' : first.zSeq;
        const yShow = first.ySeq.length > 80 ? first.ySeq.slice(0, 80) + '…' : first.ySeq;
        console.log(`  正序 ${zShow}`);
        console.log(`  译序 ${yShow}`);
      }
      printStopView(first);
      if (verbose && first.zUnits && first.yUnits) {
        first.zUnits.forEach((u, j) =>
          console.log(`  正${j + 1} ${u.slice(0, 60)}${u.length > 60 ? '…' : ''}`)
        );
        first.yUnits.forEach((u, j) =>
          console.log(`  译${j + 1} ${u.slice(0, 60)}${u.length > 60 ? '…' : ''}`)
        );
      }
    }
    return;
  }

  console.log('');
  for (const it of issues) {
    console.log(`[${it.level}] 第${it.no}章 — ${it.why}`);
    if (it.zSeq != null && it.ySeq != null && (verbose || (it.seqCmp && !it.seqCmp.ok))) {
      const zShow = it.zSeq.length > 80 ? it.zSeq.slice(0, 80) + '…' : it.zSeq;
      const yShow = it.ySeq.length > 80 ? it.ySeq.slice(0, 80) + '…' : it.ySeq;
      console.log(`  正序 ${zShow}`);
      console.log(`  译序 ${yShow}`);
    }
    if (it.stopView && (it.seqCmp && !it.seqCmp.ok)) {
      printStopView(it);
    }
    if ((verbose || it.level === 'FAIL') && it.zUnits && it.yUnits) {
      it.zUnits.forEach((u, j) => console.log(`  正${j + 1} ${u.slice(0, 60)}${u.length > 60 ? '…' : ''}`));
      it.yUnits.forEach((u, j) => console.log(`  译${j + 1} ${u.slice(0, 60)}${u.length > 60 ? '…' : ''}`));
    }
    console.log('');
  }
}

/** 启动时扫补丁表：含改字的直接扔掉并记入 blocked */
function sanitizePatches(patches) {
  const clean = {};
  const blocked = [];
  for (const [ch, pairs] of Object.entries(patches || {})) {
    for (const pair of pairs || []) {
      const [from, to] = pair;
      if (!isPunctOnlyEdit(from, to)) {
        blocked.push({
          no: Number(ch),
          reason: '补丁表含改字，已拒绝加载',
          from: String(from).slice(0, 80),
          to: String(to).slice(0, 80),
        });
        continue;
      }
      if (!clean[ch]) clean[ch] = [];
      clean[ch].push(pair);
    }
  }
  return { clean, blocked };
}

function printDecideList(fails, blockedPatches, letterGateHits, alignFails) {
  const byNo = new Map();
  // 只有「无法只靠拆句读对齐」或「改字被拒」才须你决定；审计未齐但 align 已说明原因的并入
  for (const f of fails || []) {
    byNo.set(f.no, { no: f.no, audit: f, blocked: [], letterHits: [], alignFails: [] });
  }
  for (const b of blockedPatches || []) {
    if (!byNo.has(b.no)) byNo.set(b.no, { no: b.no, audit: null, blocked: [], letterHits: [], alignFails: [] });
    byNo.get(b.no).blocked.push(b);
  }
  for (const h of letterGateHits || []) {
    if (!byNo.has(h.no)) byNo.set(h.no, { no: h.no, audit: null, blocked: [], letterHits: [], alignFails: [] });
    byNo.get(h.no).letterHits.push(h);
  }
  for (const a of alignFails || []) {
    if (!byNo.has(a.no)) byNo.set(a.no, { no: a.no, audit: null, blocked: [], letterHits: [], alignFails: [] });
    byNo.get(a.no).alignFails.push(a);
  }
  const rows = [...byNo.values()].sort((a, b) => a.no - b.no);
  if (!rows.length) return;

  console.log('');
  console.log('======== 须你决定 ========');
  console.log('原则：汉字不动；拆句读（只改标点）已自动做。');
  console.log('下面是自动拆句读仍对不齐、或补丁试图改字被拒——须你批改字或另给标点方案。');
  console.log('');
  for (const row of rows) {
    console.log(`—— 第${row.no}章 ——`);
    if (row.blocked.length) {
      for (const b of row.blocked) {
        console.log(`  [拒改字] ${b.reason}`);
        console.log(`      from: ${b.from}${b.from.length >= 80 ? '…' : ''}`);
        console.log(`      to:   ${b.to}${b.to.length >= 80 ? '…' : ''}`);
      }
    }
    if (row.letterHits.length) {
      for (const h of row.letterHits) console.log(`  [回滚] ${h.reason}`);
    }
    if (row.alignFails.length) {
      for (const a of row.alignFails) console.log(`  [拆句读不足] ${a.why}`);
    }
    if (row.audit) {
      console.log(`  [未齐] ${row.audit.why}`);
      if (row.audit.stopView) {
        const sv = row.audit.stopView;
        // 指出首异位，便于查「是不是前面标点没对上」
        if (sv.at) console.log(`  首异位：章内标点第${sv.at}个 正「${sv.zAt}」译「${sv.yAt}」`);
        if (sv.z) console.log(`  正句: ${sv.z.sentence || ''}`);
        if (sv.y) console.log(`  译句: ${sv.y.sentence || ''}`);
      }
    }
    console.log('');
  }
  console.log('================================');
  console.log('');
}


/**
 * @param {object} baseCfg 作品配置（scripts/yiwen-zhengli/works/*.cjs）
 * @param {string[]} [argv] 默认 process.argv.slice(2)
 * @returns {{ ok: boolean, outPath: string, fails: number, exitCode: number }}
 */
function run(baseCfg, argv) {
  const args = argv || process.argv.slice(2);
  const cli = buildCli(args, baseCfg);
  applyCliFlags(cli);
  const cfg = cli.cfg;

  const zhengChapters = parseZhengChapters(readUtf8(cfg.zheng), cfg.chapterTitleRe, cfg.expectChapters);
  const yiLines = collectYiLines(readUtf8(cfg.yi), cfg.dropExact || []);
  const yiParts = splitByStarts(yiLines, cfg.chapterStarts);
  if (yiParts.length !== zhengChapters.length) {
    throw new Error(`章数不一致：正文 ${zhengChapters.length} / 译文 ${yiParts.length}`);
  }

  const { clean, blocked: loadBlocked } = sanitizePatches(cfg.patches);
  cfg.patches = clean;

  const opt = {
    verbose: VERBOSE,
    blockedPatches: [...loadBlocked],
    letterGateHits: [],
    alignFails: [],
  };
  const outChapters = yiParts.map((parts, i) =>
    mergeChapter(parts, zhengChapters[i].body, i + 1, cfg, opt)
  );

  const { issues, global } = auditStructure(zhengChapters, outChapters, cfg.audit || {});
  const fails = issues.filter((x) => x.level === 'FAIL');
  printReport(issues, VERBOSE, global);
  printDecideList(fails, opt.blockedPatches, opt.letterGateHits, opt.alignFails);

  const globalFail = global.globalMiss && global.globalMiss.length > 0;
  const exitFail =
    fails.length > 0 || globalFail || (opt.blockedPatches && opt.blockedPatches.length > 0);

  if (CHECK_ONLY) {
    console.log(
      exitFail
        ? `CHECK 未通过（章 FAIL ${fails.length}，全书硬指标 ${globalFail ? '未齐' : '齐'}，改字拒 ${opt.blockedPatches.length}）`
        : 'CHECK 通过'
    );
    return { ok: !exitFail, outPath: cfg.out, fails: fails.length, exitCode: exitFail ? 1 : 0 };
  }

  fs.writeFileSync(cfg.out, outChapters.join('\n\n') + '\n', 'utf8');
  console.log(`已写: ${cfg.out}`);
  console.log(`作品: ${cfg.name}  章数: ${outChapters.length}`);
  if (exitFail) {
    console.error(`仍有未齐或改字待批，见「须你决定」。禁止静默改译文汉字。`);
  }
  return { ok: !exitFail, outPath: cfg.out, fails: fails.length, exitCode: exitFail ? 1 : 0 };
}

module.exports = { run, buildCli, lettersOnly, isPunctOnlyEdit };

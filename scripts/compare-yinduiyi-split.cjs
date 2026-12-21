'use strict';
const TENONRAIL_HOST = require('./lib/tenonrail-project-config.cjs').host();

/**
 * 拉客栈 ypb-pc 同作品 #yuanwen-txt / #yyyy，
 * 用客栈页正在跑的分句（ypb-pc.php）和鲁班锁 lyricsPanel.splitAlignedSentences 比对。
 *
 *   node scripts/compare-yinduiyi-split.cjs
 *   node scripts/compare-yinduiyi-split.cjs --id=12027
 */

const fs = require('fs');
const https = require('https');
const http = require('http');
const path = require('path');
const vm = require('vm');

const repoRoot = path.join(__dirname, '..');
const workId = Number((process.argv.find((a) => a.startsWith('--id=')) || '--id=12027').slice(5)) || 12027;
const pageUrl = 'https://' + TENONRAIL_HOST + '/ypb-pc.php?id=' + workId + '&mode=yinduiyi';

function fetchText(url) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : http;
    lib.get(url, { headers: { 'User-Agent': 'tenonrail-yin-split-compare' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        fetchText(res.headers.location).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        reject(new Error('HTTP ' + res.statusCode + ' ' + url));
        return;
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    }).on('error', reject);
  });
}

function extractById(html, id) {
  const re = new RegExp(
    '<[^>]*\\bid=["\']' + id + '["\'][^>]*>([\\s\\S]*?)</(?:div|span|p|pre)>',
    'i'
  );
  const m = html.match(re);
  return m ? m[1] : '';
}

function decodeEntities(raw) {
  return String(raw || '')
    .replace(/&nbsp;/g, '\u00A0')
    .replace(/&emsp;/g, '\u2003')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10) || 0))
    .replace(/&amp;/g, '&');
}

/** 客栈 ypb-pc.php 音对译分句（#yinduiyi click 里那一段） */
function innSplitAligned(yuanwenHtml, yiwenHtml) {
  const splitBySemicolonOutsideBrackets = (sentence) => {
    const segments = [];
    let currentSegment = '';
    let bracketDepth = 0;
    for (const char of sentence) {
      currentSegment += char;
      if (char === '(' || char === '（') bracketDepth++;
      if (char === ')' || char === '）') bracketDepth--;
      if (char === '；' && bracketDepth === 0) {
        segments.push(currentSegment);
        currentSegment = '';
      }
    }
    if (currentSegment) segments.push(currentSegment);
    return segments;
  };

  const textParagraphs = String(yuanwenHtml || '').split(/<br\s*\/?>/gi);
  const yiwenParagraphs = String(yiwenHtml || '').split(/<br\s*\/?>/gi);
  const texts = [];
  const yiwens = [];

  textParagraphs.forEach((textPara, paraIndex) => {
    const rawPara = textPara
      .replace(/<\/?[^>]+>/g, '')
      .replace(/&nbsp;/g, '\u00A0')
      .replace(/&emsp;/g, '\u2003');
    textPara = rawPara.trim();
    if (!textPara) return;

    const yiwenPara = (yiwenParagraphs[paraIndex] || '')
      .replace(/<\/?[^>]+>/g, '').trim();

    const basicSentenceRegex = /((?:[^。？！\n]+[。？！]?[’”"']?)(?:\([^)]*\))?)/g;
    const basicTextSentences = textPara.match(basicSentenceRegex)?.filter((s) => s.trim()) || [];
    const basicYiwenSentences = yiwenPara.match(basicSentenceRegex)?.filter((s) => s.trim()) || [];

    const textSentences = [];
    const yiwenSentences = [];
    for (let i = 0; i < basicTextSentences.length; i++) {
      const currentText = basicTextSentences[i];
      const nextText = basicTextSentences[i + 1];
      const currentYiwen = basicYiwenSentences[i];
      const nextYiwen = basicYiwenSentences[i + 1];

      const currentTextLength = currentText.replace(/\([^)]*\)/g, '').length;
      const nextTextLength = nextText ? nextText.replace(/\([^)]*\)/g, '').length : 0;
      const lastPeriodIndex = currentText.lastIndexOf('。');
      const charsBeforePeriod = lastPeriodIndex !== -1
        ? currentText.slice(0, lastPeriodIndex).length
        : currentTextLength;
      const hasComma = currentText.includes('，');
      const endsWithQuestionMark = currentText.endsWith('？');

      if (nextText && Math.abs(currentTextLength - nextTextLength) <= 2
        && !currentText.endsWith('。')
        && !currentText.endsWith('。') && charsBeforePeriod <= 10
        && !(endsWithQuestionMark && hasComma)) {
        textSentences.push(currentText + nextText);
        yiwenSentences.push((currentYiwen || '') + (nextYiwen || ''));
        i++;
      } else {
        textSentences.push(currentText);
        yiwenSentences.push(currentYiwen || '');
      }
    }

    for (let i = 0; i < textSentences.length - 1; i++) {
      if (/^[’”"']+$/.test(textSentences[i + 1])) {
        textSentences[i] += textSentences[i + 1];
        yiwenSentences[i] += yiwenSentences[i + 1] || '';
        textSentences.splice(i + 1, 1);
        yiwenSentences.splice(i + 1, 1);
      }
    }

    textSentences.forEach((sentence, index) => {
      const segments = splitBySemicolonOutsideBrackets(sentence);
      const yiwenSegments = splitBySemicolonOutsideBrackets(yiwenSentences[index] || '');
      if (segments.length > 1) {
        segments.forEach((seg, segIndex) => {
          const t = String(seg || '').trim();
          if (!t) return;
          texts.push(t);
          yiwens.push(String(yiwenSegments[segIndex] || '').trim());
        });
      } else {
        const one = String(sentence || '').trim();
        if (!one) return;
        texts.push(one);
        yiwens.push(String(yiwenSentences[index] || '').trim());
      }
    });
  });

  return { texts, yiwens };
}

function loadTenonrailSplit() {
  let src = fs.readFileSync(path.join(repoRoot, 'content', 'player-shell', 'lyricsPanel.js'), 'utf8');
  src = src.replace(
    'global.SdyLyricsPanel = {',
    'global.splitAlignedSentences = splitAlignedSentences;\n    global.SdyLyricsPanel = {'
  );
  const sandbox = {
    console,
    document: undefined,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(src, sandbox);
  if (typeof sandbox.splitAlignedSentences !== 'function') {
    throw new Error('lyricsPanel did not export splitAlignedSentences');
  }
  return sandbox.splitAlignedSentences;
}

function norm(s) {
  return String(s || '')
    .replace(/[\s\u3000\u00A0\u2003]+/g, '')
    .trim();
}

/** 去掉句尾标点（及紧贴的引号）后，取最后 n 个字 */
function lastBodyChars(s, n) {
  const chars = Array.from(norm(s));
  const tail = /[。．.？?！!；;、，,：:”’"'）\)》〉】」』]/;
  while (chars.length && tail.test(chars[chars.length - 1])) {
    chars.pop();
  }
  if (!chars.length) return '';
  return chars.slice(-n).join('');
}

function filledN(arr) {
  return (arr || []).filter((s) => norm(s)).length;
}

async function main() {
  process.stdout.write('fetch ' + pageUrl + '\n');
  const html = await fetchText(pageUrl);
  const yw = extractById(html, 'yuanwen-txt');
  const yy = extractById(html, 'yyyy');
  if (!yw) {
    throw new Error('page missing #yuanwen-txt');
  }
  if (!yy) {
    throw new Error('page missing #yyyy');
  }

  const inn = innSplitAligned(yw, yy);
  const tenonrailFn = loadTenonrailSplit();
  const tenonrail = tenonrailFn(decodeEntities(yw), decodeEntities(yy));

  const nYuanInn = inn.texts.length;
  const nYuanSdy = tenonrail.texts.length;
  const nYiInn = inn.yiwens.length;
  const nYiSdy = tenonrail.yiwens.length;
  const nYiFillInn = filledN(inn.yiwens);
  const nYiFillSdy = filledN(tenonrail.yiwens);
  const max = Math.max(nYuanInn, nYuanSdy, nYiInn, nYiSdy);
  const lastYuanMiss = [];
  const lastYiMiss = [];
  const textMiss = [];
  const rows = [];
  let i;
  for (i = 0; i < max; i++) {
    const a = inn.texts[i] || '';
    const b = tenonrail.texts[i] || '';
    const ya = inn.yiwens[i] || '';
    const yb = tenonrail.yiwens[i] || '';
    const lyI = lastBodyChars(a, 3);
    const lyS = lastBodyChars(b, 3);
    const yiI = lastBodyChars(ya, 3);
    const yiS = lastBodyChars(yb, 3);
    rows.push({
      i: i + 1,
      yuanLastInn: lyI,
      yuanLastSdy: lyS,
      yiLastInn: yiI,
      yiLastSdy: yiS,
    });
    if (norm(a) !== norm(b) || lyI !== lyS) {
      lastYuanMiss.push({ i: i + 1, inn: lyI, tenonrail: lyS, innText: a, tenonrailText: b });
    }
    if (norm(ya) !== norm(yb) || yiI !== yiS) {
      lastYiMiss.push({ i: i + 1, inn: yiI, tenonrail: yiS, innYi: ya, tenonrailYi: yb });
    }
    if (norm(a) !== norm(b) || norm(ya) !== norm(yb)) {
      textMiss.push({ i: i + 1 });
    }
  }

  const equal = nYuanInn === nYuanSdy
    && nYiInn === nYiSdy
    && nYiFillInn === nYiFillSdy
    && lastYuanMiss.length === 0
    && lastYiMiss.length === 0
    && textMiss.length === 0;

  process.stdout.write(
    '正文句数 客栈=' + nYuanInn + ' 鲁班锁=' + nYuanSdy
      + '\n译文句数(含空) 客栈=' + nYiInn + ' 鲁班锁=' + nYiSdy
      + '\n译文句数(有字) 客栈=' + nYiFillInn + ' 鲁班锁=' + nYiFillSdy
      + '\n正文句尾三字对不上 ' + lastYuanMiss.length
      + ' 句；译文句尾三字对不上 ' + lastYiMiss.length + ' 句\n'
  );
  process.stdout.write('i\t正文尾三客栈\t正文尾三鲁班锁\t译文尾三客栈\t译文尾三鲁班锁\n');
  rows.forEach((r) => {
    process.stdout.write(
      r.i + '\t' + (r.yuanLastInn || '∅') + '\t' + (r.yuanLastSdy || '∅')
        + '\t' + (r.yiLastInn || '∅') + '\t' + (r.yiLastSdy || '∅') + '\n'
    );
  });

  const report = {
    workId,
    pageUrl,
    nYuanInn,
    nYuanSdy,
    nYiInn,
    nYiSdy,
    nYiFillInn,
    nYiFillSdy,
    lastYuanMissN: lastYuanMiss.length,
    lastYiMissN: lastYiMiss.length,
    lastYuanMiss: lastYuanMiss.slice(0, 8),
    lastYiMiss: lastYiMiss.slice(0, 8),
    equal,
  };
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  if (!equal) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  process.stderr.write(String(err && err.stack || err) + '\n');
  process.exit(1);
});

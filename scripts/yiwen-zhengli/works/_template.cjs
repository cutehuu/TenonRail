/**
 * 译文整理 · 新作品配置模板
 *
 * 1. 复制本文件为 <作品>.cjs（如 lunyu.cjs）
 * 2. 填路径、章标题正则、chapterStarts（译文各章第一句）
 * 3. 在 scripts/译文整理.cjs 的 WORK_MAP 登记
 * 4. 需要时另建 <作品>-patches.cjs（只许改标点）
 *
 *   node scripts/译文整理.cjs --work=<名>
 */
'use strict';

const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');

module.exports = {
  name: '作品名',
  zheng: path.join(ROOT, '某某正文.txt'),
  yi: path.join(ROOT, '某某译文.txt'),
  out: path.join(ROOT, '某某译文-整理.txt'),
  /** 无章标题则 null */
  chapterTitleRe: /^第\d{2}章：/,
  expectChapters: 0,
  indent: '\u3000\u3000',
  dropExact: [],
  /** 译文各章起句，按出现顺序，条数=章数 */
  chapterStarts: [
    // '第一章译文开头…',
  ],
  typos: [],
  /** 章末补译（改字，须人确认后才写进配置） */
  append: {},
  patches: {},
  audit: {
    punctFail: ['。', '！', '？'],
    punctWarn: ['；', '：', '，', '、'],
    segmentBy: ['。', '！', '？'],
    segmentBySemi: ['。', '！', '？', '；'],
    seqMarks: null,
    seqFail: true,
  },
};

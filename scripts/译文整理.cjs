/**
 * 译文整理
 *
 * 按「正文」章句标点整理「译文」：汉字不动，只拆句读；审计标点个数/段数/序列。
 *
 * 用法：
 *   node scripts/译文整理.cjs --work=道德经
 *   node scripts/译文整理.cjs --work=道德经 --check
 *   node scripts/译文整理.cjs --work=道德经 --check --all
 *   node scripts/译文整理.cjs --zheng=正文.txt --yi=译文.txt --out=整理.txt --starts=起句.txt
 *
 * 新作品：在 scripts/yiwen-zhengli/works/ 加一份配置（可抄 daodejing.cjs），
 *   或命令行直接给 --zheng/--yi/--out，并用 --starts-file= 提供各章起句（每行一句）。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { run } = require('./yiwen-zhengli/core.cjs');

const ROOT = path.resolve(__dirname, '..');
const WORKS_DIR = path.join(__dirname, 'yiwen-zhengli', 'works');

/** 作品名 → 配置模块（可继续加） */
const WORK_MAP = {
  道德经: 'daodejing.cjs',
  daodejing: 'daodejing.cjs',
};

function argVal(args, name, def) {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : def;
}

function loadWork(name) {
  const file = WORK_MAP[name] || WORK_MAP[name.replace(/\s+/g, '')];
  if (!file) {
    const known = Object.keys(WORK_MAP)
      .filter((k) => !/^[a-z]/.test(k))
      .join('、');
    throw new Error(`未知作品「${name}」。已有：${known}。或用 --zheng/--yi/--out 临时指定。`);
  }
  return require(path.join(WORKS_DIR, file));
}

function loadStartsFile(p) {
  const lines = fs
    .readFileSync(p, 'utf8')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) throw new Error(`起句文件为空: ${p}`);
  return lines;
}

function buildAdHocCfg(args) {
  const zheng = argVal(args, 'zheng', '');
  const yi = argVal(args, 'yi', '');
  const out = argVal(args, 'out', '');
  if (!zheng || !yi || !out) {
    throw new Error('未指定 --work= 时，必须同时给 --zheng= --yi= --out=');
  }
  const startsFile = argVal(args, 'starts-file', '') || argVal(args, 'starts', '');
  const chapterStarts = startsFile ? loadStartsFile(path.resolve(startsFile)) : null;
  if (!chapterStarts) {
    throw new Error('临时作品须提供 --starts-file=各章起句.txt（每行一句，按章序）');
  }
  const titleRe = argVal(args, 'title-re', '');
  return {
    name: argVal(args, 'name', path.basename(zheng, path.extname(zheng)).replace(/正文$/, '') || '未命名'),
    zheng: path.resolve(zheng),
    yi: path.resolve(yi),
    out: path.resolve(out),
    chapterTitleRe: titleRe ? new RegExp(titleRe) : null,
    expectChapters: Number(argVal(args, 'chapters', '0')) || 0,
    indent: '\u3000\u3000',
    dropExact: [],
    chapterStarts,
    typos: [],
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
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0].replace(/^\/\*\*?\s*/m, ''));
    process.exit(0);
  }

  const workName = argVal(args, 'work', '');
  let cfg;
  if (workName) {
    cfg = loadWork(workName);
  } else if (argVal(args, 'zheng', '')) {
    cfg = buildAdHocCfg(args);
  } else {
    // 默认道德经（本仓当前篇目）
    cfg = loadWork('道德经');
  }

  const result = run(cfg, args);
  process.exit(result.exitCode);
}

main();

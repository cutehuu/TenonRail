'use strict';
/**
 * 搬件改引用 · 只替换路径形态（2026-11-22）
 *
 * 为什么有这件：搬件改引用若替换裸词，会误伤同名片段里的标识符。
 * 2026-11-22 实证两次：
 *   1. 搬 `lyrics-panel` 时裸替换，把 CSS 类名 `tenonrail-full-player-lyrics`
 *      改成 `tenonrail-full-lyrics-panel`（4 个播放页文件各坏一行，满屏歌词的 class 匹配不上）；
 *   2. 反向替换又把本来就叫 `content/css/player-lyrics-chazuo.css` 的路径改坏（14 处引用）。
 *
 * 所以本件只认两种「路径形态」，其它一律不动：
 *   A. 带目录前缀的完整路径：`content/player-shell/lyrics-panel/...`
 *   B. 模块说明符 / 相对引用：`'./lyrics-panel/x.js'`、`"lyrics-panel/x.js"`、`/lyrics-panel/x.js`
 * 裸词 `lyrics-panel` 永不替换——它可能就是 `tenonrail-full-player-lyrics` 的一部分。
 *
 * 用法：
 *   node scripts/tenonrail-path-rename.cjs --plan "<一条文本>" --from lyrics-panel --to player-lyrics
 *   node scripts/tenonrail-path-rename.cjs --apply <旧相对目录> <新相对目录>
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const EXT = /\.(js|php|json|cjs|mjs|css|ts)$/;
const SKIP_DIRS = { node_modules: 1, '.git': 1, '.build': 1, 'mobile/www': 1 };

function esc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/**
 * 只做「路径形态」替换：<fromSeg>/ 且紧邻前面是 / 或引号（路径分隔/模块说明符）。
 * 裸词、以及 <fromSeg> 后面不是 / 的情况（如 `tenonrail-full-player-lyrics`、
 * `player-lyrics-chazuo.css`）一律不动。返回 { out, hits }。
 */
function plan(text, fromSeg, toSeg) {
  const src = String(text || '');
  const hits = [];
  const re = new RegExp('([\'"/])' + esc(fromSeg) + '(/[A-Za-z0-9_.\\-/]*)', 'g');
  const out = src.replace(re, function (m, pre, rest) {
    hits.push(pre + fromSeg + rest);
    return pre + toSeg + rest;
  });
  return { out: out, hits: hits };
}

/** 判断一条替换是否发生在标识符内部（负锁用） */
function wouldMangleIdentifier(text, fromSeg) {
  const t = String(text || '');
  const re = new RegExp('[A-Za-z0-9_-]' + esc(fromSeg), 'g');
  const plan1 = plan(t, fromSeg, 'ZZZ');
  return re.test(t) && plan1.out === t;
}

function walkReplace(absDir, entries, fromSeg, toSeg, acc) {
  entries.forEach(function (name) {
    if (SKIP_DIRS[name]) return;
    const abs = path.join(absDir, name);
    let st;
    try { st = fs.statSync(abs); } catch (e) { return; }
    if (st.isDirectory()) {
      walkReplace(abs, fs.readdirSync(abs), fromSeg, toSeg, acc);
      return;
    }
    if (!EXT.test(name)) return;
    const rel = path.relative(ROOT, abs).replace(/\\/g, '/');
    const text = fs.readFileSync(abs, 'utf8');
    const r = plan(text, fromSeg, toSeg);
    if (r.out === text) return;
    fs.writeFileSync(abs, r.out, 'utf8');
    acc.push({ rel: rel, hits: r.hits.length });
  });
}

function main(argv) {
  const iPlan = argv.indexOf('--plan');
  if (iPlan >= 0) {
    const text = argv[iPlan + 1] || '';
    const fromSeg = argv[argv.indexOf('--from') + 1] || '';
    const toSeg = argv[argv.indexOf('--to') + 1] || '';
    if (!fromSeg || !toSeg) { console.log('缺 --from / --to'); return 2; }
    const r = plan(text, fromSeg, toSeg);
    console.log('in : ' + text);
    console.log('out: ' + r.out);
    console.log('hits=' + r.hits.length);
    return 0;
  }
  const iApply = argv.indexOf('--apply');
  if (iApply >= 0) {
    const oldRel = argv[iApply + 1];
    const newRel = argv[iApply + 2];
    if (!oldRel || !newRel) { console.log('用法：--apply <旧相对目录> <新相对目录>'); return 2; }
    const mv = spawnSync('git', ['mv', oldRel, newRel], { cwd: ROOT, encoding: 'utf8' });
    if (mv.status !== 0) { console.log('[搬件] git mv 失败：' + String(mv.stderr || '').slice(0, 300)); return 1; }
    console.log('[搬件] git mv ' + oldRel + ' -> ' + newRel);
    /* 用新目录最后一段做「段名」，只在路径形态里替换 */
    const fromSeg = path.basename(oldRel);
    const toSeg = path.basename(newRel);
    const acc = [];
    walkReplace(ROOT, fs.readdirSync(ROOT), fromSeg, toSeg, acc);
    acc.forEach(function (x) { console.log('  改引用 ' + x.rel + '（' + x.hits + ' 处）'); });
    console.log('[搬件] 共改 ' + acc.length + ' 个文件；裸词一律未动');
    /* 2026-11-27 主人令「工具主动完成工作，不指路」：改了 content/ 引用后镜像必然过期，
       自动重建镜像（page-build 幂等），不再让人记着跑下一步。失败如实报红。 */
    const cp = require('child_process');
    const b = cp.spawnSync(process.execPath, [path.join(__dirname, 'tenonrail-page-build.cjs'), '--write'], {
      cwd: ROOT, encoding: 'utf8', timeout: 180000,
    });
    if (b.status !== 0) {
      console.error('[搬件] 引用已改，但自动重建镜像失败：' + String((b && b.stderr) || '').slice(-160));
      return 1;
    }
    console.log('[搬件] 已自动重建镜像（content → www → native）');
    return 0;
  }
  console.log('用法：--plan "<文本>" --from <段> --to <段>  |  --apply <旧目录> <新目录>');
  return 0;
}

module.exports = { plan: plan, wouldMangleIdentifier: wouldMangleIdentifier };

if (require.main === module) process.exit(main(process.argv.slice(2)) || 0);

'use strict';


/**
 * 鲁班锁 · 审核对照 diff 的机械落刀 CLI（§4.2-694）
 *
 * 只做两件事：把方案 §精确实现 的 ```diff 块逐块喂 git apply，打不进就停。
 * 解析面转调 scripts/lib/tenonrail-plan-review-diff.cjs，本件不自写第二份判定（§4.2-634）。
 *
 *   node scripts/tenonrail-plan-apply.cjs --check docs/x.md   # 逐块 git apply --check（只读）
 *   node scripts/tenonrail-plan-apply.cjs --apply docs/x.md   # 逐块真打入工作区（主人写「开」之后才跑）
 */

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const rd = require('./lib/tenonrail-plan-review-diff.cjs');
const anchor = require('./tenonrail-plan-anchor-check.cjs');
require('./lib/tenonrail-docs-read.cjs').installFsFallback();

const ROOT = path.join(__dirname, '..');
/* 三反引号在方案里会截断 diff 围栏（tenonrail-plan-diff-check 的非贪婪围栏），源码用转义拼（同 watchdog 里的 \u0060{3} 口径）。 */
const DIFF_FENCE = '\u0060\u0060\u0060';

function usage() {
  process.stdout.write([
    '用法：node scripts/tenonrail-plan-apply.cjs --check|--apply <方案md>',
    '  --check  逐块对开刀父（方案「开刀父提交 = HEAD」那枚，未钉则 HEAD）验可打入；只读，不动工作区',
    '  --apply  逐块按开刀父重放后整份拷回工作区；任一块打不进即停，已打入块逐块报号，不自动回滚；两 mode 同拦刀父漂移：钉与现 HEAD 不同且同件在两枚之间有改动即红并退 2（整件写盘会回退别人的行），先按现 HEAD 重钉',
    '  打得进＝三道闸同过（判据在共用件里，本件不复制）：git apply 退 0 ＋ 没打 Skipped ＋ 重放后字节相对开刀父真的变了；退 0 而内容没变（净零块／已入库稿复跑）一律红',
    '  --apply 收尾自核文件面：本刀落盘的几件必须在 git status --porcelain 里真见到变化，一件没变即红退 2（"申报与实物相符"从人眼核改成机器核）',
    '  --check 还核锚真实性（规范 §4.2-722）：块头行号处的上下文/删除行要与目标件逐行相等——判据在按件锚核对器里，本件只做 git 形归一与新建件块计数；打得进不等于锚是真的，--apply 的 offset 容错不动',
    '禁止：把块拆开手改成「意思接近」的句子（同义改写）。要打就整块打。',
    '',
  ].join('\n'));
}

function readPlan(argv) {
  const rel = String(argv[argv.length - 1] || '').replace(/\\/g, '/');
  if (!rel || rel.indexOf('--') === 0) return { err: '缺方案 md 路径' };
  const abs = path.isAbsolute(rel) ? rel : path.join(ROOT, rel);
  if (!fs.existsSync(abs)) return { err: '读不到方案 ' + rel };
  return { rel: rel, md: rd.toLf(fs.readFileSync(abs, 'utf8')) };
}

function exactOf(md) {
  const m = String(md).match(/^##\s*精确实现[\s\S]*?(?=^##\s+)/im);
  return m ? m[0] : '';
}

/**
 * 第三格（主窗 11-03 01:3x 追加，规范 §4.2-722）：锚真实性。
 * `git apply` 允许 offset 搜索——一块 hunk 的行号整体偏几行，只要内容真在别处，它照样找得到位置并退 0，
 * 于是"能打上"证明不了"锚是真的"；锚错＋稿钉旧父 blob＝静默改到别处（`APPLY-PARENT-DRIFT` 那族）。
 * 逐行比对的真源是 `scripts/tenonrail-plan-anchor-check.cjs` 的 `checkPlan`，本件不建第二家判定（§4.2-634），
 * 只做两件输入适配：① 块头按 git 形剥 `a/`／`b/` 前缀（本仓方案稿都是 `git diff` 直出的形状，裸形同样吃）；
 * ② 新建件块（`--- /dev/null`）没有"改前锚"可核 ⇒ 明计数并报出，不静默跳（等 `PLAN-ANCHOR-CHECK-PREFIX` 把
 * 这一形收进核对器本体后，本适配是冗余但无害的）。
 * 只管 `--check` 的申报真实性；`--apply` 的 offset 容错一字不收（施工侧还要能用）。
 */
function anchorTruth(exactMd, planRel) {
  const blocks = rd.parseReviewBlocks(exactMd);
  const bad = [];
  let checked = 0;
  let newFile = 0;
  blocks.forEach(function (b, i) {
    const n = i + 1;
    const text = String(b.text).replace(/^--- a\//gm, '--- ').replace(/^\+\+\+ b\//gm, '+++ ');
    if (/^--- \/dev\/null/m.test(text)) { newFile += 1; return; }
    const r = anchor.checkPlan(DIFF_FENCE + 'diff\n' + text + DIFF_FENCE + '\n', planRel);
    checked += r.checked;
    r.bad.forEach(function (m) {
      bad.push(String(m)
        .replace(/^块 \d+ 锚与实物不符：/, '第 ' + n + ' 块锚与实物不符：')
        .replace(/^块 \d+/, '第 ' + n + ' 块'));
    });
  });
  return { bad: bad, blocks: blocks.length, checked: checked, newFile: newFile };
}

function writeBlockFile(abs, result) {
  const out = String(result == null ? '' : result).replace(/\r\n/g, '\n');
  fs.writeFileSync(abs, out, 'utf8');
  return !/\r/.test(fs.readFileSync(abs, 'utf8'));
}

function run(planRel, mode) {
  const abs = path.isAbsolute(planRel) ? planRel : path.join(ROOT, String(planRel).replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) return { ok: false, lines: ['读不到方案 ' + planRel] };
  const md = rd.toLf(fs.readFileSync(abs, 'utf8'));
  const ref = rd.planRef(md);
  const ver = (String(md).match(/文档版本：\s*(\S+)/) || [])[1] || '';
  const exact = exactOf(md);
  const blocks = rd.parseReviewBlocks(exact);
  if (!blocks.length) return { ok: true, lines: ['精确实现无 diff 块'] };
  /* 刀父漂移对账：必须在逐块重放之前，且 --check 与 --apply 同一条路——
     --apply 是按稿钉那枚父的整件 blob 重放后整份写盘，父旧了就会把别人在这件上的行静默抹掉。 */
  const drift = rd.checkParentDrift(md, blocks, ROOT);
  if (!drift.ok) return { ok: false, exit: 2, lines: drift.lines };
  const bad = rd.checkReviewBlocks(blocks, {
    root: ROOT,
    ver: ver,
    needLine: true,
    replay: true,
    ref: ref,
    docsCarveOut: true,
  });
  if (bad.length) return { ok: false, lines: bad };
  const copy = require('./lib/tenonrail-plan-copy.cjs');
  const preCopy = copy.checkCopies(md, ROOT, false);
  if (!preCopy.ok) return { ok: false, lines: preCopy.fails };
  if (mode === 'check') {
    const anc = anchorTruth(exact, planRel);
    if (anc.bad.length) {
      return { ok: false, lines: anc.bad.slice(0, 12).concat(anc.bad.length > 12 ? ['…另有 ' + (anc.bad.length - 12) + ' 条错锚'] : []) };
    }
    return {
      ok: true,
      lines: ['逐块对开刀父 git apply 通过：' + blocks.length + ' 块（工作区未动）',
        '锚真实性核对通过：逐行比了 ' + anc.checked + ' 行、块 ' + anc.blocks + ' 枚'
        + (anc.newFile ? '（新建件块 ' + anc.newFile + ' 枚无改前锚可核，已计数不核）' : '')].concat(preCopy.notes)
    };
  }
  const lines = [];
  const openFails = [];
  try {
    const rest = String(md).split(/##[ \t]*自测回归/)[1] || '';
    const nxt = rest.search(/\r?\n##[ \t]/);
    const sec = nxt < 0 ? rest : rest.slice(0, nxt);
    // 邻居套件只复跑，不在本刀翻 OPENED；预锁态不该挡开刀
    const ownSec = String(sec).split(/\r?\n/).filter(function (ln) { return !/邻居|复跑/.test(ln); }).join('\n');
    const suites = ownSec.match(/regression\/local\/[\w.-]+\.cjs/g) || [];
    const seen = {};
    suites.forEach(function (rel) {
      if (seen[rel]) return;
      seen[rel] = 1;
      const sabs = path.join(ROOT, rel);
      if (!fs.existsSync(sabs)) return;
      const src = fs.readFileSync(sabs, 'utf8');
      if (/OPENED\s*=\s*false/.test(src)) {
        openFails.push('点名套件仍是预锁态 ' + rel + '（OPENED=false）：开刀同轮须翻 true 并跑绿（规范 §4.2-712）');
      }
    });
  } catch (eOpen) { openFails.push('点名套件开刀态核对没跑成：' + String(eOpen && eOpen.message || eOpen).slice(0, 80)); }
  if (openFails.length) {
    lines.push.apply(lines, openFails);
    return { ok: false, lines: lines };
  }
  const applied = [];
  const appliedFiles = [];
  let skippedUnified = 0;
  for (let i = 0; i < blocks.length; i += 1) {
    const b = blocks[i];
    const h = rd.blockHeader(b.text);
    if (h.kind !== 'unified' || rd.isDocPath(h.file)) {
      if (h.kind !== 'unified') skippedUnified += 1;
      lines.push('跳过第 ' + (i + 1) + ' 块（' + (rd.isDocPath(h.file) ? 'docs 件按 §4.2-694 旁路手工照抄' : '非 unified 块') + '）：' + h.file);
      continue;
    }
    const rp = rd.replayBlockToHead(b.text, ROOT, ref);
    if (!rp.ok) {
      lines.push('第 ' + (i + 1) + ' 块重放失败：' + rp.why + ' @ ' + h.file);
      lines.push('已打入：' + (applied.join(', ') || '无') + '——本刀不得当作落地完成，须改方案后整份重放');
      return { ok: false, lines: lines };
    }
    const abs = path.join(ROOT, h.file.replace(/\//g, path.sep));
    if (h.isNew) {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
    }
    if (!writeBlockFile(abs, rp.result)) {
      lines.push('第 ' + (i + 1) + ' 块写盘后仍含 CR，已停 @ ' + h.file);
      return { ok: false, lines: lines };
    }
    applied.push('第' + (i + 1) + '块(' + h.file + ')');
    appliedFiles.push(h.file);
    lines.push('已按开刀父重放打入第 ' + (i + 1) + ' 块 @ ' + h.file);
  }
  /* 收尾自核文件面（§4.2-694 的「申报与实物相符」从今天的人眼核改成机器核）：
     申报了几件，`git status --porcelain` 就得真有几件的变化；为空＝块没落到树上（假落刀形），当场红退 2。 */
  if (appliedFiles.length) {
    const st = cp.spawnSync('git', ['-c', 'core.autocrlf=false', 'status', '--porcelain', '--'].concat(appliedFiles), { cwd: ROOT, encoding: 'utf8' });
    if (st.status !== 0) {
      lines.push('收尾自核跑不起来（exit ' + st.status + '）：' + String(st.stderr || '').trim().slice(0, 120) + ' ⇒ 不当绿，退出 2');
      return { ok: false, exit: 2, lines: lines };
    }
    const dirty = String(st.stdout || '').split('\n').filter(function (l) { return l.trim(); });
    if (!dirty.length) {
      lines.push('收尾自核不过：申报 ' + appliedFiles.length + ' 件（' + appliedFiles.join('、') + '）在 `git status --porcelain` 里一件都没变 ⇒ 块没落到树上，不得当落地完成，退出 2');
      return { ok: false, exit: 2, lines: lines };
    }
    const seenFile = {};
    dirty.forEach(function (l) { seenFile[l.replace(/^[?MADRRCU\s]{1,2}\s*/, '').replace(/^"|"$/g, '')] = 1; });
    const untouched = appliedFiles.filter(function (f) { return !seenFile[f]; });
    lines.push('收尾自核：申报 ' + appliedFiles.length + ' 件、git status 变化 ' + dirty.length + ' 行'
      + (untouched.length ? '；其中没变的 ' + untouched.length + ' 件＝' + untouched.join('、') + '（本刀多块同件时允许，逐件由开刀轮对 §精确实现）' : ''));
  }
  const postCopy = copy.checkCopies(md, ROOT, true);
  if (!postCopy.ok) {
    lines.push.apply(lines, postCopy.fails);
    return { ok: false, lines: lines };
  }
  lines.push.apply(lines, postCopy.notes);
  if (skippedUnified > 0) {
    lines.push('整份重放完成：' + applied.length + ' 块，但跳过 ' + skippedUnified + ' 个非 unified 块——不得当作落地完成（规范 §4.2-694）');
    return { ok: false, lines: lines };
  }
  lines.push('整份重放完成：' + applied.length + ' 块。收尾跑 node scripts/tenonrail-plan-gate.cjs --cut-guard ' + planRel);
  return { ok: true, lines: lines };
}

module.exports = { run: run, exactOf: exactOf, writeBlockFile: writeBlockFile, anchorTruth: anchorTruth };

if (require.main === module) {
  const argv = process.argv.slice(2);
  const mode = argv.indexOf('--apply') >= 0 ? 'apply' : (argv.indexOf('--check') >= 0 ? 'check' : '');
  if (!mode || argv.length < 2) {
    usage();
    process.exit(mode ? 0 : 2);
  }
  const got = readPlan(argv);
  if (got.err) {
    process.stderr.write('[tenonrail-plan-apply] ' + got.err + '\n');
    process.exit(2);
  }
  const r = run(got.rel, mode);
  r.lines.forEach(function (l) { process.stdout.write((r.ok ? '[OK] ' : '[FAIL] ') + l + '\n'); });
  process.exit(r.ok ? 0 : (r.exit || 1));
}

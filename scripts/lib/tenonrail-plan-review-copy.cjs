'use strict';

/**
 * 待核文件夹（规范 §4.2-617）。
 * 写完方案：`docs/{方案名}-待核文件/改前/` 拷尚未改动的涉及文件。
 * 落刀后：`改后/` 拷改过的同批文件。方案 md 始终在夹根同步最新。
 */

const fs = require('fs');
const path = require('path');

/* 2026-10-30 主人令：待核夹工序退役；审方案改用 git diff（开刀 commit vs 父）。 */
const REVIEW_COPY_RETIRED = true;
const { spawnSync } = require('child_process');
const { planDocVer } = require('./tenonrail-impl-audit.cjs');
const { statusIsOpened } = require('./tenonrail-plan-l2.cjs');
const { resolveDocsMdReal } = require('./tenonrail-docs-rel.cjs');

const ROOT = path.join(__dirname, '..', '..');

/**
 * §4.2-626（≥2026-10-16f）：待核快照改由 git blob 派生。
 * 旧口径的四个洞同源——内容由「什么时候跑的」决定，而不是由「哪一笔」决定：
 * ① 改前拍在写完方案那刻，别人先落地就漂；② 本刀新建的文件被当改前拷进去（装的已是改后）；
 * ③ 改后因「与现网一致」的核法被后续刀反向刷新；④ 删除件既不进改前也不进改后，无痕。
 * 2026-10-17 修订（主人定）：待核夹第一用途是**审方案**，故方案写完就产 `改前/` 审核快照；
 * 「哪一笔」的权威不靠取消快照来保，而靠「开刀 commit 钉进方案后由 blob 覆盖重派生（晚写胜）」来保。
 * 未钉笔而状态已开刀 ⇒ 不拷、报红给动作（那才是 ② 的成因：此刻现网已是改后）。
 */
function needsBlobSnapshot(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-16') return true;
  return day === '2026-10-16' && letter >= 'f';
}

function markerFor(sub) {
  return sub === '改后' ? '__已删__' : '__新建__';
}

function gitBlob(root, ref, rel) {
  if (!ref) return null;
  const r = spawnSync('git', ['show', ref + ':' + rel], {
    cwd: root || ROOT,
    encoding: 'utf8',
    maxBuffer: 32e6,
  });
  if (r.status !== 0) return null;
  return String(r.stdout || '');
}

/**
 * ref 缺内容时不拷真身，只落标记；标记方向由写入侧 sub 定：
 * 改前缺而改后有 ⇒ 本刀新建；改后有而改后缺 ⇒ 本刀删除。
 * sub 缺省时按 ref 形状推（改前定义为「开刀笔的父」，即带 ^ 的那一侧）。
 */
function snapshotFromGit(root, rel, ref, otherRef, sub) {
  const bytes = gitBlob(root, ref, rel);
  if (typeof bytes === 'string') return { kind: 'blob', bytes: bytes };
  if (typeof gitBlob(root, otherRef, rel) !== 'string') return { kind: 'none' };
  const side = sub || (String(ref || '').indexOf('^') >= 0 ? '改前' : '改后');
  return { kind: 'marker', label: markerFor(side) };
}

/** 改前＝开刀笔的父，改后＝开刀笔本身。两者都只由那一笔决定，可重跑再生。 */
function resolveSnapshotRefs(md) {
  const m = String(md || '').match(/开刀 commit[^\n`]{0,10}`([a-f0-9]{7,40})`/);
  if (!m) return null;
  return { cut: m[1], before: m[1] + '^', after: m[1] };
}

function needsReviewCopy(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-15') return true;
  return day === '2026-10-15' && letter >= 'm';
}

function needsBeforeAfter(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-15') return true;
  return day === '2026-10-15' && letter >= 'p';
}

function isLastKnifeLanded(md) {
  const src = String(md || '');
  if (!statusIsOpened(src)) return false;
  if (/发版：不准/.test(src)) return false;
  return /发版：准/.test(src);
}

function isPlanWritten(md) {
  return /写作成稿：齐/.test(String(md || ''));
}

function reviewDirName(planRel) {
  const base = path.basename(String(planRel || ''), '.md');
  return base + '-待核文件';
}

function reviewDirAbs(planRel, root) {
  return path.join(root || ROOT, 'docs', reviewDirName(planRel));
}

function collectReviewFiles(md, planRel) {
  const out = [];
  function add(rel) {
    const n = String(rel || '')
      .trim()
      .replace(/\\/g, '/')
      .replace(/[。．]+$/, '');
    if (!n) return;
    if (/待核文件/.test(n)) return;
    if (/^docs\//.test(n)) return;
    if (!/^(content|api|includes|mobile|regression|scripts)\//.test(n)) return;
    if (!/\.(md|js|cjs|php|java|xml|css|json)$/.test(n)) return;
    if (out.indexOf(n) < 0) out.push(n);
  }
  const m = String(md || '').match(/^本刀产品文件清单[：:]\s*([^\n]+)/m);
  if (m) {
    m[1].split(/[、,，]/).forEach(function (s) {
      add(s);
    });
  }
  const hits =
    String(md || '').match(
      /(?:content|api|includes|mobile|regression|scripts)\/[\w./-]+\.(?:js|cjs|mjs|php|java|xml|css|json)(?![\w-])/g
    ) || [];
  hits.forEach(add);
  const suite = String(md || '').match(/regression\/local\/[\w.-]+\.cjs/g) || [];
  suite.forEach(add);
  return out;
}

function sameFileBytes(a, b) {
  if (!fs.existsSync(a) || !fs.existsSync(b)) return false;
  return fs.readFileSync(a).equals(fs.readFileSync(b));
}

function destUnder(destRoot, sub, rel) {
  const tail = String(rel || '').replace(/\//g, path.sep);
  return sub ? path.join(destRoot, sub, tail) : path.join(destRoot, tail);
}

function destPlanFile(destRoot, planRel) {
  return path.join(destRoot, path.basename(String(planRel || '')));
}

function rmDirTree(dir) {
  if (!fs.existsSync(dir)) return;
  fs.readdirSync(dir).forEach(function (name) {
    const n = path.join(dir, name);
    if (fs.statSync(n).isDirectory()) rmDirTree(n);
    else fs.unlinkSync(n);
  });
  fs.rmdirSync(dir);
}

function pruneNestedDocs(destRoot) {
  ['', '改前', '改后'].forEach(function (sub) {
    const nested = sub
      ? path.join(destRoot, sub, 'docs')
      : path.join(destRoot, 'docs');
    rmDirTree(nested);
  });
}

function refreshPlanMd(planRel, root) {
  root = root || ROOT;
  const destRoot = reviewDirAbs(planRel, root);
  if (!fs.existsSync(destRoot)) return { ok: false, skipped: true };
  const rel = String(planRel || '').replace(/\\/g, '/');
  const src = path.join(root, rel.replace(/\//g, path.sep));
  if (!fs.existsSync(src) || !fs.statSync(src).isFile()) return { ok: false, skipped: false };
  const dest = destPlanFile(destRoot, rel);
  fs.copyFileSync(src, dest);
  return { ok: true, dest: dest };
}

/** §4.2-626：blob 派生写入。每次重跑都回到同一笔的内容，与「何时跑的」无关。 */
function copyBlobGroup(md, planRel, root, sub, refs) {
  root = root || ROOT;
  const destRoot = reviewDirAbs(planRel, root);
  fs.mkdirSync(destRoot, { recursive: true });
  const ref = sub === '改后' ? refs.after : refs.before;
  const other = sub === '改后' ? refs.before : refs.after;
  const written = [];
  collectReviewFiles(md, planRel).forEach(function (rel) {
    const got = snapshotFromGit(root, rel, ref, other, sub);
    if (got.kind === 'none') return;
    const dest = destUnder(destRoot, sub, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (got.kind === 'blob') {
      fs.writeFileSync(dest, got.bytes, 'utf8');
    } else {
      fs.writeFileSync(
        dest + '.' + got.label,
        got.label + '：该侧无 ' + rel + ' 的内容（核参照 ' + ref + '，另一侧 ' + other + '）\n',
        'utf8'
      );
    }
    written.push(rel);
  });
  return written;
}

/**
 * 未开刀（写作成稿齐）态的 `改前/`：按 **HEAD** 取字节，不按工作树取。
 * 理由：待核夹的第一用途是审方案，落笔就得有对照物（§4.2-626 2026-10-17 修订）；
 * 但「现网此刻」里有两种东西不能当改前——本刀即将新增/改动的件（装的已是改后，15x 洞②），
 * 以及别的窗口未提交的在途改动（拷进来＝冒领他人内容）。HEAD 是唯一干净的「本刀动手之前的现网」。
 * HEAD 没有而工作树有的 ⇒ 只落 `__在途或新建__` 标记件，不拷真身。
 */
function copyHeadSnapshot(md, planRel, root, sub) {
  root = root || ROOT;
  const destRoot = reviewDirAbs(planRel, root);
  fs.mkdirSync(destRoot, { recursive: true });
  const written = [];
  collectReviewFiles(md, planRel).forEach(function (rel) {
    const dest = destUnder(destRoot, sub, rel);
    const bytes = gitBlob(root, 'HEAD', rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (typeof bytes === 'string') {
      fs.writeFileSync(dest, bytes, 'utf8');
      written.push(rel);
      return;
    }
    const abs = path.join(root, rel.replace(/\//g, path.sep));
    if (fs.existsSync(abs)) {
      fs.writeFileSync(
        dest + '.__在途或新建__',
        '__在途或新建__：HEAD 里没有 ' + rel + '，工作树里有；不拷真身（防把改后内容或他窗未提交内容当改前）\n',
        'utf8'
      );
    }
  });
  return written;
}

function copyGroup(md, planRel, root, sub, preserve) {
  root = root || ROOT;
  if (needsBlobSnapshot(planDocVer(md))) {
    const refs = resolveSnapshotRefs(md);
    if (refs) return copyBlobGroup(md, planRel, root, sub, refs);
    // 已开刀却没钉「开刀 commit」＝15x 那坑的形状（现网此刻已是改后，拷进 改前/ 就是假前像）⇒ 一律不拷，
    // 由 checkGroup 报红给动作。未开刀才落快照，且快照按 HEAD 取，不按工作树取。
    if (statusIsOpened(md)) return [];
    return copyHeadSnapshot(md, planRel, root, sub);
  }
  const destRoot = reviewDirAbs(planRel, root);
  fs.mkdirSync(destRoot, { recursive: true });
  const files = collectReviewFiles(md, planRel);
  const copied = [];
  files.forEach(function (rel) {
    const src = path.join(root, rel.replace(/\//g, path.sep));
    if (!fs.existsSync(src) || !fs.statSync(src).isFile()) return;
    const dest = destUnder(destRoot, sub, rel);
    if (preserve && fs.existsSync(dest)) return;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    copied.push(rel);
  });
  return copied;
}

function copyReviewBundle(md, planRel, root) {
  root = root || ROOT;
  const destRoot = reviewDirAbs(planRel, root);
  fs.mkdirSync(destRoot, { recursive: true });
  const copied = [];
  collectReviewFiles(md, planRel).forEach(function (rel) {
    const src = path.join(root, rel.replace(/\//g, path.sep));
    if (!fs.existsSync(src) || !fs.statSync(src).isFile()) return;
    const dest = destUnder(destRoot, '', rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    copied.push(rel);
  });
  return { destRoot: destRoot, copied: copied };
}

/** 已进历史方案的稿不再造根上待核夹——否则每次跑闸都把空夹子重新拉出来。 */
function planIsArchived(planRel, root) {
  return /[\\/]历史方案[\\/]/.test(resolveDocsMdReal(planRel, root || ROOT));
}

function ensureReviewCopies(md, planRel, root) {
  root = root || ROOT;
  const ver = planDocVer(md);
  const destRoot = reviewDirAbs(planRel, root);
  const out = { destRoot: destRoot, before: [], after: [], flat: [] };
  if (!needsReviewCopy(ver)) return out;
  if (REVIEW_COPY_RETIRED) return out;
  if (planIsArchived(planRel, root)) return out;
  fs.mkdirSync(destRoot, { recursive: true });
  refreshPlanMd(planRel, root);
  if (needsBeforeAfter(ver)) {
    // §4.2-626（2026-10-17 修订）：方案写完就出 `改前/` 审核快照——待核夹的第一用途是「审这把刀改了什么」，
    // 落笔→开工正是方案被审的窗口，取消它等于把审核推回几千个文件里手动翻。
    // 「拍早」的隐患不在快照本身，而在它被当成字节权威：开刀 commit 一旦钉进方案，copyGroup 即改走
    // blob 派生并覆盖这批快照（晚写胜），checkGroup 的比对对象也随之换成该笔与其父的 blob。
    const beforeNow = isPlanWritten(md) || statusIsOpened(md);
    if (beforeNow) {
      out.before = copyGroup(md, planRel, root, '改前', statusIsOpened(md));
    }
    if (statusIsOpened(md)) {
      out.after = copyGroup(md, planRel, root, '改后', false);
    }
    pruneNestedDocs(destRoot);
    return out;
  }
  if (isLastKnifeLanded(md)) {
    out.flat = copyReviewBundle(md, planRel, root).copied;
  }
  pruneNestedDocs(destRoot);
  return out;
}

function checkGroup(md, planRel, root, sub, fails, mustMatchSrc) {
  root = root || ROOT;
  const destRoot = reviewDirAbs(planRel, root);
  if (needsBlobSnapshot(planDocVer(md))) {
    const refs = resolveSnapshotRefs(md);
    if (refs) {
      const ref = sub === '改后' ? refs.after : refs.before;
      const other = sub === '改后' ? refs.before : refs.after;
      collectReviewFiles(md, planRel).forEach(function (rel) {
        const got = snapshotFromGit(root, rel, ref, other, sub);
        if (got.kind === 'none') return;
        const dest = destUnder(destRoot, sub, rel);
        if (got.kind === 'marker') {
          if (!fs.existsSync(dest + '.' + got.label)) {
            fails.push('待核文件夹「' + sub + '」缺 `' + rel + '` 的 ' + got.label + ' 标记（规范 §4.2-626）');
          }
          return;
        }
        if (!fs.existsSync(dest)) {
          fails.push('待核文件夹「' + sub + '」缺 `' + rel + '`（规范 §4.2-617）');
          return;
        }
        if (fs.readFileSync(dest, 'utf8') !== got.bytes) {
          fails.push('待核文件夹「' + sub + '」`' + rel + '` 不是 ' + ref + ' 那笔的 blob（规范 §4.2-626；禁止按现网拷）');
        }
      });
      return;
    }
    if (statusIsOpened(md)) {
      fails.push('已开刀须先钉「开刀 commit」，`改前/` 与 `改后/` 才能按笔派生（规范 §4.2-626）');
      return;
    }
    // 未开刀＝HEAD 快照态：件由 HEAD 派生，重跑即刷新，仍与「什么时候跑的」无关（§4.2-626）
    collectReviewFiles(md, planRel).forEach(function (rel) {
      const bytes = gitBlob(root, 'HEAD', rel);
      const dest = destUnder(destRoot, sub, rel);
      if (typeof bytes !== 'string') {
        const abs = path.join(root, rel.replace(/\//g, path.sep));
        if (fs.existsSync(abs) && !fs.existsSync(dest + '.__在途或新建__')) {
          fails.push('待核文件夹「' + sub + '」缺 `' + rel + '` 的 __在途或新建__ 标记（规范 §4.2-626：HEAD 无此件，不拷真身）');
        }
        return;
      }
      if (!fs.existsSync(dest)) {
        fails.push('待核文件夹「' + sub + '」缺 `' + rel + '`（规范 §4.2-617）');
        return;
      }
      if (fs.readFileSync(dest, 'utf8') !== bytes) {
        fails.push('待核文件夹「' + sub + '」`' + rel + '` 不是 HEAD 内容（规范 §4.2-626 未开刀态；重跑 --review-copy 即刷新）');
      }
    });
    return;
  }
  collectReviewFiles(md, planRel).forEach(function (rel) {
    const src = path.join(root, rel.replace(/\//g, path.sep));
    if (!fs.existsSync(src) || !fs.statSync(src).isFile()) return;
    const dest = destUnder(destRoot, sub, rel);
    if (!fs.existsSync(dest)) {
      fails.push('待核文件夹「' + sub + '」缺 `' + rel + '`（规范 §4.2-617）');
      return;
    }
    if (mustMatchSrc && !sameFileBytes(src, dest)) {
      fails.push('待核文件夹「' + sub + '」`' + rel + '` 不是落刀后原文（规范 §4.2-617）');
    }
  });
}

function checkReviewCopy(md, planRel, root, fails) {
  fails = fails || [];
  const ver = planDocVer(md);
  if (!needsReviewCopy(ver)) return fails;
  root = root || ROOT;
  if (REVIEW_COPY_RETIRED) return fails;
  if (planIsArchived(planRel, root)) return fails;
  const destRoot = reviewDirAbs(planRel, root);
  if (fs.existsSync(destRoot)) {
    refreshPlanMd(planRel, root);
  }
  if (needsBeforeAfter(ver)) {
    // 与 ensureReviewCopies 的 beforeNow 同形判据（孪生面，改一处必改两处）
    const needBefore = isPlanWritten(md) || statusIsOpened(md);
    if (needBefore) {
      if (!fs.existsSync(destRoot)) {
        fails.push(
          '写完方案须有待核文件夹 `' +
            reviewDirName(planRel) +
            '/改前/`（规范 §4.2-617）'
        );
        return fails;
      }
      checkGroup(md, planRel, root, '改前', fails, false);
    }
    if (statusIsOpened(md)) {
      if (!fs.existsSync(path.join(destRoot, '改后'))) {
        fails.push(
          '落刀后须有待核文件夹 `' +
            reviewDirName(planRel) +
            '/改后/`（规范 §4.2-617）'
        );
      } else {
        checkGroup(md, planRel, root, '改后', fails, true);
      }
    }
    const rel = String(planRel || '').replace(/\\/g, '/');
    const src = path.join(root, rel.replace(/\//g, path.sep));
    const dest = destPlanFile(destRoot, planRel);
    if (fs.existsSync(src) && fs.existsSync(dest) && !sameFileBytes(src, dest)) {
      fails.push('待核文件夹方案 md 不是最新（规范 §4.2-617）');
    }
    if (fs.existsSync(path.join(destRoot, 'docs'))) {
      fails.push('待核夹禁止再套 docs 子目录（规范 §4.2-617）');
    }
    return fails;
  }
  if (!isLastKnifeLanded(md)) return fails;
  if (!fs.existsSync(destRoot)) {
    fails.push(
      '最后一刀落地须有待核文件夹 `' +
        reviewDirName(planRel) +
        '`（规范 §4.2-617）'
    );
    return fails;
  }
  collectReviewFiles(md, planRel).forEach(function (rel) {
    const src = path.join(root, rel.replace(/\//g, path.sep));
    if (!fs.existsSync(src) || !fs.statSync(src).isFile()) return;
    const dest = destUnder(destRoot, '', rel);
    if (!fs.existsSync(dest)) {
      fails.push('待核文件夹缺 `' + rel + '`（规范 §4.2-617）');
      return;
    }
  });
  const planSrc = path.join(root, String(planRel || '').replace(/\//g, path.sep));
  const planDest = destPlanFile(destRoot, planRel);
  if (fs.existsSync(planSrc) && fs.existsSync(planDest) && !sameFileBytes(planSrc, planDest)) {
    fails.push('待核文件夹方案 md 不是最新（规范 §4.2-617）');
  }
  return fails;
}

function runReviewCopy(mdPath) {
  const root = ROOT;
  const abs = path.isAbsolute(mdPath) ? mdPath : path.join(root, mdPath.replace(/\//g, path.sep));
  const md = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
  let planRel = mdPath.replace(/\\/g, '/');
  if (path.isAbsolute(mdPath)) {
    planRel = path.relative(root, mdPath).replace(/\\/g, '/');
  }
  if (!md) return { ok: false, fails: ['读不到方案 ' + mdPath] };
  const copied = ensureReviewCopies(md, planRel, root);
  const fails = [];
  checkReviewCopy(md, planRel, root, fails);
  const n =
    (copied.before || []).length +
    (copied.after || []).length +
    (copied.flat || []).length;
  return {
    ok: fails.length === 0,
    fails: fails,
    destRoot: copied.destRoot,
    copied: (copied.before || []).concat(copied.after || [], copied.flat || []),
    before: copied.before,
    after: copied.after,
    n: n
  };
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  pass('15l 不追溯', needsReviewCopy('2026-10-15l') === false);
  pass('15m 要拷', needsReviewCopy('2026-10-15m') === true);
  pass('15o 无改前改后闸', needsBeforeAfter('2026-10-15o') === false);
  pass('15p 改前改后', needsBeforeAfter('2026-10-15p') === true);
  pass('未开刀不落地', isLastKnifeLanded('状态：未开刀\n发版：准\n') === false);
  pass('不准不算最后一刀', isLastKnifeLanded('状态：已开刀\n发版：不准\n发版：准\n') === false);
  pass('准才最后一刀', isLastKnifeLanded('状态：已开刀\n发版：准\n') === true);
  pass(
    '目录名',
    reviewDirName('docs/鲁班锁-幻灯后再点仍响旧曲维修实施方案.md') ===
      '鲁班锁-幻灯后再点仍响旧曲维修实施方案-待核文件'
  );
  pass(
    '目录在 docs 根',
    /[\\/]docs[\\/]鲁班锁-幻灯后再点仍响旧曲维修实施方案-待核文件$/.test(
      reviewDirAbs('docs/鲁班锁-幻灯后再点仍响旧曲维修实施方案.md', require('./tenonrail-paths.cjs').projectHome()).replace(/\\/g, '/')
    )
  );
  pass(
    '方案 md 夹根不套 docs',
    /待核文件[\\/]foo.md$/.test(
      destPlanFile('<LOCAL_E>/x/待核文件', 'docs/foo.md').replace(/\\/g, '/')
    )
  );
  const miss = [];
  checkReviewCopy(
    '文档版本：2026-10-15m\n状态：已开刀\n发版：准\n本刀产品文件清单：content/js/tenonrailSocialPlay.js。\n套件锁登记：regression/local/slide-press-miss.cjs\n',
    'docs/鲁班锁-幻灯后再点仍响旧曲维修实施方案.md',
    path.join(require('os').tmpdir(), 'tenonrail-review-copy-miss'),
    miss
  );
  /* 2026-12-07：原断言「缺文件夹要红」已过时——REVIEW_COPY_RETIRED=true 后 checkReviewCopy 早退不报失败。
     改为断言退役后的真实行为，避免一条永远不可能过的假断言。 */
  pass(
    '功能已退役（REVIEW_COPY_RETIRED）：不再要求待核文件夹',
    REVIEW_COPY_RETIRED === true && miss.length === 0
  );
  const missP = [];
  checkReviewCopy(
    '文档版本：2026-10-15p\n状态：未开刀\n写作成稿：齐\n本刀产品文件清单：content/js/home/home-catalog.js。\nregression/local/catalog-open-hang.cjs\n',
    'docs/鲁班锁-推荐类型合集转圈打不开维修实施方案.md',
    path.join(require('os').tmpdir(), 'tenonrail-review-copy-miss-p'),
    missP
  );
  pass(
    '功能已退役（REVIEW_COPY_RETIRED）：15p 也不再报缺改前',
    REVIEW_COPY_RETIRED === true && missP.length === 0
  );
  pass(
    '16f 起按笔派生（真 git：改前取开刀父 blob）',
    (() => {
      /* 2026-12-08：不再钉死提交号与字节数，也不拿机器仓读产品件。
         改成运行时查"本件在仓里的最后一个提交"，取它的父 blob —— 测的是机制，不是某次历史。 */
      const cp = require('child_process');
      const rel = 'scripts/lib/tenonrail-plan-review-copy.cjs';
      const h = String(cp.spawnSync('git', ['log', '-1', '--format=%H', '--', rel], { cwd: ROOT, encoding: 'utf8' }).stdout || '').trim();
      const got = /^[0-9a-f]{7,40}$/.test(h) ? snapshotFromGit(ROOT, rel, h + '^', h, '改前') : { kind: '', bytes: [] };
      return got.kind === 'blob' && got.bytes.length > 0;
    })()
  );
  pass('16f 标记方向（改前缺＝新建，改后缺＝已删）', markerFor('改前') === '__新建__' && markerFor('改后') === '__已删__');
  pass(
    '16f 派生参照取张开刀 commit',
    JSON.stringify(resolveSnapshotRefs('状态：已开刀\n开刀 commit：`36e7eb2c`\n')) ===
      JSON.stringify({ cut: '36e7eb2c', before: '36e7eb2c^', after: '36e7eb2c' }) &&
      resolveSnapshotRefs('状态：未开刀\n') === null
  );
  pass('16e 不追溯（旧方案仍按现网拷，不要求开刀笔）', needsBlobSnapshot('2026-10-16e') === false && needsBlobSnapshot('2026-10-16f') === true);
  /* 2026-12-08：形状对齐 {ok, checks} —— 由 lines 派生，调用方能说出哪条红。 */
  const checks = lines.map(function (t) { return { name: t.replace(/^\[(OK|FAIL)\]\s*/, ''), ok: t.indexOf('[OK]') === 0 }; });
  return { ok: ok, lines: lines, checks: checks };
}

if (require.main === module) {
  const r = selfCheck();
  (r.lines || []).forEach(function (l) { process.stdout.write(l + '\n'); });
  process.exit(r.ok ? 0 : 1);
}

module.exports = {
  needsReviewCopy: needsReviewCopy,
  needsBeforeAfter: needsBeforeAfter,
  needsBlobSnapshot: needsBlobSnapshot,
  markerFor: markerFor,
  snapshotFromGit: snapshotFromGit,
  resolveSnapshotRefs: resolveSnapshotRefs,
  copyBlobGroup: copyBlobGroup,
  isLastKnifeLanded: isLastKnifeLanded,
  isPlanWritten: isPlanWritten,
  reviewDirName: reviewDirName,
  collectReviewFiles: collectReviewFiles,
  refreshPlanMd: refreshPlanMd,
  sameFileBytes: sameFileBytes,
  copyReviewBundle: copyReviewBundle,
  copyHeadSnapshot: copyHeadSnapshot,
  gitBlob: gitBlob,
  copyGroup: copyGroup,
  ensureReviewCopies: ensureReviewCopies,
  checkReviewCopy: checkReviewCopy,
  runReviewCopy: runReviewCopy,
  selfCheck: selfCheck,
};

/* 2026-12-08：补 --self-check 入口 —— 本件有 selfCheck 却一直没有 CLI，基线从不采它。 */
if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  let r;
  try { r = selfCheck(); }
  catch (e) { console.log('[FAIL] 自检抛错：' + String(e.message).slice(0, 160)); process.exit(1); }
  const ok = (r && typeof r === 'object') ? r.ok : r;
  if (r && Array.isArray(r.checks)) r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + (c.name || c.n || '')); });
  console.log('[自检] ' + (ok ? '全绿' : '有红'));
  process.exit(ok ? 0 : 1);
}

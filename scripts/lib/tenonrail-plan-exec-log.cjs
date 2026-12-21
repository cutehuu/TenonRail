'use strict';

/**
 * 方案执行记录（规范 §4.2-497 · 文档≥2026-10-07m）。
 * 已开刀且未半截：须有 docs/plan-exec/<短名>.md 或方案内「## 执行记录」，
 * 含 commit 短 SHA + 实际改过的路径 + diff/变更摘要，供落地审计。
 * 不用 GIF：GIF 审不了代码偏刀/漏刀。
 */

const fs = require('fs');
const path = require('path');
const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');
const { statusIsOpened, statusIsHalf } = require('./tenonrail-plan-l2.cjs');

function needsExecLog(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-07') return true;
  return day === '2026-10-07' && letter >= 'm';
}

function planSlug(planRel) {
  const base = path.basename(String(planRel || ''), '.md');
  return base.replace(/^鲁班锁-/, '').replace(/实施方案$/, '') || 'plan';
}

function execLogRel(planRel) {
  return 'docs/plan-exec/' + planSlug(planRel) + '.md';
}

function readExecBody(md, planRel, root) {
  const inline = extractSection(md, /执行记录/) || '';
  if (inline && /[0-9a-f]{7,}/i.test(inline)) return { kind: 'inline', body: inline };
  const rel = execLogRel(planRel);
  const abs = path.join(root, rel.replace(/\//g, path.sep));
  if (fs.existsSync(abs)) {
    return { kind: 'file', body: fs.readFileSync(abs, 'utf8'), rel: rel };
  }
  return { kind: 'missing', body: '', rel: rel };
}

function checkExecLog(md, fails, opts) {
  opts = opts || {};
  const ver = planDocVer(md);
  if (!needsExecLog(ver)) return;
  if (!statusIsOpened(md)) {
    const day = String(ver || '').slice(0, 10);
    const letter = String(ver || '').slice(10) || '';
    const needUnopened = day > '2026-10-11' || (day === '2026-10-11' && letter >= 'n');
    if (needUnopened) {
      const exec = extractSection(md, /执行记录/) || '';
      if (!exec) {
        fails.push('未开刀须有「## 执行记录」（规范 §4.2-556）');
        return;
      }
      if (!/尚未开刀|无本方案产品 SHA/.test(exec)) {
        fails.push('未开刀执行记录须写尚未开刀且无本方案产品 SHA（规范 §4.2-556）');
      }
      if (!/预修改后 SHA/.test(md) || !/[0-9a-f]{7,}/i.test(md)) {
        fails.push('未开刀须写预修改后 SHA（规范 §4.2-556）');
      }
    }
    return;
  }
  if (statusIsHalf(md)) return;

  const root = opts.root || path.join(__dirname, '..', '..');
  const planRel = opts.planRel || '';
  const hit = readExecBody(md, planRel, root);
  if (hit.kind === 'missing') {
    fails.push(
      '已开刀须写执行记录：`docs/plan-exec/'
        + planSlug(planRel || '方案')
        + '.md` 或方案内「## 执行记录」（规范 §4.2-497）'
    );
    return;
  }
  const body = hit.body;
  if (!/[0-9a-f]{7,}/i.test(body)) {
    fails.push('执行记录须含至少一枚 git 短 SHA（规范 §4.2-497）');
  }
  if (!/(content|api|includes|mobile|regression|docs|scripts)\//.test(body)) {
    fails.push('执行记录须列出实际改过的仓库路径（规范 §4.2-497）');
  }
  if (!/```diff|变更摘要|统一 diff|git diff|hunk/i.test(body)) {
    fails.push('执行记录须含 diff/变更摘要（统一 diff 或等价；禁止只写「已改」）（规范 §4.2-497）');
  }
  if (/待填|TBD|占位|GIF\s*代替/.test(body) && !/```diff/.test(body)) {
    fails.push('执行记录禁止占位；须可贴核的 diff 摘要（规范 §4.2-497）');
  }
  // 07r：截断须指向 commit；方案/规范若进路径列表须有对应 ### 展开
  // （不用 extractSection「Diff 摘要」：其实现会在首个 ### 处截断）
  if (/…\(截断\)|\.\.\.\(截断\)/.test(body) && !/完整 diff 见 commit/.test(body)) {
    fails.push(
      '执行记录有截断须写「完整 diff 见 commit <SHA>」（规范 §4.2-497 · 07r）'
    );
  }
  if (
    /(?:^|\n)-\s*`[^`\n]*实施方案\.md`/.test(body)
    && !/###\s*`[^`\n]*实施方案\.md`/.test(body)
  ) {
    fails.push(
      '执行记录路径含方案自身时 Diff 摘要须展开该文件（规范 §4.2-497 · 07r）'
    );
  }
  if (
    /(?:^|\n)-\s*`[^`\n]*标准规范\.md`/.test(body)
    && !/###\s*`[^`\n]*标准规范\.md`/.test(body)
  ) {
    fails.push(
      '执行记录路径含标准规范时 Diff 摘要须展开该文件（规范 §4.2-497 · 07r）'
    );
  }
  const day = String(ver || '').slice(0, 10);
  const letter = String(ver || '').slice(10) || '';
  const needShipState = day > '2026-10-15' || (day === '2026-10-15' && letter >= 'j');
  if (needShipState && !/发版状态：/.test(md) && !/发版状态：/.test(body)) {
    fails.push('已开刀须写「发版状态：」源码已落或已随哪次 OTA（规范 §4.2-615）');
  }
  const needDiffTruth = day > '2026-10-15' || (day === '2026-10-15' && letter >= 'l');
  if (needDiffTruth) {
    checkExecDiffTruth(body, root, fails);
  }
}

function iterExecDiff(body, onFileLine) {
  const lines = String(body || '').split(/\r?\n/);
  let inDiff = false;
  let file = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^```diff\b/.test(line)) {
      inDiff = true;
      file = '';
      continue;
    }
    if (inDiff && /^```/.test(line)) {
      inDiff = false;
      file = '';
      continue;
    }
    if (!inDiff) continue;
    const head = line.match(/^---\s+(\S+)/);
    if (head) {
      file = head[1].replace(/\\/g, '/');
      continue;
    }
    // §4.2-632：纯闸刀的执行记录 diff 也要对账，前缀须与 cite-verify 一致
    if (!file || !/^(content|api|includes|mobile|scripts|regression)\//.test(file)) continue;
    if (line.charAt(0) === '-' && line.charAt(1) !== '-') {
      onFileLine(file, 'del', line.slice(1).trim());
    } else if (line.charAt(0) === '+' && line.charAt(1) !== '+') {
      onFileLine(file, 'add', line.slice(1).trim());
    }
  }
}

function checkExecDiffTruth(body, root, fails) {
  const seen = {};
  iterExecDiff(body, function (file, kind, text) {
    if (!text || text.length < 12) return;
    const key = file + '\0' + kind + '\0' + text;
    if (seen[key]) return;
    seen[key] = true;
    const abs = path.join(root, file.replace(/\//g, path.sep));
    if (!fs.existsSync(abs)) {
      fails.push('执行记录 diff 点名文件不在仓：' + file + '（规范 §4.2-616）');
      return;
    }
    const src = fs.readFileSync(abs, 'utf8');
    if (kind === 'del' && src.indexOf(text) !== -1) {
      fails.push('执行记录抄成已删但仍在真文件：' + file + ' `' + text.slice(0, 72) + '`（规范 §4.2-616）');
    }
    if (kind === 'add' && src.indexOf(text) === -1) {
      fails.push('执行记录抄成已加但真文件没有：' + file + ' `' + text.slice(0, 72) + '`（规范 §4.2-616）');
    }
  });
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

  const bad = [];
  checkExecLog(
    [
      '文档版本：2026-10-07m',
      '状态：已开刀。',
      '对照标准：docs/鲁班锁-实施方案标准规范.md',
    ].join('\n'),
    bad,
    { planRel: 'docs/鲁班锁-测试实施方案.md', root: path.join(__dirname, '..', '..') }
  );
  pass(
    '已开刀无执行记录红',
    bad.some(function (f) {
      return /执行记录/.test(f);
    })
  );

  const good = [];
  checkExecLog(
    [
      '文档版本：2026-10-07m',
      '状态：已开刀。',
      '## 执行记录',
      'commit `abc1234`',
      '- `regression/local/cut-lyric-stack.cjs`',
      '```diff',
      '+ extractFn',
      '```',
    ].join('\n'),
    good,
    { planRel: 'docs/x.md', root: path.join(__dirname, '..', '..') }
  );
  pass('内联执行记录绿', good.length === 0);

  const skip = [];
  checkExecLog(
    '文档版本：2026-10-07m\n状态：未开刀。\n',
    skip,
    { planRel: 'docs/x.md' }
  );
  pass('未开刀不要求', skip.length === 0);

  const old = [];
  checkExecLog(
    '文档版本：2026-10-07l\n状态：已开刀。\n',
    old,
    { planRel: 'docs/x.md' }
  );
  pass('07l 不追溯执行记录', old.length === 0);

  const trunc = [];
  checkExecLog(
    [
      '文档版本：2026-10-07m',
      '状态：已开刀。',
      '## 执行记录',
      'commit `abc1234`',
      '- `docs/鲁班锁-某某实施方案.md`',
      '- `docs/鲁班锁-实施方案标准规范.md`',
      '```diff',
      '+ x',
      '…(截断)',
      '```',
    ].join('\n'),
    trunc,
    { planRel: 'docs/x.md', root: path.join(__dirname, '..', '..') }
  );
  pass(
    '截断无 commit 指针红',
    trunc.some(function (f) {
      return /完整 diff 见 commit/.test(f);
    })
  );
  pass(
    '方案未展开红',
    trunc.some(function (f) {
      return /方案自身/.test(f);
    })
  );
  pass(
    '规范未展开红',
    trunc.some(function (f) {
      return /标准规范/.test(f);
    })
  );

  pass('slug', planSlug('docs/鲁班锁-切曲字幕A闸叠10-03防串实施方案.md').indexOf('切曲') >= 0);

  const fakeDel = [];
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(),'rail-exec-'));
  try {
  fs.mkdirSync(path.join(dir,'content/js'),{recursive:true});
  fs.writeFileSync(path.join(dir,'content/js/tenonrailCutMissHit.js'),
    '                if (!still || Date.now() - t0 >= maxMs) return onceSeek(plug, id);\n');
  checkExecLog(
    [
      '文档版本：2026-10-15l',
      '状态：已开刀。',
      '发版状态：源码已落',
      '## 执行记录',
      'commit `abc1234`',
      '- `content/js/tenonrailCutMissHit.js`',
      '```diff',
      '--- content/js/tenonrailCutMissHit.js',
      '-                if (!still || Date.now() - t0 >= maxMs) return onceSeek(plug, id);',
      '```',
    ].join('\n'),
    fakeDel,
    { planRel: 'docs/x.md', root: dir }
  );
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
  pass(
    '15l 执行记录删行仍在真文件红',
    fakeDel.some(function (f) {
      return /§4\.2-616/.test(f) && /仍在真文件/.test(f);
    })
  );
  const keepOld = [];
  checkExecLog(
    [
      '文档版本：2026-10-15k',
      '状态：已开刀。',
      '发版状态：源码已落',
      '## 执行记录',
      'commit `abc1234`',
      '- `content/js/tenonrailCutMissHit.js`',
      '```diff',
      '--- content/js/tenonrailCutMissHit.js',
      '-                if (!still || Date.now() - t0 >= maxMs) return onceSeek(plug, id);',
      '```',
    ].join('\n'),
    keepOld,
    { planRel: 'docs/x.md', root: path.join(__dirname, '..', '..') }
  );
  pass(
    '15k 不追溯执行记录对真文件',
    keepOld.every(function (f) {
      return !/§4\.2-616/.test(f);
    })
  );

  return { ok: ok, lines: lines };
}

module.exports = {
  needsExecLog: needsExecLog,
  planSlug: planSlug,
  execLogRel: execLogRel,
  checkExecLog: checkExecLog,
  checkExecDiffTruth: checkExecDiffTruth,
  selfCheck: selfCheck,
};

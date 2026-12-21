'use strict';
/* @forge-generated level=1 — 判据锻造机生成；登记时 suite-count 核此标记 */
/**
 * 换刀步的目标字面搬到另一文件后重跑仍判done：首选文件找不到时扩机器面唯一命中，多份仍判bad（判据锻造机生成；等级 1）
 * 契约：换刀步的目标字面搬到另一文件后重跑仍判done：首选文件找不到时扩机器面唯一命中，多份仍判bad
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const ROOT = repoRoot();
  const lines = []; let ok = true;
  function pass(name, cond, detail) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
    if (!cond) ok = false;
  }

  /* 行为级：真调 judgeReplaceCompleted，喂临时目录——首选文件/搬文件/多份三态。 */
  const mod = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-knife-machine.cjs'));
  const os = require('os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'knife-relocate-'));
  function put(rel, body) {
    const f = path.join(tmp, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, body, 'utf8');
  }
  const OLD = 'OLD_SENTINEL_9f3a';
  const NEW = 'NEW_SENTINEL_7c1e';
  const step = { op: 'replace', file: 'regression/local/a.cjs', oldText: OLD, newText: NEW };
  const pool = ['regression/local/a.cjs', 'regression/local/b.cjs'];

  /* 态1：目标就在首选文件 → done（保持 11-19 收窄口径） */
  put('regression/local/a.cjs', 'var x = ' + NEW + ';');
  put('regression/local/b.cjs', '// empty');
  const inPlace = mod.judgeReplaceCompleted(step, tmp, pool);
  pass('首选文件已有新块 → done 且指该文件', inPlace.state === 'done' && inPlace.file === step.file);

  /* 态2：目标搬到另一文件，原文件空 → 仍 done（断点5 根治） */
  put('regression/local/a.cjs', '// old gone');
  put('regression/local/b.cjs', 'var y = ' + NEW + ';');
  const relocated = mod.judgeReplaceCompleted(step, tmp, pool);
  pass('目标搬到另一文件 → done 且指向新文件', relocated.state === 'done'
    && relocated.file === 'regression/local/b.cjs', relocated.file || '');

  /* 态3：新块同时出现在两份文件 → bad（唯一性护栏没被放宽） */
  put('regression/local/a.cjs', '// old gone');
  put('regression/local/b.cjs', 'var y = ' + NEW + ';');
  put('scripts/lib/c.cjs', 'var z = ' + NEW + ';');
  const dup = mod.judgeReplaceCompleted(step, tmp, pool);
  pass('变异自证：新块落两份 → bad（不放宽）', dup.state === 'bad');

  /* 态4：谁都没有新块 → 不误判 done */
  put('regression/local/b.cjs', '// empty');
  put('scripts/lib/c.cjs', '// empty');
  const none = mod.judgeReplaceCompleted(step, tmp, pool);
  pass('变异自证：谁都没有新块 → 不判 done', none.state !== 'done');

  return { name: 'local/knife-completed-relocate', ok: ok, lines: lines };
}
module.exports = { name: 'local/knife-completed-relocate', run: run };

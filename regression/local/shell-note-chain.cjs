'use strict';
/* @forge-generated level=4 — 判据锻造机生成；登记时 suite-count 核此标记 */
/**
 * 落刀机留字条不升号：tenonrail-shell-note库写字条(preflight读)，落刀机bumpShellAfterKn（判据锻造机生成；等级 4）
 * 契约：落刀机留字条不升号：tenonrail-shell-note库写字条(preflight读)，落刀机bumpShellAfterKn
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

  /* 行为+文本：字条库真自检、落刀机不再 bumpShell、preflight 读字条+FORCE */
  const noteLib = require(path.join(ROOT, 'scripts/lib/tenonrail-shell-note.cjs'));
  const kSrc = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-knife-machine.cjs'), 'utf8');



  const sc = noteLib.selfCheck();
  pass('字条库自检全绿（写/读/幂等/消费）', sc.ok === true);
  pass('落刀机不再直接 bumpShell（只留字条）',
    /function bumpShellAfterKnife/.test(kSrc) && /note\.write\(root/.test(kSrc)
    && !/sv\.bumpShell\(root, \{\}\);[\s\S]{0,200}machineLedger\.record/.test(kSrc));
  const { gitAt } = require(path.join(ROOT, 'scripts/lib/tenonrail-project-git.cjs'));
  const assert = require('node:assert/strict');
  const project = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-shell-note-'));
  try {
    const git = (...args) => {
      const result = gitAt(project, args);
      if (result.status !== 0) throw Error(result.stderr || '隔离仓 Git 失败');
      return result.stdout.trim();
    };
    git('init','-q');
    assert.equal(fs.realpathSync(git('rev-parse','--show-toplevel')), fs.realpathSync(project));
    git('config','core.hooksPath',path.join(project,'fixture-hooks'));
    git('config','user.name','Shell note proof');
    git('config','user.email','note@example.invalid');
    const marker = path.join(project,'README.md');
    fs.writeFileSync(marker,'base'); git('add','--','README.md');git('commit','-qm','base');
    const shipped = git('rev-parse','HEAD');
    fs.writeFileSync(marker,'next');git('commit','-qam','next');
    const landed = git('rev-parse','HEAD');
    const decide = require(path.join(ROOT,'scripts/lib/tenonrail-release-decide.cjs')).decide;
    noteLib.write(project,['mobile/android/src/Change.java'],landed);
    assert.equal(decide(project,'发版',shipped,shipped).needShellBump,true);
    assert.equal(decide(project,'发版',landed,landed).needShellBump,false);
    assert.equal(decide(project,'打壳发版',landed,landed).needShellBump,true);
    assert.equal(noteLib.read(project).head,landed);
    noteLib.write(project,['mobile/android/src/Other.java'],'a'.repeat(40));
    assert.throws(()=>decide(project,'发版',landed,landed),/字条/);
    pass('发版入口按已入库的新字条升号；已被实发包含的字条不再生效，强制打壳照常', true);
  } catch (error) { pass('发版字条与实发 Git 身份', false, error.message); }
  finally { fs.rmSync(project,{recursive:true,force:true}); }

  return { name: 'local/shell-note-chain', ok: ok, lines: lines };
}
module.exports = { name: 'local/shell-note-chain', run: run };

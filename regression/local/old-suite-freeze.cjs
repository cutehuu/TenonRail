'use strict';

/* regression/local/old-suite-freeze.cjs */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const keep = require('../../scripts/lib/tenonrail-plan-suite-keep.cjs');
const ROOT = path.join(__dirname, '..', '..');

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const dirty = keep.dirtyOldSuites();
  const cleanFails = keep.checkOldSuiteClean(dirty);
  const coupleFails = keep.checkPlanOldCouple();
  const hashFails = keep.checkOldSuiteHash();
  pass('旧套件相对工作区未改', cleanFails.length === 0);
  pass('同一笔无方案加旧套件', coupleFails.length === 0);
  pass('旧套件哈希钉死', hashFails.length === 0);
  const frozenRel = 'regression/local/cut-lyric-land.cjs';
  const idxHash = cp.execFileSync('git', ['rev-parse', ':' + frozenRel], { cwd: ROOT, encoding: 'utf8' }).trim();
  pass('fileHash 用索引 blob', keep.fileHash(frozenRel) === idxHash);
  const gradSrc = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-suite-graduate.cjs'), 'utf8');
  pass('毕业器用索引 blob', /keep\.fileHash\(rel\)/.test(gradSrc) && !/hash-object/.test(gradSrc));
  pass('L2 禁 毕业器回裸 hash-object', !/spawnSync\('git', \['hash-object'/.test(gradSrc));
  const keepSrc = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-plan-suite-keep.cjs'), 'utf8');
  pass('L2 禁 fileHash 先吃工作区', !/function fileHash\(rel\) \{\s*var r = spawnSync\('git', \['hash-object'/.test(keepSrc));
  cleanFails.concat(coupleFails, hashFails).forEach(function (f) {
    lines.push('[FAIL] ' + f);
  });
  pass('有 diff 夹具红', keep.checkOldSuiteClean(['regression/local/cut-lyric-land.cjs']).length >= 1);
  pass(
    '方案加旧套件夹具红',
    keep.checkPlanOldCouple([
      'docs/历史方案/鲁班锁-切曲字幕仍按旧点击出现维修实施方案.md',
      'regression/local/cut-lyric-land.cjs'
    ]).length >= 1
  );
  pass('five-tweaks 已撤出冻结 OLD', keep.OLD.indexOf('five-tweaks') < 0);
  pass('freeze.json 记撤销 five-tweaks', /撤销冻结：five-tweaks/.test(require('fs').readFileSync(require('path').join(__dirname, 'old-suite-freeze.json'), 'utf8')));
  pass(
    '方案加非新套件夹具红',
    keep.checkPlanOldCouple([
      'docs/历史方案/鲁班锁-切曲字幕仍按旧点击出现维修实施方案.md',
      'regression/local/discover-square.cjs'
    ]).length >= 1
  );
  const picked=keep.namedNewSuites('套件锁登记：`regression/local/lyric-click-order.cjs`');
  pass('只认声明点名的新套件，其他路径不会被误认',
    picked.length===1 && picked[0]==='lyric-click-order' && keep.namedNewSuites('regression/local/discover-square.cjs').length===0);
  pass('删20句方案夹具红', keep.checkPlanOldConflict('去掉先20句，恢复一次推全文。').length >= 1);
  pass(
    '保持20句夹具绿',
    keep.checkPlanOldConflict('先20句再全文保持。不删先20句。').length === 0
  );
  const freeze = JSON.parse(fs.readFileSync(path.join(ROOT,'regression/local/old-suite-freeze.json'),'utf8'));
  pass('冻结账可读，撤销须有明确对象', !!freeze && typeof freeze==='object'
    && !keep.freezeRevokeIsMachine('') && !keep.freezeRevokeIsMachine('机器自决写 revoke，撤销冻结须人点名'));
  pass(
    '负夹具：须人点名红',
    !keep.freezeRevokeIsMachine('旧套件按 git hash-object 钉死；撤销冻结须人点名才能改哈希。')
  );
  pass('正夹具：机器自决绿', keep.freezeRevokeIsMachine('路径跟改由机器自决写 revoke'));
  pass('selfTest 绿', keep.selfTest().length === 0);
  lines.push(ok ? 'old-suite-freeze ok' : 'old-suite-freeze failed');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/old-suite-freeze', run: run };

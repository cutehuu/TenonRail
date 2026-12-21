'use strict';
// 仅限同步、隔离的回归用例。临时登记和 Git 历史均在临时目录，不写用户的项目配置。
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {gitAt} = require('../../scripts/lib/tenonrail-project-git.cjs');

function openProject(root) {
  const box = fs.mkdtempSync(path.join(os.tmpdir(), 'rail-ref-'));
  const home = root || path.join(box, 'product');
  const registry = path.join(box, 'registry.json');
  const env = {
    TENONRAIL_PROJECTS_FILE: registry, TENONRAIL_PROJECT: 'fixture', TENONRAIL_PROJECT_HOME: home,
    TENONRAIL_SHIP_READ_ROOT: undefined, TENONRAIL_CLEAN_VERIFY_ROOT: undefined,
  };
  const saved = Object.fromEntries(Object.keys(env).map(key=>[key,process.env[key]]));
  function apply(values) {
    for (const [k,v] of Object.entries(values)) {
      if (v===undefined) delete process.env[k];
      else process.env[k]=v;
    }
  }
  function close() {
    apply(saved);
    fs.rmSync(box, {recursive:true,force:true});
  }
  try {
    if (!root) {
      const file = path.join(home,'mobile/android/app/build.gradle');
      fs.mkdirSync(path.dirname(file),{recursive:true});
      fs.writeFileSync(file,'versionCode 722\nversionName "1.2.3"\n');
      for (const args of [['init','-q'],['add','--','mobile/android/app/build.gradle'],
        ['-c','user.name=fixture','-c','user.email=check@example.invalid','commit','-qm','test input']]) {
        const r=gitAt(home,args);
        if (r.status!==0) throw Error(r.stderr || '临时产品仓初始化失败');
      }
    }
    fs.writeFileSync(registry,JSON.stringify({defaultProject:'fixture',projects:[{
      project:'fixture',productName:'fixture',takenOver:true,projectHome:home,
      server:{host:'fixture.invalid',webBase:'/fixture'},paths:{webRoot:path.join(home,'content'),webBase:'/fixture'},
      oss:{endpoint:'oss-fixture.invalid'}
    }]}));
    apply(env);
    return {home,close};
  } catch (e) { close(); throw e; }
}
function withProject(suite, check) {
  if (require('./project-cases.cjs').productCases(suite)) return check();
  const tmp = openProject();
  try { return check(); } finally { tmp.close(); }
}
module.exports = {openProject,withProject};

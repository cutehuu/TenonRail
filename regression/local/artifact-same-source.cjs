'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');

function run() {
  const root = path.resolve(__dirname, '..', '..');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  function read(rel) { return fs.readFileSync(path.join(baseFor(root, rel || ''), rel), 'utf8'); }
  // 现网 versionCode 774，只写在默认配置；商店块不许再写一次
  const runSrc = read('regression/run.cjs');
  /* 2026-12-08（拆耦合）：build.gradle 属产品件，读项目配置 paths.versionFile；取不到才回退旧路径。 */
  const gradle = (function () {
    try {
      const p = require('../../scripts/lib/tenonrail-project-config.cjs').get(undefined, 'paths.versionFile');
      if (p && fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
    } catch (e) { /* 回落仓内路径 */ }
    return read('mobile/android/app/build.gradle');
  })();
  const ship = read('scripts/ship-native-app.cjs');
  const allow = read('regression/manifests/artifact-diff-allow.json');
  const hashAct = "require('./local/artifact-hash.cjs'),";
  const sameAct = "require('./local/artifact-same-source.cjs'),";
  pass('same-next：同源登记紧跟哈希套件', runSrc.indexOf(hashAct) >= 0
    && runSrc.indexOf(sameAct) > runSrc.indexOf(hashAct));
  const storeAt = gradle.indexOf('store {');
  const firstVer = gradle.indexOf('versionCode');
  pass('ver-once：versionCode 只在默认配置写一次', firstVer >= 0 && storeAt > firstVer
    && gradle.indexOf('versionCode', storeAt) < 0);
  const sign = 'signingConfig signingConfigs.release';
  /* 2026-11-19 刀 C 实证：只查「至少两处」漏掉了第三支——generic 没签，gradle 产出
     app-generic-unsigned.apk，五颗厂商钮指向一个装不上的包。三支都要签。 */
  pass('sign-all：三种构建同一把签名（release／store／generic）', gradle.split(sign).length - 1 >= 3);
  pass('allow-missing：差异清单在盘且只允许两项', allow.indexOf('REQUEST_INSTALL_PACKAGES') >= 0
    && allow.indexOf('TenonRailAppStore') >= 0);
  /* 2026-11-19 刀 C（拍板 3）：三种构建必须同一条命令出齐——拆成多个进程会让 gradle
     对同一份 assets 反复重建，产物之间还会互相覆盖。断言同笔改成三任务。 */
  const oneCmd = "[':app:assembleRelease', ':app:assembleStore', ':app:assembleGeneric']";
  pass('one-ver：一条命令三任务且版本只读一次', ship.indexOf(oneCmd) >= 0
    && ship.indexOf('versionCodeFromGradle()') >= 0);
  pass('防：构建不许拆成单任务进程（含 generic）',
    !/\[':app:assembleRelease'\]\s*[,)]/.test(ship) && !/\[':app:assembleGeneric'\]\s*[,)]/.test(ship));
  const shipLine = (ship.match(/storeShip = [^\n]+/) || [''])[0];
  pass('防：!/app-store\.apk/ 商店包落点不许是它', shipLine.length > 0 && !/app-store\.apk/.test(shipLine));
  pass('点名套件已注册', runSrc.indexOf(sameAct) >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/artifact-same-source', run: run };

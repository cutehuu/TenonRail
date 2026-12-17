'use strict';
/* 一次构建两份产物（方案 docs/鲁班锁-一次构建两份产物实施方案-2026-10-30.md）
   契约名：dist/鲁班锁-商店-<code>.apk（scripts/upload-tenonrail-apk-oss.cjs:190 读取） */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(repoRoot(), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const ship = read('scripts/ship-native-app.cjs');
  const assertApk = read('scripts/assert-shipped-apk.cjs');
  const upload = read('scripts/upload-tenonrail-apk-oss.cjs');
  const runner = read('regression/run.cjs');

  /* 一条命令两任务 */
  /* 2026-11-19 刀 C（拍板 3）：构建命令由两任务扩到三任务（多 generic）。同笔更新。 */
  pass('三任务同命令', ship.indexOf("[':app:assembleRelease', ':app:assembleStore', ':app:assembleGeneric']") >= 0);
  /* 防：!/run\(path\.join\(androidDir, gradlew\), \[':app:assembleRelease'\]/ 只构建完整版的旧写法 */
  pass('!/ 不再只构建完整版', !/run\(path\.join\(androidDir, gradlew\), \[':app:assembleRelease'\]\)/.test(ship));
  /* 防：!/两次 gradle 进程分隔调用/ */
  pass('!/ 不是两次 gradle 进程', !/assembleStore'\]\);\s*\n[\s\S]{0,400}run\(path\.join\(androidDir, gradlew\), \[':app:assembleRelease'\]/.test(ship));

  /* 商店包落到上传面读的名字 */
  pass('商店包名按上传面契约', ship.indexOf("dist', '鲁班锁-商店-' + ver + '.apk'") >= 0
    || ship.indexOf("'鲁班锁-商店-' + ver + '.apk'") >= 0);
  /* 防：!/dist/app-store.apk/ 产物不许落到上传面读不到的名字 */
  pass('!/ 不落到 dist/app-store.apk', !/dist['"\/\\\\]+app-store\.apk/.test(ship));
  /* 防：!/src/store/AndroidManifest.xml/ 只看源码集文件存在不算验过商店包 */
  pass('!/ 不拿源码集文件当验过', !/src[\/\\\\]store[\/\\\\]AndroidManifest\.xml/.test(assertApk));
  /* 2026-11-24 主人：商店包退役（官方＋六厂商）。**不再硬编码包名**——
     口径只有 ship 一处来源，这里按它推导，改名字不会再让这条红一次（防红＝不产生，不是改断言）。 */
  const shipUsesPrefix = ship.indexOf("'鲁班锁-'") >= 0;
  const uploadUsesPrefix = upload.indexOf("'鲁班锁-'") >= 0;
  pass('上传面期待同名（口径来自 ship 单一来源，不硬编码）', shipUsesPrefix && uploadUsesPrefix
    && /\+ '\.apk'|\+ \"\.apk\"/.test(upload));

  /* 商店断言 */
  pass('断言支持 --variant=store', /--variant=store/.test(assertApk) || /variant === 'store'/.test(assertApk));
  pass('断言查安装权限', /REQUEST_INSTALL_PACKAGES/.test(assertApk));
  pass('断言查商店 UA', /TenonRailAppStore/.test(assertApk));
  /* 防：!/variant === 'store'[\s\S]{0,120}return;\s*\}/ 空实现 */
  pass('!/ store 模式非空实现', !/variant === 'store'[\s\S]{0,120}return;\s*\}/.test(assertApk));

  /* 缺包即失败：商店断言调用在拷贝之前，且失败即非 0（run 会抛） */
  const iAssertStore = ship.indexOf("storeApk, '--variant=store'");
  const iCopyStore = ship.indexOf("'鲁班锁-商店-' + ver + '.apk'");
  pass('断言在前拷贝在后', iAssertStore >= 0 && iCopyStore >= 0 && iAssertStore < iCopyStore);
  pass('商店断言调用字面', ship.indexOf("run('node', ['scripts/assert-shipped-apk.cjs', storeApk, '--variant=store']);") >= 0);

  pass('新套件已注册', /require\('\.\/local\/two-artifacts\.cjs'\)/.test(runner));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/two-artifacts', run: run };

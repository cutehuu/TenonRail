#!/usr/bin/env node
/**
 * 设置已能点。进首页、开屏、进「我的」不得再自动换页。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}
const ota = read('content/js/native/native-ota.js');
const splash = read('content/js/tenonrailShellSplash.js');
const nav = read('content/js/tenonrailContentNav.js');
const badge = read('content/js/tenonrailAppBuildInfo.js');
const checks = [
  [!/opts\.reloadAfter \|\| hotUpdateEntryDead\(\)/.test(ota), '检查收口不再用设置落点换页'],
  [!/kickOtaEscape\(fromHome \? 'splash-home' : 'splash-timeout'\)/.test(splash), '开屏不再强制换页'],
  [!/kickOtaEscape\('profile-dead'\)/.test(nav), '进个人中心不再强制换页'],
  [/checkOtaHotUpdate\(\{ from: 'auto-behind' \}\)/.test(badge), '版本落后只落盘'],
  [!/kickOtaEscape\('splash-home'\)/.test(badge), '版本落后不换页'],
];
let bad = 0;
checks.forEach(function (row) {
  if (row[0]) console.log('[OK] ' + row[1]);
  else {
    bad += 1;
    console.log('[FAIL] ' + row[1]);
  }
});
process.exit(bad ? 1 : 0);

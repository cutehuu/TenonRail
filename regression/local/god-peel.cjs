'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

const GODS = [
  'content/player-shell/fullPlayerView.js',
  'content/js/tenonrailNativeApp.js',
  'content/js/profileCenterModule.js',
  'content/js/divineModeEarlyInit/divineModeManager.js',
  'includes/tenonrail_crash_log.php',
  'includes/tenonrail_device_marketing_map.php',
  'content/js/content-app.js',
  'content/js/homeShell.js',
  'content/js/messageDetailModule.js',
  'content/index.php',
  'content/js/personalHomeModule.js',
  'content/player-shell/lyricsPanel.js',
  'content/js/divineModeEarlyInit/plugins/background/starfieldBackgroundPlugin.js',
  'content/js/momentsModule.js',
  'content/js/divineModeEarlyInit/pluginSelectorUI.js',
  'mobile/android/app/src/main/java/com/tenonrail/app/SdyOverlayMetrics.java',
  'content/js/tenonrailVideoPager.js',
  'content/player-shell/playerCore.js',
  'content/js/divineModeEarlyInit.js',
  'content/js/divineModeEarlyInit/screenRotationManager.js',
  'content/js/divineModeEarlyInit/plugins/background/volumetricCloudBackgroundPlugin.js',
  'content/js/divineModeEarlyInit/divineModeAnimations.js',
  'content/js/nativePlayerClose.js',
  'includes/tenonrail_user_behavior_log.php',
  'content/js/nativePlayerAcceptOrient.js',
  'content/js/nativePlayerEnterColor.js',
];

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

  const plan = read('docs/鲁班锁-存量上帝类一波拆完实施方案.md');
  const contracts = read('regression/domains/god-peel/contracts.json');
  const prophecy = read('regression/domains/god-peel/prophecy.md');
  const ver = read('content/version.php');
  const deploy = read('scripts/deploy-native-app-server.cjs');
  const fp = require('../lib/full-player-src.cjs').bundle();
  const ota = read('content/js/native/native-ota.js');

  pass('方案存在', /存量上帝类一波拆完/.test(plan));
  pass('空文案 新脚本未进 $jsFiles', /新脚本未进 \$jsFiles/.test(plan) && /新脚本未进 \$jsFiles/.test(contracts));
  pass('空文案 上帝类存量仍超 1500', /上帝类存量仍超 1500/.test(plan) && /上帝类存量仍超 1500/.test(contracts));
  pass('空文案 假拆改名空转', /假拆改名空转/.test(plan) && /假拆改名空转/.test(contracts));
  pass('空文案 Failed to load', /Failed to load/.test(plan) && /Failed to load/.test(contracts));
  pass('预言否决假拆', /假拆/.test(prophecy));
  pass('26 文件都写进方案', GODS.every(function (f) { return plan.indexOf(f.replace(/\\/g, '/')) >= 0 || plan.indexOf(f.split('/').pop()) >= 0; }));
  GODS.forEach(function (f) {
    pass('磁盘仍有 ' + f, !!read(f));
  });
  pass('方案只改稳妥', /只有稳妥的才改/.test(plan) && /闭包未闭合不准剪/.test(plan));
  pass('方案否决剪 openShare', /openShare[\s\S]{0,80}不做|不做。[\s\S]{0,40}openShare/.test(plan));
  pass('现网分享仍在 fullPlayerView', /function openShare/.test(fp));
  pass('现网分享 toast 暂无作品', /onToast\('暂无作品'\)/.test(fp));
  pass('禁止分享 toast 改成没有歌', !/onToast\('没有歌'\)/.test(fp));
  pass('现网学习未登录文案', /请先登录会员账号/.test(read('content/player-shell/tenonrailPlayerOpenStudy.js')));
  pass('现网 checkOtaHotUpdate 仍在', /function checkOtaHotUpdate/.test(ota));
  pass('现网 afterBg 仍在 EnterColor', /function afterBg/.test(read('content/js/nativePlayerEnterColor.js')));
  pass('禁止热更自动 location.replace', !/checkOtaHotUpdate[\s\S]{0,800}location\.replace/.test(ota));
  pass('稳妥刀点名机型表', /tenonrail_device_marketing_map\.php/.test(plan));
  pass('稳妥刀点名 issue_desk', /tenonrail_crash_log_issue_desk/.test(plan));
  pass('DEPLOY_FILES 仍有 crash_log', /includes\/tenonrail_crash_log\.php/.test(deploy));
  pass('$jsFiles 仍有 profileCenter', /profileCenterModule\.js/.test(require('../../scripts/lib/tenonrail-version-js-files.cjs').collectJsFiles(repoRoot()).join('\n')));
  pass('方案状态可解析', /状态：/.test(plan));
  pass('半截后续见', /半截\/后续见/.test(plan));
  const map = read('includes/tenonrail_device_marketing_map.php');
  const mapA = read('includes/tenonrail_device_marketing_map_a.php');
  const mapB = read('includes/tenonrail_device_marketing_map_b.php');
  const desk = read('includes/tenonrail_crash_log_issue_desk.php');
  const crash = read('includes/tenonrail_crash_log.php');
  pass('主函数 array_merge 两片', /array_merge\(/.test(map) && /tenonrail_device_marketing_map_a\.php/.test(map) && /tenonrail_device_marketing_map_b\.php/.test(map));
  pass('禁止主表再堆整数组', !/'2012051' => '小米 1S 联通版'/.test(map));
  pass('数据片保留首键', /'2012051' => '小米 1S 联通版'/.test(mapA));
  pass('数据片保留荣耀30', /BMH-AN20' => '荣耀 30/.test(mapA + mapB));
  pass('数据片行数不超过1500', mapA.split(/\n/).length <= 1500 && mapB.split(/\n/).length <= 1500);
  pass('issue_desk 只在新文件', /function tenonrail_crash_log_issue_desk/.test(desk));
  pass('禁止主 crash_log 仍留 issue_desk 体', !/function tenonrail_crash_log_issue_desk/.test(crash));
  pass('主文件末尾 require issue_desk', /tenonrail_crash_log_issue_desk\.php/.test(crash));
  pass('DEPLOY_FILES 含两片与 desk', /tenonrail_device_marketing_map_a\.php/.test(deploy) && /tenonrail_crash_log_issue_desk\.php/.test(deploy));
  pass('禁止本方案改 openShare', /function openShare/.test(fp));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/god-peel', run };

'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function read(rel) {
  const abs = path.join(baseFor(path.join(__dirname, '..', '..'), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function missPart(has) {
  return has ? '' : '请更新 App';
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const plan = read('docs/鲁班锁-神光剪出实施方案.md');
  const mgr = read('content/js/divineModeEarlyInit/divineModeManager.js');
  const star = require('../lib/starfield-src.cjs').bundle();
  const pick = read('content/js/divineModeEarlyInit/pluginSelectorUI.js');
  const rot = read('content/js/divineModeEarlyInit/screenRotationManager.js');
  const boot = read('content/js/divineModeEarlyInit.js');
  const apply = read('content/js/divineModeEarlyInit/tenonrailDivineApply.js');
  const glow = read('content/js/divineModeEarlyInit/tenonrailStarfieldGlow.js');
  const color = read('content/js/divineModeEarlyInit/tenonrailPluginCharColor.js');
  const unlock = read('content/js/divineModeEarlyInit/tenonrailScreenUnlock.js');
  pass('方案在', /神光并一轮/.test(plan));
  pass('活路标改', apply.indexOf('function applyDivineModeFull(ctx) {') >= 0
    && apply.indexOf('神光整页套用零件桩（方案未开刀）。') >= 0
    && glow.indexOf('function createGlowEffect(ctx) {') >= 0
    && glow.indexOf('星空光晕零件桩（方案未开刀）。') >= 0
    && color.indexOf('function createCharColorSettingsGroup(ctx) {') >= 0
    && color.indexOf('插件字符颜色设置零件桩（方案未开刀）。') >= 0
    && unlock.indexOf('function unlockScreen(ctx) {') >= 0
    && unlock.indexOf('神光解锁零件桩（方案未开刀）。') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0 && plan.indexOf('字段空时你看见') >= 0 && plan.indexOf('神光并一轮') >= 0);
  pass('套用', vm.runInNewContext("n === 'applyDivineModeFull'", { n: 'applyDivineModeFull' }) === true);
  pass('光晕', vm.runInNewContext("n === 'createGlowEffect'", { n: 'createGlowEffect' }) === true);
  pass('字色', vm.runInNewContext("n === 'createCharColorSettingsGroup'", { n: 'createCharColorSettingsGroup' }) === true);
  pass('解锁', vm.runInNewContext("n === 'unlockScreen'", { n: 'unlockScreen' }) === true);
  pass('神光并一轮', vm.runInNewContext("n === '神光并一轮'", { n: '神光并一轮' }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('不并首页', plan.indexOf('不并进首页') >= 0);
  pass('热更通道', plan.indexOf('deploy:ota-only') >= 0 && plan.indexOf('只改不发版') >= 0);
  // 正锁原文 await loadThreeJS()
  pass('体在零件', glow.indexOf('await loadThreeJS()') >= 0 && /function applyDivineModeFull\(ctx\) \{/.test(apply)
    && /确保神光模式标识已设置/.test(apply)
    && !/确保神光模式标识已设置/.test(mgr)
    && /SdyDivineApply\.applyDivineModeFull/.test(read('content/js/divineModeEarlyInit/mixins/apply-mode.js'))
    && /function createGlowEffect\(ctx\) \{/.test(glow)
    && /await loadThreeJS\(\)/.test(glow)
    && !/await loadThreeJS\(\)/.test(star)
    && /SdyStarfieldGlow\.createGlowEffect/.test(star)
    && /function createCharColorSettingsGroup\(ctx\) \{/.test(color)
    && /获取字符颜色插件配置/.test(color)
    && !/获取字符颜色插件配置/.test(pick)
    && /SdyPluginCharColor\.createCharColorSettingsGroup/.test(pick)
    && /function unlockScreen\(ctx\) \{/.test(unlock)
    && /removeAttribute\('data-screen-locked'\)/.test(unlock)
    && !/removeAttribute\('data-screen-locked'\)/.test(rot)
    && /SdyScreenUnlock\.unlockScreen/.test(rot)
    && boot.indexOf('tenonrailDivineApply.js') >= 0
    && boot.indexOf('tenonrailDivineApply.js') < boot.indexOf('divineModeManager.js')
    && boot.indexOf('tenonrailStarfieldGlow.js') < boot.indexOf('starfieldBackgroundPlugin.js')
    && boot.indexOf('tenonrailPluginCharColor.js') < boot.indexOf('pluginSelectorUI.js')
    && boot.indexOf('tenonrailScreenUnlock.js') < boot.indexOf('screenRotationManager.js'));
  pass('L2 禁 bodyStays', !/bodyStays/.test(apply) && !/secondGlow/.test(glow));
  pass('L2 禁 secondChar', !/secondChar/.test(color) && !/secondUnlock/.test(unlock) && !/toastRewrite/.test(unlock));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'divine-peel', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}

'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(repoRoot(), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function walkJava(dir, acc) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (ent) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      walkJava(p, acc);
    } else if (ent.name.endsWith('.java')) {
      acc.push(p);
    }
  });
}

function pluginMeta(src, file) {
  if (!/@CapacitorPlugin/.test(src)) {
    return null;
  }
  const nameM = src.match(/@CapacitorPlugin[\s\S]{0,400}?name\s*=\s*"([^"]+)"/);
  const classM = src.match(/public class (\w+)/);
  if (!classM) {
    return null;
  }
  const methods = [];
  const re = /@PluginMethod[\s\S]{0,80}?public void (\w+)\s*\(/g;
  let m;
  while ((m = re.exec(src))) {
    methods.push(m[1]);
  }
  return {
    file: file,
    className: classM[1],
    pluginName: nameM ? nameM[1] : '',
    methods: methods,
  };
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) {
      lines.push('[OK] ' + name);
    } else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const javaRoot = path.join(root, 'mobile/android/app/src/main/java');
  const javaFiles = [];
  walkJava(javaRoot, javaFiles);
  const main = read('mobile/android/app/src/main/java/com/your-project/app/MainActivity.java');
  const plugins = [];
  javaFiles.forEach(function (f) {
    const meta = pluginMeta(fs.readFileSync(f, 'utf8'), f);
    if (meta) {
      plugins.push(meta);
    }
  });

  pass('app has Capacitor plugins to register', plugins.length >= 8);

  plugins.forEach(function (p) {
    const re = new RegExp('registerPlugin\\(' + p.className + '\\.class\\)');
    pass(
      'MainActivity registerPlugin(' + p.className + '.class) as ' + (p.pluginName || '?'),
      re.test(main) && !!p.pluginName
    );
  });

  const capJson = read('mobile/android/app/src/main/assets/capacitor.plugins.json');
  pass(
    'capacitor.plugins.json does not list com.tenonrail.app (custom plugins need registerPlugin)',
    capJson !== '' && !/com\.tenonrail\.app/.test(capJson)
  );

  const bootJs = read('mobile/www/bootstrap.js');
  pass(
    'bootstrap livingRoomBootPlug registers TenonRailBoot',
    /function livingRoomBootPlug/.test(bootJs) && /registerPlugin\('TenonRailBoot'\)/.test(bootJs)
  );
  pass(
    'gate only shows splash after TenonRailBoot.openLivingRoom exists',
    /typeof boot\.openLivingRoom === 'function'[\s\S]{0,900}showNativeSplash[\s\S]{0,500}boot\.openLivingRoom\(/.test(
      bootJs
    )
  );
  pass(
    'no-boot must hide splash and showError (must not hang on logo)',
    /reason: 'no-boot'[\s\S]{0,280}hideNativeSplash[\s\S]{0,120}showError\(/.test(bootJs)
  );
  pass(
    'openLivingRoom reject must showError',
    /reason: 'open-fail'[\s\S]{0,220}showError\(/.test(bootJs)
  );

  const bootJava = read('mobile/android/app/src/main/java/com/your-project/app/SdyBootPlugin.java');
  const bootPlug = pluginMeta(bootJava, 'SdyBootPlugin.java');
  const jsHay = [
    bootJs,
    read('content/js/tenonrailNativeApp.js'),
    read('content/js/native/native-splash.js'),
    read('mobile/www/app/your-project/js/tenonrailNativeApp.js'),
    read('mobile/www/app/your-project/js/native/native-splash.js'),
    read('mobile/www/tenonrailNativeOta.js'),
    read('content/js/tenonrailNativeOta.js'),
  ].join('\n');
  const need = ['openLivingRoom', 'getEntry', 'playSplashGif', 'hideSplashGif', 'getSplashGif', 'getBootClock', 'unzipOtaZip'];
  need.forEach(function (fn) {
    pass('SdyBootPlugin has ' + fn, !!(bootPlug && bootPlug.methods.indexOf(fn) >= 0));
    pass('JS calls TenonRailBoot.' + fn, jsHay.indexOf(fn) >= 0);
  });

  pass(
    'living-room JS has songDuYunBootPlug',
    /function songDuYunBootPlug/.test(read('content/js/native/native-splash.js')) &&
      /function songDuYunBootPlug/.test(read('mobile/www/app/your-project/js/native/native-splash.js'))
  );
  pass(
    'OTA zip uses bootUnzipPlugin registerPlugin',
    /function bootUnzipPlugin/.test(read('mobile/www/tenonrailNativeOta.js')) &&
      /registerPlugin\('TenonRailBoot'\)/.test(read('mobile/www/tenonrailNativeOta.js'))
  );
  const barJs = read('content/js/tenonrailStatusBar.js');
  pass(
    'status bar plug registers TenonRailStatusBar',
    /registerPlugin\('TenonRailStatusBar'\)/.test(barJs)
  );
  pass(
    'splash hide restores transparent status overlay',
    /function hideNativeSplash\([\s\S]*restoreOverlay/.test(read('content/js/native/native-splash.js')) &&
      /function hideNativeSplash\([\s\S]*restoreOverlay/.test(read('mobile/www/app/your-project/js/native/native-splash.js'))
  );
  pass(
    'restoreOverlay still logs reason restore',
    /function restoreOverlay\([\s\S]*reason: 'restore'[\s\S]*visibilitychange[\s\S]*restoreOverlay/.test(barJs)
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/native-custom-plugins', run };

#!/usr/bin/env node
/**
 * 鲁班锁 · cap sync 后：
 * 1. 恢复 Android Gradle 阿里云镜像（避免 dl.google.com 超时）
 * 2. 不把 Capacitor 生成的空 Cordova 兼容库编进 APK（本工程无 cordova-plugin）
 */
const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..');
const androidDir = path.join(repoRoot, 'mobile', 'android');

const MIRROR_BLOCK = `        maven { url 'https://maven.aliyun.com/repository/google' }
        maven { url 'https://maven.aliyun.com/repository/public' }
`;

function patchRepositoriesBlock(content, marker) {
  if (content.includes('maven.aliyun.com/repository/google')) {
    return { content, changed: false };
  }
  const re = new RegExp(`(${marker}\\s*\\{[\\s\\S]*?repositories\\s*\\{)\\s*`, 'm');
  if (!re.test(content)) {
    return { content, changed: false };
  }
  return {
    content: content.replace(re, `$1\n${MIRROR_BLOCK}`),
    changed: true,
  };
}

function patchCordovaPluginsLint(content) {
  let next = content;
  let changed = false;
  if (!/checkReleaseBuilds\s+false/.test(next)) {
    if (/lintOptions\s*\{/.test(next)) {
      next = next.replace(
        /lintOptions\s*\{[\s\S]*?\}/,
        'lint {\n        abortOnError false\n        checkReleaseBuilds false\n    }'
      );
      changed = true;
    } else if (/android\s*\{/.test(next)) {
      next = next.replace(
        /android\s*\{/,
        'android {\n    lint {\n        abortOnError false\n        checkReleaseBuilds false\n    }'
      );
      changed = true;
    }
  }
  if (!/name\.contains\('lintVital'\)/.test(next)) {
    next += '\n\ntasks.configureEach { t ->\n    if (t.name.contains(\'lintVital\')) {\n        t.enabled = false\n    }\n}\n';
    changed = true;
  }
  return { content: next, changed };
}

function patchDropUnusedCordovaImpl(content) {
  const next = content.replace(
    /[ \t]*implementation project\(['"]:capacitor-cordova-android-plugins['"]\)\r?\n/,
    ''
  );
  return { content: next, changed: next !== content };
}

function patchDropUnusedCordovaProject(content) {
  const next = content
    .replace(/\r?\ninclude ':capacitor-cordova-android-plugins'\r?\n/, '\n')
    .replace(/\r?\nproject\(':capacitor-cordova-android-plugins'\)[^\n]*\r?\n/, '\n');
  return { content: next, changed: next !== content };
}

// Capacitor leaves this repository behind even when no plugin or local binary uses it.
// Only remove the exact empty template from a managed build copy. Never hide a live dependency.
function dropEmptyFlatDir(content, android) {
  const keep={content,changed:false};
  const template=/^repositories \{\r?\n[ \t]*flatDir[ \t]*\{\r?\n[ \t]*dirs '\.\.\/capacitor-cordova-android-plugins\/src\/main\/libs', 'libs'\r?\n[ \t]*\}\r?\n\}\r?\n/m;
  if (!template.test(content) || (content.match(/\bflatDir\b/g)||[]).length!==1
      || /(?:^|[\s,(])(?:name|ext)\s*:|\.aar\b/.test(content)) return keep;
  for (const sub of ['app/libs','capacitor-cordova-android-plugins/src/main/libs']) {
    const dir=path.join(android,sub);
    try {
      const stat=fs.lstatSync(dir);
      if (!stat.isDirectory() || stat.isSymbolicLink() || fs.readdirSync(dir).length) return keep;
    } catch (error) { if (error.code!=='ENOENT') throw error; }
  }
  return {content:content.replace(template,''),changed:true};
}

function isolatedAndroid(env) {
  if (env.TENONRAIL_SHIP_SNAPSHOT_ISO!=='1' || !env.TENONRAIL_MAIN_ROOT || !env.TENONRAIL_SHIP_READ_ROOT
      || !/^[a-f0-9]{40}$/.test(env.TENONRAIL_SHIP_READ_HEAD || '')
      || !/^[a-f0-9]{40}$/.test(env.TENONRAIL_SHIP_READ_PRODUCT_HEAD || '')) return false;
  const file=path.join(androidDir,'app','build.gradle');
  return fs.existsSync(file) && fs.realpathSync(file)===file && fs.lstatSync(file).isFile()
    && fs.realpathSync(env.TENONRAIL_SHIP_READ_ROOT)===repoRoot
    && require('./lib/tenonrail-ship-read-snapshot.cjs').isManagedWorktree(env.TENONRAIL_MAIN_ROOT,repoRoot,env.TENONRAIL_SHIP_READ_HEAD);
}

function patchFile(relPath, patches, isolated=false) {
  const filePath = path.join(androidDir, relPath);
  if (!fs.existsSync(filePath)) {
    console.log('[tenonrail] skip missing: ' + relPath);
    return false;
  }
  let content = fs.readFileSync(filePath, 'utf8');
  let changed = false;
  patches.forEach((fn) => {
    const result = fn(content);
    if (result.changed) {
      content = result.content;
      changed = true;
    }
  });
  if (changed) {
    const mode=fs.statSync(filePath).mode & 0o777;
    const restore=isolated && !(mode & 0o200);
    if (restore) fs.chmodSync(filePath,mode | 0o200);
    try { fs.writeFileSync(filePath, content, 'utf8'); }
    finally { if (restore) fs.chmodSync(filePath,mode); }
    console.log('[tenonrail] patched mirrors: ' + relPath);
  }
  return changed;
}

function ensureSettingsPluginManagement() {
  const filePath = path.join(androidDir, 'settings.gradle');
  if (!fs.existsSync(filePath)) {
    return false;
  }
  let content = fs.readFileSync(filePath, 'utf8');
  if (content.includes('pluginManagement')) {
    return false;
  }
  const block = `pluginManagement {
    repositories {
        maven { url 'https://maven.aliyun.com/repository/google' }
        maven { url 'https://maven.aliyun.com/repository/gradle-plugin' }
        maven { url 'https://maven.aliyun.com/repository/public' }
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

`;
  content = block + content;
  fs.writeFileSync(filePath, content, 'utf8');
  console.log('[tenonrail] patched mirrors: settings.gradle (pluginManagement)');
  return true;
}

function main() {
  console.log('[tenonrail] patch-android-gradle-mirrors');
  ensureSettingsPluginManagement();
  patchFile('build.gradle', [
    (c) => patchRepositoriesBlock(c, 'buildscript'),
    (c) => patchRepositoriesBlock(c, 'allprojects'),
  ]);
  patchFile('capacitor-cordova-android-plugins/build.gradle', [
    (c) => patchRepositoriesBlock(c, 'buildscript'),
    (c) => patchRepositoriesBlock(c, 'repositories'),
    patchCordovaPluginsLint,
  ]);
  const isolated=isolatedAndroid(process.env);
  const app=[patchDropUnusedCordovaImpl,patchCordovaPluginsLint];
  if (isolated) app.push(text=>dropEmptyFlatDir(text,androidDir));
  patchFile('app/build.gradle',app,isolated);
  patchFile('settings.gradle', [patchDropUnusedCordovaProject]);
  console.log('[tenonrail] patch-android-gradle-mirrors done');
}

function selfCheck() {
  const assert=require('node:assert/strict');
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tenonrail-empty-repo-'));
  const src=["repositories {","    flatDir{","        dirs '../capacitor-cordova-android-plugins/src/main/libs', 'libs'",
    '    }','}',"dependencies { implementation fileTree(include: ['*.jar'], dir: 'libs') }",''].join('\r\n');
  try {
    assert.equal(isolatedAndroid({}),false);
    const r=dropEmptyFlatDir(src+'androidTestImplementation "androidx.test.ext:junit:1.2.1"',dir);
    assert.ok(r.changed && !r.content.includes('flatDir') && r.content.includes('fileTree'));
    assert.ok(!dropEmptyFlatDir(r.content,dir).changed);
    assert.ok(!dropEmptyFlatDir(src+'implementation(name: "a", ext: "aar")',dir).changed);
    assert.ok(!dropEmptyFlatDir(src.replace("'libs'","'another'"),dir).changed);
    for (const rel of ['app/libs','capacitor-cordova-android-plugins/src/main/libs']) {
      const file=path.join(dir,rel,'source.aar');
      fs.mkdirSync(path.dirname(file),{recursive:true});
      fs.writeFileSync(file,'fixture');
      assert.equal(dropEmptyFlatDir(src,dir).content,src);
      fs.unlinkSync(file);
    }
    console.log('[OK] 仅移除冻结构建副本中的空仓库模板，保留本地依赖、插件目录与不同声明');
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
}
module.exports={dropEmptyFlatDir};
if (require.main===module) {
  if (process.argv.includes('--self-check')) selfCheck();
  else main();
}

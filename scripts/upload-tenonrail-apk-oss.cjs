#!/usr/bin/env node
'use strict';
// 公开版只负责登记、选择和核验接口。离线打包不加载项目上传器。
const path = require('node:path');
const fs = require('node:fs');
const ROOT = path.resolve(__dirname, '..');

function resolveAdapter(name, root = ROOT) {
  if (typeof name !== 'string' || !/^[a-z][a-z0-9-]{0,47}$/.test(name))
    throw Error('未登记有效的 release.apkAdapter，不能访问项目发布存储');
  const dir = path.join(root, 'adapters');
  const src = path.join(dir, 'apk-' + name + '.cjs');
  if (!fs.existsSync(src) || !fs.lstatSync(src).isFile()
      || path.relative(fs.realpathSync(root), fs.realpathSync(src)) !== path.join('adapters',path.basename(src))) {
    throw Error('未安装登记的 APK 发布适配器 adapters/' + path.basename(src));
  }
  return src;
}
function adapter() {
  const name = require('./lib/tenonrail-project-config.cjs').opt(undefined,'release.apkAdapter');
  return require(resolveAdapter(name));
}
function call(provider, group, method, args) {
  const obj=provider?.[group];
  if (!obj || !Object.hasOwn(obj,method) || typeof obj[method]!=='function')
    throw Error('项目发布适配器缺少 '+group+'.'+method);
  return obj[method](...args);
}
function service(group, names, provider=adapter) {
  const result={};
  for (const name of names) result[name]=(...args)=>call(provider(),group,name,args);
  return result;
}
const oss=service('oss',[
  'loadOssCfg','putFile','prepareUploadIdentity','inspectUploadIdentity','recoverMissingSiteApks',
  'headOssApk','readApkBytes','readOssApkBytes','platformSiteApk','compatApkUrl','brandApkUrl'
]);
// 纯函数供离线清单与显式传入配置的读回校验使用，不解析本机环境。
function publicUrl(cfg,key) {
  if (!cfg?.bucket || !cfg.endpoint) throw Error('OSS 公开地址缺 bucket 或 endpoint');
  return 'https://'+cfg.bucket+'.'+cfg.endpoint+'/'+key.split('/').map(encodeURIComponent).join('/');
}
function selfCheck() {
  const assert=require('node:assert/strict');
  assert.throws(()=>resolveAdapter(),/未登记/);
  assert.throws(()=>resolveAdapter('../test'),/未登记/);
  let count=0;
  const local=service('oss',['putFile','readApkBytes'],()=>({oss:{putFile(...args){count++;return args;}}}));
  const params=['cfg','key','file','type',{size:1}];
  assert.deepEqual(local.putFile(...params),params);
  assert.throws(()=>local.readApkBytes(),/缺少/);
  assert.equal(count,1);
  const links=service('oss',['brandApkUrl','compatApkUrl'],()=>({oss:{
    brandApkUrl:()=> 'https://brand.invalid/demo.apk',
    compatApkUrl:base => base + '/compat.apk'
  }}));
  assert.equal(links.brandApkUrl('https://demo.invalid'), 'https://brand.invalid/demo.apk');
  assert.equal(links.compatApkUrl('https://demo.invalid'), 'https://demo.invalid/compat.apk');
  assert.equal(publicUrl({bucket:'demo',endpoint:'example.invalid'},'a b/x'),'https://demo.example.invalid/a%20b/x');
  console.log('[OK] 项目发布存储按需解析，未登记、越界与缺方法均拒绝，离线调用透传完整身份');
}
const siteScript='scripts/upload-tenonrail-apk-ftp.cjs';
const methods=service('site',['publishChineseAlias','compatCopyCommand','siteApkCopyCommand',
  'bplusPublishCommand','publishBplus','restoreFrozenApk','publishStagedApk','restoreRetainedSiteApk','restoreRetainedSiteRelease']);

function verifyRestore(frozen,grant,scope) {
  require('./lib/tenonrail-deploy-entry-guard.cjs').requireArtifact(siteScript,frozen,{...process.env,...grant},scope);
}
async function restoreRetainedSiteApk(frozen,request,key,grant) {
  const target=request.targets.find(t=>t.key===key);
  verifyRestore(frozen,grant,[key,String(request.code),target?.sha256 || '']);
  return methods.restoreRetainedSiteApk(frozen,request,key);
}
async function restoreRetainedSiteRelease(frozen,request,previous,grant,checkBaseline) {
  const current=request.targets.find(t=>t.key==='site:official');
  verifyRestore(frozen,grant,['site:release',String(request.code),current?.sha256 || '',previous.get('site:official')?.sha256 || '']);
  return methods.restoreRetainedSiteRelease(frozen,request,previous,checkBaseline);
}
const site={...methods,restoreRetainedSiteApk,restoreRetainedSiteRelease};
module.exports={...oss,publicUrl,gmtNow:()=>new Date().toUTCString(),site,runUpload};
async function runUpload(kind,argv) {
  if (argv.length===1 && argv[0]==='--self-check') return selfCheck();
  if (!argv.length || argv[0]==='--help') {
    console.log('由发布编排器调用。项目登记 release.apkAdapter，使用 adapters/apk-<名称>.cjs。');
    return;
  }
  if (!['oss','site'].includes(kind) || argv.length!==1 || argv[0]!=='--apk=dist/app-release.apk')
    throw Error('需要编排器点名本轮 APK');
  const script=kind==='oss'?'scripts/upload-tenonrail-apk-oss.cjs':'scripts/upload-tenonrail-apk-ftp.cjs';
  require('./lib/tenonrail-deploy-entry-guard.cjs').requireArtifact(script,ROOT);
  const result=await call(adapter(),kind,'upload',[ROOT,argv]);
  if (result?.ok!==true) throw Error('项目上传未返回成功回执');
}
if (require.main===module) runUpload('oss',process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});

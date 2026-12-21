'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 下载走 OSS（D）：页面/App 都取 apk_url_oss；另存名带版本；商店包有 OSS 键。
 * 防：!/apkUrl: 'https:\/\/songduke\.com\/tenonrail\/tenonrail\.apk'/（App 不许写死站点）
 * 防：!/apk_url_oss\) btn\.href/（页面不许只在取回后才换源）
 * 防：!/method: 'HEAD'/（镜像腿探测不许改成 HEAD 凑绿——签名按方法，HEAD 必 403）
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function verifyVersionChannels() {
  const os = require('node:os');
  const {spawnSync} = require('node:child_process');
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(),'tenonrail-apk-channel-'));
  const root = repoRoot();
  const stable = path.join(fixture,'app/mobile/native-stable');
  const sharedPhp = '<PHP_HOME>/php.exe';
  const php = process.env.TENONRAIL_PHP || (process.platform === 'win32' && fs.existsSync(sharedPhp) ? sharedPhp : 'php');
  const installed = new Set(['includes/tenonrail_session.php','includes/tenonrail_api_cors.php']);
  function copyPhp(file) {
    if (installed.has(file)) return;
    installed.add(file);
    const source = fs.readFileSync(path.join(baseFor(root, file), file),'utf8');
    const dest = path.join(fixture,file);
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,source);
    for (const include of source.matchAll(/require_once\s+__DIR__\s*\.\s*'\/([a-z_/-]+\.php)'/gi)) {
      copyPhp(path.posix.join(path.posix.dirname(file),include[1]));
    }
  }
  try {
    fs.mkdirSync(stable,{recursive:true});
    copyPhp('version_tenonrail.php');
    fs.writeFileSync(path.join(fixture,'includes/tenonrail_session.php'),'<?php function tenonrail_session_start() { $_SESSION = []; }');
    fs.writeFileSync(path.join(fixture,'includes/tenonrail_api_cors.php'),'<?php function tenonrail_api_send_cors_preflight() {} function tenonrail_api_send_cors_headers() {}');
    const latestCode = Number(/'version_code'\s*=>\s*(\d+)/.exec(read('includes/tenonrail_app_version.php'))?.[1]);
    if (!Number.isSafeInteger(latestCode) || latestCode < 2) throw Error('当前壳号不可取');
    const stableCode = latestCode - 1;
    const endpoint = path.join(fixture,'call.php');
    fs.writeFileSync(endpoint,[
      '<?php',
      'if ($argv[1] === "latest") {',
      '  $_SERVER["HTTP_X_TENONRAIL_CHANNEL"] = "latest";',
      '  $_SERVER["HTTP_X_TENONRAIL_APK_CODE"] = $argv[2];',
      '}',
      'require __DIR__ . "/version_tenonrail.php";',
    ].join('\n'));
    function get(code,channel,configured=true) {
      fs.writeFileSync(path.join(stable,'channel.json'),JSON.stringify({version_code:code,version_name:'2.0.0',ota_revision:'1796136204'}));
      const proc = spawnSync(php,[endpoint,channel,String(latestCode)],{cwd:fixture,encoding:'utf8',timeout:15000,
        env:{...process.env,OSS_ACCESS_KEY_ID:configured?'fixture-id':'',OSS_ACCESS_KEY_SECRET:configured?'fixture-signature':'',
          OSS_APK_PUBLIC_ENDPOINT:'oss.example.com',OSS_BUCKET:'fixture'}});
      if (proc.status !== 0) throw Error('版本接口夹具执行失败：'+(proc.error || proc.stderr || proc.status));
      return JSON.parse(proc.stdout);
    }
    const published = get(stableCode,'stable');
    const beta = get(stableCode,'latest');
    const missing = get(stableCode,'stable',false);
    const same = get(latestCode,'stable',false);
    const key = link=>link?new URL(link).pathname:'';
    const vendors = ['tencent','oppo','vivo','honor','huawei','xiaomi'];
    const channelOwns = (row,code)=>row.version_code===code && key(row.apk_url_oss)==='/apk/tenonrail-'+code+'.apk'
      && key(row.apk_store_url_oss)==='/apk/tenonrail-tencent-'+code+'.apk'
      && vendors.every(name=>key(row.apk_vendors_oss?.[name])==='/apk/tenonrail-'+name+'-'+code+'.apk');
    return {
      channels: published.release_channel==='stable' && beta.release_channel==='latest'
        && channelOwns(published,stableCode) && channelOwns(beta,latestCode),
      noCrossFallback: !published.apk_url && !published.apk_store_url && !Object.keys(published.apk_vendors_ftp).length
        && !missing.apk_url && !missing.apk_url_oss && !missing.apk_store_url && !missing.apk_store_url_oss
        && !Object.keys(missing.apk_vendors_ftp).length && same.apk_url.endsWith('?v='+latestCode)
        && same.apk_vendors_ftp.oppo.endsWith('?v='+latestCode),
    };
  } finally {
    fs.rmSync(fixture,{recursive:true,force:true});
  }
}

function verifyDownloadPage(page) {
  const vm = require('node:vm');
  const script = /<script>\s*([\s\S]*?)\s*<\/script>/.exec(page)?.[1];
  const buttons = [...page.matchAll(/<a[^>]*data-tenonrail-apk="([^"]+)"[^>]*>/g)];
  if (!script || buttons.length !== 7 || buttons.some(match=>/\shref=/.test(match[0]) || !match[0].includes('aria-disabled="true"'))) return false;
  function render(info) {
    const elements = buttons.map(match=>{
      const attrs = new Map([['data-tenonrail-apk',match[1]],['aria-disabled','true']]);
      return {attrs,actions:{},style:{},getAttribute:name=>attrs.get(name),setAttribute:(name,value)=>attrs.set(name,value),
        removeAttribute:name=>attrs.delete(name),addEventListener(name,action){this.actions[name]=action;}};
    });
    const [official] = elements;
    const metadata = {};
    const open = {style:{},addEventListener(_name,action){this.click=action;}};
    const nodes = {'btn-apk':official,'ver-meta':metadata,'btn-open-app':open};
    const document = {getElementById:id=>nodes[id]||null,querySelectorAll:()=>elements,addEventListener(){}};
    const location = {search:'',href:'https://fixture.invalid/download/'};
    const calls = [];
    const context = vm.createContext({info,document,location,window:{location},navigator:{userAgent:'Android'},calls,setTimeout(){}},
      {microtaskMode:'afterEvaluate'});
    vm.runInContext('const fetch = url => { calls.push(url); return Promise.resolve({json:()=>Promise.resolve(info)}); };\n'+script,context);
    return {official,elements,open,location,calls};
  }
  const official = 'https://fixture.invalid/apk/official.apk';
  const vendor = 'https://fixture.invalid/apk/oppo.apk';
  const signed = render({success:true,apk_url_oss:official,apk_url:'https://fixture.invalid/alias.apk',apk_vendors_oss:{oppo:vendor}});
  const unavailable = render({success:true,apk_url:'',apk_url_oss:''});
  unavailable.official.actions.click({preventDefault(){}});
  unavailable.open.click({preventDefault(){}});
  return signed.official.attrs.get('href')===official && !signed.official.attrs.has('aria-disabled')
    && signed.elements.find(el=>el.attrs.get('data-tenonrail-apk')==='oppo')?.attrs.get('href')===vendor
    && unavailable.elements.every(el=>!el.attrs.has('href') && el.attrs.has('aria-disabled'))
    && unavailable.calls.length===1 && !unavailable.location.href.includes('browser_fallback_url');
}

const OPENED = true;
/* 本刀字段：apk_store_*（apk_store_filename / apk_store_url / apk_store_url_oss）；函数：toPublicApkUrl */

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

  const page = read('download/index.html');
  const profileJs = read('content/js/tenonrailContentProfile.js');
  const profileHtml = read('content/partials/profile-overlays/works.php');
  const app = read('content/js/native/native-apk.js');
  const gate = read('content/js/tenonrailApkGate.js');
  const ver = read('includes/tenonrail_app_version.php');
  const up = read('scripts/upload-tenonrail-apk-oss.cjs');
  const ota = read('mobile/www/tenonrailNativeOta.js');
  const pack = read('scripts/ota-oss-pack.cjs');
  const selfSrc = read('regression/local/apk-oss-download.cjs');

  if (!OPENED) {
    pass('D 错走法仍在：App 写死站点', /apkUrl: 'https:\/\/songduke\.com\/tenonrail\/tenonrail\.apk'/.test(app));
    pass('D 错走法仍在：完整版签名不带另存名', /ossBuildSignedUrl\(tenonrail_apk_oss_key\(\$code\), 31536000, null\)/.test(ver));
    pass('D 错走法仍在：商店包无 OSS 键', up.indexOf('tenonrail-store-') < 0);
  } else {
    pass('D 页面：按钮初始禁用，返回后使用本通道地址，缺地址保持禁用', verifyDownloadPage(page));
    pass('D App：优先 apk_url_oss', /apk_url_oss/.test(gate) && /apkUrl/.test(app));
    pass('D 闸：App 内取址优先 apk_url_oss', /apk_url_oss/.test(gate));
    /* 2026-11-14：签名函数新增第 5 参 apkHost（APK 走 CNAME 域名），尾部不再固定为 ')'。
       仍要求「第二个参数 31536000、第三个参数 $ver['apk_filename']」——下载文件名这条约束不变。 */
    pass('D 完整版签名带版本名', /ossBuildSignedUrl\(tenonrail_apk_oss_key\(\$code\), 31536000, \$ver\['apk_filename'\]/.test(ver));
    pass('D 商店包字段与 OSS 键', /apk_store_filename/.test(ver) && /tenonrail_apk_oss_key\(\$code, 'store'\)/.test(ver));
    pass('防：App 不许写死商店站点', !/apkStoreUrl: 'https:\/\/songduke\.com\/tenonrail\/tenonrail-store\.apk'/.test(app));
    pass('防：商店包不许落站点直链', !/apk_store_url'\]\s*=\s*'https:\/\//.test(ver));
    pass('D 上传脚本含商店键', up.indexOf('tenonrail-store-') >= 0);
    /* 2026-11-19 刀 E（拍板 6）：旧「商店免费版」死钮已删，这条锁从「商店钮先禁用再取 OSS」
       翻成「七颗钮各自指向自己的包、死钮不许回来」。store 的 OSS 字段仍由版本接口给出，
       由上一行锁着，不在这条里。 */
    pass('D 下载浮层：七颗钮各自指向自己的包（旧商店死钮已删）',
      !/profile-download-store/.test(profileHtml)
      && (profileHtml.match(/data-tenonrail-apk="/g) || []).length === 7
      && !/tenonrail-store\.apk/.test(profileHtml));
    const versionProof = verifyVersionChannels();
    pass('D 版本接口：正式与内测各返回本轨官方、六厂商和兼容地址', versionProof.channels);
    pass('D 无固定地址时正式分轨保持禁用，同壳回退仍可用', versionProof.noCrossFallback);
  }

  /* 镜像腿读数（OSS-MIRROR-READABLE 归因刀钉形，两态同判据，不改任何既有断言） */
  pass('M 镜像腿：清单有 oss 字段时 OSS 排在站点前', /if \(\s*oss && oss !== site\s*\) \{/.test(ota));
  pass('M 探测腿：GET 加 Range  bytes=0-0（不是 HEAD）', /method: 'GET'/.test(ota) && /Range: 'bytes=0-0'/.test(ota));
  pass('M 逐文件腿拿不到签名（403 根因）', !/OSSAccessKeyId|Signature=|Expires=/.test(ota));
  pass('M 写方跳过分支在位：OSS 放失败只留站点腿', /OTA OSS skipped; site bundle_base stays/.test(pack));
  pass('L2 禁 把探测改成 HEAD 凑绿', !/method: 'HEAD'/.test(ota));
  pass('M 自读面：本件钉形断言在盘（174 要的取数面）', selfSrc.indexOf('M 镜像腿') >= 0 && selfSrc.indexOf("read('mobile/www/tenonrailNativeOta.js')") >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/apk-oss-download', run };

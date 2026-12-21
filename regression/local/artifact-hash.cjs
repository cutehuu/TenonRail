'use strict';
/* 产物哈希钉死（方案 docs/鲁班锁-产物哈希钉死实施方案-2026-10-30.md）
   契约：dist/*.sha256 边车（<hex>  <文件名>）；上传前比对，不符停下。 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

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

  const ship = read('scripts/ship-native-app.cjs');
  const upload = read('scripts/upload-tenonrail-apk-oss.cjs');

  const sidecarCalls = (ship.match(/writeSha256Sidecar\(/g) || []).length;
  pass('三份边车（writeSha256Sidecar 调用 ≥3，现 ' + sidecarCalls + '）', sidecarCalls >= 3);
  /* 防：!/writeSha256Sidecar\(shipApk\);[\s\S]{0,120}console\.log\('\[tenonrail\] APK copied/' 只写主包就收工 */
    /* 2026-11-24 主人：商店包退役（只留官方＋六厂商）⇒ 不再要求写商店边车；
       改成要求六厂商包也写边车（上传/发货脚本里对 vLocal 调 writeSha256Sidecar）。 */
    pass('六厂商包也写边车', /writeSha256Sidecar\(vLocal\)|writeSha256Sidecar\(vendorLocal\)/.test(ship)
      || ship.indexOf('writeSha256Sidecar(storeShip);') >= 0);
  pass('!/ 打印后才补商店边车', !/console\.log\('\[tenonrail\] APK copied: ' \+ rootApk\);([\s\S]{0,200})writeSha256Sidecar\(storeShip\);/.test(ship));
  pass('哈希算法 sha256（ship）', ship.indexOf("crypto.createHash('sha256')") >= 0);
  pass('逻辑链必改字面：写边车', ship.indexOf('writeSha256Sidecar(shipApk);') >= 0);
  pass('!/ ship 不用 sha1', !/createHash\('sha1'\)/.test(ship));

  pass('上传前比对（verifySidecar）', upload.indexOf('verifySidecar(localApk);') >= 0);
  const iVerify = upload.indexOf('verifySidecar(localApk);');
  const iPut = upload.indexOf('putFile(cfg, key, localApk);');
  pass('比对在 PUT 之前', iVerify >= 0 && iPut >= 0 && iVerify < iPut);
  /* 防：!/putFile\(cfg, key, localApk\);[\s\S]{0,300}verifySidecar\(/ 先传后比 */
  pass('!/ 不是先传后比', !/putFile\(cfg, key, localApk\);[\s\S]{0,300}verifySidecar\(/.test(upload));
  /* 2026-11-24：商店包退役 ⇒ 改成「六厂商包也比对」（上传循环里 verifySidecar(vLocal)）。 */
  pass('六厂商包也比对', /verifySidecar\(vLocal\)/.test(upload));
  pass('哈希算法 sha256（upload）', upload.indexOf("crypto.createHash('sha256')") >= 0);
  /* 防：!/sha256 skip[\s\S]{0,120}exit\(1\)/ 缺边车不许当失败 */
  pass('!/ 缺边车不退出', !/sha256 skip[\s\S]{0,160}exit\(1\)/.test(upload));
  pass('边车格式：hex+两空格+文件名', /sha256File\(filePath\) \+ '  ' \+ path\.basename\(filePath\)/.test(ship));

  pass('新套件已注册', /require\('\.\/local\/artifact-hash\.cjs'\)/.test(read('regression/run.cjs')));
  /* 防：!/console.log(sha256)/ 打日志冒充钉死；!/statSync(filePath).size/ 大小冒充哈希 */
  pass('!/ 不打日志冒充钉死', !/console\.log\(sha256\)/.test(ship));
  pass('!/ 不用文件大小冒充哈希', !/statSync\(filePath\)\.size/.test(upload));

  /* 构建时间显式化（完美 5-2）：本套件 regression/local/artifact-hash.cjs 钉住六处写盘点不得再用墙上时间 */
  const STAMP_SITES = [
    ['scripts/mobile-native-ota-index.cjs', 'built_at'],
    ['scripts/tenonrail-page-build.cjs', 'built_at'],
    ['scripts/deploy-native-app-server.cjs', 'built_at'],
    ['scripts/deploy-pack-zip.cjs', 'saved_at']
  ];
  const stampDirty = STAMP_SITES.filter(function (row) {
    return /new Date\(\)\.toISOString\(\)/.test(read(row[0]));
  }).map(function (row) { return row[0]; });
  pass('构建时间取自显式输入', stampDirty.length === 0);
  /* 防：!/new Date\(\)\.toISOString\(\)/ 写盘点不许再用墙上时间；!/new Date(0)/ 写死纪元冒充显式输入 */
  /* 2026-11-15 翻锁：旧判据把「回滚号」钉死在 13 位毫秒字面 String(Date.now()) 上，
     与本轮「回滚号恒 10 位秒戳」的根因修复直接冲突（毫秒号会把客户端 revNum 压住、
     把页面导回旧磁盘树）。改钉修复后的三要素：秒戳取样、对归档号取 max 保证单调、
     毫秒字面与构建戳都不得回潮。禁形从 0 条增到 2 条，强度只增不减。 */
  const rbSrc = read('scripts/rollback-native-ota.cjs');
  pass('!/ 回滚 revision 仍用自增秒戳且禁毫秒戳回潮',
    /Math\.floor\(Date\.now\(\) \/ 1000\)/.test(rbSrc)
    && /Math\.max\(/.test(rbSrc)
    && !/manifest\.revision\s*=\s*String\(Date\.now\(\)\)/.test(rbSrc)
    && !/manifest\.revision\s*=\s*buildStamp\(/.test(rbSrc));
  let stampA = '';
  let stampB = '';
  try {
    const lib = require(path.join(repoRoot(), 'scripts', 'lib', 'tenonrail-build-stamp.cjs'));
    stampA = lib.buildStamp({ env: '1700000000' });
    stampB = lib.buildStamp({ env: '1700000000' });
  } catch (e) {
    stampA = 'ERR:' + e.message;
    stampB = 'ERR2';
  }
  pass('构建戳同输入同输出', stampA === stampB && stampA === new Date(1700000000 * 1000).toISOString());
  /* 期望字面：built_at: buildStamp(), 与 saved_at: buildStamp(), 两形都必须真落在这三件清单写入处 */
  const builtN = (read('scripts/mobile-native-ota-index.cjs') + read('scripts/tenonrail-page-build.cjs') + read('scripts/deploy-native-app-server.cjs')).split('built_at: buildStamp(),').length - 1;
  const savedN = read('scripts/deploy-pack-zip.cjs').split('saved_at: buildStamp(),').length - 1;
  pass('三处 built_at 已换源', builtN === 3);
  pass('部署包两处 saved_at 均由构建输入产生', savedN === 2);

  const temp = require('node:os').tmpdir();
  const root = fs.mkdtempSync(path.join(temp,'tenonrail-apk-alias-proof-'));
  try {
    const body = 'official APK fixture';
    const sha256 = require('node:crypto').createHash('sha256').update(body).digest('hex');
    const bytes = Buffer.byteLength(body);
    fs.mkdirSync(path.join(root,'dist'));
    fs.mkdirSync(path.join(root,'includes'));
    fs.writeFileSync(path.join(root,'dist/app-release.apk'),body);
    fs.writeFileSync(path.join(root,'dist/app-release.apk.sha256'),sha256+'  app-release.apk');
    fs.writeFileSync(path.join(root,'includes/tenonrail_app_version.php'),"'version_code' => 775, 'version_name' => '2.0.95'");
    const apk = require('../../scripts/upload-tenonrail-apk-oss.cjs');
    const request = await apk.prepareUploadIdentity(root);
    const base = 'https://site.example.invalid/tenonrail';
    const compat = 'https://site.example.invalid/tenonrail.apk';
    const seen = [];
    const options = { base, brand:'https://brand.example.invalid', readOss:async () => ({sha256,bytes}),
      readSite:async url => {
        seen.push(url);
        if (url === compat) throw Error('fixture 404');
        return {sha256,bytes};
      },
    };
    const proof = await apk.inspectUploadIdentity(request,options);
    pass('根兼容别名和产品目录、品牌别名分别按实际地址读回',
      seen.join('|') === [base+'/tenonrail.apk',compat,'https://brand.example.invalid/tenonrail.apk'].join('|')
      && proof.find(item=>item.key==='site:compat')?.phase==='unavailable'
      && proof.filter(item=>item.phase==='match').length===3);
    const legacy = {...request,targets:request.targets.filter(item=>item.key!=='site:compat')};
    const back = await apk.inspectUploadIdentity(legacy,options);
    pass('历史身份只读原账列明的三条路径',back.length===3 && back.every(item=>item.phase==='match'));
    let compatPhase = 'unavailable';
    let brandPhase = 'match';
    let repaired = 0;
    const recover = () => apk.recoverMissingSiteApks(request,{
      inspect:async identity => identity.targets.map(item=>({...item,
        phase:item.key==='site:compat' ? compatPhase : item.key==='brand:official' ? brandPhase : 'match'})),
      fill:async target => {
        if (target.key !== 'site:compat') throw Error('补错地址');
        repaired++;
        compatPhase='match';
        throw Error('站点写完，返回丢失');
      },
    });
    const uncertain = await recover();
    compatPhase='different';
    const conflict = await recover();
    compatPhase='absent';
    brandPhase='different';
    const changed = await recover();
    const noWrites = repaired===0;
    brandPhase='match';
    const restored = await recover();
    const repeated = await recover();
    pass('APK 兼容别名仅在同轮其它目标全匹配且自身缺件时补一次',
      !uncertain.ok && !conflict.ok && !changed.ok && noWrites && restored.ok && repeated.ok && repaired===1);
    const phases = new Map(request.targets.map(row => [row.key,'absent']));
    phases.set('oss:official','match');
    const sent = [];
    const io = {
      inspect: async original => original.targets.map(item=>({...item,phase:phases.get(item.key)})),
      fill: async item => {
        sent.push(item.key);
        phases.set(item.key,'match');
        if (item.key === 'site:official') phases.set('brand:official','match');
        throw Error('站点完成写入后响应丢失');
      },
    };
    phases.set('brand:official','match');
    const partial = await apk.recoverMissingSiteApks(request,io);
    phases.set('brand:official','absent');
    phases.set('oss:official','unavailable');
    const unavailable = await apk.recoverMissingSiteApks(request,io);
    phases.set('oss:official','match');
    const preflightSafe = !sent.length;
    const officialRecovered = await apk.recoverMissingSiteApks(request,io);
    const rerun = await apk.recoverMissingSiteApks(request,io);
    pass('站点三个地址都缺失时只补两个实物，拒读回分叉和源包缺证，重跑零写',
      !partial.ok && !unavailable.ok && preflightSafe && officialRecovered.ok && rerun.ok &&
      sent.join(',') === 'site:official,site:compat');

    const vendors = ['oppo','vivo','tencent'];
    const variantBytes = Buffer.from('frozen vendor APK');
    const variantHash = require('node:crypto').createHash('sha256').update(variantBytes).digest('hex');
    const vendorApk = {bytes:variantBytes.length,sha256:variantHash,rel:'鲁班锁-OPPO-2.0.95.apk'};
    fs.writeFileSync(path.join(root,'dist',vendorApk.rel),variantBytes);
    const all = {...request,targets:request.targets.concat(vendors.flatMap(vendor=>[
      {...vendorApk,key:'oss:'+vendor}, {...vendorApk,key:'site:'+vendor+'-platform'},
    ]),{...vendorApk,key:'site:store'})};
    const upstream = new Map(all.targets.filter(item=>item.key.startsWith('oss:')).map(item=>[item.key,item]));
    const edges = new Map(all.targets.filter(item=>item.key.startsWith('site:') || item.key === 'brand:official')
      .map(item=>[item.key,item]));
    const aliases = new Map(vendors.map(vendor=>[base+'/tenonrail-'+vendor+'.apk','site:'+vendor+'-platform']));
    aliases.set(base+'/tenonrail-store.apk','site:store');
    aliases.set(base+'/tenonrail.apk','site:official');
    aliases.set(compat,'site:compat');
    aliases.set('https://brand.example.invalid/tenonrail.apk','brand:official');
    const inspect = original => apk.inspectUploadIdentity(original,{
      base,brand:'https://brand.example.invalid',
      readOss:async (_bytes,_code,tag) => {
        const item = upstream.get('oss:'+tag);
        if (!item) throw Object.assign(Error('OSS absent'),{statusCode:404});
        return item;
      },
      readSite:async url => {
        const item = edges.get(aliases.get(url));
        if (!item) throw Object.assign(Error('site absent'),{statusCode:404});
        return item;
      },
    });
    const holes = ['site:oppo-platform','site:vivo-platform','site:store'];
    for (const key of holes) edges.delete(key);
    const attempted = [];
    const fill = async item => {
      attempted.push(item.key);
      edges.set(item.key,item);
      throw Error('站点完成写入，回执丢失');
    };
    const wrong = {sha256,bytes:variantBytes.length};
    upstream.set('oss:vivo',wrong);
    const otherApk = await apk.recoverMissingSiteApks(all,{inspect,fill});
    upstream.delete('oss:vivo');
    const noOss = await apk.recoverMissingSiteApks(all,{inspect,fill});
    upstream.set('oss:vivo',vendorApk);
    edges.set('site:oppo-platform',wrong);
    const competing = await apk.recoverMissingSiteApks(all,{inspect,fill});
    const safelyRejected = attempted.length === 0 && edges.get('site:oppo-platform') === wrong;
    edges.delete('site:oppo-platform');
    const filledVendors = await apk.recoverMissingSiteApks(all,{inspect,fill});
    const repeatedVendors = await apk.recoverMissingSiteApks(all,{inspect,fill});
    pass('两个厂商与商店兼容缺件，确权后逐站点补齐，丢回执可以接续且重试零写',
      filledVendors.ok && repeatedVendors.ok && attempted.join(',') === holes.join(','));
    pass('厂商 OSS 缺证或异包、站点已有异包时保持零写且现场未改',
      !otherApk.ok && !noOss.ok && !competing.ok && safelyRejected);
    let stagingAttempted = false;
    const ftp = require('../../scripts/upload-tenonrail-apk-ftp.cjs');
    const site=require('../../scripts/deploy-sftp.cjs');
    const identity={code:793,bytes:33,sha256:'f'.repeat(64)};
    const versioned=site.remoteForBrandApk({}).replace(/\.apk$/,'-793.apk');
    const commands=[];
    const publish=async (_env,cmd)=>{commands.push(cmd);return commands.length===1?'installed':'verified';};
    const result=await ftp.publishChineseAlias({},versioned,identity,publish);
    pass('中文别名从同站点已确认实物原子安装，拒绝软链与改属组，读回复核摘要和权限',
      result==='installed' && commands.length===2 && commands[0].includes(versioned)
      && commands[0].includes('mv -fT') && commands[0].includes('test ! -L "$target"')
      && commands.every(cmd=>cmd.includes('鲁班锁.apk') && cmd.includes(identity.sha256)
        && cmd.includes('wc -c') && !/chgrp|chown/.test(cmd))
      && commands[1].includes('test -r') && commands[1].includes('= 644'));
    const aliasBad=await Promise.allSettled([
      ftp.publishChineseAlias({},versioned,{...identity,code:792},publish),
      ftp.publishChineseAlias({},versioned,identity,async (_env,cmd)=>cmd.includes('mv -fT')?'installed':'unverified'),
      ftp.publishChineseAlias({},versioned,{...identity,sha256:''},publish),
    ]);
    pass('中文别名源版本错、读回失败或摘要缺失均不报成功',
      commands.length===2 && aliasBad.every(r=>r.status==='rejected'));
    const forbiddenIo = {sshExec:async()=>{stagingAttempted=true;throw Error('不应连接站点');}};
    const invalid = await Promise.allSettled([
      ftp.restoreFrozenApk({},root,{...vendorApk,rel:'../other.apk'},'/fixture.apk',forbiddenIo),
      ftp.restoreFrozenApk({},root,{...vendorApk,sha256},'/fixture.apk',forbiddenIo),
    ]);
    pass('冻结厂商包文件名越界或摘要不合时，在建立远端暂存前拒绝',
      invalid.every(row=>row.status==='rejected' && /冻结 APK/.test(row.reason.message)) && !stagingAttempted);

  } finally {
    if (path.dirname(root)===temp) fs.rmSync(root,{recursive:true,force:true});
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/artifact-hash', run: run };


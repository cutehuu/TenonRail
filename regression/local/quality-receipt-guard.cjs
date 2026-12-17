'use strict';
/* @forge-generated level=4 — 判据锻造机生成；登记时 suite-count 核此标记 */
/**
 * 质量绿凭据：落刀后全扫写凭据(产品git blob指纹40位sha1)；preflight凭据新鲜则跳过重扫、旧/缺回落（判据锻造机生成；等级 4）
 * 契约：质量绿凭据：落刀后全扫写凭据(产品git blob指纹40位sha1)；preflight凭据新鲜则跳过重扫、旧/缺回落
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function checkGreenReceipt(qr, pass) {
  const cp = require('node:child_process');
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-quality-fresh-'));
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GIT_')) delete env[key];
  const git = args => cp.execFileSync('git',args,{cwd:root,env,encoding:'utf8',windowsHide:true}).trim();
  const put = (rel, body) => { const file=path.join(root,rel); fs.mkdirSync(path.dirname(file),{recursive:true}); fs.writeFileSync(file,body); };
  const js = 'content/js/probe.js', pay = 'pay/probe.php', receipt = 'regression/manifests/quality-green-receipt.json';
  const baseline = 'regression/domains/quality-scan/quality-baseline.json', map = 'regression/domains/path-map.json';
  const src = 'function probe() { return 1; }\n';
  try {
    put(js,src); put(pay,'<?php return 1;\n');
    put(baseline,'{"version":1,"files":{}}\n'); put(map,JSON.stringify({domains:[{id:'probe',paths:['content/js/',pay]}]}));
    put('.gitignore','content/js/ignored.js\n');
    put(receipt,JSON.stringify({version:1,verdict:'green',fingerprint:'old'}));
    put('scripts/tenonrail-quality-scan.cjs', "if(require('fs').existsSync('.move-input'))require('fs').appendFileSync('content/js/probe.js','// intervening change\\n');\n");
    put('scripts/tenonrail-seal-commit.cjs', [
      "const rel=process.argv.find(arg=>arg.startsWith('--file='))?.slice(7);",
      "if(rel!=="+JSON.stringify(receipt)+"||!process.argv.some(a=>a.startsWith('--message=')))process.exit(3);",
      "require('child_process').execFileSync('git',['commit','--only','-qm','green receipt','--',rel]);",
    ].join('\n'));
    git(['init','-q']); git(['config','user.name','Quality fixture']); git(['config','user.email','quality@example.invalid']);
    git(['add','--','.gitignore','content','pay','scripts','regression']); git(['commit','-qm','quality inputs']);
    const initial = git(['rev-parse','HEAD']);
    pass('旧格式回执须重新实测', !qr.isFresh(root));
    const receiptFile = path.join(root,receipt);
    fs.chmodSync(receiptFile,0o444);
    const mode = fs.statSync(receiptFile).mode & 0o777;
    const made = qr.writeReceipt(root);
    pass('只读凭据经正式产生端更新，回读后保留原权限',made.ok && (fs.statSync(receiptFile).mode & 0o777) === mode);
    fs.chmodSync(receiptFile,0o644);
    const stamp = qr.fingerprint(root);
    pass('绿回执写入指定仓且由 Git 回读，稳定指纹可复用', made.ok && /^[0-9a-f]{40}$/.test(stamp)
      && stamp === qr.fingerprint(root) && qr.isFresh(root) && git(['rev-parse','HEAD']) !== initial
      && JSON.parse(git(['show','HEAD:'+receipt])).fingerprint === stamp);
    const valid = fs.readFileSync(path.join(root,receipt),'utf8');
    put(js,'function broken( {\n'); pass('已跟踪源码未暂存即失效', !qr.isFresh(root)); put(js,src);
    put('content/js/added.js','invalid(\n'); pass('新增未跟踪源码即失效', !qr.isFresh(root));
    fs.unlinkSync(path.join(root,'content/js/added.js'));
    put('content/js/ignored.js','invalid(\n');
    pass('Git 忽略但质检会读的域内新增文件使凭据失效', !qr.isFresh(root));
    fs.unlinkSync(path.join(root,'content/js/ignored.js'));
    git(['update-index','--assume-unchanged',js]); put(js,'invalid(\n');
    pass('隐藏工作树变化的索引标志不能复用绿凭据',!qr.isFresh(root));
    put(js,src); git(['update-index','--no-assume-unchanged',js]);
    put(receipt,valid+' '); pass('工作树内单改回执不能冒充已入库', !qr.isFresh(root)); put(receipt,valid);
    put('.move-input','1'); const interrupted=qr.writeReceipt(root);
    pass('扫描中输入变化不会覆盖旧回执', !interrupted.ok && fs.readFileSync(path.join(root,receipt),'utf8') === valid);
    fs.unlinkSync(path.join(root,'.move-input'));put(js,src);
    put(pay,'<?php return 2;\n'); git(['commit','-qm','pay changed','--only','--',pay]);
    pass('支付件已入库也会使旧回执过期', !qr.isFresh(root));

    const scan=require('../../scripts/tenonrail-quality-scan.cjs'), project=path.join(root,'other-product');
    const pg=args=>cp.execFileSync('git',args,{cwd:project,env,encoding:'utf8',windowsHide:true}).trim();
    const untouched='content/js/other.js', rules='regression/domains/quality-scan/scan-rules.json';
    put('other-product/'+js,src);
    pg(['init','-q']); pg(['config','user.name','Product fixture']); pg(['config','user.email','product@example.invalid']);
    pg(['add','--',js]); pg(['commit','-qm','product edit']);
    const sha=pg(['rev-parse','HEAD']), own={files:[js],sha};
    const decline=input=>{try {scan.cutBaseline(root,project,input);return false;} catch {return true;}};
    put(rules,'{}');
    put(baseline,JSON.stringify({version:1,files:{[js]:{lines:89,maxFn:30},[untouched]:{lines:9,maxFn:4}}},null,2)+'\n');
    put('scripts/tenonrail-seal-commit.cjs',[
      "const rel=process.argv.find(arg=>arg.startsWith('--file='))?.slice(7);",
      "if(rel!=="+JSON.stringify(baseline)+")process.exit(3);",
      "require('child_process').execFileSync('git',['commit','--only','-qm','cut receipt','--',rel]);"
    ].join('\n'));
    git(['add','--',rules,baseline,'scripts/tenonrail-seal-commit.cjs']); git(['commit','-qm','cut baseline']);
    const original=git(['rev-parse','HEAD']);
    put('other-product/'+js,'// competing write\n');
    const blocked=decline(own);put('other-product/'+js,src);
    pass('58192 质量跟账拒换提交、串路径与未入库工作树',
      blocked && decline({...own,sha:'0'.repeat(40)}) && decline({...own,files:[untouched]}) && git(['rev-parse','HEAD'])===original);
    const hash=scan.cutBaseline(root,project,own), updated=git(['rev-parse','HEAD']);
    const rows=JSON.parse(git(['show','HEAD:'+baseline])).files;
    pass('58192 双仓实物逐件收紧，其他产品行无损，原提交重入不多写',
      !!hash && updated!==original && rows[js].lines===2 && rows[untouched].lines===9
      && Object.keys(rows).length===2 && scan.cutBaseline(root,project,own)===null && git(['rev-parse','HEAD'])===updated);
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
}

function checkFrozenPreflight(preflight,pass) {
  const base=fs.mkdtempSync(path.join(require('os').tmpdir(),'tenonrail-check-frozen-'));
  const live=path.join(base,'live'),frozen=path.join(base,'snapshot');
  const {gitAt}=require('../../scripts/tenonrail-island-onboard.cjs');
  const git=(where,args)=>{const r=gitAt(where,args);if(r.status!==0)throw Error(r.stderr);return r.stdout.trim();};
  const write=(where,rel,body)=>{const f=path.join(where,rel);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,body);};
  const argsLog=path.join(frozen,'scan.args');
  try {
    fs.mkdirSync(live);git(live,['init','-q']);git(live,['config','user.name','preflight-fixture']);git(live,['config','user.email','fixture@example.invalid']);
    write(live,'scripts/tenonrail-quality-receipt.cjs',"exports.isFresh=root=>require('fs').existsSync(require('path').join(root,'green.marker'));\n");
    write(live,'scripts/tenonrail-quality-scan.cjs',[
      "const fs=require('fs'),a=process.argv.slice(2);fs.writeFileSync('scan.args',JSON.stringify(a));",
      "if(!a.includes('--strict')||!a.includes('--all')||a.some(x=>x.includes('write'))||fs.existsSync('broken.marker')){console.log('[FAIL] changed input');process.exit(1);}",
    ].join('\n'));
    write(live,'scripts/tenonrail-island-onboard.cjs',"const fs=require('fs');if(process.argv.includes('--write'))fs.writeFileSync('island.write','unexpected');if(fs.existsSync('broken.marker'))process.exit(1);");
    write(live,'content/probe.js','one\n');git(live,['add','--','content','scripts']);git(live,['commit','-qm','initial']);
    const head=git(live,['rev-parse','HEAD']);
    git(live,['worktree','add','--quiet','--detach',frozen,head]);
    write(live,'content/probe.js','other working change\n');git(live,['add','--','content/probe.js']);
    const source=preflight.frozenSource(live,{read:frozen,iso:'1',head},head);
    write(frozen,'content/probe.js','unexpected after freeze\n');let changedSource=false;
    try{preflight.frozenSource(live,{read:frozen,iso:'1',head},head);}catch{changedSource=true;}
    write(frozen,'content/probe.js','one\n');pass('冻结 SHA 正确但已跟踪产品字节变化仍拒绝',changedSource);
    let calls=0;preflight.sourceCommitWindow(source,()=>calls++);
    pass('冻结后不代提交，主树内容和他窗暂存保持原状',calls===0 && git(live,['diff','--cached','--name-only'])==='content/probe.js' && git(live,['rev-parse','HEAD'])===head);
    let different=false,missing=false,dirty=false;
    try{preflight.frozenSource(live,{read:frozen,iso:'1',head},'0'.repeat(40));}catch{different=true;}
    try{preflight.frozenSource(live,{iso:'1',head},head);}catch{missing=true;}
    try{preflight.frozenSource(live,{},head);}catch{dirty=true;}
    pass('不同轮号、缺冻结目录和脏的非隔离检出均拒绝',different && missing && dirty);
    write(frozen,'green.marker','fresh');const reused=preflight.healQualityRedline(source);
    pass('冻结树新鲜凭据直接复用，扫描器未执行',reused.status==='ok' && !fs.existsSync(argsLog));
    fs.unlinkSync(path.join(frozen,'green.marker'));const checked=preflight.healQualityRedline(source);
    const args=JSON.parse(fs.readFileSync(argsLog));
    pass('冻结树缺凭据时从该目录严格扫描，参数不写基线',checked.status==='ok' && args.includes('--strict') && args.includes('--all') && !args.some(x=>x.includes('write')) && !fs.existsSync(path.join(live,'scan.args')));
    write(frozen,'broken.marker','red');
    pass('冻结域真实返回红，报告保留失败',preflight.healQualityRedline(source).status==='blocked');
    pass('冻结版本岛未入库时保留红因，不写登记',preflight.healIslands(source).status==='blocked' && !fs.existsSync(path.join(frozen,'island.write')));
  } finally { fs.rmSync(base,{recursive:true,force:true}); }
}


async function checkReleaseManifestProvenance(root, pass) {
  const driver=path.join(root,'scripts/lib/tenonrail-write-retry.cjs');
  const retry=require(driver);
  const ledgerPath=path.join(root,'scripts/lib/tenonrail-machine-ledger.cjs');
  const ledger=require(ledgerPath);
  const assert=require('node:assert/strict');
  const cp=require('node:child_process');
  const out=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'release-manifest-proof-'));
  const journal=name=>path.join(out,'.tenonrail','release-manifest-writes',name+'.json');
  const published=rel=>fs.readFileSync(path.join(out,rel),'utf8');
  const write=(rel,text)=>retry.writeReleaseManifest(out,rel,text);
  const ownerReceipt=(rel,text)=>ledger.readLedger(out).some(r=>r.path===rel && r.hash===ledger.hashOfText(text));
  const killed = (rel,body,phase)=>{
    const script = String.raw`
      const [driver,book,root,rel,text,phase]=process.argv.slice(1);
      const fs=require('node:fs'), path=require('node:path');
      const target=path.join(root,rel);
      const ledger=require(book), record=ledger.record, rename=fs.renameSync;
      const kill=()=>{fs.writeSync(2,'receipt fixture interrupted');process.kill(process.pid,'SIGKILL');};
      if (phase==='before-receipt') ledger.record=kill;
      if (phase!=='before-receipt') fs.renameSync=function(from,to) {
        if (phase==='before-install' && to===target) kill();
        rename(from,to);
        if (phase==='after-install' && to===target) kill();
      };
      require(driver).writeReleaseManifest(root,rel,text+'\n').then(r=>{if(!r.ok)console.error(r.error);process.exitCode=r.ok?0:1;});
    `;
    const child=cp.spawnSync(process.execPath,['-e',script,driver,ledgerPath,out,rel,body.trimEnd(),phase],
      {cwd:out,encoding:'utf8',windowsHide:true,timeout:18000});
    assert(child.status!==0 && /receipt fixture interrupted/.test(child.stderr),JSON.stringify(child));
  };
  try {
    const git=(...args)=>cp.execFileSync('git',args,{cwd:out,windowsHide:true,stdio:'ignore'});
    git('init','-q');
    const names=['ship-ready-last.json','ship-chain-reds.json','ship-block-lights.json','red-lab.jsonl'];
    const lab='regression/manifests/red-lab.jsonl';
    fs.mkdirSync(path.dirname(path.join(out,lab)),{recursive:true});
    fs.writeFileSync(path.join(out,lab),'{"baseline":1}\n');
    git('add','--',lab);git('-c','user.name=fixture','-c','user.email=fixture@example.invalid','commit','-qm','base');
    for (const name of names) {
      const rel='regression/manifests/'+name;
      const encode=(phase)=>JSON.stringify({case:name,phase})+'\n';
      assert.equal((await write(rel,encode('base'))).verified,true);
      const original=published(rel), record=ledger.record;
      let rejected;
      try {
        ledger.record=()=>{throw Error('注入凭据写失败');};
        rejected=await write(rel,encode('receipt-error'));
      } finally {ledger.record=record;}
      pass('写账拒绝保留旧实物 '+name,!rejected.ok && /注入/.test(rejected.error?.message) && published(rel)===original);
      assert.equal((await write(rel,encode('receipt-error'))).verified,true);
      pass('同一请求重进后只安装一次 '+name,ownerReceipt(rel,published(rel))
        && published(rel).split(/\r?\n/).filter(line=>line===encode('receipt-error').trim()).length===1);
      for(const phase of ['before-receipt','before-install','after-install']) {
        const old=published(rel), body=encode(phase);
        killed(rel,body,phase);
        const expected=name.endsWith('jsonl') ? old+body : body;
        assert.equal(published(rel),phase==='after-install'?expected:old);
        const tx=JSON.parse(fs.readFileSync(journal(name),'utf8'));
        assert.equal(tx.text,expected);
        assert.equal(ownerReceipt(rel,expected),phase!=='before-receipt');
        const resumed=await write(rel,body);
        const repeated=await write(rel,body);
        pass('强制中断后原请求恢复且复跑不多写 '+name+' '+phase,resumed.verified===true
          && repeated.verified===true && published(rel)===expected && !fs.existsSync(journal(name))
          && !fs.existsSync(path.join(path.dirname(journal(name)),name+'.stage.tmp'))
          && ledger.readLedger(out).filter(r=>r.path===rel && r.hash===ledger.hashOfText(expected)).length===1);
      }
    }
    const a='{"parallel":"a"}\n', b='{"parallel":"b"}\n';
    const both=await Promise.all([write(lab,a),write(lab,b)]);
    pass('并发实验写入在同一项目串行，两个事件各保留一次',both.every(result=>result.verified)
      && [a,b].every(text=>published(lab).split(/\r?\n/).filter(line=>line===text.trim()).length===1)
      && ownerReceipt(lab,published(lab)));
    const recoverOld='{"next":"first"}\n', recoverNew='{"next":"second"}\n';
    killed(lab,recoverOld,'before-install');
    const next=await write(lab,recoverNew);
    pass('新操作接续已签收的旧操作，再按顺序追加自身',next.verified===true && published(lab).endsWith(recoverOld+recoverNew));
    killed(lab,'{"changed":1}\n','before-install');
    fs.appendFileSync(path.join(out,lab),'{"foreign":true}\n');
    const changed=published(lab), collision=await write(lab,'{"changed":1}\n');
    pass('中断后另有字节写入时保留新实物和待核对凭据',!collision.ok && published(lab)===changed
      && fs.existsSync(journal('red-lab.jsonl')));
    fs.unlinkSync(journal('red-lab.jsonl'));
    const unknown=await write(lab,'{"never-sign-the-unknown":true}\n');
    pass('实验账有未知旧段时保留原字节，新事件不得无凭据发布',!unknown.ok
      && published(lab)===changed && !ownerReceipt(lab,changed));
  } finally {fs.rmSync(out,{recursive:true,force:true});}
}

async function run() {
  const ROOT = repoRoot();
  const lines = []; let ok = true;
  function pass(name, cond, detail) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
    if (!cond) ok = false;
  }

  /* 行为级：真调凭据纯函数，验指纹口径与安全默认 */
  const qr = require(path.join(ROOT, 'scripts/tenonrail-quality-receipt.cjs'));
  const knife = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-knife-line.cjs'), 'utf8');

  checkGreenReceipt(qr, pass);
  await checkReleaseManifestProvenance(ROOT,pass);
  checkFrozenPreflight(require(path.join(ROOT,'scripts/tenonrail-deploy-preflight.cjs')),pass);
  pass('落刀后写质量凭据（两出口共用，幂等）',
    /function ensureQualityReceipt/.test(knife)
    && /ensureQualityReceipt\(\)/.test(knife)
    && /const quality = ensureQualityReceipt\(\)/.test(knife)
    && /completeCut\(intake,quality,impact\)/.test(knife)
    && /confirmLocalCut\(cell,products,faceBefore\);/.test(knife)
    && /confirmLocalCut\(cell,products\);/.test(knife)
    && /if \(why\) throw Error\(why\)/.test(knife));
  return { name: 'local/quality-receipt-guard', ok: ok, lines: lines };
}
module.exports = { name: 'local/quality-receipt-guard', run: run, checkGreenReceipt };

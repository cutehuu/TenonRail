'use strict';
/* 防：!/regression\/local\/(?:mirror-sync|lyric-probe)\.cjs/（环境红不许进上云集） */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const gen = require('../../scripts/tenonrail-ci-subset.cjs');
const ENV_RED = ['regression/local/mirror-sync.cjs', 'regression/local/lyric-probe.cjs'];

function read(rel) {
  return fs.readFileSync(path.join(repoRoot(), rel), 'utf8');
}

function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// 同一个入口内声明可运行的选择项。增删静态边、子进程的下级或运行数据不用改装配方列表。
function proveRuntime(copyRuntime,dir,pass) {
  const assert=require('node:assert/strict');
  const source=path.join(dir,'dynamic-source'), entry='scripts/probe.cjs';
  const put=(rel,text)=>{
    const file=path.join(source,rel);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);
  };
  const make=()=>fs.mkdtempSync(path.join(dir,'assembly-'));
  const load=(target,options={})=>copyRuntime(source,target,[entry],{strict:true,...options});
  const program=[
    "const target=/* @fixture-module */ './lib/helper.cjs';",
    "const child=/* @fixture-child */ './worker.cjs';",
    "const json=/* @fixture-data */ 'regression/manifests/probe.json';",
    "const sum=require(target)+JSON.parse(require('node:fs').readFileSync(json,'utf8')).value;",
    "const result=require('node:child_process').spawnSync(process.execPath,[require('node:path').join(__dirname,child)],{encoding:'utf8'});",
    "if(result.status!==0) throw Error(result.stderr||String(result.error));console.log(sum+Number(result.stdout));"
  ].join('\n');
  put(entry,program);
  put('scripts/lib/helper.cjs',"module.exports=require('./next.cjs');");
  put('scripts/lib/next.cjs',"require('./helper.cjs');module.exports=21;");
  put('scripts/worker.cjs',"console.log(require('./lib/next.cjs'));");
  put('regression/manifests/probe.json','{"value":73}');
  const first=make(), assembled=load(first);
  const x=assembled.run(entry);
  assert.equal(x.status,0,x.stderr); assert.equal(x.stdout.trim(),'115');
  const proof=assembled.receipt;
  assert.equal(assembled.size,5);
  assert.ok(['static','module','child','data'].every(kind=>proof.origins.some(edge=>edge.kind===kind)));
  assert.ok(proof.files.every(f=>f.sha256===require('node:crypto').createHash('sha256')
    .update(fs.readFileSync(path.join(first,f.path))).digest('hex')));
  pass('入口自动装配两级循环、动态模块、子进程及公开数据，在隔离树实际执行并逐项核摘要',true);

  function refusal(body,expected,options={}) {
    put(entry,body);
    const tree=make();
    assert.throws(()=>load(tree,options),e=>expected.test(e.message)&&e.message.includes(entry));
    assert.deepEqual(fs.readdirSync(tree),[]);
  }
  for(const kind of ['module','child','data']) refusal(program.replace('/* @fixture-'+kind+' */',''),
    new RegExp('缺声明.*@fixture-'+kind));
  pass('动态模块、子进程和数据漏声明均点名来源且未写半套',true);
  refusal(program.replace('./lib/helper.cjs','../../outside.cjs'),/越界/);
  refusal(program.replace('regression/manifests/probe.json','scripts/deploy.local.env'),/越界/);
  refusal(program.replace('regression/manifests/probe.json','regression/manifests/private.json'),/越界/);
  refusal(program,/替身越界/,{stubs:{'scripts/lib/helper.cjs':'module.exports=require("/host.js")'}});
  pass('越界路径、私有数据和替身跳回宿主均在写入前拒绝',true);

  put(entry,program);
  const collision=make();
  const landing=path.join(collision,'scripts/lib/next.cjs');
  fs.mkdirSync(path.dirname(landing),{recursive:true});fs.writeFileSync(landing,'untouched');
  assert.throws(()=>load(collision),/冲突.*helper\.cjs.*next\.cjs/);
  assert.equal(fs.readFileSync(landing,'utf8'),'untouched');
  assert.ok(!fs.existsSync(path.join(collision,entry)));
  pass('递归末端冲突也不留前面的模块，不改已有文件',true);

  // 有意传入隔壁样本的路径给子进程，验证受限运行没有回退首仓读取或写入。
  put('scripts/worker.cjs',[
    "const fs=require('node:fs');",
    "let denied=0; for (const fn of [()=>fs.readFileSync("+JSON.stringify(path.join(source,entry))+"),",
    "()=>fs.writeFileSync("+JSON.stringify(path.join(source,'should-not-exist'))+",'x')]) {",
    " try{fn();}catch(e){if(e.code==='ERR_ACCESS_DENIED')denied++;}} console.log(denied);"
  ].join('\n'));
  const denied=load(make()).run(entry);
  assert.equal(denied.status,0,denied.stderr); assert.equal(denied.stdout.trim(),'96');
  assert.equal(fs.existsSync(path.join(source,'should-not-exist')),false);
  pass('新开的 Node 子进程同样不能读取或写入隔离树外的样本',true);
  // 入口只知道静态助手。助手的相对路径向下展开，再由子进程点名孙进程。
  const helper='scripts/lib/runner.cjs',worker='scripts/lib/worker.cjs',leaf='scripts/lib/leaf.cjs';
  const launch="const out=require('node:child_process').spawnSync(process.execPath,[require('node:path').join(__dirname,worker)],{encoding:'utf8'});\nif (out.status!==0) throw Error(out.stderr||String(out.error)); console.log(out.stdout.trim());";
  const helperContent="const worker=/* @fixture-child */ './worker.cjs';\n"+launch;
  const workerContent="const worker=/* @fixture-child */ './leaf.cjs';\n"+launch;
  const leafContent=[
    "const target=/* @fixture-module */ './next.cjs';",
    "const input=/* @fixture-data */ 'regression/manifests/probe.json';",
    "console.log(require(target)+JSON.parse(require('node:fs').readFileSync(input)).value);"
  ].join('\n');
  put(entry,"require('./lib/runner.cjs');");put(helper,helperContent);put(worker,workerContent);put(leaf,leafContent);
  const nested=load(make()).run(entry);
  assert.equal(nested.status,0,nested.stderr); assert.equal(nested.stdout.trim(),'94');
  pass('入口经被依赖模块拉起子进程及孙进程，按该层登记加载模块和数据',true);
  for (const [filename,content,kind] of [[helper,helperContent,'child'],[worker,workerContent,'child'],
      [leaf,leafContent,'module'],[leaf,leafContent,'data']]) {
    const tree=make();
    put(filename,content.replace('/* @fixture-'+kind+' */',''));
    assert.throws(()=>load(tree),e=>e.message.includes(filename)&&e.message.includes('缺声明'));
    assert.deepEqual(fs.readdirSync(tree),[]);put(filename,content);
  }
  for(const [filename,content,invalid] of [[helper,helperContent,"require('/host.js');"],
       [worker,workerContent,workerContent.replace('./leaf.cjs','../../../outside.cjs')],
       [leaf,leafContent,leafContent.replace('probe.json','private.json')]]) {
    const tree=make();put(filename,invalid);
    assert.throws(()=>load(tree),e=>e.message.includes(filename)&&e.message.includes('越界'));
    assert.deepEqual(fs.readdirSync(tree),[]);put(filename,content);
  }
  pass('助手和下一层子进程漏声明、越界或引用私有配置同样拒绝且定位到实际来源',true);
  // 故意让另一个调用者登记同一个文件，孙进程用运行时拼接绕过静态识别时仍不得借权。
  put(entry,[
    "const shared=/* @fixture-module */ './lib/shared.cjs';",
    "const other=/* @fixture-child */ './lib/other.cjs';",
    "const secret=/* @fixture-data */ 'regression/manifests/extra.json';",
    "require('./lib/runner.cjs');"
  ].join('\n'));
  put('scripts/lib/shared.cjs',"throw Error('不应加载别人的模块');");
  put('scripts/lib/other.cjs',"throw Error('不应启动别人的进程');");
  put('regression/manifests/extra.json','{}');
  for (const [kind,code] of [
    ['module',"const name=['./sha','red.cjs'].join('');require(name);"],
    ['child',"const worker=['./ot','her.cjs'].join('');\n"+launch],
    ['data',"const file=['regression/manifests/','extra.json'].join('');require('fs').readFileSync(file);"]
  ]) {
    put(leaf,code);
    const denied=load(make()).run(entry);
    assert.ok(denied.status!==0 && denied.stderr.includes(leaf+' @fixture-'+kind),denied.stderr.slice(-1100));
  }
  pass('运行时拼接的路径不能借用另一模块的登记，在真实孙进程定位到调用件',true);
  return proof;
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const man = JSON.parse(read('regression/ci-subset.json'));
  const fresh = gen.scan();
  const all = gen.listFiles();
  const covered = man.incloud.concat(man.localOnly.map(function (x) { return x.file; }));
  pass('C1 清单版本为 1', man.version === 1);
  pass('C2 total 与盘上一致', man.total === all.length && fresh.total === all.length);
  pass('C3 每个本地套件恰好覆盖一次', covered.length === all.length && all.every(function (f) {
    return covered.filter(function (x) { return x === f; }).length === 1;
  }));
  pass('C4 清单与现扫一致', same(man.incloud, fresh.incloud) && same(man.localOnly, fresh.localOnly));
  pass('C5 localOnly reason 合形', man.localOnly.every(function (x) {
    return /^(?:network|device|env|manual):/.test(String(x.reason || ''));
  }));
  pass('C6 localOnly 文件都在盘上', man.localOnly.every(function (x) {
    return fs.existsSync(path.join(repoRoot(), x.file));
  }));
  pass('C7 上云文件不含运行时网络', man.incloud.every(function (x) { return gen.classify(read(x)) !== 'network'; }));
  pass('C8 上云文件不含本机命令', man.incloud.every(function (x) { return gen.classify(read(x)) !== 'device'; }));
  pass('C9 环境红不在上云集', !/regression\/local\/(?:mirror-sync|lyric-probe)\.cjs/.test(man.incloud.join('\n')) && ENV_RED.every(function (x) { return man.incloud.indexOf(x) < 0; }));
  pass('C10 已知上云样本在 incloud', man.incloud.indexOf('regression/local/api-route-boot.cjs') >= 0 && read('regression/local/api-route-boot.cjs').indexOf('BOOT_REQ') >= 0);
  pass('C11 上云集不少于 300 件', man.incloud.length >= 300);
  const runSrc = read('regression/run.cjs');
  pass('C12 点名套件已注册', runSrc.indexOf("require('./local/ci-subset.cjs'),") >= 0);
  pass('C13 分类器：网络样例判 network', gen.classify("const u = 'https://example.com'; " + 'fetch' + '(u);') === 'network');
  pass('C14 分类器：设备样例判 device', gen.classify("const { " + 'exec' + "Sync } = require('child_process'); " + 'exec' + "Sync('adb devices');") === 'device');
  pass('C15 分类器：空样例判空', gen.classify('const x = 1;') === '');
  const cntSrc = read('scripts/tenonrail-suite-count.cjs');
  /* 2026-11-17 类型四：同步器（INLINE_COUNT_SUITES）已撤销，计数改现读。
     这里锁「现读口径在位 + 套件不再裸写」，方向与旧版相反但守卫更强。 */
  pass('C16 计数走现读（同步器已撤销，套件不裸写）', cntSrc.indexOf('tenonrail-suite-count-lib') >= 0
    && read('regression/local/n2-route-batch9.cjs').indexOf('countLib.verify') >= 0
    && read('regression/local/release-single-source.cjs').indexOf('countLib.verify') >= 0);
  pass('C17 反跑：套件里回写硬编码计数即红', !/j\.total === \d+ && j\.incloud\.length === \d+/.test(read('regression/local/n2-route-batch9.cjs')));
  const FIVE = ['regression/local/dep-graph.cjs', 'regression/local/scc-baseline-exception.cjs',
    'regression/local/domain-intra-cycle.cjs', 'regression/local/n2-route-batch4-2.cjs',
    'regression/local/n2-route-batch4-2b.cjs'];
  pass('C18 N3 那五把红件都在 incloud（不许因本刀摘出 clean 跑面）',
    FIVE.every(function (f) { return man.incloud.indexOf(f) >= 0; }) && FIVE.length === 5);
  const localRaw = JSON.stringify(man.localOnly);
  pass('C19 L2 禁 五把红件被挪进 localOnly（＝换面逃避），逐件一条：',
    !/"file":"regression\/local\/dep-graph\.cjs"/.test(localRaw)
    && !/"file":"regression\/local\/scc-baseline-exception\.cjs"/.test(localRaw)
    && !/"file":"regression\/local\/domain-intra-cycle\.cjs"/.test(localRaw)
    && !/"file":"regression\/local\/n2-route-batch4-2\.cjs"/.test(localRaw)
    && !/"file":"regression\/local\/n2-route-batch4-2b\.cjs"/.test(localRaw));
  const selfSrcCi = read('regression/local/ci-subset.cjs');
  pass('C20 自核源：五把红件的字面仍逐条在本件里（防后来者删判据）',
    FIVE.every(function (f) { return selfSrcCi.indexOf(f) >= 0; })
    && selfSrcCi.indexOf('"file":"regression\\/local\\/dep-graph\\.cjs"') >= 0);
  const temp = require('node:os').tmpdir();
  const fixture = fs.mkdtempSync(path.join(temp,'tenonrail-suite-missing-prior-'));
  try {
    const assert = require('node:assert/strict');
    const guard = 'scripts/lib/tenonrail-ro-guard.cjs';
    const copyRuntime=require('../lib/fixture-tree.cjs').copyRuntime;
    const tools=copyRuntime(repoRoot(),fixture,['scripts/tenonrail-suite-count.cjs'],
      {strict:true,suiteData:true,stubs:{[guard]:'module.exports = {install(){}};'}});
    assert.ok(tools.receipt.origins.some(e=>e.from==='scripts/tenonrail-suite-count.cjs'
      && e.path==='scripts/tenonrail-ci-subset.cjs' && e.kind==='child'));
    proveRuntime(copyRuntime,fixture,pass);
    // 入口新增两级引用，第二级循环回入口。替身原件不复制，越界引用拒绝。
    const source=path.join(fixture,'source'), isolated=path.join(fixture,'isolated');
    fs.mkdirSync(path.join(source,'scripts/lib'),{recursive:true});
    fs.mkdirSync(isolated);
    const entry='scripts/probe.cjs';
    fs.writeFileSync(path.join(source,entry),"module.exports=require('./lib/helper.cjs');");
    fs.writeFileSync(path.join(source,'scripts/lib/helper.cjs'),"module.exports=require('./value.cjs');");
    fs.writeFileSync(path.join(source,'scripts/lib/value.cjs'),"require('../probe.cjs');module.exports=42;");
    assert.equal(copyRuntime(source,isolated,[entry]).size,3);
    assert.equal(require(path.join(isolated,entry)),42);
    assert.throws(()=>copyRuntime(source,isolated,['../scripts/probe.cjs']),/越界/);
    const definitions=path.join(source,'regression','manifests');
    fs.mkdirSync(definitions,{recursive:true});
    fs.writeFileSync(path.join(definitions,'probe.json'),'{"value":73}');
    const readManifest='scripts/manifest.cjs';
    fs.writeFileSync(path.join(source,readManifest),"module.exports=require('../regression/manifests/probe.json').value");
    copyRuntime(source,isolated,[readManifest]);
    assert.equal(require(path.join(isolated,readManifest)),73);
    assert.throws(()=>copyRuntime(source,isolated,['scripts/deploy.local.env']),/越界/);
    const stubKey='scripts/lib/value.cjs';
    assert.throws(()=>copyRuntime(source,isolated,[entry],{stubs:{[stubKey]:'module.exports=0;'}}),/冲突/);
    pass('登记册数据跟随相对引用，不携带私有配置，不覆盖不同内容',true);
    pass('隔离装配按入口带出新增的两级依赖，循环只装一次且拒绝越界',true);
    const existing = 'regression/local/old.cjs';
    const next = 'regression/local/new.cjs';
    const sub = 'regression/ci-subset.json';
    fs.mkdirSync(path.join(fixture,'regression','local'),{recursive:true});
    const old = JSON.stringify({version:1,total:1,incloud:[existing],localOnly:[]});
    const body = "/* @forge-generated level=4 */\nmodule.exports={name:'local/fixture',run(){return {ok:true}}};";
    fs.writeFileSync(path.join(fixture,sub),old);
    fs.writeFileSync(path.join(fixture,next),body);
    const execute = (...args) => tools.run(...args);
    const refused = execute('scripts/tenonrail-ci-subset.cjs','--write');
    const refusedAdd = execute('scripts/tenonrail-suite-count.cjs','--add',next);
    assert.notEqual(refused.status,0);
    assert.notEqual(refusedAdd.status,0);
    assert.match(refused.stderr,/在册套件缺盘上实物/);
    assert.match(refusedAdd.stderr+refusedAdd.stdout,/在册套件缺盘上实物/);
    assert.equal(fs.readFileSync(path.join(fixture,sub),'utf8'),old);
    const month = path.join(fixture,'docs/_机器账本/册/machine-write/2026-12.jsonl');
    fs.mkdirSync(path.dirname(month),{recursive:true});
    fs.writeFileSync(month,JSON.stringify({raw:{path:existing,why:'clean-unaccounted'}})+'\n');
    const retired = execute('scripts/tenonrail-ci-subset.cjs','--write');
    assert.equal(retired.status,0,retired.stderr);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(fixture,sub),'utf8')).incloud,[next]);
    pass('退役凭据只在机器写账月片也能从派生清单摘除',true);
    fs.unlinkSync(month);
    fs.writeFileSync(path.join(fixture,sub),old);
    fs.writeFileSync(path.join(fixture,existing),body);
    const rewritten = execute('scripts/tenonrail-ci-subset.cjs','--write');
    assert.equal(rewritten.status,0,rewritten.stderr);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(fixture,sub),'utf8')).incloud,[next,existing]);
    pass('现盘缺已登记套件时派生与新增均保留原账，原实物恢复后新旧同步派生',true);
  } catch (error) {
    pass('在册套件缺件演练：'+error.message,false);
  } finally {
    if (path.dirname(fixture) === temp) fs.rmSync(fixture,{recursive:true,force:true});
  }
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/ci-subset', run: run, proveRuntime };
if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}

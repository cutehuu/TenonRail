'use strict';
/* @forge-generated level=4 — 判据锻造机生成；登记时 suite-count 核此标记 */
/**
 * 机械工具主动完成工作不指路：ship-rail申报后自动write、path-rename后自动重建镜像、tool-re（判据锻造机生成；等级 4）
 * 契约：机械工具主动完成工作不指路：ship-rail申报后自动write、path-rename后自动重建镜像、tool-re
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('node:child_process');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const ROOT = repoRoot();
  const lines = []; let ok = true;
  function pass(name, cond, detail) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
    if (!cond) ok = false;
  }

  /* 行为/结构级：核三处机械指路已换成主动完成（读源码字面 + 无旧指路）。 */
  const read = function (rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); };
  const sr = read('scripts/tenonrail-ship-rail.cjs');
  const pr = read('scripts/tenonrail-path-rename.cjs');
  const tr = read('scripts/tenonrail-tool-registry.cjs');
  pass('ship-rail 申报后自动重生成（不指路 --write）',
    /spawnSync\(process\.execPath, \[path\.join\(__dirname, 'tenonrail-ship-rail\.cjs'\), '--write'\]/.test(sr)
    && !/下一步：node scripts\/tenonrail-ship-rail\.cjs --write/.test(sr));
  pass('path-rename 后自动重建镜像（不指路）',
    /'tenonrail-page-build\.cjs'\)[\s\S]{0,20}'--write'/.test(pr)
    && !/下一步：node scripts\/tenonrail-page-build\.cjs/.test(pr));
  const registry = path.join(ROOT,'scripts/tenonrail-tool-registry.cjs');
  const bookPath = path.join(ROOT,'regression/manifests/tenonrail-tools.json');
  const original = fs.readFileSync(bookPath);
  const direct = arg=>spawnSync(process.execPath,[registry,arg],{cwd:ROOT,encoding:'utf8',timeout:10000});
  const blocked = require('../../scripts/lib/tenonrail-exit-codes.cjs').CODES.BLOCKED;
  const sync = direct('--sync');
  const retirement = direct('--delete=scripts/tenonrail-tool-registry.cjs');
  pass('工具登记由已授权中控完整接管，直接同步被拒',
    tr.includes("enterAction(ROOT,'tenonrail-part-catalog',argv)") && tr.includes('return op === full ? sync() : projectIntents(true)')
    && sync.status === blocked && /造零件/.test(sync.stderr || ''));
  pass('直接退役要求转到点名施工口并保留登记册原件',
    retirement.status === blocked && /改机器件/.test(retirement.stderr || '') && fs.readFileSync(bookPath).equals(original));

  // 另一个窗口的临时脚本既不能被无关提交顺带登记，也不能在正式退役账上留下假记录。
  const box=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tool-scope-'));
  if(path.dirname(path.resolve(box))!==path.resolve(require('node:os').tmpdir()) ||
      path.relative(box,fs.realpathSync.native(box)))throw Error('隔离目录重定向');
  try {
    const rel='scripts/tenonrail-window-test.cjs',copy=path.join(box,'scripts/lib/tenonrail-tool-register.cjs');
    fs.mkdirSync(path.dirname(copy),{recursive:true});
    fs.copyFileSync(path.join(ROOT,'scripts/lib/tenonrail-tool-register.cjs'),copy);
    fs.mkdirSync(path.join(box,'regression/manifests'),{recursive:true});
    const regFile=path.join(box,'regression/manifests/tenonrail-tools.json');
    fs.writeFileSync(regFile,'{"tools":{}}');
    fs.writeFileSync(path.join(box,rel),'// temporary');
    const api=require(copy);
    const dry=files=>api.apply(files,{dryRun:true}).done;
    pass('无工具的点名提交不吸收其他窗口的临时文件',dry([]).length===0 && dry(['scripts/lib/tenonrail-tool-register.cjs']).length===0);
    pass('交给登记器的实名工具才纳入，重复及已删件不计',JSON.stringify(dry([rel,rel.replace('/','\\'),'scripts/tenonrail-absent.cjs']))===JSON.stringify([rel]));
    pass('无范围预览可查全盘且未写入',dry(undefined).includes(rel)&&fs.readFileSync(regFile,'utf8')==='{"tools":{}}');
    const {transientRegistration:test}=require(registry);
    const empty='scripts/tenonrail-transient-'+path.basename(box)+'.cjs';
    const entry={refs:1,kind:'core',status:'active',when:'（新登记，待补何时用）'};
    pass('缺 Git 证据和真实在盘件都不撤登记',!test(box,empty,entry)&&!test(box,rel,entry));
    const env={...process.env};
    for(const k of Object.keys(env))if(k.startsWith('GIT_'))delete env[k];
    const git=args=>spawnSync('git',args,{cwd:box,env,encoding:'utf8',windowsHide:true}).status===0;
    const init=git(['init','-q']);
    const same=init&&test(box,empty,entry);
    const tracked=init&&git(['add','--',rel]);
    fs.unlinkSync(path.join(box,rel));
    pass('仅收回无实物、无引用、从未入库的原始自动占位',same && tracked && !test(box,rel,entry)
      && !test(box,empty,{...entry,status:'removed'}) && !test(box,empty,{...entry,when:'真实登记'}));
    fs.mkdirSync(path.join(box,'.tmp'));
    fs.writeFileSync(path.join(box,'.tmp','对话账-回复-验收.md'),empty);
    pass('另一个临时对话提及工具名称不当成调用',test(box,empty,entry));
    fs.writeFileSync(path.join(box,'consumer.cjs'),'// '+path.basename(empty,'.cjs'));
    pass('仍有引用的工具不能认作临时占位',!test(box,empty,entry));
  } finally {
    fs.rmSync(box,{recursive:true,force:true});
  }

  return { name: 'local/tool-selfcomplete', ok: ok, lines: lines };
}
module.exports = { name: 'local/tool-selfcomplete', run: run };

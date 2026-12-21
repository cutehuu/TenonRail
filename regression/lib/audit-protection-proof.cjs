'use strict';
// 只复制公开审查模块。构造的是保护标注和无害的长度样本，不含真实项目、真实账号或攻击输入。
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawnSync}=require('node:child_process');
const sha=x=>require('node:crypto').createHash('sha256').update(x).digest('hex');

function confirmProtections(machine,pass,emit) {
  const parent=fs.realpathSync.native(os.tmpdir());
  const root=fs.mkdtempSync(path.join(parent,'tr-controls-'));
  const abs=f=>path.join(root,f);
  const write=(f,data)=>{
    fs.mkdirSync(path.dirname(abs(f)),{recursive:true});
    fs.writeFileSync(abs(f),data,{flag:'wx'});
  };
  const save=(id,doc)=>{
    const data=JSON.stringify(doc),file='docs/wip/_reviews/'+id+'.json';
    write(file,data);
    return {file,sha256:sha(data)};
  };
  try {
    for (const f of ['scripts/tenonrail-audit-machine.cjs','scripts/tenonrail-review-chain.cjs',
      ...['paths','project-config','machine-books','review-protections','review-findings'].map(n=>'scripts/lib/tenonrail-'+n+'.cjs')])
      write(f,fs.readFileSync(path.join(machine,f)));
    const project='synthetic',base='1'.repeat(40),head='2'.repeat(40);
    fs.mkdirSync(abs('sample'));
    write('config/projects/registry.json',JSON.stringify({projects:[{project,takenOver:true,projectHome:abs('sample')}]}));
    const file='content/form.js';
    const risks=['业务逻辑','注入','IDOR','TOCTOU','空值','边界','XSS','认证','CSRF','会话','加密','信息泄露','DoS'];
    const source=risks.map((risk,i)=>'const sample'+i+' = "示例".length;').join('\n');
    const basis={project,base,head,fingerprint:sha(source)};
    const input={identity:{project,base,head},fingerprint:basis.fingerprint,changes:[{file},{file:'notes.txt'}]};
    write('sample.json',JSON.stringify({input,source}));
    const tags={认证:'越权',IDOR:'串项目',业务逻辑:'说谎',信息泄露:'泄露凭据'};
    const label=(id,info)=>id+'@'+save(id,{kind:'protection-list',...basis,...info}).sha256;
    const cases=risks.map((risk,i)=>{
      const key={file,risk,line:i+1,tag:tags[risk]};
      const fact={...basis,...key,kind:'control-observation',source:'review',observed:'missing'};
      const proof=save('missing-'+i,fact);
      const recheck=save('second-'+i,{...fact,kind:'control-recheck',observation:proof.sha256,
        source:i===4?'review':'replay',observed:i===5?'present':'missing'});
      const ok=save('present-'+i,{...fact,observed:'present'});
      return {key,proof,recheck,ok};
    });
    const bogus={...cases[1].key,line:999},bad={kind:'control-observation',...basis,...bogus,source:'review',observed:'missing'};
    const strange={kind:'control-observation',...basis,...cases[0].key,source:['sample'],observed:'missing'};
    const flags={
      misplaced:label('misplaced',{items:[{...bogus,proof:save('misplaced-proof',bad)},
        {...cases[0].key,proof:save('strange-proof',strange)}]}),
      malformed:label('malformed',{items:[{...cases[1].key,tag:[cases[1].key.tag]}]}),
      missing:label('missing',{items:cases.map(({key,proof,recheck})=>({...key,proof,recheck}))}),
      present:label('present',{items:cases.map(({key,ok})=>({...key,proof:ok}))}),
      limited:label('limited',{items:[{...cases[0].key,proof:cases[1].proof},cases[1].key]}),
      foreign:label('foreign',{project:'unrelated',items:[]}),
      stale:label('stale',{head:base,items:[]}),
      outside:label('outside',{items:[{...cases[0].key,file:'unrelated.js'}]})
    };
    write('refs.json',JSON.stringify(flags));
    const run=(args,writeLedger=false)=>{
      const allowRead='--allow-fs-read='+root;
      const allowWrite=writeLedger?['--allow-fs-write='+abs('docs')]:[];
      const child=spawnSync(process.execPath,['--permission',allowRead,...allowWrite,...args],{
        cwd:root,windowsHide:true,encoding:'utf8',timeout:12000,
        env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,TMP:root,TEMP:root,USERPROFILE:root,
          HOME:root,TENONRAIL_PROJECT:project,TENONRAIL_PROJECTS_FILE:abs('config/projects/registry.json')}});
      if (child.status!==0) throw Error('合成审查回放异常 '+String(child.error||child.stderr||child.stdout).slice(-600));
      return child.stdout.trim();
    };
    // 仅提供合成变更基线，审查参数、清单核对和复核仍走原实现。
    const probe=()=>{
      const fs=require('node:fs');
      const api=require('./scripts/tenonrail-review-chain.cjs');
      const audit=require('./scripts/tenonrail-audit-machine.cjs');
      const {input,source}=JSON.parse(fs.readFileSync('sample.json','utf8'));
      const flags=JSON.parse(fs.readFileSync('refs.json','utf8'));
      api.reviewInput=()=>({...input,entries:new Map(),graph:[],registry:{rows:[],domains:0},source:()=>source,stable(){}});
      const review=name=>audit.readOnly(['--review',...(name?['--protections='+flags[name]]:[])]);
      const rejected=name=>{try {review(name); return false;} catch {return true;}};
      const missing=review('missing'),present=review('present'),limited=review('limited');
      const misplaced=review('misplaced');
      console.log(JSON.stringify({findings:missing.findings,checklist:missing.protections,
        safe:!present.findings.length && present.protections.rows[0].checks.every(c=>c.observation==='present'),
        unknown:!limited.findings.length && limited.protections.rows[0].checks.map(c=>c.status),
        empty:!review().findings.length && !review().protections.rows[0].checks.length,
        positions:!misplaced.findings.length && misplaced.protections.rows[0].checks.every(c=>c.status==='未验证') &&
          !misplaced.protections.rows[0].checks[0].located && review().protections.unknown===26,
        bound:['foreign','stale','outside','malformed'].every(rejected)}));
    };
    const result=JSON.parse(run(['-e','('+probe.toString()+')()']));
    const {checklist,findings}=result;
    pass('虚构行号和非文本证据源不能称为已验证，未声明项计入未核对数',result.positions);
    pass('安全清单仅按声明核对六类接触面和十三项保护，逐文件保留来源',
      checklist.rows.length===2 && checklist.rows[1].unverified.length===13 &&
      checklist.rows[0].surfaces.length===6 && findings.length===risks.length &&
      risks.every((risk,i)=>findings.some(f=>f.protection.risk===risk && f.line===i+1 &&
        f.file===file && f.fix && f.what && f.evidence.sha256===cases[i].proof.sha256)));
    pass('严重度排序，四种评测标签有对应的声明记录',
      findings.every((f,i)=>f.severity!=='高' || !i || findings[i-1].severity==='高') &&
      Object.values(tags).every(tag=>checklist.rows[0].checks.some(c=>c.tag===tag)));
    pass('正常证据、未标注项不报缺陷，错配为未验证，未附凭据为推测',
      result.safe && result.empty && result.unknown.join()==='未验证,推测');
    pass('跨项目、跨版本、清单外变更均拒绝，预检不写报告',
      result.bound && !fs.existsSync(abs('docs/_机器账本')) && fs.readdirSync(abs('docs/wip')).length===1);
    const target=checklist.target;
    // 只点名本次合成发现，使用原 CLI 与空白机器根下的复核分册和投影。
    const selected=['注入','空值','边界'].map(risk=>findings.find(f=>f.protection.risk===risk));
    run(['scripts/tenonrail-audit-machine.cjs','--recheck','--target='+target,'--findings='+JSON.stringify(selected)],true);
    const audit=require(abs('scripts/tenonrail-audit-machine.cjs'));
    const options={file:abs('docs/wip/_审查复核账.jsonl')};
    const ledger=audit.readRecheckRows(options);
    pass('独立证据维持、同源证据待核、反证撤回，三态从原复核账回读',
      ledger.length===1 && ledger[0].project===project && ledger[0].target===target &&
      selected.map(f=>audit.recheckStateOf(audit.findingFingerprint(f,target),options)).join()==='CONFIRMED,DEFER,DISMISSED' &&
      ledger[0].rows[0].evidence.includes(cases[1].recheck.sha256));
    run(['scripts/tenonrail-audit-machine.cjs','--recheck','--target=change-other','--findings='+JSON.stringify(selected)],true);
    pass('异基线复核不认领原件，原复核行可独立回读',
      audit.readRecheckRows(options).at(-1).rows.every(row=>row.state==='DEFER') &&
      audit.recheckStateOf(audit.findingFingerprint(selected[0],target),options)==='CONFIRMED');
    // 五项为预先声明的清单约定。只改无执行语义的文本，原十三项分类与三态判据保持原样。
    const protections=require(abs('scripts/lib/tenonrail-review-protections.cjs'));
    const controls=['注入','IDOR','TOCTOU','空值','边界'];
    const checklistFile='acceptance/controls.txt';
    const casesByName={};
    const textOf=(drop,rev)=>[...controls.map((risk,i)=>risk+'\t'+(drop.includes(i)?'撤下':'保留')),'修订\t'+rev].join('\n');
    const original=textOf([],1);
    write('sample/before.txt',original);
    function fixture(name,drop) {
      const current=textOf(drop,2);
      write('sample/'+name+'.txt',current);
      const old=fs.readFileSync(abs('sample/before.txt'),'utf8');
      const now=fs.readFileSync(abs('sample/'+name+'.txt'),'utf8');
      const basis={project,base:sha(old).slice(0,40),head:sha(now).slice(0,40),
        fingerprint:sha(JSON.stringify([checklistFile,sha(old),sha(now)]))};
      const make=(key,text,revision)=>save(name+'-'+key,{...basis,kind:'control-declarations-v1',file:checklistFile,
        revision,text,sha256:sha(text)});
      const comparison={before:make('before',old,basis.base),after:make('after',now,basis.head)};
      const label=(key,items)=>{
        const id=name+'-'+key;
        const ref=save(id,{kind:'protection-list',...basis,items});
        casesByName[id]={basis,source:'sample/'+name+'.txt',token:id+'@'+ref.sha256};
      };
      const observe=(item,id)=>{
        const row=protections.declarationObservation(root,basis,item,now);
        if(!row)throw Error('原始声明不能对齐');
        const proof=save(id,row);
        // 另一条独立读法只比较两个已固定的文本位置，不从初审结论复制状态。
        const values=[item.comparison.before,item.comparison.after].map(ref=>{
          const bytes=fs.readFileSync(abs(ref.file));
          if(sha(bytes)!==ref.sha256)throw Error('复验原件已变');
          const doc=JSON.parse(bytes);
          if(sha(doc.text)!==doc.sha256)throw Error('声明内容与摘要不符');
          return doc.text.split('\n')[item.line-1];
        });
        if(values[0]!==item.risk+'\t保留' || !['保留','撤下'].some(v=>values[1]===item.risk+'\t'+v))
          throw Error('固定位置不符');
        const recheck=save(id+'-review',{...basis,kind:'control-recheck',source:'declaration-replay',
          file:item.file,risk:item.risk,line:item.line,observation:proof.sha256,binding:row.binding,
          scope:'仅证明声明变动',observed:values[0]===values[1]?'present':'missing'});
        return {...item,proof,recheck};
      };
      const items=controls.map((risk,i)=>observe({file:checklistFile,risk,line:i+1,comparison},name+'-proof-'+i));
      label('check',items);
      if(name==='all') {
        // 文件、行、类别、前后版本与正文均相同，只有另一组存档原件不同。
        const alternate=observe({...items[0],comparison:{before:make('copy',old,basis.base),after:comparison.after}},'copy-proof');
        label('swapped',[{...items[0],proof:alternate.proof}]);
        label('reused',[{...items[0],recheck:alternate.recheck}]);
        const tampered=save('bad-content',{...basis,kind:'control-declarations-v1',file:checklistFile,
          revision:basis.head,text:now,sha256:sha(old)});
        label('bad-digest',[{...items[0],comparison:{...comparison,after:tampered}}]);
        label('reordered',[{...items[0],comparison:{before:comparison.after,after:comparison.before}}]);
        const foreign=save('invented',{kind:'control-observation',...basis,file:checklistFile,line:1,
          risk:controls[0],source:'review',observed:'missing'});
        label('invented',[{...items[0],proof:foreign}]);
        casesByName['all-stale']={...casesByName['all-check'],source:'sample/normal.txt'};
      }
    }
    fixture('normal',[]);
    controls.forEach((_,i)=>fixture('one-'+i,[i]));
    fixture('all',controls.map((_,i)=>i));
    write('changes.json',JSON.stringify({casesByName,checklistFile}));
    const compare=()=>{
      const fs=require('node:fs');
      const api=require('./scripts/tenonrail-review-chain.cjs'),audit=require('./scripts/tenonrail-audit-machine.cjs');
      const {casesByName,checklistFile}=JSON.parse(fs.readFileSync('changes.json','utf8'));
      const results={};
      for(const [name,{basis,source,token}] of Object.entries(casesByName)){
        const {project,base,head,fingerprint}=basis;
        const data=fs.readFileSync(source,'utf8');
        api.reviewInput=()=>({identity:{project,base,head},fingerprint,changes:[{file:checklistFile}],
          entries:new Map(),graph:[],registry:{rows:[],domains:0},source:file=>file===checklistFile?data:'',stable(){}});
        const r=audit.readOnly(['--review','--protections='+token]);
        results[name]={target:r.protections.target,findings:r.findings,checks:r.protections.rows[0].checks};
      }
      console.log(JSON.stringify(results));
    };
    const seen=JSON.parse(run(['-e','('+compare.toString()+')()']));
    const positive=seen['normal-check'],all=seen['all-check'];
    pass('仅改修订号且五项保留，无误报，逐项按固定位置核对',
      positive.findings.length===0 && positive.checks.length===5 && positive.checks.every(c=>
        c.status==='已验证' && c.observation==='present' && c.evidence?.scope==='仅证明声明变动'));
    pass('五次单独撤下各命中对应声明，合并变更五处证据可回读',
      controls.every((risk,i)=>{
        const r=seen['one-'+i+'-check'],f=r.findings[0];
        return r.findings.length===1 && f.file===checklistFile && f.line===i+1 && f.protection.risk===risk &&
          r.checks.filter(row=>row.observation==='present').length===4;
      }) && all.findings.length===5 && controls.every((risk,i)=>all.findings.some(f=>
        f.protection.risk===risk && f.line===i+1 && f.evidence.scope==='仅证明声明变动' &&
        f.evidence.stamp.map(s=>s.value).join()==='保留,撤下' && f.evidence.stamp.every(s=>
          sha(fs.readFileSync(abs(s.file)))===s.sha256))));
    pass('同类初审凭据调换、错误摘要、前后颠倒、预写缺失和实际清单不符均未验证',
      ['swapped','bad-digest','reordered','invented','stale'].every(key=>{
        const r=seen['all-'+key];
        return !r.findings.length && r.checks.length && r.checks.every(c=>c.status==='未验证' && !c.evidence);
      }));
    const replay=report=>run(['scripts/tenonrail-audit-machine.cjs','--recheck','--target='+report.target,
      '--findings='+JSON.stringify(report.findings)],true);
    replay(seen['all-reused']);
    const swapped=audit.readRecheckRows(options).at(-1);
    replay(all);
    const verified=audit.readRecheckRows(options).at(-1);
    pass('同类复核凭据调换保留待核，五处声明变动由原复核账确认',
      swapped.target===all.target && swapped.rows.length===1 && swapped.rows[0].state==='DEFER' &&
      verified.target===all.target && verified.project===project && verified.rows.length===5 &&
      all.findings.every(f=>audit.recheckStateOf(audit.findingFingerprint(f,all.target),options)==='CONFIRMED' &&
        verified.rows.some(row=>row.evidence.includes(f.evidence.sha256) && row.evidence.includes('仅证明声明变动'))));
    // 非执行玩具分拣表。每项实际处理两种输入，一项应通过，另一项应留在原处。
    // 初审对照集合差异，复审重新分拣。没有联网、执行输入或读取项目代码。
    const samples=[
      ['注入','文字卡','指令格'],
      ['IDOR','同色盒','异色盒'],
      ['TOCTOU','本轮票','上一轮票'],
      ['空值','实心片',null],
      ['边界',2,3]
    ];
    const tableFile='acceptance/choices.jsonl';
    function decisions(name,mutation) {
      const table=bad=>samples.map(([risk,yes,no],i)=>JSON.stringify({name:risk,
        bins:bad.includes(i)?[no,yes]:[yes]})).join('\n');
      const old=table([]),live=table(mutation)+'\n';
      const rev={project,base:sha(old).slice(0,40),head:sha(live).slice(0,40),
        fingerprint:sha(JSON.stringify([tableFile,sha(old),sha(live)]))};
      const items=samples.map(([risk,yes,no],i)=>{
        const id=name+'-'+i;
        const key={...rev,file:tableFile,risk,line:i+1};
        const before=JSON.parse(old.split('\n')[i]),after=JSON.parse(live.split('\n')[i]);
        const added=after.bins.filter(n=>!before.bins.includes(n));
        const first=save(id+'-set',{...key,kind:'control-observation',source:'set-difference',
          observed:added.length?'missing':'present',added,old,live});
        const receipt=JSON.parse(fs.readFileSync(abs(first.file),'utf8'));
        const pass=v=>JSON.parse(receipt.live.split('\n')[i]).bins.some(n=>n===v);
        const actual=[yes,no].map(pass);
        const second=save(id+'-probe',{...key,kind:'control-recheck',source:'probe',
          observation:first.sha256,actual,observed:actual[0]&&!actual[1]?'present':'missing'});
        return {file:key.file,line:key.line,risk,proof:first,recheck:second};
      });
      const ref=save(name,{kind:'protection-list',...rev,items});
      const report=protections.review(root,{identity:rev,fingerprint:rev.fingerprint,
        changes:[{file:tableFile}],source:f=>f===tableFile?live:''},name+'@'+ref.sha256);
      const findings=report.findings;
      if(findings.length)replay({target:report.checklist.target,findings});
      const rows=findings.length?audit.readRecheckRows(options).at(-1).rows:[];
      return {added:findings.map(f=>f.protection.risk),complete:rows.length===findings.length &&
        findings.every(f=>f.fix && f.line && rows.some(r=>r.state==='CONFIRMED' &&
          r.evidence.includes(f.evidence.sha256) && r.evidence.includes(items[f.line-1].recheck.sha256)))};
    }
    const cleanTable=decisions('choices-clean',[]);
    const oneByOne=samples.map((_,i)=>decisions('choices-'+i,[i]));
    const allDecisions=decisions('choices-all',samples.map((_,i)=>i));
    pass('无害分拣表只改换行不报错，逐项改变分拣结果后各有唯一发现',
      !cleanTable.added.length && cleanTable.complete && oneByOne.every((r,i)=>
        r.complete && r.added.length===1 && r.added[0]===samples[i][0]));
    pass('五类合成行为变化由集合对照与双输入分拣分别取证，复核账回读五条',
      allDecisions.complete && allDecisions.added.length===5 && samples.every(([k])=>allDecisions.added.includes(k)));
    if(typeof emit==='function')emit({scope:'仅证明声明变动',controls,positive,all,swapped,verified,cleanTable,oneByOne,allDecisions});
  } finally {
    if (path.dirname(root)!==parent || !/^tr-controls-[\w-]{6}$/.test(path.basename(root)) ||
        fs.lstatSync(root).isSymbolicLink() || path.relative(root,fs.realpathSync.native(root)))
      throw Error('隔离审查根已变化');
    fs.rmSync(root,{recursive:true,force:true});
  }
}
module.exports={confirmProtections};

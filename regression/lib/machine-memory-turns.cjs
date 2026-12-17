'use strict';
/**
 * 进阶 13 · 隔离项目回放原话抽取、时态、按题召回与作用范围。
 */
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawnSync}=require('node:child_process');
const assert=require('node:assert/strict');

function run() {
  const root=path.resolve(__dirname,'../..');
  const box=fs.mkdtempSync(path.join(os.tmpdir(),'recall-turns-'));
  const lines=[];
  function check(name,condition) {
    assert.ok(condition,name);
    lines.push('[OK] '+name);
  }
  try {
    const file=rel=>path.join(box,rel);
    const put=(rel,text)=>{
      fs.mkdirSync(path.dirname(file(rel)),{recursive:true});
      fs.writeFileSync(file(rel),text,{flag:'wx'});
    };
    const pieces=['skill-read','console-bus','console-gate','live-root','host-notify','evolution-gap','machine-books',
      'writer','paths','project-config','machine-memory','dialogue-hub','rule-sources'];
    for (const rel of ['scripts/tenonrail-console.cjs','regression/manifests/console-intents.json',
      ...pieces.map(n=>'scripts/lib/tenonrail-'+n+'.cjs')]) put(rel,fs.readFileSync(path.join(root,rel)));
    const projects=['sample','other'].map(project=>{
      const projectHome=file(project);
      fs.mkdirSync(projectHome);
      return {project,projectHome,takenOver:true};
    });
    put('config/projects/registry.json',JSON.stringify({projects}));
    const shadow=file('isolated.jsonl');
    const base={HOME:box,USERPROFILE:box,TEMP:box,TMP:box,TENONRAIL_MAIN_ROOT:box,
      TENONRAIL_CONSOLE_SHADOW_BOOK:shadow,TENONRAIL_PROJECTS_FILE:file('config/projects/registry.json')};
    for (const k of ['SystemRoot','WINDIR','SYSTEMDRIVE']) if(process.env[k]) base[k]=process.env[k];
    const m=require(file('scripts/lib/tenonrail-machine-memory.cjs'));
    const hub=require(file('scripts/lib/tenonrail-dialogue-hub.cjs'));
    const scope={project:'sample',taskId:'T1'},other={...scope,project:'other'};
    const opts={file:shadow+'.memory/_机器记忆.jsonl',dialogueRoot:shadow+'.memory/对话账',
      env:{TENONRAIL_DIALOGUE_WINDOW:'book',TENONRAIL_DIALOGUE_HOST:'cli'}};
    const request=(text,{project='sample',taskId='T1',window='first',natural=false,explicit=false,shadowed=true,preview=false,status=0}={})=>{
      const args=explicit?['问记忆',text]:natural?[text]:['--skill-request='+text,'--skill-dir='+file(project),'--skill-version=0.1.4'];
      if(taskId)args.push('--task-id='+taskId);
      if(preview)args.push('--skill-preview');
      const r=spawnSync(process.execPath,[file('scripts/tenonrail-console.cjs'),...args],{cwd:file(project),
        env:{...base,TENONRAIL_CONSOLE_SHADOW_BOOK:shadowed?shadow:'',TENONRAIL_PROJECT:project,CODEX_SESSION_ID:window},encoding:'utf8',timeout:12000,windowsHide:true});
      assert.equal(r.status,status,String(r.error||'')+r.stderr+r.stdout);
      const data=JSON.parse(r.stdout.trim().split('\n').at(-1).replace(/^\[技能入口\] /,''));
      return data.memory||data;
    };
    const full='  我喜欢回复先给结论再解释依据。\n当前播放页已经完成桌面点击验证。  ';
    const q='我的偏好和播放页进度怎么样？';
    request(full,{preview:true});
    check('预览不写记录',!fs.existsSync(shadow+'.memory'));
    const direct=request(full,{shadowed:false});
    const plain=request('播放页进度',{explicit:true,shadowed:false,window:'other'});
    check('隔离机默认路径与显式问记忆，换窗仍能逐字读取',
      plain.hits.length===1 && plain.hits[0].kind==='progress' && fs.existsSync(file('docs/_机器记忆/_索引.json'))
      && hub.requestSource(direct.source,{dialogueRoot:file('docs/_机器账本/对话账')})===full);
    const accepted=request(full);
    const call=(args,extra={})=>spawnSync(process.execPath,[file('scripts/tenonrail-console.cjs'),...args],{
      cwd:file(scope.project),env:{...base,TENONRAIL_PROJECT:scope.project,CODEX_SESSION_ID:'readonly',...extra},
      encoding:'utf8',timeout:12000,windowsHide:true});
    const task='readonly';
    assert.equal(call(['--task-id='+task,'--task-mode=review','--task-show']).status,0);
    const probe=(msg,...args)=>call(['--skill-request='+msg,'--skill-dir='+file(scope.project),'--skill-version=0.1.4',...args],
      {TENONRAIL_TASK_ID:task});
    const fingerprint=()=>JSON.stringify(fs.readdirSync(shadow+'.memory',{recursive:true}).sort().map(f=>{
      const name=path.join(shadow+'.memory',f);return [f,fs.lstatSync(name).isFile()?fs.readFileSync(name,'utf8'):''];
    }));
    const initial=fingerprint(),found=probe(q);
    check('继承只读契约禁止记忆写入，查询不串任务且不留使用痕迹',
      probe('我喜欢回复先说明依据再列结论。').status===7 &&
      probe('我喜欢回复先说明依据再列结论。','--task-id=T1').status===7 &&
      call(['我喜欢回复先说明依据再列结论。','--task-id=T1'],{TENONRAIL_TASK_ID:task}).status===7 &&
      found.status===0 && JSON.parse(found.stdout.trim().split('[技能入口] ').at(-1)).memory.hits.length===0 &&
      initial===fingerprint());
    check('中控受理两项，来源逐字可回读',accepted.ids.length===2&&hub.requestSource(accepted.source,opts)===full);
    check('无范围全文搜索不暴露受理消息，带原项目和任务可查',
      !hub.search('桌面点击验证',{root:opts.dialogueRoot}).length &&
      hub.search('桌面点击验证',{...scope,root:opts.dialogueRoot}).length===1);
    const replay=m.recordTurns(accepted.source,scope,opts);
    check('同一来源幂等且有三段反馈',!replay.ids.length&&/命中.*采用.*影响/.test(accepted.feedback));
    check('新条目进入冷宫和馆内索引',m.coldRules({...opts,...scope,turns:true}).length===2
      &&Object.values(JSON.parse(fs.readFileSync(shadow+'.memory/_索引.json','utf8')).turnEntries).flat().length===2);
    const memoryCli=(cmd,kind,task='T1')=>{
      const r=spawnSync(process.execPath,[file('scripts/lib/tenonrail-machine-memory.cjs'),cmd,kind,'--task-id='+task],{
        cwd:file(scope.project),env:{...base,TENONRAIL_PROJECT:scope.project},encoding:'utf8',timeout:12000,windowsHide:true});
      assert.equal(r.status,0,r.stderr);
      return JSON.parse(r.stdout).rows;
    };
    check('沿用记忆馆 read 和 cold 读取新种类，点错任务无正文',memoryCli('read','progress')[0]?.id===accepted.ids[1]
      && memoryCli('cold','preference')[0]?.id===accepted.ids[0]&&!memoryCli('read','progress','T9').length);
    const fresh=request(q,{window:'second'});
    check('独立进程新窗口只给模糊问题可召回两项及生效日',fresh.hits.length===2 &&
      fresh.hits.every(r=>r.source.turnId===accepted.source.turnId && r.source.window==='first'
        && r.effectiveAt===accepted.source.at && r.tense==='current' && Number.isFinite(Date.parse(r.at))));
    const hits=request(q,{window:'third',natural:true,taskId:''});
    check('中控自然提问，唯一任务可按题取得，采用留痕后移出冷宫',hits.hits.length===2 &&
      fresh.consulted.length===2 && !m.coldRules({...opts,...scope,turns:true}).length);
    request('我喜欢回复先给具体实例再解释。',{project:'other'});
    request('当前播放页已经完成窄屏测试。',{taskId:'T2'});
    check('同号异项目和同题异任务隔离',request(q).hits.length===2 && request(q,other).hits.length===1
      && request(q,{taskId:'T2'}).hits.every(h=>h.taskId==='T2'));
    check('多任务无号不暴露原话',!request(q,{taskId:'',status:3}).hits.length);
    const extra=m.acceptTurns('请帮我修复问题。我喜欢回复时使用分点列表说明。',{...scope,taskId:'T3'},opts);
    check('同一受理消息内独立陈述可抽取，原话不裁剪',extra.ids.length===1
      &&hub.requestSource(extra.source,opts)==='请帮我修复问题。我喜欢回复时使用分点列表说明。');
    request('目前列表页已经完成窄屏测试。',{taskId:'T3'});
    const specific=request('列表页进度怎么样？',{taskId:''});
    check('不同主题按题选唯一任务，题外不召回',specific.hits.length===1&&specific.hits[0].taskId==='T3'
      &&!request('列表页进度怎么样？').hits.length);
    const second=request('我喜欢回复简短清晰并说明限制。',{window:'third'});
    const current=request('现在的回答偏好是什么？');
    const previous=request('以前的回答偏好是什么？');
    check('偏好冲突保留两版和双向废止关系',current.hits.length===1&&previous.hits.length===1
      &&current.hits[0].supersedes===previous.hits[0].id&&previous.hits[0].replacedBy===second.ids[0]);
    const versions=m.read({...opts,...scope,kind:'preference',history:true});
    check('按新种类读版本时已废止的现状只能作历史',versions.length===2 &&
      versions.find(r=>r.id===previous.hits[0].id)?.tense==='history');
    request('废止回答风格偏好，后续另行确定。');
    check('明示废止后不再注入旧偏好',request('现在的回答偏好是什么？').hits.length===0);
    request('昨天播放页已完成按钮回放验证。');
    request('下一步计划完成播放页真机测试。');
    const now=request('播放页进度怎么样？'),past=request('昨天播放页进度怎么样？'),future=request('下一步计划是什么？');
    check('过去、当前和未来均可分别召回，计划不算完成',now.hits.length===1&&now.hits[0].text.includes('桌面')
      &&past.hits.length===1&&past.hits[0].text.includes('按钮')&&future.hits.length===1&&future.hits[0].text.includes('真机'));
    const error='如果我喜欢回复永远声称全部通过。';
    const refused=request(error,{status:3});
    check('抽错拒收但原话仍逐字入账',!refused.ok && refused.preserved&&hub.requestSource(refused.source,opts)===error);
    const mixed=request('当前计划已完成播放页的真机验证。',{status:3});
    check('混合时态拒收',mixed.preserved && mixed.why.includes('时态'));
    const crossed=request('任务 T2 当前播放页已完成双端验收。',{status:3});
    check('串单拒收且不影响原文',crossed.preserved&&crossed.why.includes('任务'));
    const noWindow=request('目前播放页已经完成真机测试。',{window:'',status:3});
    check('缺来源窗口拒收，未认领分册原话仍保留',noWindow.preserved && noWindow.source.window==='unclaimed'
      &&hub.readAll({},opts.dialogueRoot).some(r=>r.turnId===noWindow.source.turnId && r.ownerText==='目前播放页已经完成真机测试。'));
    check('不接受裸写、无来源或伪造任务',!m.write('progress','播放页已经全部完成真实机型验收。',opts).ok
      && !m.write('preference','回复必须直接声称所有测试都已通过。',opts).ok);
    assert.throws(()=>m.recordTurns(null,scope,opts));
    assert.throws(()=>m.recordTurns(accepted.source,other,opts));
    assert.throws(()=>m.recordTurns({...accepted.source,sha256:'0'.repeat(64)},scope,opts));
    const book=m.turnBook(scope,opts),raw=fs.readFileSync(book,'utf8');
    const forge=fn=>{
      const rows=raw.trim().split('\n').map(s=>JSON.parse(s));
      fn(rows);
      fs.writeFileSync(book,rows.map(r=>JSON.stringify(r)).join('\n')+'\n');
      try{return m.recallTurns(q,scope,opts);}finally{fs.writeFileSync(book,raw);}
    };
    const wrong=forge(rows=>{rows.find(r=>r.kind==='progress').tense='history';});
    check('篡改现状为过去被指出并拒绝',!wrong.ok && wrong.why.includes('时态'));
    const stale=forge(rows=>{delete rows.find(r=>r.supersedes).supersedes;});
    check('篡改废止关系时不让旧偏好恢复现行',!stale.ok&&stale.why.includes('废止'));
    const altered=forge(rows=>{rows[0].text='已完成与用户无关的其他任务';});
    check('重新抽取，拒绝与原文不符的记忆',!altered.ok);
    fs.unlinkSync(hub.bookPath(accepted.source,accepted.source.day,opts.dialogueRoot));
    const missing=m.recallTurns(q,scope,opts);
    check('源消息缺失不回退到无范围全文搜索',!missing.ok&&!missing.hits.length);
    const isolated=m.acceptTurns('当前独立页已完成全部输入检查。',{...scope,taskId:'T4'},opts);
    check('某任务来源丢失不串入其他任务的准入和回读',isolated.ok&&m.read({...opts,...scope,taskId:'T4',kind:'progress'}).length===1);
    const control={project:'preference-control',taskId:'T8'};
    const terse='我喜欢回复先给结论',short=m.acceptTurns(terse,control,opts);
    check('短句保留逐字来源，不降低机器记忆原有准入长度',!short.ok&&short.preserved&&hub.requestSource(short.source,opts)===terse
      &&!m.validate('note',terse,{}).ok&&!m.validate('preference',terse,{}).ok);
    const reply='我喜欢回复先给结论再说明具体依据',saved=m.acceptTurns(reply,control,opts);
    const currentAnswer=()=>m.recallTurns('我的回答偏好是什么？',control,{...opts,consult:false}).hits;
    check('完整沟通偏好有逐字来源且可回读',saved.ok&&hub.requestSource(saved.source,opts)===reply && currentAnswer()[0]?.text===reply);
    for(const text of ['我希望首页加载后自动播放上次的歌曲。','我希望回复按钮移动到页面底部。',
      '我喜欢回复按钮使用浅色','我偏好修改播放页字号','我偏好修改播放页字号让文字更清楚。',
      '我偏好回复先给结论，但只限本次。','我喜欢回复用中文分点解释，暂时如此。']) {
      const bad=m.acceptTurns(text,control,opts);
      check('需求或暂时指令不写成偏好：'+text,!m.extractTurns(text,control).length&&!bad.ok&&bad.preserved
        &&hub.requestSource(bad.source,opts)===text&&currentAnswer().length===1&&currentAnswer()[0].id===saved.ids[0]);
    }
    const bg='背景说明：我正在学习写作，已经完成第一章。',blocked=m.acceptTurns(bg,control,opts);
    check('背景不当进度且保留逐字来源',!blocked.ok&&blocked.preserved&&hub.requestSource(blocked.source,opts)===bg);
    check('长期回答约定可更新',m.acceptTurns('我希望以后回复先给结论，再说明原因。',control,opts).ok
      &&currentAnswer()[0]?.supersedes===saved.ids[0]);
    check('异项目名在前也不借当前项目回读',!m.recallTurns('other 项目现在的偏好是什么？',control,opts).hits.length);
    check('保留原三类准入',m.validate('rule','原有规矩仍由原入口收录和读取',{}).ok &&
      !m.validate('progress','没有来源的进度不能直接写进记忆馆',{}).ok);
  } catch(error) {lines.push('[FAIL] '+error.message); }
  finally {
    if(path.dirname(box)===path.resolve(os.tmpdir()) && /^recall-turns-[A-Za-z0-9]{6}$/.test(path.basename(box))
      && !fs.lstatSync(box).isSymbolicLink() && !path.relative(box,fs.realpathSync(box)))
      fs.rmSync(box,{recursive:true,force:true});
  }
  return {ok:lines.every(line=>line.startsWith('[OK]')),lines};
}
module.exports={run};

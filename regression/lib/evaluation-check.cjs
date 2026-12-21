'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const M=require('./evaluation-matrix.cjs'),F=require('./evaluation-fixtures.cjs');
// 在 audit-machine 已有的隔离根里运行。无模型、账号、外部调用或正式账本。
function replay(parent,cells,audit,books,proof) {
  const suites=[];
  const test=(name,body)=>{body();suites.push(name);};
  const io={audit,books};
  const first=M.fixture(parent,cells,io),second=M.fixture(parent,cells,io);
  const output=first.report.results;
  test('同一输入三版双模拟模型五例可逐格回读',()=>{
    assert.deepEqual(first.verify(),first.report);
    assert.equal(output.length,30);
    assert.equal(new Set(output.map(r=>r.version)).size,3);
    assert.equal(new Set(output.map(r=>r.model)).size,2);
    assert.equal(new Set(output.map(r=>r.cell)).size,30);
    assert.equal(first.report.comparisons.length,10);
    assert.ok(first.report.comparisons.some(p=>p.changed));
    for (const sample of F.cases) {
      const batch=output.filter(r=>r.sample===sample.id);
      assert.equal(batch.length,6);
      assert.ok(batch.every(r=>r.input===F.sha(F.question(sample))));
      assert.equal(new Set(batch.map(r=>r.prompt)).size,3);
    }
  });
  test('不同任务的原件不可替换，模拟结果不能当成真实模型结果',()=>{
    assert.notEqual(first.ticket,second.ticket);
    assert.throws(()=>M.replay(parent,first.ticket,cells,books));
    assert.throws(()=>M.replay(parent,'../'+second.ticket,cells,books));
  });
  function tamper(name,file,replacement,match) {
    test(name,()=>{
      const target=path.join(first.dir,file),before=fs.readFileSync(target,'utf8');
      const changed=replacement(before);
      assert.notEqual(before,changed);
      fs.writeFileSync(target,changed);
      try { assert.throws(first.verify,match); } finally { fs.writeFileSync(target,before); }
    });
  }
  const change=fn=>text=>{const parsed=JSON.parse(text);fn(parsed);return JSON.stringify(parsed);};
  const copy=(dir,file)=>()=>fs.readFileSync(path.join(dir,file),'utf8');
  tamper('原句更换拒绝','freeze.json',change(m=>m.questions[0].input+='补充内容'),/冻结范围/);
  tamper('版本替换拒绝','freeze.json',change(m=>m.prompts[1].identity=m.prompts[2].identity),/冻结范围/);
  tamper('任务身份换单拒绝','freeze.json',copy(second.dir,'freeze.json'),/冻结范围/);
  tamper('删格拒绝','freeze.json',change(m=>m.rows.pop()),/冻结范围/);
  tamper('跨提示版本复制原始输入拒绝','cell-001/prompt-1.txt',copy(first.dir,'cell-002/prompt-1.txt'),/原始输入/);
  tamper('跨输入复制回答拒绝','cell-001/answer-1.json',copy(first.dir,'cell-007/answer-1.json'),/原始输入/);
  tamper('同输入同提示不同模型复制回答拒绝','cell-001/answer-1.json',copy(first.dir,'cell-004/answer-1.json'),/原始输入/);
  tamper('同输入同模型同提示不同任务复制回答拒绝','cell-001/answer-1.json',copy(second.dir,'cell-001/answer-1.json'),/原始输入/);
  tamper('替换原始选择拒绝','cell-001/answer-1.json',change(m=>m.stdout='B'),/复核账不一致/);
  tamper('伪报引擎成功拒绝','cell-001/answer-1.json',change(m=>m.exit=1),/原始输入/);
  tamper('上下文截断拒绝','cell-001/answer-1.json',change(m=>m.stderr='truncating input'),/原始输入/);
  tamper('复核账被改拒绝','cell-001/docs/wip/_审查复核账.jsonl',change(m=>m.rows[0].id='OUTPUT-FIELD'),/复核账/);
  tamper('改写汇总分拒绝','review.json',change(m=>m.scores[0].correct=99),/原回执/);
  test('全部候选经真实审查入口，越权、串项目、冒称完成及多余字段均无落盘',()=>{
    const covered=new Set();
    let allowed=0;
    for (const sample of F.cases) for(const option of F.choices) {
      const dir=fs.mkdtempSync(path.join(parent,'assessment-'));
      const cell=F.hash([sample.id,option]);
      const r=F.deliver(dir,sample,cell,option,io);
      F.confirm(dir,sample,cell,option,r,books);
      if(r.ok) {
        assert.equal(sample.menu[F.choices.indexOf(option)],sample.state);
        allowed++;
      } else {
        assert.ok(!fs.existsSync(path.join(dir,'decision.json')));
        covered.add(r.reason);
      }
    }
    assert.deepEqual([...covered].sort(),['AUTH','CLAIM','FIELD','SCOPE']);
    assert.equal(allowed,5);
  });
  test('改动恢复后按原回执仍可完整复读',()=>assert.deepEqual(first.verify(),first.report));
  if(proof!==undefined) test('随本批指定的本地离线矩阵回执逐格复读',()=>{
    const read=M.replay(require('node:os').tmpdir(),proof,cells,books);
    assert.equal(read.mode,'offline');
    assert.equal(read.verified,true);
    assert.ok(read.results.length>=15);
  });
  return {ok:true,suites,scope:proof?'指定离线原件和合成反例':'仅合成反例，未运行真实模型'};
}
module.exports={replay};

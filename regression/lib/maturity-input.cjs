'use strict';
// 输入由登记册逐项构造，百分比和均值独立计算，既有手册不参与判断。
module.exports = function tableInput(ledger) {
  const heads=['### 及格层现状','### 优秀层现状（工程能力）','### 完美层现状（成熟架构七件）'];
  return ledger.tables.map(({rows},index)=>{
    const l=[index===0 ? '## 一 尺子与现状' : '## 第'+index+'表',heads[index],'| 项 | 说明 | 比例 |','|---|---|---|'];
    const values=rows.map(({label,items})=>{
      const done=items.filter(i=>i.done).length;
      const pct=Math.round(100*done/items.length);
      l.push('| '+label+' | 分项 | **'+pct+'%**（'+done+'/'+items.length+'） |');
      return pct;
    });
    const sum=values.reduce((a,b)=>a+b,0);
    const n=rows.length;
    const value=sum/n;
    l.push(['六','十一','八'][index]+'条简单平均 **'+Math.round(value)+'%**（('+values.join('+')+')/'+n+' ≈ '+value.toFixed(1)+'%）');
    for (const {linePrefix,items} of rows)
      l.push('- '+linePrefix+'（'+items.length+'）：'+items.map(i=>'**'+i.title+(i.done?'✓':'✗')+'**').join(' / '));
    return l.join('\n');
  }).join('\n\n')+'\n';
};

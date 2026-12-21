'use strict';
// 发版预检：读取目标仓库的 Git 提交和声明的产品范围，校验冻结输入。
const fs = require('node:fs');
const path = require('node:path');

function frozenSource(root,snapshot,admitted,surface,gitAt) {
  const head = snapshot.head || admitted;
  if (!/^[0-9a-f]{40}$/.test(head || '') || (admitted && admitted!==head)) throw Error('预检缺与本轮核准一致的冻结 SHA');
  if (snapshot.iso==='1' && !snapshot.read) throw Error('预检缺本轮冻结检出目录');
  const source = fs.realpathSync(snapshot.read || root);
  const read = (where,args)=>{const r=gitAt(where,args);if(r.status!==0)throw Error('无法回读冻结检出');return r.stdout.trim();};
  const common = where=>fs.realpathSync(path.resolve(where,read(where,['rev-parse','--git-common-dir'])));
  if (common(source)!==common(root) || read(source,['rev-parse','HEAD'])!==head) throw Error('冻结检出不属于本仓或 HEAD 已变');
  const inputs = [...surface.PRODUCT_PREFIXES,...surface.PRODUCT_EXACT,'scripts/','regression/local/'];
  if (read(source,['diff','--name-only','--no-ext-diff',head,'--',...inputs])) throw Error('冻结执行件或产品件已经偏离核准 Git 提交');
  if (source===fs.realpathSync(root)) {
    const changed = read(root,['status','--porcelain','-z','--untracked-files=all','--',...surface.PRODUCT_PREFIXES,...surface.PRODUCT_EXACT]);
    if (changed) throw Error('非隔离检出的产品与核准 Git 提交不一致');
  }
  return {root:source,head};
}

module.exports = { frozenSource };

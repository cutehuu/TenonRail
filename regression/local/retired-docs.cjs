'use strict';
/**
 * 防红：下线文档必须带横幅与指路（2026-11-23）
 *
 * 主人点的问题："这两个东西好像没跟着更新，如果是常驻文档就要随时更新，如果不是就下线。"
 * 病根：文档没有"生命周期"这个字段——写的时候是当时的真源，代码改了没人回头改它，
 * 于是它继续以"参考"的身份误导后来人（今天这两份里有一条正好和现行规则**相反**：
 * 旧文写"快照发版 resume 不强制 --allow-head-change、续跑复用快照"，而现行是 head 漂移**禁止** resume）。
 *
 * 机器规则（本件）：`RETIRED` 名单里的文档必须
 *   ① 顶部有 `⛔ 已下线` 横幅；② 横幅里有 `现行权威` 指路；③ 指路的文件真的在盘上。
 * 新下线一份文档 ⇒ 加进 RETIRED；忘了打横幅 ⇒ 提交时红。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

/* 下线清单：路径 → 现行权威（多于一个也行）。
   2026-11-23 主人补一条硬规则：**下线文档必须收进归档目录，不许留在 docs/ 根目录**——
   留在根目录的"已下线"仍会被当成现行参考读（今天两份就是这样）。 */
const RETIRED = {
  'docs/归档待办/05-归档待办-鲁班锁-快照发版手册-下线-2026-11-21.md': [
    'docs/鲁班锁-发版机技术手册-2026-11-18.md',
    'docs/参考/03-参考-鲁班锁-架构机运转与自进化体系盘点-2026-11-23.md',
    'AGENTS.md',
  ],
  'docs/归档待办/05-归档待办-鲁班锁-快照发版非git资源清单-下线-2026-11-21.md': [
    'docs/鲁班锁-发版机技术手册-2026-11-18.md',
    'docs/wip/待办-2026-11-23-全量清单.md',
  ],
};

function archivedDoc(rel, root = ROOT) {
  const { gitAt } = require('../../scripts/lib/tenonrail-project-git.cjs');
  const own = gitAt(root, ['show', 'HEAD:' + rel]);
  if (own.status === 0) return { text: own.stdout, tracked: true };
  if (root !== ROOT) return { text:'', tracked:false };
  const project = require('../../scripts/lib/tenonrail-project-config.cjs').project();
  const product = project.projectHome;
  if (path.resolve(product) === path.resolve(ROOT)) return { text: '', tracked: false };
  const frozen = String(process.env.TENONRAIL_SHIP_READ_PRODUCT_HEAD || '');
  const head = frozen || 'HEAD';
  if (frozen && !/^[a-f0-9]{40}$/.test(frozen)) return { text: '', tracked: false };
  const read = gitAt(product, ['show', head + ':' + rel]);
  return { text: read.status === 0 ? read.stdout : '', tracked: read.status === 0 };
}


function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const enabled = require('../lib/project-cases.cjs').productCases('retired-docs');
  const book = enabled ? RETIRED : {'docs/归档待办/retired.md':['docs/current.md']};
  const keys = Object.keys(book);
  if (!enabled) lines.push('[INFO] 原项目的归档清单不适用，实测已提交归档、工作区副本和未提交反例');
  pass('下线清单非空（' + keys.length + ' 份）', keys.length > 0);
  /* 新增硬规则（2026-11-23）：下线文档必须在归档目录里，根目录不放 */
  const notArchived = keys.filter(function (k) { return !/^docs\/(归档待办|历史方案|归档参考)\//.test(k); });
  pass('① 下线文档都在归档目录（不许留 docs/ 根目录）', notArchived.length === 0, notArchived.join(', '));
  const rootLeft = fs.readdirSync(path.join(ROOT,'docs'),{withFileTypes:true})
    .filter(f=>f.isFile() && /\.md$/.test(f.name))
    .filter(f=>/⛔ 已下线/.test(fs.readFileSync(path.join(ROOT,'docs',f.name),'utf8').split(/\r?\n/).slice(0,30).join('\n')))
    .map(f=>f.name);
  pass('①b docs/ 根目录没有带「已下线」横幅的文档', rootLeft.length === 0, rootLeft.join(', '));
  const base = enabled ? ROOT : fs.mkdtempSync(path.join(require('node:os').tmpdir(),'retired-doc-'));
  try {
    if (!enabled) {
      const file = path.join(base,keys[0]);
      const { gitAt } = require('../../scripts/lib/tenonrail-project-git.cjs');
      const git = (...args) => {const result=gitAt(base,args);if(result.status!==0) throw Error(result.stderr);};
      git('init','-q');
      fs.mkdirSync(path.dirname(file),{recursive:true});
      fs.writeFileSync(file,'⛔ 已下线\n现行权威 docs/current.md');
      fs.writeFileSync(path.join(base,'docs/current.md'),'现行规则');
      pass('未提交的文件不能作为归档凭据',!archivedDoc(keys[0],base).tracked);
      git('add','--','docs');
      git('-c','user.name=fixture','-c','user.email=fixture@example.invalid','commit','-qm','archive');
      fs.writeFileSync(file,'未入库的错误副本');
    }
    keys.forEach(function (rel) {
    const { text: src, tracked } = archivedDoc(rel,base);
    const head = src.split(/\r?\n/).slice(0, 30).join('\n');
    const hasPointer = /现行权威/.test(head);
    const targets = book[rel];
    const missing = targets.filter(function (t) {
      if (fs.existsSync(path.join(base, t))) return false;
      // 只接受同一接管项目在本次 Git 读面可回读的目标，不能借另一项目的同名文件。
      return !enabled || !archivedDoc(t,base).tracked;
    });
    pass('① ' + path.basename(rel) + ' 顶部有下线横幅', /⛔ 已下线/.test(head));
    pass('② ' + path.basename(rel) + ' 横幅里有「现行权威」指路', hasPointer);
    pass('③ ' + path.basename(rel) + ' 的指路文件都存在', missing.length === 0, missing.join(', '));
    /* 2026-11-23（真红根因）：`git mv` 之后文件在盘上但**没入库**（清暂存时被 reset 退回未跟踪），
       于是本地套件绿、快照里四断全红——快照只认 HEAD。这条把"盘上有≠已入库"钉住。 */
    pass('④ ' + path.basename(rel) + ' 已入库（git ls-files 认得；快照只认 HEAD）', tracked);
    });
  } finally { if (!enabled) fs.rmSync(base,{recursive:true,force:true}); }
  return { name: 'local/retired-docs', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/retired-docs', run: run, RETIRED: RETIRED };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}

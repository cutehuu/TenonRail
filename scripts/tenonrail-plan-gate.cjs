#!/usr/bin/env node
/**
 * 鲁班锁 · 写实施方案三步闸
 *
 *   node scripts/tenonrail-plan-gate.cjs --text "把发现打开…"
 *   node scripts/tenonrail-plan-gate.cjs --check docs/鲁班锁-发现广场实施方案.md
 *   node scripts/tenonrail-plan-gate.cjs --door3 docs/方案.md
 *   node scripts/tenonrail-plan-gate.cjs --self-test
 *
 * 你只要让写「实施方案」：先 --text 看三步，写完方案必须补 bug 防御、再补质检域，
 * 然后 --check 方案 md。红则不准说方案写完，不准开刀。
 * 开刀 / 开工仍走 tenonrail-req-accept.cjs（㉑），本脚本不管改码。
 */
'use strict';


const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
require('./lib/tenonrail-docs-read.cjs').installFsFallback();

const REPO_ROOT = path.join(__dirname, '..');
const STANDARD_MARK = '对照标准：docs/鲁班锁-实施方案标准规范.md';

const MUST = [
  { re: /已拍板|你原句|人原句/, name: '已拍板/你原句' },
  { re: /现网零件|开工前必须认/, name: '现网零件' },
  { re: /不可违背/, name: '不可违背' },
  { re: /分刀/, name: '分刀' },
  { re: /\|\s*要求\s*\|\s*现状\s*\|\s*执行方案/, name: '验收表三列' },
  { re: /Q0[\s\S]{0,2500}Q8/, name: 'Q0–Q8' },
  { re: /空字段|你看见|人看见/, name: '空态结束态' },
  { re: /探针|probe/, name: '探针' },
  { re: /㉘|网页枝/, name: '㉘ 两枝' },
  { re: /regression\/local\/[\w.-]+\.cjs/, name: '质检套件路径' },
  { re: /regression\/domains\/[\w-]+/, name: '质检域路径' },
];

const STRICT_MUST = [
  { re: /不做什么/, name: '分刀含不做什么' },
  { re: /明确不做|否决/, name: '明确不做/否决' },
  { re: /各刀风险与降低|风险与降低/, name: '各刀风险与降低' },
  { re: /同一套视觉规格|两端同一视觉/, name: '两端同一套视觉规格' },
  { re: /行为同一套|非枝特性/, name: '非枝特性则行为同一套' },
  { re: /开层\/揭页|揭页后结算|结算在开层后/, name: '结算须在开层/揭页之后' },
  { re: /层字段不得互斥/, name: 'reason 与 extra 层字段不得互斥' },
];

const SKIP_KNIFE_RISK = /发现广场实施方案|跟读录音实施方案|质检排障观测实施方案|分域质量体检实施方案|原生页巨石剥层|原生页真优秀|原生页优秀架构|原生页无短板|原生页问题闭环|原生页结构精炼|原生页优化|原生播放器实施方案|开屏改壳|质检观测四层|二十八域|热更OSS|首页视频|原生播放页基座|可行性实施方案/;

function printWriteOrder() {
  const heads = require('./lib/tenonrail-plan-deep-root.cjs').MUST_HEADS;
  return [
    '写作顺序（不靠闸当大纲；最后才 --check）：',
    '0. 两条脚本：看日志跑 tenonrail-daily-debug.cjs（内调维修单+settle，不调本闸）。写方案才跑本脚本。先刀=先身份：听见的 id 与要点 id，再找谁最后写引擎 id。禁止先写记账/reason。窗内行先归 刀/探针/不是故障。出声慢须拆 authMs/prepMs/seekHit（§4.2-645）；对照提示不是根因；禁止藏慢。',
    '1. 再空壳：node scripts/tenonrail-plan-gate.cjs --shell 出节名，或抄上一份已绿可开刀稿的节。格先空。',
    '2. 再填格：每一格 Read 现网后写 路径:行号 + 反引号原文。活路走到 addEventListener（或非点击+脚本入口）。',
    '2a. 每条修法先写对照主流音频APP：与行业最优解：，再写比较：，再写选用：与更合适：。分析比较后选最优。填进「修法对照」表（每刀一行）。闸只核格在、两边字面不同、有选用；不审哪边更好（§4.2-606）。需要闸拦的漏必须写成闸能核的形态。',
    '3. 自测与套件跟刀同一轮想完。自己当下一任只读方案能开刀。',
    '4. 填格即写成闸能核的形态（路径:行号、反引号、点名套件）。过闸前方案已完整；闸只拦执行漏。',
    '5. 根因/刀心/能否消现象不进闸（§4.2-602）。用自证五步自己判：错走法 / 对的走法 / 证伪 / 改完从→到 / 自证结论（能消|消不掉|未达终点）。可跑 --argue 回读，不进 --check（§4.2-611）。',
    '5b. 漏因按宽了写（§4.2-424）。下笔先换链再落表：点一套本方案没有的名词，套进把 A 当成 B 仍是错的完成标准，这句才许写下。写不出换链 = 还是这一次的出口，重写，不准落表，不准留到被问了再改。类格 A/B 不得出现本方案路径、探针名、字段名。禁止先写本方案词再往上抽象。窄句不准写进漏因类、变更日志、回主人。写出来就删，不准和宽句并存。闸不读比喻通不通。文档版本 ≥2026-10-17q：错误完成标准须带换链名词，名词在正文里还有则红（§4.2-644）。≥2026-10-18k：`漏因类：` 行夹本方案词即红，不挂主人审也拦（§4.2-652 `checkLeakClassWide`）；禁止类格窄 + 换链装饰。',
    '5c. 审读摘录（§4.2-569）：按函数不按文件。标改函数 + 当门写入方/调用方从签名贴到 return。禁止全文、禁止打包拷贝。闸只核节在与函数签名：个数。',
    '6. --draft 写作成稿。未齐不准 --check。齐了写入文首「写作成稿：齐」。',
    '7. 闭环：未达终点写未开完：与发版：不准。能消才能发版：准。热更后 extra 未变不得已修好（§4.2-613）。',
    '8. 写方案跑复现：本机 --repro 点名套件，证明错走法仍在。不上模拟器（§4.2-614）。回主人必须有「真演回滚：」三态之一（§4.2-693）。',
    '9. 最后 --check 只拦执行漏。红了不准用红项当写作提纲（§4.2-610 / §4.2-601）。',
    '空壳节：' + heads.join('、') + '。另须有对照标准、验收表、已拍板、分刀、逻辑链、实现细节、活路、精确实现、论证。'
  ].join('\n');
}

function shellPitNames() {
  // 预填取的是「规范当前盖章」那一版的漏类全集（比壳里 文档版本 还新 = 只多不少，多写的行不违规）。
  try {
    const harden = require('./lib/tenonrail-plan-harden.cjs');
    const std = fs.readFileSync(path.join(REPO_ROOT, 'docs', '鲁班锁-实施方案标准规范.md'), 'utf8');
    const stamp = (std.match(/规范规则至：([0-9]{4}-[0-9]{2}-[0-9]{2}[a-z])/) || [])[1] || '';
    return harden.pitNames(stamp) || [];
  } catch (e) {
    return [];
  }
}

/**
 * 空骨架的正文行（`--shell` 与 `--self-test` 共用一份）。
 * 抽成纯函数是为了让「骨架覆盖判据硬节」能用返回值测，不必去解析自己的 stdout
 * （§4.2-725：骨架比判据窄，是「写的时候没给凹槽、写完了才挑错」）。
 */
function shellLines(genreArg) {
  const deepRoot = require('./lib/tenonrail-plan-deep-root.cjs');
  const genre = genreArg || deepRoot.GENRE_PRODUCT;
  const heads = deepRoot.MUST_HEADS;
  const extra = [
    '对照标准',
    '验收表',
    '已拍板',
    '覆盖已有优化',
    '现网零件',
    '现网缺口清单',
    '分刀',
    '逻辑链',
    '实现细节',
    '修法对照',
    '原句对照',
    '实施预演',
    '审读摘录',
    '精确实现',
    '回归先扫',
    '穷举设闸',
    '查漏补缺译闸',
    '禁止项清单',
    '活路',
    '论证',
    '漏因类',
    '严格把关',
    '已知漏类',
    '本刀产品文件清单',
    '本刀闸/规范文件清单',
    '影响面清单',
    '变更日志',
    '实现审计',
    '发版前全面检查'
  ];
  const seen = {};
  const all = [];
  deepRoot.extraForGenre(extra, genre).concat(deepRoot.headsForGenre(heads, genre)).forEach(function (h) {
    if (seen[h]) return;
    seen[h] = 1;
    all.push(h);
  });
  const lines = [
    printWriteOrder(),
    '',
    '对照标准：docs/鲁班锁-实施方案标准规范.md',
    '体裁：' + genre,
    '文档版本：2026-10-14n',
    '状态：未开刀',
    '预修改：启动',
    '预修改后 SHA：',
    ''
  ];
  all.forEach(function (h) {
    lines.push('## ' + h);
    if (h === '审读摘录') {
      lines.push('按函数不按文件。禁止全文。禁止打包拷贝。');
      lines.push('预修改后 SHA：');
      lines.push('函数签名：');
      lines.push('路径：');
      lines.push('```javascript');
      lines.push('```');
      lines.push('当门写入方/调用方同样从签名贴到 return。');
    }
    if (h === '函数推演') {
      lines.push('维修/排障（文档≥2026-10-18n）在本节用排障同一组标签，不另起表：追问·1=错走法，追问·2=调用方，自审·从→到能消=改完从→到，自审·是不是根因=自证结论。');
      lines.push('自审·记账或赋值：赋值');
      lines.push('自审·谁让条件为真：');
      lines.push('自审·四选一：失效|覆盖|删掉|没包住');
      lines.push('自审·从→到能消：是|否');
      lines.push('自审·是不是根因：是|否');
      lines.push('追问·1：路径:行号 `原文`');
      lines.push('追问·2：另一文件路径:行号 `原文`');
      lines.push('函数尽头：路径:行号 `含 = 或 return 的原文`');
      lines.push('下一层还有：无');
      lines.push('追问·尽头：是');
    }
    if (h === '修法对照') {
      lines.push('写的时候分析比较后选最优。闸只核格，不审哪边更好。');
      lines.push('| 刀 | 对照主流音频APP： | 行业最优解： | 比较： | 选用： | 更合适： |');
      lines.push('|---|---|---|---|---|---|');
      lines.push('| A | 对照主流音频APP： | 行业最优解： | 比较： | 选用： | 更合适： |');
    }
    if (h === '漏因类') {
      lines.push('按宽了写（先类后实例；本方案词只进实例格）：');
      lines.push('漏因类：把「完成标准写成当轮那一件」当成「吸收了一类错误」');
      lines.push('本轮实例：');
      lines.push('下一份仍会漏若：换一套文件名/探针名/字段名，上面那句类仍成立');
      lines.push('禁止先写本方案词再往上抽象。下笔先换链再落表。换链：点一套本方案没有的名词，套进上面那句仍成立。写不出换链就重写，不准落表。窄句不准写。写出来就删，不准留到被问了再改。闸不读比喻通不通。文档版本 ≥2026-10-17q：错误完成标准须带换链名词，名词在正文里还有则红（§4.2-644）。');
      lines.push('本轮无主人审则写：本轮无主人审');
    }
    if (h === '已知漏类') {
      lines.push('逐条填，禁止留空格：已查 <怎么把这一类扫全> 或 未点名不做（本刀<为什么无关>）。');
      shellPitNames().forEach(function (p) {
        lines.push('| ' + p + ' | 待填：已查 <怎么把这一类扫全> / 未点名不做（本刀<为什么无关>） |');
      });
    }
    if (h === '实现审计') {
      // §4.2-116：已开刀发版前必过。五行就是现网已开刀稿的写法（2026-11-16 实读 02-在途-*），
      // 骨架照抄＝判据字面（网页枝／App 枝／完成度／漏洞／改坏），不再「写完才被挑」。
      lines.push('按环点名，不按文件。未开刀写「未落刀」；已开刀逐环回读实测。');
      lines.push('网页枝：路径:行号 + 函数名 + 完成度');
      lines.push('App 枝：路径:行号 + 函数名 + 完成度');
      lines.push('完成度：与文首状态同值（未开刀／未落刀／已落刀）');
      lines.push('漏洞：缺哪一环就打红哪一环');
      lines.push('改坏：是否改坏邻居，点名哪条断言');
    }
    if (h === '节清单对照') {
      // §4.2-633：只勾正文真有 `## X` 的节。勾了没写＝自报与实物不符，闸红。
      lines.push('只勾正文真有 `## ` 这一节的项；勾了却没写这一节，§4.2-633 直接红。勾项与实物同一份稿里对得上才勾。');
    }
    if (h === '本刀产品文件清单') {
      lines.push('本刀产品文件清单：（每项裸路径、顿号分隔、与本标签同一行；反引号或括号注释闸读不到，§4.2-575/629）');
    }
    if (h === '本刀闸/规范文件清单') {
      lines.push('本刀闸/规范文件清单：（纯闸刀必填，本笔改动的脚本/回归/规范裸路径，顿号分隔且与本标签同行）');
    }
    if (h === '影响面清单') {
      lines.push('产品文件清单定稿后自动填：node scripts/tenonrail-plan-impact.cjs --plan=<方案> --apply');
      lines.push('三段：影响面（依赖图边：写出符号/下游/上游/跨域）＋契约涉及面（域契约命中/契约壳）＋套件锚（已有套件引用与注册）。只报不判，逐条核后采信。');
    }
    if (h === '自测回归') {
      lines.push('| # | 件 | 目标赋值 | 禁止错赋值（!/ 反锁） | 套件 |');
      lines.push('|---|---|---|---|---|');
      lines.push('| 1 |  |  |  |  |');
      lines.push('逻辑链每一环的必改字面须同时出现在「目标赋值」列与点名的 regression/local 套件里（§4.2-127/119D）。');
    }
    if (h === 'SHA 关系') {
      lines.push('三角色分开钉，禁止一个 SHA 担两个角色（规范 §4.2-624）：');
      lines.push('开刀父提交 = HEAD：（开工当轮重钉当时的 HEAD）');
      lines.push('开刀 commit：（本刀第一笔落地后回填）');
      lines.push('预修改后 SHA：（预修改稿落定那一笔，禁止等于开刀 commit）');
    }
    lines.push('');
  });
  return lines;
}

function printShell() {
  process.stdout.write(shellLines(argvGenre(process.argv.slice(2))).join('\n') + '\n');
}

function printHelp() {
  const lines = [
    printWriteOrder(),
    '',
    '鲁班锁 · 写实施方案必须走这三步，不准跳',
    '',
    '1. 写方案 md（对照 docs/鲁班锁-实施方案标准规范.md；文首「对照标准」一行）。文档≥2026-10-12d：每条修法对照主流音频APP与行业最优解，写选用：与更合适：，并写外厂不是现网（§4.2-568）。文档≥2026-10-15：每刀填「修法对照」表（对照/行业/比较/选用/更合适），写的时候分析比较后选最优，闸只核格（§4.2-606）。文档≥2026-10-12e：要改的函数写函数签名：，字段写现网已有与现网没有，探针写探针写入：，行为表写行为表原文：，PHP 写 deploy-native-app-server.cjs:行号（§4.2-569）',
    '   解析任务必须穷举设闸：把人的原句译成闸已有的类（已知漏类全部），每一类写触发或未触发；触发必须指向自测回归第 n 条。闸读不懂人话，这一步由写方案的人译。',
    '   2026-10-03d 起：方案禁止/删掉已有优化必须有独立节「覆盖已有优化」，点名被覆盖的方案，写清人看见的行为仍由哪条赋值承担或人原句点名撤销。论证只写可修拦不住乱删邻居必改。',
    '   2026-10-03e 起：确需覆盖且非人原句点名撤销，必须论证新的优化效果和实现路径优于旧有优化。只点名邻居方案不算。',
    '   方案必须写细：实现细节对照规格是路径:行号加反引号原文；已拍板每一条有同号逻辑链；禁止列不写须/先换/改为；离开或关页要写恢复。',
    '   自测必须跑函数：套件 vm.runInNewContext，已拍板每一件产物用返回值 === 判断。看见的东西写死颜色、尺寸、位置、层级（如 #ffffff、0.95、center、之上）。注释和 .test(read) 不算测过。',
    '   打开会走到的函数再写「现网零件」，禁止凭记忆、禁止外厂当现网。先对照 docs/鲁班锁-行为表.md 铁规则：写清碰哪一行、不碰哪一行；视觉必须有位置尺寸颜色样式层级。方案改完如实写回行为表。对不上就改回代码或方案，不准只改闸。开工前先看目录完成度。要改的二级不是「完整」，先走现网把该块补完整，再写方案。文档≥2026-09-29b 写「目录完成度：」加二级名。文档≥2026-10-04l 写「目录冻结：」同一批二级名，冻的块写不碰对错或人原句撤销；写「金路径：」点哪看见什么，或「模拟器：不上」。发版前机器对上解压号再测，禁止热更脚本结束就测旧包。',
    '   分刀每一刀写风险（做错人看见什么）和降低（先扩哪道闸、禁改哪条语义）。',
    '   降低列：打开开刀后仍在跑的函数再填；文案已改不算完；半截刀写尾巴（规范 §4.1）。',
    '   防漏（规范 §4.2）：认错主人函数、闸怎样才绿、同一条链、搬家谁在 read、空态原文不是根因、半截成功、改错 www、棘轮加行、认错方案、加载顺序、闸绿当完工、Java 三号、arity。',
    '   闸不能确保没有漏洞（规范 §4.3）：--check 不打开产品函数语义。2026-09-22e 起风险节必须有路径和行号；2026-09-22f 起行号必须落在文件内，并写回滚与旧壳、发版通道、手测、依赖顺序。2026-09-23 起：能并轮则同一轮完成；同一方案最后一刀才统一发版。2026-09-23a 起：发版前全面检查必须独立成节且打开文件，禁止口号；查完该修当轮修，修完写回 §4.2。2026-09-23b 起：质检按杀毒模型持续成长，拓宽标准边际的同一轮必须升级发版质检病毒库。2026-09-23c 起：写完方案先论证每一刀（可修赋值能否消现象、不可修探针够不够）；须 APK 的刀留最后一轮打壳，不准问人；前面的刀只改不发版。2026-09-23d 起：每次改完产品 bug 同一轮写回 §4.2 并升级病毒库，禁止只改码。2026-09-23e 起：改产品动手前走改码规范 Q-ADD，新职责不进上帝类。2026-10-01g 起：--check/--ready 先量活路标改文件；已是上帝类须先拆一刀留空间，或本刀就是剪出/只转调（规范 §4.2-305）。2026-10-03c 起：分刀点名上帝类须先写先拆（§4.2-366）；被拦同闸第 3 次熔断；进化闸须反向验证；发版前 local 绿再 commit。',
    '   2026-09-25 起：有铁证根因才改行为。无铁证必须加探针，禁止加固（规范 §4.2-98）。',
    '   2026-09-25e 起：已开刀发版前必须写独立节「实现审计」（网页枝/App枝、完成度、漏洞、改坏），闸红不准 deploy（规范 §4.2-116）。',
    '   2026-09-30d 起：全部刀落地后发版前必须查漏补缺（规范 §4.2-259），实现审计模板绿了不算。',
    '   2026-10-03f 起：写方案时独立节「查漏补缺译闸」：规则十条每条触发或未触发；已拍板/㉘/套件必须触发。触发须把闸不懂的话译成反引号字面，写入自测回归第 n 条的域套件。发版前仍要打开真代码勾齐。',
    '   2026-10-03g 起：现网零件每一函数必须进独立节「现网缺口清单」，归刀、加探针或保持。打开了却不写进刀 = 方案没写完，不准开工。点名句外的雾/拼音仍禁止新开。',
    '   2026-10-03j 起：论证/实现审计禁止把真机当函数走完。可修必须落到文件:行号。禁止「真机再看才能确认」。闸：checkWalk。',
    '   2026-10-15 起（§4.2-606）：写修法按分析比较后选最优。独立节「修法对照」每刀一行须对照主流音频APP：行业最优解：比较：选用：更合适：；两边字面不得相同。闸不审哪边更好。需要闸拦的漏写成闸能核形态。不追溯 14v。闸：checkAudioBest。',
    '   2026-10-20c 起（§4.2-673）：预修改方案须独立节「方案完美标准」，四维刀心/真问题/行业最优/无漏洞各写结论：，无漏洞须穷扫：或调用方穷扫：。闸不审语义。规则 plan-perfection-standard.mdc。闸：checkPlanPerfection。',
    '   2026-10-14q 起（并入 §4.2-424）：漏因按宽了写。下笔先换链再落表。写不出换链不准落表。窄句不准写。闸不读比喻通不通。2026-10-17q 起没写换链名词或名词在正文里还有则红（§4.2-644）。不追溯 14p 写作顺序。',
    '   2026-10-14u 起（§4.2-604 补）：失败标志有清零点须写成功不复位。逗号串配正则须词边界或无同前缀。不追溯 14t。闸：checkWriteShell。',
    '   2026-10-14t 起（并入 §4.2-569）：审读摘录按函数从签名到 return。禁止全文、禁止打包。闸只核节与函数签名：。不追溯 14s。闸：checkWriteShell。',
    '   2026-10-14r 起（§4.2-604 补）：维修验收表记账刀须标明探针从有到无。挂口 tenonrail-plan-gate.cjs:1096 checkWriteShell。不追溯 14q。闸：checkWriteShell。',
    '   2026-10-14p 起（§4.2-604 补）：漏因类。金路径记账词族×看见词族无本刀不改红。读 extra.\\w+ 须写入：+类型：。禁止只锁当轮 flush-nat-miss/lastAuth。不追溯 14o 闸面。闸：checkWriteShell。',
    '   2026-10-14o 起（§4.2-604）：记账刀与现象金路径不得同一句。读 extra/lastAuth/hasPaint 须写入：与类型：。预修改后 SHA 不得等于基线 HEAD。不同行写补充。不追溯 14n。闸：checkWriteShell。',
    '   2026-10-14n 起（§4.2-603）：日常排障与写方案是两个脚本。日常不调 --check。维修须「来源：」一直有/修过没修好/修坏/探针误报，并对照主流音频APP与行业最优解写选用。不追溯 14m。闸：checkWriteShell；脚本 tenonrail-daily-debug.cjs。',
    '   2026-10-14m 起（§4.2-602）：填格即闸能核形态；过闸前方案已完整。根因不进闸。维修须「根因确认：」三列，闸只核表在。禁止闸绿当根因已核。不追溯 14l。闸：checkWriteShell；规则 plan-write-shell.mdc plan-end-is-goal.mdc。',
    '   2026-10-14l 起（§4.2-601）：闸只查漏，禁止用红项当写作提纲。回归先扫点名须仍绿即可；未开刀不堆发版终检口号；问你：无不准逼收益损失。闸：checkWriteShell checkRegAhead；规则 plan-write-shell.mdc。',
    '   2026-10-14j 起：终点三问用会走到的函数判断，不是闸绿。论证须走完判据+正确性/合理性/有效性。闸只拦错。闸：checkGoalPath §4.2-599。',
    '   2026-10-05c 起：--check 绿不准当方案完美。独立节「开工前查漏」五类（同名另一调用方 / 准入误伤未打开页 / 取消被邻居门挡住 / start 不接 signal / 空闲 API 无退路）。不是发版前十条。闸：checkKickoffLeak。',
    '   2026-10-05g 起：开工前再扫状态机七类（新符号合同 / 计数生命周期 / 同一上限两入口 / 两句赋值先后 / 取消后写不写 / 同名 run 形参 / 加载与运行时）。闸：checkKickoffLeak §4.2-415。',
    '   2026-10-05h 起：人审要变更日志（只追加）、禁止项清单编号且锚 文件:函数、活路落地列（已改/待改/不改）与文首状态解耦。不把闸要的节拆出主文档当附录。闸：checkReview §4.2-416。',
    '   2026-10-05j 起：写方案只读 §4.2.0 分域索引（全局块+本域块），闸仍读全表。§6 标 P0/P1/P2，判定不改。416 三节关系表。开工前查漏「未覆盖：」。禁止代写人已确认齐了。闸：checkKickoffLeak §4.2-418。',
    '   2026-10-05k 起：全局块与本域块取并集，重叠只读一次；本域未列全局仍适用。归档块在表内闸含归档；写方案可不读归档号；Agent 提议人点头才移。§4.2.0 只管读法，优先级只看 §6。闸：ship-spec §4.2-419。',
    '   2026-10-05l 起：归档提议须规则列末「退役：」为人点名写入，新号已进 ship-spec-lock 或域套件 !/；Agent 写出证据后人点头。§4.3 闸不核对读没读本域块。闸：ship-spec §4.2-420。',
    '   2026-10-05n 起：开工前查漏默认未触发；触发词须在分刀/逻辑链/实现细节/活路/现网零件/已拍板；未触发须写本方案无/不适用。禁止从规范规则列抄 pending/liveN。闸：checkKickoffLeak §4.2-421。',
    '   2026-10-05o 起：触发词须在必改/要改/落实/分刀做什么/活路标改，对照或排除列不等于触发。本域块未列 415 则写不适用七类。闸：checkKickoffLeak §4.2-421。',
    '   2026-10-05p 起：本轮不改则逻辑链写「不改，本轮不涉及」。触发词须同时在逻辑链必改或实现细节要改，并进自测回归目标列。闸：checkKickoffLeak checkChain §4.2-421。',
    '   2026-10-05q 起：排障先独立节「函数推演」。能走到的函数写对的走法、错的走法，写到文件行号。不明原因或只能加探针必须和「禁止」或「推演到头仍不能从分支得到」同一行。闸：checkDeduceFirst §4.2-422。',
    '   2026-10-18n 起（§4.2-653）：维修/排障的函数推演复用排障 checkRootAsk 与 checkRootChase。不搬内驱动步骤表，不跑热更后复测。与自证五步同一组标签，不另起表。不追溯 18m。闸：checkPlanRootJoin。',
    '   2026-10-05w 起：写「推演到头仍不能从分支得到」的同一行必须有「调用方」和已打开的文件:行号。没打开会改这个值的调用方不算走到头。闸仍不打开函数。',
    '   2026-10-05r 起：规范规则至必须盖住文首最新日期起。方案追溯只读各方案文首文档版本。闸：ship-spec §4.2-423。',
    '   2026-10-05v 起：方案必须做到人的要求。论证写可行性。做不到、达不到、无法实现必须同一行写不可抗力和文件行号。禁止自作主张判定不能。不给方案加新节。闸：checkGoalFit §4.2-425。',
    '   2026-10-07u 起：活路标改产品文件时须预修改+实施预演（现网原文代码块）+精确实现（现网→唯一目标字面）；实现细节要改禁止「或」。不等人说「补精确实现」。闸：checkExact §4.2-499。',
    '   2026-10-14 起：精确实现须按刀序「审核对照」完整 ```diff --- 路径；每个活路标改产品文件一段。禁止只写表半句。闸：checkExact checkReviewHunks §4.2-593。',
    '   2026-10-14a 起：须开刀清单 + 开刀父提交 = HEAD。闸：checkCutSheet §4.2-594。',
    '   2026-10-07v 起：产品维修须钉死 blankOtherCue 跟谁、探针字段读源、再推后仍空 reason、波形比 openTrackId、分刀禁「若动 Java」。闸：checkRepairSem §4.2-500。',
    '   2026-10-07w 起：引用 Session.openTrackId / sceneNow 须「已核」API 形态与写入链；waveTid 提 sceneNow 须写不调或已有 JS 挂口。闸：needsApiCite §4.2-500。',
    '   2026-10-07x 起：primeUpdateTrack/clearOnTrackId 须内调+空窗口径；base.want/openTid 须现网已有或本刀新加+行号；Java 刀须实际工作列。人贴审核意见合理则当轮改方案并吸纳闸。闸：needsWritePathCite §4.2-500。',
    '   2026-10-07y 起：clearOnTrackId 须分行写 clearTable/:N 与 openTrackId=tid/:M；openTrackId 空则 return 须写不画=降级可接受。闸：needsEmptyDegradeCite §4.2-500。',
    '   2026-10-07z 起：字波跟随须声源优先或对象一致；L1 须保护 still-prev；eng0 空须写不覆盖；updateTrack 须写迷你标题影响面。闸：needsProductFollowCite §4.2-500。',
    '   2026-10-07za 起：_loadWantId=eng0 后 pushWantCue 须写先读 _loadWantId；装包 updateNativePlayerUi(src0；队列无则退回 track。闸：needsPackSrcCite §4.2-500。',
    '   2026-10-07zb 起：L4 改 :13 须贴现网 return Promise.resolve(app.updateNativePlayerUi(track, { forceRepush: true }))；引擎超前取舍写入行为表，禁止只口头认。闸：needsTradeoffFile §4.2-500。',
    '   2026-10-07zd 起：L6 lyricsPack 须写复用 :19、不新声明；行为表取舍须贴可照抄原文。闸：needsReuseCite §4.2-500。',
    '   2026-10-07ze 起：L6 finish 须写 :38 局部函数、同一作用域；行为表第 149 行须贴原文。闸：needsFinishCite §4.2-500。',
    '   2026-10-07zf 起：L6 packCueN 须写复用 :21、不新声明。闸：needsPackCueCite §4.2-500。',
    '   2026-10-08a 起：写方案必须先识别是否涉及唯一真相源。不涉及要写明。涉及则写明唯一写入。目标列不准同时留下跟引擎和跟要点两个写入。闸：checkSsot §4.2-501。',
    '   2026-10-08b 起：涉及还须点名唯一真相字段，并写 L3 套件 lyric-display-ssot。500 钉死跟谁 id，501 要求收敛到这一个字段。',
    '   2026-10-08c 起：扫描字段从方案点名的唯一真相字段读取。两层闸缺一不可。不新开模块须写明。501 不追溯早于 2026-10-08a 的方案。',
    '   2026-10-08s 起：问你须写每种选择的收益和损失。闸：checkRegAhead §4.2-515。',
    '   2026-10-08r 起：写方案须回归先扫、写好新回归；新旧打架须打架取舍并问你或人确认换锁，不确定直接问你。闸：checkRegAhead §4.2-515。',
    '   2026-10-08v 起：吸纳人审进闸须举一反三，吸收的是思路（漏因类），禁止只锁当轮那一句。闸：ship-spec §4.2-424。',
    '   2026-10-08u 起：已开刀方案正文、精确实现、执行记录须自洽；另笔须拆 SHA；换锁须明写冻结身份；已选须人写选；命中枝/旁路须写走哪条函数。闸：checkSelfConsist §4.2-516。',
    '   2026-10-08t 起：只有人写开工或开才改产品。选1、人确认换锁不是开工。已开刀须人写开工或人写开。闸：checkPreMod needsKickWord §4.2-514。',
    '   2026-10-09ad 起：论证「闭环：」须人目标 + 至少三环编号 + 至少三处文件:行号 + 人看见结果。禁止半截方案。不追溯 09ac 及更早。闸：checkArgueLoop §4.2-525。',
    '   2026-10-09an 起：探针/记账合同须打开 accept+persist 全链、双枝语义、行号贴现网原文、行为表正锁字面。不追溯 09am 及更早。闸：checkProbeCallee §4.2-526。',
    '   2026-10-09ao 起：人审反馈合理则当轮吸纳；须写为何漏 + 规范 §4.2 号 + 闸名；禁止只口头认。不追溯 09an 及更早。闸：checkReviewAbsorb §4.2-527。',
    '   2026-10-10m 起（§4.2-543）：点名 checkPlanAuditStd/§540–542 须挂口 tenonrail-plan-gate.cjs:行号；探针合同须失败判据+key+persist。文档≥10m。闸：checkPlanAuditStd checkHangCiteAudit checkProbeContractDetail。不追溯 10l 及更早。2026-10-20h 起（§4.2-684）：tenonrail-plan-gate.cjs:行号 紧邻的函数名必须在该行，闸 checkHangLineLive。不追溯 20g。',
    '   2026-10-10l 起（§4.2-542）：「齐」须先译硬锚（路径存在/行号/SHA/rg|query-crash-logs|git checkout）再让闸审；闸仍不理解齐的语义。文档≥10l。闸：checkPlanAuditStd checkQiTranslated。不追溯 10k 及更早。',
    '   2026-10-10k 起（§4.2-541）：禁止窄扫冒充整份审/全量扫。文档≥10k：正文写整份审/全量扫须十六类表（类+齐/漏≥12）。对话须声明审法；--check 绿≠审完。闸：checkPlanAuditStd checkClaimFullScan；规则 plan-audit-selfcheck.mdc。不追溯 10j 及更早。',
    '   2026-10-10j 起（§4.2-540）：写方案按 docs/鲁班锁-方案审核标准.md 落笔与写完自查。文档≥10j 闸拦：SHA 禁止占位、假新建撞现网、class 须生命周期、目标 API 混名。不全盘闸死十六类。不追溯 10i 及更早。闸：checkPlanAuditStd。',
    '   2026-10-10b 起（§4.2-536）：文档≥09ax 每一漏点须「写方案时少做了/少想了」+ 规范/闸已吸纳；回主人同口径（absorb-audit-reply.mdc）。不追溯 09aw 及更早。',
    '   2026-10-10c/g 起（§4.2-537）：文档≥09ax 换锁旧新正锁…。≥bb/bc：路径行号现网回读+checkCiteVerify。≥bd：挂口 selfCheck、SHA 关系、换锁落点。≥be：语义行号（禁 release:414、early:419）。闸：checkFullScanGap + checkCiteVerify。不追溯 09aw 及更早。',
    '   2026-10-09ap 起：产品刀须装配图（文件清单/开刀顺序/回滚/手测判据/写入原文/翻正锁/环境验证）。不追溯 09ao 及更早。闸：checkPlanAssembly §4.2-528。',
    '   2026-10-09ar 起：切窗产品刀须三件闭环（产品树穷扫×精确实现对套件×手测可实测）。不追溯 09aq 及更早。闸：checkTriadClose §4.2-531。',
    '   2026-10-09as 起：称呼用户一律「主人」；禁止人写/人原句/回人等指用户。不追溯 09ar 及更早。闸：checkMasterCall §4.2-532。',
    '   2026-10-09aq 起：铁闸须硬锚（路径/命令/正则/表/git/gate行号）；禁止空字样绿。不追溯 09ap 及更早。闸：checkHardAnchor §4.2-530。',
    '   2026-10-09ac 起：承接/覆盖未达成目标的旧方案，或论证更快却把后半段写进明确不做：须写「承接教训：」含未达成、缺环、本刀补。不给每份方案加必读新节。不追溯 09ab 及更早。闸：checkPriorFail §4.2-524。',
    '   2026-10-09ab 起：--check 即焊套件，与 --ready 同一把 checkReady。不追溯 09aa 及更早。闸：checkWeld §4.2-522。',
    '   2026-10-08q 起：写实施方案默认预修改：启动。--text 无版本亦启动。文档≥08q 缺「预修改：启动」红。不追溯 08p 及更早。闸：checkPreMod needsDefaultPreMod §4.2-514。',
    '   2026-10-08p 起：查漏洞/维修/排障/修复必须穷扫绘制调用方。函数推演须写穷扫+被扫符号+不少于两个调用方文件:行号。闸：checkScanRepair §4.2-513。',
    '   2026-10-11n 起（§4.2-556/557）：未开刀也要执行记录+预修改后 SHA；维修方案窗内行须归刀/探针/不是故障。闸：checkDeepRoot checkExecLog。不追溯 11m 及更早。2026-10-10s 起：共享函数须译 --probe=；已开刀执行记录须开刀前 Nms 与复测 Nms。禁止只写开刀前实测汉字。不追溯 10r 及更早。闸：checkEvolveAct checkLeakTranslate §4.2-544。2026-10-11 起（§4.2-545）：审对象是主人看见，须证伪已选层；函数推演现象行≥两个文件路径:行号；须写证伪：与互不蕴含/禁止只圆已选刀。不追溯 10s 及更早。闸：checkPlanAuditStd checkFalsifyChosen。2026-10-11e 起（§4.2-549）：有函数推演须写链索引：§N；该节每行看见须入口或本轮不涉及；出声/字幕/已装等触发加 §0。不追溯 11d 及更早。闸：checkChainIndexCite。',
    '   2026-10-08o 起：共享函数须贴开刀前实测、每个调用方同一个门、剪出写前后层数；新套件 !/ 旁须写防：事故句。闸：checkEvolveAct §4.2-510/511。',
    '   2026-10-08n 起：全局进化=本轮所改更快更准，其他旁路只许保持原样，不允许变慢变不准。方案必须有这三句。闸：checkEvolveAct §4.2-509。',
    '   2026-10-08m 起：本轮进化须写更快、更准、不增旁路；禁止第二扇门；质量只许进步。逻辑链「不改，本轮不涉及」须调用方文件:行号。闸：checkEvolveAct §4.2-509。',
    '   2026-10-08l 起：写方案与开刀须全局视野、整项目合理进化；功能不倒退性能、正确性、合理性；杜绝更慢、更错、更多岔路、更多冗余；不准只顾眼前绿灯。有新套件须点名邻居套件须仍绿，开刀须带邻居。闸：checkGlobalEvolve §4.2-508。',
    '   2026-10-08k 起：新套件与仍在 run.cjs 的旧正锁打架，须人确认换锁并论证正常迭代，禁止新套件架空旧锁。闸：checkSuiteIterate §4.2-507。',
    '   2026-10-08i 起：同笔实施方案不得改非本方案新套件。发版脚本先 tenonrail-ship-door1。已验毕业走 tenonrail-suite-graduate。打架表含 loadedPush 与双 forceRepush。闸：§4.2-505。',
    '   2026-10-08h 起：门1按方案收窄并缓存。未开工门1红只停不准改产品。打架表多行。已验新套件须单独一笔入冻结。发版前回归红过：不会轻易超时就当轮改对，不许停，不许回「可以说继续发版」。只有真要干等整包才把等待放进后台。冻结名单不准走进化闸。闸：tenonrail-two-door checkGraduate §4.2-505。',
    '   2026-10-08g 起：两道门。先过冻结旧回归，红则按回归改产品，禁止改旧套件，不准进闸。回归过了才跑方案闸。闸红按闸改方案，禁止退回改回归。闸：tenonrail-two-door §4.2-504。',
    '   2026-10-08f 起：同一笔不能既写实施方案又改旧套件或哈希。方案和旧正锁打架红方案。旧套件按 hash-object 钉死。路径跟改由机器自决写 revoke 且不得绑新方案（§4.2-768）。闸：checkPlanOldCouple checkPlanOldConflict checkOldSuiteHash §4.2-503。',
    '   2026-10-08e 起：禁止为放行改旧回归套件。新 !/ 只进本方案点名的新套件。须写「旧套件不改」。点名旧套件相对 HEAD 有 diff 则红。不追溯 2026-10-08d 及更早。闸：checkSuiteKeep checkOldSuiteClean §4.2-503。',
    '   2026-10-08d 起：预修改须把方案里的 !/ 写进点名的 regression/local 套件。只点套件名红。产品码仍等开工。不追溯 2026-10-08c 及更早。闸：checkPreMod §4.2-502。',
    '   2026-10-07g 起：防回退/锁现网方案禁止假锁。0 产品不得写「缺则补」开刀；刀改行为表须贴写入原文；!/ 须写套件标记与真文件核法；同名调用方须点名锁哪个文件；「不做」禁止造假函数只锁接线绿。闸：checkLockTruth §4.2-495。',
    '   2026-10-07m 起：真 strongForbid（对产品体正则；中文/裸标识 !/ 恒绿不算）；真 L2 须产品函数体+禁止自造桩+mock 依据；0 产品须二元抉择+拦截边界；实施预演须现网原文；验收对照须已核。套件 realStrongForbid≥2。闸：checkLockTruthM + analyzeSuiteL2 §4.2-496。',
    '   2026-10-07m 起：已开刀须执行记录（docs/plan-exec/ 或方案内节；commit SHA+路径+diff 摘要；不用 GIF）。闸：checkExecLog §4.2-497。生成：node scripts/tenonrail-plan-exec-log.cjs --plan=… --range=sha..HEAD。',
    '   2026-10-07r 起：执行记录完整度——方案/标准规范进路径须 Diff 展开；截断须「完整 diff 见 commit SHA」。闸：checkExecLog §4.2-497。',
    '   2026-10-07o 起：防回退/真 L2 写作清单（切曲 k→o 教训）：开刀前三环、跑不通处置、extractFn 口径、双 forceRepush 时序、逻辑链产品路径。--text 打印清单。闸：checkTrueL2Lesson §4.2-498。',
    '   2026-10-07p 起：498 硬口径——截取失败只准人工改截取（禁改回声明破 0 产品）；三环第 3 环须写不红/仍绿→停回方案。闸：checkTrueL2Lesson needsHardCaliber §4.2-498。',
    '   2026-10-07q 起：498 放行口径——降级须人批；截取字符串/注释花括号不计深度。0 产品刀活路可标改 docs/regression。闸：needsReleaseCaliber + liveCites §4.2-498。',
    '   2026-10-05s 起：往规范加条款必须有新增拦截，不给方案加必读新节，不改方案文首追溯。命中记录不建。整页冒烟不进规范。摘要不写成条款。闸：ship-spec §4.2-424。',
    '   2026-09-25g 起：实现细节四列 + 原句对照三列；L2 从禁止列来；已开刀未半截套件锁错实现（规范 §4.2-119）。',
    '   2026-09-25i 起：独立节「逻辑链」正反表（环/文件/必改/禁止岔路）；名词触发的环不能缺（规范 §4.2-126）。',
    '   2026-09-25j 起：L2 正锁必改、实现审计逐环、已知漏类八条已查或不做（规范 §4.2-127）。',
    '   2026-09-25k 起：对照邻居必须写 SELECT 列、禁止抄多列 duration；维修单禁止探针前缀当成功（规范 §4.2-129）。',
    '   2026-09-29l 起：复杂横切（剥离接回/双频道/接缝/闸不懂语义）Agent 判定启动「预修改」：目标代码段+同义句登记+穷扫套件，零产品 diff；--text 打印判定（规范 §4.2-237）。',
    '2. 补 bug 防御：独立一节标题含「严格把关」。',
    '   每一条必须能指到本轮打开过的文件/函数（content/ api/ includes/ regression/）。',
    '   只写空原则、不点名现网函数 = 没过。',
    '3. 补质检：regression/domains/<域>/prophecy.md + contracts.json（空文案）',
    '   + regression/local/<域>.cjs 挂进 regression/run.cjs local。',
    '   空文案必须原文出现在方案里。对着方案每一项，禁止只写通用质检原则。',
    '   会 fetch 的 PHP（含旧文件）必须写进 DEPLOY_FILES；仓库有≠线上有；风险写线上 404。',
    '   JS 拼 URL：contentApiBase 只接 api/content；方案 /api/foo.php 必须 apiBase+/api/foo.php。',
    '   新 NATIVE_MODE_SPEC 行必须进 BUILTIN_IDS；setMode 先内置再商店下包。',
    '',
    '写完：按 docs/鲁班锁-方案审核标准.md 自查（状态/清单/判据/生命周期/穷扫）；再 node scripts/tenonrail-plan-gate.cjs --check docs/…实施方案.md',
    '已开刀、改完产品、commit/ota 前：node scripts/tenonrail-plan-gate.cjs --cut-guard docs/…实施方案.md（§4.2-575 开刀守卫；写完方案拷待核/改前，落刀拷改后 §4.2-617）',
    '红 → 不准说方案写完，不准开刀。',
    '预修改链：预修改齐 + 预写闸齐 + --check 绿 = 预过闸。预过闸后预回归：node regression/run.cjs local --only=<本套件>[,邻居…]（未开刀负锁须绿；≠开刀后正锁，≠发版整包）。',
    '开刀 / 开工 → node scripts/tenonrail-req-accept.cjs --text（本脚本不管改码）。盖住行为表点名行必须同提交改 docs/鲁班锁-行为表.md。',
    '发版闸红：先打开 docs/鲁班锁-质检被拦处理实施方案.md。合理则改产品再发（禁止并行走位）；不合理则当轮进化质检并反向验证。回人必须写拦得合理或不合理。当轮连贯；同一套件同轮第 3 次红则熔断停轮。禁止只报被拦就结束。',
    '发版前补监测：点击/开层/结算失败层字段；动 UI 必须 vis/尺寸/位置 extra（ui-miss）；PHP 出口挂钩；禁止手测后再加探针。',
    '人报错：查因+改码后写方案漏洞与质检没拦住；该补闸当轮补。',
    '排障/修改意见默认开工单；有对应方案必须先补已拍板。',
    '人给参考图：方案必须写点名元件相对位置，禁止只问底色。',
    '㉘ 已拍板每一行：网页函数名 + App 函数名，只改一端必须写本轮不改。',
    '只要涉及视觉：两边对照，每一个元件尺寸/样式/颜色/位置/行为必须对得上。禁止「本轮不改」拆尺寸/字色。',
    '结算须在开层/揭页之后；reason 与 extra 层字段不得互斥（禁止 fog-empty 且 canvasN≥1）。',
    '',
    require('./lib/tenonrail-plan-true-l2-lesson.cjs').TEXT_BLOCK,
  ];
  process.stdout.write(lines.join('\n') + '\n');
}

function readArgText(argv) {
  const iText = argv.indexOf('--text');
  if (iText >= 0) return String(argv[iText + 1] || '');
  return '';
}

function checkPath(argv) {
  const i = argv.indexOf('--check');
  if (i < 0) return '';
  return String(argv[i + 1] || '');
}

/** `--genre=产品刀`／`--genre=取证件`（缺省＝产品刀＝今日行为）；档已下线或拼错即 exit 2，不静默按全档跑 */
function argvGenre(argv) {
  let raw = '';
  for (let i = 0; i < argv.length; i++) {
    const a = String(argv[i] || '');
    if (a.indexOf('--genre=') === 0) raw = a.slice(8);
    else if (a === '--genre' && argv[i + 1]) raw = String(argv[i + 1]);
  }
  if (!raw) return '';
  const deepRoot = require('./lib/tenonrail-plan-deep-root.cjs');
  if (raw === deepRoot.KIND_PLAN || raw === deepRoot.KIND_DRAWING) {
    process.stderr.write('[闸] --genre=' + raw + ' 不走 --shell（总规划／总图纸用写稿机 --plan' + (raw === deepRoot.KIND_DRAWING ? ' [--zone]' : '') + '）\n');
    process.exit(2);
  }
  if (raw === deepRoot.KIND_DRAFT || raw === deepRoot.KIND_FAST) return deepRoot.GENRE_PRODUCT;
  /* 2026-11-19 闸面刀下线：骨架生成是"起笔"的第一道门，这里就得拒——
     否则 --seed 的分诊拒了，人还能直接 `--shell --genre=闸面刀` 把骨架捡回来。 */
  if (!deepRoot.writableTier(raw) && raw !== '处置件' && raw !== '取证') {
    if (deepRoot.LEGACY_TIERS.indexOf(raw) >= 0) {
      process.stderr.write('[闸] --genre=' + raw + ' 档已下线（2026-11-19）：闸面／工具面（scripts／regression／tools）'
        + '的改动直接改、跑闸、提交，不起稿（规范 §4.2-763）。历史稿只读不改判。\n');
    } else {
      process.stderr.write('[闸] --genre=' + raw + ' 不在两档内（产品刀／取证件；闸面刀已下线）'
        + '——拼错的分档参数不判＝没判（规范 §4.2-724／§4.2-763／§4.2-677）\n');
    }
    process.exit(2);
  }
  if (raw === '取证' || raw === '处置件') return deepRoot.GENRE_EVIDENCE;
  return raw;
}

/** 取证件·处置件的独立校验（替代双门，判据一条不放松：三审三核／五件套／preflight 不在这里，也不在这里减） */
function runEvidenceGate(p, md) {
  const deepRoot = require('./lib/tenonrail-plan-deep-root.cjs');
  const fails = [];
  deepRoot.checkGenreMismatch(md).forEach(function (f) { fails.push(f); });
  deepRoot.checkEvidence(md).forEach(function (f) { fails.push(f); });
  deepRoot.checkGenreLeak().forEach(function (f) { fails.push(f); });
  if (fails.length) fail(fails);
  process.stdout.write('[evidence 绿] 取证件·处置件四格齐（' + p + '）：现网缺口／三态表／判据去向／未达终点。\n');
  process.stdout.write('[提醒] 分档只省不适用的必需节；本档不进双门，落刀面不适用（有 diff 块或点名产品件即红，§4.2-724）。\n');
  process.exit(0);
}

function fail(lines) {
  lines.forEach(function (l) {
    process.stderr.write('[FAIL] ' + l + '\n');
  });
  process.exit(1);
}

function extractSection(md, titleRe) {
  /* 标准化：节提取收拢到 tenonrail-plan-section.sectionBody（不含标题行），不再自带副本 */
  return require('./lib/tenonrail-plan-section.cjs').sectionBody(md, titleRe);
}

function unique(arr) {
  const seen = {};
  const out = [];
  arr.forEach(function (x) {
    if (!x || seen[x]) return;
    seen[x] = 1;
    out.push(x);
  });
  return out;
}

function planDocVer(md) {
  const m = String(md || '').match(/文档版本：(\d{4}-\d{2}-\d{2})([a-z]+)?/);
  if (!m) return '';
  return m[1] + (m[2] || '');
}

function needsRiskLineNos(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-09-22') return true;
  if (day === '2026-09-22' && letter >= 'e') return true;
  return false;
}

function riskHasPathAndLine(sec) {
  const pathOk = /(content|mobile|includes|api|regression|legal|scripts)\/[\w./-]+/.test(sec);
  const lineOk = /:\d{2,5}|行\s*\d{2,5}|\d{3}\s*[–\-]\s*\d{3}/.test(sec);
  return pathOk && lineOk;
}

function needsCallSig(ver) {
  const day = String(ver || '').replace(/[a-z]+$/i, '');
  const letter = String(ver || '').slice(10);
  if (day > '2026-10-02') return true;
  return day === '2026-10-02' && letter >= 'v';
}

function checkCallSig(md, fails) {
  if (!needsCallSig(planDocVer(md))) return;
  const sec = extractSection(md, /逻辑链/) || '';
  if (!/`[A-Za-z_$][\w$]*\([^`\n]*\)`/.test(sec)) return;
  if (!/形参/.test(sec)) fails.push('2026-10-02v 起逻辑链里的调用必须写形参（规范 §4.2-352）');
}

function needsMergeShip(ver) {
  const day = String(ver || '').replace(/[a-z]+$/i, '');
  return day >= '2026-09-23';
}

const PRE_SHIP_KEYS = [
  { re: /认错主人/, name: '终检缺认错主人（§4.2-21）' },
  { re: /同一条链/, name: '终检缺同一条链（§4.2-23）' },
  { re: /半截成功/, name: '终检缺半截成功（§4.2-26）' },
  { re: /www|导出拷贝/, name: '终检缺 www/导出拷贝（§4.2-27）' },
  { re: /棘轮|整段剪/, name: '终检缺棘轮/整段剪（§4.2-28）' },
  { re: /加载顺序|\$jsFiles/, name: '终检缺加载顺序（§4.2-30）' },
  { re: /闸绿当完工/, name: '终检缺闸绿当完工（§4.2-31）' },
  { re: /force/, name: '终检缺 force（§4.2-33）' },
  { re: /并轮|统一发版/, name: '终检缺并轮/统一发版（§4.2-34）' },
  { re: /nativePlayerEnter/, name: '终检缺 nativePlayerEnter 链（§4.2-35）' },
  { re: /闸正则|read\('/, name: '终检缺闸正则锁真文件（§4.2-37）' },
  { re: /overlayLive|GifHold/, name: '终检缺 overlayLive/GifHold（§4.2-38）' },
  { re: /concat|债务/, name: '终检缺债务 concat（§4.2-39）' },
  { re: /病毒库|持续成长/, name: '终检缺质检病毒库/持续成长（§4.2-40）' }
];

function repoRead(rel) {
  const abs = path.join(REPO_ROOT, rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function checkPreShipStrict(md, fails) {
  const sec = extractSection(md, /发版前全面检查/);
  if (!sec || sec.length < 120) {
    fails.push('2026-09-23a 起必须有独立节「发版前全面检查」且逐条打开文件，禁止只写对照口号');
    return;
  }
  const unopenedHead = /状态：[^\n]*未开刀/.test(String(md || '').split(/\r?\n/).slice(0, 14).join('\n'));
  if (!unopenedHead) {
    PRE_SHIP_KEYS.forEach(function (item) {
      if (!item.re.test(sec)) fails.push(item.name + '（空壳「发版前全面检查」格；禁止把本句当提纲抄）');
    });
  }
  if (/setMode/.test(md)) {
    const sheet = repoRead('content/player-shell/mode/playerModeSheet.js');
    if (sheet && !/setMode\(\s*id\s*,\s*false\s*,\s*true\s*\)/.test(sheet)) {
      fails.push('终检打开 playerModeSheet：仍无 setMode(id, false, true)（§4.2-33）');
    }
  }
  if (/nativePlayerEnterGifHold|GifHold/.test(md)) {
    const hold = repoRead('content/js/nativePlayerEnterGifHold.js');
    const fog = repoRead('content/js/nativePlayerEnterFog.js');
    const { collectJsFiles } = require('./lib/tenonrail-version-js-files.cjs');
    const jsOrder = collectJsFiles(REPO_ROOT);
    if (!hold || !/overlayLive/.test(hold) || !/applyNativeVisual/.test(hold)) {
      fails.push('终检打开 EnterGifHold：缺 overlayLive 或 applyNativeVisual（§4.2-38）');
    }
    if (!fog || !/GifHold\.beforeVisual/.test(fog)) {
      fails.push('终检打开 EnterFog：未调用 GifHold.beforeVisual（§4.2-35）');
    }
    const iHold = jsOrder.indexOf('js/nativePlayerEnterGifHold.js');
    const iFog = jsOrder.indexOf('js/nativePlayerEnterFog.js');
    const iApp = jsOrder.indexOf('js/content-app.js');
    if (iHold < 0 || (iApp >= 0 && iHold > iApp)) {
      fails.push('终检打开 version-lists：EnterGifHold 必须在 content-app.js 之前（§4.2-30）');
    }
    if (iHold >= 0 && iFog >= 0 && iHold > iFog) {
      fails.push('终检打开 version-lists：EnterGifHold 必须排在 EnterFog 之前（§4.2-30）');
    }
  }
  const debt = repoRead('regression/locks/player-native-debt.cjs');
  if (/nativePlayerEnterGifHold/.test(md) && debt && !/nativePlayerEnterGifHold\.js/.test(debt)) {
    fails.push('终检打开 player-native-debt：concat 漏 nativePlayerEnterGifHold.js（§4.2-39）');
  }
}

function needsBehaviorTable(ver) {
  return String(ver || '').slice(0, 10) >= '2026-09-29';
}

function needsBehaviorIron(ver) {
  const raw = String(ver || '');
  const day = raw.slice(0, 10);
  const letter = raw.slice(10) || '';
  if (day > '2026-09-29') return true;
  if (day === '2026-09-29' && letter >= 'a') return true;
  return false;
}

// §4.2-671 退役位（只标不删体）：实测红 148 条，且它要求「对照并改 docs/鲁班锁-行为表.md」，
// 纯闸刀不改行为表规格值 ⇒ 无门搬进 leak-only＝每把闸面刀落笔即红（§4.2-630）。体与调用位不动。
function checkBehaviorTable(md, fails) {
  if (!needsBehaviorTable(planDocVer(md))) return;
  const gate = extractSection(md, /严格把关/) + extractSection(md, /发版前全面检查/);
  if (!/行为表/.test(gate) || !/docs\/鲁班锁-行为表\.md/.test(md)) {
    fails.push('文档≥2026-09-29 必须写对照并改 docs/鲁班锁-行为表.md（严格把关或发版前全面检查，规范 §4.2-229）');
  }
  if (!needsBehaviorIron(planDocVer(md))) return;
  if (!/碰哪/.test(md) || !/不碰哪/.test(md)) {
    fails.push('文档≥2026-09-29a 必须写碰哪一行、不碰哪一行（行为表铁规则，规范 §4.2-231）');
  }
  if (!/对不上/.test(md) || !/写回/.test(md)) {
    fails.push('文档≥2026-09-29a 必须写方案改完写回行为表，对不上就重改（规范 §4.2-231）');
  }
  checkBehaviorDir(md, fails);
}

function needsBehaviorDir(ver) {
  const raw = String(ver || '');
  const day = raw.slice(0, 10);
  const letter = raw.slice(10) || '';
  if (day > '2026-09-29') return true;
  if (day === '2026-09-29' && letter >= 'b') return true;
  return false;
}

function behaviorDirRows(table) {
  const start = String(table || '').indexOf('\n## 目录');
  if (start < 0) return [];
  const rest = String(table).slice(start + 1);
  const endRel = rest.search(/\n## /);
  const sec = endRel < 0 ? rest : rest.slice(0, endRel);
  const rows = [];
  sec.split(/\n/).forEach(function (ln) {
    if (!/^\|/.test(ln) || /\|\s*-+\s*\|/.test(ln)) return;
    const cols = ln.split('|').slice(1, -1).map(function (s) { return s.trim(); });
    if (cols.length < 3 || cols[0] === '一级') return;
    const names = [];
    const re = /\[([^\]]+)\]/g;
    const nameCell = cols[1] && /\[[^\]]+\]/.test(cols[1]) ? cols[1] : cols[0];
    let m;
    while ((m = re.exec(nameCell))) names.push(m[1].trim());
    if (!names.length) return;
    rows.push({ names: names, mark: cols[2], freeze: cols[3] || '' });
  });
  return rows;
}

function checkBehaviorDir(md, fails, rowsOverride) {
  if (!needsBehaviorDir(planDocVer(md))) return;
  const hits = [];
  const re = /目录完成度：([^\n]+)/g;
  let hit;
  while ((hit = re.exec(String(md || '')))) hits.push(hit[1].trim());
  if (!hits.length) {
    fails.push('文档≥2026-09-29b 必须写「目录完成度：」加要改的二级名（规范 §4.2-233）');
    return;
  }
  const rows = rowsOverride || behaviorDirRows(fs.readFileSync(require('./lib/tenonrail-paths.cjs').behaviorTablePath(REPO_ROOT), 'utf8'));
  hits.forEach(function (raw) {
    raw.split('；').forEach(function (part) {
      const name = part.trim();
      if (!name) return;
      const row = rows.filter(function (r) {
        return r.names.some(function (n) { return n === name; });
      })[0];
      if (!row) {
        fails.push('目录完成度对不上行为表二级：「' + name + '」（规范 §4.2-233）');
        return;
      }
      if (!/^完整/.test(row.mark)) {
        fails.push('行为表目录「' + name + '」还是未完整，先走现网补表再开工（规范 §4.2-233）');
      }
    });
  });
  checkFlowDir(md, fails, rows);
}

function needsFlow04l(ver) {
  const raw = String(ver || '');
  const day = raw.slice(0, 10);
  const letter = raw.slice(10) || '';
  if (day > '2026-10-04') return true;
  return day === '2026-10-04' && letter >= 'l';
}

function checkFlowDir(md, fails, rowsOverride) {
  if (!needsFlow04l(planDocVer(md))) return;
  const text = String(md || '');
  if (!/目录冻结：/.test(text)) {
    fails.push('文档≥2026-10-04l 必须写「目录冻结：」加要改的二级名（规范 §4.2-391）');
  }
  if (!/金路径：/.test(text) && !/模拟器：不上/.test(text)) {
    fails.push('文档≥2026-10-04l 必须写「金路径：」点哪看见什么，或「模拟器：不上」（规范 §4.2-391）');
  }
  if (!/对上号|解压号|ota 对上/.test(text) && !/模拟器：不上/.test(text)) {
    fails.push('文档≥2026-10-04l 金路径须写机器对上解压号再测，禁止热更脚本结束就测旧包（规范 §4.2-391）');
  }
  const done = [];
  const re = /目录完成度：([^\n]+)/g;
  let hit;
  while ((hit = re.exec(text))) done.push(hit[1]);
  const freezeLine = (text.match(/目录冻结：([^\n]+)/) || [])[1] || '';
  const rows = rowsOverride || behaviorDirRows(fs.readFileSync(require('./lib/tenonrail-paths.cjs').behaviorTablePath(REPO_ROOT), 'utf8'));
  done.join('；').split(/[；;]/).forEach(function (part) {
    const name = part.trim();
    if (!name) return;
    if (freezeLine && freezeLine.indexOf(name) < 0) {
      fails.push('目录冻结须列出目录完成度里的「' + name + '」（规范 §4.2-391）');
    }
    const row = rows.filter(function (r) {
      return r.names.some(function (n) { return n === name; });
    })[0];
    if (row && /^冻/.test(row.freeze || '') && !/不碰对错|撤销/.test(text)) {
      fails.push('冻结块「' + name + '」须写不碰对错或人原句点名撤销（规范 §4.2-391）');
    }
  });
}

function needsArgue(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-09-23') return true;
  if (day === '2026-09-23' && letter >= 'c') return true;
  return false;
}

function needsSelfTest(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-09-24') return true;
  if (day === '2026-09-24' && letter >= 'c') return true;
  return false;
}

function needsSelfTestStrict(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-09-24') return true;
  if (day === '2026-09-24' && letter >= 'f') return true;
  return false;
}

function needsIronRoot(ver) {
  if (!ver) return false;
  return ver.slice(0, 10) >= '2026-09-25';
}

function checkIronRoot(md, fails) {
  if (!/铁证/.test(md) || !/根因/.test(md)) {
    fails.push('2026-09-25 起方案必须写铁证根因（规范 §4.2-98）');
  }
  if (!/无铁证[\s\S]{0,40}加探针|没有铁证[\s\S]{0,40}加探针/.test(md)) {
    fails.push('2026-09-25 起无铁证必须写加探针，禁止改行为或加固（规范 §4.2-98）');
  }
}

function needsScanRepair(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-10-08') return true;
  return day === '2026-10-08' && letter >= 'p';
}

function isRepairScanPlan(md) {
  return /维修|排障|漏洞|漂移|修复/.test(md) || /是否涉及唯一真相源：\s*涉及/.test(md);
}

function needsScanWriter(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-21') return true;
  return day === '2026-10-21' && letter >= 'f';
}

function checkScanRepair(md, fails) {
  if (!needsScanRepair(planDocVer(md))) return;
  if (!isRepairScanPlan(md)) return;
  const sec = extractSection(md, /函数推演/) || '';
  const body = sec.length >= 40 ? sec : md;
  if (!/穷扫/.test(body)) {
    fails.push('2026-10-08p 起查漏洞/维修必须在函数推演写穷扫，禁止只改主路径（规范 §4.2-513）');
    return;
  }
  if (!/[A-Za-z_][A-Za-z0-9_]*\s*\(/.test(body) && !/`[A-Za-z_][A-Za-z0-9_]*`/.test(body)) {
    fails.push('穷扫必须写被扫符号（规范 §4.2-513）');
  }
  const citeRe = /非点击驱动/.test(md)
    ? /(?:content|api|includes|mobile|regression|scripts)\/[\w./-]+\.(?:js|cjs|php|java):\d+/g
    : /(?:content|api|includes|mobile)\/[\w./-]+\.(?:js|php|java):\d+/g;
  const hits = body.match(citeRe) || [];
  const files = {};
  hits.forEach(function (h) {
    files[h.replace(/:\d+$/, '')] = true;
  });
  if (Object.keys(files).length < 2) {
    fails.push('穷扫必须列出不少于两个不同调用方文件:行号（规范 §4.2-513）');
  }
  if (needsScanWriter(planDocVer(md))) {
    if (!/写入上游/.test(body) || !/直接调用方/.test(body)) {
      fails.push('穷扫须写写入上游与直接调用方（规范 §4.2-513）');
    }
  }
}

function needsDeduceFirst(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-10-05') return true;
  return day === '2026-10-05' && letter >= 'q';
}

function needsProbeCaller(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-10-05') return true;
  return day === '2026-10-05' && letter >= 'w';
}

function needsGoalFit(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-10-05') return true;
  return day === '2026-10-05' && letter >= 'v';
}

function checkRepairPlanIron(md, fails) {
  if (!/维修实施方案|维修方案/.test(String(md || '').slice(0, 800))) return;
  var walk = (String(md).split('## 函数推演')[1] || '').split('\n## ')[0];
  var faults = (String(md).split('## 窗内故障')[1] || '').split('\n## ')[0];
  if (/不改/.test(walk) || /不改/.test(faults)) {
    fails.push('维修方案的函数推演和窗内故障不许写不改：每条都改到根因那一次赋值');
  }
  (walk + '\n' + (String(md).split('## 分刀')[1] || '').split('\n## ')[0]).split(/\r?\n/).forEach(function (line) {
    if (!/推演到头|算查完|查完了/.test(line)) return;
    if (/现有科技无法达到|现有硬件无法做到|代码逻辑不成立/.test(line)) return;
    fails.push('还有尽头或分支没查完，不能算查完：' + line.replace(/^\s+|\s+$/g, '').slice(0, 40));
  });
  var knife = (String(md).split('## 分刀')[1] || '').split('\n## ')[0];
  var planBody = String(md).split(/\n## 变更日志/)[0];
  planBody.split(/\r?\n/).forEach(function (line) {
    if (!/还没走到|还没查完|不能保证|没走到/.test(line)) return;
    var force = /现有科技无法达到|现有硬件无法做到|代码逻辑不成立/.test(line);
    var cite = /(?:content|api|includes|mobile)\/[\w./-]+\.(?:js|php|java|css):\d+/.test(line);
    if (force && /调用方/.test(line) && cite) return;
    fails.push('后半段也不能停：不能保证就继续查根因：' + line.replace(/^\s+|\s+$/g, '').slice(0, 40));
  });
  faults.split(/\r?\n/).forEach(function (line) {
    if (!/(?<!不)是错误/.test(line)) return;
    var cols = line.split('|');
    var probe = (cols[2] || '').trim();
    if (!probe) {
      fails.push('是错误的行没有探针名，写不进修改实施方案');
      return;
    }
    var at = knife.indexOf(probe);
    var eol = knife.indexOf('\n', at);
    var slice = at < 0 ? '' : knife.slice(at, eol < 0 ? knife.length : eol);
    if (at < 0 || !/(?:content|api|includes|mobile)\/[\w./-]+\.(?:js|php|java|css):\d+/.test(slice)) {
      fails.push('是错误必须写进修改实施方案的分刀，并写到文件行号：' + probe);
      return;
    }
    if (/\.accept\s*\(|\breason\s*:/.test(slice) && !/走错枝|优化失效|被覆盖|被删|优化没走到/.test(slice)) {
      fails.push('只改记账行不算改好：' + probe);
    }
    if (!/走错枝|优化失效|被覆盖|被删|优化没走到/.test(slice)) {
      fails.push('日志只是信号，要写明优化失效、被覆盖、被删还是走错枝：' + probe);
      return;
    }
    if (/还没走到|还没查完|不能保证/.test(slice)) {
      fails.push('不能保证就继续查根因，不能停在方案里：' + probe);
      return;
    }
    if (!/保证改好/.test(slice)) {
      fails.push('是错误必须写保证改好的那一次赋值：' + probe);
      return;
    }
    if (/不可抗力/.test(slice) && !/现有科技无法达到|现有硬件无法做到|代码逻辑不成立/.test(slice)) {
      fails.push('不可抗力只许现有科技无法达到、现有硬件无法做到或代码逻辑不成立：' + probe);
      return;
    }
    if (/不可抗力/.test(slice) && !/调用方/.test(slice)) {
      fails.push('不可抗力必须同一行写已打开的调用方：' + probe);
      return;
    }
    var cites = slice.match(/(?:content|api|includes|mobile)\/[\w./-]+\.(?:js|php|java|css):\d+/g) || [];
    var callerOk = false;
    cites.forEach(function (cite) {
      var m = cite.match(/^(.*):(\d+)$/);
      if (!m) return;
      var abs = path.join(REPO_ROOT, m[1]);
      if (!fs.existsSync(abs)) return;
      var lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
      var text = lines[Number(m[2]) - 1] || '';
      if (!/\.accept\s*\(|\baccept\s*\(|\breason\s*:/.test(text)) callerOk = true;
    });
    if (!callerOk) {
      fails.push('不可抗力停在记账行，调用方没打开：' + probe);
    }
  });
}

function checkGoalFit(md, fails) {
  if (!needsGoalFit(planDocVer(md))) return;
  const argue = (md.split(/##\s*论证/)[1] || '').split(/\n##\s/)[0];
  if (!/可行性/.test(argue)) {
    fails.push('2026-10-05v 起论证必须写可行性（规范 §4.2-425）');
  }
  md.split(/\r?\n/).forEach(function (line) {
    if (!/做不到|达不到|无法实现|不能做到/.test(line)) return;
    if (!/不可抗力/.test(line) || !/(?:content|api|includes|mobile)\/[\w./-]+\.(?:js|php|java):\d+/.test(line)) {
      fails.push('2026-10-05v 起做不到必须同一行写不可抗力和文件行号，禁止自作主张判定不能（规范 §4.2-425）');
    }
  });
}

function checkDeduceFirst(md, fails) {
  if (!needsDeduceFirst(planDocVer(md))) return;
  const sec = extractSection(md, /函数推演/);
  if (!sec || sec.length < 40) {
    fails.push('2026-10-05q 起排障必须有独立节「函数推演」，能走到的函数先推演到头（规范 §4.2-422）');
    return;
  }
  if (!/对的走法/.test(sec) || !/错的走法/.test(sec)) {
    fails.push('函数推演必须写对的走法和错的走法（规范 §4.2-422）');
  }
  const deduceCite = /非点击驱动/.test(md)
    ? /(?:content|api|includes|mobile|regression|scripts)\/[\w./-]+\.(?:js|cjs|php|java):\d+/
    : /(?:content|api|includes|mobile)\/[\w./-]+\.(?:js|php|java):\d+/;
  if (!deduceCite.test(sec)) {
    fails.push('函数推演必须写到打开过的文件:行号（规范 §4.2-422）');
  }
  sec.split(/\r?\n/).forEach(function (line) {
    if (!/不明原因|只能加探针/.test(line)) return;
    if (/禁止/.test(line) || /推演到头仍不能从分支得到/.test(line)) return;
    fails.push('函数推演禁止把没走完写成不明原因或只能加探针；探针只许和「推演到头仍不能从分支得到」同一行（规范 §4.2-422）');
  });
  if (!needsProbeCaller(planDocVer(md))) return;
  sec.split(/\r?\n/).forEach(function (line) {
    if (!/推演到头仍不能从分支得到/.test(line)) return;
    if (/调用方/.test(line) && /(?:content|api|includes|mobile)\/[\w./-]+\.(?:js|php|java):\d+/.test(line)) return;
    fails.push('2026-10-05w 起「推演到头仍不能从分支得到」同一行必须写已打开的调用方和文件:行号（规范 §4.2-422）');
  });
}

// §4.2-671 退役位（只标不删体）：40 份在审方案实测红 95 条，且 --draft／§4.2-610 已核同一件事。
// 函数体与调用位一字不动——ship-spec-lock 拿符号名当存在核，删体＝红别把刀。
function checkArgue(md, fails) {
  const sec = extractSection(md, /论证/);
  if (!sec || sec.length < 80) {
    fails.push('2026-09-23c 起必须有独立节「论证」且写清可修/不可修（规范 §4.2 第 42 条）');
    return;
  }
  if (!/可修/.test(sec)) fails.push('论证节必须写可修刀如何消现象（规范 §6 2.1）');
  if (!/不可修|补探针/.test(sec)) fails.push('论证节必须写不可修/补探针挂钩够不够（规范 §6 2.1）');
  if (!/风险/.test(sec) && !/降低/.test(sec)) {
    fails.push('论证发现风险必须写进风险与降低（规范 §4.2 第 42 条）');
  }
  if (!/只改不发版/.test(md)) {
    fails.push('2026-09-23c 起必须写前面的刀只改不发版（规范 §4.2 第 41 条）');
  }
  if (!/最后一轮/.test(md) || !/apk|APK|deploy:fast/.test(md)) {
    fails.push('2026-09-23c 起须 APK 的刀留最后一轮打壳，不准问人（规范 §4.2 第 41 条）');
  }
  require('./lib/tenonrail-plan-keep.cjs').checkArgueKeep(md, fails);
  require('./lib/tenonrail-plan-walk.cjs').checkWalk(md, fails);
}

function checkSelfTest(md, fails, opts) {
  const sec = extractSection(md, /自测回归/);
  if (!sec || sec.length < 40) {
    fails.push('2026-09-24 起必须有独立节「自测回归」：每刀写目标赋值断言与套件路径（规范 §4.2 第 84 条）');
    return;
  }
  if (!/断言|锁|目标赋值/.test(sec)) {
    fails.push('自测回归必须写断言/锁/目标赋值，禁止只写「有 stash 字样」');
  }
  if (!/禁止/.test(sec)) {
    fails.push('自测回归必须写禁止的错赋值（规范 §6 2.2 L2）');
  }
  if (!/regression\//.test(sec)) {
    fails.push('自测回归必须点名 regression/ 套件路径');
  }
  if (opts && opts.strict) {
    if (!/目标赋值/.test(sec) || !/regression\/local\//.test(sec)) {
      fails.push('2026-09-24f 起自测回归表须含：目标赋值、禁止、regression/local/ 路径（规范 §6 2.2）');
    }
    if (!/L1|接线/.test(sec)) {
      fails.push('2026-09-24f 起须写明 L1 接线绿不算完工（规范 §6 2.2）');
    }
  }
  const planL2 = require('./lib/tenonrail-plan-l2.cjs');
  const suiteKeep = require('./lib/tenonrail-plan-suite-keep.cjs');
  const neighborSkip = suiteKeep.neighborStayNames(md);
  const suiteHits = planL2.suitePathsFromSelfTest(md);
  if ((planL2.statusIsOpened(md) || planL2.needsPreAudit(planDocVer(md))) && suiteHits.length) {
    suiteHits.forEach(function (rel) {
      const suiteBase = rel.replace(/^.*\//, '').replace(/\.cjs$/, '');
      if (neighborSkip.indexOf(suiteBase) >= 0) return;
      const abs = path.join(REPO_ROOT, rel.replace(/\//g, path.sep));
      const body = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
      if (!body) {
        fails.push('自测回归点名的套件不存在：' + rel);
        return;
      }
      const strict = !!(opts && opts.strict);
      const v = planL2.verdictOpenedSuite(md, body, { minStrong: strict ? 2 : 1 });
      if (!v.ok) {
        fails.push('已开刀方案的 ' + rel + '：' + v.reason + '（规范 §4.2 第 90 条；禁止 L1 冒充 L2）');
      }
    });
  }
}

function needsRiskCitations(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-09-22') return true;
  if (day === '2026-09-22' && letter >= 'f') return true;
  return false;
}

const PATH_SRC = '(content|mobile|includes|api|regression|legal|scripts|download|pay)/[\\w./-]+\\.(?:js|cjs|mjs|php|java|xml|json|css|html|md|ts|gradle)';

function allowMissingCite(sec, idx) {
  const w = String(sec || '').slice(Math.max(0, idx - 48), idx + 96);
  return /新建|新文件|迁出|将创建|误造|禁止|不得出现|尚未存在/.test(w);
}

function extractCitedPaths(sec) {
  const re = new RegExp(PATH_SRC, 'g');
  const out = [];
  let m;
  while ((m = re.exec(sec))) {
    out.push({ file: m[0].replace(/\\/g, '/'), index: m.index });
  }
  return out;
}

function extractPathLineCites(sec) {
  const re = new RegExp(PATH_SRC, 'g');
  const cites = [];
  let m;
  while ((m = re.exec(String(sec || '')))) {
    const file = m[0].replace(/\\/g, '/');
    const after = sec.slice(m.index + m[0].length, m.index + m[0].length + 100);
    let start = 0;
    let end = 0;
    let lm = after.match(/^\s*[:：]\s*(\d{2,6})\b/);
    if (lm) {
      start = Number(lm[1]);
      end = start;
    } else {
      lm = after.match(/^[\s`'"\w./()!第-]{0,80}行\s*(\d{2,6})\b/);
      if (lm) {
        start = Number(lm[1]);
        end = start;
      } else {
        lm = after.match(/^[\s`'"\w./()!<>:-]{0,80}?(\d{2,6})\s*[–\-]\s*(\d{2,6})\b/);
        if (lm) {
          start = Number(lm[1]);
          end = Number(lm[2]);
        }
      }
    }
    if (start >= 1 && end >= start) {
      cites.push({ file: file, start: start, end: end, index: m.index });
    }
  }
  return cites;
}

function verifyRiskCitations(sec, opts) {
  const fails = [];
  const minCites = (opts && opts.minCites) || 0;
  const text = String(sec || '');
  extractCitedPaths(text).forEach(function (p) {
    const abs = path.join(REPO_ROOT, p.file.replace(/\//g, path.sep));
    if (!fs.existsSync(abs) && !allowMissingCite(text, p.index)) {
      fails.push('风险节路径不存在：' + p.file);
    }
  });
  const cites = extractPathLineCites(text);
  cites.forEach(function (c) {
    const abs = path.join(REPO_ROOT, c.file.replace(/\//g, path.sep));
    if (!fs.existsSync(abs)) {
      if (!allowMissingCite(text, c.index)) {
        fails.push('风险节行号文件不存在：' + c.file + ':' + c.start);
      }
      return;
    }
    const n = fs.readFileSync(abs, 'utf8').split(/\r?\n/).length;
    if (c.start > n || c.end > n) {
      const span = c.end !== c.start ? '–' + c.end : '';
      fails.push('风险节行号超出文件：' + c.file + ':' + c.start + span + '（文件 ' + n + ' 行）');
    }
  });
  if (minCites && cites.length < minCites) {
    fails.push('2026-09-22f 起风险节至少 ' + minCites + ' 条可解析的路径+行号（规范 §4.3）');
  }
  return fails;
}

/**
 * §4.2-664＋§4.2-670：leak-only 早退枝之后那些判据，对文档版本 ≥2026-10-15d 的稿一行都不跑。
 * 清单按本文件源码静态生成（名＋行号＋承接方），条数不写死——有人往死枝里加判据，
 * 条数就变，锁件 gate-self-hole 会红，逼他当轮决定"搬进 leak-only 还是标注只服务旧稿"。
 * §4.2-670：承接方分三档，且"谁在跑"按强制入口现算——只查 checkPlanLeakOnly 体内同名会把
 * 「我没扫到」印成「没人跑」（本轮实测：59 条「无人跑」里只有 10 条真死，18 条其实被 preflight／
 * lint-draft／注册套件跑着，31 条只在自己 lib 的 selfTest 里）。来源清单不写死第二份名单。
 */
function sliceNamedFnBody(text, fn) {
  const src = String(text || '');
  const at = src.indexOf('function ' + fn + '(');
  if (at < 0) return '';
  const rest = src.slice(at);
  const nxt = rest.slice(1).search(/^function /m);
  return nxt > 0 ? rest.slice(0, nxt + 1) : rest;
}

/** leak-only 早退枝的正文范围（边界按符号现算，§4.2-666 不许写死行号）；取不到返回 null */
function leakBranchRange() {
  let lines = [];
  try { lines = fs.readFileSync(__filename, 'utf8').split(/\r?\n/); } catch (e) { return null; }
  const at = lines.findIndex(function (l) {
    return /if \(writeShell\.needsLeakOnlyCheck\(planDocVer\(md\)\)\) \{/.test(l);
  });
  const ret = at < 0 ? -1 : lines.findIndex(function (l, i) {
    return i > at && /return \{ ok: leakFails\.length === 0, fails: leakFails \};/.test(l);
  });
  if (at < 0 || ret < 0) return null;
  return { from: at, ret: ret, lines: lines };
}

function leakBranchBodyText() {
  const r = leakBranchRange();
  if (!r) return '';
  return r.lines.slice(r.from, r.ret + 1).join('\n');
}

/**
 * §4.2-670 承接面＝write-shell 的 checkPlanLeakOnly 体 ∪ gate 自己的 leak-only 枝体。
 * 只认前者会把自己刚挂进 leak-only 的判据继续报成「无人跑」（⑦ 挂的 checkSuiteClaims 就落在这个盲区）。
 */
function leakOnlyCovered() {
  const wsRel = path.join(__dirname, 'lib', 'tenonrail-plan-write-shell.cjs');
  let ws = '';
  try { ws = fs.readFileSync(wsRel, 'utf8'); } catch (e) { ws = ''; }
  const bodies = [sliceNamedFnBody(ws, 'checkPlanLeakOnly'), leakBranchBodyText()];
  const out = [];
  bodies.forEach(function (body) {
    (String(body).match(/\bcheck[A-Z]\w*\s*\(/g) || []).forEach(function (x) {
      const n = x.replace(/\s*\($/, '');
      if (n !== 'checkPlanLeakOnly' && out.indexOf(n) < 0) out.push(n);
    });
  });
  return out;
}

/** 强制入口清单的单一来源：HEAD 的 run.cjs 注册表（读 git 不读工作树——他窗未提交行会冒领"已有人跑"） */
function registeredSuiteRels() {
  try {
    const txt = require('child_process').execFileSync(
      'git', ['show', 'HEAD:regression/run.cjs'],
      { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const uniq = [];
    (String(txt).match(/(?:local|locks)\/[A-Za-z0-9_.-]+\.cjs/g) || []).forEach(function (m) {
      const rel = 'regression/' + m;
      if (uniq.indexOf(rel) < 0) uniq.push(rel);
    });
    return { rels: uniq, absent: '' };
  } catch (e) {
    return { rels: [], absent: '取不到 HEAD 的 run.cjs 注册表（' + String(e.message || e).slice(0, 60) + '）' };
  }
}

function forcedEntrySources() {
  const reg = registeredSuiteRels();
  const srcs = [
    { 名: 'preflight', 件: 'scripts/tenonrail-plan-preflight.cjs' },
    { 名: 'lint-draft', 件: 'scripts/lib/tenonrail-plan-lint-draft.cjs' },
    { 名: 'cut-guard', 件: 'scripts/lib/tenonrail-plan-cut-guard.cjs' },
    { 名: 'write-shell', 件: 'scripts/lib/tenonrail-plan-write-shell.cjs' },
    { 名: 'gate 死枝外', 件: 'scripts/tenonrail-plan-gate.cjs' },
  ];
  reg.rels.forEach(function (rel) { srcs.push({ 名: '注册套件', 件: rel }); });
  return { sources: srcs, absent: reg.absent, 注册数: reg.rels.length };
}

/** 只认「调用」：函数定义行与注释行不算（本轮探针第一版就是把定义当调用，得出"真死只有 1 条"的错数） */
function isCallLine(ln, name) {
  const line = String(ln || '');
  if (!new RegExp('\\b' + name + '\\s*\\(').test(line)) return false;
  if (new RegExp('function\\s+' + name + '\\s*\\(').test(line)) return false;
  if (/^\s*(\/\/|\*|\/\*?)/.test(line)) return false;
  return true;
}

function trackedScriptFiles() {
  try {
    const txt = require('child_process').execFileSync(
      'git', ['-c', 'core.quotepath=false', 'ls-files', 'scripts', 'regression'],
      { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    return String(txt).split(/\r?\n/).filter(function (f) { return /\.cjs$/.test(f); });
  } catch (e) { return { absent: true }; }
}

/**
 * 一趟扫描建索引：来源集读一次，同时记下「谁定义了这条判据」与「哪些调用点算有人在跑」。
 * 旧实现是 67 个名字各读一遍约 290 个文件（≈2 万次同步读，实测 9.8s）；这里一次读完并按进程缓存。
 * 口径一字不变：只认调用（排除 function 定义行与注释行），gate 里死枝范围内那次永不执行的调用不算「有人跑」。
 */
let forcedIndexCache = null;
function forcedIndex(deadFrom, deadTo) {
  if (forcedIndexCache) return forcedIndexCache;
  const fe = forcedEntrySources();
  const srcName = {};
  (fe.sources || []).forEach(function (sr) { srcName[sr.件] = sr.名; });
  const entryCalls = {};
  const ownCalls = {};
  const definedIn = {};
  const all = trackedScriptFiles();
  const defRe = /^function\s+([A-Za-z0-9_]+)\s*\(/;
  const callRe = /\b(check[A-Z]\w*)\s*\(/g;
  function bump(map, k, v) { (map[k] || (map[k] = [])).push(v); }
  (all.length ? all : Object.keys(srcName)).forEach(function (rel) {
    let ls = [];
    try { ls = fs.readFileSync(path.join(REPO_ROOT, rel.replace(/\//g, path.sep)), 'utf8').split(/\r?\n/); } catch (e) { return; }
    const isGate = rel === 'scripts/tenonrail-plan-gate.cjs';
    const selfNames = {};
    ls.forEach(function (ln) {
      const m = defRe.exec(ln);
      if (m && definedIn[m[1]] === undefined) { definedIn[m[1]] = rel; selfNames[m[1]] = 1; }
    });
    ls.forEach(function (ln, i) {
      const n = i + 1;
      if (isGate && deadFrom && n > deadFrom && n <= deadTo) return;
      if (/^\s*(\/\/|\*|\/\*?)/.test(ln)) return;
      let m;
      callRe.lastIndex = 0;
      while ((m = callRe.exec(ln))) {
        const name = m[1];
        if (new RegExp('function\\s+' + name + '\\s*\\(').test(ln)) continue;
        if (srcName[rel]) bump(entryCalls, name, srcName[rel] + '@:' + n);
        if (selfNames[name]) bump(ownCalls, name, rel + '@:' + n);
      }
    });
  });
  forcedIndexCache = { entryCalls: entryCalls, ownCalls: ownCalls, definedIn: definedIn, absent: fe.absent, 注册数: fe.注册数 };
  return forcedIndexCache;
}

/**
 * §4.2-672：查「有没有人跑」只能走这一份索引——两处（强制入口档、自家 selfTest 档）共用同一口径，
 * 免得日后有人改了入口清单却忘了改自调用那档，又给出一个"看着绿其实取数是空的"结论。
 */
function forcedCallerOf(name, sources, deadFrom, deadTo) {
  const ix = forcedIndex(deadFrom, deadTo);
  if (sources && sources.length && String(sources[0].名 || '') === '自家') {
    const rel = String(sources[0].件 || '');
    return (ix.ownCalls[name] || []).filter(function (h) { return h.indexOf(rel + '@:') === 0; });
  }
  return ix.entryCalls[name] || [];
}

function leakedBranchInventory() {
  const r = leakBranchRange();
  if (!r) return { absent: '早退枝定位不到（gate 结构变了？）', rows: [] };
  let end = r.lines.length;
  for (let i = r.ret + 1; i < r.lines.length; i++) {
    if (/^function /.test(r.lines[i])) { end = i; break; }
  }
  const covered = leakOnlyCovered();
  const ix = forcedIndex(r.ret + 1, end);
  if (ix.absent) return { absent: '取不到强制入口来源清单（' + ix.absent + '；第四档判不了，规范 §4.2-670）', rows: [] };
  const rows = [];
  for (let i = r.ret + 1; i < end; i++) {
    const m = r.lines[i].match(/\b(check[A-Z]\w*)\s*\(/);
    if (!m) continue;
    let by;
    if (covered.indexOf(m[1]) >= 0) by = 'leak-only 已跑';
    else if ((ix.entryCalls[m[1]] || []).length) by = '强制入口已跑：' + ix.entryCalls[m[1]].slice(0, 3).join(',');
    else if ((ix.ownCalls[m[1]] || []).length) by = '只在自家 selfTest：' + ix.definedIn[m[1]];
    else by = '全仓零调用（真死）';

    rows.push({ name: m[1], line: i + 1, by: by });
  }
  if (!rows.length) return { absent: '死枝里一处具名判据都没扫到（抽取形变了？）', rows: [] };
  return {
    rows: rows, from: r.from + 1, ret: r.ret + 1, to: end, covered: covered,
    注册套件数: ix.注册数, 来源缺席: ix.absent,
  };
}

function printLeakInventory(inv) {
  const buckets = {};
  inv.rows.forEach(function (r) {
    const c = String(r.by).indexOf('：');
    const k = c > 0 ? String(r.by).slice(0, c) : String(r.by);
    buckets[k] = (buckets[k] || 0) + 1;
  });
  const dead = inv.rows.filter(function (r) { return /^全仓零调用/.test(r.by); });
  process.stdout.write('[死枝清单] leak-only 早退（:' + inv.from + '-:' + inv.ret + '）跳过 :' + inv.ret
    + '-:' + inv.to + ' 整枝的 ' + inv.rows.length + ' 条具名判据，分档 '
    + Object.keys(buckets).map(function (k) { return k + ' ' + buckets[k]; }).join('／')
    + '（规范 §4.2-664／§4.2-670；逐条列名跑 TENONRAIL_LEAK_INVENTORY=1）\n');
  if (process.env.TENONRAIL_LEAK_INVENTORY === '1') {
    inv.rows.forEach(function (r) {
      process.stdout.write('  - ' + r.name + ' @:' + r.line + ' 承接：' + r.by + '\n');
    });
  }
  return { 分档: buckets, 真死: dead.map(function (r) { return r.name; }) };
}

/** 新挂载判据的版本门：下门当轮盖章，绝不追溯在途稿（§4.2-630 的教训） */
function needsMountedChecks(ver) {
  const v = String(ver || '');
  if (!v) return false;
  const day = v.slice(0, 10);
  const letter = v.slice(10) || '';
  if (day > '2026-10-19') return true;
  return day === '2026-10-19' && letter >= 'e';
}

/**
 * §4.2-669：「判据没跑」与「判据跑不动」是两件事。
 * 早退前拿一份内置夹具把整枝真跑一遍：throw＝跑不动，硬拦（修得掉的就是缺陷）；
 * 跑出判据红＝"该不该搬"的口径决定，只报条数、绝不进 fails——否则每把新刀落笔被中位 121 条红钉红，
 * 那正是 §4.2-630 的原病。夹具写在仓外临时目录：仓内不产生文件，任何副作用不落进仓。
 */
let dryRunBusy = false;

function dryRunDeadBranch() {
  if (dryRunBusy) return { crash: '', fails: 0 };  // 再入保护：万一夹具哪天落进 leak-only 枝，就会一路递归到栈爆
  dryRunBusy = true;
  const BT = String.fromCharCode(96);
  const FIX = '对照标准：docs/鲁班锁-实施方案标准规范.md\n文档版本：2026-10-15c\n状态：未开刀\n'
    + '## 逻辑链\n\n| 环 | 文件 | 必改 | 禁止岔路 |\n|---|---|---|---|\n'
    + '| 1 | ' + BT + 'content/js/tenonrailLoadCut.js' + BT + ' | ' + BT + 'core._cutPending' + BT + ' | x |\n\n'
    + '## 实现细节\n\n| 主人原句 | 对照规格 | 要改的赋值 | 禁止的错实现 |\n|---|---|---|---|\n'
    + '| a | b | ' + BT + 'content/js/tenonrailLoadCut.js:23' + BT + ' ' + BT + 'core._cutPending = 1;' + BT + ' | ' + BT + 'x = 0;' + BT + ' |\n\n'
    + '## 活路\n\n| 站 | 路径:行号 原文 | 动作 | 落地 |\n|---|---|---|---|\n'
    + '| 1 | ' + BT + 'content/js/tenonrailLoadCut.js:23' + BT + ' ' + BT + 'core._cutPending = 1;' + BT + ' | 改 | 不改 |\n';
  try {
    const dir = path.join(os.tmpdir(), 'tenonrail-deadbranch');
    fs.mkdirSync(dir, { recursive: true });
    const abs = path.join(dir, 'dead-branch-fixture.md');
    fs.writeFileSync(abs, FIX, 'utf8');
    let res = null;
    try {
      res = checkPlan(abs);
    } catch (e) {
      try { fs.unlinkSync(abs); } catch (e0) { }
      dryRunBusy = false;
      return { crash: String((e && e.message) || e).slice(0, 160), fails: -1 };
    }
    try { fs.unlinkSync(abs); } catch (e2) { }
    dryRunBusy = false;
    return { crash: '', fails: (res && res.fails ? res.fails.length : 0) };
  } catch (e3) {
    dryRunBusy = false;
    return { crash: 'dry-run 跑不起来（' + String(e3.message || e3).slice(0, 120) + '）', fails: -1 };
  }
}
function checkPlan(relOrAbs, mode) {
  const fails = [];
  const resolved = require('./lib/tenonrail-docs-rel.cjs').resolveDocsMd(
    path.isAbsolute(relOrAbs) ? path.relative(REPO_ROOT, relOrAbs).replace(/\\/g, '/') : relOrAbs,
    REPO_ROOT
  );
  const abs = path.isAbsolute(relOrAbs) && fs.existsSync(relOrAbs)
    ? relOrAbs
    : (resolved || path.join(REPO_ROOT, String(relOrAbs).replace(/\//g, path.sep)));
  if (!fs.existsSync(abs)) {
    return { ok: false, fails: ['方案文件不存在：' + relOrAbs] };
  }
  const md = fs.readFileSync(abs, 'utf8');
  const repairLane = require('./lib/tenonrail-plan-repair-lane.cjs');
  if (repairLane.isRepairKind(md)) {
    const rf = repairLane.checkRepairPlan(md);
    return { ok: rf.fails.length === 0, fails: rf.fails };
  }
  const writeShell = require('./lib/tenonrail-plan-write-shell.cjs');
  if (writeShell.needsLeakOnlyCheck(planDocVer(md))) {
    const fastLane = require('./lib/tenonrail-plan-fast-lane.cjs');
    /* 小改：六节仍核。三审三核、116／119／127、cite 墙、五件套域预言不跑。
       发版阻断不进这条，仍走下面的全套。 */
    if (fastLane.isSmallMark(md)) {
      const smallFails = [];
      fastLane.checkFastLane(md, REPO_ROOT).fails.forEach(function (f) { smallFails.push(f); });
      fastLane.checkSmallSubstance(md, REPO_ROOT).forEach(function (f) { smallFails.push(f); });
      return { ok: smallFails.length === 0, fails: smallFails };
    }
    const leakFails = writeShell.checkPlanLeakOnly(md);
    // §4.2-721 快稿通道：只往这一枝 push 一条节数下限红，本枝既有判据一条不放开；判定只此一家＝tenonrail-plan-fast-lane.cjs（§4.2-634）。
    require('./lib/tenonrail-plan-fast-lane.cjs').checkFastLane(md, REPO_ROOT).fails.forEach(function (f) { leakFails.push(f); });
    try {
      const rc = require('./lib/tenonrail-plan-review-copy.cjs');
      const rel = path.relative(REPO_ROOT, abs).replace(/\\/g, '/');
      rc.ensureReviewCopies(md, rel, REPO_ROOT);
      rc.checkReviewCopy(md, rel, REPO_ROOT, leakFails);
    } catch (e) { /* */ }
    // §4.2-668：断言强度自检挂 leak-only **真跑**枝（不是早退后的死枝）——恒真硬拦、vm 桩只报
    const claims = require('./lib/tenonrail-claim-verify.cjs').checkSuiteClaims(REPO_ROOT);
    claims.fails.forEach(function (f) { leakFails.push(f); });
    (claims.report || []).forEach(function (r) { process.stdout.write('[断言强度] ' + r + '\n'); });
    // §4.2-664：早退之前先把"这一枝跳过了什么"说出来；清单取不到即红，禁止静默跳过
    const inv = leakedBranchInventory();
    if (inv.absent) {
      leakFails.push('死枝清单取不到：' + inv.absent + '（规范 §4.2-664）');
    } else {
      printLeakInventory(inv);
      if (inv.来源缺席) {
        leakFails.push('强制入口清单取不全：' + inv.来源缺席
          + '（三档会把还在跑的判据误判成「全仓零调用」；规范 §4.2-670）');
      }
    }
    // §4.2-669：搬不搬是口径，跑不跑得动是事实——早退前先把整枝真跑一次。崩＝硬拦，红＝只报。
    const dry = dryRunDeadBranch();
    if (dry.crash) {
      leakFails.push('死枝跑不动：' + dry.crash + '（规范 §4.2-669）');
    } else {
      process.stdout.write('[死枝真跑] 老枝可执行；内置夹具判据红 ' + dry.fails
        + ' 条（只报不拦，去留须人判；规范 §4.2-669／§4.2-630）\n');
    }
    // §4.2-671：按实测红次数（0／2／5／14／15）把五条既有判据第一次挂进真跑枝；下门当轮盖章，不追溯在途稿。
    if (needsMountedChecks(planDocVer(md))) {
      require('./lib/tenonrail-plan-reveal.cjs').checkRevealState(md).forEach(function (f) { leakFails.push(f); });
      require('./lib/tenonrail-plan-rows.cjs').checkNumberedRows(md).forEach(function (f) { leakFails.push(f); });
      checkRepairPlanIron(md, leakFails);
      checkCallSig(md, leakFails);
      // checkPreShipStrict 不搬：它的 PRE_SHIP_KEYS（§4.2-21..40 那一串「终检缺…」）只在**非未开刀**态核，
      // 且内容全是发版面（www/导出拷贝、$jsFiles 加载顺序、overlayLive/GifHold 链、nativePlayerEnter…）
      // ⇒ 纯闸刀 0 产品码、不发版，逐条复述＝cargo-cult。搬判据的红次数必须在它将被施用的版本态下量，
      // 我在降级夹具里量到 15 条，那个数不适用于这里（规范 §4.2-671）。
    }
    pushKnifeReview(md, abs, leakFails, mode);
    return { ok: leakFails.length === 0, fails: leakFails };
  }
  checkCallSig(md, fails);
  const base = path.basename(abs);
  const legacyPlan = /发现广场实施方案|跟读录音实施方案/.test(base);
  MUST.forEach(function (item) {
    if (!item.re.test(md)) fails.push('方案缺：' + item.name);
  });
  if (!legacyPlan && /实施方案\.md$/.test(base)) {
    if (md.indexOf(STANDARD_MARK) < 0) {
      fails.push('新方案文首必须有：' + STANDARD_MARK);
    }
  }
  if (md.indexOf(STANDARD_MARK) >= 0) {
    STRICT_MUST.forEach(function (item) {
      if (item.name === '各刀风险与降低' && SKIP_KNIFE_RISK.test(base)) return;
      if (!item.re.test(md)) fails.push('标准规范要求缺：' + item.name);
    });
    if (/本轮不改/.test(md) && /(尺寸|字色|字号|规格|位置|#fff|72vw)/.test(md) && !/两端不同/.test(md)) {
      fails.push('人未点名两端不同，禁止用「本轮不改」给视觉另立一套');
    }
    if (!SKIP_KNIFE_RISK.test(base) && needsRiskLineNos(planDocVer(md))) {
      const riskSec = extractSection(md, /各刀风险与降低|风险与降低/);
      if (!riskHasPathAndLine(riskSec || md)) {
        fails.push('2026-09-22e 起风险节必须有打开过的文件路径和行号（规范 §4.3）');
      }
    }
    if (!SKIP_KNIFE_RISK.test(base) && needsRiskCitations(planDocVer(md))) {
      const riskSec = extractSection(md, /各刀风险与降低|风险与降低/) || md;
      verifyRiskCitations(riskSec, { minCites: 2 }).forEach(function (f) {
        fails.push(f);
      });
      if (/手改\s*`?mobile\/www|改\s*`?mobile\/www\/app/.test(md) && !/不要手改|禁止手改|www 是拷贝|导出拷贝/.test(md)) {
        fails.push('禁止把 mobile/www 当产品完工处（规范 §4.2 第 27 条）');
      }
      if (!/回滚|旧壳/.test(md)) fails.push('2026-09-22f 起必须写回滚与旧壳（规范 §3.1）');
      if (!/手测/.test(md)) fails.push('2026-09-22f 起必须写手测（规范 §3.1）');
      if (!/ota-only|deploy:fast|FTP|发版通道/.test(md)) {
        fails.push('2026-09-22f 起必须写发版通道（规范 §3.1）');
      }
      if (!/依赖|顺序|先做|后做/.test(md)) fails.push('2026-09-22f 起必须写依赖顺序（规范 §3.1）');
      if (/setMode\s*\(\s*id\s*\)/.test(riskSec) && !/force/.test(riskSec)) {
        fails.push('风险写了 setMode(id) 必须同时写 force（规范 §4.2 第 33 条）');
      }
    }
    if (!SKIP_KNIFE_RISK.test(base) && needsMergeShip(planDocVer(md))) {
      if (!/并轮|合并在同一轮|同一轮完成/.test(md)) {
        fails.push('2026-09-23 起必须写能并轮则同一轮完成（规范 §4.2 第 34 条）');
      }
      if (!/最后一刀|统一发版/.test(md)) {
        fails.push('2026-09-23 起必须写同一方案最后一刀才统一发版（规范 §4.2 第 34 条）');
      }
      checkPreShipStrict(md, fails);
    }
    if (!SKIP_KNIFE_RISK.test(base) && needsArgue(planDocVer(md))) {
      checkArgue(md, fails);
    }
    if (!SKIP_KNIFE_RISK.test(base) && needsIronRoot(planDocVer(md))) {
      checkIronRoot(md, fails);
    }
    if (!SKIP_KNIFE_RISK.test(base)) {
      checkDeduceFirst(md, fails);
      require('./lib/tenonrail-plan-root-join.cjs').checkPlanRootJoin(md, fails);
      require('./lib/tenonrail-plan-chain-index.cjs').checkChainIndexCite(md, fails);
      checkScanRepair(md, fails);
      require('./lib/tenonrail-plan-callers.cjs').checkCallersOpened(md, fails);
      require('./lib/tenonrail-plan-selfdrive.cjs').checkSelfDrive(md, fails);
      checkGoalFit(md, fails);
      checkRepairPlanIron(md, fails);
      require('./lib/tenonrail-plan-lock-truth.cjs').checkLockTruth(md, fails);
      require('./lib/tenonrail-plan-true-l2-lesson.cjs').checkTrueL2Lesson(md, fails);
      require('./lib/tenonrail-plan-exact.cjs').checkExact(md, fails);
      require('./lib/tenonrail-plan-repair-sem.cjs').checkRepairSem(md, fails);
      require('./lib/tenonrail-plan-ssot.cjs').checkSsot(md, fails);
      require('./lib/tenonrail-plan-audio-best.cjs').checkAudioBest(md, fails);
      require('./lib/tenonrail-plan-perfection.cjs').checkPlanPerfection(md, fails);
      require('./lib/tenonrail-plan-perfection.cjs').checkSameActionOneWriter(md, fails);
      require('./lib/tenonrail-plan-perfection.cjs').checkCallOrderCite(md, fails);
      require('./lib/tenonrail-plan-perfection.cjs').checkCaseSplit(md, fails);
      require('./lib/tenonrail-plan-cite-full.cjs').checkCiteFull(md, fails);
      const planRel = path.relative(REPO_ROOT, abs).replace(/\\/g, '/');
      require('./lib/tenonrail-plan-exec-log.cjs').checkExecLog(md, fails, {
        planRel: planRel,
        root: REPO_ROOT,
      });
      require('./lib/tenonrail-plan-self-consist.cjs').checkSelfConsist(md).forEach(function (f) {
        fails.push(f);
      });
    }
    if (!SKIP_KNIFE_RISK.test(base) && needsSelfTest(planDocVer(md))) {
      checkSelfTest(md, fails, { strict: needsSelfTestStrict(planDocVer(md)) });
    }
    if (!SKIP_KNIFE_RISK.test(base)) {
      require('./lib/tenonrail-impl-audit.cjs').checkImplAudit(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-claim-audit.cjs').checkClaimAudit(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-how.cjs').checkHow(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-chain.cjs').checkChain(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-harden.cjs').checkHarden(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-rows.cjs').checkNumberedRows(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-reveal.cjs').checkRevealState(md).forEach(function (f) {
        fails.push(f);
      });
      // §4.2-671 退役位（只标不删体）：实测红 378 条（每一类都要写触发／未触发），量级最大，留枝等主人拍。
      require('./lib/tenonrail-plan-reveal.cjs').checkTaskGate(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-fine.cjs').checkFine(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-live.cjs').checkLive(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-live.cjs').checkGodRoom(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-live.cjs').checkGodSplit(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-run.cjs').checkRun(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-premod.cjs').checkPreMod(md, planDocVer(md)).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-premod.cjs').checkInnerEdgeList(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-premod.cjs').checkClosedReaderRescan(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-door3.cjs').checkDoor3Sheet(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-live.cjs').checkWeld(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-suite-keep.cjs').checkSuiteKeep(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-suite-keep.cjs').checkOldSuiteClean().forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-suite-keep.cjs').checkPlanOldCouple().forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-suite-keep.cjs').checkPlanOldConflict(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-suite-keep.cjs').checkSuiteIterate(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-suite-keep.cjs').checkRegAhead(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-write-shell.cjs').checkWriteShell(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-suite-keep.cjs').checkGlobalEvolve(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-suite-keep.cjs').checkEvolveAct(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-suite-keep.cjs').checkOldSuiteHash().forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-suite-keep.cjs').checkGraduate(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-keep.cjs').checkKeep(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-prior-fail.cjs').checkPriorFail(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-argue-loop.cjs').checkArgueLoop(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-probe-callee.cjs').checkProbeCallee(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-review-absorb.cjs').checkReviewAbsorb(md).forEach(function (f) {
        fails.push(f);
      });
      // §4.2-652：类格宽窄不挂「主人审」触发；无审核词也拦
      require('./lib/tenonrail-plan-review-absorb.cjs').checkLeakClassWide(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-assembly.cjs').checkPlanAssembly(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-hard-anchor.cjs').checkHardAnchor(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-triad-close.cjs').checkTriadClose(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-open-state.cjs').checkPlanOpenState(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-audit-std.cjs').checkPlanAuditStd(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-full-scan-gap.cjs').checkFullScanGap(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-cite-verify.cjs').checkCiteVerify(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-copy.cjs').checkCopies(md, REPO_ROOT, false).fails.forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-deep-root.cjs').checkDeepRoot(md, fails);
      require('./lib/tenonrail-plan-deep-root.cjs').checkSelfDeclaredHeads(md).forEach(function (x) { fails.push(x); });
      require('./lib/tenonrail-plan-master-call.cjs').checkMasterCall(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-leak.cjs').checkLeakTranslate(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-kickoff.cjs').checkKickoffLeak(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-review.cjs').checkReview(md).forEach(function (f) {
        fails.push(f);
      });
      require('./lib/tenonrail-plan-part-gap.cjs').checkPartGap(md).forEach(function (f) {
        fails.push(f);
      });
      checkBehaviorTable(md, fails);
    }
  }
  if (/随机页实施方案/.test(base)) {
    [
      { re: /#player-search-trigger/, name: '随机页必须写藏搜索 #player-search-trigger' },
      { re: /margin-bottom: calc\(/, name: '随机页必须写运控 margin-bottom 上移避开定时' },
      { re: /#full-btn-favorite i/, name: '随机页必须写收藏 i 加大' },
      { re: /SdyRandomWebFog\.activate/, name: '随机页必须写网页雾当时取 activate' },
      { re: /hostH|canvasN/, name: '随机页必须写雾 hostH/canvasN 层字段' },
      { re: /__tenonrailHoldMiniBar/, name: '随机页必须写不唤迷你条' },
      { re: /position:\s*static/, name: '随机页互动条须 static 不能 relative+bottom 上移' },
      { re: /约占总宽|占总高|在唱片下/, name: '随机页参考图必须有元件相对位置' },
      { re: /ui-miss/, name: '随机页必须写布局错位 ui-miss' },
      { re: /searchV|favT|playW/, name: '随机页必须写 searchV/favT/playW 几何字段' },
      { re: /applyRandom|SdyRandomChromePart/, name: '随机页 App 枝必须写 applyRandom/SdyRandomChromePart' },
      { re: /网页走|App 走/, name: '随机页点名句须写网页走与 App 走' },
      { re: /两端同一视觉|同一套视觉规格/, name: '随机页必须写两端同一套视觉规格' },
      { re: /min\(72vw, 280px\)/, name: '随机页必须抄网页 --fp-vinyl min(72vw, 280px)' },
      { re: /color: #fff/, name: '随机页必须抄网页标题/时间 color: #fff' },
      { re: /3\.5px solid #fff/, name: '随机页必须抄网页播放圈 3.5px solid #fff' },
      { re: /sdy_native_cloud_sleep/, name: '随机页定时须抄网页 pill（sdy_native_cloud_sleep）' },
      { re: /padding-top: 12px/, name: '随机页唱片须在关闭下一行（.full-stage padding-top: 12px）' },
      { re: /position:\s*static/, name: '随机页运控须 position static 才能让进度在播放钮上' }
    ].forEach(function (item) {
      if (!item.re.test(md)) fails.push('标准规范要求缺：' + item.name);
    });
    if (/本轮不改/.test(md) && /(尺寸|字色|字号|规格|位置|#fff|72vw)/.test(md) && !/两端不同/.test(md)) {
      fails.push('人未点名两端不同，禁止用「本轮不改」给视觉另立一套');
    }
  }

  const gate = extractSection(md, /严格把关/);
  if (!gate.trim()) {
    fails.push('缺独立节「严格把关」（坑表不算；必须对照现网函数逐条写）');
  } else if (!/(content|api|includes|regression)\/[\w./-]+\.(js|php|cjs)/.test(gate)) {
    fails.push('严格把关未点名现网文件（要有 content/ api/ includes/ regression/ 下的 js/php/cjs）');
  }

  const domainMs = md.match(/regression\/domains\/([\w-]+)/g) || [];
  const domains = unique(domainMs.map(function (s) {
    const m = s.match(/regression\/domains\/([\w-]+)/);
    return m ? m[1] : '';
  })).filter(function (slug) {
    return slug && slug !== 'README' && slug !== 'path-map';
  });
  const ownedMs = md.match(/regression\/domains\/([\w-]+)\/(?:prophecy\.md|contracts\.json)/g) || [];
  const owned = unique(ownedMs.map(function (s) {
    const m = s.match(/regression\/domains\/([\w-]+)\//);
    return m ? m[1] : '';
  }));
  if (!domains.length) {
    fails.push('方案未写 regression/domains/<域>/');
  }
  domains.forEach(function (slug) {
    const dir = path.join(REPO_ROOT, 'regression', 'domains', slug);
    const prophecy = path.join(dir, 'prophecy.md');
    const contracts = path.join(dir, 'contracts.json');
    if (!fs.existsSync(prophecy)) fails.push('缺质检预言：regression/domains/' + slug + '/prophecy.md');
    if (!fs.existsSync(contracts)) fails.push('缺空态合同：regression/domains/' + slug + '/contracts.json');
  });
  owned.forEach(function (slug) {
    const contracts = path.join(REPO_ROOT, 'regression', 'domains', slug, 'contracts.json');
    if (!fs.existsSync(contracts)) return;
    let obj = {};
    try {
      obj = JSON.parse(fs.readFileSync(contracts, 'utf8'));
    } catch (e) {
      fails.push('contracts.json 无法解析：' + slug);
      return;
    }
    const empty = obj.empty || {};
    const keys = Object.keys(empty);
    if (keys.length < 3) fails.push('contracts.json empty 少于 3 条：' + slug);
    keys.forEach(function (k) {
      const copy = String(empty[k] || '');
      if (copy && md.indexOf(copy) === -1) {
        fails.push('空文案未写进方案：「' + copy + '」');
      }
    });
  });

  const localMs = md.match(/regression\/local\/[\w.-]+\.cjs/g) || [];
  const locals = unique(localMs);
  if (!locals.length) fails.push('方案未写 regression/local/<域>.cjs');
  const runSrc = fs.readFileSync(path.join(REPO_ROOT, 'regression', 'run.cjs'), 'utf8');
  locals.forEach(function (rel) {
    const fileAbs = path.join(REPO_ROOT, rel.replace(/\//g, path.sep));
    if (!fs.existsSync(fileAbs)) fails.push('质检套件不存在：' + rel);
    const base = path.basename(rel);
    if (runSrc.indexOf(base) === -1) fails.push('套件未挂 run.cjs local：' + rel);
  });

  const readme = fs.readFileSync(path.join(REPO_ROOT, 'regression', 'domains', 'README.md'), 'utf8');
  domains.forEach(function (slug) {
    if (readme.indexOf(slug) === -1) fails.push('domains/README.md 未登记域：' + slug);
  });

  pushKnifeReview(md, abs, fails, mode);
  return { ok: fails.length === 0, fails: fails };
}

function pushKnifeReview(md, abs, sink, mode) {
  /* 相位只认文首，再认开刀 commit 是否已钉。
     正文引一句「状态：已开刀」不能把审读推进 post。
     文首已开刀、但开刀 commit 还是占位或没有 SHA 时停在 pre：这时 apply 还没产生那一笔，
     C1 要的 git diff 不存在。SHA 钉上之后才 post。 */
  const phase = require('./lib/tenonrail-knife-review.cjs').reviewPhase(md);
  /* 2026-11-23（D4 批3 实测）：快稿按手册「不写三审三核」，它的审结只有 R1–R3 是正常的；
     旧版照样把 R1–C3 六轮全审 ⇒ 每份快稿落完都卡「审结缺一节 C1」/「R1 仍有缺口」。
     快稿只核 R1–R3（`auditReview` 内部已按 needsAiReview 收敛，这里直接放行 R/C 两段）。 */
  if (!require('./lib/tenonrail-knife-review.cjs').needsAiReview(REPO_ROOT, md)) return;
  const day = (String(md || '').match(/文档版本：\s*(\d{4}-\d{2}-\d{2})/) || [])[1] || '';
  const preNow = phase === 'pre' && (mode === 'ready' || day >= '2026-11-07');
  const postNow = phase === 'post' && day >= '2026-11-07';
  if (!preNow && !postNow) return;
  const rel = path.relative(REPO_ROOT, abs).replace(/\\/g, '/');
  require('./lib/tenonrail-knife-review.cjs').auditReview(REPO_ROOT, null, rel, md, {
    phase: phase,
    spawn: false
  }).forEach(function (f) { sink.push(f); });
}

function runSelfTest() {
  const self = path.join(__dirname, 'tenonrail-plan-gate.cjs');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const help = spawnSync(process.execPath, [self, '--text', '写发现广场实施方案'], {
    encoding: 'utf8',
    cwd: REPO_ROOT,
  });
  pass('--text exit 0', help.status === 0);
  const out = help.stdout || '';
  pass('--text prints 写作顺序', /先刀/.test(out) && /再空壳/.test(out) && /最后 --check/.test(out));
  pass('--text 红项不是提纲', /红项当写作提纲|§4\.2-601/.test(out));
  pass('--text 根因不进闸', /根因确认|§4\.2-602/.test(out));
  pass('--text 两条脚本', /两条脚本|tenonrail-daily-debug|§4\.2-603/.test(out));
  const writeShellSelf = require('./lib/tenonrail-plan-write-shell.cjs').selfCheck();
  writeShellSelf.lines.forEach(function (l) { lines.push(l); });
  pass('写壳不靠闸夹具', writeShellSelf.ok);
  const shellRun = spawnSync(process.execPath, [self, '--shell'], {
    encoding: 'utf8',
    cwd: REPO_ROOT,
  });
  pass('--shell exit 0', shellRun.status === 0);
  pass('--shell 出节', /## 执行记录/.test(shellRun.stdout || '') && /## 活路/.test(shellRun.stdout || ''));
  pass('--shell 出漏因类格', /## 漏因类/.test(shellRun.stdout || '') && /按宽了写/.test(shellRun.stdout || '') && /禁止先写本方案词/.test(shellRun.stdout || ''));
  pass('--shell 出审读摘录', /## 审读摘录/.test(shellRun.stdout || '') && /按函数不按文件/.test(shellRun.stdout || ''));
  pass('--shell 出修法对照', /## 修法对照/.test(shellRun.stdout || '') && /分析比较后选最优/.test(shellRun.stdout || '') && /比较：/.test(shellRun.stdout || ''));
  const shellOut = shellRun.stdout || '';
  pass('--shell 预填 已知漏类逐条（取 pitNames）', /## 已知漏类/.test(shellOut) && /待填：已查/.test(shellOut) && /| /.test(shellOut));
  pass('--shell 预填 本刀产品文件清单 冒号行', /## 本刀产品文件清单/.test(shellOut) && /^本刀产品文件清单：/m.test(shellOut));
  pass('--shell 预填 自测回归 表头', /## 自测回归/.test(shellOut) && /禁止错赋值/.test(shellOut));
  pass('--shell 预填 SHA 关系三角色', /## SHA 关系/.test(shellOut) && /预修改后 SHA：/.test(shellOut) && /开刀 commit：/.test(shellOut));
  // §4.2-725：骨架必须盖住闸自己硬判的每一节。过去 `实现审计` 是硬判据却不进骨架，
  // 按空骨架写出来的稿 --check 必红——那正是「写的时候没凹槽、写完了才挑错」。
  const deepRoot = require('./lib/tenonrail-plan-deep-root.cjs');
  const judgeGaps = deepRoot.judgeHeadGaps(shellLines(deepRoot.GENRE_PRODUCT), deepRoot.GENRE_PRODUCT);
  pass('--shell 覆盖判据硬节（产品刀，' + deepRoot.JUDGE_HEADS.length + ' 节）', judgeGaps.length === 0);
  if (judgeGaps.length) lines.push('    骨架缺判据节：' + judgeGaps.join('、'));
  /* 闸面刀 2026-11-19 下线（§4.2-763）：这条自检留的是**读面**——历史稿仍按窄五格的槽集判，
     不因下线让 22 份存量稿翻红。写路那条已在 argvGenre 与 --seed 分诊两处拒死。 */
  pass('--shell 覆盖判据硬节（闸面刀只许省 GATE_DROP_*，历史只读档）',
    deepRoot.judgeHeadGaps(shellLines(deepRoot.GENRE_GATEKNIFE), deepRoot.GENRE_GATEKNIFE).length === 0);
  pass('--shell 预填 实现审计五行（骨架照抄＝判据字面 网页枝/App 枝/完成度/漏洞/改坏）',
    /## 实现审计\n[\s\S]{0,400}?网页枝：/.test(shellOut)
    && /## 实现审计\n[\s\S]{0,400}?App 枝：/.test(shellOut)
    && /## 实现审计\n[\s\S]{0,400}?完成度：/.test(shellOut)
    && /## 实现审计\n[\s\S]{0,400}?漏洞：/.test(shellOut)
    && /## 实现审计\n[\s\S]{0,400}?改坏：/.test(shellOut));
  pass('--shell 节清单对照 预填「只勾正文真有这一节」（§4.2-633 正向提示）',
    /## 节清单对照\n[^\n]*§4\.2-633/.test(shellOut));
  const deepRootSelf = deepRoot.selfCheck();
  deepRootSelf.lines.forEach(function (l) { lines.push(l); });
  pass('深层根因与判据硬节表不靠闸夹具', deepRootSelf.ok);
  pass('--shell 漏类预填条数 = pitNames 条数（预填不替主人臆断，只出「待填」）',
    (shellOut.match(/\| 待填：已查/g) || []).length === shellPitNames().length
    && !/^已查 [^<]/m.test(shellOut));
  const lintDraft = require('./lib/tenonrail-plan-lint-draft.cjs');
  const lintRedMd = path.join(os.tmpdir(), 'tenonrail-lint-draft-red.md');
  const lintOldMd = path.join(os.tmpdir(), 'tenonrail-lint-draft-old.md');
  const lintBody = function (ver) {
    return [
      '对照标准：docs/鲁班锁-实施方案标准规范.md',
      '文档版本：' + ver,
      '状态：未开刀',
      '',
      '## 逻辑链',
      '',
      '| 环 | 文件 | 必改 | 禁止岔路 | 空失败或问你 |',
      '|---|---|---|---|---|',
      '| X 夹具 | `scripts/tenonrail-plan-gate.cjs` | `tenonrailLintFixtureToken` | `!/lint 阻断 --check 权威/` | 无 |',
      '',
      '## 自测回归',
      '',
      '夹具故意不写目标列。',
      ''
    ].join('\n');
  };
  fs.writeFileSync(lintRedMd, lintBody('2026-10-16g'), 'utf8');
  fs.writeFileSync(lintOldMd, lintBody('2026-10-15y'), 'utf8');
  const lintGreenMd = path.join(os.tmpdir(), 'tenonrail-lint-draft-green.md');
  /**
   * 绿态夹具必须是自足的：早先借用某份真方案的文档当夹具，结果别的窗口一升 APK 壳号
   * （那份文档里写死的旧 versionCode 随之过期）就把本闸钉红——夹具不该耦合别人的在途稿。
   */
  const GREEN_PITS = [
    '关层未卸遮罩', '只改一维位置', '状态与切池不同步', '只存本机', '榜不对照邻居链路', '只改一枝',
    '空失败吞掉', '层级盖错', '抄邻居多列', '探针前缀当成功', 'catch吞掉仍200', '列同名语义错',
    'GET catch 200 空数组无失败行', '抄邻居表写到 yp', '必改字样调用方绑错', '提前揭页未写状态',
    '提前关层未写留哪层', '取消在飞未写保留哪条', '共用槽两主人', '先播后换队列', '先提交界面仍旧', '无故筛掉已有优化',
  ];
  fs.writeFileSync(lintGreenMd, [
    '对照标准：docs/鲁班锁-实施方案标准规范.md',
    '文档版本：2026-10-16g',
    '状态：未开刀',
    '预修改：启动',
    '写作成稿：齐',
    '',
    '## 逻辑链',
    '',
    '| 环 | 文件 | 必改 | 禁止岔路 | 空失败或问你 |',
    '|---|---|---|---|---|',
    '| G 甲 取数 | `scripts/lib/tenonrail-session-trace.cjs` | `sessionDir` + `pickWindow` | 无 | 无 |',
    '| G 乙 核对 | `scripts/tenonrail-plan-retro.cjs` | `retroArtifact` + `classifyFail` | `!/会话解析写进 CLI 两处/` | 无 |',
    '',
    '## 实现细节',
    '',
    '| 主人原句 | 对照规格 | 要改的赋值 | 禁止的错实现 |',
    '|---|---|---|---|',
    '| 夹具 | 现网 | `retroArtifact` | `!/会话解析写进 CLI 两处/`；`!/新条不抬规范规则至/` |',
    '',
    '## 实现审计',
    '',
    '网页枝与 App 枝：夹具两环各自写明；完成度、漏洞、改坏见下。',
    '| 环 | 完成度 | 网页枝 | App 枝 | 漏洞 | 改坏 |',
    '|---|---|---|---|---|---|',
    '| G 甲 取数 | 夹具 | 无 | 无 | 夹具 | 夹具 |',
    '| G 乙 核对 | 夹具 | 无 | 无 | 夹具 | 夹具 |',
    '',
    '## 已知漏类',
    '',
    '| 漏类 | 本刀怎么办 |',
    '|---|---|',
    GREEN_PITS.map(function (p) { return '| ' + p + ' | 未点名不做（夹具本刀无关） |'; }).join('\n'),
    '',
    '## 自测回归',
    '',
    '| # | 件 | 目标赋值 | 禁止错赋值（`!/`） | 套件 |',
    '|---|---|---|---|---|',
    '| 1 | G 甲 | `sessionDir` + `pickWindow` + `retroArtifact` + `classifyFail` | 无 | `regression/local/plan-retro-trace.cjs` |',
    '| 2 | G 乙 | `retroArtifact` | `!/会话解析写进 CLI 两处/`；`!/新条不抬规范规则至/` | `regression/local/plan-retro-trace.cjs` |',
    '',
    '## 本刀产品文件清单',
    '',
    '本刀产品文件清单：无（夹具纯闸态）',
    '',
    '## 本刀闸/规范文件清单',
    '',
    '本刀闸/规范文件清单：scripts/tenonrail-plan-gate.cjs、regression/local/plan-retro-trace.cjs',
    '',
  ].join('\n'), 'utf8');
  const lintRed = lintDraft.runLintDraft(REPO_ROOT, lintRedMd);
  const lintGreen = lintDraft.runLintDraft(REPO_ROOT, lintGreenMd);
  const lintOld = lintDraft.runLintDraft(REPO_ROOT, lintOldMd);
  pass('lint 红态：缺 token 的方案有告警', lintRed.ok === false
    && lintRed.warnings.some(function (w) { return /tenonrailLintFixtureToken/.test(w); }));
  pass('lint 绿态：自足夹具零告警', lintGreen.ok === true && lintGreen.warnings.length === 0);
  if (!lintGreen.ok) lintGreen.warnings.slice(0, 4).forEach(function (w) { lines.push('   [绿态夹具告警] ' + w); });
  pass('lint 不追溯：旧文档版本直接放行（版本门）', lintOld.ok === true && lintOld.notRetro === true && lintOld.warnings.length === 0);
  try { fs.unlinkSync(lintGreenMd); fs.unlinkSync(lintRedMd); fs.unlinkSync(lintOldMd); } catch (eLintUn) { /* ignore */ }
  pass('--text 修法对照写作', /修法对照/.test(out) && /分析比较后选最优/.test(out));
  const audioBestSelf = require('./lib/tenonrail-plan-audio-best.cjs').selfCheck();
  pass('修法对照夹具', audioBestSelf.ok === true);
  pass('--text prints 三步', /1\. 写方案/.test(out) && /2\. 补 bug 防御/.test(out) && /3\. 补质检/.test(out));
  pass('--text prints 预过闸/预回归', /预修改齐 \+ 预写闸齐/.test(out) && /预回归/.test(out));
  pass('--text reminds 行为表铁规则', /行为表\.md 铁规则/.test(out) && /不碰哪一行/.test(out) && /目录完成度/.test(out));
  pass('--text reminds 覆盖已有优化', /覆盖已有优化/.test(out));
  const keepSelf = require('./lib/tenonrail-plan-keep.cjs').selfCheck();
  keepSelf.lines.forEach(function (l) { lines.push(l); });
  pass('覆盖已有优化夹具', keepSelf.ok);
  const leakSelf = require('./lib/tenonrail-plan-leak.cjs').selfCheck();
  leakSelf.lines.forEach(function (l) { lines.push(l); });
  pass('查漏补缺译闸夹具', leakSelf.ok);
  pass('--text 写方案时译查漏', /查漏补缺译闸/.test(out));
  const partSelf = require('./lib/tenonrail-plan-part-gap.cjs').selfCheck();
  partSelf.lines.forEach(function (l) { lines.push(l); });
  pass('现网缺口清单夹具', partSelf.ok);
  pass('--text 现网缺口清单', /现网缺口清单/.test(out));
  const walkSelf = require('./lib/tenonrail-plan-walk.cjs').selfCheck();
  walkSelf.lines.forEach(function (l) { lines.push(l); });
  pass('论证禁止推真机夹具', walkSelf.ok);
  pass('--text 论证禁止推真机', /真机当函数走完/.test(out) || /禁止把真机当函数走完/.test(out));
  pass('--text 三问须函数走完', /checkGoalPath|§4\.2-599/.test(out));
  const lockSelf = require('./lib/tenonrail-plan-lock-truth.cjs').selfCheck();
  lockSelf.lines.forEach(function (l) { lines.push(l); });
  pass('防回退假锁夹具', lockSelf.ok);
  pass('--text 防回退假锁', /假锁|checkLockTruth|§4\.2-495/.test(out));
  pass('--text 真L2/执行记录', /§4\.2-496|realStrongForbid|§4\.2-497|执行记录/.test(out));
  pass('--text 产品刀精确实现', /精确实现|checkExact|§4\.2-499/.test(out));
  pass('--text 产品维修语义', /checkRepairSem|§4\.2-500|跟引擎|若动 Java/.test(out));
  pass('--text 维修 Java API 已核', /needsApiCite|已核|sceneNow|07w/.test(out));
  pass('--text 维修写入时序/base', /needsWritePathCite|内调|实际工作|07x/.test(out));
  pass('--text 维修分行/空降级', /needsEmptyDegradeCite|降级|07y/.test(out));
  pass('--text 维修声源优先/still-prev', /needsProductFollowCite|声源优先|still-prev|07z/.test(out));
  pass('--text 维修装包 src0', /needsPackSrcCite|updateNativePlayerUi\(src0|07za/.test(out));
  const exactSelf = require('./lib/tenonrail-plan-exact.cjs').selfCheck();
  exactSelf.lines.forEach(function (l) { lines.push(l); });
  if (!exactSelf.ok) ok = false;
  const execSelf = require('./lib/tenonrail-plan-exec-log.cjs').selfCheck();
  execSelf.lines.forEach(function (l) { lines.push(l); });
  pass('执行记录夹具', execSelf.ok);
  const lessonSelf = require('./lib/tenonrail-plan-true-l2-lesson.cjs').selfCheck();
  lessonSelf.lines.forEach(function (l) { lines.push(l); });
  pass('真L2写作清单夹具', lessonSelf.ok);
  pass('--text 真L2写作清单', /§4\.2-498|开刀前三环|跑不通时的处置/.test(out));
  const l2mod = require('./lib/tenonrail-plan-l2.cjs');
  pass(
    'realForbid 认产品正则',
    l2mod.isRealProductForbid('cutWant === tid)) return')
      && !l2mod.isRealProductForbid('cutWantOnlyPush')
      && !l2mod.isRealProductForbid('loadedPush缺eng')
  );
  const kickSelf = require('./lib/tenonrail-plan-kickoff.cjs').selfCheck();
  kickSelf.lines.forEach(function (l) { lines.push(l); });
  pass('开工前查漏夹具', kickSelf.ok);
  pass('--text 开工前查漏', /开工前查漏/.test(out) && /checkKickoffLeak/.test(out) && /新符号合同/.test(out));
  pass('--text 分域索引与未覆盖', /分域索引/.test(out) && /未覆盖：/.test(out) && /§4\.2-418/.test(out));
  pass('--text 分域并集与归档', /取并集/.test(out) && /归档块在表内/.test(out) && /§4\.2-419/.test(out));
  pass('--text 归档判定与拦不住口径', /规则列末/.test(out) && /不核对读没读本域块/.test(out) && /§4\.2-420/.test(out));
  const reviewSelf = require('./lib/tenonrail-plan-review.cjs').selfCheck();
  reviewSelf.lines.forEach(function (l) { lines.push(l); });
  pass('人审变更日志夹具', reviewSelf.ok);
  pass('--text 人审变更日志', /变更日志/.test(out) && /checkReview/.test(out));
  pass('--text 方案审核标准', /方案审核标准/.test(out) && /§4\.2-540|checkPlanAuditStd/.test(out));
  pass('--text 禁止窄扫冒充', /窄扫冒充|§4\.2-541|十六类表/.test(out));
  pass('--text 齐先译硬锚', /硬锚|§4\.2-542|checkQiTranslated|先译/.test(out));
  const fake = [{ names: ['假块'], mark: '未完整。缺' }, { names: ['唱片'], mark: '完整' }];
  const dirMiss = [];
  checkBehaviorDir('文档版本：2026-09-29b\n目录完成度：假块\n', dirMiss, fake);
  pass('未完整的目录块不准开工', dirMiss.some(function (f) { return /假块/.test(f) && /先走现网/.test(f); }));
  const dirOk = [];
  checkBehaviorDir('文档版本：2026-09-29b\n目录完成度：唱片\n', dirOk, fake);
  pass('已完整的目录块不拦开工', dirOk.length === 0);
  const dirOld = [];
  checkBehaviorDir('文档版本：2026-09-29a\n', dirOld);
  pass('29a 不追溯目录完成度', dirOld.length === 0);
  const flowMiss = [];
  checkFlowDir('文档版本：2026-10-04l\n目录完成度：唱片\n', flowMiss, [
    { names: ['唱片'], mark: '完整', freeze: '冻（对错）' }
  ]);
  pass('04l 无目录冻结红', flowMiss.some(function (f) { return /目录冻结/.test(f); }));
  const flowOk = [];
  checkFlowDir('文档版本：2026-10-04l\n目录完成度：唱片\n目录冻结：唱片 冻 不碰对错\n金路径：对上解压号后点唱片。\n', flowOk, [
    { names: ['唱片'], mark: '完整', freeze: '冻（对错）' }
  ]);
  pass('04l 冻结与金路径绿', flowOk.length === 0);
  const flowSkip = [];
  checkFlowDir('文档版本：2026-10-04l\n目录完成度：唱片\n目录冻结：唱片 不冻\n模拟器：不上\n', flowSkip, [
    { names: ['唱片'], mark: '完整', freeze: '不冻' }
  ]);
  pass('04l 模拟器不上可无金路径', flowSkip.length === 0);
  const flowRev = [];
  checkFlowDir('文档版本：2026-10-04l\n目录完成度：唱片\n目录冻结：唱片\n金路径：对上解压号后点唱片。\n', flowRev, [
    { names: ['唱片'], mark: '完整', freeze: '冻（对错）' }
  ]);
  pass('04l 冻结块无撤销红', flowRev.some(function (f) { return /不碰对错/.test(f); }));
  pass('--text 目录冻结与金路径', /目录冻结：/.test(out) && /金路径：/.test(out));
  pass('--text 解析任务穷举设闸', /穷举设闸/.test(out) && /触发或未触发/.test(out));
  pass('--text 方案必须写细', /路径:行号/.test(out) && /同号逻辑链/.test(out));
  pass('--text 自测必须跑函数', /vm\.runInNewContext/.test(out) && /颜色、尺寸、位置、层级/.test(out));
  pass('--text reminds 各刀风险', /风险/.test(out) && /降低/.test(out));
  pass('--text reminds 漏风险根因', /认错主人函数/.test(out) && /闸怎样才绿/.test(out) && /同一条链/.test(out));
  pass('--text reminds 闸不能确保没有漏洞', /闸不能确保没有漏洞/.test(out) && /2026-09-22e/.test(out) && /2026-09-22f/.test(out));
  pass('--text reminds 并轮统一发版', /并轮/.test(out) && /统一发版/.test(out) && /全面检查/.test(out));
  pass('--text reminds 终检写回 §4.2', /独立成节/.test(out) && /写回/.test(out));
  pass('--text reminds 质检病毒库', /病毒库/.test(out) && /持续成长/.test(out));
  pass('--text reminds 论证与只改不发版', /论证/.test(out) && /只改不发版/.test(out) && /最后一轮/.test(out));
  pass('--text reminds 改完 bug 写回病毒库', /改完产品 bug/.test(out) && /病毒库/.test(out));
  pass('--text reminds Q-ADD 改码规范', /改码规范/.test(out) && /Q-ADD/.test(out));
  pass('--text reminds 行号落在文件内', /行号必须落在文件内/.test(out) && /回滚与旧壳/.test(out));
  pass('假行号红', verifyRiskCitations('content/js/content-app.js:99999', { minCites: 0 }).length > 0);
  pass(
    '真行号绿',
    verifyRiskCitations('content/player-shell/mode/playerModeRegistry.js 907–908', { minCites: 0 }).length === 0
  );
  pass('缺路径+行号红', verifyRiskCitations('只写口号没有路径', { minCites: 2 }).length > 0);
  pass('--text reminds --check', /tenonrail-plan-gate\.cjs --check/.test(out));
  pass('--text reminds 开刀走 accept', /tenonrail-req-accept\.cjs/.test(out));
  pass('--text reminds 闸红当轮连贯', /当轮连贯/.test(out) && /熔断/.test(out));
  pass('--text reminds 质检被拦处理实施方案', /质检被拦处理实施方案/.test(out) && /禁止并行走位/.test(out));

  const gold = 'docs/鲁班锁-发现广场实施方案.md';
  const goldRun = spawnSync(process.execPath, [self, '--check', gold], {
    encoding: 'utf8',
    cwd: REPO_ROOT,
  });
  pass('--check 发现广场方案绿', goldRun.status === 0);
  if (goldRun.status !== 0) lines.push((goldRun.stderr || goldRun.stdout || '').trim());

  const std = 'docs/鲁班锁-实施方案标准规范.md';
  pass('标准规范文件存在', fs.existsSync(path.join(REPO_ROOT, std)));
  const stdMd = fs.readFileSync(path.join(REPO_ROOT, std), 'utf8');
  pass(
    '标准规范有降低列经验',
    /## 4\.1 降低列怎么写/.test(stdMd)
      && /文案已改不算完/.test(stdMd)
      && /半截刀写成尾巴/.test(stdMd)
      && /DEPLOY_FILES/.test(stdMd)
      && /发版被质检拦截/.test(stdMd)
      && /并行走位/.test(stdMd)
      && /sdy_accept_events/.test(stdMd)
      && /发版前补监测/.test(stdMd)
      && /contentApiBase/.test(stdMd)
      && /BUILTIN_IDS/.test(stdMd)
      && /旧接口不等于已上线/.test(stdMd)
      && /回人正文必须出现这两段/.test(stdMd)
      && /拦得合理/.test(stdMd)
      && /当轮连贯/.test(stdMd)
      && /熔断/.test(stdMd)
      && /已有方案的功能/.test(stdMd)
      && /默认开工单/.test(stdMd)
      && /看参考图必须量元件/.test(stdMd)
      && /ui-miss/.test(stdMd)
      && /界面几何探针/.test(stdMd)
      && /每一条点名句两枝都要函数名/.test(stdMd)
      && /visual-same-spec/.test(stdMd)
      && /非枝特性/.test(stdMd)
      && /层字段不得互斥/.test(stdMd)
      && /开层\/揭页/.test(stdMd)
      && /## 4\.2 方案漏风险的根因/.test(stdMd)
      && /认错主人函数/.test(stdMd)
      && /认错闸怎样才绿/.test(stdMd)
      && /同一条链只写一头/.test(stdMd)
      && /搬家不打开谁在 read 源文件/.test(stdMd)
      && /空态原文当根因/.test(stdMd)
      && /半截成功当整段成功/.test(stdMd)
      && /## 4\.3 闸能拦住什么/.test(stdMd)
      && /不能声称没有漏洞/.test(stdMd)
      && /改错仓库拷贝/.test(stdMd)
      && /把闸绿当完工/.test(stdMd)
      && /## 3\.1 行业方案还漏什么/.test(stdMd)
      && /回滚与旧壳/.test(stdMd)
      && /行号必须落在文件内/.test(stdMd)
  );
  pass(
    '规范 §4.2-237 预修改判定进方案闸',
    /预修改/.test(stdMd)
      && /§4\.2-237|4\.2-237/.test(stdMd)
      && /judgePreMod/.test(fs.readFileSync(path.join(REPO_ROOT, 'scripts/lib/tenonrail-plan-premod.cjs'), 'utf8'))
      && /checkPreMod/.test(fs.readFileSync(path.join(REPO_ROOT, 'scripts/tenonrail-plan-gate.cjs'), 'utf8'))
  );
  const premod = require('./lib/tenonrail-plan-premod.cjs');
  pass('预修改 judge：剥离原句启动', premod.judgePreMod('把付费逻辑拿出来打免费版上架').needed === true);
  pass('预修改 judge：--text 默认启动', premod.judgePreMod('迷你条封面立刻揭条').needed === true);
  pass('预修改 judge：08p 普通方案不默认', premod.judgePreMod('迷你条封面立刻揭条', '2026-10-08p').needed === false);
  const preFails = premod.checkPreMod('# 方案\n文档版本：2026-09-29l\n剥离付费\n', '2026-09-29l');
  pass('预修改缺章节红', preFails.length >= 1);
  pass('预修改闸夹具', premod.selfTest().length === 0);
  const liveWeld = require('./lib/tenonrail-plan-live.cjs');
  pass('焊套件 09aa 不进 --check', liveWeld.needsWeldCheck('2026-10-09aa') === false);
  pass('焊套件 09ab 进 --check', liveWeld.needsWeldCheck('2026-10-09ab') === true);
  pass('焊套件旧版空', liveWeld.checkWeld('# 方案\n文档版本：2026-10-09aa\n').length === 0);
  function weldFixtureMd(listPath, selfPath) {
    return [
      '# 夹具方案',
      '文档版本：2026-10-31a',
      '',
      '## 活路',
      '',
      '| 站 | 出处 | 动作 | 落地 |',
      '|---|---|---|---|',
      '| 夹具 | regression/local/artifact-hash.cjs:1 `writeSha256Sidecar(` | `writeSha256Sidecar(` | 改 |',
      '',
      '## 自测回归',
      '',
      '| 套件 |',
      '|---|',
      '| ' + selfPath + ' |',
      '',
      '## 本刀闸/规范文件清单',
      '',
      '本刀闸/规范文件清单：' + listPath,
      ''
    ].join('\n');
  }
  const weldAbsent = liveWeld.checkWeld(weldFixtureMd('regression/local/_weld-fixture-absent.cjs', 'regression/local/artifact-hash.cjs'));
  pass('焊套件：旧套件有同字、点名新套件未建 → 红',
    weldAbsent.some(function (f) { return /开刀轮：新套件未建 regression\/local\/_weld-fixture-absent\.cjs/.test(f); })
      && !weldAbsent.some(function (f) { return /套件没读活路标改/.test(f); }));
  const weldBuilt = liveWeld.checkWeld(weldFixtureMd('regression/local/artifact-hash.cjs', 'regression/local/artifact-hash.cjs'));
  pass('焊套件：点名新套件建好且含动作原文 → 绿',
    !weldBuilt.some(function (f) { return /开刀轮：新套件未建|套件没读活路标改/.test(f); }));
  const weldOldOnly = liveWeld.checkWeld(weldFixtureMd('regression/local/plan-gate.cjs', 'regression/local/artifact-hash.cjs'));
  pass('焊套件：旧套件同字不能替代点名新套件',
    weldOldOnly.some(function (f) { return /套件没读活路标改/.test(f); })
      && !weldOldOnly.some(function (f) { return /开刀轮：新套件未建/.test(f); }));
  const suiteKeep = require('./lib/tenonrail-plan-suite-keep.cjs');
  pass('旧套件不改闸夹具', suiteKeep.selfTest().length === 0);
  const priorFail = require('./lib/tenonrail-plan-prior-fail.cjs').selfCheck();
  pass('承接失败方案闸夹具', priorFail.ok === true);
  priorFail.lines.forEach(function (ln) {
    if (/\[FAIL\]/.test(ln)) pass(ln, false);
  });
  const argueLoop = require('./lib/tenonrail-plan-argue-loop.cjs').selfCheck();
  const probeCallee = require('./lib/tenonrail-plan-probe-callee.cjs').selfCheck();
  pass('探针 callee 全链夹具', probeCallee.ok);
  if (!probeCallee.ok) probeCallee.lines.forEach(function (ln) { console.log(ln); });
  const reviewAbsorb = require('./lib/tenonrail-plan-review-absorb.cjs').selfCheck();
  pass('人审吸纳漏因夹具', reviewAbsorb.ok);
  if (!reviewAbsorb.ok) reviewAbsorb.lines.forEach(function (ln) { console.log(ln); });
  const planAssembly = require('./lib/tenonrail-plan-assembly.cjs').selfCheck();
  pass('开刀装配夹具', planAssembly.ok);
  if (!planAssembly.ok) planAssembly.lines.forEach(function (ln) { console.log(ln); });
  const hardAnchor = require('./lib/tenonrail-plan-hard-anchor.cjs').selfCheck();
  pass('铁闸硬锚夹具', hardAnchor.ok);
  if (!hardAnchor.ok) hardAnchor.lines.forEach(function (ln) { console.log(ln); });
  const triadClose = require('./lib/tenonrail-plan-triad-close.cjs').selfCheck();
  pass('三件闭环夹具', triadClose.ok);
  if (!triadClose.ok) triadClose.lines.forEach(function (ln) { console.log(ln); });
  const citeVerify = require('./lib/tenonrail-plan-cite-verify.cjs').selfCheck();
  pass('路径行号现网回读夹具', citeVerify.ok);
  if (!citeVerify.ok) citeVerify.lines.forEach(function (ln) { console.log(ln); });
  const auditStd = require('./lib/tenonrail-plan-audit-std.cjs').selfCheck();
  pass('方案审核标准夹具', auditStd.ok);
  if (!auditStd.ok) auditStd.lines.forEach(function (ln) { console.log(ln); });
  const chainIdx = require('./lib/tenonrail-plan-chain-index.cjs').selfCheck();
  pass('链索引看见行夹具', chainIdx.ok);
  if (!chainIdx.ok) chainIdx.lines.forEach(function (ln) { console.log(ln); });
  pass('论证闭环闸夹具', argueLoop.ok === true);
  argueLoop.lines.forEach(function (ln) {
    if (/\[FAIL\]/.test(ln)) pass(ln, false);
  });
  pass('开工同轮改 cut-lyric-land 红', suiteKeep.checkSuiteKeep([
    '文档版本：2026-10-08e',
    '预修改：启动',
    'regression/local/lyric-click-order.cjs',
    '旧套件不改',
    '开工同轮改 cut-lyric-land 正锁'
  ].join('\n')).some(function (f) { return /cut-lyric-land/.test(f); }));
  pass('旧套件有 diff 红', suiteKeep.checkOldSuiteClean(['regression/local/cut-lyric-land.cjs']).length >= 1);
  pass('旧套件无 diff 绿', suiteKeep.checkOldSuiteClean([]).length === 0);
  pass('方案加旧套件同笔红', suiteKeep.checkPlanOldCouple([
    'docs/历史方案/鲁班锁-切曲字幕仍按旧点击出现维修实施方案.md',
    'regression/local/cut-lyric-land.cjs'
  ]).length >= 1);
  pass('删20句方案红', suiteKeep.checkPlanOldConflict('去掉先20句，恢复一次推全文。').length >= 1);
  pass('保持20句方案绿', suiteKeep.checkPlanOldConflict('先20句再全文保持。不删先20句。').length === 0);
  const twoDoor = require('./lib/tenonrail-two-door.cjs');
  pass('两道门夹具', twoDoor.selfTest().length === 0);
  pass('门1 红不准进闸', twoDoor.door1Fails({ ok: false, out: '[FAIL] old\n' })[0] === twoDoor.DOOR1_FAIL);
  pass('未开工门1红只停', twoDoor.door1Fails({ ok: false, out: '[FAIL] old\n' }, '未开刀')[1] === twoDoor.DOOR1_NO_PRODUCT || twoDoor.door1Fails({ ok: false, out: '[FAIL] old\n' }, '未开刀').indexOf(twoDoor.DOOR1_NO_PRODUCT) >= 0);
  pass('发现广场门1收窄', twoDoor.door1Needed('发现广场 推荐横条') === false);
  pass('切曲方案门1要跑', twoDoor.door1Needed('切曲字幕 lyric-click-order 先20句') === true);
  pass('门2 红不准退回归', twoDoor.door2Fails(['缺节'])[0] === twoDoor.DOOR2_FAIL);
  pass('已验未冻结红', suiteKeep.checkGraduate('已开刀\n已验\n套件锁登记：`regression/local/lyric-click-order.cjs`').length >= 1);
  pass('恢复eng方案红', suiteKeep.checkPlanOldConflict('恢复 eng === tid').length >= 1);

  const liveGod = require('./lib/tenonrail-plan-live.cjs');
  const godTmp = path.join(os.tmpdir(), 'tenonrail-god-room-fixture.md');
  const godBody = [
    '# 假方案',
    '文档版本：2026-10-01g',
    '对照标准：docs/鲁班锁-实施方案标准规范.md',
    '## 活路',
    '',
    '| 站 | 路径:行号 原文 | 动作 | 标记 |',
    '|---|---|---|---|',
    '| 画 | content/js/divineModeEarlyInit.js:100 `function syncFollowReadHint() {` | `syncFollowReadHint` | 改 |',
    '',
    '## 逻辑链',
    '',
    '| # | 环 | 文件 | 必改 | 禁止岔路 | 空失败或问你 |',
    '|---|---|---|---|---|---|',
    '| 1 | 堆 | `content/js/divineModeEarlyInit.js` | `syncFollowReadHint` | `bodyStays` | 无 |',
    ''
  ].join('\n');
  fs.writeFileSync(godTmp, godBody, 'utf8');
  const godFails = liveGod.checkGodRoom(fs.readFileSync(godTmp, 'utf8'));
  pass('上帝类标改非剪出红', godFails.some(function (f) { return /标改上帝类/.test(f); }));
  fs.writeFileSync(godTmp, godBody + '\n范围：剪出 syncFollowReadHint，主文件只转调。\n', 'utf8');
  pass('上帝类本刀剪出绿', liveGod.checkGodRoom(fs.readFileSync(godTmp, 'utf8')).length === 0);
  const splitBody = [
    '# 假方案',
    '文档版本：2026-10-03c',
    '## 分刀',
    '| 刀 | 做什么 | 不做什么 |',
    '|---|---|---|',
    '| A | 往 content/js/divineModeEarlyInit.js 加行为 | 不剪 |'
  ].join('\n');
  pass('分刀点名上帝类未写先拆红', liveGod.checkGodSplit(splitBody).some(function (f) { return /分刀点名上帝类/.test(f); }));
  pass(
    '分刀点名上帝类写了剪出绿',
    liveGod.checkGodSplit(splitBody.replace('往 content/js/divineModeEarlyInit.js 加行为', '先拆：从 content/js/divineModeEarlyInit.js 剪出 hint，主文件只转调')).length === 0
  );
  try { fs.unlinkSync(godTmp); } catch (eGod) { /* ignore */ }

  const deduceOld = [];
  checkDeduceFirst('文档版本：2026-10-05p\n没有推演节\n', deduceOld);
  pass('05p 不要求函数推演', deduceOld.length === 0);
  const deduceMiss = [];
  checkDeduceFirst('文档版本：2026-10-05q\n## 铁证\n无\n', deduceMiss);
  pass('05q 缺函数推演红', deduceMiss.some(function (f) { return /函数推演/.test(f); }));
  const deduceBad = [];
  checkDeduceFirst([
    '文档版本：2026-10-05q',
    '## 函数推演',
    'content/player-shell/nativePlaylistTimeout.js:35',
    '对的走法：等引擎 id。错的走法：立刻返回 true。',
    '这里不明原因，只能加探针。'
  ].join('\n'), deduceBad);
  pass('05q 不明原因红', deduceBad.some(function (f) { return /不明原因/.test(f); }));
  const deduceOk = [];
  checkDeduceFirst([
    '文档版本：2026-10-05q',
    '## 函数推演',
    'content/player-shell/nativePlaylistTimeout.js:35',
    '对的走法：等引擎 id。错的走法：立刻返回 true。',
    '禁止把没走完写成不明原因、只能加探针。',
    '设备回读这一行：推演到头仍不能从分支得到，才加探针。'
  ].join('\n'), deduceOk);
  pass('05q 推演到头绿', deduceOk.length === 0);
  const deduceNoCaller = [];
  checkDeduceFirst([
    '文档版本：2026-10-05w',
    '## 函数推演',
    'content/js/nativePlayerAcceptSeek.js:39',
    '对的走法：COVER 不比色。错的走法：fill !== wantFill。',
    '设备回读这一行：推演到头仍不能从分支得到，才加探针。'
  ].join('\n'), deduceNoCaller);
  pass('05w 无调用方红', deduceNoCaller.some(function (f) { return /调用方/.test(f); }));
  const deduceCaller = [];
  checkDeduceFirst([
    '文档版本：2026-10-05w',
    '## 函数推演',
    'content/js/nativePlayerAcceptSeek.js:39',
    '对的走法：COVER 不比色。错的走法：fill !== wantFill。',
    '调用方 content/js/nativePlayerAcceptSeek.js:12 已打开。推演到头仍不能从分支得到，才加探针。'
  ].join('\n'), deduceCaller);
  pass('05w 有调用方绿', deduceCaller.length === 0);

  const scanOld = [];
  checkScanRepair('文档版本：2026-10-08o\n维修\n## 函数推演\n无穷扫\n', scanOld);
  pass('08o 不要求穷扫', scanOld.length === 0);
  const scanMiss = [];
  checkScanRepair([
    '文档版本：2026-10-08p',
    '是否涉及唯一真相源：涉及',
    '## 函数推演',
    'content/js/tenonrailLoadedPush.js:24',
    '对的走法：holdLivePush。错的走法：player.track。'
  ].join('\n'), scanMiss);
  pass('08p 缺穷扫红', scanMiss.some(function (f) { return /穷扫/.test(f); }));
  const scanOk = [];
  checkScanRepair([
    '文档版本：2026-10-08p',
    '是否涉及唯一真相源：涉及',
    '## 函数推演',
    '穷扫 `updateNativePlayerUi(`：',
    'content/js/tenonrailCutAlign.js:18 对的走法：pushWantCue。错的走法：core.track。',
    'content/js/tenonrailContentPlayer.js:98 对的走法：src。错的走法：事件 track。'
  ].join('\n'), scanOk);
  pass('08p 穷扫两调用方绿', scanOk.length === 0);
  const scanWriterMiss = [];
  checkScanRepair([
    '文档版本：2026-10-21f',
    '是否涉及唯一真相源：涉及',
    '## 函数推演',
    '穷扫 `foo(`：',
    'content/js/a.js:1 对的走法：x。错的走法：y。',
    'content/js/b.js:2 对的走法：x。错的走法：y。'
  ].join('\n'), scanWriterMiss);
  pass('21f 穷扫无写入上游红', scanWriterMiss.some(function (f) { return /513/.test(f) && /写入上游/.test(f); }));
  const scanWriterOk = [];
  checkScanRepair([
    '文档版本：2026-10-21f',
    '是否涉及唯一真相源：涉及',
    '## 函数推演',
    '穷扫 `foo(`：写入上游 content/js/a.js:1。直接调用方 content/js/b.js:2。',
    'content/js/a.js:1 对的走法：x。错的走法：y。',
    'content/js/b.js:2 对的走法：x。错的走法：y。'
  ].join('\n'), scanWriterOk);
  pass('21f 写入上游与直接调用方绿', scanWriterOk.length === 0);

  const goalOld = [];
  checkGoalFit('文档版本：2026-10-05u\n做不到\n', goalOld);
  pass('05u 不要求可行性', goalOld.length === 0);
  const goalMiss = [];
  checkGoalFit('文档版本：2026-10-05v\n## 论证\n可修。\n做不到。\n', goalMiss);
  pass('05v 无可行性红', goalMiss.some(function (f) { return /可行性/.test(f); }));
  pass('05v 做不到无不可抗力红', goalMiss.some(function (f) { return /不可抗力/.test(f); }));
  const goalOk = [];
  checkGoalFit([
    '文档版本：2026-10-05v',
    '## 论证',
    '可行性：content/js/tenonrailLoadCut.js:26 先画再 seek。',
    '喇叭晚于画面做不到，不可抗力是解码缓冲，content/js/tenonrailLoadCut.js:27。'
  ].join('\n'), goalOk);
  pass('05v 不可抗力同一行绿', goalOk.length === 0);

  const obs = 'docs/鲁班锁-质检排障观测实施方案.md';
  const obsRun = spawnSync(process.execPath, [self, '--check', obs], {
    encoding: 'utf8',
    cwd: REPO_ROOT,
  });
  pass('--check 质检排障观测方案绿', obsRun.status === 0);
  if (obsRun.status !== 0) lines.push((obsRun.stderr || obsRun.stdout || '').trim());
  const homePlan = 'docs/鲁班锁-原生页归位实施方案.md';
  const homeRun = spawnSync(process.execPath, [self, '--check', homePlan], {
    encoding: 'utf8',
    cwd: REPO_ROOT,
  });
  pass('--check 归位方案绿（含各刀风险）', homeRun.status === 0);
  if (homeRun.status !== 0) lines.push((homeRun.stderr || homeRun.stdout || '').trim());
  [
    ['docs/鲁班锁-上架体检实施方案.md', '--check 上架体检 22f'],
    ['docs/鲁班锁-上帝类按域整理实施方案.md', '--check 上帝类 22f']
  ].forEach(function (pair) {
    const run = spawnSync(process.execPath, [self, '--check', pair[0]], {
      encoding: 'utf8',
      cwd: REPO_ROOT,
    });
    pass(pair[1], run.status === 0);
    if (run.status !== 0) lines.push((run.stderr || run.stdout || '').trim());
  });
  const obsMd = fs.readFileSync(path.join(REPO_ROOT, obs), 'utf8');
  pass('观测方案有对照标准一行', obsMd.indexOf(STANDARD_MARK) >= 0);

  const tmp = path.join(os.tmpdir(), 'tenonrail-plan-gate-bad.md');
  fs.writeFileSync(tmp, '# 方案\n\n随便写一点，没有把关也没有质检。\n', 'utf8');
  const badRun = spawnSync(process.execPath, [self, '--check', tmp], {
    encoding: 'utf8',
    cwd: REPO_ROOT,
  });
  pass('--check 缺把关红', badRun.status !== 0);
  try { fs.unlinkSync(tmp); } catch (eUn) { /* ignore */ }

  lines.forEach(function (l) {
    process.stdout.write(l + '\n');
  });
  process.exit(ok ? 0 : 1);
}

function printFlowHint() {
  return '[入口] 写作顺序与空骨架：node scripts/tenonrail-plan-gate.cjs --text 与 --shell（写方案第一步跑 --shell）；落刀前预演跑 node scripts/tenonrail-plan-preflight.cjs <方案>；写完本轮方案跑 node scripts/tenonrail-plan-retro.cjs --plan=<方案> --write（复盘，无优化点它会写「本轮无可吸纳」）；落刀收尾跑 node scripts/tenonrail-cut-retro.cjs --plan=<方案> --write（成本与候选，无候选它写「本轮无可吸纳」）；全量正确性检查（合同差集／现网计数双榜／生命周期）跑 node scripts/tenonrail-plan-gate.cjs --correctness-scan——只读，不进 --check 判定枝';
}

function main() {
  const evolve = require('./lib/tenonrail-evolve-skip.cjs');
  const argv0 = process.argv.slice(2);
  const printsBody = argv0.some(function (a) {
    return a === '--shell' || a === '--help' || a === '--text' || a === '--self-test';
  });
  const jumped = printsBody ? null : evolve.shouldSkip(process.argv);
  if (jumped) {
    process.stdout.write('[进化] 这条命令跑过，所读文件未变，直接停，不再重跑。要重跑：TENONRAIL_EVOLVE_RERUN=1\n');
    process.exit(jumped.code);
  }
  evolve.armExit(process.argv);
  // §4.2-677：从前 --check=路径 匹配不到旗标，一路打到说明书再 exit 0＝没判却报成功。两形都认，未知即红。
  const argFlag = require('./lib/tenonrail-plan-arg-flag.cjs');
  const argv = argFlag.splitEqFlags(process.argv.slice(2));
  const unknownRc = argFlag.rejectUnknownFlag(function (x) { process.stderr.write(x); }, argv);
  if (unknownRc) process.exit(unknownRc);
  // §4.2-630：说明书过去只挂在无参分支，带参数调用的人从来看不见——同一个病不能只治一半。
  if (argv.length) process.stdout.write(printFlowHint() + '\n');
  if (argv.indexOf('--self-test') >= 0) {
    runSelfTest();
    return;
  }
  if (argv.indexOf('--shell') >= 0) {
    printShell();
    process.exit(0);
  }
  if (argv.indexOf('--evidence') >= 0) {
    const ei = argv.indexOf('--evidence');
    const ep = argv[ei + 1];
    if (!ep || ep.slice(0, 2) === '--') {
      process.stderr.write('[tenonrail-plan-gate] --evidence 要跟方案 md 路径（取证件·处置件的独立校验，规范 §4.2-724）。\n');
      process.exit(2);
    }
    const eabs = path.isAbsolute(ep) ? ep : path.join(REPO_ROOT, ep.replace(/\//g, path.sep));
    const emd = fs.existsSync(eabs) ? fs.readFileSync(eabs, 'utf8') : '';
    if (!emd) {
      process.stderr.write('[tenonrail-plan-gate] --evidence 读不到方案：' + ep + '\n');
      process.exit(2);
    }
    runEvidenceGate(ep, emd);
  }
  if (argv.indexOf('--lint-draft') >= 0) {
    const li = argv.indexOf('--lint-draft');
    const lp = argv[li + 1];
    if (!lp || lp.slice(0, 2) === '--') {
      process.stderr.write('[tenonrail-plan-gate] --lint-draft 要跟方案 md 路径。只出写作期告警，判定仍归 --check。\n');
      process.exit(2);
    }
    const lr = require('./lib/tenonrail-plan-lint-draft.cjs').runLintDraft(REPO_ROOT, lp);
    if (lr.notRetro) {
      process.stdout.write('[lint 不追溯] 文档版本 ' + (lr.version || '无') + ' 早于 2026-10-16，现存方案无新义务（规范 §4.2-635）\n');
    } else if (lr.ok) {
      process.stdout.write('[lint 绿] 写作期静态检查无告警（项数随 lint 走，不在这里写死；' + lp + '）。--check 仍是唯一权威。\n');
    } else {
      process.stdout.write('[lint 告警] ' + lp + ' 共 ' + lr.warnings.length + ' 条，只提示不拦路；--check 判定一条没改：\n');
      lr.warnings.forEach(function (w) {
        process.stdout.write('  [WARN] ' + w + '\n');
      });
    }
    process.exit(0);
  }
  if (argv.indexOf('--repro') >= 0) {
    const ri = argv.indexOf('--repro');
    const rp = argv[ri + 1];
    if (!rp) {
      process.stderr.write('[tenonrail-plan-gate] --repro 要跟方案 md 路径。\n');
      process.exit(2);
    }
    const rabs = path.isAbsolute(rp) ? rp : path.join(REPO_ROOT, rp.replace(/\//g, path.sep));
    const rmd = fs.existsSync(rabs) ? fs.readFileSync(rabs, 'utf8') : '';
    const reproLn = (rmd.match(/复现：[^\n]+/) || [''])[0];
    const hit = (reproLn.match(/regression\/local\/([\w.-]+)\.cjs/)
      || rmd.match(/regression\/local\/([\w.-]+)\.cjs/));
    if (!hit) {
      process.stdout.write('[复现] 方案未点名 regression/local 套件。写方案先写复现：再跑。不上模拟器。\n');
      process.exit(1);
    }
    process.stdout.write('[复现] 本机套件 ' + hit[1] + '（写方案一环，不是模拟器，§4.2-614）\n');
    const run = spawnSync(
      process.execPath,
      [path.join(REPO_ROOT, 'regression', 'run.cjs'), 'local', '--only=' + hit[1]],
      { encoding: 'utf8', cwd: REPO_ROOT, env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' }) }
    );
    process.stdout.write(run.stdout || '');
    process.stderr.write(run.stderr || '');
    process.exit(run.status == null ? 1 : run.status);
  }
  if (argv.indexOf('--draft') >= 0) {
    const di = argv.indexOf('--draft');
    const dp = argv[di + 1];
    if (!dp) {
      process.stderr.write('[tenonrail-plan-gate] --draft 要跟方案 md 路径。\n');
      process.exit(2);
    }
    const dabs = path.isAbsolute(dp) ? dp : path.join(REPO_ROOT, dp.replace(/\//g, path.sep));
    const dmd = fs.existsSync(dabs) ? fs.readFileSync(dabs, 'utf8') : '';
    const deepForDraft = require('./lib/tenonrail-plan-deep-root.cjs');
    if (deepForDraft.planGenre(dmd) === deepForDraft.GENRE_EVIDENCE) {
      runEvidenceGate(dp, dmd);
    }
    try {
      const drel = path.relative(REPO_ROOT, dabs).replace(/\\/g, '/');
      require('./lib/tenonrail-plan-review-copy.cjs').ensureReviewCopies(dmd, drel, REPO_ROOT);
    } catch (eDraftCopy) { /* */ }
    const wallFails = [];
    require('./tenonrail-plan-retro.cjs').consumeLedger(dmd, wallFails);
    const drafted = require('./lib/tenonrail-plan-write-shell.cjs').checkWriteDraft(dmd);
    if (wallFails.length) {
      process.stdout.write('[写作] 记下来的墙还没变成检查：\n');
      wallFails.forEach(function (w) { process.stdout.write('  - ' + w + '\n'); });
      process.exit(1);
    }
    if (drafted.ok) {
      process.stdout.write('[写作] 写作成稿：齐。写入文首后再 --check。闸不审刀心（§4.2-610）。\n');
      process.exit(0);
    }
    process.stdout.write('[写作] 未写完（这不是闸提纲，按现网函数补）：\n');
    drafted.missing.forEach(function (m) {
      process.stdout.write('  - ' + m + '\n');
    });
    process.exit(1);
  }
  if (argv.indexOf('--argue') >= 0) {
    const ai = argv.indexOf('--argue');
    const ap = argv[ai + 1];
    if (!ap) {
      process.stderr.write('[tenonrail-plan-gate] --argue 要跟方案 md 路径。\n');
      process.exit(2);
    }
    const aabs = path.isAbsolute(ap) ? ap : path.join(REPO_ROOT, ap.replace(/\//g, path.sep));
    const amd = fs.existsSync(aabs) ? fs.readFileSync(aabs, 'utf8') : '';
    const ws = require('./lib/tenonrail-plan-write-shell.cjs');
    const verA = require('./lib/tenonrail-impl-audit.cjs').planDocVer(amd);
    const walked = ws.checkArgueWalk(amd)
      .concat(ws.needsKnifeFirst(verA) ? ws.checkKnifeFirst(amd) : [])
      .concat(ws.needsCloseLoop(verA) ? ws.checkCloseLoop(amd) : [])
      .concat(ws.needsShipState(verA) ? ws.checkShelveClaim(amd) : []);
    process.stdout.write('[自证] 先身份后写入，五步须走完。不进 --check（§4.2-611/612）。\n');
    if (!walked.length) {
      process.stdout.write('[自证] 刀心第一问+五步已走完（不表示语义已对）。\n');
      process.exit(0);
    }
    walked.forEach(function (m) {
      process.stdout.write('  未走完 ' + m + '\n');
    });
    process.exit(1);
  }
  if (argv.indexOf('--correctness-scan') >= 0) {
    // 只转发：判据全在 scripts/tenonrail-correctness-scan.cjs 与 lib/tenonrail-probe-contract.cjs；本闸判定枝一字不增（§4.2-630 同口径）
    const cs = require('child_process').spawnSync(process.execPath,
      [path.join(REPO_ROOT, 'scripts', 'tenonrail-correctness-scan.cjs')]
        .concat(argv.slice(argv.indexOf('--correctness-scan') + 1)),
      { encoding: 'utf8', cwd: REPO_ROOT, timeout: 600000 });
    process.stdout.write(String(cs.stdout || ''));
    if (cs.error || cs.status !== 0) {
      process.stdout.write('[正确性] 没跑成（' + String((cs.error && cs.error.code) || 'exit ' + cs.status)
        + '）：' + String(cs.stderr || '').slice(0, 200) + '——判据挂了不得当作已核' + String.fromCharCode(10));
      process.exit(1);
    }
    process.exit(0);
  }
  if (argv.indexOf('--review-copy') >= 0) {
    const i = argv.indexOf('--review-copy');
    const p = argv[i + 1];
    if (!p) {
      process.stderr.write('[tenonrail-plan-gate] --review-copy 要跟方案 md 路径。\n');
      process.exit(2);
    }
    const out = require('./lib/tenonrail-plan-review-copy.cjs').runReviewCopy(p);
    if (!out.ok) fail(out.fails);
    process.stdout.write(
      '[OK] 待核文件夹：' +
        out.destRoot +
        ' 改前 ' +
        ((out.before || []).length) +
        ' 改后 ' +
        ((out.after || []).length) +
        '\n'
    );
    process.exit(0);
  }
  if (argv.indexOf('--cut-guard') >= 0) {
    const i = argv.indexOf('--cut-guard');
    const p = argv[i + 1];
    if (!p) {
      process.stderr.write('[tenonrail-plan-gate] --cut-guard 要跟方案 md 路径。\n');
      process.exit(2);
    }
    const cut = require('./lib/tenonrail-plan-cut-guard.cjs').runCutGuard(p);
    if (cut.skipped) {
      process.stdout.write('[OK] 开刀守卫跳过：' + (cut.reason || '未开刀') + '\n');
      process.exit(0);
    }
    if (!cut.ok) fail(cut.fails);
    process.stdout.write('[OK] 开刀守卫：清单内、精确实现字面、DEPLOY+hotfiles\n');
    process.exit(0);
  }
  if (argv.indexOf('--door3') >= 0) {
    const i = argv.indexOf('--door3');
    const p = argv[i + 1];
    if (!p) {
      process.stderr.write('[tenonrail-plan-gate] --door3 要跟方案 md 路径。不进 --check。\n');
      process.exit(2);
    }
    const door3 = require('./lib/tenonrail-plan-door3.cjs').runDoor3(p);
    process.stdout.write(door3.text);
    process.exit(door3.ok ? 0 : 1);
  }
  if (argv.indexOf('--ready') >= 0 || argv.indexOf('--check') >= 0) {
    const ready = argv.indexOf('--ready') >= 0;
    const flag = ready ? '--ready' : '--check';
    const i = argv.indexOf(flag);
    const p = argv[i + 1];
    if (!p) {
      process.stderr.write('[tenonrail-plan-gate] ' + flag + ' 要跟方案 md 路径。\n');
      process.exit(2);
    }
    const abs = path.isAbsolute(p) ? p : path.join(REPO_ROOT, p.replace(/\//g, path.sep));
    const md = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
    const deepForGenre = require('./lib/tenonrail-plan-deep-root.cjs');
    if (deepForGenre.planGenre(md) === deepForGenre.GENRE_EVIDENCE) {
      runEvidenceGate(p, md);
    }
    const two = require('./lib/tenonrail-two-door.cjs');
    const door1 = two.runDoor1({ md: md });
    if (!door1.ok) {
      fail(two.door1Fails(door1, md));
    }
    const result = checkPlan(p, ready ? 'ready' : 'check');
    const fails = result.fails.slice();
    // 三审三核第二刀：判据本体只在 scripts/tenonrail-review-chain.cjs，本闸只转发、判定枝一字不增
    // （§4.2-630 同口径）。增量门按节分门，无「## 轮次链」/「## 本笔申报面」的历史稿零新增红；
    // 不 spawn CLI、不传 --actual、不设夹具 env，实物面一律由 git diff 取。
    // 第四刀：只多转发一枚稿路径，供判据本体把增量右端锚在本刀 gap3 锁入库笔。
    require('./tenonrail-review-chain.cjs').chainSink(md, p).fails.forEach(function (f) {
      fails.push('三审三核：' + f);
    });
    if (ready) {
      require('./lib/tenonrail-plan-live.cjs').checkReady(md).forEach(function (f) { fails.push(f); });
    }
    require('./tenonrail-plan-retro.cjs').consumeLedger(md, fails);
    const writeGuard = require('./tenonrail-write-guard.cjs');
    writeGuard.inlineFails(md).forEach(function (f) { fails.push(f); });
    writeGuard.inlineWarns(md).forEach(function (w) { process.stdout.write('[WARN] ' + w + '\n'); });
    if (fails.length) fail(two.door2Fails(fails));
    process.stdout.write(ready
      ? '[OK] 可以开工：执行漏未红，套件读到标改；标改非上帝类或本刀是剪出\n'
      : '[OK] 执行漏未红（§4.2-610）。过闸≠写对≠已修好。\n');
    // §4.2-585/599：闸只拦错；三问须函数走完
    process.stdout.write(
      '[提醒] 闸只拦已知错（§4.2-599）。终点三问须会走到的函数写正确性/合理性/有效性。过闸≠达到预期（§4.2-585）。\n'
    );
    process.exit(0);
  }
  printHelp();
  const text = readArgText(argv);
  if (text) {
    const pre = require('./lib/tenonrail-plan-premod.cjs');
    process.stdout.write('\n' + pre.formatJudge(pre.judgePreMod(text)) + '\n');
  }
  if (/开刀|抄刀|开工/.test(text) && !/实施方案/.test(text)) {
    process.stdout.write('\n本句是开刀/开工，走 node scripts/tenonrail-req-accept.cjs --text，不要只跑本脚本。\n');
  }
  if (argv.indexOf('--text') < 0 && argv.length === 0) {
    process.exit(0);
  }
  process.exit(0);
}

/* ── 自检单点（SSOT）：行为断言，均先经探针验证成立 ── */
function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push({ name: n, ok: !!ok }); }
  try {
    const ROOT2 = require("path").resolve(__dirname, "..");
    const files = trackedScriptFiles(ROOT2);
    ck("trackedScriptFiles 返回数组且规模合理", Array.isArray(files) && files.length > 1000);
    ck("trackedScriptFiles 含写稿机入口", (files || []).some(function (x) { return /tenonrail-draft-machine\.cjs$/.test(String(x)); }));
    ck("needsMountedChecks 返回 boolean", typeof needsMountedChecks([]) === "boolean");
    ck("needsRiskCitations 返回 boolean", typeof needsRiskCitations("") === "boolean");
    ck("checkBehaviorDir / checkFlowDir 是函数", typeof checkBehaviorDir === "function" && typeof checkFlowDir === "function");
    ck("核心函数是函数", [checkPlan, trackedScriptFiles, needsMountedChecks, needsRiskCitations, checkBehaviorDir, checkFlowDir]
      .every(function (f) { return typeof f === "function"; }));
  } catch (e) { ck("自检不抛异常：" + (e && e.message), false); }
  return { ok: t.length > 0 && t.every(function (c) { return c.ok; }), checks: t };
}

if (require.main === module) {
  if (process.argv.indexOf("--self-check") >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { process.stdout.write((c.ok ? "[OK] " : "[FAIL] ") + c.name + "\n"); });
    process.exit(r.ok ? 0 : 1);
  }
  main();
}


module.exports = {
  selfCheck: selfCheck,
  checkPlan: checkPlan,
  leakedBranchInventory: leakedBranchInventory,
  leakOnlyCovered: leakOnlyCovered,
  leakBranchBodyText: leakBranchBodyText,
  forcedEntrySources: forcedEntrySources,
  forcedCallerOf: forcedCallerOf,
  trackedScriptFiles: trackedScriptFiles,
  isCallLine: isCallLine,
  needsMountedChecks: needsMountedChecks,
  dryRunDeadBranch: dryRunDeadBranch,
  verifyRiskCitations: verifyRiskCitations,
  needsRiskCitations: needsRiskCitations,
  checkBehaviorDir: checkBehaviorDir,
  checkFlowDir: checkFlowDir,
  behaviorDirRows: behaviorDirRows,
  judgePreMod: function (t) { return require('./lib/tenonrail-plan-premod.cjs').judgePreMod(t); }
};

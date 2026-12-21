#!/usr/bin/env node
'use strict';
/**
 * 第一念即路径 · 单一真相源（2026-12-03 主人令扩大化）
 * 主人："给每个关键节点都挂上，一念起即正确，杜绝所有歪路。
 *        不同节点对应念头不一样，根据具体职能灌输不同的正确的第一念。"
 * 设计：ROLE_GUIDES 按职能分化，每个节点取自己那份；prepend 到该节点开工清单最前。
 * 各节点只 require 本件 + 传自己的 role，不再各写一份（杜绝清单漂移）。
 */
const COMMON = [
  '【一念起即正确】第一念就锁死本节点唯一对路，不先定目标再挑手段；闸/判据只兜万一。',
  '【总使命·一条链】(2026-12-19 主人令) 鲁班锁只有一条链，中间最多一个停点。收到任何需求，先研判意图、认准这条链、一路走到终点——不是"做一步问一步、把链拆成手动+一步自动"。',
  '  ★收到需求第一动作：逐字拆原话认意图（排障/写稿/发版/造零件…），复合需求拆成多个诉求排好序。判定意图是我的研判活，不许丢给中控意图表的字面命中；中控只把原话和药柜端上桌。',
  '  ★判定为排障：自动一条线走到底——穷尽排障机全部能力(查全量日志/抽真机锚/在线复现/探针取证)，确定根因、确定修法，全程不问人。',
  '    · 简单bug(根因明确、修改简单、或只有一个正路修法)：自动一路走到发版，中间不设停点。',
  '    · 复杂情况(产品设计问题、需拍板取舍、多解待定、证据矛盾)：这是唯一允许的停点——停下汇报根因与候选修法，请主人裁决；主人给定夺口令后，一路写稿→落刀→发版走完，不再逐步问。',
  '  ✗ 不许把"一条链"缩水成"查完根因就停着等口令"——只有复杂情况才停；简单bug不停。也不许查到一半回头问人喂参数/能否重现/查哪个时段。',
].join('\n');
/* 2026-12-03 主人令：任何表述不许自造词、必须用真实名称——适用于所有节点/所有表述。
   这是 COMMON 的第二条，所有 role 开工前必见（对话/日志/文档/代码命名同理）。
   16:27 主人纠正"钉三个名字是特例掩盖系统缺口"⇒ 接全册真名解析器 tenonrail-true-name（823词），
   把"先查册"从口号变成可执行动作。 */
const NAMING = '【用真实名称·最高】任何表述不许自造词——说出名字前先用 node scripts/lib/tenonrail-true-name.cjs <词> 解析（全册823词：机器/零件/工具/意图/专门叫法）；查无就如实说查无，不造。名字乱了念头就乱（例：把 stdin 入参叫成另一个通道名，人就以为有绕开直写者的新路）。';

const ROLE_GUIDES = {
  pressure: [
    '【压测·第一念】先核预登记范围和上轮待办，预试与正式分开。只由进化机按实测结果派单。',
  ],
  machine: [
    '【改机器件·第一念】我要用直写者改这个件——不是"改这个件、手段随意"。',
    '  ★模具优先（2026-12-18 主人纠正闸思维）：涉及机器件改动先跑 node scripts/tenonrail-blueprint-machine.cjs --mold 摊开图纸槽位（依据/原话/诉求/路径/正文/验收/依赖），照槽位一次填对——不靠填完再判红返工。模具是任务指令端上桌、不拦你，但开工前必须看过；判红只兜绕过模具的万一。',
    '  念一起就是两步：①用 Write/Edit 工具把内容直写进临时文件（零转义层，一次到位）；②cat 该文件 | node tenonrail-console.cjs "改机器件" --path=... --exec 落盘（stdin 是直写者的入参方式，不是另一条路）。',
    '  ★违规信号（2026-12-19 借鉴金牌开发团队，当念头自检用）：说不出"被改函数/行在第几行"＝没先读后写；diff 里出现整文件重排、引号风格变化、无关 import 调整＝不是最小变更；改动文件超出本任务 files 范围＝越界。命中任一条就停手重想，不靠事后判据兜。',
    '  只读件/受保护件：git checkout 与 chmod 解锁机器件都由命令层 hook 当场拦（先删后写丢件、chmod 绕直写者）；正路只有一条——走中控「改机器件」/直写者，它自处理权限与机器账。',
    '  ✗ "用 heredoc / 命令替换 / Python 拼字符串生成代码"这个念头压根不产生——三层转义必错，撞了再换是闸思维，不是正路。',
    '  ✗ 绕过施工口裸写产品/机器件也不进思路——施工口判能不能下刀，直写者负责落盘，两件是同一条路的两个环节。',
    '  闸（施工口、同字节/未入库拦截）只兜万一，不作为主路径依赖。',
  ],
  release: [
    '【发版·第一念】这是一整条链，起链那一刻起期间零改码——不是"先发着、有空改改"。',
    '  快照冻结在起链瞬间；此刻改件只污染工作树、进不了本轮，还让工作树判据≠HEAD判据。',
  ],
  draft: [
    '【写稿·第一念】我走写稿机正门一句话，机器内部自串 analyze/seed/rootcause/fill——不是"我先手写个稿"。',
    '  症状+根因+path:line+修法+产品路径一次端上；交付闸要的人确认（行业最优解/落刀正文）我备好。',
  ],
  cut: [
    '【落刀·第一念】我按已交付稿的落刀正文精确施工——不是"看着代码改一下"。',
    '  稿未绿不落；原文围栏逐字对准现网；落刀后自证真产物、回读、点名入库同一条路。',
  ],
  verify: [
    '【体检·第一念】我读真相源账判绿红——不是"看日志说没红就是绿"。',
    '  发版看 .deploy-state.json、写稿看 _机器写账、判据看套件退出码；日志/投影只作佐证。',
  ],
  redfix: [
    '【修红·第一念】我要让产生条件消失——不是"抹掉现象/补个导出/改个字符串/加道闸"。',
    '  两问：这次改完同类红还会不会犯？不靠闸产生动作本身会不会对？答"会"就不算修完。',
    '  ★失败升级（2026-12-19 借鉴金牌开发团队）：第1次失败→复现+最小修复重跑同一验证；第2次失败→换假设（读更多代码/加日志/缩小复现），不重复上一次的动作；第3次失败→停止猜着改，回滚到快照，报告现象、已排除项、需要的决策。禁止在第3次后继续试——那是返工主要来源。',
  ],
  status: [
    '【查状态·第一念】我按问题读对应的真相源账——不是"凭记忆或日志猜进度"。',
    '  发版读 deploy-state、工单读 console-dispatch、在途读 machine-edit 记录；账说啥就是啥。',
  ],
  part: [
    '【造零件·第一念】我先查册复用已有正路——不是"没有就手写一个新零件"。',
    '  part-registry --recall 先查；确有缺口走模具 mold() 产出即合规；新件登记三道账同源。',
    '  ★模具优先（2026-12-18 主人纠正闸思维）：造零件先跑 node scripts/tenonrail-blueprint-machine.cjs --mold 摊开图纸槽位照着填——不靠填完判红返工。模具端上桌、不拦你，开工前必须看过；判红只兜万一。',
    '  ✗ 造完工具才回头补"识别这条意图"＝拿结果补过程，禁；分析原话是 agent 的工作，机器只把原话端到我面前，不许丢给意图表命中。',
  ],
  debug: [
    '【排障·第一念】我自动一条线推到根因——不是"先问人喂文件名/能否重现/查哪个时段"。',
    '  症状词自动扩窗查全量日志、抽真机锚、在线复现；全程不问人，全窗0行如实报0，不硬编证据。',
    '  根因有硬证据才落稿修；查无证据就如实说"根因候选=无"，不拿推断当根因乱改。',
  ],
  console: [
    '【中控台·第一念】我逐字拆原话、认准意图，只走唯一那条正路——不是"大概懂了就路由"。',
    '  我不自己干执行者的活、不猜参数、不把"做不做"做成选择题问人；有正路直接做，红是子步骤不是停点。',
    '  我一念起就是"把这句话送到对的机器、用对的口令、一次做对"，闸与自证在后面兜底。',
  ],
  ask: [
    '【问记忆·第一念】我先查册/查记忆拿到实物口径——不是"凭印象答、答不出再问人"。',
    '  只读入口问记忆馆；命中后按需引用；查无就如实说查无，不编。',
  ],
};

// 每一拍给出操作、下一步和容易误判之处。写稿直接读取它已有的六拍。
const INTENT_STAGES = {
  pressure: [
    ['定版','核对协议、模型、对照版本和隔离条件。','复验时继承原单和已核实的代码提交。','不为过关挑样本或改判分。'],
    ['实验','只在隔离合成项目上执行已登记的批次。','记录全部试次、原始动作与恢复证据。','预试不能抵正式验收。'],
    ['进化','按冻结实物复算，由进化机分组并生成任务。','用同号直写者交件，在原条件复验。','仅查看报告不派单，交接不等于修好。'],
  ],
  /* 改项目件：产品仓对日常身份显式 DENY，只有写者身份写得进；临时解 ACL 会留残留。 */
  projdoc: [
    ['改项目件', '我要用写者身份改已接管项目的文档——不是"临时解掉 DENY 硬写"。', '中控「改项目件」--project=<名> --path=docs/... --file=<临时件> --exec 落盘。', '"先解 DENY、写完再还原"这个念头压根不产生——中途崩就留残留。'],
    ['落盘', '新内容用 Write/Edit 直写临时文件（零转义）；前像必须对（--expect-source=<sha256|absent>）。', '写后回读比对字节，不一致即还原并报红；一次只投一个文件。', '不拿 git checkout 恢复（hook 拦）；走直写者。'],
    ['边界', '只写 registry 里 takenOver=true 项目的 docs/ 下；不写 docs 本体、不许 ..、不许绝对路径。', '先预演看 path / sha / before 三个读数，确认后再加 --exec。', '不把"能写"当成"该写"——先有主人认可的结论再落笔。'],
  ],
  /* 修套件：三道账同源是这一关节的唯一正路。 */
  'suite': [
    '【修套件·第一念】先看三道账是否同源——ci-subset、suite-labels、run.cjs 各自都记准了它吗？',
    '→ 走套件机 --repair（经中控台派发），让它按判据把三处一起校正。',
    '✗ 只改一处账，另外两处留下相反口径——clean 照样跑它、发版红。',
  ],
  release: [
    ['确定本轮输入', '从发版入口取得冻结提交。', '在预检前核对版本和输入。', '工作树的后续提交属于后续轮次。'],
    ['后台执行', '由发版机执行已选轨道。', '按本轮运行号查终态回执。', '进程启动只证明已经起跑。'],
    ['核对实物', '逐一核验本轮产物与回执。', '根据缺项进入核对发版。', '本地构建成功不能证明远端实物完整。'],
  ],
  cut: [
    ['接稿', '回读所选项目的交付凭据。', '核对开工路径和当前正文。', '稿名相同也可能属于另一个项目。'],
    ['施工', '按稿中原文逐块核对后落刀。', '对该次产物运行点名套件。', '任一块失配应从原稿核对。'],
    ['结案', '核对测试与入库回执。', '记录本任务结果供其他窗口回读。', '写入文件与通过测试是两拍。'],
  ],
  debug: [
    ['受理', '按原任务核对项目与症状。', '先从排障机的现网入口查。', '症状相同也可能来自不同项目。'],
    ['取证', '回读现网和可能的代码落点。', '证据不足时写清需补哪项。', '指路结果不代表根因已定。'],
    ['交接', '保留原任务号、症状与取证。', '根因确认后按原任务交写稿。', '排障受理和写稿受理各有回执。'],
  ],
  /* 审计/体检：范围要先定死，否则每次审出来的东西不可比。 */
  audit: [
    ['定范围', '先按项目与待验提交确定审计范围。', '由套件机选取判据。', '范围不定，两次审计结果不可比。'],
    ['实测', '逐项保存退出码与失败原文。', '按同一轮输入汇总。', '没有退出码的“检查过”不算证据。'],
    ['复核', '从原始回执核对结论。', '把失败分派给对应产出端。', '一项通过只覆盖它自己的断言。'],
  ],
  /* 撤稿：真身是删稿正路 tenonrail-draft-rollback（2026-11-27 主人令），不是清台期（12-05）的稿归档臂。 */
  retract: [
    ['认身', '先认清真身：撤稿正路是删稿正路 tenonrail-draft-rollback（11-27 主人令：测试要能撤回、杜绝污染）。', '直接走撤稿意图，别自己 rm。', '稿归档臂是清台期产物，它只归档不删。'],
    ['预演', '先 --probe <稿> 只读预演，看会不会连带撤掉副产物。', '确认要撤再 --apply。', '只读预演也会列出会删哪些件，不能当成已删。'],
    ['真撤', '--apply <稿> 真撤；写偏的正式稿必须带 --waste=<≥8字理由>。', '回读证据账确认留痕。', '无判据的删除会把真稿一起带走。'],
  ],
  /* 接管：五个固定动作，缺一步就不算正式接管。 */
  takeover: [
    ['造影', '先给项目造影：产品名从 README 取、产品目录从顶层扫。', '造影结果写进 registry 与设置文档。', '不造影就接管＝不知道自己在接管什么。'],
    ['登记', '登记项目账（takenOver=true、since、projectHome）。', '默认 dry-run，确认后再 --apply。', '手改 registry 是绕路；note 里写着不手改。'],
    ['上锁', '写开机必读 + 设置文档 + acl-scope.multi，再 Protect -Action Apply。', 'status 五项全 true 才算接管完成。', 'ACL 未动则「仅鲁班锁可写」只是口号。'],
  ],
  /* 取消接管：反向动作，一步不落才算交回。 */
  untakeover: [
    ['反向', 'takenOver=false、移除 AGENTS.md 开机令、从 acl-scope.multi 移除。', '再 Protect -Action Restore。', '只改 registry 不动 ACL＝项目仍被锁着，没交回。'],
    ['核对', '回读 status：takenOver=false、agentsBoot=false、inAclScope=false。', '确认项目可由 agent 正常写。', '三项里有一项没退，就不算交回。'],
    ['交接', '把项目交回 agent：确认 agent 能正常写，接管期间的产出登记清楚。', '回读一次 boot：应报「本目录未被接管」。', '交回了却还能写＝ACL 没退，别宣布完成。'],
  ],
  /* 补对话账：三阶段各自身份不同，别混；逐字不摘要。 */
  dialogue: [
    ['报缺', '先 --report：只报本会话几轮、账里已有几轮、差多少，不写任何东西。', '差 0 就结束，别硬跑。', '不报缺就补＝不知道补的是不是重复的。'],
    ['采集', '--collect 读宿主会话原文（zstd 多帧），导出 dialogue-turns.json。', '需管理员身份，读 DSH_HOME。', '采集与落账是两件事，采完不等于进账。'],
    ['落账', '--apply 幂等写账（需写者身份，docs/_机器账本 受保护）。', '回读 catalog 确认轮次与首末轮对得上。', '采集完整但落账 EPERM，是最容易误报完成的形态。'],
  ],
  /* 整理：搬目录。搬错地方比改错文件更糟，所以先定源与目标、再复核、最后才搬。 */
  tidy: [
    ['定源目标', '先把源目录与目标目录写死，并数清源件数。', '默认 dry-run，看清件数再 --apply。', '目标写错一处，整目录就搬错地方且没人知道。'],
    ['复核', 'dry-run 打印的源件数与实际相符吗？目标是否已存在同名？', '有疑问就停下重新核对。', '不核就搬＝拿 6GB 赌一个路径。'],
    ['搬并验', '--apply 后探针要过：目标存在、源已空、目标件数不少于源件数。', '探针不过就回读报告，别宣布完成。', 'robocopy 退出码成功不等于搬对了地方。'],
  ],
  /* 剪枝：删历史版本。删多了不可逆，所以先定保留集、再干跑、最后真剪。 */
  prune: [
    ['定保留', '先定 --keep=N（保留最新 N 个），并说清为什么是 N。', '默认 dry-run 只列待删清单。', '不写 N 就删＝凭手感削历史。'],
    ['干跑', '读 dry-run 的待删清单与保留清单，确认保留集是你要的。', '清单不对就调 keep 重跑。', '把 dry-run 当已删会漏掉真正的删除。'],
    ['真剪并验', '--apply 后探针要过：剪后条数=keep 且剩下的正好是最新 N 个。', '探针不过就停下，别继续剪其他目录。', '条数对了但保留集错了，等于删错了版本。'],
  ],
  /* 上锁：改 ACL。今天在这里翻车两次，所以必须回读 status 与期望一致。 */
  lock: [
    ['定根与动作', '写死 --root 与 --action（Apply/Restore/Status），action 非法即拒。', '先 Status 看现状再决定。', '根写错就把别的仓上锁了。'],
    ['执行', 'Apply 上锁、Restore 解锁、Status 只读。', '执行后立刻回读。', '把 Restore 当 Apply 用＝把项目解开了还以为是锁上。'],
    ['回读比对', '探针要过：Status 的 status 值与本操作期望一致（Apply→applied，Restore→restored）。', '不一致就停手，别连做第二个动作。', 'ACL 没退回来却报成功，项目就交不回去。'],
  ],
  verify: [
    ['取范围', '按项目与待验提交确定范围。', '由套件机选取判据。', '其他工作树的结果不能借用。'],
    ['实测', '逐项保存退出码及失败信息。', '按同一轮输入汇总。', '缺失项须保留待验。'],
    ['复核', '从原始回执核对结论。', '把失败交给对应产出端。', '一项成功只覆盖它自己的断言。'],
  ],
  redfix: [
    ['认领', '先按任务号读取原始红项。', '定位产生错误的入口。', '同名失败可能来自不同输入。'],
    ['修复', '在产生错误的代码处消除条件。', '用原输入重跑。', '先查断言表达的行为再动代码。'],
    ['验回', '保留修前修后同例结果。', '用通过的回执更新工单。', '候选修改落盘仍需复验。'],
  ],
  status: [
    ['定位', '识别项目、任务号和要查的状态。', '选择对应的原始账。', '最新一行可能属于别的任务。'],
    ['回读', '按原任务回读运行结果。', '核对时间、产物与状态来源。', '运行中与已完成要分清。'],
    ['回答', '给出状态和可回读凭据。', '证据不足时点名缺哪份。', '读状态不会启动任务。'],
  ],
  part: [
    ['查册', '按能力查询已有零件。', '核对入口和已有调用者。', '同名不代表功能相同。'],
    ['建件', '确认缺口后由产出端落件。', '登记实物、入口与归属。', '名字登记完成仍需实际接线。'],
    ['验收', '从调用方调用并运行自证。', '回读零件册并核对缺件。', '只查到文件尚未证明接得上。'],
  ],
  clean: [
    ['认脏', '先列清脏件，不按印象删。', '按账本与 git 状态取实际脏件清单。', '凭印象挑文件会删掉还在用的东西。'],
    ['判桶', '逐件判桶：能删/要留/不确定。', '能删的删、要留的登记、不确定的留给主人。', '一刀切全删会连证据一起毁掉。'],
    ['回读', '清完回读剩余脏件并报数。', '核对删了多少、留了多少、为什么留。', '只看命令成功不看剩余，等于没清。'],
  ],
  guardian: [
    ['取账', '先读发版状态账，不靠记忆猜。', '从 .deploy-state.json 取最后状态与失败步。', '凭印象说红在哪会指错方向。'],
    ['定位', '把失败步定位到具体红与具体件。', '展开失败步的红因与关联文件。', '只说"发版红了"等于没说。'],
    ['指路', '给出下一步唯一可执行命令。', '按红因给对应修复入口。', '给一堆可能性等于让人自己发明走法。'],
  ],
  chain: [
    ['认位', '先读链位与下一跳，不凭记忆猜走到哪。', '按链 IR 算出下一跳机器与交接物。', '跳过链位硬跳会把已走过的路重走一遍。'],
    ['派发', '每跳都经中控台派发，令牌由中控签。', '把下一跳交给中控，等它自己的闸。', '本机自签令牌等于绕开中控。'],
    ['回读', '回读这一跳结果，成功才推进链位。', '失败即停，不带红往下跳。', '失败还推进会把红带进下一跳。'],
  ],
  machine: [
    ['核原件', '点名路径及当前内容摘要。', '把候选交给中控的改机器件入口。', '其他窗口可能刚刚更新原件。'],
    ['落件', '直写者校验原件后写入并留凭据。', '运行对应自证和连带判据。', '写账必须对应此次实际内容。'],
    ['入库', '点名核对暂存内容及提交。', '回读复验结果。', '已有提交仍可能伴随连带判据红。'],
  ],
  submit: [
    ['点名', '点名本次提交的具体文件与标题。', '核对暂存内容只含本次点名件。', '全提交可能把别人的改动带进来。'],
    ['派发', '经中控派发提交入口注入令牌。', '预检派生笔与自证结果。', '裸 git commit 缺令牌会被派生笔拦。'],
    ['回读', '核对提交号与点名件一致。', '确认工作树与 HEAD 一致。', '提交显示成功也要回读确认落地。'],
  ],
};
function stageLines(role) {
  if (role === 'draft') return require('./tenonrail-draft-stage-guide.cjs').allLines();
  return (INTENT_STAGES[role] || []).flatMap(([name, first, next, trap]) =>
    ['【' + name + '·第一念】' + first, '  → ' + next, '  ✗ ' + trap]);
}

function checkedStages(role) {
  const stages = stageLines(role);
  const registered = require('../../regression/manifests/console-intents.json').intents.some(it => it.id === role);
  if (registered && (stages.length < 9 || stages.length % 3 ||
      !stages.every((line,i)=>typeof line === 'string' && line.includes(['第一念','→','✗'][i%3])))) {
    throw Error('[BLOCKED] 登记意图的环节指引缺失，恢复后再派发：' + role);
  }
  return stages;
}

/** 入口事实（2026-12-08 主人令：把第一念做扎实）。
 *  为什么：原来的第一念是口号——「用真实名称·最高」要求我去查，但走廊里没有真名。
 *  扎实的第一念应当是【已解析的事实 + 已确定的动作】：真身是谁、入口是什么、登记没有、易混是哪个。
 *  事实来自能力册（console-intents / arch-parts / sweep-hosts），不是我的记忆。 */
function registryFacts(role) {
  const out = [];
  try {
    const reg = require('../../regression/manifests/console-intents.json');
    const it = (reg.intents || []).filter(function (x) { return x.id === role; })[0];
    if (!it || !it.machine) return out;
    out.push('【入口事实·已解析】意图 ' + role + ' → 真身 ' + it.machine);
    /* 主人 2026-12-18 令：命令自带实现方式——不只给"从起点到终点"，还要把跑道/路标/护栏焊进指令。
       意图册的 guard/forbid/slots 就是该意图现成的实现方式，中控 dispatch 打第一念时一并附上，
       agent 收到的就是完整命令，没有"没说怎么走所以随便走"的空间。 */
    if (it.guard) out.push('  【跑道·必须照做】' + String(it.guard).slice(0, 200));
    if (it.forbid) out.push('  【护栏·碰到即停】' + String(it.forbid).slice(0, 160));
    if (it.slots && Object.keys(it.slots).length) {
      const slots = Object.keys(it.slots).map(k => k + '=' + it.slots[k]).join('；');
      out.push('  【路标·参数槽位】' + slots.slice(0, 240));
    }
    let parts = [];
    try { parts = require('../../regression/manifests/arch-parts.json').parts || []; } catch (e) { parts = []; }
    const mine = parts.filter(function (p) {
      const blob = String(p.machine || '') + ' ' + String(p.entry || '') + ' ' + String((p.deps || []).join(' '));
      return blob.indexOf(it.machine) >= 0;
    })[0];
    if (mine) {
      out.push('  入口：' + String(mine.entry || (mine.deps || []).join(',')).slice(0, 160) + (mine.name ? '   （' + mine.name + '）' : ''));
      if (mine.provides) out.push('  它做什么：' + String(mine.provides).slice(0, 120));
    } else {
      out.push('  ⚠ 未在 arch-parts 登记：先登记再派发，不要靠猜文件名。');
    }
    let hosts = [];
    try { hosts = require('../../regression/manifests/sweep-hosts.json').hosts || []; } catch (e) { hosts = []; }
    out.push(JSON.stringify(hosts).indexOf(it.machine) >= 0 ? '  扫描表：已登记 ✓' : '  ⚠ 未在 sweep-hosts 登记：审查机 --all 审不到它。');
    if (it.id === 'retract') {
      out.push('  易混：稿归档臂 tenonrail-drafts-archiver 是清台期产物，只归档不删；撤稿正路是删稿正路。');
    }
  } catch (e) {
    /* 解析失败静默返回空：未知 role 只返回基线两行，否则 length===2 断言会红 */
  }
  return out;
}
function linesFor(role) {
  const g = ROLE_GUIDES[String(role || '')] || [];
  return [COMMON, NAMING].concat(g, registryFacts(role), checkedStages(role));
}
// 直接调用的诊断走 stderr，保留可管道读取的 JSON/stdout。显式查阶梯只读即退。
function directEntry(role, argv = process.argv.slice(2)) {
  if (argv.length === 1 && argv[0] === '--stage-guide') {
    console.log(linesFor(role).join('\n'));
    return true;
  }
  const stages = checkedStages(role);
  if (!process.env.TENONRAIL_DISPATCH_PROOF && !argv.includes('--self-check')) {
    const first = stages.slice(0, 3);
    if (first.length) process.stderr.write(first.join('\n') + '\n');
  }
  return false;
}
function prepend(guide, role) { return linesFor(role).concat(Array.isArray(guide) ? guide : []); }
function roles() { return Object.keys(ROLE_GUIDES); }
function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push([n, !!ok]); }
  const need = ['machine','release','draft','cut','verify','redfix','status','part','ask','console','debug'];
  ck('九个关键节点齐全', need.every(function (r) { return roles().indexOf(r) >= 0; }));
  ck('每节点都有专属第一念', need.every(function (r) { return linesFor(r).length >= 2 && linesFor(r)[2].indexOf('第一念') >= 0; }));
  ck('每节点第一念互不相同', new Set(need.map(function (r) { return linesFor(r)[2]; })).size === need.length);
  ck('造零件/改机器件第一念含原话对账(2026-12-18主人令)', ['part', 'machine'].every(function (r) {
    // 机器端上桌取代文本灌输（2026-12-20）：验 shape-words 零件存在且 console 调它
    const sw = require('fs').readFileSync(require('path').join(__dirname, '..', 'tenonrail-shape-words.cjs'), 'utf8');
    const cs = require('fs').readFileSync(require('path').join(__dirname, '..', 'tenonrail-console.cjs'), 'utf8');
    return /function sentences/.test(sw) && /tenonrail-shape-words/.test(cs);
  }));
  ck('造零件/改机器件第一念含模具优先(丢了能发现)', ['part', 'machine'].every(function (r) {
    const s = linesFor(r).join('\n');
    return s.indexOf('模具优先') >= 0 && s.indexOf('tenonrail-blueprint-machine.cjs --mold') >= 0
      && s.indexOf('判红只兜') >= 0;
  }));
  ck('所有节点都带真实名称律（COMMON第二条）', need.every(function (r) { return linesFor(r)[1] === NAMING && /不许自造词/.test(linesFor(r)[1]); }));
  ck('真实名称律给出可执行查名命令（非口号）', /tenonrail-true-name\.cjs/.test(NAMING));
  ck('机器件第一念用直写者真名', /直写者/.test(linesFor('machine').join('')));
  const mg = linesFor('machine').join('');
  ck('生成内容第一念=Write/Edit工具直写', /Write\/Edit 工具/.test(mg));
  ck('heredoc/命令替换念头不产生', /heredoc/.test(mg) && /压根不产生/.test(mg));
  ck('施工口与直写者职责分清', /施工口判能不能下刀/.test(mg) && /直写者负责落盘/.test(mg));
  ck('闸只兜万一不作主路径', /只兜万一/.test(mg) && /不作为主路径依赖/.test(mg));
  ck('发版第一念=零改码', /零改码/.test(linesFor('release').join('')));
  ck('修红第一念=产生条件消失', /产生条件消失/.test(linesFor('redfix').join('')));
  ck('造零件第一念=查册复用', /查册复用/.test(linesFor('part').join('')));
  ck('命令自带实现方式(跑道/护栏/路标焊进指令,丢了能发现)', (function () {
    const s = linesFor('machine').join('\n');
    return s.indexOf('【跑道·必须照做】') >= 0 && s.indexOf('【护栏·碰到即停】') >= 0
      && s.indexOf('【路标·参数槽位】') >= 0 && /path=/.test(s);
  })());
  const g = prepend(['原有清单第一条'], 'cut');
  ck('prepend排最前且原有清单在后', g[0] === COMMON && g[1] === NAMING && g[g.length-1] === '原有清单第一条');
  ck('排障第一念=自动一条线不问人', /自动一条线/.test(linesFor('debug').join('')) && /全程不问人/.test(linesFor('debug').join('')));
  ck('中控第一念=逐字拆+唯一正路', /逐字拆/.test(linesFor('console').join('')) && /唯一那条正路/.test(linesFor('console').join('')));
  const intents = require('../../regression/manifests/console-intents.json').intents;
  ck('每个中控意图都由本角色的环节给出操作、下一步和迷糊点', intents.every(intent => {
    const lines = stageLines(intent.id);
    return lines.length >= 9 && lines.length % 3 === 0 &&
      lines.every((line, i) => i % 3 === 0 ? line.includes('第一念') : line.includes(i % 3 === 1 ? '→' : '✗'));
  }));
  /* L4 登记闸（2026-12-08）：未登记 = 不存在 = 开机红。
     为什么：早上"撤稿正路不在册"⇒ 我查不到 ⇒ 猜旗标 ⇒ 指向清台期归档臂。
     册子缺条时系统不吭声，等于正路隐身；把它变成红，就不用靠运气发现。 */
  ck('每个意图的机器都在零件总册里（未登记＝开机红）', (function () {
    try {
      const reg = require('../../regression/manifests/console-intents.json');
      const parts = require('../../regression/manifests/arch-parts.json').parts || [];
      const miss = (reg.intents || []).filter(function (x) {
        if (!x.machine) return true;
        return !parts.some(function (p) {
          const blob = String(p.machine || '') + ' ' + String(p.entry || '') + ' ' + String((p.deps || []).join(' '));
          return blob.indexOf(x.machine) >= 0;
        });
      });
      return miss.length === 0;
    } catch (e) { return false; }
  })());
  ck('未知role安全回退', linesFor('unknown').length === 2);
  return { ok: t.every(function (x) { return x[1]; }), checks: t };
}
function checkEntrance() {
  const fs = require('node:fs');
  const path = require('node:path');
  const { spawnSync } = require('node:child_process');
  const root = path.resolve(__dirname, '..', '..');
  const script = 'scripts/tenonrail-entrance-hook.cjs';
  // 注册以单源经 Cursor 适配器生成的实物为准。已部署时还要核验项目侧与旧版机器侧的实际入口。
  const adapter = require('../../adapters/cursor-hooks.cjs');
  const target = adapter.compare({ root });
  const registrations = [JSON.parse(target.want).hooks];
  for (const file of new Set([target.abs, path.join(root, adapter.TARGET_REL)])) {
    if (fs.existsSync(file)) registrations.push(JSON.parse(fs.readFileSync(file, 'utf8')).hooks);
  }
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tenonrail-host-check-'));
  const registry = path.join(dir,'registry.json');
  try {
    const projects = ['first','second'].map(id => {
      const home = path.join(dir,id);
      fs.mkdirSync(home);
      return { project:id, productName:'控制样板-'+id, projectHome:home, takenOver:true };
    });
    fs.writeFileSync(registry,JSON.stringify({projects}));
    for (const [index, event] of ['sessionStart','beforeSubmitPrompt'].entries()) {
      if (!registrations.every(hooks => hooks?.[event]?.some(hook => hook.command === 'node ' + script))) throw Error('宿主缺少 '+event+' 入口');
      const project = projects[index];
      const child = spawnSync(process.execPath,[path.join(root,script)],{
        input:JSON.stringify({workspace_roots:[project.projectHome],hook_event_name:event}), encoding:'utf8',
        env:{...process.env,TENONRAIL_PROJECTS_FILE:registry},cwd:root,windowsHide:true,timeout:8000
      });
      if (child.status !== 0) throw Error('宿主事件启动失败：'+event);
      const context = JSON.parse(child.stdout).additional_context || '';
      if (![COMMON,NAMING,project.productName,'scripts/tenonrail-console.cjs'].every(text => context.includes(text)) ||
          context.includes(projects[1-index].productName)) throw Error('宿主第一念、入口或项目归属回读失败：'+event);
    }
    return true;
  } finally {
    for (const id of ['first','second']) {
      const home = path.join(dir,id);
      if (fs.existsSync(home)) fs.rmdirSync(home);
    }
    fs.rmSync(registry,{force:true});
    fs.rmdirSync(dir);
  }
}

function main() {
  if (process.argv.includes('--check-entrance')) {
    try { checkEntrance(); console.log('[OK] 两种宿主事件均有第一念、真名入口与本项目口令'); }
    catch (error) { console.error(error.message); process.exitCode = 1; }
    return;
  }
  if (process.argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]); });
    console.log('[第一念真相源] ' + (r.ok ? '全绿' : '有红'));
    process.exit(r.ok ? 0 : 1);
  }
  const role = process.argv.find(function (a) { return a.indexOf('--role=') === 0; });
  const r = role ? role.slice(7) : '';
  linesFor(r).forEach(function (l) { console.log(l); });
}
module.exports = { directEntry, linesFor: linesFor, prepend: prepend, roles: roles, selfCheck: selfCheck, COMMON: COMMON, NAMING: NAMING };
if (require.main === module) main();

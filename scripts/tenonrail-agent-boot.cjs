'use strict';
if (require.main === module && require('./lib/tenonrail-first-thought-guide.cjs').directEntry('status')) process.exit(0);

/**
 * 新对话开机索引。不是第二本手册。
 * 用法：node scripts/tenonrail-agent-boot.cjs
 * 或第一句 @scripts/tenonrail-agent-boot.cjs
 */
function main() {
  /* 2026-11-29 降本：--brief 走节流器精简屏（17KB→0.6KB），日常对话用它；
     不给参数仍出完整屏（要看全量索引/任务单时用）。 */
  if (process.argv.indexOf('--brief') >= 0) {
    try { process.stdout.write(require('./tenonrail-throttle.cjs').brief()); process.exit(0); }
    catch (e) { /* 节流器不可用则回落完整屏，不挡开机 */ }
  }
  var lines = [
    '鲁班锁（TenonRail）· Agent 开机（一屏）',
    '',
    '【总纲领·最高口径】每个产出方，产出即从源头对，闸只兜底（2026-11-28 全域钉死）。',
    '  禁止"先产垃圾再加闸拦"；判别三问：错误在产生动作里改了吗／下次还会犯吗／靠闸才对说明产线错了吗。',
    '  全文 docs/03-参考-鲁班锁-总纲领-产出即从源头对-闸只兜底-2026-11-28.md',
    '',
    '【唯一入口·中控台】说人话就行：node scripts/tenonrail-console.cjs "<需求>"（--list-intents 看能做什么）。',
    '  内部机器/零件不必直调；中控台路由+派发账，长活只回 runId 不等待。',
    '',
    '按仓内 AGENTS.md 定位规则，中控和各机器的入口执行相应检查。',
    '【起全量/发版前查护栏】node scripts/lib/tenonrail-worktree-guard.cjs --self-check；最近90秒有外部写入就等停手（或 --allow-concurrent 自担），别读半截工作树得出假红假绿。',
    '要对某一节：Grep 标题后按行号读那一小段。发版先 §3.4.0 自判。坑按需打开 §7.1。',
    '',
    '分路',
    '  入库/都提交/入账 → node scripts/tenonrail-seal-machine.cjs 或 --text "入库"（点名加 --file=）；禁止裸 git commit。见入库机手册 §7',
    '  报错/闪退/修/看哪个时段的日志 → node scripts/tenonrail-daily-debug.cjs --hours=0.5 | --since --until（内含 query + 维修单 + 来源分桶 + node scripts/tenonrail-debug-settle.cjs）。回主人写 闸：与来源。不准只复述 dump。跨切曲/关页先告诉写实施方案',
    '  维修单 → node scripts/tenonrail-repair-dan.cjs。日常排障脚本已含这一步。写方案另跑 tenonrail-plan-gate.cjs（两脚本，日常不调 --check）',
    '  对齐/移植 → 先交 你原句 → 文件:行号原文 → 哪一枝；你未点头不准改码',
    '  写实施方案 → 先有日常分桶则抄来源；node scripts/tenonrail-plan-gate.cjs --text "原句"；--shell；填格；最后 --check。维修写来源：与根因确认：',
    '  质检口令 → node scripts/tenonrail-qa-say.cjs --text "对个人主页质检"；全量 → --text "发版前全量质检"',
    '  加功能/改交互 → node scripts/tenonrail-req-accept.cjs --text "原句"；你写「工单」= 验收表；有问你先停',
    '  验收报告单 → 只写 docs/验收单/<短名>-report.md（不入库；禁止仓库根 .tmp-accept-*.md）',
    '  查库回人必须写 app_version + ota_revision；空号不准当成没热更',
    '  只问版本/成功没有 → 用当轮已报的 OTA/SHA，不要再扫脚本',
    '',
    '发版',
    '  download/legal → deploy:web-fast 或单文件上传（均走 SFTP）；Java/Manifest/通知 → deploy:fast 且升号；content/api/includes → ota-only',
    '  Q1–Q8 没过、验收表没过、.js 没 node --check、没 commit → 不准发',
    '  发版闸红：打开 docs/鲁班锁-质检被拦处理实施方案.md；禁止并行走位；合理改产品，不合理当轮进化质检',
    '  发版前补监测：三站+失败层字段+PHP 出口；禁止手测后再加探针',
    '',
    '硬停',
    '  原句没有的词不准改；网页枝和 App 枝分别对；贴底认 --tenonrail-sab；开屏只走正门',
    '  横屏 UI：你说的左/右是横屏视角（右=竖屏下，左=竖屏上）',
    '  改完就 commit（本仓，不等你点名）；你写「先不要提交」才停',
    '  禁止 git add -A、禁止引导用户浏览器下 APK、禁止 !important、禁止补丁旁路',
    '',
    '修红器立刻修：盘上有 <站内>/_修红器-立刻修.md（C:/ProgramData/TenonRail-Writer/work-temp） → 当轮修完再答别的（写稿机填空同形，不丢给主人）。',
    '',
    '本脚本替代不了打开正在改的函数。',
  ];
  /* 机器记忆启动必读（2026-11-25）：不寄生软件记忆，换软件照样生效。
     防"记了白记"第一道——每次开机把规矩与最近事件推进视野；失败不挡开机。 */
  try {
    const mm = require('./lib/tenonrail-machine-memory.cjs');
    const s = mm.boot();
    lines.push('', '机器记忆（docs/_机器记忆/，独立于软件）：' + s.total + ' 条（规矩 ' + s.rules
      + '／事件 ' + s.events + '／摘要 ' + s.notes + '）');
    s.recentRules.slice(0, 3).forEach(function (r) { lines.push('  [规矩] ' + r.slice(0, 100)); });
    s.recentEvents.slice(0, 2).forEach(function (r) { lines.push('  [事件] ' + r.slice(0, 100)); });
    if (s.coldRules.length) lines.push('  [冷宫] ' + s.coldRules.length + ' 条规矩记了没用过，查：`node scripts/lib/tenonrail-machine-memory.cjs cold`');
    lines.push('  [按题检索] node scripts/tenonrail-console.cjs 问记忆 "本句问题"。核实当前实物，实际采用时用中控的“机器记忆馆 consult <条目ID> <为何查> <影响> --exec”记录采用依据。');
    /* 2026-11-26 主人令：记忆不只是记住——带能力凭据的规矩列成必用清单，用过标 ✓，
       没用记冷宫；遇同类事按凭据（判据/零件）真用，用完 consult 留痕销冷宫。 */
    const l2c = require('./lib/tenonrail-lesson-to-capability.cjs');
    const mand = l2c.mandate();
    if (mand.length) {
      lines.push('  教训→能力必用（' + mand.length + ' 条，✓=已用过；遇同类事按凭据真用+consult 销冷宫）：');
      mand.slice(0, 6).forEach(function (m) {
        lines.push('    ' + (m.used ? '[✓] ' : '[ ] ') + m.text + ' → ' + m.caps.join(','));
      });
    }
  } catch (e) { lines.push('  [机器记忆] 读取失败（不挡开机）：' + String(e && e.message || e)); }

  /* 2026-11-28 主人令「任务单焊死」：开机第一屏就看见未全绿的指令清单——
     直写者不许假装没看见。只报不拦（拦靠 pre-commit/seal-commit 两处硬闸）。 */
  try {
    const sheet = require('./lib/tenonrail-task-sheet.cjs');
    const act = sheet.active();
    if (act) {
      lines.push('  [任务单] ' + act.taskId + ' ' + act.title + ' — ' + act.done + '/' + act.total + ' 步');
      lines.push('    ' + act.next);
    } else {
      lines.push('  [任务单] 无未全绿任务单');
    }
  } catch (eTask) { lines.push('  [任务单] 读取失败（不挡开机）：' + String(eTask && eTask.message || eTask)); }

  /* 零件索引（2026-11-26）：防"有零件 agent 不知道、又手写一个新的"。
     不列全量 entry（太长），列展示名+id+能力摘要；要动手前用 --match 查细节。
     不改已有机制、不造调度器——沿用裁决的"登记 → 查询 → 钩子调已有 entry"。 */
  try {
    const fs = require('fs');
    const parts = JSON.parse(fs.readFileSync(require('path').join(__dirname, '..', 'regression', 'manifests', 'arch-parts.json'), 'utf8')).parts || [];
    lines.push('', '零件索引（' + parts.length + ' 件；写新零件/脚本前先 match，命中就复用不要重写）：');
    parts.forEach(function (p) {
      lines.push('  ' + (p.name || p.id) + ' `' + p.id + '` — ' + String(p.provides || '').slice(0, 42));
    });
    lines.push('  要找零件干活：`node scripts/lib/tenonrail-part-registry.cjs --recall="<需求>"` → 返回 entry+triggers（只召回线索，你自己调）。');
    lines.push('  写前查重：`node scripts/tenonrail-part-catalog.cjs --match="<能力词>"`（能查到 lib 零件）；命中就复用不要重写。');
    lines.push('  写后举报：`node scripts/lib/tenonrail-part-duplicate.cjs --provides="<你的新能力>"`（相似即报，避免重复造轮子）。');
    lines.push('  该登记哪里：`node scripts/lib/tenonrail-part-registry.cjs --where=<路径>`；提交前 `--check` 全盘核。');
    lines.push('  新零件一键登记：`... --register=<路径> --name="<中文名>" --provides="<能力>" --write`（自动写零件册＋总纲，套件走 --add）。');
  } catch (e) { lines.push('  [零件索引] 读取失败（不挡开机）：' + String(e && e.message || e)); }

  lines.push(...require('./lib/tenonrail-evolution-gap.cjs').queryCatalogLines());
  process.stdout.write(lines.join('\n') + '\n');
}

main();

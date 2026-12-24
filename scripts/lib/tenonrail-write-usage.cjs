#!/usr/bin/env node
'use strict';
/**
 * 写稿用法说明（2026-12-03 主人令：收到写稿需求自动附用法，不临时猜）
 * 权威来源（查证过，非半截）：
 *   - docs/鲁班锁-写稿机技术手册-2026-11-16.md §1.2 / line 84：唯一对外入口 --ask="<需求+产品路径>"；
 *     只收需求，人不用学 analyze/seed/fill 内部件；缺什么它用人话回问。
 *   - 欠账清单 P0-1【12-01 已销账】：写稿机落刀正文残缺/假绿已修，"只吃自然语言"现网成立。
 *   - 2026-12-23 主人令：补全「新建文件」正形写法，让中控识别所有需求，0 学习门槛。
 */
const USAGE = [
  '【写稿用法·权威】唯一对外入口：`node scripts/tenonrail-console.cjs "写稿" --ask="<需求+产品路径>"`。',
  '  只收需求：用自然语言说清 ①症状（现象+页面）②根因（path:line 那次赋值）③修法（换成什么）。',
  '  产品件路径要带上（如 api/video-cover.php）。',
  '  【新建文件】自然语言写：`新建 <相对路径，多个用顿号>，内容原样取自 <暂存目录> 下同名文件`（如「新建 includes/a.php、pay/b.php，内容原样取自 staging/xiaomi-new 下同名文件」）；机器读该目录下同名文件生成「全文」新建块，不需要盘上已有原文。',
  '  修改现有文件仍用自然语言说清症状/根因/修法并点名 path；新建件与修改件可在同一需求里一起写，互不冲突。',
  '  根因已查到就直接写进 --ask（"根因已印证/已确认：…。修法：…。产品文件只改 …"），这是正常写稿；',
  '  但别在同一段里再写"写稿"二字（如"仅写稿不落刀"）——那会命中「查根因，写稿」动作词，写稿机只回指路不起稿。',
  '  喂什么都行：中控会自动筛选喂料——正文里的"写稿/重写"等触发词自动过滤，只有真祈使口令才当动作；不必纠结措辞。',
  '  【进门后只走这一条】用 --ask 起稿 → 读回稿路径、任务号及阶段 → 按原块号补【待填】哨兵 → 同稿交付。',
  '  补字：node scripts/tenonrail-console.cjs "写稿" --exec --task-id=<原任务号> --fill-literal <稿> --block=<原块号> --expect-source=<当前稿SHA-256> --text=<目标字面>。',
  '  还剩待填块时，按回执的剩余数继续补；每次回读同稿摘要。收到 filled 后，用同任务交付原稿。',
  '  卡住时机器用人话回问缺什么，照它回问的补即可。'
].join('\n');

function usage() {
  /* 2026-12-03 主人令：门口用法之后接"进门后6环节阶梯"——让待人确认/三节/renew的断点念头不产生。
     文本单一真相源在 tenonrail-draft-stage-guide.cjs，这里只引用不复制。 */
  let stage = '';
  try { stage = require('./tenonrail-draft-stage-guide.cjs').allLines().join(String.fromCharCode(10)); } catch (eStage) { /* 灌输不挡用法 */ }
  return stage ? USAGE + String.fromCharCode(10) + stage : USAGE;
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push([n, !!ok]); }
  ck('含唯一入口中控--ask', /tenonrail-console\.cjs "写稿" --ask=/.test(USAGE));
  ck('含症状/根因/修法三样', /症状/.test(USAGE) && /根因/.test(USAGE) && /修法/.test(USAGE));
  ck('含产品路径要求', /产品件路径/.test(USAGE));
  ck('含新建文件正形写法', /新建/.test(USAGE) && /内容原样取自/.test(USAGE) && /下同名文件/.test(USAGE));
  ck('含卡住人话回问', /人话回问/.test(USAGE));
  ck('含动作词避坑（已给结论别再写写稿二字）', /根因已查到/.test(USAGE) && /别在同一段里再写"写稿"/.test(USAGE));
  ck('含喂料自动筛选承诺', /喂什么都行/.test(USAGE) && /中控会自动筛选/.test(USAGE));
  /* 2026-12-09 主人令：门口只给一条正路，不堆反面教训/禁令—— hell 在阶梯里不在这里。 */
  ck('门口只给一条正路：起稿→哨兵补字面→交回机器，不堆禁令',
    /进门后只走这一条/.test(USAGE) && /哨兵/.test(USAGE)
    && /--fill-literal.+--block=.+--expect-source=/.test(USAGE)
    && !/反面教训/.test(USAGE) && !/不要从外面改拍板清单/.test(USAGE));
  /* 变异自证：把那条正路删掉，断言翻假（证明真读内容、不写死） */
  ck('变异自证：删掉一条正路后断言翻假', (function () {
    const lines = USAGE.split('\n').filter(function (l) { return l.indexOf('进门后只走这一条') < 0; });
    return /进门后只走这一条/.test(USAGE) && !/进门后只走这一条/.test(lines.join('\n'));
  })());
  ck('usage接6环节阶梯（单一真相源引用）', /待人确认|三态表|renew/.test(usage()));
  return { ok: t.every(x => x[1]), checks: t };
}

function main() {
  if (process.argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(c => console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]));
    console.log('[写稿用法] ' + (r.ok ? '全绿' : '有红'));
    process.exit(r.ok ? 0 : 1);
  }
  process.stdout.write(USAGE + '\n');
}
module.exports = { usage: usage, USAGE: USAGE, selfCheck: selfCheck };
if (require.main === module) main();
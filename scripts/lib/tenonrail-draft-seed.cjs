'use strict';
/**
 * 鲁班锁 · 写稿机器第十零件：骨架稿生成（seed，2026-11-16v）
 *
 * 规格：`docs/鲁班锁-写稿机技术手册-2026-11-16.md` §3 `--seed`、§9.4 欠账第 2 条。
 *
 * 为什么要有它：
 *   2026-11-16u 实测——落刀机器缺稿时退 2「机器不造稿」，写稿机器对不存在的稿退 3
 *   「取不到目标稿」。两台都接不动「从零起一份稿」，于是缺稿只能人起，
 *   三机闭环卡在第一步。而 `tenonrail-plan-gate.cjs --shell` 早就能吐出**带表头、带节名、
 *   带文首三行**的可填空骨架（174 行、40 节）——缺的从来不是能力，是一个「把骨架落成文件」的入口。
 *
 * 本件只做落盘，不造判据：
 *   节名、表头、文首三行**全部原样取闸的 `--shell` 输出**，一个字不编、一个节不添。
 *   机器在这里的职责是「抄得准 + 落得稳」，不是「想得出该有哪些节」。想在骨架里加一节，
 *   改闸的 `shellLines()`，不许在本件里加。
 *
 * 三条硬规矩：
 *   ① 只新建，不覆盖。目标文件已存在即退 1（那是改稿，改稿有 `--fill`／`--renew`，不是 seed）。
 *   ② 只写 `docs/` 下。稿不落在产品面，也不落在 scripts 里。
 *   ③ 体裁对不上就停。`--genre=` 与骨架自报体裁不一致 ⇒ 退 3，不许套错凹槽
 *      （2026-11-16d 实弹：产品刀骨架套到纯闸刀上，补 6 条正向槽把预演红从 19 放大到 24）。
 *
 * 纯函数：不读盘、不写盘、不 spawn、不 exit（写盘留给 CLI，便于反证喂假读数）。
 */

const SKELETON_HEAD = /^对照标准：/;
const GENRE_LINE = /^体裁：\s*(.+?)\s*$/m;
const VER_LINE = /^文档版本：\s*(.+?)\s*$/m;

/** 拆 `--shell` 输出：前一段是写作顺序提词（不进稿），从「对照标准：」起是骨架正文。 */
function splitShell(shellText) {
  const lines = String(shellText == null ? '' : shellText).split(/\r?\n/);
  let at = -1;
  for (let i = 0; i < lines.length; i++) {
    if (SKELETON_HEAD.test(lines[i])) { at = i; break; }
  }
  if (at < 0) return { ok: false, why: 'NA(--shell 输出里没有「对照标准：」行：骨架取不到，不编)' };
  return {
    ok: true,
    briefing: lines.slice(0, at).join('\n'),
    skeleton: lines.slice(at).join('\n').replace(/\s+$/, '') + '\n',
  };
}

/** 从骨架正文读体裁／文档版本（骨架自己带着，本件不另猜）。 */
function metaOf(skeleton) {
  const s = String(skeleton || '');
  const g = GENRE_LINE.exec(s);
  const v = VER_LINE.exec(s);
  return { genre: g ? g[1] : '', ver: v ? v[1] : '' };
}

/** 默认文档版本：今天是哪天就写哪天（新稿按最新盖章档走，不继承闸的样板档）。 */
function defaultVer(now) {
  const d = now instanceof Date ? now : new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day + 'a';
}

/** 文件路径 → 标题（去掉目录、扩展名、前导编号与日期尾巴）。 */
function titleOf(rel) {
  const base = String(rel || '').replace(/\\/g, '/').split('/').pop().replace(/\.md$/i, '');
  return base || '未命名方案';
}

/**
 * 造骨架全文。**不写盘**。
 * @param opts { shellText, target, title, ver, genre, now }
 * @returns { ok, md, genre, ver, why, na }
 */
/** 骨架里有没有这一节（只认 `## ` 二级标题，节名逐字）。 */
function hasHead(text, name) {
  const re = new RegExp('^##\\s+' + String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$', 'm');
  return re.test(String(text || ''));
}

function buildSkeleton(opts) {  opts = opts || {};
  const target = String(opts.target || '').replace(/\\/g, '/');
  const na = [];
  if (!target) return { ok: false, why: '--seed 必须给一个目标稿路径', na: na };
  if (target.indexOf('docs/') !== 0) {
    return { ok: false, why: '--seed 只写 docs/ 下的稿：' + target, na: na };
  }
  if (!/\.md$/i.test(target)) return { ok: false, why: '--seed 的目标必须是 .md：' + target, na: na };

  const sp = splitShell(opts.shellText);
  if (!sp.ok) return { ok: false, why: sp.why, na: na };

  const meta = metaOf(sp.skeleton);
  if (!meta.genre) return { ok: false, why: 'NA(骨架里读不到「体裁：」行：不猜体裁)', na: na };
  if (meta.genre === '维修稿' || String(opts.kind || '') === '维修稿') {
    const tg = require('./tenonrail-repair-draft.cjs').assertTesterMaySeed();
    if (!tg.ok) return { ok: false, why: tg.why, na: na };
  }
  /* 2026-11-19 闸面刀档下线：这是"造文首"的最底层，必须拒。
     上游 --seed 与 --shell 各有一道，这里再拒一次不是冗余——绕开入口自己拼壳的路径不少，
     而只要文首落下 `档：闸面刀`，后面所有闸都得为这份本不该存在的稿开特例。 */
  const deepSeed = require('./tenonrail-plan-deep-root.cjs');
  if (!deepSeed.writableTier(meta.genre)) {
    return {
      ok: false, na: na,
      why: '体裁门红：档 ' + meta.genre + ' 不可写（闸面刀 2026-11-19 下线——闸面／工具面的改动直接改、跑闸、提交，不起稿；规范 §4.2-763）',
      genre: meta.genre, wantGenre: String(opts.genre || ''),
    };
  }
  const want = String(opts.genre || '');
  const SHELL_ALIAS = { 子稿: '产品刀', 快稿: '产品刀' };
  const wantShell = SHELL_ALIAS[want] || want;
  if (wantShell && wantShell !== meta.genre) {
    return {
      ok: false,
      why: '体裁门红：--genre=' + want + ' 与骨架自报体裁「' + meta.genre + '」不一致，停机不落稿',
      genre: meta.genre, wantGenre: want, na: na,
    };
  }

  const ver = String(opts.ver || '') || defaultVer(opts.now);
  /* 2026-11-28 缺口4根修：ask 把整段诉求（含多行原文/换成代码块）当 --title 传来，
     原样写进 H1 会把「状态：未开刀」挤出文首 30 行 ⇒ kickoff flip-phase 红、落不了刀。
     H1 只取首行：多行块归正文（落刀正文节），不进标题。 */
  const rawTitle = String(opts.title || '') || titleOf(target);
  const title = rawTitle.split(/\r?\n/)[0].replace(/^#+\s*/, '').trim() || titleOf(target);
  const kind = String(opts.kind || '') || (want === '快稿' ? '快稿' : '子稿');
  const lane = String(opts.lane || '') || '日常';
  /* 文首用 markdown 硬换行（行尾两空格），否则闸读文首时容易错行；
     骨架正文要空一行再起，不然「性质：」和「对照标准：」会糊成同一段。
     层＝子稿／快稿，档＝--shell 自报的产品刀／闸面刀／取证件，通道＝特区／日常。 */
  const head = [
    '# ' + title,
    '',
    '文档版本：' + ver + '  ',
    '体裁：' + kind + '  ',
    '档：' + meta.genre + '  ',
    '通道：' + lane + '  ',
  ];
  if (kind === '快稿') head.push('快稿：小改  ');
  head.push(
    '写作成稿：未齐  ',
    '性质：**骨架稿**。节名、表头、文首三行由 `tenonrail-plan-gate --shell` 原样给出（`--seed` 落盘），正文待人填。  ',
    ''
  );
  const headText = head.join('\n');

  /* 骨架正文自带的「文档版本：」「体裁：」两行与文首重复，去重时**只去这两行**，
     其余（状态：未开刀／预修改／预修改后 SHA：／全部节名与表头）一个字不动。

     2026-11-16w 三处补形态（L-01 骨架与判据同源）：
     ① 剥填法说明行：`--shell` 在「函数推演」节印一句说明，句首是故障处置档的两词根斜杠短语。
        `checkWriteDraft` 判体裁用全文 test，那句话会把**任何** seed 出的稿拖进故障处置档，
        多要 9 个现场语义槽（对零产品的工具刀无对象）。说明是写给人的，不是稿件正文，落稿时剥掉。
        只剥带「文档≥」的那种填法说明行，`自审·` 一类标签行一律保留。
     ② 补 `## 开刀轮红清单`：census 的对账对象，`--shell` 的节表里没有它，不补则骨架落地即红一枚。
     ③ 补 `## 已拍板` 编号框架：§4.2-135 要「从 1 起连续阿拉伯数字编号」，空节必红。 */
  const NOTE_LINE = /^(?:维修\/排障|排障\/维修)[^\n]*文档≥[^\n]*$/;
  const rows = sp.skeleton.split(/\r?\n/).filter(function (ln) {
    if (/^文档版本：/.test(ln) || /^体裁：/.test(ln)) return false;
    if (NOTE_LINE.test(ln.trim())) return false;
    return true;
  });
  const text = rows.join('\n');
  /* 取证件没有「刀」：状态行对它只是闸的开关，`--shell` 给的字面却是产品刀的话术。
     落稿时就地加一句自解释，人读到不误会；括号里出现「已开刀」是被引用，不在「状态：」之后，
     全文正则 `/状态：\s*已开刀/` 读不到它（2026-11-16m 相位陷阱的同族检查已核）。 */
  const textDressed = meta.genre === '取证件'
    ? text.replace(/^状态：未开刀[ \t]*$/m,
      '状态：未开刀（取证件：取证结论交齐后把这行改成「已开刀」——闸只认这一个字面，含义＝可进终局校验，不是要去落刀）')
    : text;
  const withCensus = hasHead(textDressed, '开刀轮红清单')
    ? textDressed
    : textDressed.replace(/\s*$/, '\n\n## 开刀轮红清单\n\n| # | 红项原文 | 处置 |\n|---|---|---|\n');
  const body = withCensus.replace(
    /^(## 已拍板)\s*$/m,
    '$1\n\n| # | 决定 |\n|---|---|\n| 1 | 待填 |'
  );

  return {
    ok: true, md: headText + body, target: target,
    title: title, ver: ver, genre: meta.genre, kind: kind, lane: lane,
    sectionCount: (body.match(/^## /gm) || []).length,
    briefingLines: sp.briefing ? sp.briefing.split(/\r?\n/).length : 0,
    na: na,
  };
}

/** 退码：0 落成／1 目标已存在（改稿不走 seed）／2 用法红／3 取证不足。 */
function seedExitCode(r) {
  r = r || {};
  if (r.ok) return 0;
  if (r.exists) return 1;
  if (/^NA\(/.test(String(r.why || ''))) return 3;
  if (/只写 docs\/|必须是 \.md|必须给一个目标稿路径/.test(String(r.why || ''))) return 2;
  if (/体裁门红/.test(String(r.why || ''))) return 3;
  return 2;
}

/** 快稿只留六节下限，外加产品文件清单。四十节壳先吐再允许删，等于没减。
 * 2026-11-21：机械链仍要 §已拍板（--claims=）与 §落刀正文（小改施工）；裁掉等于 claims/fill 永远退 3。
 * 2026-11-28 缺口3根修：§活路/§逻辑链也必须留——checkWriteHeart 按产品刀档要求这两节有内容，
 *   shell 四十节里本有、旧 trim 连节带内容一起裁掉，fill-heart 的 renderJobs 虽有 renderLive/renderChain
 *   却没节可填 ⇒ 快稿写作门永远红。保留空节让 fill 填，判据端不放宽（闸只兜底）。 */
function trimFastSections(md) {
  const heads = [];
  require('./tenonrail-plan-fast-lane.cjs').FAST_MIN_HEADS.forEach(function (lane) {
    lane.heads.forEach(function (h) { heads.push(h); });
  });
  const keep = { '本刀产品文件清单': 1, '已拍板': 1, '落刀正文': 1, '活路': 1, '逻辑链': 1 };
  heads.forEach(function (h) { keep[h] = 1; });
  const lines = String(md || '').split('\n');
  const out = [];
  let started = false;
  let keeping = true;
  lines.forEach(function (line) {
    const m = /^##\s+(.+?)\s*$/.exec(line);
    if (m) {
      started = true;
      keeping = !!keep[m[1].trim()];
    }
    if (!started || keeping) out.push(line);
  });
  let text = out.join('\n').replace(/\s*$/, '\n');
  if (!/^本刀产品文件清单：/m.test(text)) {
    text += '\n## 本刀产品文件清单\n\n本刀产品文件清单：待填\n';
  }
  heads.forEach(function (name) {
    if (!new RegExp('^##\\s+' + name + '\\s*$', 'm').test(text)) {
      text += '\n## ' + name + '\n\n';
    }
  });
  if (!/^##\s+已拍板\s*$/m.test(text)) {
    text += '\n## 已拍板\n\n| # | 决定 |\n|---|---|\n| 1 | 待填 |\n';
  } else if (!/\| # \| 决定 \|/.test(text.split(/^##\s+已拍板/m)[1] || '')) {
    text = text.replace(
      /^(##\s+已拍板\s*)$/m,
      '$1\n\n| # | 决定 |\n|---|---|\n| 1 | 待填 |'
    );
  }
  if (!/^##\s+落刀正文/m.test(text)) {
    text += '\n## 落刀正文\n\n';
  }
  /* 2026-11-28 缺口3：活路/逻辑链给空骨架表头，fill-heart 的 renderJobs 会替换成真表。
     只给空表不给假数据——判据要的「改」「必改/禁止岔路」由 fill 按现场事实填，不在这里编造。 */
  if (!/^##\s+活路\s*$/m.test(text)) {
    text += '\n## 活路\n\n';
  }
  if (!/^##\s+逻辑链\s*$/m.test(text)) {
    text += '\n## 逻辑链\n\n';
  }
  return text;
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  /* 夹具用产品刀壳：2026-11-19 闸面刀下线后，造文首这一层已拒它——自检不能拿一份
     本来就该被拒的壳去验下游工序，否则验的是"拒得对不对"而不是"落稿对不对"。 */
  const shell = '写作顺序（提词，不进稿）：\n1. 先空壳\n空壳节：甲、已拍板、乙\n\n对照标准：docs/x.md\n体裁：产品刀\n文档版本：2026-10-14n\n状态：未开刀\n\n## 甲\n\n## 已拍板\n\n## 乙\n表头 | 列\n维修/排障（文档≥2026-10-18n）在本节用排障同一组标签，不另起表\n自审·谁让条件为真：\n';

  /* 2026-11-28 缺口4：多行 title（ask 整段诉求）不得撑爆 H1，状态行须留在文首 30 行内 */
  const multiTitle = '快稿小改：修音频\n原文：\n```\nold\n```\n换成：\n```\nnew\n```';
  const mt = buildSkeleton({ shellText: shell, target: 'docs/wip/_drafts/mt.md', title: multiTitle, ver: '2026-11-28' });
  pass('多行 title 只取首行（状态行不被挤出文首30行）',
    mt.ok && /^# 快稿小改：修音频$/m.test(mt.md)
    && (mt.md.split(/\r?\n/).slice(0, 30).join('\n').match(/^状态：未开刀\s*$/m) || []).length === 1
    && mt.md.indexOf('```') < 0);
  const good = buildSkeleton({ shellText: shell, target: 'docs/wip/_drafts/t.md', title: 'T', ver: '2026-11-16a' });
  /* 甲／已拍板／乙 三节 ＋ 补的 `## 开刀轮红清单` 一节＝4。 */
  pass('骨架落成且节数对', good.ok && good.sectionCount === 4);
  pass('提词不进稿（正文里没有「写作顺序」）', good.ok && good.md.indexOf('写作顺序') < 0);
  pass('节名一字不改（甲、已拍板、乙都在）', good.ok && /^## 甲$/m.test(good.md) && /^## 已拍板$/m.test(good.md) && /^## 乙$/m.test(good.md));
  pass('剥掉填法说明行（不带「文档≥」那句进稿）', good.ok && good.md.indexOf('文档≥') < 0);
  pass('标签行不剥（自审· 那行还在）', good.ok && /^自审·谁让条件为真：$/m.test(good.md));
  pass('补 census 对账节', good.ok && /^## 开刀轮红清单$/m.test(good.md) && /\| 红项原文 \|/.test(good.md));
  /* 2026-11-22 夜：--shell 骨架的落刀正文节带 <!-- tenonrail:fill --> 注释，旧正则只认「## 落刀正文」行，
     漏判成缺节又追加一个空节 → 两个落刀正文节，landing 判零步。反锁：带注释节不再重复插。 */
  const shellWithLand = shell + '\n## 落刀正文 <!-- tenonrail:fill -->\n';
  const landSeed = buildSkeleton({ shellText: shellWithLand, target: 'docs/wip/_drafts/l.md', title: 'L', ver: '2026-11-16a' });
  pass('带 tenonrail:fill 注释的落刀正文节不重复插入', landSeed.ok && (landSeed.md.match(/^##\s+落刀正文/mg) || []).length === 1);
  pass('已拍板带编号框架', good.ok && /\| # \| 决定 \|/.test(good.md) && /\| 1 \| 待填 \|/.test(good.md));
  pass('文首带 H1 与四项元数据', good.ok && /^# T$/m.test(good.md) && /^文档版本：2026-11-16a\s*$/m.test(good.md) && /^体裁：子稿\s*$/m.test(good.md) && /^档：产品刀\s*$/m.test(good.md) && /^通道：日常\s*$/m.test(good.md) && /^写作成稿：未齐\s*$/m.test(good.md));
  pass('文档版本换成 seed 定的那一档', good.ok && good.md.indexOf('2026-10-14n') < 0);
  pass('状态行原样保留（不替人开刀）', good.ok && /^状态：未开刀$/m.test(good.md));
  pass('体裁读自骨架', good.ok && good.genre === '产品刀' && good.kind === '子稿' && good.lane === '日常');
  const zoneSeed = buildSkeleton({ shellText: shell, target: 'docs/a.md', genre: '产品刀', lane: '特区' });
  pass('通道特区可点名', zoneSeed.ok && /^通道：特区\s*$/m.test(zoneSeed.md));
  const fastSeed = buildSkeleton({ shellText: shell, target: 'docs/a.md', genre: '快稿' });
  pass('快稿层与日常通道分开', fastSeed.ok && /^体裁：快稿\s*$/m.test(fastSeed.md) && /^档：产品刀\s*$/m.test(fastSeed.md) && /^通道：日常\s*$/m.test(fastSeed.md) && /^快稿：小改\s*$/m.test(fastSeed.md));
  const trimmed = trimFastSections(fastSeed.md + '\n## 活路\n\n## 逻辑链\n');
  pass('快稿壳留六节＋产品清单＋活路/逻辑链（判据端要这两节，2026-11-28 缺口3）',
    /^## 活路$/m.test(trimmed)
    && /^## 逻辑链$/m.test(trimmed)
    && /^## 现网缺口清单$/m.test(trimmed)
    && /^## 精确实现$/m.test(trimmed)
    && /^## 自测回归$/m.test(trimmed)
    && /^## 回归先扫$/m.test(trimmed)
    && /^## 验收表$/m.test(trimmed)
    && /^## 执行记录$/m.test(trimmed)
    && /^本刀产品文件清单：/m.test(trimmed)
    && /^## 已拍板$/m.test(trimmed)
    && /\| # \| 决定 \|/.test(trimmed)
    && /^## 落刀正文$/m.test(trimmed)
    && /^快稿：小改/m.test(trimmed));

  /* 2026-11-16z：取证件没有「刀」。状态行照旧给闸认，但落稿时就地说清它只是开关。 */
  const evShell = shell.replace('体裁：产品刀', '体裁：取证件');
  const evd = buildSkeleton({ shellText: evShell, target: 'docs/wip/_drafts/e.md', title: 'E' });
  pass('取证件状态行自解释（说清「已开刀」＝可进终局校验，不是去落刀）',
    evd.ok && /^状态：未开刀（取证件：取证结论交齐后/m.test(evd.md) && /不是要去落刀/.test(evd.md));
  pass('自解释不骗闸：全文正则读不成「已开刀」（括号里那个是被引用）',
    evd.ok && !/状态：\s*已开刀/.test(evd.md) && !/^\s*状态[：:]\s*已开刀/m.test(evd.md));
  pass('产品刀的状态行一个字不打扮（只对取证件）', good.ok && !/取证件：取证结论/.test(good.md));

  const noShell = buildSkeleton({ shellText: '只有提词没有骨架\n', target: 'docs/a.md' });
  pass('骨架取不到 ⇒ 退 3 不编', !noShell.ok && seedExitCode(noShell) === 3);
  const outDocs = buildSkeleton({ shellText: shell, target: 'scripts/a.md' });
  pass('只写 docs/ 下', !outDocs.ok && seedExitCode(outDocs) === 2);
  const notMd = buildSkeleton({ shellText: shell, target: 'docs/a.txt' });
  pass('只收 .md', !notMd.ok && seedExitCode(notMd) === 2);
  const mismatch = buildSkeleton({ shellText: shell, target: 'docs/a.md', genre: '取证件' });
  pass('体裁不一致 ⇒ 退 3（不套错凹槽）', !mismatch.ok && seedExitCode(mismatch) === 3);
  const same = buildSkeleton({ shellText: shell, target: 'docs/a.md', genre: '产品刀' });
  pass('体裁一致就放行', same.ok);
  /* 2026-11-19 档下线：造文首这一层也必须拒，不能只靠上游 --seed／--shell。 */
  const legacyShell = shell.replace('体裁：产品刀', '体裁：闸面刀');
  const legacySeed = buildSkeleton({ shellText: legacyShell, target: 'docs/a.md' });
  pass('闸面刀壳被拒（档已下线，不起稿）',
    !legacySeed.ok && seedExitCode(legacySeed) === 3 && /闸面刀 2026-11-19 下线/.test(String(legacySeed.why)));
  const legacyTier = buildSkeleton({ shellText: shell, target: 'docs/a.md', genre: '闸面刀' });
  pass('--genre=闸面刀 也拒（不是只拒壳）', !legacyTier.ok && seedExitCode(legacyTier) === 3);
  const defVer = buildSkeleton({ shellText: shell, target: 'docs/a.md', now: new Date(2026, 10, 16) });
  pass('缺省版本＝当天日期档', defVer.ok && defVer.ver === '2026-11-16a');
  const t = titleOf('docs/wip/_drafts/随便一个名字-2026-11-14.md');
  pass('标题从文件名取', t === '随便一个名字-2026-11-14');

  return { ok: ok, lines: lines };
}

module.exports = {
  splitShell: splitShell,
  metaOf: metaOf,
  defaultVer: defaultVer,
  titleOf: titleOf,
  buildSkeleton: buildSkeleton,
  trimFastSections: trimFastSections,
  seedExitCode: seedExitCode,
  selfCheck: selfCheck,
};

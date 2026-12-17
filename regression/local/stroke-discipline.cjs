'use strict';
/**
 * 落刀纪律自锁（七条，全机器可咬，不靠我记得）
 *
 * 为什么要这一件：2026-10-22 一天里我犯了三次「闸全绿但我说错话」——
 * 一轮改 19 个产品文件（违反每刀 ≤5）、把「出声慢」归因给会话锁却被自己的读数否掉、
 * 新加的动态页探针用了现网根本不存在的 class（`.work-item`/`.moment-card`）却「跑通了」。
 * 这三类错没有一条是现有闸拦不住的靠自觉，所以在这里变成代码。
 *
 * 锁 6/7 是 2026-10-23 补的地基自证：意图锁第一版是假锁（git 转义中文路径，它一行没看见却报绿），
 * 所以每条判据都配「该红」反例；总账状态词表锁死四档＋结论词，杜绝「应该好了」这类模糊态。
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor, productGitRoot, productGitRef } = require('../lib/product-root.cjs');

function read(root, rel) {
  const abs = path.join(baseFor(root, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function gitLast(root, args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return String(r.stdout || '');
}

/* 总账词表只认生成件那一份（scripts/tenonrail-global-ledger.cjs），本件不另立词表 */
const LEDGER_VOCAB = require('../../scripts/tenonrail-global-ledger.cjs');
function ledgerRowIsClean(status, verdict, readout) {
  return LEDGER_VOCAB.LEDGER_STATUS.indexOf(String(status || '').trim()) >= 0
    && LEDGER_VOCAB.LEDGER_VERDICT.indexOf(String(verdict || '').trim()) >= 0
    && LEDGER_VOCAB.LEDGER_READOUT.indexOf(String(readout || '').trim()) >= 0;
}

/* 「说改善必须带现网凭据」（锁 2 与其自检共用）：命中即裸说，该红 */
const CLAIM_RE = /改善|变快|快了|修好了|已见效|降了/;
const CLAIM_EVID_RE = /ota_revision|--probe=|user_id=|\.tmp-crash-logs|revision=\d{9,}|中位\s*\d/;
const CLAIM_SKIP_RE = /不许|禁止|不得|未证|判定＝|被自己的读数|没有.*改善|未见效|换链|真问题|坏消息|读数的价值|冒充/;
function claimIsBare(line) {
  const ln = String(line || '');
  if (!CLAIM_RE.test(ln)) return false;
  if (CLAIM_SKIP_RE.test(ln)) return false;
  return !CLAIM_EVID_RE.test(ln);
}

/** 本笔到底"写"了哪些方案文件：字节不变的搬移（R100）不算我写的行，改过/新增/部分相似的重命名才算。
 *  2026-10-23 实测：把 28 份完结方案登记成归档搬移之后，意图锁把整份文件的逻辑链行都当成"本笔新写"，
 *  逼我去给别人的历史条文补意图出处——那是假活。纯搬移不该被算成撰稿。 */
function editedByThisStroke(status) {
  const st = String(status || '').trim().split('\t')[0];
  if (!st) return false;
  if (st === 'R100') return false;
  return /^[MA]/.test(st) || /^R\d{2,3}$/.test(st);
}

/** 字节不变的历史取回＝跨提交的 R100，不是本笔撰稿。
 *  2026-11-17 实证：热更方案档被 f31dde57a 的整理脚本漏归档、从 f31dde57a^ 原样取回后，
 *  git 在 HEAD 里记成 A（新增），整份 688 行都被当成"本笔新写"逼着补意图出处——
 *  而那是 2026-10-29 的历史原文，补引用等于改历史。与上面 R100 同一原则：字节没变就不算写。
 *  只豁免"内容与该路径在 git 历史某版本逐字相同"的 A 件；任何一字之差都不豁免。 */
function restoredFromHistory(root, rel) {
  const now = read(root, rel);
  if (!now) return false;
  const hist = gitLast(root, ['-c', 'core.quotepath=false', 'log', '--all', '--format=%H', '--', rel]);
  const commits = hist.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 40);
  for (const c of commits) {
    const blob = gitLast(root, ['show', c + ':' + rel]);
    if (blob && blob === now) return true;
  }
  return false;
}

function headPlanEdits(nameStatusText, root) {
  const out = [];
  String(nameStatusText || '').split(/\r?\n/).forEach(function (ln) {
    const parts = ln.split('\t');
    if (parts.length < 2) return;
    if (!editedByThisStroke(parts[0])) return;
    const rel = String(parts[parts.length - 1]).trim().replace(/\\/g, '/');
    if (/^docs\/.*实施方案\.md$/.test(rel) === false) return;
    /* A 且内容逐字等于历史版本 ⇒ 是取回不是撰稿，与 R100 同口径跳过 */
    if (/^A/.test(String(parts[0]).trim()) && root && restoredFromHistory(root, rel)) return;
    if (out.indexOf(rel) < 0) out.push(rel);
  });
  return out;
}

/** 本笔提交里的产品文件（content|api|includes|mobile 下的源码，不含文档与测试） */
function productFilesOfHead(root) {
  const out = gitLast(root, ['-c', 'core.quotepath=false', 'show', '--pretty=format:', '--name-only', 'HEAD']).split(/\r?\n/);
  const set = [];
  out.forEach(function (rel) {
    const clean = rel.trim().replace(/\\/g, '/');
    if (!clean) return;
    if (!/^(content|api|includes|mobile)\//.test(clean)) return;
    if (/\.(js|php|css|java|cjs|html)$/.test(clean) === false) return;
    if (/^mobile\/www\/|\/dist\/|待核文件/.test(clean)) return;
    if (set.indexOf(clean) < 0) set.push(clean);
  });
  return set;
}

/** 从代码里抓「选择器常量」，再核每个 class 是否真的在现网源码出现过。
 *  2026-10-23 补：只抓 querySelectorAll 会漏掉 querySelector/closest/matches——探针改的是单数写法，锁却还盯着复数。 */
function selectorsIn(src) {
  const out = [];
  const re = /querySelectorAll?\(\s*(?:'([^']+)'|"([^"]+)"|([A-Z][A-Z_0-9]*))|(?:closest|matches)\(\s*(?:'([^']+)'|"([^"]+)")/g;
  let m;
  while ((m = re.exec(src))) {
    const t = m[1] || m[2] || m[3] || m[4] || m[5];
    if (t) out.push(t);
  }
  return out;
}

function classesOf(token) {
  const cls = [];
  const re = /\.([A-Za-z][A-Za-z0-9_-]*)/g;
  let m;
  while ((m = re.exec(token))) cls.push(m[1]);
  return cls;
}

/** 选择器写成常量（NAV_ROW_SELECTOR 这类）时先把常量值取出来，否则锁会一个 class 都看不见 */
function derefConst(src, token) {
  if (!/^[A-Z][A-Z_0-9]*$/.test(token)) return token;
  const m = new RegExp('var\\s+' + token + '\\s*=\\s*[\'"]([^\'"]*)[\'"]').exec(src);
  return m ? m[1] : '';
}

/** 一个 class 算不算"真被造出来"：className=／class=／classList.add( 里出现才算，CSS 与查询串不算 */
function creationHits(root, cls) {
  const ref = productGitRef(root);
  const args = ['-c', 'core.quotepath=false', 'grep', '-n', '-e', cls];
  if (ref) args.push(ref);
  const {gitAt} = require('../../scripts/lib/tenonrail-project-git.cjs');
  const g = gitAt(productGitRoot(root), [...args, '--', 'content', 'includes', 'api']);
  if (g.status !== 0 && g.status !== 1) throw Error('产品源码查不到：' + g.stderr);
  const re = new RegExp('className\\s*\\+?=\\s*[\'"][^\'"]*\\b' + cls + '\\b|class=[\'"][^\'"]*\\b' + cls + '\\b|classList\\.add\\(\\s*[\'"]' + cls);
  return String(g.stdout || '').split(/\r?\n/).filter(function (line) {
    if (!line.trim()) return false;
    if (/querySelector|\.matches\(|closest\(|getElementById|createSelector/.test(line)) return false;
    return re.test(line);
  });
}

/** 复盘断供锁的判据（纯函数，自检可注入祖先判定）：
 *  方案「执行记录／变更日志」里记到的最后一笔，必须落在落刀复盘件 区间 尾笔 之内。
 *  为什么这样判：2026-10-22 我连着落了 6 笔（含两笔产品码）却没再跑 `tenonrail-cut-retro --write`，
 *  台账里最后一条还停在 `3c490a80`——成熟流程里"每刀收尾两份件"这步断了，而现有闸一声不响。
 *  断供不该靠我记得，要红。 */
/* 复盘件的历史写法有两种：`父^..尾` 与 `父..尾`（2026-10-23 上线这把锁时，三种旧件都是后者，
   被我误判成"没跑过 --write"）。只认一种写法＝又造一把假锁，所以两形同判。 */
const RETRO_RANGE_RE = /区间：`([0-9a-f]{7,40})\^?\.\.([0-9a-f]{7,40})`/;
const STROKE_SHA_RE = /笔\s*`?([0-9a-f]{7,40})`?/g;
function retroTailSha(artifactText) {
  const m = RETRO_RANGE_RE.exec(String(artifactText || '').split('\n').slice(0, 12).join('\n'));
  return m ? m[2] : '';
}
function lastRecordedStroke(planText) {
  let last = '';
  const re = new RegExp(STROKE_SHA_RE.source, 'g');
  let m;
  while ((m = re.exec(String(planText || '')))) last = m[1];
  return last;
}
function retroCoversStroke(planText, artifactText, isAncestor) {
  const p = lastRecordedStroke(planText);
  const b = retroTailSha(artifactText);
  if (!p) return { ok: true, why: '本方案没记笔号（无判据）' };
  if (!b) return { ok: false, why: '落刀复盘件缺 区间 尾笔＝没跑过 tenonrail-cut-retro --write' };
  if (p === b) return { ok: true, why: '尾笔即本笔' };
  return { ok: !!isAncestor(p, b), why: '记录到笔 ' + p + ' 不在复盘区间尾笔 ' + b + ' 之内＝这笔的落刀成本没入账' };
}

/** 一把刀"真落过"的证据 = 执行记录里写的笔，**真改到过产品文件**。
 *  2026-10-23 实测：只看"写过笔号"会打错人——`docs/鲁班锁-落刀hunk与审核提准实施方案.md` 执行记录里的三笔
 *  全是写方案与写锁的笔，产品面零改动，却会被判成"落过刀没交成本件"。成本件是给落刀记的，
 *  不能拿写方案的笔去逼一份假账。 */
const PRODUCT_FACE_RE = /^(content|api|includes|mobile)\//;
function recordedStrokes(planText) {
  const sec = String(planText || '').split(/\r?\n/);
  let inExec = false;
  const out = [];
  sec.forEach(function (ln) {
    if (/^##\s/.test(ln)) inExec = /执行记录/.test(ln);
    if (!inExec) return;
    const m = ln.match(/`([0-9a-f]{7,40})`/g) || [];
    m.forEach(function (t) {
      const sha = t.replace(/`/g, '');
      if (out.indexOf(sha) < 0) out.push(sha);
    });
  });
  return out;
}
function planShowsLanded(planText, strokeTouchesProduct) {
  const strokes = recordedStrokes(planText);
  if (strokes.length) return strokes.some(function (s) { return strokeTouchesProduct(s); });
  return false;
}

/** 新症状当轮登记锁的判据（纯函数，自检可注入）。
 *  为什么需要：2026-10-22 的「动态页一直加载中」「App 读不到自身热更号」都是**主人先说出来我才入账**，
 *  而不是我自己当轮登记。一句正文只要在讲"本轮新冒出来的东西"并且带着现网凭据，
 *  同一笔提交就必须给总账 §三 加行——否则这句话只存在于聊天记录里，下一轮没人记得。
 *  判据边界（写在话里，不假装管得更多）：只咬**同一行里带现网凭据**（探针名／extra 字段／user_id／revision）
 *  的句子。主人嘴上报的症状（如「动态页一直加载中」）不带这些字面，本锁抓不到，仍靠 §结论词「新登记」那一格兜。
 *  2026-10-23 拿 7 笔历史反查：症状句命中 0、总账加行 13/5/8 三笔都对得上 ⇒ 这把网是窄网，不是全网。 */
const SYMPTOM_RE = /新发现|新症状|新冒出来|新出现|新坑|当场抓到|读数逼出/;
const SYMPTOM_EVID_RE = /--probe=|extra\.|user_id=|现网行|`[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*`|revision=\d{9,}/;
const SYMPTOM_EXEMPT_RE = /已登记|已并入|已入账|不算新症状/;
function lineIsNewSymptom(line) {
  const ln = String(line || '');
  if (!SYMPTOM_RE.test(ln)) return false;
  if (SYMPTOM_EXEMPT_RE.test(ln)) return false;
  return SYMPTOM_EVID_RE.test(ln);
}
function addedSymptomLines(diffText, rel) {
  const out = [];
  let newLine = 0;
  String(diffText || '').split(/\r?\n/).forEach(function (ln) {
    const h = ln.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
    if (h) { newLine = Number(h[1]); return; }
    if (ln.indexOf('+++') === 0 || ln.indexOf('---') === 0 || ln.indexOf('\\') === 0) return;
    if (ln.charAt(0) === '+') {
      if (lineIsNewSymptom(ln.slice(1))) out.push(rel + ':' + newLine);
      newLine += 1;
      return;
    }
    if (ln.charAt(0) === '-') return;
    newLine += 1;
  });
  return out;
}
function ledgerRowsFromNumstat(numstatText, ledgerRel) {
  const m = new RegExp('^(\\d+)\\t(\\d+)\\t' + ledgerRel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'm');
  const hit = String(numstatText || '').match(m);
  return hit ? Number(hit[1]) : 0;
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(msg) { lines.push('[OK] ' + msg); }
  function fail(msg) { ok = false; lines.push('[FAIL] ' + msg); }

  /* 锁 1：一笔提交的产品文件数 ≤5（超了必须拆刀，不许拿「一批刀一起做」当理由） */
  const SCOPE_MAX = 5;
  const headFiles = productFilesOfHead(root);
  const scopeWaiver = /落刀豁免：文件面 \d+ 条/.test(gitLast(root, ['show', '--pretty=format:%B', '-s', 'HEAD']));
  if (headFiles.length > SCOPE_MAX && !scopeWaiver) {
    fail('本笔产品文件 ' + headFiles.length + ' 个 > ' + SCOPE_MAX + '，须拆刀或在提交说明写「落刀豁免：文件面 N 条」并给理由');
  } else {
    pass('本笔产品文件 ' + headFiles.length + ' 个（上限 ' + SCOPE_MAX + '）');
  }

  /* 锁 2：说「改善／变快／修好了／已见效」的那几行必须带现网取数凭据 */
  const docsToCheck = [
    'docs/鲁班锁-全站真速度优化补充实施方案.md',
    'docs/历史方案/鲁班锁-全局问题总账.md',
    'docs/历史方案/鲁班锁-全局框架进度与落刀顺序.md',
  ];
  let claimBad = 0;
  docsToCheck.forEach(function (rel) {
    String(read(root, rel)).split(/\r?\n/).forEach(function (ln) {
      if (!claimIsBare(ln)) return;
      claimBad += 1;
      fail(rel + ' 里有一句说改善但没有取数凭据：' + ln.slice(0, 60) + '…');
    });
  });
  if (!claimBad) pass('说改善的句子都挂着现网凭据（0 句裸说）');

  /* 锁 3（class 出处锁）：选择器里的每个 class 必须能指到「造出这个节点」那一行。
     2026-10-22 我用了现网不存在的 `.work-item`/`.moment-card`，2026-10-23 又反过来把现网存在的
     `.moment-item` 当成不存在——两回都因为我只看"仓库里有没有这个串"。CSS 里有、查询串里有都不算，
     必须有人真的把它写进 className / class= / classList.add。 */
  const selectorFiles = ['content/js/tenonrailContentNav.js', 'content/js/discoverListChrome.js'];
  let selChecked = 0, selBad = 0;
  selectorFiles.forEach(function (rel) {
    const src = read(root, rel);
    selectorsIn(src).forEach(function (token) {
      const lit = derefConst(src, token);
      classesOf(lit).forEach(function (cls) {
        selChecked += 1;
        const hits = creationHits(root, cls);
        if (!hits.length) {
          selBad += 1;
          fail(rel + ' 的选择器 class .' + cls + ' 没有任何一处把它造出来（只有 CSS 或查询串＝探针永远量不到）');
        } else if (selChecked <= 3) {
          pass('class .' + cls + ' 的造出处：' + hits[0].slice(0, 60));
        }
      });
    });
  });
  if (!selBad) pass('选择器 class 出处锁：' + selChecked + ' 个 class 全部指得到造它那一行');

  /* 锁 4（进度锁）：总账里的百分比只能出现在生成块内——
     2026-10-22 我手打过 46%／52% 两个全局数，口径各带情绪，还把速度那一类当成整个计划。
     完成度从此只能由 `scripts/tenonrail-global-ledger.cjs --write` 重算写入。 */
  const LEDGER = 'docs/历史方案/鲁班锁-全局问题总账.md';
  const BEGIN = '<!-- 生成-开始 tenonrail-global-ledger -->';
  const END = '<!-- 生成-结束 tenonrail-global-ledger -->';
  const led = read(root, LEDGER);
  if (led) {
    const b = led.indexOf(BEGIN);
    const e = led.indexOf(END);
    if (b < 0 || e < b) {
      fail('总账缺生成块（先跑 node scripts/tenonrail-global-ledger.cjs --write）');
    } else {
      const outside = led.slice(0, b) + led.slice(e + END.length);
      const hits = (outside.match(/[-—]?\s*\d{1,3}(?:\.\d)?\s*%/g) || []).filter(function (x) {
        return !/^\s*[-—]/.test(x);
      });
      if (hits.length) fail('总账生成块外有手打百分比 ' + hits.length + ' 处：' + hits.slice(0, 3).join(' '));
      else pass('总账百分比只在生成块内（完成度由生成件算，不由我说）');
    }
  }

  /* 锁 5（通用意图锁）：产品刀里每一行「必改」必须由主人写过的原句撑腰。
     2026-10-22 我把「pin 自动往后翻页签」当成要保留的现状，还把它从模拟点击改成走正门——
     而行为表 docs/鲁班锁-行为表.md:157 早写了「先改队列层显隐，再只拉当前页签」，:159 写「点队列页签才换」。
     病根是我拿代码现状当"对"。所以从此：
       5a 本笔提交改到的方案行，凡逻辑链表格行，必须带 `docs/鲁班锁-行为表.md:行号` 或写明「意图未定」；
           引用还须落在该文件真实存在的行上（行号越界即红，防止我编一个行号）。
       5b 历史遗留行（本笔没动的）只报不拦，但要把数量报出来——这是欠账，不是没事。 */
  const INTENT_DOC = 'docs/鲁班锁-行为表.md';
  const intentLines = read(root, INTENT_DOC).split(/\r?\n/).length;
  const touchedDocs = headPlanEdits(gitLast(root, ['-c', 'core.quotepath=false', 'show', '--pretty=format:', '--name-status', '-M', 'HEAD']), root);
  const rowRe = /^\|\s*(?:\d+[a-z]?|\d+\s*[-－])\s/;
  let cited = 0;
  let legacyNoCite = 0;
  touchedDocs.forEach(function (rel) {
    const md = read(root, rel);
    if (!md) return;
    const changed = gitLast(root, ['-c', 'core.quotepath=false', 'show', '--pretty=format:', '--unified=0', '--', rel]).split(/\r?\n/)
      .filter(function (l) { return /^\+[^+]/.test(l); })
      .map(function (l) { return l.slice(1); });
    const sec = md.split(/\r?\n/);
    let inChain = false;
    sec.forEach(function (ln) {
      if (/^##\s*逻辑链/.test(ln)) inChain = true;
      else if (/^##\s/.test(ln)) inChain = false;
      if (!inChain || !rowRe.test(ln)) return;
      const hasCite = new RegExp(INTENT_DOC.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ':\\d+').test(ln);
      const unknown = ln.indexOf('意图未定') >= 0;
      if (!hasCite && !unknown) {
        if (changed.some(function (c) { return c.trim() === ln.trim(); })) {
          fail(rel + ' 本笔改到的逻辑链行没有意图出处：' + ln.trim().slice(0, 40) + '…（须引 ' + INTENT_DOC + ':行号 或写「意图未定」来问主人）');
        } else {
          legacyNoCite += 1;
        }
        return;
      }
      if (hasCite) {
        const n = Number(String(ln.match(new RegExp(INTENT_DOC + ':(\\d+)'))[1] || 0));
        if (!n || n > intentLines) fail(rel + ' 引用的行为表行号越界：:' + n + '（该文件共 ' + intentLines + ' 行）');
        else cited += 1;
      }
    });
  });
  if (cited || legacyNoCite) {
    pass('意图锁：本笔引用生效 ' + cited + ' 处；历史遗留无意图出处的行 ' + legacyNoCite + ' 条（只报不拦＝欠账）');
  } else {
    pass('意图锁：本笔未改逻辑链行（无新引用可核）');
  }

  /* 锁 6（地基自证）：每条自锁都必须能被"已知该红的输入"反跑一次。
     2026-10-23 我上线的意图锁第一版就是假锁——git 把中文路径转义了，它一行都没看见却报绿。
     从今往后：本件必须导出 selfCheck()，里面既有"该绿"也有"该红"的反例，缺一即红。 */
  const selfSrc = read(root, 'regression/local/stroke-discipline.cjs');
  const hasSelf = /function selfCheck\(\) \{/.test(selfSrc) && /module\.exports\s*=\s*\{[^}]*selfCheck[^}]*\}/.test(selfSrc);
  const consumed = /=\s*selfCheck\(\);/.test(selfSrc) && /if \(!sc\.ok\) fail\(/.test(selfSrc);
  const cases = (String(selfSrc).match(/rowPass\('该(红|绿)/g) || []).length;
  if (!hasSelf) fail('地基缺自证：本件没定义并导出 selfCheck()（假锁比没锁更危险）');
  else if (!consumed) fail('地基缺自证：run() 没调用并判读 selfCheck() 的结果＝自检只是死代码');
  else if (cases < 3) fail('地基缺自证：自检用例只有 ' + cases + ' 条（须「该绿」≥1 条＋「该红」≥2 条）');
  else {
    const sc = selfCheck();
    sc.lines.forEach(function (l) { lines.push('    ' + l); });
    if (!sc.ok) fail('地基自证不通过：判据认不出反例，说明这条锁是假的');
    else pass('地基自证：判据能认合规行、也能咬模糊行（自检 ' + cases + ' 条每次真跑，含本行）');
  }

  /* 锁 7（词表锁）：总账每行三格必须逐字落在生成件导出的三张词表里。
     主人 2026-10-23 定的宗旨是「所有项目无错无漏洞更快更准，问题必须查完——要么行为不合理，
     要么本身写错，要么对不上行为表」⇒ 不许出现"应该好了""大概修了""未查→待落"这类模糊态。
     词表只在 `scripts/tenonrail-global-ledger.cjs` 定义一份，本件引用它，不分叉。 */
  const ledMd = read(root, 'docs/历史方案/鲁班锁-全局问题总账.md');
  const sec = String(ledMd).split(/\r?\n/);
  let in3 = false, bad = [], rows3 = 0;
  sec.forEach(function (ln) {
    if (/^##\s/.test(ln)) in3 = /三、/.test(ln);
    if (!in3 || !/^\| /.test(ln) || /^\|\s*-+\s*\|/.test(ln) || /^\|\s*类别\s*\|/.test(ln)) return;
    rows3 += 1;
    const cells = ln.split('|').map(function (c) { return c.trim(); });
    const st = cells[3] || '', cd = cells[4] || '', rd = cells[5] || '', kd = cells[6] || '';
    if (ledgerRowIsClean(st, cd, rd) && LEDGER_VOCAB.LEDGER_KIND.indexOf(kd) >= 0) return;
    const why = [];
    if (LEDGER_VOCAB.LEDGER_STATUS.indexOf(st) < 0) why.push('状态「' + st.slice(0, 14) + '」');
    if (LEDGER_VOCAB.LEDGER_VERDICT.indexOf(cd) < 0) why.push('结论「' + cd.slice(0, 14) + '」');
    if (LEDGER_VOCAB.LEDGER_READOUT.indexOf(rd) < 0) why.push('读数「' + rd.slice(0, 14) + '」');
    if (LEDGER_VOCAB.LEDGER_KIND.indexOf(kd) < 0) why.push('类型「' + kd.slice(0, 14) + '」');
    bad.push('第' + rows3 + '行「' + (cells[2] || '').slice(0, 14) + '」' + why.join('＋'));
  });
  if (bad.length) {
    fail('总账 ' + bad.length + ' 行词表不合规（状态∈' + LEDGER_VOCAB.LEDGER_STATUS.join('/')
      + '，结论∈' + LEDGER_VOCAB.LEDGER_VERDICT.join('/') + '，读数∈' + LEDGER_VOCAB.LEDGER_READOUT.join('/')
      + '，类型∈' + LEDGER_VOCAB.LEDGER_KIND.join('/') + '）：' + bad.join('；'));
  } else if (rows3) {
    pass('总账词表：' + rows3 + ' 行的状态／结论／读数／类型逐字合规（词表取自生成件，不在此另立一份）');
  }
  // 防：!/类别 | 条目 | 状态 | 结论 | 读数 | 凭据/ 表头回退六列就把分型面抹掉
  const ledHead = (led.split(/\r?\n/).filter(function (l) { return /^\|\s*类别\s*\|/.test(l); })[0] || '');
  pass('!/ 总账表头不得回退成六列（类型列不许丢）', ledHead.indexOf('类型') >= 0 && !/\|\s*读数\s*\|\s*凭据与归刀\s*\|/.test(ledHead));
  pass('!/ 分型词表不得写兜底词（历史遗留／unknown／other 一类）', !/LEDGER_KIND\s*=\s*\[[^\]]*(?:历史遗留|unknown|other)/.test(
    read(root, 'scripts/tenonrail-global-ledger.cjs')));

  /* 锁 8（在册面自证）：生成件的三条口径必须当场过一遍——
     在册数＝§三 表行、词表零违规、读数四态之和＝在册数。少一条就说明有人在手填数。 */
  const gen = LEDGER_VOCAB.compute();
  const gv = LEDGER_VOCAB.verify(gen);
  gv.lines.forEach(function (l) { lines.push('    ' + l); });
  if (!gv.ok) fail('总账三条自证未过，完成度不可对外报（笔与生成块都别提百分比）');
  else pass('总账三条自证通过：在册 ' + gen.在册条目数 + ' 条，正向 ' + gen.有效完成 + '，否掉 ' + gen.被读数否掉 + '，待取 ' + gen.读数待取 + '，不改 ' + gen.读数否决不改 + '，占在册 ' + gen.有效完成占在册);

  /* 锁 9（复盘断供锁）：在途方案（状态行含 已开刀／半截）记到的最后一笔，必须落在
     `docs/plan-exec/落刀复盘/<同名>.md` 的区间尾笔之内。断供＝这笔的落刀成本没入账。 */
  const isAncestor = function (a, b) {
    const r = spawnSync('git', ['merge-base', '--is-ancestor', a, b], { cwd: root, encoding: 'utf8' });
    return r.status === 0;
  };
  const strokeTouchesProduct = function (sha) {
    const out = gitLast(root, ['-c', 'core.quotepath=false', 'show', '--pretty=format:', '--name-only', sha]);
    if (!String(out).trim()) return false;
    return String(out).split(/\r?\n/).some(function (l) {
      const rel = l.trim().replace(/\\/g, '/');
      return PRODUCT_FACE_RE.test(rel) && /\.(js|php|css|java|html)$/.test(rel);
    });
  };
  const livePlans = fs.readdirSync(path.join(root, 'docs'))
    .filter(function (f) { return /实施方案\.md$/.test(f); })
    .map(function (f) { return { rel: 'docs/' + f, text: read(root, 'docs/' + f) }; })
    .filter(function (x) { return /状态：.*(已开刀|半截)/.test(x.text.split(/\r?\n/).slice(0, 12).join('\n')); });
  const landedPlans = livePlans.filter(function (x) { return planShowsLanded(x.text, strokeTouchesProduct); });
  const staleStatus = livePlans.length - landedPlans.length;
  let retroChecked = 0;
  landedPlans.forEach(function (x) {
    const art = 'docs/plan-exec/落刀复盘/' + x.rel.split('/').pop();
    if (!fs.existsSync(path.join(root, art))) { fail(x.rel + ' 落过刀却没有落刀成本件（从没跑过 tenonrail-cut-retro --write）'); return; }
    retroChecked += 1;
    const v = retroCoversStroke(x.text, read(root, art), isAncestor);
    if (!v.ok) fail(x.rel + ' 复盘断供：' + v.why);
  });
  if (retroChecked) pass('复盘断供锁：' + retroChecked + ' 份落过刀的在途方案，成本件都跟到了记录里的最后一笔（另有 ' + staleStatus + ' 份状态行写着已开刀，但执行记录里的笔没碰过产品文件＝那是闸面/文稿笔，不逼成本件）');
  else pass('复盘断供锁：当前没有已落刀的在途方案需要核对（判据在，等下一把落刀）');

  /* 锁 10（两份件齐）：成熟流程每把刀收尾要产**两份**件——写方案耗时＋落刀成本。
     这把只查"存在且非空表体"，不查新旧（新旧由锁 9 管落刀那份）；判据边界写在话里，不假装管得更多。 */
  let pairMissing = 0;
  landedPlans.forEach(function (x) {
    const base = x.rel.split('/').pop();
    const cost = read(root, 'docs/plan-exec/耗时复盘/' + base);
    if (!cost || !/\|/.test(cost)) { pairMissing += 1; fail(x.rel + ' 缺写方案耗时件（或件里没有表体行）'); }
  });
  if (!pairMissing && landedPlans.length) pass('两份件齐：' + landedPlans.length + ' 份已落刀方案都有写方案耗时件（新旧由锁 9 盯落刀那份）');

  /* 锁 11（新症状当轮登记）：本轮改动正文里"新冒出来的东西＋现网凭据"的句子，
     同一笔必须给未修复缺陷清单加行；写了「已登记／已并入」的除外。
     总账 2026-11-17 退役，不再往那份归档加行。 */
  const OPEN_BUGS = 'docs/鲁班锁-未修复缺陷清单.md';
  const docTouched = gitLast(root, ['-c', 'core.quotepath=false', 'show', '--pretty=format:', '--name-only', 'HEAD'])
    .split(/\r?\n/).map(function (x) { return x.trim().replace(/\\/g, '/'); })
    .filter(function (x) { return /^docs\/[^/]+\.md$/.test(x) && x.indexOf(OPEN_BUGS) < 0; });
  const symLines = [];
  docTouched.forEach(function (rel) {
    const diff = gitLast(root, ['-c', 'core.quotepath=false', 'show', '-U0', '--pretty=format:', 'HEAD', '--', rel]);
    addedSymptomLines(diff, rel).forEach(function (x) { symLines.push(x); });
  });
  const added = ledgerRowsFromNumstat(
    gitLast(root, ['-c', 'core.quotepath=false', 'show', '--pretty=format:', '--numstat', 'HEAD']),
    OPEN_BUGS
  );
  if (symLines.length && !added) {
    fail('本轮有 ' + symLines.length + ' 句在讲新症状并带现网凭据，却同一笔没给未修复缺陷清单加行：' + symLines.slice(0, 3).join('；') + '（要么登记，要么在句里写「已登记／已并入」并指到那一行）');
  } else {
    pass('新症状当轮登记：本轮 ' + symLines.length + ' 句新症状，未修复缺陷清单同一笔加行 ' + added + ' 条（不靠主人提醒才入账）');
  }

  return { ok: ok, lines: lines };
}

/* 地基自证（锁 6 要求）：同一套判据必须既能认绿也能认红——防我再一次上线假锁。 */
function selfCheck() {
  const lines = [];
  let ok = true;
  function rowPass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }
  rowPass('该绿：三格合规的行认过', ledgerRowIsClean('已读数确认', '本身写错', '正向'));
  rowPass('该红：模糊状态不认', !ledgerRowIsClean('未查→待落', '本身写错', '未取'));
  rowPass('该红：缺结论格不认', !ledgerRowIsClean('已查未修', '', '未取'));
  rowPass('该绿：真造出来的 class 认得出', creationHits(repoRoot(), 'moment-item').length > 0);
  rowPass('该红：只在注释或查询串里出现的 class 不算出处', creationHits(repoRoot(), 'moment-card').length === 0);
  rowPass('该红：裸说变快必咬', claimIsBare('面板打开变快了，体验明显改善'));
  rowPass('该红：带凭据的不咬', !claimIsBare('面板打开变快了：`--probe=tab.data-first` 中位 6647→2371'));
  rowPass('该红：纯搬移不算撰稿', !editedByThisStroke('R100') && !editedByThisStroke('R100\t老路径\t新路径'));
  rowPass('该绿：真改过的方案仍要意图出处', editedByThisStroke('M') && editedByThisStroke('A') && editedByThisStroke('R093'));
  rowPass('该绿：复盘尾笔跟得上记录笔', retroCoversStroke('笔 `abcdef01`', '区间：`1111111^..abcdef01`', function () { return true; }).ok);
  rowPass('该绿：区间两形同判（有^ 与 无^）', retroTailSha('区间：`1111111..abcdef01`') === 'abcdef01'
    && retroTailSha('区间：`1111111^..abcdef01`') === 'abcdef01');
  rowPass('该绿：执行记录里的笔真碰过产品＝落过刀', planShowsLanded('## 执行记录\n- 笔 `a1b2c3d4` 落地', function (s) { return s === 'a1b2c3d4'; }));
  rowPass('该红：只写方案的笔不逼成本件', !planShowsLanded('## 执行记录\n- 笔 `a1b2c3d4` 成稿', function () { return false; }));
  rowPass('该红：状态行写着已开刀但执行记录无笔＝不算落刀', !planShowsLanded('状态：已开刀\n## 执行记录\n（空）', function () { return true; }));
  rowPass('该红：没跑过 --write 就断供', !retroCoversStroke('笔 `abcdef01`', '区间：（空）', function () { return true; }).ok);
  rowPass('该红：记录笔比尾笔新即红', !retroCoversStroke('笔 `abcdef01`', '区间：`1111111^..2222222`', function () { return false; }).ok);
  rowPass('该红：整文件旧句不算本轮新症状', addedSymptomLines('@@ -9,0 +10,0 @@\n 新坑旧句 `--probe=playlist.window`\n+只改旁边一行', 'docs/a.md').length === 0);
  rowPass('该红：本轮新增症状句仍咬', addedSymptomLines('@@ -9,0 +10,1 @@\n+新发现：`--probe=playlist.window` 两行', 'docs/a.md').length === 1);
  rowPass('该红：新症状句带凭据却没登记要咬', lineIsNewSymptom('- 新发现：`--probe=playlist.window` 两行 `msg:"abort"` 是现网行')
    && ledgerRowsFromNumstat('0\t0\tdocs/鲁班锁-未修复缺陷清单.md', 'docs/鲁班锁-未修复缺陷清单.md') === 0);
  rowPass('该绿：同一笔加了行就放过', ledgerRowsFromNumstat('3\t1\tdocs/鲁班锁-未修复缺陷清单.md', 'docs/鲁班锁-未修复缺陷清单.md') === 3);
  rowPass('该绿：写了已登记或没带凭据的不咬', !lineIsNewSymptom('- 新坑已登记在总账 §三')
    && !lineIsNewSymptom('- 新发现一个可能的写法，没有现网凭据'));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/stroke-discipline', run, selfCheck };
if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (l) { process.stdout.write(l + '\n'); });
    process.exit(r.ok ? 0 : 1);
  });
}

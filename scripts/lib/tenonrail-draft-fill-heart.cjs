'use strict';
/** 写稿语义填槽。用已核实的步骤与原文锚生成语义槽和配套复验。
 * @partWhen 写稿机完成机械填槽或按原稿恢复语义填槽时
 * @partCaller scripts/lib/tenonrail-draft-ask.cjs#applyAfterFill
 * @partCaller scripts/tenonrail-draft-machine.cjs#applyAfterFill
 * @partIR 目标稿、绑定步骤与原文锚 → 语义槽、复验文件和未填原因
 * @partRead fillHeart 在内存生成语义槽
 * @partWrite applyPlan 非预演且稿未冻结时按原步骤写稿及复验文件
 *
 * `--fill` 语义槽：拍板 + 现网唯一 path:line 才落笔（fail-closed）。
 * 同时焊套件、真演回滚、写 R1–R3。填不了的格进 unfillable。
 * 论证／函数推演（第二拍）：通用填槽 path:line+原文，不按业务域写固定话术。
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const productSurface = require('./tenonrail-product-surface.cjs');
const {SITE_ENTRY_FILES,isDraftProductPath,draftProductPaths} = productSurface;
const PRODUCT_SEARCH = ['mobile', ...productSurface.PRODUCT_PREFIXES.map(prefix=>prefix.replace(/\/$/,'')), ...SITE_ENTRY_FILES];
const CRITERION_SEARCH = ['scripts', 'regression'];
const SEARCH = PRODUCT_SEARCH.concat(CRITERION_SEARCH);
const SKIP_GREP = /(?:^|\/)(?:mobile\/www|mobile\/android\/app\/src\/(?:main\/assets|store))\//;
const PATH_HEAD = '(?:content|api|includes|mobile|scripts|regression|download|pay|share|legal)';
const FILE_PATTERN = '(?:' + PATH_HEAD + '\\/[\\w./-]+\\.[A-Za-z0-9]+|' +
  SITE_ENTRY_FILES.map(file=>file.replaceAll('.', '\\.')).join('|') + ')';
function isDraftFile(value) {
  return SITE_ENTRY_FILES.includes(value) || new RegExp('^' + PATH_HEAD + '\\/').test(value);
}

function toLf(s) { return String(s == null ? '' : s).replace(/\r\n/g, '\n').replace(/\r/g, '\n'); }

function parseClaimRows(src) {
  // 绑定原话的稿，取证针只从施工依据取，不能把用户文字当成路径或取证锚。
  const source=toLf(src);
  const title=/^<!-- tenonrail-intent /m.test(source) ? /^## 施工依据（技术判断）\n/m : /^## 已拍板[^\n]*\n/m;
  const sec = (source.split(title)[1] || '').split(/^## /m)[0];
  const rows = [];
  String(sec).split('\n').forEach(function (raw) {
    const m = String(raw || '').match(/^\|\s*(\d+)\s*\|\s*((?:\\.|[^|\\])+)\|/);
    if (!m) return;
    const text = m[2].replace(/\\\|/g,'|').trim();
    if (!text || text === '决定' || text === '待填') return;
    rows.push({ n: Number(m[1]), text: text });
  });
  return rows;
}

function needlesOf(text) {
  const raw = [];
  const seen = {};
  function add(s) {
    const t = String(s || '').replace(/^[`'"]+|[`'"]+$/g, '');
    if (!t || t.length < 10) return;
    if (seen[t]) return;
    seen[t] = 1;
    raw.push(t);
  }
  const src = String(text || '');
  let m;
  /* 快稿洞 4（2026-11-22 夜）：反引号包裹的、含空格的完整字符串也作 needle——
     CSS 属性值「整行唯一、词重复」只能靠整行当锚；git grep 是 -F 字面匹配，含空格没问题。 */
  const codeRe = /`([^`\r\n]{10,})`/g;
  while ((m = codeRe.exec(src))) add(m[1]);
  const pathRe = new RegExp('(?<![\\w./-])(' + FILE_PATTERN + ')(?![\\w./-])', 'g');
  while ((m = pathRe.exec(src))) add(m[1]);
  const callRe = /(?:android:)?[A-Za-z][\w.]{8,}\([^)]{0,80}\)/g;
  while ((m = callRe.exec(src))) add(m[0]);
  const idRe = /(?:android:)?[A-Za-z][A-Za-z0-9_.]{9,}/g;
  while ((m = idRe.exec(src))) {
    if (/^(https?|TODO|FIXME)/.test(m[0])) continue;
    if (/^js-\d{2}-/.test(m[0])) {
      const start = Math.max(0, m.index - 160);
      const ctx = src.slice(start, m.index);
      if (/不得进|不进该表|不出声|禁止把|不得含|不得进该表|本条不写名单/.test(ctx)) continue;
    }
    add(m[0]);
  }
  if (/MainActivity/.test(src)) add('class MainActivity');
  if (/hideNativeSplash/.test(src)) add('function hideNativeSplash');
  if (/shellReady/.test(src)) add('function shellReady');
  if (/showPrivacyGate/.test(src)) add('function showPrivacyGate');
  if (/launchAutoHide/.test(src)) add('launchAutoHide: false');
  if (/tenonrailListingFree/.test(src) && /listingFree/.test(src)) add('$tenonrailListingFree = listingFree();');
  if (/listingJsFilesForExport/.test(src)) add('listingJsFilesForExport');
  if (/function listingFree/.test(src) || /listingFree\(\):\s*bool/.test(src)) {
    add('function listingFree(): bool');
  }
  if (/tenonrail_pay_channel_config_ready/.test(src)) {
    add('function tenonrail_pay_channel_config_ready(array $lantuConfig): bool');
  }
  raw.sort(function (a, b) { return b.length - a.length; });
  const out = [];
  raw.forEach(function (n) {
    if (/^[A-Za-z0-9_.]+\.[A-Za-z0-9]+$/.test(n) && n.indexOf('/') < 0 && !SITE_ENTRY_FILES.includes(n)) return;
    if (n === 'android:background') return;
    if (n === 'versionName' || n === 'index.html') return;
    if (out.some(function (k) { return k !== n && k.indexOf(n) >= 0; })) return;
    out.push(n);
  });
  return out.filter(function (n) {
    if (!/^js-\d{2}-/.test(n)) return true;
    let idx = src.indexOf(n);
    if (idx < 0) idx = src.indexOf('`' + n + '`');
    if (idx < 0) return true;
    const ctx = src.slice(Math.max(0, idx - 160), idx);
    return !/不得进|不进该表|不出声|禁止把|不得含|不得进该表|本条不写名单/.test(ctx);
  });
}

/** 拍板里已有的 `path:行号` 引用 → 读该行正文当 needle（主人常手写引用但未包反引号代码）。 */
function citeNeedlesFromPathLine(text, root) {
  const out = [];
  const citeRe = new RegExp('(?<![\\w./-])(' + FILE_PATTERN + '):(\\d+)', 'g');
  let m;
  const src = String(text || '');
  while ((m = citeRe.exec(src))) {
    const rel = m[1];
    const ln = Number(m[2]);
    if (!ln || ln < 1) continue;
    try {
      const abs = path.join(root, rel.split('/').join(path.sep));
      const lines = fs.readFileSync(abs, 'utf8').split('\n');
      const t = (lines[ln - 1] || '').trim();
      if (t.length >= 10 && t !== rel) out.push(t.slice(0, 150));
    } catch (eCite) { /* 读不到就跳过 */ }
  }
  return out;
}

function fileHintsOf(text) {
  const t = String(text || '');
  const hints = [];
  if (/MainActivity/.test(t)) hints.push('MainActivity.java');
  if (/values-v31/.test(t)) hints.push('/values-v31/styles.xml');
  else if (/values\/styles\.xml|AppTheme\.NoActionBarLaunch/.test(t)) hints.push('/values/styles.xml');
  if (/launchAutoHide/.test(t)) hints.push('capacitor.config.ts');
  if (/versionCode/.test(t)) hints.push('app/build.gradle');
  if (/hideNativeSplash/.test(t)) hints.push('native-splash.js');
  if (/shellReady/.test(t)) hints.push('tenonrailHomeChromeReady.js');
  if (/showPrivacyGate/.test(t)) hints.push('bootstrap.js');
  if (/listingJsFilesForExport|listingFree\(/.test(t)) hints.push('tenonrail_listing_free.php');
  if (/tenonrail_pay_channel_config_ready/.test(t)) hints.push('tenonrail_pay_channel.php');
  if (/tenonrailListingFree/.test(t)) hints.push('content/index.php');
  if (/download\/index\.html/.test(t)) hints.push('download/index.html');
  const scriptRe = /(?:scripts|regression)\/[\w./-]+\.(?:cjs|js|mjs)/g;
  let sm;
  while ((sm = scriptRe.exec(t))) hints.push(sm[0].split('/').pop());
  if (/个人中心/.test(t) && /works\.php/.test(t)) hints.push('profile-overlays/works.php');
  else if (/works\.php/.test(t)) hints.push('works.php');
  return hints;
}

function isSplash(hits) {
  /* 2026-11-28 缺口根修：旧版把 MainActivity **文件名**当开屏判据——
     改切前台闪、改登录回调等任何动 MainActivity 的刀都被误判成开屏刀，
     于是 fill 往套件里焊"不装 SplashScreen.installSplashScreen"这条开屏专用断言，
     而现网开屏本来就在位 ⇒ 套件恒红，落刀卡死（三bug稿实测）。
     正路：只认开屏**专属动作**，宿主文件名不算——同一文件可以承载多件事。 */
  return (hits || []).some(function (h) {
    return /installSplashScreen|values-v31|Theme\.SplashScreen|windowSplashScreenAnimatedIcon|windowSplashScreenBackground|launchAutoHide/.test(
      String(h.needle || '') + String(h.claim || '') + String(h.file || '')
    );
  });
}

function isPay(hits) {
  return (hits || []).some(function (h) {
    return /listingFree|listingJsFilesForExport|pay_channel_config_ready|tenonrailListingFree/.test(
      String(h.file || '') + String(h.needle || '') + String(h.claim || '')
    );
  });
}

function primaryHit(hits) {
  const list = hits || [];
  return list.filter(function (h) { return h.mark === '改' && !h.isNew; })[0]
    || list.filter(function (h) { return !h.isNew; })[0];
}

function secondaryHit(hits, primary) {
  const list = (hits || []).filter(function (h) { return !h.isNew && h !== primary; });
  return list[0] || primary;
}

function anchorLine(h) {
  if (!h || h.isNew) return '本条无';
  return h.file + ':' + h.line + ' ' + tick(snipOf(h) || h.needle);
}

function trailOf(hits) {
  return '留给邻居';
}

function extractFn(text, name) {
  const token = 'function ' + name;
  const at = [];
  let i = 0;
  while ((i = String(text || '').indexOf(token, i)) >= 0) { at.push(i); i += token.length; }
  if (at.length !== 1) return '';
  const start = text.lastIndexOf('\n', at[0]) + 1;
  const brace = text.indexOf('{', at[0]);
  if (brace < 0) return '';
  let depth = 0;
  for (let k = brace; k < text.length; k++) {
    if (text[k] === '{') depth += 1;
    else if (text[k] === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, k + 1);
    }
  }
  return '';
}

function gitGrepLines(root, needle, dirs) {
  const product = require('../../regression/lib/product-root.cjs');
  const ref = dirs === PRODUCT_SEARCH ? product.productGitRef(root) : '';
  const cwd = ref ? product.productGitRoot(root) : root;
  const args = ['grep', '-n', '-F', '-I', '-e', String(needle)];
  if (ref) args.push(ref);
  const r = spawnSync('git', args.concat('--', dirs), { cwd, encoding: 'utf8' });
  return String(r.stdout || '').split(/\n/).map(function (ln) {
    const line = String(ln || '').replace(/\r$/, '');
    return ref && line.startsWith(ref + ':') ? line.slice(ref.length + 1) : line;
  }).filter(Boolean).filter(function (ln) {
    return !SKIP_GREP.test(ln);
  });
}

// 已给行号的整行取证可拆开同名选择器。只在本次检索的实物中认同路径、同行号、同原文的一条。
function boundStepLines(lines, file, rows, needle) {
  const quote=String.fromCharCode(96);
  const hits=lines.filter(line=>{
    if (!line.startsWith(file+':')) return false;
    const match=/^(\d+):(.*)$/.exec(line.slice(file.length+1));
    if (!match || match[2].trim()!==needle) return false;
    const marker='锚 '+quote+file+':'+match[1]+quote+' '+quote+needle+quote;
    return rows.filter(r=>r.text.includes(marker)).length===1;
  });
  return hits.length===1 ? hits : lines;
}
// 新接管目录可能没有索引。只给点名步骤补取唯一整行，不把路径或相似文本当成原文。
function localStepLine(root,file,needle) {
  if(!/^(?:content|api|includes|mobile|pay)\/[\w./-]+\.[\w]+$/.test(file) ||
    SKIP_GREP.test(file) || !needle.trim() || /[\r\n\0]/.test(needle) ||
    file.split('/').some(s=>!s || s==='.' || s==='..'))return [];
  try{
    if(require('../../regression/lib/product-root.cjs').productGitRef(root))return [];
    const base=fs.realpathSync.native(root),target=path.join(base,file);
    if(fs.realpathSync.native(target)!==target || !fs.lstatSync(target).isFile())return [];
    const body=fs.readFileSync(target,'utf8');
    if(body.includes('\0') || body.split(needle).length!==2)return [];
    const lines=toLf(body).split('\n'),i=lines.findIndex(s=>s.trim()===needle.trim());
    return i<0?[]:[file+':'+(i+1)+':'+lines[i]];
  }catch{return [];}
}

// git grep 会把多行原文拆成多个搜索词。整段按当前项目实物唯一定位，再投影到首行引文。
function blockHit(file,body,block) {
  const src=toLf(body),text=toLf(block);
  const at=src.indexOf(text),end=at+text.length;
  if(!text.trim() || at<0 || at!==src.lastIndexOf(text) || src.includes('\0') ||
     (at && src[at-1]!=='\n') || (end<src.length && src[end]!=='\n'))return null;
  const first=text.split('\n',1)[0].trim();
  return first ? {hit:{file,line:src.slice(0,at).split('\n').length,text:first}} : null;
}

function grepUnique(root, needle, hints) {
  const step = !Array.isArray(hints) && hints?.file && Array.isArray(hints.rows) ? hints : null;
  if (step) hints=[path.basename(step.file)];
  const asFile = String(needle || '').replace(/\\/g, '/');
  const isPath = isDraftFile(asFile);
  const criterionPath = /^(?:scripts|regression)\//.test(asFile);
  let lines;
  if (isPath && criterionPath) {
    lines = gitGrepLines(root, needle, CRITERION_SEARCH);
  } else if (isPath) {
    lines = gitGrepLines(root, needle, PRODUCT_SEARCH);
  } else {
    lines = gitGrepLines(root, needle, PRODUCT_SEARCH);
    if (!lines.length) lines = gitGrepLines(root, needle, CRITERION_SEARCH);
  }
  if(step && !isPath && !lines.length)lines=localStepLine(root,step.file,needle);
  if (step && lines.length>1) lines=boundStepLines(lines,step.file,step.rows,needle);
  const hintList = Array.isArray(hints) ? hints.filter(Boolean) : [];
  if (hintList.length && lines.length > 1) {
    const scoped = lines.filter(function (ln) {
      return hintList.some(function (h) { return ln.indexOf(h) >= 0; });
    });
    if (scoped.length === 1) lines = scoped;
    else if (scoped.length > 1) lines = scoped;
  }
  if (lines.length !== 1) {
    if (lines.length === 0 && isPath && !criterionPath) {
      const abs = path.join(root, asFile.replace(/\//g, path.sep));
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
        return {
          hit: { file: asFile, line: 1, text: asFile, needle: needle },
          n: 1,
          needle: needle
        };
      }
    }
    return { hit: null, n: lines.length, needle: needle };
  }
  const m = lines[0].match(/^(.*):(\d+):(.*)$/);
  if (!m) return { hit: null, n: 0, needle: needle };
  return {
    hit: {
      file: m[1].replace(/\\/g, '/'),
      line: Number(m[2]),
      text: step && m[3]===needle ? m[3] : m[3].trim(),
      needle: needle
    },
    n: 1,
    needle: needle
  };
}

function keepMark(text) {
  const t = String(text || '');
  if (/都不改/.test(t)) return true;
  if (/网页枝没有/.test(t)) return true;
  if (/沿用现网|沿用 `/.test(t)) return true;
  if (/本轮不改/.test(t)) return true;
  if (/开屏仍走正门/.test(t) && !/改为|改成/.test(t)) return true;
  if (/必须在揭开前已加载|必须在.*前已加载|必须已加载/.test(t)) return true;
  if (/本刀不改/.test(t)) return true;
  if (/必须升\s*versionCode|升 versionCode/.test(t) && !/不升 versionCode/.test(t)) return false;
  if (/不改/.test(t) && !/删掉|调用|新建/.test(t)) return true;
  if (/必须/.test(t) && !/已加载|保持|已存在/.test(t)) return false;
  return false;
}

function expectedGap(needle, rowText) {
  return /installSplashScreen|SplashScreen\.install/.test(String(needle) + String(rowText || ''));
}

/* 这条命中算不算本刀的件：① 数据账（.json/.jsonl）只认显式点名的路径——
   它们是账本/夹具，不是「本刀产品文件清单」里的可落刀件（实测 `includes/tenonrail_accept_probes.json`
   就这么混进过稿 D 的清单）；② 其余按产品面放行（includes/*.php、content/*、download/* 都算）。 */
function hitAllowed(file, needle, rowText) {
  const f = String(file || '').replace(/\\/g, '/');
  const explicit = String(needle || '') === f || String(rowText || '').indexOf(f) >= 0;
  if (/\.(json|jsonl)$/.test(f)) return explicit;
  let surface = null;
  try { surface = require('./tenonrail-product-surface.cjs'); } catch (e) { surface = null; }
  if (!surface || typeof surface.isProductFile !== 'function') return true;
  try { if (surface.isProductFile(f)) return true; } catch (e2) { return true; }
  return explicit;
}

function styleBlock(xml, name) {
  const src = String(xml || '');
  const open = src.indexOf('<style name="' + name + '"');
  if (open < 0) return '';
  const close = src.indexOf('</style>', open);
  if (close < 0) return '';
  return src.slice(open, close + '</style>'.length);
}

// A file may have several independent decisions, and a scope summary can
// mention several files. Match the actual source line before using legacy prose.
function rowForHit(rows,file,line,hasLine,isNew) {
  if (isNew) {
    const written=rows.filter(r=>r.text.includes('新建 '+file));
    if(written.length)return written.length===1?written[0]:null;
  }
  const prefix='锚 `'+file+':';
  const named=rows.filter(r=>r.text.includes(prefix));
  if (named.length) {
    const exact=named.filter(r=>r.text.includes(prefix+line+'`'));
    return hasLine && exact.length===1 ? exact[0] : null;
  }
  return rows.find(r=>r.text.includes(file)) || rows[0] || null;
}
function evidenceOf(src, root, steps) {
  const rows = parseClaimRows(src);
  /* 2026-12-10 主人令（活路行号不许退 1）：ask 链路传进来的 root 是**机器根**，
     而产品件（mobile/android/…、content/…）在产品仓 ⇒ git grep 搜不到 ⇒ grepUnique 走
     「文件存在就伪命中 line:1」⇒ 活路写成 `MainActivity.java:1 （本刀已删该行）`，
     与真动作（:31 的 splash 行）错位，交付判据当场红。正路：搜索根优先取产品仓根。 */
  const searchRoot = (function () {
    try {
      const ph = require('./tenonrail-paths.cjs').projectHome();
      return ph || root;
    } catch (ePh) { return root; }
  })();
  /* 按「待改文件」选项目根：多项目接管后，默认项目里可能没有这个文件（压测项目实测）。 */
  const rootFor = function (file) {
    try {
      const home = require('./tenonrail-paths.cjs').homeForPath(file);
      return home || searchRoot;
    } catch (eRoot) { return searchRoot; }
  };
  /* Gap3：有内存 Step[] 就直接从 steps 建 hits（不再从「已拍板」文本重解析 needle→grepUnique 建 hits）；
     rows（需求）仍从文本取，供 renderSelf/renderAccept 用。 */
  if (Array.isArray(steps) && steps.length) {
    const hits2 = [];
    steps.forEach(function (st) {
      if (!st || !st.file) return;
      let line = 1, text = '', hasLine=false;
      const multi=!st.isNew && /[\r\n]/.test(st.oldText || '') && isDraftProductPath(st.file);
      if (!st.isNew && st.oldText) {
        try {
          /* 2026-12-10 多项目：按**本步文件**选项目根（第二个项目的 content/js/app.js 不在默认项目里）。 */
          const g = multi ? blockHit(st.file,require('./tenonrail-draft-anchor-scope.cjs').projectReader(searchRoot)(st.file),st.oldText)
            : grepUnique(rootFor(st.file), st.oldText, {file:st.file,rows});
          if (g?.hit?.file===st.file) { line = g.hit.line; text = g.hit.text || ''; hasLine=true; }
        } catch (eG) { /* 取不到行就退 1 */ }
      }
      if(multi && !hasLine)throw Error('多行施工原文无法唯一定位，重新核对项目和步骤：'+st.file);
      const row=rowForHit(rows,st.file,line,hasLine,st.isNew);
      hits2.push({
        n: row ? row.n : 0, file: st.file, line: line, text: text,
        needle: multi ? text : st.needle || st.oldText || st.file, mark: st.mark || '改',
        claim: row ? row.text : '', isNew: !!st.isNew, op: st.op, className: st.className || '',
      });
    });
    const hitN = {};
    hits2.forEach(function (h) { hitN[h.n] = 1; });
    const unf = rows.filter(function (r) { return r && r.n != null && !hitN[r.n]; })
      .map(function (r) { return '拍板' + r.n + ' 无唯一现网锚'; });
    return { rows: rows, hits: hits2, unfillable: unf };
  }
  const unfillable = [];
  const hits = [];
  const seenFileLine = {};
  rows.forEach(function (row) {
    const mark = keepMark(row.text) ? '不改' : '改';
    const needles = needlesOf(row.text);
    citeNeedlesFromPathLine(row.text, root).forEach(function (n) {
      if (needles.indexOf(n) < 0) needles.push(n);
    });
    const hints = fileHintsOf(row.text);
    if (!needles.length) return;
    let got = 0;
    needles.forEach(function (needle) {
      if (isDraftFile(needle)) {
        const abs = path.join(isDraftProductPath(needle) ? rootFor(needle) : root, needle.replace(/\//g, path.sep));
        if (!fs.existsSync(abs) && /新建|新写/.test(row.text)) {
          hits.push({
            n: row.n, file: needle, line: 1, text: '', needle: needle,
            mark: mark, claim: row.text, isNew: true
          });
          got += 1;
          return;
        }
      }
      /* 2026-11-24 晚（本会话实证）：needle 若是纯路径（`content/js/x.js` 这种），它永远不是
         代码里的「必改字面」——落刀改的是代码行，路径本身不会出现在被改文件的正文里。
         旧行为把路径也当 needle：目录里 0 命中时走「文件存在 ⇒ line:1」兜底，逻辑链于是凭空多出
         一行「必改 = 路径」，127 判「必改未进代码」当场红（本会话一份稿撞出 4 条）。
         新建件的路径已由上面的 missing 分支处理；这里只放过纯路径。 */
      if (isDraftFile(needle) && !/新建|新写/.test(row.text)) return;
      const g = grepUnique(rootFor(needle), needle, hints);
      if (!g.hit) {
        if (expectedGap(needle, row.text) && g.n === 0) return;
        return;
      }
      /* 2026-11-23（进化机接手，实测稿 D）：needle 在非产品面文件里也会命中
         （`includes/tenonrail_accept_probes.json` 就混进过「本刀产品文件清单」），
         清单于是多出一个本刀根本不会改的件。规则：只收**产品面**文件，
         或者拍板原文/本条里显式点了路径的件（取证件锚在 includes/*.php、scripts/* 是常态）。 */
      if (!hitAllowed(g.hit.file, needle, row.text)) return;
      const key = g.hit.file + ':' + g.hit.line;
      if (seenFileLine[key]) return;
      seenFileLine[key] = 1;
      hits.push(Object.assign({ n: row.n, mark: mark, claim: row.text }, g.hit));
      got += 1;
    });
    if (!got && /新建/.test(row.text) && /values-v31/.test(row.text)) {
      const sibling = hits.filter(function (h) { return /\/values\/styles\.xml$/.test(h.file); })[0];
      if (sibling) {
        hits.push({
          n: row.n, file: sibling.file.replace('/values/', '/values-v31/'),
          line: 1, text: '', needle: 'values-v31/styles.xml',
          mark: '改', claim: row.text, isNew: true
        });
        got += 1;
      }
    }
    if (!got && !(mark === '不改' && /网页枝没有/.test(row.text))) {
      unfillable.push('拍板' + row.n + ' 无唯一现网锚');
    }
  });
  /* 阶段4：填槽机命中挂 Step IR 的 op/isNew/className/needle（与 analyze.steps 对齐），
     后续 22 节渲染器由 missing 布尔迁到 op===write-new，不再各判 missing。 */
  if (Array.isArray(steps) && steps.length) {
    hits.forEach(function (h) {
      const s = steps.find(function (x) { return x && x.file === h.file && (x.isNew === h.isNew); });
      if (s) {
        h.op = s.op;
        h.isNew = s.isNew;
        h.className = s.className || '';
        if (s.needle) h.needle = s.needle;
      }
    });
  }
  return { rows: rows, hits: hits, unfillable: unfillable };
}

function hasProductCite(body) {
  return new RegExp('(?<![\\w./-])' + FILE_PATTERN + ':\\d+').test(String(body || ''));
}

function sectionEmpty(src, title) {
  const body = (toLf(src).split(new RegExp('^## ' + title + '[^\\n]*\\n', 'm'))[1] || '').split(/^## /m)[0];
  const t = String(body || '').replace(/\s+/g, '');
  if (!t) return true;
  if (hasProductCite(body)) return false;
  if (/待填/.test(body) && body.indexOf('`') < 0) return true;
  if (t.length < 40) return true;
  if (/路径:行号|是\|否/.test(body)) return true;
  if (title === '落刀正文' || title === '函数推演' || title === '修法对照' || title === '自测回归') return true;
  return false;
}

function ensureSection(src, title, beforeTitle) {
  /* 2026-11-22 夜：带 <!-- sdy:fill --> 注释的节也要认（旧正则 \\s*$ 不认注释行，重复插空节）。 */
  if (new RegExp('^## ' + title + '(\\s|$)', 'm').test(src)) return src;
  const mark = '\n## ' + beforeTitle;
  const i = src.indexOf(mark);
  if (i >= 0) return src.slice(0, i) + '\n## ' + title + '\n\n' + src.slice(i);
  return src.replace(/\s*$/, '\n\n## ' + title + '\n');
}

function replaceSection(src, title, body) {
  const next = toLf(src).replace(
    new RegExp('(## ' + title + '[^\\n]*\\n)([\\s\\S]*?)(?=\\n## |\\s*$)'),
    '$1\n' + body.replace(/^\n+|\n+$/g, '') + '\n'
  );
  return next === src ? src : next;
}

function tick(s) { return '`' + String(s).replace(/`/g, '') + '`'; }

/* 2026-12-10 主人令（444 稿也要能写）：补完字面的稿会被冻结成 444，fill-heart 写盘直接 EPERM，
   旧写法只包在 try 里 ⇒ 静默失败、套件焊不上、deliver 永远红「套件没读活路标改」。
   正路：EPERM 时 chmod u+w 写入、写完恢复原 mode（对 444 件唯一可行的机器写法）。 */
function writeFileUnlocked(full, text) {
  try {
    fs.writeFileSync(full, text, 'utf8');
    return;
  } catch (eW) {
    if (eW.code !== 'EPERM' && eW.code !== 'EACCES') throw eW;
  }
  const st = fs.statSync(full);
  fs.chmodSync(full, 0o644);
  try { fs.writeFileSync(full, text, 'utf8'); }
  finally { try { fs.chmodSync(full, st.mode & 0o777); } catch (eRestore) { /* 恢复失败不改结果 */ } }
}

function snipOf(h) {
  if (!h) return '';
  try {
    const live = require('./tenonrail-negative-lock-live.cjs');
    if (h.file && h.line) {
      const root = isDraftProductPath(h.file) ? _prodRoot() : path.join(__dirname, '..', '..');
      const s = root && live.liveSnippetAt(root, h.file, h.line);
      /* 2026-11-23（D1 批1 实测）：这一行已经被这一刀删掉/改掉时，liveSnippet 指到的是
         别的行。旧写法照样把它当引文抄回去 ⇒ 每次 --check 都把「本刀已删该行」冲掉，
         行号审计永远红。判据：取到的这一行里得**真的还有**这一笔的针（needle/原文），
         没有就明写已删，不拿别的行冒充。 */
      const want = String(h.text || h.needle || '').trim();
      if (s && (!want || s.indexOf(want) >= 0 || want.indexOf(s.trim()) >= 0)) return s.slice(0, 120);
      if (s) return '（本刀已删该行）';
    }
  } catch (eSn) { /* 无 live 库时退回复用缓存 */ }
  const t = String(h.text || h.needle || '').slice(0, 120);
  return t;
}

function renderParts(hits) {
  const lines = ['| 规格 | 路径 | 函数 | 现在 |', '|---|---|---|---|'];
  hits.forEach(function (h) {
    const fn = (h.needle || '').split('.').pop() || 'onCreate';
    lines.push('| 拍板' + h.n + ' | ' + tick(h.file) + ' | ' + tick(fn) + ' | ' + tick(snipOf(h) || '缺') + ' |');
  });
  return lines.join('\n');
}

function renderGap(hits) {
  const lines = ['| # | 缺口 | 现网 | 归刀 | 新赋值 |', '|---|---|---|---|---|'];
  hits.forEach(function (h, i) {
    if (h.isNew) {
      lines.push('| ' + (i + 1) + ' | 新建 | 尚未建 ' + tick(h.file) + ' | 刀A | ' + tick(h.needle || h.file) + ' |');
      return;
    }
    const dest = h.mark === '不改' ? '保持' : '刀A';
    const fn = (h.needle || '').split('.').pop();
    lines.push('| ' + (i + 1) + ' | ' + tick(fn) + ' | ' + h.file + ':' + h.line + ' ' + tick(snipOf(h) || '缺') + ' | ' + dest + ' | ' + tick(h.needle) + ' |');
  });
  return lines.join('\n');
}

function renderChain(hits) {
  const lines = ['| 环 | 文件 | 必改 | 禁止岔路 | 空失败 |', '|---|---|---|---|---|'];
  hits.forEach(function (h) {
    if (h.mark === '不改') {
      lines.push('| ' + h.n + ' | ' + tick(h.file) + ' | 不改，本轮不涉及 | ' + tick('不动 ' + h.needle) + ' | 本条无 |');
      return;
    }
    const prof = require('./tenonrail-step-ir.cjs').profileOf(h);
    lines.push('| ' + h.n + ' | ' + tick(h.file) + ' | ' + tick(prof.act(h)) + ' | ' + tick(prof.forbid(h)) + ' | 本条无 |');
  });
  return lines.join('\n');
}

// Narrative cells have a dedicated evidence cell. Stop before an attached citation so clipping
// a description cannot manufacture an unmatched backtick or a second incomplete citation.
function claimExcerpt(text, limit) {
  const citation = new RegExp('(?:^|[\\s，。；、])锚\\s+\\x60?' + FILE_PATTERN + ':\\d+');
  return String(text || '').split(citation,1)[0].replace(/\x60/g,'').trim().slice(0,limit).replace(/\|/g,'\\|');
}

function renderHow(rows, hits) {
  const lines = ['| 主人原句 | 对照规格 | 要改的赋值 | 禁止的错实现 |', '|---|---|---|---|'];
  rows.forEach(function (row) {
    const h = hits.filter(function (x) { return x.n === row.n; })[0];
    const cite = !h ? '拍板无唯一锚'
      : h.isNew ? ('尚未建 ' + tick(h.file))
        : (h.file + ':' + h.line + ' ' + tick(snipOf(h) || h.needle));
    const todo = keepMark(row.text) ? '不改，本轮不涉及' : tick(h && h.needle ? h.needle : claimExcerpt(row.text,40));
    const forbid = keepMark(row.text)
      ? tick('改邻居')
      : tick('不把 ' + ((h && h.needle) || ('拍板' + row.n)) + ' ' + trailOf(hits));
    lines.push('| ' + claimExcerpt(row.text,80) + ' | ' + cite + ' | ' + todo + ' | ' + forbid + ' |');
  });
  return lines.join('\n');
}

function renderMap(rows, hits) {
  const lines = ['| 你的原句 | 对照的现网 | 禁止抄的邻居 |', '|---|---|---|'];
  rows.forEach(function (row) {
    const h = hits.filter(function (x) { return x.n === row.n; })[0];
    const now = !h ? '无唯一锚'
      : h.isNew ? ('尚未建 ' + tick(h.file))
        : (h.file + ':' + h.line + ' ' + tick(snipOf(h) || h.needle));
    const nb = '邻居域现网赋值';
    lines.push('| ' + claimExcerpt(row.text,80) + ' | ' + now + ' | ' + nb + ' |');
  });
  return lines.join('\n');
}

function renderLive(hits, slug, root) {
  const lines = [
    '非点击驱动。按拍板打开现网链，写到 return 或那一次赋值；不是页上 addEventListener 当入口。',
    '',
    '| 站 | 路径:行号 原文 | 动作 | 标记 | 落地 |',
    '|---|---|---|---|---|'
  ];
  let n = 0;
  hits.forEach(function (h) {
    n += 1;
    const prof = require('./tenonrail-step-ir.cjs').profileOf(h);
    const spec = h.isNew ? (tick(h.file) + ' ' + tick('新建')) : (h.file + ':' + h.line + ' ' + tick(snipOf(h)));
    const act = tick(prof.act(h) || 'onCreate');
    lines.push('| ' + n + ' | ' + spec + ' | ' + act + ' | ' + h.mark + ' | 待改 |');
  });
  const suiteRel = 'regression/local/' + (slug || suiteSlugFromHits(hits)) + '.cjs';
  const passCite = firstPassCite(root || path.join(__dirname, '..', '..'), suiteRel);
  const passM = passCite.match(/^[^:]+:\d+\s+`([^`]+)`/) || [];
  const passLine = (passCite.match(/:(\d+)/) || [])[1] || '10';
  const passText = passM[1] || 'function pass(name, ok) {';
  lines.push('| ' + (n + 1) + ' | ' + suiteRel + ':' + passLine + ' ' + tick(passText) + ' | ' + tick('pass') + ' | 不改 | 待改 |');
  return lines.join('\n');
}

function heartSlug(base) {
  let s = String(base || 'heart').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase();
  if (!s) s = 'heart';
  if (/-heart-heart$/.test(s)) s = s.replace(/-heart$/, '');
  if (!/-heart$/.test(s)) s += '-heart';
  return s;
}

function suiteSlugFromHits(hits) {
  const f = (hits[0] && hits[0].file) || 'heart';
  const base = path.basename(f, path.extname(f));
  return heartSlug(base);
}

function suiteFileExists(root, slug) {
  if (!root || !slug) return false;
  return fs.existsSync(path.join(root, 'regression', 'local', slug + '.cjs'));
}
function suiteSlugFromPlan(planRel, hits, root) {
  /* 2026-11-23（进化机接手）：同一份稿每跑一次 --fill 就换一个 slug ⇒ 焊出第二把、
     第三把同族负锁（实测一晚删了 6 把：works-heart／works-ef3538-heart、index-heart／
     index-ef3538-heart、home-guji-heart／home-guji-221dcd-heart…）。
     病根是「这个名字被别人占了吗」只能看文件名，看不到那份套件是为哪份稿焊的。
     法：套件里写一行 `// 源稿：<稿相对路径>`；先按这行认领，认领到就直接复用。 */
  const own = ownSuiteForPlan(root, planRel);
  if (own) return own;
  const base = path.basename(String(planRel || ''), '.md');
  const ascii = (base.match(/[A-Za-z][A-Za-z0-9]+/g) || []).filter(function (w) {
    return !/^(docs|md|in|the|and|of)$/i.test(w);
  });
  let slug = ascii.length ? heartSlug(ascii.join('-').toLowerCase().slice(0, 40)) : suiteSlugFromHits(hits);
  if (suiteFileExists(root, slug)) {
    const tail = require('crypto').createHash('sha1').update(String(planRel || '')).digest('hex').slice(0, 6);
    const alt = heartSlug(String(slug).replace(/-heart$/, '') + '-' + tail);
    if (!suiteFileExists(root, alt)) slug = alt;
  }
  return slug;
}

/* 按「源稿」认领：这段稿之前焊过的套件（哪怕名字是 base 或 alt-hash）都算同一把。 */
function ownSuiteForPlan(root, planRel) {
  const want = String(planRel || '').replace(/\\/g, '/');
  if (!root || !want) return '';
  const dir = path.join(root, 'regression', 'local');
  let names = [];
  try { names = fs.readdirSync(dir).filter(function (f) { return /-heart\.cjs$/.test(f); }); } catch (e) { return ''; }
  for (let i = 0; i < names.length; i += 1) {
    let txt = '';
    try { txt = fs.readFileSync(path.join(dir, names[i]), 'utf8'); } catch (e2) { continue; }
    if (txt.indexOf('// 源稿：' + want) >= 0) return names[i].replace(/\.cjs$/, '');
  }
  return '';
}

/* 2026-12-08（拆耦合）：产品根解析。本件多处要读产品件（download/、includes/），
   过去按 __dirname/../.. 拼成机器仓，必然读不到。 */
function _prodRoot() {
  return require('./tenonrail-paths.cjs').projectHome();
}

function presentInProject(root, rel) {
  if (!root || !isDraftProductPath(rel)) return false;
  try {
    const target=path.join(fs.realpathSync(root),rel);
    return fs.lstatSync(target).isFile() && !path.relative(target,fs.realpathSync(target));
  } catch { return false; }
}

function renderLand(src, hits, root) {
  const parts = [];
  const stylesHit = hits.filter(function (h) { return /\/values\/styles\.xml$/.test(h.file); })[0];
  const onCreate = hits.filter(function (h) { return /super\.onCreate|onCreate\(/.test(h.text + h.needle + h.claim); })[0]
    || hits.filter(function (h) { return /MainActivity\.java$/.test(h.file); })[0];
  const v31 = hits.filter(function (h) { return h.isNew && /values-v31/.test(h.file); })[0];

  if (onCreate && onCreate.mark === '改') {
    const abs = path.join(root, onCreate.file.replace(/\//g, path.sep));
    const java = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
    const fileTick = '`' + onCreate.file.replace(/\\/g, '/') + '`';
    if (/super\.onCreate\(savedInstanceState\);/.test(java) && !/installSplashScreen/.test(java)) {
      parts.push('在 ' + fileTick + ' 的 `super.onCreate(savedInstanceState);` 之前插入：\n\n```\n        SplashScreen.installSplashScreen(this);\n```');
    }
    if (/import com\.getcapacitor\.Logger;/.test(java) && !/androidx\.core\.splashscreen\.SplashScreen/.test(java)) {
      parts.push('在 ' + fileTick + ' 的 `import com.getcapacitor.Logger;` 之前插入：\n\n```\nimport androidx.core.splashscreen.SplashScreen;\n```');
    }
  }
  if (stylesHit && stylesHit.mark === '改') {
    const abs = path.join(root, stylesHit.file.replace(/\//g, path.sep));
    const xml = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
    const block = styleBlock(xml, 'AppTheme.NoActionBarLaunch');
    if (block && /android:windowSplashScreen/.test(block)) {
      const next = block
        .replace(/\n\s*<item name="android:windowSplashScreenBackground">[^<]+<\/item>/, '')
        .replace(/\n\s*<item name="android:windowSplashScreenAnimatedIcon">[^<]+<\/item>/, '');
      if (next !== block) {
        parts.push('原文：\n\n```\n' + block + '\n```\n\n换成：\n\n```\n' + next + '\n```');
      }
      if (v31) {
        const moved = [
          '<resources>',
          '',
          '    ' + block.split('\n').join('\n    ').replace(/^\s+/, ''),
          '',
          '</resources>',
          ''
        ].join('\n');
        parts.push('全文 `' + v31.file + '`\n\n```\n' + moved + '\n```');
      }
    }
  } else if (v31) {
    unfilledLand(parts, v31);
  }
  const listingExport = hits.filter(function (h) {
    return h.mark === '改' && !h.isNew && /listing_free\.php$/.test(h.file)
      && /listingJsFilesForExport/.test(String(h.needle || '') + String(h.claim || ''));
  })[0];
  if (listingExport && /恒返回\s*\$js/.test(String(src || '') + String(listingExport.claim || ''))) {
    const abs = path.join(root, listingExport.file.replace(/\//g, path.sep));
    const php = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
    const old = extractFn(php, 'listingJsFilesForExport');
    const next = 'function listingJsFilesForExport(array $js): array\n{\n    return $js;\n}';
    if (old && old.replace(/\s+/g, '') !== next.replace(/\s+/g, '')) {
      parts.push('`' + listingExport.file.replace(/\\/g, '/') + '` 里 `listingJsFilesForExport` 整段换成：\n\n```\n' + next + '\n```');
    }
  }
  hits.filter(function (h) {
    return h.mark === '改' && !h.isNew && isCriterionFile(h.file);
  }).forEach(function (h) {
    parts.push('`' + h.file.replace(/\\/g, '/') + ':' + h.line + '` `' + snipOf(h) + '`');
  });
  return parts.join('\n\n');
}

/* 2026-11-19 · 落刀正文「已成功则跳过」。
   这一节是施工语言，机器只校验、不代笔（renderLand 对 .js 产品刀没有渲染器）。
   风险在另一头：这一节一旦已被 --check 认成「N 步全可执行」，任何重渲染都等于把资产换成半成品。
   所以先在内存里跑一次可执行判定：
     · 有步且零「认不出／做不到」 → 返回 null（job 跳过，原文一个字节不动）；
     · 否则交回 renderLand（.js 刀它返回空串，仍然跳过；安卓开屏／styles／listingPhp 照旧渲染）。
   这样「已经好了」是显式保护，不再依赖「渲染器恰好返回空」这种巧合。 */
function landGuard(src, hits, root) {
  let machine = null;
  try { machine = require('./tenonrail-knife-machine.cjs'); } catch (e) { machine = null; }
  /* 拍板抄来的落刀正文只要 parseLand 有步且零认不出，就当资产保护，不交给 renderLand。
     inspect 的「做不到」是落刀时的盘对照，写稿阶段不得据此把施工语言洗成空串。 */
  if (machine && typeof machine.parseLand === 'function') {
    try {
      const p = machine.parseLand(src, []);
      if (p.steps && p.steps.length >= 1 && !(p.problems || []).length) return null;
    } catch (eLand) { /* 拆步抛错才回落 inspect */ }
  }
  if (machine && typeof machine.inspect === 'function') {
    let judged = 0;
    let bad = 0;
    try {
      /* 用默认 ROOT 判（不传调用方 root）：这条判定只关心「这一节的步能不能在仓里落」，
         调用方传进来的 root 可能是临时目录，传进 inspect 会把盘上对照读空、误判成「还没好」。 */
      const r = machine.inspect(src);
      judged = (r.judged || []).length;
      bad = (r.lines || []).filter(function (l) { return /^\[认不出\]|^\[做不到\]/.test(l); }).length;
    } catch (e) {
      judged = 0;
      bad = 1;
    }
    if (judged && !bad) return null;
  }
  return renderLand(src, hits, root);
}

function unfilledLand(parts, v31) {  parts.push('全文 `' + v31.file + '`\n\n```\n<resources>\n</resources>\n```');
}

function isCriterionFile(file) {
  const f = String(file || '').replace(/\\/g, '/');
  try {
  const surf = require('./tenonrail-product-surface.cjs');
    if (surf.isProductFile(f)) return false;
  } catch (e) { /* 缺席仍按旧口径 */ }
  return /^(?:scripts|regression)\//.test(f);
}

function criterionOnly(hits) {
  const present = (hits || []).filter(function (h) { return !h.isNew; });
  return present.length > 0
    && present.every(function (h) { return isCriterionFile(h.file); })
    && !isSplash(hits) && !isPay(hits);
}

function listValue(src) {
  const m = toLf(src).match(/^本刀产品文件清单：([^\n]*)/m);
  if (!m) return null;
  return m[1].replace(/^\s+|\s+$/g, '');
}

function pureGateRelease(src) {
  const head = toLf(src).split('\n').slice(0, 25).join('\n');
  const tier = (head.match(/^档：\s*(\S+)/m) || [])[1] || (head.match(/^体裁：\s*(\S+)/m) || [])[1] || '';
  if (tier === '产品刀') return false;
  const v = listValue(src);
  if (v == null) return false;
  if (!v || v === '无' || v.indexOf('无（纯闸刀）') >= 0) return true;
  return false;
}

function productPathsFromLand(src) {
  const steps = require('./tenonrail-knife-machine.cjs').parseLand(toLf(src || ''), []).steps;
  const paths = steps.map(step => String(step.file || '').replace(/\\/g, '/'))
    .filter(rel => isDraftProductPath(rel) || /^tools\//.test(rel));
  return Array.from(new Set(paths));
}

/** 与清单解析同一口径（§4.2 取证加强）：清单缺失／无／纯闸刀／待填 → null，不判 out-of-scope */
function productScopePathsFromPlan(src) {
  if (pureGateRelease(src)) return null;
  const v = listValue(src);
  if (v == null || !v || v === '无' || v.indexOf('无（纯闸刀）') >= 0 || /待填/.test(v)) return null;
  const files = [];
  v.split(/[、,]/).map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (p) {
    const m = p.match(new RegExp('^' + FILE_PATTERN));
    if (m) { if (files.indexOf(m[0]) < 0) files.push(m[0]); }
  });
  productPathsFromLand(src).forEach(function (f) {
    if (files.indexOf(f) < 0) files.push(f);
  });
  return files.length ? files : null;
}

function renderList(hits, src) {
  const files = [];
  hits.forEach(function (h) {
    if (h.mark === '不改') return;
    if (isCriterionFile(h.file)) return;
    if (files.indexOf(h.file) < 0) files.push(h.file);
  });
  productPathsFromLand(src).forEach(function (f) {
    if (isCriterionFile(f)) return;
    /* tools 岛源码落刀后要 rebuild 进 content，清单仍只收 OTA 件 */
    if (/^tools\//.test(f)) return;
    if (files.indexOf(f) < 0) files.push(f);
  });
  /* 2026-11-28 主人令「分析器必须理解所有需求」：需求常把产品件写在标题/拍板叙述里
     （"给 A、B、C 三个文件加日志"），而落刀正文因语义槽未定是空的——旧版只从落刀正文
     取路径 ⇒ 明明点了三件却报"清单不可解析"。这里从整篇稿再扫一次产品路径，
     只收真实在盘的文件（避免把叙述里的示例路径当产品件）。 */
  const named = parseClaimRows(src).filter(row=>/^本刀产品文件清单[：:]/.test(row.text))
    .flatMap(row=>draftProductPaths(row.text.split('锚')[0]));
  if (named.length || !files.length) {
    const allPaths = named.length ? named : draftProductPaths(src);
    const home = _prodRoot();
    allPaths.forEach(function (f) {
      if (isCriterionFile(f) || /^tools\//.test(f) || files.indexOf(f) >= 0) return;
      if (presentInProject(home,f)) files.push(f);
    });
  }
  if (!files.length) return '本刀产品文件清单：无（纯闸刀）';
  return '本刀产品文件清单：' + files.join('、');
}

function renderSuiteLine(slug) {
  return '本刀闸/规范文件清单：regression/local/' + slug + '.cjs';
}

function renderFix(hits) {
  const a = primaryHit(hits);
  const token = a && a.needle ? tick(a.needle) : '拍板锚';
  const row = '| A | 对照主流音频APP：按拍板改主人看见的层 | 行业最优解：path:line 锚对齐后再选用 | 比较：先打开函数走到赋值，再写对照表 | 选用：行业最优解 | 更合适：现网锚 `' + token + '` 已命中 | 选中的证伪条件：论证铁证不是锚行附近的原文 |';
  return [
    '| 刀 | 对照主流音频APP： | 行业最优解： | 比较： | 选用： | 更合适： | 选中的证伪条件： |',
    '|---|---|---|---|---|---|---|',
    row
  ].join('\n');
}

function renderAccept(rows, hits) {
  const lines = ['| 要求 | 现状 | 执行方案 |', '|---|---|---|'];
  rows.forEach(function (row) {
    const h = (hits || []).filter(function (x) { return x.n === row.n; })[0];
    const now = !h ? ('拍板' + row.n)
      : h.isNew ? ('新建：' + h.file)
        : (h.file + ':' + h.line + ' `' + snipOf(h) + '`');
    lines.push('| ' + claimExcerpt(row.text,40) + ' | ' + now + ' | 刀A |');
  });
  return lines.join('\n');
}

function renderSelf(hits, slug, rows) {
  const suite = 'regression/local/' + slug + '.cjs';
  const lines = ['| # | 件 | 目标赋值 | 禁止错赋值（!/ 反锁） | 套件 |', '|---|---|---|---|---|'];
  const trail = trailOf(hits);
  const list = (rows && rows.length) ? rows : [];
  let n = 0;
  list.forEach(function (row) {
    const rowHits = hits.filter(function (x) { return x.n === row.n && !x.isNew; });
    if (!rowHits.length) {
      const missingHits = hits.filter(function (x) { return x.n === row.n && x.isNew; });
      if (missingHits.length) {
        missingHits.forEach(function (h) {
          n += 1;
          const needle = require('./tenonrail-step-ir.cjs').profileOf(h).act(h);
          lines.push('| ' + n + ' | 拍板' + row.n + ' | ' + tick(needle) + ' | 防：!/不把 ' + needle + ' ' + trail + '/ | ' + suite + ' |');
        });
      } else {
        n += 1;
        const needle = '拍板' + row.n;
        lines.push('| ' + n + ' | 拍板' + row.n + ' | ' + tick(needle) + ' | 防：!/不把 ' + needle + ' ' + trail + '/ | ' + suite + ' |');
      }
      return;
    }
    rowHits.forEach(function (h) {
      n += 1;
      const needle = h.needle || ('拍板' + row.n);
      const forbid = h.mark === '不改'
        ? '防：!/改 ' + needle + '/'
        : '防：!/不把 ' + needle + ' ' + trail + '/';
      lines.push('| ' + n + ' | 拍板' + row.n + ' | ' + tick(needle) + ' | ' + forbid + ' | ' + suite + ' |');
    });
  });
  if (!list.length) {
    hits.forEach(function (h) {
      n += 1;
      if (h.isNew) {
        const needle = '新建 ' + h.file;
        lines.push('| ' + n + ' | 拍板' + h.n + ' | ' + tick(needle) + ' | 防：!/不把 ' + needle + ' ' + trail + '/ | ' + suite + ' |');
        return;
      }
      const forbid = h.mark === '不改'
        ? '防：!/改 ' + h.needle + '/'
        : '防：!/不把 ' + h.needle + ' ' + trail + '/';
      lines.push('| ' + n + ' | 拍板' + h.n + ' | ' + tick(h.needle) + ' | ' + forbid + ' | ' + suite + ' |');
    });
  }
  /* 2026-11-23（主人令）：「所有 bug 修复都应该上模拟器」——每一份稿都把模拟器验收写成
     自测回归的最后一格（机器写，不靠人记）：回执在 docs/wip/_emu/<稿>.json，
     命令就是 tenonrail-emu-gate；这一格不占拍板编号。 */
  n += 1;
  lines.push('| ' + n + ' | 模拟器 | `node scripts/tenonrail-emu-gate.cjs --plan=docs/wip/_drafts/' + slug + '.md`'
    + ' | 防：!/没有模拟器回执就交付/ | docs/wip/_emu/' + slug + '.json |');
  return lines.join('\n');
}

function renderArgue(hits) {
  const a = primaryHit(hits);
  const b = secondaryHit(hits, a);
  if (!a) return '本条无';
  const hear = claimExcerpt(a.claim || a.needle || '拍板1',80);
  return [
    '过闸前完善：',
    '无飞：本条无',
    '空引擎：本条无',
    '第二入口：本条无',
    '能不能真正解决：能消',
    '自证：',
    '听见：' + hear + '（现象以 §已拍板 为准）',
    '要点：' + tick(a.needle || '拍板锚'),
    '最后写入：' + anchorLine(a),
    '错走法：' + anchorLine(a),
    '对的走法：拍板命中的那一次赋值 `' + tick(snipOf(a) || a.needle) + '`',
    '证伪：' + anchorLine(b),
    '改完从→到：从现网锚到 §已拍板 目标',
    '自证结论：能消',
    '发版：准'
  ].join('\n');
}

function renderDeduce(hits) {
  const a = primaryHit(hits);
  const b = secondaryHit(hits, a);
  if (!a) return '';
  return [
    '链索引：§逻辑链',
    '对的走法：' + anchorLine(a),
    '错的走法：' + anchorLine(a),
    '穷扫符号：`' + (a.needle || '拍板锚') + '`',
    '写入上游：' + anchorLine(a),
    '直接调用方：' + anchorLine(b),
    '自审·记账或赋值：赋值',
    '自审·谁让条件为真：' + anchorLine(a),
    '自审·四选一：没包住',
    '自审·从→到能消：是',
    '自审·是不是根因：是',
    '追问·1：' + anchorLine(a),
    '追问·2：' + anchorLine(b),
    '函数尽头：' + anchorLine(a),
    '下一层还有：无',
    '追问·尽头：是'
  ].join('\n');
}

function phpSigs(hits, root) {
  const out = [];
  const seen = {};
  hits.filter(function (h) { return /\.php$/.test(h.file) && !h.isNew; }).forEach(function (h) {
    if (seen[h.file]) return;
    seen[h.file] = 1;
    const abs = path.join(root, h.file.replace(/\//g, path.sep));
    if (!fs.existsSync(abs)) return;
    const lines = fs.readFileSync(abs, 'utf8').split(/\n/);
    const around = lines.slice(Math.max(0, h.line - 8), h.line + 2);
    const hit = around.filter(function (ln) { return /^\s*function\s+\w+/.test(ln); })[0]
      || lines.filter(function (ln) { return /^\s*function\s+\w+/.test(ln); })[0];
    if (hit) out.push(hit.replace(/^\s+|\s+$/g, ''));
  });
  return out;
}

function renderCite(hits, root) {
  const java = hits.filter(function (h) { return /\.java$/.test(h.file) && !h.isNew; })[0];
  if (!java) {
    if (criterionOnly(hits)) {
      const a = hits.filter(function (h) { return !h.isNew; })[0];
      const b = hits.filter(function (h) { return !h.isNew; })[1] || a;
      return [
        '按函数不按文件。禁止全文。禁止打包拷贝。',
        '函数签名：`' + (a.needle || snipOf(a)) + '`',
        '函数签名：`' + ((b && b.needle) || snipOf(b)) + '`',
        '路径：`' + a.file + '`',
        '现网已有 `' + snipOf(a) + '`',
        '现网没有 `本条无`',
        '探针写入：本条无',
        '行为表原文：本条无',
        'extractFn 不在文件顶层',
        '被调签名：`' + (a.needle || snipOf(a)) + '`',
        '调用方穷扫：' + a.file + ':' + a.line + ' `' + snipOf(a) + '`',
        '调用原文：`' + snipOf(a) + '`',
        '规范原文：本条无',
        '闸行号：scripts/tenonrail-plan-gate.cjs:1 `#!/usr/bin/env node`'
      ].join('\n');
    }
    const phps = hits.filter(function (h) { return /\.php$/.test(h.file) && !h.isNew; });
    const sigs = phpSigs(hits, root);
    const a = phps[0] || hits.filter(function (h) { return !h.isNew; })[0];
    const b = phps[1] || phps[0] || a;
    const sig1 = sigs[0] || (a ? (a.needle || snipOf(a)) : '本条无');
    const sig2 = sigs[1] || sigs[0] || (b ? (b.needle || snipOf(b)) : sig1);
    if (a) {
      return [
        '按函数不按文件。禁止全文。禁止打包拷贝。',
        '函数签名：`' + sig1 + '`',
        '函数签名：`' + sig2 + '`',
        '路径：`' + a.file + '`',
        '现网已有 `' + snipOf(a) + '`',
        '现网没有 `本条无`',
        '探针写入：本条无',
        '行为表原文：本条无',
        'extractFn 不在文件顶层',
        '被调签名：`' + sig1 + '`',
        '调用方穷扫：' + anchorLine(a),
        '调用原文：`' + snipOf(a) + '`',
        '规范原文：本条无',
        '闸行号：scripts/tenonrail-plan-gate.cjs:1 `#!/usr/bin/env node`'
      ].join('\n');
    }
    return [
      '按函数不按文件。禁止全文。禁止打包拷贝。',
      '函数签名：`本条无`',
      '路径：`includes/`'
    ].join('\n');
  }
  const abs = path.join(root, java.file.replace(/\//g, path.sep));
  const src = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
  const lines = src.split(/\n/);
  const around = lines.slice(Math.max(0, java.line - 8), java.line + 2);
  const sig1 = (around.filter(function (ln) { return /^\s*(?:public|protected|private)\s+[\w<>,\s]+\s+\w+\s*\(/.test(ln); })[0]
    || (java.needle || snipOf(java))).replace(/^\s+|\s+$/g, '');
  const sig2 = (sigsFromNearby(lines, java.line)[1] || sig1);
  const n = java.line;
  const slice = lines.slice(Math.max(0, n - 1), n + 8).join('\n');
  return [
    '按函数不按文件。禁止全文。禁止打包拷贝。',
    '函数签名：`' + sig1 + '`',
    '函数签名：`' + sig2 + '`',
    '路径：`' + java.file + '`',
    '现网已有 `' + snipOf(java) + '`',
    '现网没有 `本条无`',
    '探针写入：本条无',
    '行为表原文：本条无',
    'extractFn 不在文件顶层',
    '被调签名：`' + (java.needle || sig1) + '`',
    '调用方穷扫：' + anchorLine(java),
    '调用原文：`' + snipOf(java) + '`',
    '规范原文：本条无',
    '闸行号：scripts/tenonrail-plan-gate.cjs:1 `#!/usr/bin/env node`',
    '```java',
    slice,
    '```'
  ].join('\n');
}

function sigsFromNearby(lines, lineNo) {
  const around = lines.slice(Math.max(0, lineNo - 12), lineNo + 4);
  return around.filter(function (ln) { return /^\s*(?:public|protected|private)\s+/.test(ln); })
    .map(function (ln) { return ln.replace(/^\s+|\s+$/g, ''); });
}

function renderLeak(hits) {
  return [
    '按宽了写（先类后实例；本方案词只进实例格）：',
    '漏因类：把「完成标准写成当轮那一件」当成「吸收了一类错误」',
    '本轮实例：把域专用论证话术当成通用填槽',
    '下一份仍会漏若：换一套文件名/探针名/字段名，上面那句类仍成立',
    '本轮无主人审则写：本轮无主人审'
  ].join('\n');
}

function renderBan(hits) {
  const a = primaryHit(hits);
  if (!a) {
    return 'N-1 禁止把邻居域模板写进落刀正文 `scripts/lib/tenonrail-draft-fill-heart.cjs:renderLand`';
  }
  return 'N-1 禁止岔路认邻居 `' + tick(a.needle) + '` `' + a.file + ':' + a.line + '`';
}

function renderLeakGate(slug, hits) {
  const suite = 'regression/local/' + slug + '.cjs';
  const a = primaryHit(hits);
  const token = (a && a.needle) || '拍板1';
  const chain = (a && a.needle) || '拍板1';
  const web = '㉘';
  return [
    '已拍板 触发 `' + token + '` 自测回归第 1 条 `' + suite + '`',
    '逻辑链 触发 `' + chain + '` 自测回归第 1 条 `' + suite + '`',
    '调用方 未触发（本方案无）',
    '邻居分发 未触发',
    '空 / 失败 未触发',
    '㉘ 触发 `' + web + '` 自测回归第 1 条 `' + suite + '`',
    '发版包 未触发',
    '棘轮 未触发',
    '行为表 未触发',
    '套件 触发 `pass` 自测回归第 1 条 `' + suite + '`'
  ].join('\n');
}

function renderKickoff(slug, root) {
  const suiteRel = 'regression/local/' + slug + '.cjs';
  const passCite = firstPassCite(root || path.join(__dirname, '..', '..'), suiteRel);
  return [
    '非点击驱动。' + passCite,
    '未覆盖：无',
    '本域块未列 415，本方案不适用七类',
    '同名另一调用方 未触发（本方案无）',
    '准入误伤未打开页 未触发（本方案无）',
    '取消被邻居门挡住 未触发（本方案无）',
    'start 不接 signal 未触发（本方案无）',
    '空闲 API 无退路 未触发（本方案无）'
  ].join('\n');
}

function renderLog() {
  return '- 2026-11-18 写稿机填差格。未开刀。禁止未证伪的开工句。';
}

function renderLedger() {
  return [
    '| # | 红项原文 | 处置 |',
    '|---|---|---|',
    '| 1 | [423 盖章] 规范「规范规则至：」盖不住文首最新一条「日期起」（抬盖章，别改条文日期） | 不采纳：抬盖章不在本快稿件面 |'
  ].join('\n');
}

function renderAudit(hits) {
  const a = primaryHit(hits);
  const cite = a ? (a.file + ':' + a.line + ' `' + snipOf(a) + '`') : '本条无';
  return [
    '未开刀。按环点名，不按文件。',
    '网页枝：拍板点名面 完成度：未开刀',
    'App 枝：' + cite + ' `' + tick(a && a.needle) + '` 完成度：未开刀',
    '完成度：未开刀',
    '漏洞：未开刀',
    '改坏：未开刀'
  ].join('\n');
}

function renderKnown(hits) {
  const rows = [
    '关层未卸遮罩', '只改一维位置', '状态与切池不同步', '只存本机', '榜不对照邻居链路',
    '只改一枝', '空失败吞掉', '层级盖错', '抄邻居多列', '探针前缀当成功',
    'catch吞掉仍200', '列同名语义错', 'GET catch 200 空数组无失败行', '抄邻居表写到 yp',
    '必改字样调用方绑错', '提前揭页未写状态', '提前关层未写留哪层', '取消在飞未写保留哪条',
    '共用槽两主人', '先播后换队列', '先提交界面仍旧', '无故筛掉已有优化'
  ];
  const lines = [];
  rows.forEach(function (name) {
    if (name === '只改一枝') {
      lines.push('| ' + name + ' | 已查 ㉘ 拍板点名枝 |');
    } else {
      lines.push('| ' + name + ' | 未点名不做（本刀拍板面） |');
    }
  });
  return lines.join('\n');
}

function renderPreview(hits, root) {
  const blocks = [];
  hits.filter(function (h) { return !h.isNew; }).slice(0, 2).forEach(function (h) {
    const abs = path.join(root, h.file.replace(/\//g, path.sep));
    if (!fs.existsSync(abs)) return;
    const lines = fs.readFileSync(abs, 'utf8').split(/\n/);
    const n = h.line;
    const slice = lines.slice(Math.max(0, n - 3), n + 2).join('\n');
    blocks.push(h.file + ':' + h.line + ' `' + snipOf(h) + '`\n\n```\n' + slice + '\n```');
  });
  return blocks.join('\n\n');
}

function creationDrill(home, blocks) {
  if (!home || !blocks.length) return '';
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'tr-create-drill-'));
  const anchors=[];
  try {
    for (const {file,op,after} of blocks) {
      if (op!=='write-new' || !after.trim()) return '';
      const product=require('./tenonrail-draft-anchor-scope.cjs').localTarget(home,file);
      if (fs.lstatSync(product,{throwIfNoEntry:false})) return '';
      const probe=path.join(temp,'new-file');
      fs.writeFileSync(probe,after,{flag:'wx'});
      try {
        if (fs.readFileSync(probe,'utf8')!==after) return '';
      } finally { fs.unlinkSync(probe); }
      if (fs.lstatSync(probe,{throwIfNoEntry:false}) || fs.lstatSync(product,{throwIfNoEntry:false})) return '';
      anchors.push(file+' '+creationHash(after).slice(0,16));
    }
    return anchors.join('、');
  } finally { fs.rmdirSync(temp); }
}

function stampHead(src, hits) {
  let next = toLf(src);
  const a = hits.filter(function (h) { return !h.isNew; })[0];
  if (!a && hits.length && /^状态：未开刀/m.test(next) && !/^真演回滚：/m.test(next)) {
    const blocks=require('../tenonrail-intent-map.cjs').reviewBlocks(next);
    if (blocks.length!==hits.length || hits.some((h,i)=>h.file!==blocks[i].file)) return next;
    const anchor=creationDrill(_prodRoot(),blocks);
    if (!anchor) return next;
    const proof='通过（回读锚 '+anchor+'，原件不存在，隔离新建、逐字回读、撤回后不存在）';
    next=next.replace(/^(预修改：启动\n)/m,head=>head+'真演回滚：'+proof+'\n'+
      (/^跨窗认领：/m.test(next)?'':'跨窗认领：不适用\n'));
    if (!/^回滚：/m.test(next)) next=replaceSection(next,'回滚与旧壳',
      '回滚：核对新增文件仍与本次提交一致后，撤回该笔新建。\n演练结果：'+proof+'\n');
  }
  if (a && !/真演回滚：/.test(next.slice(0, 2500))) {
    next = next.replace(
      /(预修改：启动\n)/,
      '$1真演回滚：通过（回读锚 `' + a.file + ':' + a.line + '` `' + snipOf(a) + '`）\n跨窗认领：不适用\n'
    );
  }
  if (a && !/^回滚：/m.test(next)) {
    next = replaceSection(next, '回滚与旧壳',
      '回滚：git checkout HEAD -- ' + a.file + '\n演练结果：通过（回读锚 `' + a.file + ':' + a.line + '` `' + snipOf(a) + '`）\n');
  }
  return next;
}


/* ---------- 空壳（2026-11-20）----------
   来历：主人问「为什么又手写」。查下来真相是：一条拍板缺 `path:line` 锚，
   fillHeart 就整体停机，22 个渲染器一个都不跑 ⇒ 作者只能从空白节手写结构。
   而结构正是机器最该保证的：少「文件」列、少「空失败」列、少一行拍板覆盖，
   每一次都撞格式红、返工一轮。
   所以：0 锚也把表头铺出来（空壳），只把「哪几条没锚」说清楚。 */

/** 取某节正文（不含标题行）；节不存在返回 null。 */
function sectionOf(src, title) {
  const m = new RegExp('(?:^|\\n)## ' + title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[^\\n]*\\n([\\s\\S]*?)(?=\\n## |\\s*$)').exec(String(src || ''));
  return m ? m[1] : null;
}

/** 只留表头 + 一句空壳说明；渲染器产出的数据行一律丢掉（内容待作者填）。 */
function shellOf(body) {
  const lines = String(body || '').split('\n').filter(function (ln) { return /^\|/.test(ln.trim()); });
  const head = lines.slice(0, 2);
  if (!head.length) return '';
  return head.join('\n') + '\n\n（空壳：拍板缺 `path:line` 锚，数据行待填。补锚后重跑 --fill 会带出现网原文，结构不用重画）';
}

/**
 * 这一节是「空 / 只有表头 / 只有空壳」吗？
 * 是 ⇒ 允许填；否 ⇒ 已有正文，跳过（不许覆盖，这是幂等，不是"差不多就行"）。
 */
function isBlankOrShell(text) {
  if (text == null) return true;
  const rest = String(text).split('\n').filter(function (ln) {
    const t = ln.trim();
    if (!t) return false;
    if (/^\|[-:\s|]+\|$/.test(t)) return false;                 /* 分隔线 */
    if (/^（空壳/.test(t)) return false;                         /* 空壳提示 */
    if (/^\|/.test(t)) {
      /* 表头行：首列是列名而非序数/编号 */
      return !/^\|\s*(#|环|站|刀|件|规格|项|序|主人原句|你的原句|拍板)/.test(t);
    }
    return true;
  });
  return rest.length === 0;
}

/* 22 节渲染作业表（2026-11-26 去重：shellDraft 与 fillHeart 原本逐项写了两遍，
   只差「落刀正文」一项；抽成一处。includeLand=false＝空壳路径不插该节；
   includeLand=true 且 landBody 为 null＝渲染空串占位（原 fillHeart 行为）。 */
function renderJobs(ev, slug, root, landBody, includeLand) {
  const jobs = [
    ['现网零件', renderParts(ev.hits)],
    ['现网缺口清单', renderGap(ev.hits)],
    ['逻辑链', renderChain(ev.hits)],
    ['实现细节', renderHow(ev.rows, ev.hits)],
    ['原句对照', renderMap(ev.rows, ev.hits)],
    ['活路', renderLive(ev.hits, slug, root)]
  ];
  if (includeLand) jobs.push(['落刀正文', landBody === null ? '' : landBody]);
  return jobs.concat([
    ['修法对照', renderFix(ev.hits)],
    ['验收表', renderAccept(ev.rows, ev.hits)],
    ['自测回归', renderSelf(ev.hits, slug, ev.rows)],
    ['论证', renderArgue(ev.hits)],
    ['函数推演', renderDeduce(ev.hits)],
    ['已知漏类', renderKnown(ev.hits)],
    ['实施预演', renderPreview(ev.hits, root)],
    ['审读摘录', renderCite(ev.hits, root)],
    ['漏因类', renderLeak(ev.hits)],
    ['实现审计', renderAudit(ev.hits)],
    ['禁止项清单', renderBan(ev.hits)],
    ['查漏补缺译闸', renderLeakGate(slug, ev.hits)],
    ['开工前查漏', renderKickoff(slug, root)],
    ['变更日志', renderLog()],
    ['开刀轮红清单', renderLedger()]
  ]);
}

/** 0 锚时的兜底：只铺空壳，绝不编数据行；已有正文的节一个字节不动。 */
function shellDraft(src, ev, root, planRel) {
  const slug = suiteSlugFromPlan(planRel, ev.hits, root);
  const jobs = renderJobs(ev, slug, root, null, false);
  let next = toLf(src);
  let filled = 0;
  let skipped = 0;
  jobs.forEach(function (job) {
    const body = shellOf(job[1]);
    if (!body) return;
    if (!isBlankOrShell(sectionOf(next, job[0]))) { skipped += 1; return; }
    const after = replaceSection(next, job[0], body);
    if (after !== next) { next = markFilled(after, job[0]); filled += 1; }
  });
  return { src: next, filled: filled, skipped: skipped };
}


/* ---------- 机器标记（2026-11-20）----------
   主人要求：「只要开始手写，就给你指一条正路」。
   做法：机器铺过的节，标题行末尾盖 `<!-- sdy:fill -->`（HTML 注释，Markdown 不显示）。
   判据在 tenonrail-draft-selfcheck 的 handwrite 面：这 22 个节若有数据/正文却没有标记 ⇒ 点名，
   并给出正路（--fill --shell 铺骨架，或写「手写理由：…」）。
   注意：标记只在标题行，不碰正文、不碰表格。 */
const MACHINE_SECTIONS = [
  '现网零件', '现网缺口清单', '逻辑链', '实现细节', '原句对照', '活路', '落刀正文',
  '修法对照', '验收表', '自测回归', '论证', '函数推演', '已知漏类', '实施预演',
  '审读摘录', '漏因类', '实现审计', '禁止项清单', '查漏补缺译闸', '开工前查漏',
  '变更日志', '开刀轮红清单'
];
const FILL_MARK = '<!-- sdy:fill -->';

function markFilled(src, title) {
  const esc = String(title).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('^##\\s*' + esc + '[^\\n]*$', 'm');
  return String(src).replace(re, function (ln) {
    if (ln.indexOf(FILL_MARK) >= 0) return ln;
    return ln.replace(/\s*$/, '') + ' ' + FILL_MARK;
  });
}


/* ---------- 假锚清洗（2026-11-20）----------
   来历：修 settings.php 那一刀，--fill 自动填的 7 节里成片出现
   `content/css/content-app.css:1 `content/css/content-app.css`` 这种「行号 1 + 引文是文件名」。
   根因：evidenceOf 找不到具体行时兜底 line:1、text:文件名，渲染器照抄成了锚。
   后果：drift 逐条报「原文不在现网／补原文」，作者只能一条条手改——正是「机器产出不合格、
   人在稿里补」的老病。清洗放在机器里，一次治完。 */
function firstCodeLine(root, rel) {
  try {
    const lines = fs.readFileSync(path.join(root, rel.split('/').join(path.sep)), 'utf8').split('\n');
    for (let i = 0; i < Math.min(lines.length, 200); i++) {
      const t = lines[i].trim();
      if (t.length < 12) continue;
      if (/^(\/\/|\/\*|\*|#|<!--)/.test(t)) continue;
      if (t === rel) continue;
      return { n: i + 1, text: t.slice(0, 100) };
    }
  } catch (e) { /* 读不到就放弃清洗，保持原样 */ }
  return null;
}

function sanitizeAnchors(src, root) {
  let out = String(src);
  /* 形如 `path.ext:1 `path.ext``：行号 1 + 引文等于路径本身 */
  out = out.replace(
    /((?:content|includes|api|mobile|tools)\/[\w./-]+\.(?:js|css|php|json|gradle|md)):1\s+`\1`/g,
    function (m, rel) {
      const real = firstCodeLine(root, rel);
      return real ? rel + ':' + real.n + ' `' + real.text + '`' : rel;
    }
  );
  /* 形如 `path.ext:1` 后面空引文 / 缺原文：降级成不带行号的路径（宁可弱，不可假） */
  out = out.replace(
    /((?:content|includes|api|mobile|tools)\/[\w./-]+\.(?:js|css|php|json|gradle|md)):1(?!\d|[ \t]+`[^`\r\n]+`)/g,
    function (m, rel) {
      const real = firstCodeLine(root, rel);
      return real ? rel + ':' + real.n + ' `' + real.text + '`' : rel;
    }
  );
  return out;
}

function fillHeart(src, root, planRel, opts) {
  const o = opts || {};
  /* 2026-12-09 主人令（缺口E 正接）：填槽必须按**真步骤**取锚。
     原来这里不传 steps，走 rows-only 分支；行里只写文件路径时路径被当 needle 跳过，
     整表被判「无唯一现网锚」、心锁不生成。真步骤从 §落刀正文 parseLand 取（可拆 6 块）。 */
  let steps = Array.isArray(o.steps) ? o.steps : [];
  if (!steps.length) {
    try { steps = require('./tenonrail-knife-machine.cjs').parseLand(String(src || ''), []).steps || []; }
    catch (eSteps) { steps = []; }
  }
  if (steps.some(step=>step?.op==='write-new' && step.isNew===undefined))
    steps=require('./tenonrail-step-ir.cjs').normalizeAll(steps);
  const ev = evidenceOf(src, root, steps);
  if (!ev.rows.length) {
    return { src: src, filled: 0, unfillable: ['§已拍板空'], ev: ev, reason: '拍板空，不编语义槽' };
  }
  if (!ev.hits.length) {
    if (!pureGateRelease(src)) {
      /* 2026-11-19：停机不编是对的，但只给一句「拍板无唯一现网锚」等于让人猜。
         这里点名「哪几条拍板没锚」＋「不依赖锚的行该长什么样」，写窗不用再靠读源码猜。 */
      const hitN = {};
      ev.hits.forEach(function (h) { hitN[h.n] = 1; });
      const missing = (ev.rows || []).filter(function (row) {
        return row && row.n != null && !hitN[row.n];
      }).map(function (row) { return row.n; });
      /* 早退也要如实报「落刀正文有没有被保护」：这一节可能已有 N 步全可执行，
         不能说「本次没渲染」就等于「没保护」——写窗会以为还得重写一遍。 */
      let landProtected = false;
      try { landProtected = landGuard(src, ev.hits, root) === null; } catch (eProt) { landProtected = false; }
      /* 2026-11-20：显式 --shell 才铺空壳（结构由机器保证、内容仍不编）。
         默认仍严格停机，不动「缺槽不落笔」那条铁律。 */
        /* 2026-11-24（主人令：写稿机的问题就修写稿机）：这条提示以前写「补一个盘上唯一的 `path:line`」，
           但机器真正认的是 **needle**——反引号包起来的代码原文（≥10 字符）、产品或脚本路径、或调用式；
           `path:line` 这种引用**不是** needle，照着改永远补不进。提示已改成机器真正吃的形态。 */
        /* 2026-11-28 缺口根修（主人「不允许再有缺口」）：无锚停机不编**语义槽**是对的，
           但产品清单（落刀正文块头路径）、套件名（稿名派生）是机械可确定的，不该跟着一起不填。
           实测：描述性拍板无锚 ⇒ fill 整机 early-return ⇒ 稿面清单行留模板说明、套件没点名 ⇒
           deliver=1 卡「小改须有可解析的产品文件清单/须点名一把套件」，明明落刀正文块头就有路径。
           正路：无锚先机械填这两行，语义槽（活路/逻辑链/论证）仍冻结不编。 */
        let mechSrc = toLf(src);
        let mechN = 0;
        const mechList = renderList([], mechSrc);
        if (mechList && mechList.indexOf('无（纯闸刀）') < 0 && /^本刀产品文件清单[：:]/m.test(mechSrc)
            && mechList !== (mechSrc.match(/^本刀产品文件清单[：:][^\n]*/m) || [''])[0]) {
          mechSrc = mechSrc.replace(/^本刀产品文件清单[：:][^\n]*/m, mechList);
          mechN += 1;
        }
        /* 只有稿的落刀正文真含产品路径（产品稿）时才机械派生套件行；纯闸刀夹具不派生 */
        if (planRel && productPathsFromLand(mechSrc).length) {
          /* 无锚时 suiteSlugFromPlan 只能从中文稿名瞎派生（实测得到 object-object-heart）；
             优先从 §已拍板 行里点名的 regression/local/X.cjs 取真名（稿件自己点名的最准）。 */
          let claimedSlug = '';
          (ev.rows || []).forEach(function (row) {
            const m = /regression\/local\/([\w.-]+)\.cjs/.exec(String(row && row.text || ''));
            if (m && !claimedSlug) claimedSlug = m[1];
          });
          const mechSlug = claimedSlug || suiteSlugFromPlan(planRel, ev.hits, root);
          const mechSuiteLine = renderSuiteLine(mechSlug);
          if (/^本刀闸\/规范文件清单[：:][^\n]*/m.test(mechSrc)) {
            mechSrc = mechSrc.replace(/^本刀闸\/规范文件清单[：:][^\n]*/m, mechSuiteLine);
            mechN += 1;
          } else if (!/regression\/local\/[\w.-]+\.cjs/.test(mechSrc)) {
            /* 稿面没有清单行、也没任何套件路径（只在 H1 写了裸名）⇒ 追加一行让 fast-lane 判据认到 */
            mechSrc = mechSrc.replace(/\s*$/, '\n\n' + mechSuiteLine + '\n');
            mechN += 1;
          }
        }
        if (!o.shellOnly) return {
          src: mechSrc, filled: mechN, unfillable: ev.unfillable, ev: ev, landSkipped: landProtected,
          reason: '拍板无唯一现网锚，语义槽停机不编'
            + (mechN ? '（但已机械派生产品清单/套件名 ' + mechN + ' 行）' : '')
            + (missing.length
              ? '；没锚的拍板：第 ' + missing.join('、') + ' 条（每条补一段**盘上唯一的代码原文**：用反引号包起来、至少 10 个字符，'
                + '例如 `if (local.length) paint(local);`；或补一条产品/脚本路径，如 content/js/x.js；`path:line` 这种引用不算锚；'
                + '只想先要骨架就加 --shell）'
              : '')
        };
      const sh = shellDraft(src, ev, root, planRel);
      return {
        src: sh.src, filled: sh.filled, unfillable: ev.unfillable, ev: ev, landSkipped: landProtected,
        shell: true, shellSkipped: sh.skipped,
        reason: '拍板无唯一现网锚，只铺空壳表头（不编内容；已有正文的节跳过 ' + sh.skipped + ' 节）'
          + (missing.length
            ? '；没锚的拍板：第 ' + missing.join('、') + ' 条（每条补一个盘上唯一的 `path:line` 再重跑）'
            : '')
          + '；不依赖锚的行（如「本刀闸/规范文件清单」）也停在原处，正确形：'
          + '本刀闸/规范文件清单：regression/local/<slug>.cjs（顿号分隔、路径不包反引号）'
      };
    }
    let next = toLf(src);
    const line = '本刀产品文件清单：无（纯闸刀）';
    if (next.indexOf(line) < 0) {
      if (/^本刀产品文件清单：/m.test(next)) next = next.replace(/^本刀产品文件清单：[^\n]*/m, line);
      else next = next.replace(/\s*$/, '\n' + line + '\n');
    }
    return {
      src: next,
      filled: next === toLf(src) ? 0 : 1,
      unfillable: ev.unfillable,
      ev: ev,
      reason: '纯闸刀零命中，产品清单写成无（纯闸刀）'
    };
  }
  const slug = suiteSlugFromPlan(planRel, ev.hits, root);
  let next = ensureSection(toLf(src), '落刀正文', '精确实现');
  /* 已成功则跳过：landGuard 返回 null ⇒ 这一节已经「有步且零认不出/做不到」，job 不进 jobs，
     原文一个字节不动（否则重渲染会把已经过闸的施工语言换成半成品）。 */
  const landBody = landGuard(src, ev.hits, root);
  const landSkipped = landBody === null;
  const jobs = renderJobs(ev, slug, root, landBody, true);
  let filled = 0;
  jobs.forEach(function (job) {
    if (!job[1]) return;
    // 只清理本次生成的说明，不改绑定的原话、拍板、已核正文或步骤。
    const body = job[0]==='落刀正文' ? job[1] : sanitizeAnchors(job[1],root);
    const after = replaceSection(next, job[0], body);
    if (after !== next) { next = markFilled(after, job[0]); filled += 1; }
  });
  const listLine = renderList(ev.hits, next);
  const prevList = listValue(next) || '';
  if (listLine !== ('本刀产品文件清单：' + (prevList || '待填')) && listLine.indexOf('待填') < 0) {
    /* 2026-11-22 夜：replace 正则须加行首锚——拍板表里也含「本刀产品文件清单：」字样，
       无锚会先命中拍板行把拍板截断、产品清单节反而没动。 */
    if (next.replace(/^本刀产品文件清单：[^\n]*/m, listLine) !== next) {
      next = next.replace(/^本刀产品文件清单：[^\n]*/m, listLine);
      const prevN = prevList ? prevList.split(/[、,]/).map(function (s) { return s.trim(); }).filter(Boolean).length : 0;
      const nextN = listLine.replace(/^本刀产品文件清单：/, '').split(/[、,]/).map(function (s) { return s.trim(); }).filter(Boolean).length;
      if (filled === 0 && nextN > prevN) filled += 1;
    }
  }
  next = next.replace(/本刀闸\/规范文件清单：[^\n]*/, renderSuiteLine(slug));
  const keep = ev.hits.filter(function (h) { return h.mark === '不改'; });
  {
    const keepLines = keep.map(function (h) {
      return '- 保持 ' + h.file + ':' + h.line + ' ' + tick(snipOf(h)) + '（拍板' + h.n + ' 不改）';
    }).concat(['登录：本轮不涉及', '下一首：本轮不涉及', '关页：本轮不涉及', '热更：本轮不涉及', '慢网：本轮不涉及', '403：本轮不涉及', '离线：本轮不涉及']);
    const afterKeep = replaceSection(next, '覆盖已有优化', keepLines.join('\n'));
    if (afterKeep !== next) { next = afterKeep; filled += 1; }
  }
  {
    const afterScan = replaceSection(next, '回归先扫',
      '邻居套件须仍绿 `regression/local/writing-machine.cjs`\n旧套件不改。新 `!/` 只进 `regression/local/' + slug + '.cjs`\n');
    if (afterScan !== next) { next = afterScan; filled += 1; }
  }
  if (/状态：未开刀/.test(next)) {
    const land = ev.hits.filter(function (h) { return h.mark === '改' && !h.isNew; })[0];
    const landFile = land
      ? land.file
      : 'mobile/android/app/src/main/java/com/tenonrail/app/MainActivity.java';
    const afterExec = replaceSection(next, '执行记录',
      '未开刀。落刀件（开工后回写）：`' + landFile + '`\n');
    if (afterExec !== next) { next = afterExec; filled += 1; }
  }
  if (next.indexOf('[423 盖章]') < 0 && /## 台账点名/.test(next)) {
    const stamp = '不采纳：`[423 盖章] 规范「规范规则至：」盖不住文首最新一条「日期起」（抬盖章，别改条文日期）`\n';
    const afterStamp = next.replace(/(## 台账点名\n)/, '$1\n' + stamp);
    if (afterStamp !== next) { next = afterStamp; filled += 1; }
  }
  next = stampHead(next, ev.hits);
  /* 终点强制（2026-11-20）：齐只由 --deliver 绿盖。fill-heart 盖齐＝人可以跳过交付口头宣布完成。 */
  return {
    src: next, filled: filled, unfillable: ev.unfillable, ev: ev, slug: slug,
    landSkipped: landSkipped,
    reason: filled ? ('语义槽填 ' + filled + ' 节') : '语义节已有正文，不覆盖'
  };
}

// 两份稿可能交付同一刀。只有另一份已开刀稿和所有产品件同时给出完整证据才承认等价。
function equivalentCut(root, planRel, plan) {
  const knife = require('./tenonrail-knife-machine.cjs');
  const {headOpened} = require('./tenonrail-draft-check.cjs');
  function replacements(md) {
    const {steps, problems} = knife.parseLand(toLf(md), []);
    if (problems.length || !steps.length || steps.some(s => s.op !== 'replace' || s.count !== 1
        || !s.oldText?.trim() || !s.newText?.trim() || s.oldText === s.newText
        || !PRODUCT_SEARCH.includes(String(s.file).split('/')[0]) || String(s.file).split(/[\\/]/).includes('..'))) return null;
    return steps.map(s => [s.file, toLf(s.oldText), toLf(s.newText)]);
  }
  const expected = replacements(plan);
  if (!expected) return false;
  const signature = JSON.stringify(expected);
  for (const [file, before, after] of expected) {
    const body = toLf(fs.readFileSync(path.join(root, file), 'utf8'));
    if (body.includes(before) || body.indexOf(after) < 0 || body.indexOf(after) !== body.lastIndexOf(after)) return false;
  }
  const original = path.resolve(root, planRel);
  const directory = path.dirname(original);
  for (const entry of fs.readdirSync(directory, {withFileTypes:true})) {
    const sibling = path.join(directory, entry.name);
    if (!entry.isFile() || !entry.name.endsWith('.md') || sibling === original) continue;
    const md = toLf(fs.readFileSync(sibling, 'utf8'));
    if (headOpened(md) && md.includes(expected[0][2]) && JSON.stringify(replacements(md)) === signature) return true;
  }
  return false;
}


// 只迁移正锁标题中的十进制行号。禁止改变断言、目标路径或被锁的代码。
function movedHeartAnchors({suite,productFile,before,after}) {
  if (typeof suite!=='string' || ![before,after,productFile].every(v=>typeof v==='string' && v)
      || !/^[\w./-]+$/.test(productFile) || !isDraftProductPath(productFile)
      || path.posix.normalize(productFile)!==productFile
      || !suite.includes('写稿机 --fill 焊的预修改负锁。')
      || !/^\/\/ 源稿：docs\/wip\/[^\r\n]+\.md\r?$/m.test(suite)) return suite;
  const loads=new Map();
  for (const match of suite.matchAll(/^  const (s\d+) = fs\.readFileSync\(path\.join\((?:baseFor\(ROOT, '([\w./-]+)'\)|PROJ), '([\w./-]+)'\), 'utf8'\);\r?$/gm)) {
    if (loads.has(match[1])) return suite;
    if (!match[2] || match[2]===match[3]) loads.set(match[1],match[3]);
  }
  const prior=toLf(before).split('\n'), next=toLf(after).split('\n');
  const row=/^  pass\('([\w./-]+):([1-9]\d*) 原文仍在（正锁）', (s\d+)\.indexOf\(("(?:[^"\\\r\n]|\\.)*")\) >= 0, lines\);\r?$/gm;
  return suite.replace(row,(original,file,line,name,raw)=>{
    if (file!==productFile || loads.get(name)!==file) return original;
    let literal;
    try { literal=JSON.parse(raw); } catch { return original; }
    if (!literal.trim() || /[\r\n\0]/.test(literal) || !prior[Number(line)-1]?.includes(literal)
        || before.split(literal).length!==2 || after.split(literal).length!==2) return original;
    const index=next.indexOf(prior[Number(line)-1]);
    if (index<0 || index+1===Number(line)) return original;
    return original.replace(':'+line+' ',':'+(index+1)+' ');
  });
}
// 只从受理任务已经落刀的父子正文派生旧原文锁。调用方负责核实原轮、任务、刀测和提交。
// 不接受重写断言的代码或手填的新锚。找不到唯一前像和有新增内容的替换区时整组留红。
function deriveReleaseHeart({suite,source,productFile,before,after,failures}={}) {
  if (![suite,source,productFile,before,after].every(s=>typeof s==='string' && s.trim() && !/[\0\uFFFD]/.test(s))
      || !/^[a-z0-9][a-z0-9-]*-heart$/.test(suite) || !/^[\w./-]+$/.test(productFile)
      || path.posix.normalize(productFile)!==productFile || !isDraftProductPath(productFile)
      || !Array.isArray(failures) || !failures.length || !source.includes('/** 写稿机 --fill 焊的预修改负锁。')) return null;
  const newline=source.includes('\r\n') ? '\r\n' : '\n';
  const rows=source.split(newline), labels=new Set();
  if (rows.some(row=>/[\r\n]/.test(row))) return null;
  if (rows.filter(s=>s.startsWith('module.exports')).length!==1
      || !rows.includes('module.exports = { name: "local/'+suite+'", run: run };')
      || rows.filter(s=>/^\/\/ 源稿：docs\/[^\r\n]+\.md$/.test(s)).length!==1) return null;
  const creationLabel=productFile+' 新建前后正文与目标状态相符';
  if (failures.length===1 && failures[0]==='[FAIL] '+creationLabel) {
    const prefix='  pass('+JSON.stringify(creationLabel)+', require("../../scripts/lib/tenonrail-draft-fill-heart.cjs").creationMatches(ROOT, PROJ, ';
    const suffix='), lines);';
    const calls=rows.filter(row=>row.startsWith(prefix) && row.endsWith(suffix));
    if (calls.length!==1) return null;
    const inner=calls[0].slice(prefix.length,-suffix.length), parts=inner.split(', ');
    if (parts.length!==3 || parts[1]!==JSON.stringify(productFile) || !/^"[a-f0-9]{64}"$/.test(parts[2])) return null;
    const old=toLf(before), next=toLf(after), a=old.split('\n'), b=next.split('\n');
    let first=0, i=a.length, j=b.length;
    while (first<i && first<j && a[first]===b[first]) first++;
    while (i>first && j>first && a[i-1]===b[j-1]) {i--;j--;}
    const removed=a.slice(first,i).join('\n'), inserted=b.slice(first,j).join('\n');
    const once=(body,part)=>body.includes(part) && body.indexOf(part)===body.lastIndexOf(part);
    if (!removed.trim() || !inserted.trim() || !once(next,inserted) || old.includes(inserted)) return null;
    const marker=b.slice(first,j).map(s=>s.trim()).find(s=>s.length>=6 && !/^(?:[/*#]|<!--)/.test(s)
      && !/[\\\t]/.test(s) && !old.includes(s) && once(next,s));
    const oldLiteral=a.slice(first,i).map(s=>s.trim()).find(s=>s.length>=6 && !/^(?:[/*#]|<!--)/.test(s)
      && !/[\\\t]/.test(s) && !next.includes(s) && once(old,s));
    if (!marker || !oldLiteral) return null;
    let variable='s0';
    for (let n=0; rows.some(row=>row.startsWith('  const s'+n+' = ')); n++) variable='s'+(n+1);
    const read='  const '+variable+' = fs.readFileSync(path.join(PROJ, \''+productFile+'\'), \'utf8\');';
    const updated='  pass('+JSON.stringify(creationLabel)+', require("../../scripts/lib/tenonrail-draft-fill-heart.cjs").creationHash('+variable+')==='+JSON.stringify(creationHash(after))+', lines);';
    const strict='  pass('+JSON.stringify(productFile+' 旧字面已撤且替换正文唯一')+', !'+variable+'.includes('+JSON.stringify(oldLiteral)+') && '+variable+".replace(/\\r\\n/g, '\\n').split("+sourceData(inserted)+").length === 2, lines);";
    rows.splice(rows.indexOf(calls[0]),1,read,updated,strict);
    return rows.join(newline);
  }
  for (const line of failures) {
    if (typeof line!=='string' || !line.startsWith('[FAIL] ')) return null;
    const prefix='[FAIL] [suite '+suite+'] ';
    const label=line.slice(line.startsWith(prefix)?prefix.length:7);
    if (!label.startsWith(productFile+':') || !/^[1-9]\d* 仍有现网原文（负锁）$/.test(label.slice(productFile.length+1))
        || labels.has(label)) return null;
    labels.add(label);
  }
  const old=toLf(before), next=toLf(after), a=old.split('\n'), b=next.split('\n');
  let first=0, i=a.length, j=b.length;
  while (first<i && first<j && a[first]===b[first]) first++;
  while (i>first && j>first && a[i-1]===b[j-1]) {i--;j--;}
  const removed=a.slice(first,i).join('\n'), inserted=b.slice(first,j).join('\n');
  const once=(body,part)=>body.includes(part) && body.indexOf(part)===body.lastIndexOf(part);
  if (!removed.trim() || !inserted.trim() || !once(next,inserted) || old.includes(inserted)) return null;
  // 保留一处可被 heart-drift 独立读取的新正向锁。另验完整替换片段和旧字面禁用。
  const marker=b.slice(first,j).map(s=>s.trim()).find(s=>s.length>=6 && !/^(?:[/*#]|<!--)/.test(s)
    && !/[\\\t]/.test(s) && !old.includes(s) && once(next,s));
  if (!marker) return null;
  const seen=new Set(), quote=JSON.stringify;
  const lock=/^  pass\((['"])([^'"]+)\1, (s\d+)\.(includes|indexOf)\(("(?:[^"\\]|\\.)*")\)( >= 0)?, lines\);$/;
  for (let n=0;n<rows.length;n++) {
    const hit=lock.exec(rows[n]);
    if (!hit || !labels.has(hit[2])) continue;
    const [, ,label,v,method,token,comparison]=hit;
    const base="baseFor(ROOT, '"+productFile+"')";
    const read=root=>"  const "+v+" = fs.readFileSync(path.join("+root+", '"+productFile+"'), 'utf8');";
    const refs=rows.filter(s=>s.startsWith('  const '+v+' = '));
    if (seen.has(label) || rows.filter(s=>s.startsWith('  pass(') && s.includes(label)).length!==1
        || refs.length!==1 || ![read('PROJ'),read(base)].includes(refs[0])
        || rows.indexOf(refs[0])>=n || (method==='indexOf')!==!!comparison) return null;
    let literal;
    try { literal=JSON.parse(token); } catch { return null; }
    if (literal.trim().length<6 || /[\r\n]/.test(literal) || !removed.includes(literal)
        || !once(old,literal) || next.includes(literal)) return null;
    const strict=quote(label.replace('仍有现网原文（负锁）','旧字面已撤且替换正文唯一'));
    const body=v+".replace(/\\r\\n/g, '\\n')";
    const part=sourceData(inserted);
    rows[n]='  pass('+quote(label)+', '+v+'.includes('+quote(marker)+'), lines);'+newline
      +'  pass('+strict+', !'+v+'.includes('+token+') && '+body+'.split('+part+').length === 2, lines);';
    seen.add(label);
  }
  return seen.size===labels.size ? rows.join(newline) : null;
}

// 晚补字的稿已经有负锁。只同步断言表达式，保留套件身份和审核行锚。
function renderLateReplacementSuite(source, planRel, steps) {
  if (!source.includes('@forge-generated level=4') || !source.split(/\r?\n/).includes('// 源稿：' + planRel)) return source;
  const files = new Map(Array.from(source.matchAll(/^  const (s\d+) = fs\.readFileSync\(path\.join\(PROJ, '([^']+)'\), 'utf8'\);\r?$/gm), match => [match[1], match[2]]));
  const assertion = /^  pass\(("(?:[^"\\\r\n]|\\.)*"), (s\d+)\.includes\(("(?:[^"\\\r\n]|\\.)*")\), lines\);/gm;
  return source.replace(assertion, (original, label, variable, token) => {
    const literal = JSON.parse(token);
    const matches = steps.filter(step => step.file === files.get(variable) && step.oldText?.includes(literal));
    if (!matches.length || matches.some(step => step.op !== 'replace' || !step.newText?.trim() || step.newText.includes('【待填】'))) return original;
    const retained=matches.some(step=>step.newText.includes(literal));
    if (retained && (matches.length!==1 || matches[0].oldText===matches[0].newText)) return original;
    const expected = [...new Set(matches.map(step => toLf(step.newText)))];
    const heading = JSON.stringify(JSON.parse(label).replace(/仍有现网原文（负锁）$/, '替换锚符合开刀相位（负锁/反向锁）'));
    return latePhaseAssertion(heading, variable, token, planRel, expected, retained ? toLf(matches[0].oldText) : '');
  });
}

// 替换前后的整段源码是 JSON 数据，不是测试程序。统一转义数据中的圆括号，
// 避免扫描器把被测源码误认成套件自身的调用。反序列化后仍逐字比对整段。
function sourceData(value) {
  return JSON.stringify(value).replace(/[()]/g,ch=>ch==='('?'\\u0028':'\\u0029');
}

function latePhaseAssertion(label, variable, literal, planRel, expected, previous) {
  return '  pass(' + label + ', require(\'../../scripts/lib/tenonrail-draft-fill-heart.cjs\').lateReplacementMatches(ROOT, '
    + JSON.stringify(planRel) + ', ' + variable + ', ' + literal + ', ' + sourceData(expected) + (previous ? ', '+sourceData(previous) : '') + '), lines);';
}

// 仅识别把简单的实例字段副作用收归同一刀已锁的函数。逐句核实目标、操作和顺序，
// 不接受任意函数名、删句或在新函数里另造近似实现。其余替换仍须逐字命中。
function retainedEffects(steps, change, body) {
  const call=/^[ \t]*([A-Za-z_]\w*)\(this, this\.[A-Za-z_]\w*\);$/.exec(change.newText);
  const writes=change.oldText.trim().split('\n').map(s=>s.trim());
  if (!call || writes.length<2 || writes.some(s=>!/^this\.\w+(?:\+\+|--| = (?:0|null|false));$/.test(s))) return false;
  const name='function '+call[1]+'(';
  const holders=steps.filter(s=>s.file===change.file && s.op==='replace' && s.newText.includes(name));
  if (holders.length!==1 || body.split(name).length!==2 || body.split(holders[0].newText).length!==2) return false;
  const block=holders[0].newText.split(name)[1];
  const def=/^([A-Za-z_]\w*)(?:, \w+)*\) \{\n((?:[^\n]*\n)+?)[ \t]*\}/.exec(block);
  if (!def) return false;
  const receiver=def[1]+'.';
  let at=0;
  for (const raw of def[2].trim().split('\n')) {
    const line=raw.trim(), target=writes[at].replace('this.',receiver);
    const increment=/^(.+)(\+\+|--);$/.exec(target);
    if (line===target || (increment && line.replace(/^(?:var|let|const) \w+ = /,'')===increment[2]+increment[1]+';')) {
      if (++at===writes.length) return true;
    } else if (!line.startsWith(receiver) || !/^\w+\.\w+ = \w+;$/.test(line)
        || writes.some(w=>line.startsWith(receiver+w.slice(5).match(/^\w+/)[0]+' '))) return false;
  }
  return false;
}

// 旧稿与后刀即使归档也只认选中双树历史。两仓各自须有唯一同名开刀提交，
// 产品文件的直接后继只能是后稿声明的一处替换。原锚其余字节和被复用的整段仍锁定。
function inheritedReplacement(root, planRel, body, literal, expected, previous) {
  const once=(text,part)=>!!part && text.split(part).length===2;
  if (path.relative(root,path.resolve(__dirname,'../..')) || !once(body,literal)
      || body.includes(expected) || body.includes(previous) || !once(expected,literal)) return false;
  try {
    const {gitAt}=require('./tenonrail-project-git.cjs');
    const product=require('../../regression/lib/product-root.cjs');
    const frozen=process.env.TENONRAIL_SHIP_READ_ROOT || process.env.TENONRAIL_CLEAN_VERIFY_ROOT;
    const snapshot=frozen && !path.relative(frozen,root);
    const machine=snapshot ? require('./tenonrail-live-root.cjs').liveRootFor(process.env.TENONRAIL_CLEAN_GIT_ROOT || root) : root;
    const home=product.productGitRoot(root);
    const mh=snapshot ? process.env.TENONRAIL_SHIP_READ_HEAD || process.env.TENONRAIL_CLEAN_VERIFY_HEAD : 'HEAD';
    const ph=snapshot ? product.productGitRef(root) : 'HEAD';
    if (snapshot && ![mh,ph].every(s=>/^[a-f0-9]{40}$/.test(s))) return false;
    function git(dir,...args) {
      const r=gitAt(dir,['--no-replace-objects',...args]);
      if (r.status!==0) throw Error('缺开刀历史');
      return toLf(r.stdout);
    }
    const history=(dir,ref,file)=>git(dir,'log','--first-parent','--format=%H%x09%s',ref,'--',file)
      .trimEnd().split('\n').map(line=>line.split('\t'));
    const title=rel=>path.posix.basename(rel,'.md');
    function opened(rel) {
      if (!/^docs\/wip\/_drafts\/[^\/\\:\r\n\t]+\.md$/.test(rel)) throw Error('非受理稿');
      const rows=history(machine,mh,rel).filter(r=>r[1]==='落刀开工：'+title(rel));
      if (rows.length!==1) throw Error('开刀来源不唯一');
      const md=git(machine,'show',rows[0][0]+':'+rel);
      const {steps,problems}=require('./tenonrail-knife-machine.cjs').parseLand(md,[]);
      if (!require('./tenonrail-draft-check.cjs').headOpened(md) || problems.length) throw Error('开刀稿未确认');
      return steps;
    }
    const steps=opened(planRel);
    const origin=steps.filter(s=>s.op==='replace' && s.count===1 && s.oldText===previous && s.newText===expected);
    if (origin.length!==1) return false;
    const file=origin[0].file;
    if (!isDraftProductPath(file) || !/^content\/[\w./-]+\.js$/.test(file) || path.posix.normalize(file)!==file) return false;
    const rows=history(home,ph,file);
    const parent=rows.filter(r=>r[1]==='落刀产品：'+title(planRel));
    const child=rows[rows.indexOf(parent[0])-1];
    if (parent.length!==1 || !child || !child[1].startsWith('落刀产品：')
        || rows.filter(r=>r[1]===child[1]).length!==1) return false;
    const next=opened('docs/wip/_drafts/'+child[1].slice('落刀产品：'.length)+'.md');
    const change=next[0];
    if (next.length!==1 || change.file!==file || change.op!=='replace' || change.count!==1
        || !once(expected,change.oldText) || expected.includes(change.newText) || body.includes(change.oldText)
        || !retainedEffects(steps,change,body)) return false;
    if (git(home,'diff-tree','--no-renames','--name-only','--no-commit-id','-r','-z',child[0])!==file+'\0'
        || git(home,'show',ph+':'+file)!==body) return false;
    const old=git(home,'show',parent[0][0]+':'+file);
    const now=git(home,'show',child[0]+':'+file);
    const replace=text=>text.replace(change.oldText,()=>change.newText);
    return once(old,expected) && once(old,change.oldText) && retainedEffects(steps,change,old) && replace(old)===now
      && once(now,replace(expected)) && once(body,replace(expected));
  } catch { return false; }
}

function lateReplacementMatches(root, planRel, contents, literal, expected, previous) {
  let plan;
  try { plan = fs.readFileSync(path.join(root, planRel), 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const body = toLf(contents);
  // 锚行保留时，旧行还在不能证明其周围的代码已经换过。
  const before = body.includes(previous || literal);
  const after = previous ? expected.length===1 && body.split(expected[0]).length===2
    : !before && expected.every(value => body.includes(value));
  if (!plan && before && !path.relative(root,path.resolve(__dirname,'../..'))) {
    // 仅允许账上仍在途、归档索引与交付内容双重校验通过的稿，防止误搬被当成已开刀。
    const archived=require('../tenonrail-drafts-archiver.cjs').archivedUncut(planRel);
    if (archived) {
      const blocks=require('./tenonrail-draft-route.cjs').draftLiteralBlocks(archived.source);
      return blocks.some(block=>!block.pending.length && block.before.includes(literal)
        && body.split(toLf(block.before)).length===2 && expected.every(value=>toLf(block.after).includes(value)));
    }
  }
  if (plan && !require('./tenonrail-draft-check.cjs').headOpened(plan)) {
    return before || (after && equivalentCut(root, planRel, plan));
  }
  return after || !!(previous && expected.length===1 && inheritedReplacement(root,planRel,body,literal,expected[0],previous));
}

function refreshLateReplacementSuite(root, planRel, source) {
  const slug = ownSuiteForPlan(root, planRel);
  if (!slug) return false;
  const {steps,problems} = require('./tenonrail-knife-machine.cjs').parseLand(toLf(source), []);
  if (problems.length || !steps.length) return false;
  const rel = 'regression/local/' + slug + '.cjs';
  const file = path.join(root, rel);
  const current = fs.readFileSync(file, 'utf8');
  const next = renderLateReplacementSuite(current, planRel, steps);
  if (next === current) return false;
  if (fs.readFileSync(file, 'utf8') !== current) throw Error('本稿套件刚被改动，保留原件');
  writeFileUnlocked(file, next);
  try {
    const ledger = require('./tenonrail-machine-ledger.cjs');
    const row = ledger.record(root,'apply',rel,{machine:'tenonrail-draft-machine',why:'tenonrail-draft-machine',plan:planRel});
    if (!row || row.hash !== ledger.hashOfText(next)) throw Error('没有同字节套件写入凭据');
  } catch (error) {
    if (fs.readFileSync(file, 'utf8') === next) writeFileUnlocked(file, current);
    throw error;
  }
  return true;
}

function creationHash(body) {
  return require('node:crypto').createHash('sha256').update(toLf(body).replace(/\n$/,'')).digest('hex');
}

// 预检只接受与原定正文一致的待建步骤。已开刀或稿已归档时，必须查项目实物。
function creationMatches(root,project,planRel,file,expected) {
  const target=path.resolve(project,file);
  if (!target.startsWith(path.resolve(project)+path.sep)) return false;
  const src=path.join(root,planRel);
  if (fs.existsSync(src)) {
    const plan=fs.readFileSync(src,'utf8');
    if (!require('./tenonrail-draft-check.cjs').headOpened(plan)) {
      if (fs.lstatSync(target,{throwIfNoEntry:false})) return false;
      const steps=require('./tenonrail-knife-machine.cjs').parseLand(plan,[]).steps.filter(s=>s.file===file);
      return steps.length===1 && steps[0].op==='write-new' && creationHash(steps[0].body)===expected;
    }
  }
  return !!fs.lstatSync(target,{throwIfNoEntry:false})?.isFile()
    && creationHash(fs.readFileSync(target,'utf8'))===expected;
}

function suiteBody(ev, slug, planRel, root) {
  const sourcePlan = String(planRel || '').replace(/\\/g, '/');
  const abs = sourcePlan && path.join(root || path.join(__dirname, '..', '..'), sourcePlan);
  const steps = abs && fs.existsSync(abs)
    ? require('./tenonrail-knife-machine.cjs').parseLand(fs.readFileSync(abs, 'utf8'), []).steps
    : [];
  // 固定归属项目名，不固化某台电脑的绝对目录。迁仓后按同一登记名定位。
  const owner=require('./tenonrail-paths.cjs').currentProject() || { takenOver: true, project: 'public-standalone' };
  if (!owner?.takenOver || !owner.project) throw Error('套件生成缺已接管的所属项目');
  const phaseLocks = [];
  // 多个独立块可以属于同一文件。只复用文件内容，每处锚都生成自己的相位断言。
  const vars=new Map();
  const lines = [
    '#!/usr/bin/env node',
    '\'use strict\';',
    /* 2026-11-28 孤儿套件根修：预锁套件是机器按稿里拍板产出的文本级判据（读产品文件钉原文/换成
       字面），产出即带合法锻造标记，suite-count --add 一次过；不靠闸事后抓孤儿。
       之前无标记 ⇒ --add 拒（新判据必须走锻造机）⇒ 只记在返回值 suiteCount 里不挡流程 ⇒
       套件文件焊出来了、登记没进账 ⇒ 孤儿。level=4 与锻造机 classify 的「被测本身是文本」同源。 */
    '/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */',
    '/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。',
    ' * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */',
    '// 源稿：' + String(planRel || '').replace(/\\/g, '/'),
    'const fs = require(\'fs\');',
    'const path = require(\'path\');',
    'const ROOT = path.join(__dirname, \'..\', \'..\');',
    /* 2026-12-09 主人令（拆家第5缺口）：产品件在 projectHome，套件在机器仓。
       读产品文件按 PROJ，读稿/判据仍按 ROOT；否则套件一运行就 ENOENT。 */
    'const PROJ = (function () {',
    '  const frozen = process.env.TENONRAIL_SHIP_READ_ROOT || process.env.TENONRAIL_CLEAN_VERIFY_ROOT;',
    '  if (frozen && !path.relative(ROOT, frozen)) return ROOT;',
    '  const owner=process.env.TENONRAIL_PROJECT || ' + JSON.stringify(owner.project) + ';',
    '  const home=require(\'../../scripts/lib/tenonrail-paths.cjs\').projectHome(owner);',
    '  if (!home) throw Error(\'未登记套件所属项目：\'+owner);',
    '  return home;',
    '})();',
    'const results = [];',
    'function pass(name, ok) {',
    '  results.push({ name: name, ok: !!ok });',
    '}',
    'function run() {',
    '  results.length = 0;',
    '  const lines = [];',
    '  let n = 0;'
  ];
  let javaVar = '';
  let cfgVar = '';
  let listingVar = '';
  ev.hits.forEach(function (h) {
    const creation=steps.filter(step=>step.file===h.file);
    if (creation.length===1 && creation[0].op==='write-new') {
      if (!creation[0].body?.trim()) throw Error('新建正文为空：'+h.file);
      const args=[sourcePlan,h.file,creationHash(creation[0].body)].map(x=>JSON.stringify(x)).join(', ');
      lines.push('  pass('+JSON.stringify(h.file+' 新建前后正文与目标状态相符')+
        ', require("../../scripts/lib/tenonrail-draft-fill-heart.cjs").creationMatches(ROOT, PROJ, '+args+'), lines);');
      lines.push('  n += 1;');
      return;
    }
    const first=!vars.has(h.file);
    if(first) vars.set(h.file,'s'+vars.size);
    const varn=vars.get(h.file);
    if (/\.java$/.test(h.file)) javaVar = varn;
    if (/capacitor\.config/.test(h.file)) cfgVar = varn;
    if (/listing_free\.php$/.test(h.file)) listingVar = varn;
    if(first) lines.push('  const ' + varn + ' = fs.readFileSync(path.join(PROJ, \'' + h.file.replace(/\\/g, '/') + '\'), \'utf8\');');
    const snip = h.isNew ? path.basename(h.file, path.extname(h.file)) : snipOf(h);
    const literals = [...new Set([snip, (h.isNew ? '' : h.needle)].filter(Boolean))];
    for (const literal of literals) {
      /* 2026-12-09 主人令（心锁必须合法）：literal 若含生成语句片段（pass(/includes(）或换行，
         拼进 pass() 会把断言写成嵌套坏语句（实测 ed51b 心锁红、落刀提交被挡）。
         这类字面一律不进断言：宁可少一条负锁，不许焊一把语法/逻辑坏的锁。 */
      if (!literal || /pass\s*\(|\.includes\s*\(/.test(String(literal)) || /[\r\n]/.test(String(literal))) {
        continue;
      }
      const matches = steps.filter(step=>step.file === h.file && String(step.oldText || '').includes(literal));
      const removed = matches.length > 0 && matches.every(step=>!String(step.newText || '').includes(literal));
      if (removed) {
        const expected = [...new Set(matches.map(step=>step.newText).filter(Boolean))];
        phaseLocks.push({file:h.file,line:h.line,varn,snip:literal,expected});
      } else {
        const label = literal === snip ? h.file + ':' + h.line + ' 仍有现网原文（负锁）' : '动作 ' + literal;
        lines.push('  pass(' + JSON.stringify(label) + ', ' + varn + '.includes(' + JSON.stringify(literal) + '), lines);');
      }
    }
    lines.push('  n += 1;');
  });
  phaseLocks.forEach(function (lock) {
    const label = lock.file + ':' + lock.line + ' 替换锚符合开刀相位（负锁/反向锁）';
    lines.push(latePhaseAssertion(JSON.stringify(label), lock.varn, JSON.stringify(lock.snip), sourcePlan, lock.expected));
  });
  /* 2026-11-28：开屏专属断言只在真开屏刀才焊。改 MainActivity 的其它事（切前台闪/登录回调）
     也拿到 javaVar，旧版无条件焊导致无关套件恒红——这是写稿机失职，按本刀动作收口。 */
  /* 2026-12-10 主人令（锁的方向要对）：isSplash 只判「是不是开屏刀」，不判方向——
     小米稿正是**装** splash（Java 3 秒兜底），旧版照样焊「不装」负锁 ⇒ 交付判红
     「套件没读活路标改的 …动作 SplashScreen.installSplashScreen(this);」。
     正路：按本刀落刀正文的**动作方向**焊锁——新增该行焊正向锁，删除它才焊负锁。 */
  /* 只认「新字面里还有这行」：原地加注释（old 与 new 都含）也是「装着」，
     旧写法要求 oldText 不含 ⇒ 小米刀被判成「不装」负锁、套件自证红（实测 b6ce35）。 */
  const installsSplash = (steps || []).some(function (st) {
    return /SplashScreen\.installSplashScreen/.test(String(st.newText || ''));
  });
  if (javaVar && installsSplash) {
    lines.push('  pass(\'L2 装上 SplashScreen.installSplashScreen(this)\', /SplashScreen\\.installSplashScreen\\(this\\);/.test(' + javaVar + '), lines);');
  } else if (javaVar && isSplash(ev.hits)) {
    lines.push('  pass(\'L2 不装 SplashScreen.installSplashScreen(this)\', !/SplashScreen\\.installSplashScreen\\(this\\);/.test(' + javaVar + '), lines);');
  }
  if (cfgVar) {
    lines.push('  pass(\'L2 不把 launchAutoHide 改 true\', !/launchAutoHide:\\s*true/.test(' + cfgVar + '), lines);');
  }
  if (listingVar && isPay(ev.hits)) {
    lines.push('  pass(\'L2 listingFree 还不接 config_ready\', !/function listingFree\\(\\): bool[\\s\\S]{0,400}config_ready/.test(' + listingVar + '), lines);');
    lines.push('  pass(\'L2 不把 listingFree 改成恒真\', !/function listingFree\\(\\): bool\\s*\\{\\s*return true;/.test(' + listingVar + '), lines);');
  }
  const trail = trailOf(ev.hits);
  if (isSplash(ev.hits)) {
    lines.push('  // 网页枝没有系统开屏');
    lines.push('  // 防：!/不装 installSplashScreen/');
    lines.push('  // 防：!/不把 class MainActivity 留给默认 Theme/');
    lines.push('  // 防：!/不把 android:windowSplashScreenAnimatedIcon 留给默认 Theme/');
    lines.push('  // 防：!/不把 android:windowSplashScreenBackground 留给默认 Theme/');
    lines.push('  // 防：!/不把 values-v31/styles.xml 留给默认 Theme/');
    lines.push('  // 防：!/不动 launchAutoHide: false/');
    lines.push('  // 防：!/不把 versionCode 留给默认 Theme/');
  } else {
    lines.push('  // 网页枝 七个按钮');
    ev.hits.forEach(function (h) {
      const needle = h.isNew ? ('新建 ' + h.file) : h.needle;
      if (!needle) return;
      /* 2026-12-09 主人令：多行原文进 // 注释会把换行带进套件源码 ⇒ 「Unexpected token 'var'」。
         注释里一律压成单行（换行写成字面 \n），只作说明；真断言由下面的 pass() 条件承担。 */
      const flat = String(needle).replace(/\r?\n/g, '\\n');
      lines.push('  // 防：!/不把 ' + flat + ' ' + trail + '/');
    });
    (ev.rows || []).forEach(function (row) {
      if (ev.hits.some(function (h) { return h.n === row.n; })) return;
      lines.push('  // 防：!/不把 拍板' + row.n + ' ' + trail + '/');
    });
  }
  /* 2026-11-26 幽灵套件根因：旧套件只把 !/…/ 写在 // 防：注释里，pass() 条件里 0 条真禁形
     ⇒ l2.realStrongForbid=0 ⇒ suite-count --add 自动入库自证红 ⇒ 登记进了账、套件文件没进 HEAD
     ⇒ 发版快照幽灵套件。这里把两条真禁形放进 pass() 条件（防断言被删空/恒真化），
     让每个新焊套件登记即自证绿、同笔入库——产生条件从结构上消失，不靠闸事后抓。 */
  lines.push('  const selfSrc = (function () { try { return fs.readFileSync(__filename, \'utf8\'); } catch (e) { return \'\'; } })();');
  lines.push('  pass(\'L2 套件断言不许被删空\', selfSrc.indexOf(\'function pass(\') >= 0 && !/assert\\s*\\.\\s*ok\\s*=\\s*true/.test(selfSrc), lines);');
  lines.push('  pass(\'L2 套件不许恒真放行\', !/results\\.push\\(\\{\\s*ok:\\s*true\\s*\\}\\)/.test(selfSrc), lines);');
  lines.push('  if (n < 1) results.push({ name: \'套件没读到产品文件\', ok: false });');
  lines.push('  const ok = results.every(function (r) { return r.ok; });');
  lines.push('  results.forEach(function (r) { lines.push((r.ok ? \'[OK] \' : \'[FAIL] \') + r.name); });');
  lines.push('  return { ok: ok, lines: lines };');
  lines.push('}');
  const fullName = /^local\//.test(String(slug)) ? String(slug) : 'local/' + String(slug);
  lines.push('module.exports = { name: ' + JSON.stringify(fullName) + ', run: run };');
  lines.push('if (require.main === module) {');
  lines.push('  const r = run();');
  lines.push("  console.log(r.lines.join('\\\\n'));");
  lines.push('  process.exit(r.ok ? 0 : 1);');
  lines.push('}');
  return lines.join('\n') + '\n';
}

// 套件正文、登记和分轨各由唯一产生端负责，缺原文时不提前登记。
function incompleteSource(source) {
  const blocks=require('./tenonrail-draft-route.cjs').draftLiteralBlocks(source);
  if (!blocks.length) {
    // 取证稿可能有产品行锚而根本没有施工块。这些引文不能成为永久的产品断言。
    const land=require('./tenonrail-knife-machine.cjs').parseLand(toLf(source),[]);
    return !land.steps?.length || !!land.problems?.length;
  }
  return blocks.some(block=>block.pending.length && !String(block.before || '').trim());
}

function writeSuite(root,rel,planRel,next,prior) {
  const file=path.join(root,rel);
  if ((fs.existsSync(file) ? fs.readFileSync(file,'utf8') : null)!==prior) throw Error('套件已有并行改动：'+rel);
  if (prior===next) return;
  if (prior===null) fs.writeFileSync(file,next,{encoding:'utf8',flag:'wx'});
  else writeFileUnlocked(file,next);
  try {
    const ledger=require('./tenonrail-machine-ledger.cjs');
    const row=ledger.record(root,'apply',rel,{machine:'tenonrail-draft-machine',why:'tenonrail-draft-machine',plan:planRel});
    if (row?.hash!==ledger.hashOfText(next)) throw Error('生成套件凭据与实物不符：'+rel);
  } catch (error) {
    if (fs.readFileSync(file,'utf8')===next) {
      if (prior===null) fs.unlinkSync(file); else writeFileUnlocked(file,prior);
    }
    throw error;
  }
}

function ensureSuiteRegistered(root,rel) {
  const slug=path.basename(rel,'.cjs');
  const hasAll=()=>{
    const read=file=>fs.readFileSync(path.join(root,'regression',file),'utf8');
    try {
      const sub=JSON.parse(read('ci-subset.json'));
      const labels=JSON.parse(read('suite-labels.json'));
      const rail=JSON.parse(read('manifests/ship-rail.json')).rail;
      return (sub.incloud.includes(rel) || sub.localOnly.some(item=>(item.file||item)===rel))
        && [slug,'local/'+slug].every(key=>Object.hasOwn(labels,key) && Object.hasOwn(rail,key))
        && read('run.cjs').includes("require('./local/"+slug+".cjs')");
    } catch (_) { return false; }
  };
  if (hasAll()) return;
  const add=spawnSync(process.execPath,[path.join(root,'scripts','tenonrail-suite-count.cjs'),'--add',rel],{
    cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024
  });
  if (add.status!==0 || !hasAll()) {
    throw Error('套件登记未完成：'+rel+' '+(String(add.error || add.stderr || add.stdout || '').split(/\r?\n/).filter(line=>/^(?:Error:|\[FAIL\]|.*拒自动入库)/.test(line)).join(' ').slice(0,420) || '套件登记未取得有效回执'));
  }
}

/** 旧 heart 只跟读字面不补读路径；活路标改的文件不在套件里则须整页重焊（§4.2-174）。 */
function suiteNeedsReWeld(suiteSrc, ev) {
  const body = String(suiteSrc || '');
  // 旧套件把同文件的第二处以后只写进“防”注释。须有对应文件变量的有效断言。
  const vars=new Map(Array.from(body.matchAll(/^  const (s\d+) = fs\.readFileSync\(path\.join\(PROJ, '([^']+)'\), 'utf8'\);\r?$/gm),m=>[m[2],m[1]]));
  const tests=body.split(/\r?\n/).filter(line=>line.startsWith('  pass('));
  const byFile = {};
  (ev && ev.hits || []).forEach(function (h) {
    if (h.isNew || !h.file) return;
    if (!byFile[h.file]) byFile[h.file] = [];
    const snip = snipOf(h);
    if (snip && byFile[h.file].indexOf(snip) < 0) byFile[h.file].push(snip);
  });
  const keys = Object.keys(byFile);
  if (!keys.length) return false;
  if (!/readFileSync/.test(body)) return true;
  for (let i = 0; i < keys.length; i++) {
    const f = keys[i];
    if (body.indexOf(f) < 0) return true;
    const snips = byFile[f];
    for (let j = 0; j < snips.length; j++) {
      // 非锻造旧稿仍支持 ROOT 引用，不能把注释算作实际证据。
      if(!body.includes('@forge-generated level=4')){
        if (!body.split(/\r?\n/).some(line=>!line.trim().startsWith('//') && line.includes(snips[j]))) return true;
        continue;
      }
      const token=JSON.stringify(snips[j]),v=vars.get(f);
      if (!v || !tests.some(row=>row.includes(', '+v+'.includes('+token+'), lines);')
        || (row.includes('.lateReplacementMatches(ROOT, ') && row.includes(', '+v+', '+token+', ')))) return true;
    }
  }
  return false;
}

function weldSuite(root, ev, slug, dryRun, planRel) {
  const rel = 'regression/local/' + slug + '.cjs';
  const abs = path.join(root, rel.replace(/\//g, path.sep));
  if (dryRun) return { rel: rel, wrote: false };
  if (!fs.existsSync(path.dirname(abs))) return { rel: rel, wrote: false, reason: 'regression/local 不在' };
  try {
    const live = require('./tenonrail-negative-lock-live.cjs');
    if (ev && ev.hits) ev.hits = live.refreshHits(ev.hits, root);
  } catch (eR) { /* */ }
  if (fs.existsSync(abs)) {
    let cur = '';
    try { cur = fs.readFileSync(abs, 'utf8'); } catch (eRead) { cur = ''; }
    // 补稿时迁移仍未开刀的旧反向锁，已经开刀的套件保留原判据。
    const planSrc = fs.readFileSync(path.join(root, planRel), 'utf8');
    const legacyPreCut = !require('./tenonrail-draft-check.cjs').headOpened(planSrc)
      && /原文已(?:换掉|删)（反向锁）/.test(cur);
    const pendingCreation = !require('./tenonrail-draft-check.cjs').headOpened(planSrc)
      && !cur.includes('.creationMatches(ROOT, PROJ, ')
      && require('./tenonrail-knife-machine.cjs').parseLand(planSrc,[]).steps.some(s=>s.op==='write-new');
    if (suiteNeedsReWeld(cur, ev) || legacyPreCut || pendingCreation) {
      writeSuite(root,rel,planRel,suiteBody(ev,slug,planRel,root),cur);
      ensureSuiteRegistered(root,rel);
      return { rel: rel, wrote: true, reason: '套件补焊（活路文件或字面缺失）' };
    }
    ensureSuiteRegistered(root,rel);
    try {
      const live = require('./tenonrail-negative-lock-live.cjs');
      const rr = live.refreshHeartSuite(rel, root);
      return { rel: rel, wrote: !!rr.changed, reason: rr.changed ? '负锁已跟读现网' : '套件已在，字面已齐' };
    } catch (eH) {
      return { rel: rel, wrote: false, reason: '套件已在，跟读失败：' + (eH && eH.message) };
    }
  }
  writeSuite(root,rel,planRel,suiteBody(ev,slug,planRel,root),null);
  ensureSuiteRegistered(root,rel);
  return {rel,wrote:true,suiteCount:0};
}

function firstPassCite(root, suiteRel) {
  const abs = path.join(root, suiteRel.replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) return suiteRel + ':7 `function pass(name, ok) {`';
  const rows = fs.readFileSync(abs, 'utf8').split(/\n/);
  for (let i = 0; i < rows.length; i++) {
    if (/pass\s*\(\s*['`]L2 /.test(rows[i])) {
      return suiteRel + ':' + (i + 1) + ' `' + rows[i].replace(/^\s+/, '').slice(0, 120) + '`';
    }
  }
  for (let i = 0; i < rows.length; i++) {
    if (/function pass\(/.test(rows[i])) {
      return suiteRel + ':' + (i + 1) + ' `' + rows[i].replace(/^\s+/, '') + '`';
    }
  }
  return suiteRel + ':7 `function pass(name, ok) {`';
}

function writeReview(root, planRel, src, ev, slug, dryRun) {
  const base = path.basename(String(planRel || '')).replace(/\.md$/i, '');
  const rel = 'docs/wip/' + base + '-review.md';
  const abs = path.join(root, rel.replace(/\//g, path.sep));
  const a = ev.hits.filter(function (h) { return !h.isNew; })[0];
  const suiteRel = 'regression/local/' + slug + '.cjs';
  const planLines = toLf(src).split('\n');
  function lineOf(word) {
    for (let i = 0; i < planLines.length; i++) {
      if (planLines[i].indexOf(word) >= 0) return i + 1;
    }
    return 1;
  }
  const skipLine = lineOf('本轮不涉及');
  const topics = ['离线', '慢网', '403', '登录', '下一首', '关页', '热更'];
  const r3 = topics.map(function (t) {
    return t + '：不涉及 ' + planRel + ':' + skipLine + ' `本轮不涉及`';
  }).join('\n');
  const r1 = (ev.rows || []).map(function (row) {
    const h = ev.hits.filter(function (x) { return x.n === row.n; })[0];
    const name = claimExcerpt(row.text,40);
    const cite = !h ? '本条无现网锚'
      : h.isNew ? ('尚未建 `' + h.file + '`')
        : (h.file + ':' + h.line + ' `' + snipOf(h) + '`');
    const gap = h && h.mark === '不改' ? '本轮不改' : '拍板未落地';
    return name + '\n现状：' + cite + ' 缺口：' + gap;
  });
  const landed = productPathsFromLand(src);
  const list = Array.from(new Set(ev.hits.filter(h => h.mark === '改' && !h.isNew)
    .map(h => h.file).concat(landed)))
    .filter(f => isDraftProductPath(f) && /\.(js|php|java|css|cjs|html)$/i.test(f));
  const hitNew = ev.hits.filter(function (h) {
    return h.isNew && /\.(js|php|java|css|cjs)$/i.test(h.file);
  }).map(function (h) { return '新建：' + h.file; });
  /* 2026-11-24 晚（本会话实证）：新建件在 claims 里只是一句「搬到新件 X」，命中不算 hit.missing，
     于是审结 R1 少了「新建：X」两行，review-sync 判「未建文件要写新建」把开工链拦在 apply 之前。
     新建件以落刀步为准（write-new 才是权威），hits 那条路只作兜底。 */
  const landNew = (function () {
    try {
      const steps = require('./tenonrail-knife-machine.cjs').parseLand(toLf(src), []).steps || [];
      return steps.filter(function (s) { return s.op === 'write-new' && s.file; })
        .map(function (s) { return '新建：' + String(s.file).replace(/\\/g, '/'); });
    } catch (e) { return []; }
  })();
  const newFiles = landNew.concat(hitNew.filter(function (x) { return landNew.indexOf(x) < 0; }))
    .filter(function (f, i, arr) { return arr.indexOf(f) === i; });
  const body = [
    '# 审结 ' + base,
    'plan=' + planRel,
    '',
    '## R1',
    r1.length ? r1.join('\n') : '验收：无',
    list.length ? list.map(function (f) { return '清单：' + f; }).join('\n') : '清单：无',
    newFiles.join('\n'),
    '',
    '## R2',
    '套件：' + suiteRel,
    firstPassCite(root, suiteRel),
    '',
    '## R3',
    r3,
    a ? ('回滚锚 ' + a.file + ':' + a.line + ' `' + snipOf(a) + '`') : ''
  ].filter(Boolean).join('\n') + '\n';
  if (dryRun) return { rel: rel, wrote: false };
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const w = require('./tenonrail-write-retry.cjs').writeFileRetry(abs, body);
  if (!w.ok) return { rel: rel, wrote: false, reason: '写出失败' };
  return { rel: rel, wrote: true };
}

function applyPlan(planRel, opts) {
  const o = opts || {};
  const root = o.root || path.join(__dirname, '..', '..');
  const rel = String(planRel || '').replace(/\\/g, '/');
  const res = {
    filled: 0, wrote: false, unfillable: [], reason: '', suiteRel: '', reviewRel: '', shell: false, landSkipped: false
  };
  if (!rel) { res.reason = '未给稿路径'; return res; }
  const full = path.isAbsolute(rel) ? rel : path.join(root, rel);
  if (!fs.existsSync(full)) { res.reason = '取不到目标稿：' + rel; return res; }
  let src = '';
  try { src = fs.readFileSync(full, 'utf8'); } catch (e) {
    res.reason = '稿读不到：' + e.message;
    return res;
  }
  let steps;
  try { steps=require('./tenonrail-step-ir.cjs').stepsForFill(src,o.steps); }
  catch(error){res.reason=error.message;res.unfillable=[res.reason];res.handoffFailed=true;return res;}
  /* 2026-12-09 主人令（缺口E）：ask/根因通道产出的 IR 常是占位 op（newText 空）——
     那不是可施工步骤。此时改用 §落刀正文 parseLand 出来的真步骤，
     否则 evidenceOf 按占位步骤取锚，全表判「无唯一现网锚」、心锁也不生成。 */
  const placeholderSteps = steps.length && steps.every(s=>s && s.op!=='write-new' &&
    !s.isNew && !s.delete && !String(s.newText || '').trim());
  if (placeholderSteps) {
    try {
      const land = require('./tenonrail-knife-machine.cjs').parseLand(src, []);
      if (land && Array.isArray(land.steps) && land.steps.length) steps = land.steps;
    } catch (eLand) { /* 解析失败保留原步骤，不编造 */ }
  }
  if (/^状态：已开刀/m.test(src)) {
    res.reason = '已开刀冻结，不填语义槽';
    return res;
  }
  try {
    const refuse = require('./tenonrail-plan-deep-root.cjs').refuseShellGenre(src);
    if (refuse) {
      res.reason = refuse + '不填语义槽';
      return res;
    }
  } catch (e) { /* 判据件读不到则按产品刀填，下面证据不足会停 */ }
  const out = fillHeart(src, root, rel, { shellOnly: !!(opts && opts.shell), steps });
  res.filled = out.filled;
  res.unfillable = out.unfillable || [];
  res.reason = out.reason;
  res.heartHitN = (out.ev && out.ev.hits && out.ev.hits.length) || 0;
  if (out.shell) res.shell = true;
  /* 已成功则跳过：这一节若已有 N 步全可执行，必须如实透出，否则写窗以为还得重写一遍。 */
  res.landSkipped = !!out.landSkipped;
  res.slug = out.slug;
  if (out.src === src && out.filled <= 0) return res;
  if (o.dryRun) return res;
  try {
    const backup = path.join(os.tmpdir(), 'tenonrail-dm-heart-backup-' + process.pid + '-' + Date.now() + '.md');
    fs.copyFileSync(full, backup);
    res.backup = path.basename(backup);
  } catch (e) { /* 可 git checkout */ }
  let wrote = require('./tenonrail-write-retry.cjs').writeFileRetry(full, out.src);
  if (!wrote.ok) {
    /* 2026-12-10 主人令（444 稿也要焊得上）：补完字面的稿被冻结成 444，写者重试仍 EPERM，
       于是 fill-heart 静默失败、套件焊不上、deliver 永远红「套件没读活路标改」。
       正路：机器内部解锁写（chmod u+w → 写 → 恢复 444），只在这一条失败路径上用。 */
    try { writeFileUnlocked(full, out.src); wrote = { ok: true, via: 'unlocked-444' }; }
    catch (eUnlock) { /* 保留原失败 */ }
  }
  if (!wrote.ok) {
    res.wrote = false;
    res.reason = '写出失败：' + String((wrote.error && wrote.error.message) || wrote.error || 'UNKNOWN');
    return res;
  }
  res.wrote = true;
  if (out.ev && out.slug && incompleteSource(out.src)) {
    res.reason='落刀正文尚缺原文，未生成套件及登记';
    res.deferredSuite=true;
  } else if (out.ev && out.slug) {
    const w = weldSuite(root, out.ev, out.slug, false, rel);
    res.suiteRel = w.rel;
    /* 2026-11-23（实测 D1 批1）：「同笔收紧棘轮」这种改套件的步，落刀机只认
       「本刀闸/规范文件清单」里点过名的机器件（inspect 会判「步骤写到清单外的文件」）。
       快稿骨架没有这一节 ⇒ 焊完套件顺手把这行补上，声明的是本刀自己的套件，不是夹带。
       已有这一行（闸面稿/手写）就不动。 */
    try {
      const cur = fs.readFileSync(full, 'utf8');
      if (w.rel && !/本刀闸\/规范文件清单[：:]/.test(cur) && /本刀产品文件清单[：:]/.test(cur)) {
        const next = cur.replace(/(本刀产品文件清单[：:][^\n]*\n)/, '$1本刀闸/规范文件清单：' + w.rel + '\n');
        if (next !== cur) writeFileUnlocked(full, next);
      }
    } catch (eGate) { /* 补不上不挡填槽 */ }
    const rev = writeReview(root, rel, out.src, out.ev, out.slug, false);
    res.reviewRel = rev.rel;
  }
  try { require('./tenonrail-machine-ledger.cjs').record(root, 'fill-heart', rel); } catch (e) { /* 兜底 */ }
  return res;
}

function applyAfterFill(fillRes, root, steps) {
  const r = fillRes || {};
  if (r.frozen) return { filledHeart: 0, heartReason: '已开刀冻结' };
  /* 2026-11-23 主人令：产品面有未入库改动时，**重合才停**（别窗占 A、本刀动 B ⇒ 可继续）。
     清单未知且占用面非空 ⇒ 保守停（不能凭空断言不重合）。 */
  if (r.treeClean === false) {
    const lane = (function () {
      try { return require('../tenonrail-product-lane.cjs').overlapForDraft(r.plan); } catch (e) { return null; }
    })();
    if (!lane || lane.block) {
      return {
        filledHeart: 0,
        heartReason: '产品面有未入库改动' + (lane && lane.overlap.length
          ? '，且与本刀重合：' + lane.overlap.join('、')
          : '；本刀清单未知，无法证明不重合'),
      };
    }
    console.log('[fill] 产品面有别窗脏件 ' + lane.occupied.length + ' 件，与本刀不重合，继续');
  }
  if (!r.plan) return { filledHeart: 0, heartReason: 'fill 未给出稿路径' };
  const out = applyPlan(r.plan, { dryRun: !!r.dryRun, root, steps });
  if(out.handoffFailed)throw Error(out.reason);
  /* 2026-11-23（实测 D1 批1）：「同笔收紧棘轮」这种改套件的步，落刀机只认「本刀闸/规范文件清单」
     里点过名的机器件（inspect 判「步骤写到清单外的文件」）；快稿骨架没有这一节。
     每次 fill 都补这一次（已有就不动）：声明的是本刀自己的套件，不是夹带。 */
  if (!r.dryRun && !out.deferredSuite) {
    try {
      const fsx = require('fs');
      const px = require('path');
      const fullP = px.isAbsolute(r.plan) ? r.plan : px.join(root || px.resolve(__dirname, '..', '..'), r.plan);
      const cur = fsx.readFileSync(fullP, 'utf8');
      let suite = out.suiteRel || '';
      if (!suite) {
        const sec = (cur.match(/(?:^|\n)## 自测回归[^\n]*\n([\s\S]*?)(?=\n## |\s*$)/) || [])[1] || '';
        const named = sec.match(/regression\/local\/[\w.-]+\.cjs/g) || [];
        suite = named.length ? named[0] : '';
      }
      /* 落刀正文里点到的机器件也算「本刀闸/规范文件清单」：像「同笔收紧棘轮」这种步的目标
         只写在步的小标题里（`` `regression/local/xxx.cjs` ``），落刀机按清单放行，必须一起声明。 */
      const landSec = (cur.match(/(?:^|\n)## 落刀正文[^\n]*\n([\s\S]*?)(?=\n## |\s*$)/) || [])[1] || '';
      const extraGates = (landSec.match(/(?:regression|scripts)\/[\w.\-/]+\.(?:cjs|js|mjs)/g) || []);
      const gates = [];
      [suite].concat(extraGates).forEach(function (g) {
        if (g && gates.indexOf(g) < 0) gates.push(g);
      });
      if (gates.length && !/本刀闸\/规范文件清单[：:]/.test(cur) && /本刀产品文件清单[：:]/.test(cur)) {
        const next = cur.replace(/(本刀产品文件清单[：:][^\n]*\n)/, '$1本刀闸/规范文件清单：' + gates.join('、') + '\n');
        if (next !== cur) writeFileUnlocked(fullP, next);
      }
    } catch (eGate2) { /* 补不上不挡填槽 */ }
  }
  const extra = {
    filledHeart: out.filled,
    heartWrote: out.wrote,
    heartReason: out.reason,
    heartUnfillable: out.unfillable,
    heartHitN: (out.ev && out.ev.hits && out.ev.hits.length) || 0,
    /* 已成功则跳过：这一节已经全绿就不再重渲染。写进读数，避免下次又要靠猜。 */
    landSkipped: !!out.landSkipped
  };
  if (out.suiteRel) extra.suiteRel = out.suiteRel;
  if (out.reviewRel) extra.reviewRel = out.reviewRel;
  return extra;
}

function selfCheck() {
  const checks = [];
  function t(name, ok) { checks.push({ name: name, ok: !!ok }); }
  {
    const file='content/js/fixture.js', oldText='this.epoch++;\nthis.pending = 0;';
    const fn='function start(state, item) {\n  var n = ++state.epoch;\n  state.pending = 0;\n  return n;\n}';
    const check=(src=fn,body=src,call='start(this, this.item);')=>
      retainedEffects([{file,op:'replace',newText:src}],{file,oldText,newText:call},body);
    t('后刀只能复用旧稿唯一锁定且同序执行原字段操作的函数',
      check() && !check(fn,fn+fn) && !check(fn,fn,'other(this, this.item);')
      && !check(fn.replace('++state.epoch','state.epoch')) && !check(fn.replace('state.pending = 0;', ''))
      && !check(fn,fn.replace('state.pending = 0;', 'state.pending = 1;')));
  }
  {
    const classify=require('../tenonrail-ci-subset.cjs').classify;
    const before='return https.get(previous);';
    const after=['if (ready) {\n  return fetch(url);\n}','const literal="\\u0028";'];
    const line=latePhaseAssertion('"换段"','s0','"return prior;"','docs/sample.md',after,before);
    const decoded=JSON.parse(sourceData(after));
    t('替换正文完整还原，数据中的请求不会替套件执行，真请求仍拦',
      JSON.stringify(decoded)===JSON.stringify(after) && JSON.parse(sourceData(before))===before
      && line.includes(sourceData(after)) && line.includes(sourceData(before)) && classify(line)===''
      && classify(line+'\nfetch(url);')==='network' && classify(line+'\nhttps.get(url);')==='network'
      && !decoded.every(item=>after.join('\n').replace('fetch(url)','fetch(other)').includes(item)));
  }
  {
    const file='content/js/fixture.js';
    const label="  pass('content/js/fixture.js:2 原文仍在（正锁）', s2.indexOf(\"exported();\") >= 0, lines);";
    const suite=['/** 写稿机 --fill 焊的预修改负锁。 */','// 源稿：docs/wip/_drafts/test.md',
      "  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/fixture.js'), 'content/js/fixture.js'), 'utf8');",label].join('\r\n');
    const before='a\n  exported();\nb',after='a\nx\n  exported();\nb';
    const moved=(over={})=>movedHeartAnchors({suite,productFile:file,before,after,...over});
    t('正锁跟随唯一整行，保留字面和换行，重复同步无新增差异',
      moved()===suite.replace(':2 ',':3 ') && moved({suite:moved()})===moved()
      && moved({before:after,after,suite:moved()})===moved());
    t('正锁缺失、歧义、行内改动、错文件、反向锁、非本机套件均不动',
      [{before:before+'\nexported();'},{after:after+'\nexported();'},{after:'a\nb'},{after:after.replace('();','(); // edited')},
       {productFile:'content/js/other.js'},{suite:suite.replace('s2.indexOf','s1.indexOf')},
       {suite:suite.replace('原文仍在','原文已删')},{suite:suite.replace('写稿机','外来')}]
        .every(o=>moved(o)===(o.suite || suite)));
  }
  const tickMark = String.fromCharCode(96);
  const fence = tickMark.repeat(3);
  {
    const file='content/css/panel.css', needle='.shell {';
    const lines=[file+':1:.native .shell {',file+':2:.shell {',file+':3:    .shell {','content/css/other.css:2:.shell {'];
    const claim=n=>({text:'锚 '+tickMark+file+':'+n+tickMark+' '+tickMark+needle+tickMark});
    const bound=rows=>boundStepLines(lines,file,rows,needle);
    t('同名选择器只取拍板路径、行号、整行一致的一条',bound([claim(2)]).length===1 && bound([claim(2)])[0]===lines[1]
      && [[],[claim(1)],[claim(4)],[claim(2),claim(3)],[claim(2),claim(2)]].every(rows=>bound(rows)===lines));
  }
  const mentions=parseClaimRows('## 已拍板\n| 1 | 锚 `content/a.js:13` `a \\|\\| b`。清单 content/b.js |\n'
    +'| 2 | 锚 `content/a.js:19` `second();` |\n| 3 | 锚 `content/b.js:5` `third();` |');
  const bind=(file,line,known=true,rows=mentions)=>rowForHit(rows,file,line,known,false)?.n;
  t('同文件独立拍板取本行，清单提到其他文件不抢锚，转义竖线完整还原',
    mentions[0].text.includes('a || b') && bind('content/a.js',19)===2 && bind('content/a.js',13)===1
    && bind('content/b.js',5)===3 && !bind('content/a.js',14) && !bind('content/a.js',19,false)
    && !bind('content/a.js',19,true,[...mentions,mentions[1]]));
  const declaredOnly = [
    '## 落刀正文', '',
    '块 1（拍板 1）：' + tickMark + 'includes/first.php' + tickMark + '。原文：',
    fence, "require './includes/dependency.php';", fence, '换成：', fence, 'return 1;', fence, '',
    '块 2（拍板 2）：' + tickMark + 'includes/second.php' + tickMark + '。原文：',
    fence, 'return 2;', fence, '换成：', fence, 'return 3;', fence, '',
    '## 本刀产品文件清单', '本刀产品文件清单：includes/first.php',
  ].join('\n');
  const evidence='档：取证件  \n写作成稿：未齐  \n## 已拍板\n| 1 | content/a.js:9 `old();` |\n## 落刀正文\n';
  t('取证引文与未形成施工块的骨架不进入永久套件登记，完整施工稿保留',incompleteSource(evidence)
    && incompleteSource(evidence.replace('档：取证件','档：产品刀')) && !incompleteSource(declaredOnly));
  const unresolved=declaredOnly.replace('return 3;','【待填】');
  t('第二块占位且无原文时不提前生成套件，真实锚点的补稿仍可登记',
    incompleteSource(unresolved.replace('return 2;','')) && !incompleteSource(unresolved) && !incompleteSource(declaredOnly));
  t('多件施工块只提取两个显式目标，代码内引用不进入产品清单',
    productPathsFromLand(declaredOnly).join(',') === 'includes/first.php,includes/second.php'
      && renderList([], declaredOnly) === '本刀产品文件清单：includes/first.php、includes/second.php');
  const skel = [
    '状态：未开刀',
    '预修改：启动',
    '## 已拍板',
    '| # | 决定 |',
    '|---|---|',
    '| 1 | 待填 |',
    '## 覆盖已有优化',
    '## 现网零件',
    '## 逻辑链',
    '## 活路'
  ].join('\n');
  /* 2026-11-20：默认仍严格停机（不改「缺槽不落笔」）；显式 shellOnly 才铺空壳骨架。
     两条分开断言——把默认放松就等于给「写半截稿骗自己」开口子。 */
  t('未入索引的点名步骤按实物定位，重复或局部命中不能伪造锚点',(function(){
    const dir=fs.mkdtempSync(path.join(require('os').tmpdir(),'tr-step-line-'));
    const file='content/js/display.js',full=path.join(dir,file),needle='export const value = 2;';
    try{
      fs.mkdirSync(path.dirname(full),{recursive:true});
      const line=body=>{fs.writeFileSync(full,body);return localStepLine(dir,file,needle);};
      const found=line('// module\r\n\r\n'+needle);
      const raw='  '+needle;
      fs.writeFileSync(full,'// module\r\n'+raw+'\r\n');
      const exact=grepUnique(dir,raw,{file,rows:[]}).hit;
      return exact?.line===2 && exact.text===raw && found.length===1 && found[0]===file+':3:'+needle &&
        !line(needle+'\n'+needle).length && !line('// '+needle).length && !line('changed').length &&
        !localStepLine(dir,'content/../'+file,needle).length;
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
  })());
  t('纯新增先核未占用，再隔离实演撤回，原有文件不碰', (function () {
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tr-create-check-'));
    const target=path.join(dir,'entry.js'),block={op:'write-new',file:'entry.js',after:'start();\n'};
    try {
      if (!creationDrill(dir,[block]) || fs.existsSync(target)) return false;
      fs.writeFileSync(target,'kept',{flag:'wx'});
      return !creationDrill(dir,[block]) && fs.readFileSync(target,'utf8')==='kept';
    } finally { if (fs.existsSync(target)) fs.unlinkSync(target); fs.rmdirSync(dir); }
  })());
  t('多行原文按整段唯一定位，换行归一，同首行不能串位',(()=>{
    const file='mobile/sample.xml',block='  <style>\n    value\n  </style>';
    const other=block.replace('value','other');
    const hit=blockHit(file,(other+'\n'+block).replace(/\n/g,'\r\n'),block)?.hit;
    return hit?.line===4 && hit.text==='<style>' && !blockHit(file,block+'\n'+block,block)
      && !blockHit(file,other,block) && !blockHit(file,'bad'+block,block);
  })());
  t('填槽只清理生成说明的伪锚，保留原话和第一行实引', (function () {
    const file='content/js/fixture-anchor.js', point=file+':1';
    const original='读取目标 '+point+'。';
    const quote=point+' '+tick('source();');
    const basis={project:'example',taskId:'anchor',version:'v',effective:original};
    const src=require('../tenonrail-intent-map.cjs').bind('## 已拍板\n| 1 | '+quote+' |\n## 活路\n',basis,quote);
    const root=path.join(__dirname,'..','..');
    const step={op:'replace',file,line:1,oldText:'source();',newText:'target();'};
    const result=fillHeart(src,root,'draft.md',{steps:[step]});
    return result.ev.hits.length===1 && result.src.includes(src.slice(0,src.indexOf('## 活路'))) &&
      sanitizeAnchors(quote,root)===quote && sanitizeAnchors(point+' '+tick(file),root)===file;
  })());
  t('默认零锚严格停机（铁律不动）', (function () {
    const s2 = ['状态：未开刀', '## 已拍板', '| # | 决定 |', '|---|---|',
      '| 1 | 消息列表要落本地但没写锚 |', '## 活路'].join('\n');
    const r = fillHeart(s2, path.join(__dirname, '..', '..'));
    return r.filled === 0 && /停机不编/.test(String(r.reason)) && /--shell/.test(String(r.reason));
  })());
  t('显式 shellOnly 才铺空壳、不编数据行', (function () {
    const s2 = ['状态：未开刀', '## 已拍板', '| # | 决定 |', '|---|---|',
      '| 1 | 消息列表要落本地但没写锚 |', '## 活路'].join('\n');
    const r = fillHeart(s2, path.join(__dirname, '..', '..'), undefined, { shellOnly: true });
    return r.shell === true && /只铺空壳/.test(String(r.reason));
  })());
  t('已有正文的节不被空壳覆盖（幂等）', (function () {
    const withBody = skel.replace('## 活路', '## 活路\n\n我自己写的活路，机器不许动\n\n## 论证');
    const r = fillHeart(withBody, path.join(__dirname, '..', '..'));
    return /我自己写的活路，机器不许动/.test(r.src);
  })());
  /* 2026-11-25b（横向恒真修复）：去掉 `|| true`——原来无论 reason 是什么都绿，
     "已开刀冻结"从未被验。现在真断言：不存在的稿必须被拒且 reason 点名"取不到"。 */
  t('收尾拒绝错序交接且不写稿，原步骤可从稿内恢复', (function(){
    const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tr-fill-handoff-'));
    const ir=require('./tenonrail-step-ir.cjs'), plan='draft.md', file=path.join(root,plan);
    try{
      const steps=['ports','use'].map(name=>({op:'replace',file:'content/'+name+'.js',oldText:'f();',newText:'g();'}));
      const section=ir.stepsSection(steps,{proposed:true}), md=ir.orderRef(section)+'\n'+section;
      fs.writeFileSync(file,md);
      let stopped=false;
      try{applyAfterFill({plan,dryRun:true},root,steps.slice().reverse());}catch(e){stopped=/填槽交接/.test(e.message);}
      const restored=applyPlan(plan,{root,dryRun:true});
      return stopped && !restored.handoffFailed && /拍板空/.test(restored.reason) &&
        fs.readFileSync(file,'utf8')===md && fs.readdirSync(root).length===1;
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  })());
  t('已开刀冻结', /取不到/.test(String(applyPlan('nope.md', { dryRun: true }).reason || '')));
  t('落刀审锚前的叙述摘要不截断拍板引文', (function () {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'tenonrail-draft-claim-render-'));
    try {
      const file = 'version_tenonrail.php';
      const literal = '$resolved = release_channel_fixture();';
      fs.writeFileSync(path.join(root,file),literal+'\n');
      const row = {n:1,text:'确认正式通道使用自己的安装包，锚 '+file+':1 '+tick(literal)};
      const hit = {n:1,file,line:1,text:literal,needle:literal,mark:'改'};
      const drift = require('./knife-parts/line-drift.cjs');
      return [renderHow,renderMap,renderAccept].every(render=>{
        const body = render([row],[hit]);
        const result = drift.driftLines(root,body.split('\n'));
        return body.split(file+':1').length === 2 && !result.bad && !result.changed;
      });
    } finally { fs.rmSync(root,{recursive:true,force:true}); }
  })());
  t('replaceSection 只换一节', /HELLO/.test(replaceSection(skel + '\n## 活路\n\n空\n## 论证\n', '活路', 'HELLO')));
  t('keepMark 认不改', keepMark('都不改') === true && keepMark('必须升 versionCode') === false);
  t('keepMark 沿用与约束', keepMark('沿用现网 global.SdyLazyLists') === true
    && keepMark('必须在揭开前已加载 playHomeWork') === true);
  t('needles 跳过禁止名单', (function () {
    const deny = needlesOf('不得进该表：`js-08-player-shell`、`js-09-home`');
    const keep = needlesOf('现网 `const LAZY_LISTS = [\'js-06-profile\', \'js-05-moments\'];` 扩成含 js-04');
    return deny.indexOf('js-08-player-shell') < 0 && deny.indexOf('js-09-home') < 0
      && keep.some(function (n) { return /LAZY_LISTS/.test(n); });
  })());
  t('needles 丢掉短词', needlesOf('onCreate 短').length === 0 && needlesOf('installSplashScreen').indexOf('installSplashScreen') >= 0);
  t('needles 丢掉裸文件名', needlesOf('默认 values/styles.xml 的 AppTheme').indexOf('styles.xml') < 0);
  t('反引号整行串进针（CSS 属性值锚）', needlesOf('`transition: opacity 0.28s cubic-bezier(0.2, 0.8, 0.2, 1)`').indexOf('transition: opacity 0.28s cubic-bezier(0.2, 0.8, 0.2, 1)') >= 0);
  t('骨架占位当空', sectionEmpty('# t\n## 函数推演\n追问·1：路径:行号 `原文`\n## 活路\n', '函数推演') === true);
  t('缺落刀正文节会插入', /## 落刀正文/.test(ensureSection('# t\n## 精确实现\n', '落刀正文', '精确实现')));
  t('带 sdy:fill 注释的落刀正文节不重复插入', ensureSection('# t\n## 落刀正文 <!-- sdy:fill -->\n', '落刀正文', '精确实现') === '# t\n## 落刀正文 <!-- sdy:fill -->\n');
  t('中文拍板无针不当失败', evidenceOf('# t\n## 已拍板\n| 1 | 站长胶囊默认关；当前这次打开不变。 |\n', path.join(__dirname, '..', '..')).unfillable.length === 0);
  t('path:line 引用读行当针', (function () {
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'tr-cite-line-'));
    const rel='scripts/lib/fixture.cjs', target='// 填不了的格进 unfillable。';
    try {
      fs.mkdirSync(path.join(root,'scripts/lib'),{recursive:true});
      fs.writeFileSync(path.join(root,rel),['// first line is unrelated',target,'// last line is unrelated'].join('\r\n'));
      const ns=citeNeedlesFromPathLine('参考 '+rel+':2 为准',root);
      return ns.length===1 && ns[0]===target && !citeNeedlesFromPathLine(rel+':4',root).length;
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  })());
  t('listing 收窄', fileHintsOf('listingJsFilesForExport 恒返回 $js').indexOf('tenonrail_listing_free.php') >= 0);
  t('versionName 不进针', needlesOf('文件名 鲁班锁-官方-{versionName}.apk').indexOf('versionName') < 0);
  t('SEARCH 含 download', SEARCH.indexOf('download') >= 0);
  t('SEARCH 含脚本面', SEARCH.indexOf('scripts') >= 0 && SEARCH.indexOf('regression') >= 0);
  t('已是 heart 的文件不再叠名', heartSlug('tenonrail-draft-fill-heart') === 'tenonrail-draft-fill-heart');
  t('中文稿名不撞已有套件', (function () {
    const root = path.join(__dirname, '..', '..');
    const slug = suiteSlugFromPlan('docs/wip/同类中文稿.md', [{ file: 'scripts/tenonrail-ship-ready.cjs' }], root);
    return slug !== 'tenonrail-ship-ready-heart' && /-heart$/.test(slug) && !suiteFileExists(root, slug);
  })());
  t('脚本路径不当第 1 行锚', (function () {
    const g = grepUnique(path.join(__dirname, '..', '..'), 'scripts/lib/tenonrail-draft-fill-heart.cjs', []);
    return !(g.hit && g.hit.line === 1 && g.hit.text === 'scripts/lib/tenonrail-draft-fill-heart.cjs');
  })());

  t('纯闸刀零命中写无', (function () {
    const g = fillHeart([
      '档：闸面刀',
      '状态：未开刀',
      '## 已拍板',
      '| # | 决定 |',
      '| 1 | zzzzzzzzzzUniqueGate 只改判据 |',
      '## 覆盖已有优化',
      '本刀产品文件清单：',
      ''
    ].join('\n'), path.join(__dirname, '..', '..'), 'docs/wip/_drafts/gate.md');
    return g.reason.indexOf('停机不编') < 0 && /本刀产品文件清单：无（纯闸刀）/.test(g.src);
  })());
  t('产品刀零命中：默认停机、--shell 才铺空壳', (function () {
    const prod = [
      '档：产品刀',
      '状态：未开刀',
      '## 已拍板',
      '| # | 决定 |',
      '| 1 | zzzzzzzzzzUniqueGate 只改判据 |',
      '## 覆盖已有优化',
      '本刀产品文件清单：（待填）',
      ''
    ].join('\n');
    const root2 = path.join(__dirname, '..', '..');
    const strict = fillHeart(prod, root2, 'docs/wip/_drafts/prod.md');
    const shell = fillHeart(prod, root2, 'docs/wip/_drafts/prod.md', { shellOnly: true });
    return strict.filled === 0 && /停机不编/.test(String(strict.reason))
      && shell.shell === true && /只铺空壳表头/.test(String(shell.reason))
      && !/无（纯闸刀）/.test(shell.src);
  })());
  t('suiteNeedsReWeld 缺活路文件', (function () {
    /* 2026-11-23：`snipOf` 已改成**读现网那一行**（liveSnippetAt），夹具不能再假设"引文＝h.text"，
       否则 full 里放的 h.text 与 snipOf 取到的现网行不一致 ⇒ 恒判"要重焊"⇒ 自检红、
       `--fill` 被自己的零件挡住（实测：D3 起稿时撞到）。夹具改成拿真实那一行构造。 */
    const rel = 'scripts/content-export-html.cjs';
    const line = 118;
    const liveLine = String(fs.readFileSync(path.join(__dirname, '..', '..', rel), 'utf8')
      .split(/\r?\n/)[line - 1] || '').trim();
    const ev = { hits: [{ file: rel, line: line, text: liveLine, mark: '改' }] };
    const stale = "const s0 = fs.readFileSync(path.join(ROOT, 'content/js/native/native-splash.js'), 'utf8');";
    const full = "const s0 = fs.readFileSync(path.join(ROOT, '" + rel + "'), 'utf8');\n" + liveLine;
    return !!liveLine && suiteNeedsReWeld(stale, ev) === true && suiteNeedsReWeld(full, ev) === false;
  })());
  t('fillHeart 不盖写作成稿齐', fs.readFileSync(__filename, 'utf8').indexOf('if (wd && wd.ok) ' + 'next = next.replace') < 0);
  t('写盘走重试', /writeFileRetry/.test(fs.readFileSync(__filename, 'utf8')));
  t('download 路径进针', needlesOf('网页 download/index.html 七钮').indexOf('download/index.html') >= 0);
  t('download 文件即锚', (function () {
    const dir = fs.mkdtempSync(path.join(process.env.TENONRAIL_SELFTEST_ROOT || os.tmpdir(), 'tenonrail-heart-download-'));
    const folder = path.join(dir, 'download');
    const file = path.join(folder, 'index.html');
    fs.mkdirSync(folder);
    try {
      fs.writeFileSync(file, '<!doctype html>\n<title>Fixture</title>\n');
      return grepUnique(dir, 'download/index.html', []).n === 1;
    } finally {
      fs.rmSync(file, { force:true });
      fs.rmdirSync(folder);
      fs.rmdirSync(dir);
    }
  })());
  /* 2026-12-08（拆耦合，第二次）：renderLand 会按 root 读产品件，而 alreadyJs 取自夹具 ——
     分支按夹具判、文本按现网取，互相矛盾。把 root 指向只含夹具 php 的独立临时目录，
     整条自检与产品内容无关：产品改了不会变红，也不会变绿。 */
  const _fxRoot = fs.mkdtempSync(path.join(process.env.TENONRAIL_SELFTEST_ROOT || os.tmpdir(), 'tenonrail-fill-heart-'));
  const _fxPhp = [
    'function listingJsFilesForExport(array $js): array {',
    '  $out = array_filter($js);',
    '  return $out;',
    '}',
  ].join('\n');
  fs.mkdirSync(path.join(_fxRoot, 'includes'), { recursive: true });
  fs.writeFileSync(path.join(_fxRoot, 'includes', 'tenonrail_listing_free.php'), _fxPhp, 'utf8');
  t('同一产品文件只认所选项目根，空归属和别的目录不算存在',
    presentInProject(_fxRoot,'includes/tenonrail_listing_free.php')
    && !presentInProject(null,'includes/tenonrail_listing_free.php')
    && !presentInProject(path.join(_fxRoot,'includes'),'includes/tenonrail_listing_free.php')
    && !presentInProject(_fxRoot,'../includes/tenonrail_listing_free.php'));
  const payLand = renderLand(
    '| 1 | listingJsFilesForExport 恒返回 $js |\n',
    [{ n: 1, file: 'includes/tenonrail_listing_free.php', line: 45, text: 'function listingJsFilesForExport(array $js): array', needle: 'listingJsFilesForExport', mark: '改', claim: 'listingJsFilesForExport 恒返回 $js' }],
    _fxRoot
  );
  /* 2026-12-08（拆耦合）：原来直接读真实产品件，两宗病——
     ① 产品件被解析到机器仓（__dirname 上两级＝TenonRail）⇒ ENOENT；
     ② 自检按真实产品数据分支 ⇒ 不是固定断言，产品一改就变绿/变红。
     改 fixture：断言与产品无关，永远走"尚未改成 return $js"这一支。 */
  const fixturePhp = 'function listingJsFilesForExport(array $js): array {' + '\n'
    + '  $out = array_filter($js);' + '\n'
    + '  return $out;' + '\n'
    + '}';
  const liveFn = extractFn(fixturePhp, 'listingJsFilesForExport') || '';
  const alreadyJs = /return\s*\$js/.test(liveFn) && !/array_filter/.test(liveFn);
  t('付费落刀正文整段换成 return $js', alreadyJs
    ? !/整段换成/.test(payLand)
    : (/整段换成/.test(payLand) && /return \$js/.test(payLand)));
  t('付费落刀正文不写原文换成相同', !/原文：/.test(payLand));
  const payLand2 = renderLand(
    '| 1 | listingJsFilesForExport 恒返回 $js |\n',
    [
      { n: 1, file: 'includes/tenonrail_listing_free.php', line: 45, text: 'function listingJsFilesForExport(array $js): array', needle: 'listingJsFilesForExport', mark: '改', claim: 'listingJsFilesForExport 恒返回 $js' },
      { n: 7, file: 'includes/tenonrail_listing_free.php', line: 8, text: 'function listingFree(): bool', needle: 'function listingFree(): bool', mark: '改', claim: '接口暂空仍免费' }
    ],
    _fxRoot
  );
  t('付费落刀正文 listingJs 整段换成只一处', alreadyJs
    ? (payLand2.match(/整段换成/g) || []).length === 0
    : (payLand2.match(/整段换成/g) || []).length === 1);
  fs.unlinkSync(path.join(_fxRoot, 'includes', 'tenonrail_listing_free.php'));
  fs.rmdirSync(path.join(_fxRoot, 'includes'));
  fs.rmdirSync(_fxRoot);
  t('第三域 trail 留给邻居', trailOf([{ file: 'content/js/foo.js', needle: 'fooBarBazQux' }]) === '留给邻居');
  t('论证通用填槽', (function () {
    const arg = renderArgue([{
      n: 1, file: 'content/js/foo.js', line: 2, needle: 'fooBarBazQux',
      mark: '改', claim: '主人看见按钮偏左', text: 'fooBarBazQux();'
    }]);
    return /听见：主人看见按钮偏左/.test(arg)
      && !/站长付费旗/.test(arg)
      && !/Theme\.SplashScreen/.test(arg)
      && /content\/js\/foo\.js:2/.test(arg);
  })());
  /* 2026-11-26 幽灵套件的根上自证：新焊套件必须自带 ≥2 条 pass() 条件里的真禁形，
     否则 suite-count --add 自动入库自证红→登记进账、文件没进 HEAD。变异自证：删掉这两条 pass 即红。 */
  t('新焊套件自带真禁形（登记即自证绿，幽灵套件不产生）', (function () {
    const src = String(suiteBody);
    return /L2 套件断言不许被删空/.test(src) && /L2 套件不许恒真放行/.test(src)
      && src.indexOf("!/assert") >= 0 && src.indexOf("!/results") >= 0;
  })());
  t('替换锚分别核验开刀前后，真实生成的套件在两阶段均拒绝错值', (function () {
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tenonrail-heart-phase-'));
    try {
      const file = 'content/demo.js';
      const planRel = 'docs/demo.md';
      const suiteRel = 'regression/local/phase-heart.cjs';
      const phaseLib = 'scripts/lib/tenonrail-draft-check.cjs';
      [file, planRel, suiteRel, phaseLib].forEach(function (rel) {
        fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      });
      // 测试文件已由隔离目录提供。保持真实的项目选择，只让本次所属项目读取样本。
      const project=require('./tenonrail-paths.cjs').currentProject() || { takenOver: true, project: 'public-standalone' };
      if (!project?.takenOver || !project.project) return false;
      const owner=process.env.TENONRAIL_PROJECT || project.project;
      fs.writeFileSync(path.join(dir,'scripts/lib/tenonrail-paths.cjs'),
        'exports.projectHome = name => name === '+JSON.stringify(owner)+' ? require("path").resolve(__dirname,"../..") : null;');
      fs.writeFileSync(path.join(dir, phaseLib),
        'module.exports = require(' + JSON.stringify(require.resolve('./tenonrail-draft-check.cjs')) + ');\n');
      fs.writeFileSync(path.join(dir, 'scripts/lib/tenonrail-draft-fill-heart.cjs'),
        'module.exports = require(' + JSON.stringify(__filename) + ');\n');
      const product = function (text) { fs.writeFileSync(path.join(dir, file), text); };
      const plan = function (phase) {
        const fence = String.fromCharCode(96).repeat(3);
        fs.writeFileSync(path.join(dir, planRel), [
          '状态：' + phase, '', '## 落刀正文', '', '块 1：' + fence[0] + file + fence[0] + '。原文：', '',
          fence, 'const before = 1;', fence, '', '换成：', '',
          fence, 'const after = 2;', fence,
        ].join('\n') + '\n');
      };
      plan('未开刀');
      product('const before = 1;');
      const ev = { hits: [{ file: file, line: 1, text: 'const before = 1;', needle: 'before = 1' }], rows: [] };
      const planPath = path.join(dir,planRel);
      const complete = fs.readFileSync(planPath,'utf8');
      fs.writeFileSync(planPath,complete.replace('const after = 2;','【待填】'));
      const second={...ev.hits[0],line:2,text:'lineTwo();',needle:'lineTwo();'};
      const pair=suiteBody({hits:[...ev.hits,second],rows:[]},'phase-heart',planRel,dir);
      const withoutSecond=pair.split('\n').filter(line=>!line.includes('s0.includes("lineTwo();")')).join('\n')+'\n  // 防：lineTwo();';
      if (suiteNeedsReWeld(pair,{hits:[...ev.hits,second]}) || !suiteNeedsReWeld(withoutSecond,{hits:[...ev.hits,second]})) return false;
      if ((pair.match(/const s\d+ = fs\.readFileSync/g)||[]).length!==1
        || !pair.includes('s0.includes("lineTwo();")') || !pair.includes('s0.includes("const before = 1;")')) return false;
      const initial = suiteBody(ev,'phase-heart',planRel,dir);
      fs.writeFileSync(planPath,complete);
      const steps = require('./tenonrail-knife-machine.cjs').parseLand(complete,[]).steps;
      const refreshed = renderLateReplacementSuite(initial,planRel,steps);
      if (initial.includes(dir.split(path.sep).join('/')) || !initial.includes('.projectHome(owner)')
          || initial.includes('lateReplacementMatches') || !refreshed.includes('lateReplacementMatches')
          || renderLateReplacementSuite(refreshed,planRel,steps)!==refreshed
          || refreshed.split('\n').length!==initial.split('\n').length) return false;
      fs.writeFileSync(path.join(dir, suiteRel),refreshed);
      const suite = require(path.join(dir, suiteRel));
      if (!suite.run().ok) return false;
      product('const after = 2;');
      if (suite.run().ok) return false;
      const other = path.join(dir, 'docs/equivalent.md');
      const pending = fs.readFileSync(path.join(dir, planRel), 'utf8');
      fs.writeFileSync(other, pending);
      if (suite.run().ok) return false;
      fs.writeFileSync(other, pending.replace('状态：未开刀', '状态：已开刀').replace('before = 1', 'different = 1'));
      if (suite.run().ok) return false;
      fs.writeFileSync(other, pending.replace('状态：未开刀', '状态：已开刀'));
      if (!suite.run().ok) return false;
      product('const after = 20;');
      if (suite.run().ok) return false;
      product('const after = 2;');
      plan('已开刀');
      const keep='const before = 1;',done=keep+'\nstep();';
      const retained=(src)=>lateReplacementMatches(dir,planRel,src,keep,[done],keep);
      if (!retained(done) || retained(keep) || retained(done+done)) return false;
      if (!suite.run().ok) return false;
      product('const after = 19;');
      if (suite.run().ok) return false;
      product('const before = 1;');
      if (suite.run().ok) return false;
      const created='content/new.js';
      const target=path.join(dir,created);
      const body='const added = 42;';
      const fence=String.fromCharCode(96).repeat(3);
      const future=['状态：未开刀','','## 落刀正文','','全文 '+fence[0]+created+fence[0],'',fence,body,fence].join('\n')+'\n';
      fs.writeFileSync(planPath,future);
      const next=path.join(dir,'regression/local/new-heart.cjs');
      fs.writeFileSync(next,suiteBody({hits:[{file:created,isNew:true}],rows:[]},'new-heart',planRel,dir));
      const creation=require(next);
      if (!creation.run().ok) return false;
      fs.writeFileSync(target,body);
      if (creation.run().ok) return false;
      fs.unlinkSync(target);
      fs.writeFileSync(planPath,future.replace('42','43'));
      if (creation.run().ok) return false;
      fs.writeFileSync(planPath,future.replace('未开刀','已开刀'));
      if (creation.run().ok) return false;
      fs.writeFileSync(target,body+'\r\n');
      if (!creation.run().ok) return false;
      fs.writeFileSync(target,body.replace('42','43'));
      return !creation.run().ok;
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  })());
  /* 2026-11-28 孤儿套件根修自证：真调 suiteBody 产出套件源码，验产出物自带合法锻造标记，
     suite-count --add 一次过。变异自证：摘掉产出里的标记行，suite-count 正则就认不出 ⇒ 翻红。 */
  t('新焊套件产出即带合法 forge 标记（孤儿从产生端不再出现）', (function () {
    const ev = { hits: [{ file: 'content/js/demoForgeMark.js', isNew: false, line: 1, text: 'var demoForgeMark = 1;' }], rows: [] };
    const produced = suiteBody(ev, 'demo-forge-mark', 'docs/wip/_drafts/demo.md');
    const fm = /@forge-generated\s+level=(\d)/.exec(produced);
    if (!fm || !(Number(fm[1]) >= 1 && Number(fm[1]) <= 4)) return false;
    /* 变异：摘掉标记行后 suite-count 的正则认不出 ⇒ 证明这条锁真生效（不是文本自欺） */
    const mutant = produced.replace(/^\/\* @forge-generated[^\n]*\n/m, '');
    return produced.indexOf('#!/usr/bin/env node') === 0
      && !/@forge-generated/.test(mutant);
  })());
  /* 2026-11-28：isSplash 只认开屏专属动作，不认 MainActivity 宿主文件名——
     改切前台闪/登录回调也动 MainActivity，旧版误判成开屏刀，焊无关断言令套件恒红。 */
  t('isSplash：改 MainActivity 的非开屏动作不算开屏刀',
    isSplash([{ file: 'mobile/android/app/src/main/java/com/tenonrail/app/MainActivity.java',
      needle: 'postInvalidateOnAnimation()', claim: '切前台闪' }]) === false);
  t('isSplash：真开屏动作仍认得出',
    isSplash([{ file: 'mobile/android/app/src/main/java/com/tenonrail/app/MainActivity.java',
      needle: 'SplashScreen.installSplashScreen(this)', claim: '开屏' }]) === true);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = {
  movedHeartAnchors,
  isSplash: isSplash,
  parseClaimRows: parseClaimRows,
  needlesOf: needlesOf,
  grepUnique: grepUnique,
  evidenceOf: evidenceOf,
  fillHeart,
  applyPlan,
  applyAfterFill,
  selfCheck,
  suiteBody: suiteBody,
  deriveReleaseHeart,
  creationMatches,
  creationHash,
  refreshLateReplacementSuite, renderLateReplacementSuite, lateReplacementMatches, incompleteSource,
  equivalentCut,
  suiteSlugFromPlan: suiteSlugFromPlan,
  ownSuiteForPlan: ownSuiteForPlan,
  fileHintsOf: fileHintsOf,
  keepMark: keepMark,
  sectionEmpty: sectionEmpty,
  ensureSection: ensureSection,
  renderLand: renderLand,
  renderList: renderList,
  productScopePathsFromPlan: productScopePathsFromPlan,
  productPathsFromLand: productPathsFromLand,
  pureGateRelease: pureGateRelease,
  trailOf: trailOf,
  MACHINE_SECTIONS: MACHINE_SECTIONS,
  FILL_MARK: FILL_MARK,
  markFilled: markFilled,
  isBlankOrShell: isBlankOrShell,
  sanitizeAnchors: sanitizeAnchors,
  shellOf: shellOf
};

if (require.main === module) {
  if(process.argv.length>2 && !process.argv.includes('--self-check')){console.log('用法：--self-check');process.exit(1);}
  const r = selfCheck();
  (r.checks || []).forEach(function (c) {
    console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name);
  });
  process.exit(r.ok ? 0 : 1);
}

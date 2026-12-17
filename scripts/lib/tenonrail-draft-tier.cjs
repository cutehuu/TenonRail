#!/usr/bin/env node
'use strict';
/**
 * 稿件分档与「小稿直接落刀」（2026-11-20i）
 *
 * 主人两条交代：
 *   ① 快稿基准太紧——「改个按钮」常常要动几个文件、每个几行，按 1 个文件卡会把正常小改挡在门外；
 *   ② 小稿写完直接落刀，不用再等「开工」口令。
 *
 * 定档（我定的，理由在 docs/参考/03-参考-鲁班锁-流程减重论证-2026-11-20.md §2）：
 *   A 档（自动落刀）：产品文件 ≤6 个、落刀正文非空、不碰敏感域、不含依赖清单文件。
 *     为什么 6 而不是 1：改一个按钮＝标记+样式+文案+版本清单，4~5 个文件是常态；
 *     为什么不是无限：超过 6 个文件说明这不是「改个按钮」，是动了结构，该走 B 档按流程来。
 *   B 档：其余一律——跨 7+ 文件、碰付费/登录/订单/权限、动依赖、或解析不出清单。
 *
 * 敏感域按**文件路径**判，不看正文：正文里出现「登录」二字不代表改的是登录。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const MAX_FILES = 6;

/* 敏感域：钱、账号、权限、依赖。这几类再小也要口令——改错不是难看，是多扣钱或进不去。
   判定按**路径分词**，不做子串匹配：
     - `payCenter` 按驼峰切成 pay + center → 命中；`playerCore` 切成 player + core → 不命中。
     - 子串匹配会把 player 误判成 pay，那是「敏感域判太宽」，同样会让小改走不了快稿。 */
const SENSITIVE_WORDS = ['pay', 'payment', 'vip', 'order', 'refund', 'login', 'auth', 'token',
  'password', 'oauth', 'wechat', 'weixin', 'permission', 'admin', 'charge', 'billing'];
const SENSITIVE_CN = /支付|付费|会员|订单|退款|登录|密码|授权|权限|后台管理/;
const DEP_FILES = /(^|\/)(package\.json|package-lock\.json|composer\.(json|lock)|\.lock|requirements\.txt)$/i;

/** 路径 → 小写词元（按 / . _ - 与驼峰切）。 */
function tokensOf(filePath) {
  const out = [];
  String(filePath).split(/[\/\\._\-]+/).forEach(function (seg) {
    String(seg).split(/(?=[A-Z])/).forEach(function (w) {
      const t = w.toLowerCase();
      if (t) out.push(t);
    });
  });
  return out;
}

/** 命中敏感域就返回 {file,why}，否则 null。 */
function sensitiveOf(filePath) {
  const f = String(filePath || '');
  if (DEP_FILES.test(f)) return { file: f, why: '依赖清单文件' };
  if (SENSITIVE_CN.test(f)) return { file: f, why: '钱/账号/权限相关的路径' };
  const toks = tokensOf(f);
  const hit = toks.filter(function (t) { return SENSITIVE_WORDS.indexOf(t) >= 0; })[0];
  return hit ? { file: f, why: '路径命中敏感词 ' + hit } : null;
}

/** 取稿件里某个 `## 名称` 节的正文（到下一个 ## 为止）。 */
function sectionOf(text, name) {
  const s = String(text || '');
  const i = s.indexOf('## ' + name);
  if (i < 0) return '';
  const rest = s.slice(i + 3 + name.length);
  const j = rest.indexOf('\n## ');
  return (j < 0 ? rest : rest.slice(0, j)).trim();
}

/** 产品文件清单：支持「本刀产品文件清单：a、b」与「- `a`」两种写法。
 *  2026-11-27 事故3根修：只认真产品路径——模板说明文字（"每项裸路径、顿号分隔…"）
 *  曾按顿号被切成 4 个假"文件"，骗 tierOf 判 A 档触发 autoCut 空转开刀。
 *  过滤口径：必须以产品域前缀开头 + 合法扩展名；括号/中文说明/占位一律不计。 */
const PRODUCT_PREFIX_RE = /^(content|api|includes|mobile|pay|download|share|legal)\//;
const FILE_EXT_RE = /\.(js|php|java|css|xml|json|html|md|cjs)$/i;
function isRealProductPath(x) {
  const t = String(x || '').replace(/^[`'"\s]+|[`'"\s]+$/g, '').trim();
  return PRODUCT_PREFIX_RE.test(t) && FILE_EXT_RE.test(t) && t.indexOf('（') < 0 && t.indexOf('）') < 0;
}
function filesOf(text) {
  const sec = sectionOf(text, '本刀产品文件清单');
  const out = [];
  const inline = /本刀产品文件清单\s*[:：]\s*(.+)/.exec(sec);
  if (inline) {
    inline[1].split(/[、,，]/).forEach(function (x) {
      const t = String(x).replace(/[`'"]/g, '').trim();
      /* 2026-11-28 根修：依赖清单（package.json/composer.lock…）不是产品路径，
         旧 isRealProductPath 直接把它过滤掉 ⇒ sensitiveOf 永远看不到 ⇒
         chain-red-record「依赖清单文件一律 B」恒红。敏感文件即使不是产品路径也须保留进 files。 */
      if ((isRealProductPath(t) || DEP_FILES.test(t)) && out.indexOf(t) < 0) out.push(t);
    });
  }
  (sec.match(/^-\s+`?([^\s`]+)`?\s*$/gm) || []).forEach(function (line) {
    const m = /^-\s+`?([^\s`]+)`?/.exec(line);
    if (m && isRealProductPath(m[1]) && out.indexOf(m[1]) < 0) out.push(m[1]);
  });
  return out;
}

/**
 * 判档。
 * @returns {{tier:'A'|'B', files:number, fileList:string[], why:string, sensitive:string}}
 */
function tierOf(text) {
  const files = filesOf(text);
  const body = sectionOf(text, '落刀正文');
  const sens = files.map(sensitiveOf).filter(Boolean);

  if (!body) return { tier: 'B', files: files.length, fileList: files, why: '落刀正文为空：没有施工语言，不能自动落刀', sensitive: '' };
  if (!files.length) return { tier: 'B', files: 0, fileList: [], why: '产品文件清单读不出来（格式不认识）：不猜，等口令', sensitive: '' };
  if (sens.length) return { tier: 'B', files: files.length, fileList: files, why: '碰敏感域：' + sens[0].file + '（' + sens[0].why + '）', sensitive: sens[0].file };
  if (files.length > MAX_FILES) {
    return { tier: 'B', files: files.length, fileList: files, why: '动 ' + files.length + ' 个产品文件（> ' + MAX_FILES + '）：这不是小改，走全稿流程', sensitive: '' };
  }
  return { tier: 'A', files: files.length, fileList: files, why: '小改：' + files.length + ' 个产品文件、有落刀正文、不碰敏感域', sensitive: '' };
}

/**
 * 小稿自动落刀：A 档 → 直接跑开工链（它会 deliver→相位→凭据→ready→apply→回读→commit→cut-guard）。
 * 关：TENONRAIL_AUTO_CUT=0；子进程带 TENONRAIL_NO_AUTO_CUT=1 防递归。
 */
function maybeAutoCut(rel, opts) {
  const o = opts || {};
  const root = o.root || ROOT;
  if (process.env.TENONRAIL_NO_AUTO_CUT === '1') return { skipped: 'nested' };
  if (process.env.TENONRAIL_AUTO_CUT === '0') return { skipped: 'TENONRAIL_AUTO_CUT=0' };
  let text = '';
  try { text = fs.readFileSync(path.isAbsolute(rel) ? rel : path.join(root, rel), 'utf8'); } catch (e) {
    return { skipped: 'no-draft', why: String(e && e.message || e) };
  }
  const t = tierOf(text);
  if (t.tier !== 'A') return { skipped: 'tier-B', why: t.why, files: t.files };
  const r = cp.spawnSync(process.execPath, [path.join(root, 'scripts', 'tenonrail-kickoff-cut.cjs'), rel], {
    cwd: root, encoding: 'utf8', timeout: 600000,
    env: Object.assign({}, process.env, { TENONRAIL_NO_AUTO_CUT: '1' }),
  });
  const out = (String(r.stdout || '') + String(r.stderr || '')).trim().split(/\r?\n/).filter(Boolean);
  return {
    cut: r.status, ok: r.status === 0, tier: 'A', files: t.files,
    tail: out.slice(-3).join(' | ').slice(0, 300),
  };
}

/** selfCheck（2026-11-27 事故3根修）：真夹具 + 变异自证，锁住"模板说明不当文件"。 */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  /* 真夹具：事故3当时的空槽稿——产品清单行是模板说明文字 */
  const bad = '体裁：快稿\n## 本刀产品文件清单\n本刀产品文件清单：（每项裸路径、顿号分隔、与本标签同一行；反引号或括号注释闸读不到，§4.2-575/629）\n## 落刀正文\n```\nvar a=1;\n```\n';
  const badT = tierOf(bad);
  ck('模板说明文字不当产品文件（不再骗出 A 档）', badT.files === 0 && badT.tier === 'B');
  const good = '体裁：快稿\n## 本刀产品文件清单\n本刀产品文件清单：content/js/a.js、api/b.php\n## 落刀正文\n```\nvar a=1;\n```\n';
  const goodT = tierOf(good);
  ck('真产品路径仍识别为 A 档', goodT.files === 2 && goodT.tier === 'A');
  /* 2026-11-28 根修自证：依赖清单（非产品路径）也必须进 files ⇒ sensitiveOf 判 B。 */
  const dep = '体裁：快稿\n## 本刀产品文件清单\n本刀产品文件清单：package.json、content/js/f1.js\n## 落刀正文\nold -> new\n';
  const depT = tierOf(dep);
  ck('依赖清单文件进 files 且判 B（不被产品路径过滤丢掉）',
    depT.files === 2 && depT.tier === 'B' && /依赖清单/.test(depT.why));
  /* 变异自证：源码里摘掉路径正则校验 → 恒真，坏夹具断言翻假 */
  const mutant = isRealProductPath.toString().replace(/PRODUCT_PREFIX_RE\.test\(t\)/, 'true');
  ck('变异自证：摘掉路径校验后翻假',
    PRODUCT_PREFIX_RE.test('content/js/a.js') && !/PRODUCT_PREFIX_RE\.test\(t\)/.test(mutant));
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { ROOT: ROOT, MAX_FILES: MAX_FILES, SENSITIVE_WORDS: SENSITIVE_WORDS, sensitiveOf: sensitiveOf, tokensOf: tokensOf, sectionOf: sectionOf, filesOf: filesOf, tierOf: tierOf, maybeAutoCut: maybeAutoCut, isRealProductPath: isRealProductPath, selfCheck: selfCheck };

if (require.main === module) {
  if (process.argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    console.log('[tier自检] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）');
    process.exit(r.ok ? 0 : 1);
  }
  const rel = process.argv.slice(2).filter(function (a) { return a.charAt(0) !== '-'; })[0];
  if (!rel) { console.error('用法：node scripts/lib/tenonrail-draft-tier.cjs <稿> [--self-check]'); process.exit(2); }
  let text = '';
  try { text = fs.readFileSync(path.isAbsolute(rel) ? rel : path.join(ROOT, rel), 'utf8'); } catch (e) {
    console.error('读不到稿：' + rel); process.exit(2);
  }
  process.stdout.write(JSON.stringify(tierOf(text), null, 2) + '\n');
}

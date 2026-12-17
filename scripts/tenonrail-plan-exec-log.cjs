#!/usr/bin/env node
'use strict';

/**
 * 生成方案执行记录（统一 diff 摘要入库，供落地审计）。
 *
 *   node scripts/tenonrail-plan-exec-log.cjs --plan=docs/鲁班锁-xxx实施方案.md --range=abc1234..HEAD
 *   node scripts/tenonrail-plan-exec-log.cjs --plan=docs/...md --commits=abc,def
 *
 * 写出 docs/plan-exec/<短名>.md。不用 GIF。
 * 2026-10-07r：方案/规范/行为表必须展开；截断须写「完整 diff 见 commit SHA」。
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const {
  planSlug,
  execLogRel,
} = require('./lib/tenonrail-plan-exec-log.cjs');

function arg(name, def) {
  const pref = '--' + name + '=';
  const hit = process.argv.find(function (a) {
    return a.indexOf(pref) === 0;
  });
  return hit ? hit.slice(pref.length) : def;
}

function sh(cmd, args) {
  try {
    if (args && args.length) {
      return execSync(cmd, {
        encoding: 'utf8',
        cwd: path.join(__dirname, '..'),
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 16 * 1024 * 1024,
        env: Object.assign({}, process.env, { LANG: 'C.UTF-8' }),
      });
    }
    return execSync(cmd, {
      encoding: 'utf8',
      cwd: path.join(__dirname, '..'),
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (e) {
    return (e && e.stdout) || '';
  }
}

function gitDiff(range, filePath) {
  try {
    return execSync(
      'git -c core.quotepath=false diff ' + range + ' -- ' + filePath,
      {
        encoding: 'utf8',
        cwd: path.join(__dirname, '..'),
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 16 * 1024 * 1024,
        shell: true,
      }
    );
  } catch (e) {
    return (e && e.stdout) || '';
  }
}

/** git -z / quoted octal paths → UTF-8 */
function unquoteGitPath(p) {
  let s = String(p || '').trim();
  if (s.charAt(0) === '"' && s.charAt(s.length - 1) === '"') {
    s = s.slice(1, -1);
    s = s.replace(/\\([0-7]{3})/g, function (_, o) {
      return String.fromCharCode(parseInt(o, 8));
    });
    s = s.replace(/\\\\/g, '\\');
  }
  return s.replace(/\\/g, '/');
}

function mustFullDiff(f) {
  const n = String(f || '').replace(/\\/g, '/');
  return (
    /实施方案\.md$/.test(n)
    || /标准规范\.md$/.test(n)
    || /行为表\.md$/.test(n)
  );
}

function firstCommitSha(oneline) {
  const m = String(oneline || '').match(/\b([0-9a-f]{7,})\b/i);
  return m ? m[1] : '';
}

function main() {
  const planRel = arg('plan', '');
  if (!planRel) {
    console.error('用法: node scripts/tenonrail-plan-exec-log.cjs --plan=docs/…实施方案.md --range=<sha>..HEAD');
    process.exit(2);
  }
  const root = path.join(__dirname, '..');
  const planAbs = path.join(root, planRel.replace(/\//g, path.sep));
  if (!fs.existsSync(planAbs)) {
    console.error('方案不存在: ' + planRel);
    process.exit(2);
  }
  const range = arg('range', '');
  const commitsArg = arg('commits', '');
  let logCmd = '';
  let diffCmd = '';
  if (range) {
    logCmd = 'git log --oneline ' + range;
    diffCmd = 'git diff --stat ' + range;
  } else if (commitsArg) {
    const shas = commitsArg.split(/[,;\s]+/).filter(Boolean);
    logCmd = 'git log --oneline ' + shas.join(' ');
    diffCmd = 'git show --stat --format=medium ' + shas.join(' ');
  } else {
    console.error('须传 --range=sha..HEAD 或 --commits=sha1,sha2');
    process.exit(2);
  }

  const oneline = sh(logCmd).trim();
  const stat = sh('git -c core.quotepath=false ' + diffCmd.replace(/^git\s+/, '')).trim() || sh(diffCmd).trim();
  const nameOnly = range
    ? sh('git -c core.quotepath=false diff --name-only ' + range).trim()
    : sh(
      'git -c core.quotepath=false show --name-only --pretty=format: '
        + commitsArg.split(/[,;\s]+/).filter(Boolean).join(' ')
    ).trim();

  const files = nameOnly
    .split(/\r?\n/)
    .map(unquoteGitPath)
    .filter(Boolean);
  const tipSha = firstCommitSha(oneline);
  const chunks = [];
  const missingDiff = [];

  files.slice(0, 60).forEach(function (f) {
    if (/\.(png|jpg|jpeg|gif|mp4|webp|ttf|otf|woff2|psd)$/i.test(f)) return;
    let patch = '';
    if (range) {
      // 勿 JSON.stringify 中文路径（会变成 \uXXXX，git 认不到）
      patch = gitDiff(range, '"' + f.replace(/"/g, '') + '"');
    } else {
      patch = sh(
        'git -c core.quotepath=false show '
          + commitsArg.split(/[,;\s]+/)[0]
          + ' -- "'
          + f.replace(/"/g, '')
          + '"'
      );
    }
    if (!patch) {
      missingDiff.push(f);
      return;
    }
    const lines = patch.split(/\r?\n/);
    const full = mustFullDiff(f);
    const max = full ? 4000 : 200;
    let keep;
    if (lines.length > max) {
      const shaNote = tipSha
        ? '…(截断；完整 diff 见 commit `' + tipSha + '`)'
        : '…(截断；完整 diff 见本记录 Commits 节)';
      keep = lines.slice(0, max).join('\n') + '\n' + shaNote + '\n';
    } else {
      keep = patch;
    }
    chunks.push('### `' + f + '`\n\n```diff\n' + keep.replace(/```/g, "'''") + '\n```\n');
  });

  if (missingDiff.length) {
    chunks.push(
      '### （未取到 diff 的路径）\n\n'
        + missingDiff.map(function (f) {
          return '- `' + f + '`（请用 `git show` / 本记录 Commits 核对）';
        }).join('\n')
        + '\n'
    );
  }

  const outRel = execLogRel(planRel);
  const outAbs = path.join(root, outRel.replace(/\//g, path.sep));
  fs.mkdirSync(path.dirname(outAbs), { recursive: true });

  const body = [
    '# 执行记录 · ' + planSlug(planRel),
    '',
    '方案：`' + planRel.replace(/\\/g, '/') + '`',
    '生成：' + new Date().toISOString().slice(0, 19).replace('T', ' ') + '（本地）',
    '格式：统一 diff 摘要入库（不用 GIF；GIF 审不了代码偏刀）。',
    '规则：方案/规范/行为表必须展开；其它文件超长可截断，但须写「完整 diff 见 commit SHA」（规范 §4.2-497 · 07r）。',
    '',
    '## Commits',
    '',
    '```',
    oneline || '(无)',
    '```',
    '',
    '## 变更摘要（stat）',
    '',
    '```',
    stat || '(无)',
    '```',
    '',
    '## 实际改过的路径',
    '',
    files.length
      ? files.map(function (f) { return '- `' + f + '`'; }).join('\n')
      : '- （无）',
    '',
    '## Diff 摘要',
    '',
    chunks.length ? chunks.join('\n') : '（无文本 diff；或仅二进制）',
    '',
    '## 对照说明',
    '',
    '- 开刀人核：上表路径是否盖住方案分刀/活路标改文件。',
    '- 审计人核：有无方案禁止列仍进了产品、或刀点名文件零 diff。',
    '- 追溯：方案/规范/行为表改动必须在 Diff 摘要有独立 `###`；截断处必须指向 commit。',
    '',
  ].join('\n');

  fs.writeFileSync(outAbs, body, 'utf8');
  console.log('[OK] wrote ' + outRel.replace(/\\/g, '/'));
  console.log('files', files.length, 'diffSections', chunks.length, 'missing', missingDiff.length);
}

main();

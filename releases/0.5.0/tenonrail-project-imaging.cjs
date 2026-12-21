'use strict';
// 项目造影机。只从所选项目的登记、README 和登记点名的 Markdown 取事实。
const fs = require('node:fs');
const path = require('node:path');
const memory = require('./tenonrail-machine-memory.cjs');

const fields = ['项目名称', '定位', '功能', '能力', '能力边界', '当前开发阶段', '计划中的开发目标', '当前开发进度', '能力缺口'];
function inspect(project, registry, projects) {
  if (typeof project.projectHome !== 'string' || !path.isAbsolute(project.projectHome) ||
      projects.filter(p => p.project === project.project).length !== 1)
    throw Error('项目须有唯一标识以及绝对根路径');
  const root = fs.realpathSync(project.projectHome);
  const owners = projects.filter(p => {
    try { return path.relative(root, fs.realpathSync(p.projectHome)) === ''; } catch { return false; }
  });
  if (owners.length !== 1 || owners[0].project !== project.project) throw Error('项目根归属不唯一');
  const nested = projects.filter(p => p !== owners[0]).flatMap(p => {
    try { const home = fs.realpathSync(p.projectHome); return inside(root, home) ? [home] : []; } catch { return []; }
  });
  function inside(parent, file) {
    const rel = path.relative(parent, file);
    return !rel || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep));
  }
  const cache = new Map();
  function lines(rel) {
    if (cache.has(rel)) return cache.get(rel);
    if (typeof rel !== 'string' || !/\.md$/i.test(rel) || path.isAbsolute(rel) || rel.split(/[\\/]/).some(part => ['..', '.', '.git', '.tenonrail', '.tenonrail'].includes(part))) throw Error('造影来源须为项目内 Markdown');
    const file = path.resolve(root, rel);
    let data = [];
    if (fs.existsSync(file)) {
      const real = fs.realpathSync(file);
      if (path.relative(file, real) || !inside(root, real) || nested.some(home => inside(home, real))) throw Error('造影来源越过项目边界');
      const st = fs.statSync(real);
      if (!st.isFile() || st.size > 2 * 1024 * 1024) throw Error('造影来源要求为 2 MiB 以内的文档');
      data = fs.readFileSync(real, 'utf8').split(/\r?\n/);
    }
    cache.set(rel, data);
    return data;
  }
  return fields.map(field => {
    if (field === '项目名称') return { field, value: project.productName, source: path.basename(registry) + ' / projects[' + project.project + '].productName' };
    const anchor = project.profileSources?.[field];
    const rel = anchor ? anchor.file : 'README.md';
    if (!anchor && field === '当前开发进度' && !(lines(rel).some(line => line.trim().startsWith(field + '：')))) {
      const dirs = project.productDirs || [];
      if (Array.isArray(dirs) && dirs.length && dirs.every(dir => typeof dir === 'string' && /^[\w.-]+(?:\/[\w.-]+)*$/.test(dir) && !dir.split('/').some(p => p === '.' || p === '..'))) {
        const git = require('./tenonrail-project-git.cjs').gitAt;
        const top = git(root, ['rev-parse', '--show-toplevel']);
        if (top.status === 0 && path.relative(root, fs.realpathSync(top.stdout.trim())) === '') {
          const log = git(root, ['--literal-pathspecs','log','-1','--format=%H %cI','--',...dirs]);
          const match = log.status === 0 && /^([0-9a-f]{40,64}) (\S+)$/.exec(log.stdout.trim());
          if (match) return { field, value: '登记产品目录最近一次提交 ' + match[2] + ' ' + match[1], source: 'git:' + match[1] + ' / ' + dirs.join(',') };
        }
      }
    }
    const doc = lines(rel);
    const token = field + '：';
    const matches = doc.map((line, index) => ({ line: line.trim(), index })).filter(({line}) =>
      anchor ? typeof anchor.startsWith === 'string' && anchor.startsWith.length > 0 && line.startsWith(anchor.startsWith) : line.startsWith(token));
    if (matches.length !== 1) return { field, value: '未造影', source: rel + ' / ' + (matches.length ? '锚点有多处' : '查无唯一项目声明') };
    const { line, index } = matches[0];
    const value = anchor ? line : line.slice(token.length).trim();
    if (!value || value.length > 500) return { field, value: '未造影', source: rel + ':' + (index+1) + ' / 声明为空或过长' };
    return { field, value, source: rel + ':' + (index+1) };
  });
}

function archiveOptions() {
  // 同一登记站上，包入口与项目执行器共用一个记忆馆。独立登记文件默认使用其相邻的 docs。
  const registry = process.env.TENONRAIL_PROJECTS_FILE;
  const parent = registry && path.dirname(path.resolve(registry));
  const station = !parent ? null : path.basename(parent) === 'projects' && path.basename(path.dirname(parent)) === 'config'
    ? path.resolve(parent, '..', '..') : parent;
  const dir = process.env.TENONRAIL_ARCHIVE_DIR || (station ? path.join(station, 'docs', '_机器记忆') : memory.DIR);
  return { file: path.join(dir, '_机器记忆.jsonl'), usesFile: path.join(dir, '_使用痕迹.jsonl') };
}
function lookup(project, history = false) {
  const options = archiveOptions();
  const rows = memory.read({ ...options, project: project.project, history });
  return memory.query(project.project, { ...options, project: project.project, history,
    top: rows.length, decision: '按接管项目核对九项造影及实物依据' });
}
function capture(project, registry, projects, options = archiveOptions()) {
  return memory.recordProfile(project.project, inspect(project, registry, projects), options);
}
module.exports = { fields, inspect, capture, lookup };

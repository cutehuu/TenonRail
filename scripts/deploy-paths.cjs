#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('./deploy-local-env.cjs');

const POINTER = path.join(repoRoot, 'dist', '.deploy-out-root');
const DEFAULT_ROOT = path.join(repoRoot, 'dist', 'tenonrail-native-deploy');

function getDeployRoot() {
  if (fs.existsSync(POINTER)) {
    const p = fs.readFileSync(POINTER, 'utf8').trim();
    if (p && fs.existsSync(p)) return p;
  }
  return DEFAULT_ROOT;
}

function setDeployRoot(dir) {
  fs.mkdirSync(path.dirname(POINTER), { recursive: true });
  fs.writeFileSync(POINTER, dir, 'utf8');
}

// 打包、上传、快照和恢复都从同一个名字定位产物，冻结目录不跟随工作区。
function getDeployZipPath(root = repoRoot) {
  if (!path.isAbsolute(root)) throw new Error('部署产物根必须是绝对路径');
  return path.join(root, 'dist', 'tenonrail-native-deploy.zip');
}

module.exports = { getDeployRoot, setDeployRoot, getDeployZipPath, DEFAULT_ROOT };

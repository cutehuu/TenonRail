'use strict';
// 项目 Git 查询：每次使用目标项目自身的工作树、索引和对象库。
function gitTargetEnv() {
  const env = {...process.env};
  for (const key of ['GIT_DIR','GIT_COMMON_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES']) delete env[key];
  return env;
}

function gitAt(root, args, input, encoding = 'utf8') {
  // 目标仓的 Git 和产生端入库使用同一环境。
  return require('child_process').spawnSync('git', args, {
    cwd:root, encoding, windowsHide:true, timeout:30000, env:gitTargetEnv(), input,
  });
}

module.exports = {gitTargetEnv, gitAt};

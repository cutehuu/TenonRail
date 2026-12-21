'use strict';
// 拆仓后，旧文件枚举器没有合适的项目归属。这里只提供迁移指引，原暂存写口已退役。
// 无参或被 require 不调 Git。旧参数必须明确失败，避免外部调用者把提示当作暂存回执。
const usage='应用入库请从项目目录走鲁班锁入库机，先查 --guide 或 --status，按实际产品路径点名。此入口只读，不生成暂存清单。';
function main(args) {
  if(args.length===1 && args[0]==='--self-check'){
    const ok=decision([])===0 && decision(['--help'])===0 && decision(['--apply','--','content/a.js'])!==0 && decision(['.'])!==0;
    console.log('[SELF-CHECK] 旧暂存入口只读 '+(ok?'4/4':'FAIL'));
    return ok?0:1;
  }
  const code=decision(args);
  (code?console.error:console.log)(usage);
  return code;
}
function decision(args) {
  return !args.length || args.length===1 && ['--help','-h'].includes(args[0])?0:2;
}
module.exports={main,usage};
if(require.main===module) process.exitCode=main(process.argv.slice(2));

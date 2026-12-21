'use strict';
/** 鲁班锁 · 重复装配同一套件的隔离目录。仅复用本轮首次解析的完整依赖图。 */
const fs=require('node:fs'),path=require('node:path');
const {copyRuntime}=require('./fixture-tree.cjs');
const sha=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');

function destinations(root,files) {
  const folders=new Set();
  const writes=files.map(({name,bytes})=>{
    const to=path.join(root,name);
    if(!to.startsWith(root+path.sep))throw Error('隔离件路径不在目标树内');
    for(let dir=path.dirname(to);dir!==root&&!folders.has(dir);dir=path.dirname(dir)) {
      const stat=fs.lstatSync(dir,{throwIfNoEntry:false});
      if(stat && (!stat.isDirectory() || stat.isSymbolicLink()))throw Error('隔离目录不允许重定向 '+name);
      folders.add(dir);
    }
    if(fs.lstatSync(to,{throwIfNoEntry:false}))throw Error('隔离模块冲突 '+name);
    return {to,bytes};
  });
  for(const parent of folders)fs.mkdirSync(parent,{recursive:true});
  return writes;
}

// 仅供同一次测试内重复装配新沙箱。没有全局缓存，不复用可执行权限或上一份沙箱的文件。
// 从已解析的内存原件为每个目标独立新建。退出测试前重新扫描全部输入及依赖边。
function repeatedRuntime(root) {
  const snapshots=new Map();
  function copy(dir,entries) {
    const dst=fs.realpathSync.native(dir),src=fs.realpathSync.native(root);
    if(path.relative(path.resolve(dir),dst) || src===dst || src.startsWith(dst+path.sep) || dst.startsWith(src+path.sep))
      throw Error('必须使用独立且未重定向的隔离目录');
    const key=JSON.stringify(entries),previous=snapshots.get(key);
    if(!previous) {
      const first=copyRuntime(root,dir,entries);
      const files=first.receipt.files.map(item=>{
        const file=path.join(dst,item.path),stat=fs.lstatSync(file);
        if(!stat.isFile() || stat.nlink!==1 || path.relative(file,fs.realpathSync.native(file)))
          throw Error('隔离件不是独立原件 '+item.path);
        const bytes=fs.readFileSync(file);
        if(sha(bytes)!==item.sha256)throw Error('初次隔离装配失配 '+item.path);
        return {name:item.path,bytes};
      });
      snapshots.set(key,{entries:entries.slice(),files,receipt:first.receipt});
      return;
    }
    for(const {to,bytes} of destinations(dst,previous.files))fs.writeFileSync(to,bytes,{flag:'wx'});
  }
  function verify(makeDir) {
    for(const {entries,receipt} of snapshots.values()){
      const last=copyRuntime(root,makeDir(),entries);
      if(!require('node:util').isDeepStrictEqual(receipt,last.receipt))
        throw Error('套件期间隔离输入或依赖图变化 '+entries.join(','));
    }
    return snapshots.size;
  }
  return {copy,verify};
}
module.exports={repeatedRuntime};

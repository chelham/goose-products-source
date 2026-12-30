import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';
import {ROOT_DIR,loadEnv} from './env.mjs';
loadEnv();
const dir=path.join(ROOT_DIR,'data');
const port=Number(process.env.PORT||3456);
export const origin='http://127.0.0.1:'+port;

export async function current() {
  let response;
  try {
    response=await fetch(origin+'/api/local-instance',{redirect:'error',signal:AbortSignal.timeout(1600)});
  } catch(e) {
    if(e.cause?.code==='ECONNREFUSED') return null;
    throw Error('无法确认本机服务状态，请检查端口 '+port);
  }
  const info=response.ok ? await response.json().catch(()=>null) : null;
  if(!info?.instance || !/^[a-f0-9-]{36}$/.test(info.instance) ||
      !fs.existsSync(path.join(dir,'running-'+info.instance)))
    throw Error('端口 '+port+' 已被其他程序或旧版占用，请先关闭旧版 GooseOps。');
  return info;
}

export async function stopServer() {
  const active=await current();
  if(!active) return;
  fs.writeFileSync(path.join(dir,'stop-'+active.instance),'');
  for(let i=0;i<40;i++) {
    await wait(250);
    if(!await current()) return;
  }
  throw Error('旧服务未能正常退出');
}

export async function startServer() {
  const active=await current();
  if(active) return active;
  fs.mkdirSync(dir,{recursive:true});
  const fd=fs.openSync(path.join(dir,'server.log'),'a');
  let child, failed=false;
  try {
    child=spawn(process.execPath,['server/index.mjs'],{cwd:ROOT_DIR,windowsHide:true,detached:true,stdio:['ignore',fd,fd]});
    child.on('error',()=>{ failed=true; });
    child.unref();
  } finally { fs.closeSync(fd); }
  for(let i=0;i<60 && !failed && child.exitCode===null;i++) {
    await wait(250);
    const info=await current().catch(()=>null);
    if(info && info.pid===child.pid) return info;
  }
  if(child.exitCode===null && !failed) child.kill();
  throw Error('启动检查失败，请查看 data/server.log');
}

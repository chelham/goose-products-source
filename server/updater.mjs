import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import {execFileSync,spawnSync} from 'node:child_process';
import {ROOT_DIR} from './env.mjs';
import {startServer,stopServer,origin} from './runtime.mjs';
import {replace} from './safeJson.mjs';

const url='https://github.com/chelham/goose-products-source/archive/refs/heads/main.zip';
const git=(...args)=>execFileSync('git',args,{cwd:ROOT_DIR,encoding:'utf8',windowsHide:true}).trim();
const safe=rel=>!rel.split('/').some(x=>!x || x.startsWith('.') || /[:\\]/.test(x)) &&
  /^(?:(?:server|scripts|public|test)\/.+|package\.json|[^/]+\.(?:md|bat|vbs))$/i.test(rel);

function files(root,dir='') {
  const result=[];
  for(const item of fs.readdirSync(path.join(root,dir),{withFileTypes:true})) {
    const rel=dir ? dir+'/'+item.name : item.name;
    if(item.isSymbolicLink()) throw Error('不支持符号链接 '+rel);
    if(item.isDirectory() && (dir || ['server','scripts','public','test'].includes(item.name)))
      result.push(...files(root,rel));
    if(item.isFile() && safe(rel)) result.push(rel);
  }
  return result;
}

export function validate(root) {
  const list=files(root);
  for(const name of ['server/index.mjs','server/runtime.mjs','server/updater.mjs','public/index.html','public/ops-save.js','scripts/start-mobile-tunnel.mjs','package.json'])
    if(!list.includes(name) || !fs.statSync(path.join(root,name)).size) throw Error('更新包缺少 '+name);
  // Validate the local entry points in the candidate, never against the old install.
  const html=fs.readFileSync(path.join(root,'public','index.html'),'utf8');
  const assets=[...html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)=["']\.\/([^"'?#]+\.(?:js|css))["'?#]/gi)];
  if(!assets.length) throw Error('工作台缺少资源引用');
  for(const [,asset] of assets) {
    const name='public/'+asset;
    if(!list.includes(name) || !fs.statSync(path.join(root,name)).size) throw Error('更新包缺少 '+name);
  }
  const meta=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
  if(meta.name!=='goose-ops-workbench' || !meta.version) throw Error('更新包不匹配');
  for(const rel of list.filter(x=>/\.(mjs|js)$/.test(x)))
    execFileSync(process.execPath,['--check',path.join(root,rel)],{windowsHide:true});
  return {list,version:meta.version};
}

function target(root,rel) {
  if(!safe(rel)) throw Error('不允许修改 '+rel);
  let file=root;
  for(const part of rel.split('/')) {
    file=path.join(file,part);
    if(fs.lstatSync(file,{throwIfNoEntry:false})?.isSymbolicLink()) throw Error('目标为链接 '+rel);
  }
  return file;
}
export function prepare(root,src,list,backup) {
  const changes=[];
  for(const rel of list) {
    const dst=target(root,rel);
    const had=fs.existsSync(dst);
    if(had) {
      const old=fs.readFileSync(dst);
      if(old.equals(fs.readFileSync(path.join(src,rel)))) continue;
      replace(path.join(backup,rel),old);
    }
    changes.push({rel,had});
  }
  return changes;
}
export function copyChanges(root,src,changes,undo=false) {
  for(const {rel,had} of changes) {
    const dst=target(root,rel);
    if(undo && !had) fs.rmSync(dst,{force:true});
    else replace(dst,fs.readFileSync(target(src,rel)));
  }
}

// Run the candidate's local tests in its extracted directory, before stopping
// the live service. Do not forward ERP credentials or preload scripts.
export function checkCandidate(root,list) {
  const suites=list.filter(name=>/^test\/[a-zA-Z0-9._-]+\.test\.mjs$/.test(name));
  if(!suites.length) throw Error('更新包缺少自动化测试');
  const env=Object.fromEntries(Object.entries(process.env).filter(([name])=>
    /^(systemroot|windir|comspec|path|pathext|temp|tmp|tmpdir|lang|tz)$/i.test(name)));
  console.log('Testing candidate before stopping GooseOps...');
  const check=spawnSync(process.execPath,['--test',...suites],{
    cwd:root,env,windowsHide:true,timeout:120000,encoding:'utf8',maxBuffer:4*1024*1024
  });
  if(check.status!==0) {
    console.error((check.stderr || check.stdout || '').slice(-1500));
    throw Error('更新包未通过自动化测试，当前服务未停止');
  }
}

async function stage(tmp) {
  const zip=path.join(tmp,'main.zip'), out=path.join(tmp,'source');
  let revision;
  if(fs.existsSync(path.join(ROOT_DIR,'.git'))) {
    if(git('branch','--show-current')!=='main' || git('status','--porcelain','--untracked-files=no'))
      throw Error('请先保存 Git 工作区修改并切换到 main，未覆盖本地代码');
    git('fetch','origin','main');
    const before=git('rev-parse','HEAD'), after=git('rev-parse','FETCH_HEAD');
    git('merge-base','--is-ancestor',before,after);
    const changed=git('diff','--name-only','-z',before,after).split('\0').filter(Boolean);
    if(changed.some(x=>/^(?:\.env(?:\.|$)|data\/|node_modules\/)/i.test(x))) throw Error('更新涉及受保护目录');
    git('archive','--format=zip','--output='+zip,after);
    revision={before,after};
  } else {
    const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(90000)});
    if(!r.ok) throw Error('GitHub HTTP '+r.status);
    fs.writeFileSync(zip,Buffer.from(await r.arrayBuffer()));
  }
  fs.mkdirSync(out);
  if(process.platform==='win32')
    execFileSync('powershell.exe',['-NoProfile','-Command',"$ErrorActionPreference='Stop'; Expand-Archive -LiteralPath $env:GOOSE_ZIP -DestinationPath $env:GOOSE_OUT"],{env:{...process.env,GOOSE_ZIP:zip,GOOSE_OUT:out},windowsHide:true});
  else execFileSync('unzip',['-q',zip,'-d',out]);
  const src=revision?out:path.join(out,'goose-products-source-main');
  return {src,revision,...validate(src)};
}

async function healthy(version) {
  const info=await startServer();
  if(version && info.version!==version) throw Error('启动版本不匹配');
  for(const route of ['/api/status','/']) {
    const r=await fetch(origin+route,{signal:AbortSignal.timeout(8000)});
    if(!r.ok || (route==='/' ? !(await r.text()).includes('GooseOps') : !(await r.json()).readOnly))
      throw Error('服务自检失败 '+route);
  }
}

export async function install(plan,ops) {
  await ops.stop();
  try {
    ops.begin(plan);
    ops.apply(plan);
    await ops.check(plan.version);
    ops.finish();
  } catch(error) {
    await ops.stop();
    ops.undo(plan);
    await ops.check();
    ops.finish();
    throw Error('已恢复原版本。'+error.message);
  }
}

async function run() {
  const dry=process.argv.includes('--dry-run');
  const dir=path.join(ROOT_DIR,'data','updater');
  fs.mkdirSync(dir,{recursive:true});
  const lock=path.join(dir,'lock'), journal=path.join(dir,'pending.json'), backup=path.join(dir,'previous');
  if(fs.existsSync(lock)) {
    const pid=Number(fs.readFileSync(lock,'utf8'));
    try { process.kill(pid,0); throw Error('另一个更新正在运行'); }
    catch(err) { if(err.code!=='ESRCH') throw err; }
    fs.unlinkSync(lock);
  }
  fs.writeFileSync(lock,String(process.pid),{flag:'wx'});
  let tmp;
  const ops={
    stop:stopServer, check:healthy,
    begin:plan=>replace(journal,Buffer.from(JSON.stringify(plan))),
    finish:()=>fs.rmSync(journal,{force:true}),
    apply:({revision,changes,src})=>{
      if(revision) {
        if(git('rev-parse','HEAD')!==revision.before || git('status','--porcelain','--untracked-files=no')) throw Error('Git 工作区已变化');
        git('merge','--ff-only',revision.after);
      } else copyChanges(ROOT_DIR,src,changes);
    },
    undo:({revision,changes})=>{
      if(!revision) return copyChanges(ROOT_DIR,backup,changes,true);
      const head=git('rev-parse','HEAD');
      if(head===revision.before) return;
      if(head!==revision.after || git('status','--porcelain','--untracked-files=no')) throw Error('工作区有新修改，请核对后恢复');
      git('reset','--keep',revision.before);
    }
  };
  try {
    if(fs.existsSync(journal)) {
      if(dry) throw Error('有未完成的更新，请先恢复');
      const pending=JSON.parse(fs.readFileSync(journal,'utf8'));
      await ops.stop();
      ops.undo(pending);
      await healthy();
      ops.finish();
      console.log('Recovered previous version. Run update again to retry.');
      return;
    }
    tmp=fs.mkdtempSync(path.join(os.tmpdir(),'gooseops-'));
    console.log('Checking main before stopping GooseOps...');
    const plan=await stage(tmp);
    checkCandidate(plan.src,plan.list);
    if(dry) return console.log('Verified',plan.version);
    if(!plan.revision) {
      fs.rmSync(backup,{recursive:true,force:true});
      plan.changes=prepare(ROOT_DIR,plan.src,plan.list,backup);
    }
    await install(plan,ops);
    console.log('GooseOps '+plan.version+' OK '+origin);
    if(process.platform==='win32') {
      try { execFileSync('explorer.exe',[origin]); } catch {}
    }
  } finally {
    fs.rmSync(lock,{force:true});
    if(tmp) fs.rmSync(tmp,{recursive:true,force:true});
  }
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)
  run().catch(e=>{console.error('[ERROR]',e.message); process.exitCode=1;});

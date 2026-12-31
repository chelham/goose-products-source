import path from 'node:path';
import net from 'node:net';
import { createInterface } from 'node:readline/promises';
import { loadEnv, ROOT_DIR } from '../server/env.mjs';
import { stores, backupAll, listCopies, preview, restore } from '../server/safeJson.mjs';

loadEnv();
const dir = path.join(ROOT_DIR,'data');
const labels = { change:'保存前', day:'每日', week:'每周', month:'每月', manual:'手动', restore:'恢复前' };
const input = createInterface({input:process.stdin, output:process.stdout});
async function choose(items) {
  const answer = await input.question('输入序号，直接回车取消 > ');
  const item = items[Number(answer)-1];
  if (!item) throw Error('已取消，没有修改数据');
  return item;
}
async function run() {
  console.log('GooseOps 6.4.3  数据备份与恢复\n1  创建手动备份\n2  预览或恢复单个文件');
  if (await choose(['backup','restore']) === 'backup') {
    const {count,errors} = backupAll(dir,true);
    console.log('已备份文件数：',count,'  目录：',path.join(dir,'backups-v1'));
    if (errors.length) throw Error(errors.join('\n'));
    return;
  }
  const names = Object.keys(stores).filter(name => listCopies(path.join(dir,name)).length);
  if (!names.length) throw Error('尚无备份');
  names.forEach((name,i) => console.log(i+1, stores[name]));
  const file = path.join(dir,await choose(names));
  const copies = listCopies(file);
  copies.forEach(({type,time,size},i) => console.log(i+1,labels[type],new Date(time).toLocaleString('zh-CN'),size,'字节'));
  const selected = await choose(copies);
  const {current,target,stamp} = preview(file,selected.id);
  console.log('当前各项数量',current,'\n备份各项数量',target);
  console.log('恢复将替换该文件，自动保留原文件。请先保存所有草稿，停止 GooseOps 服务。');
  if (await input.question('确认恢复请输入 RESTORE，其他输入取消 > ') !== 'RESTORE') return;
  const lock = net.createServer();
  await new Promise((resolve,reject) => {
    lock.once('error',()=>reject(Error('服务端口仍在使用，请先停止 GooseOps 再恢复。')));
    lock.listen(Number(process.env.PORT || 3456),'0.0.0.0',resolve);
  });
  try { restore(file,selected.id,stamp); } finally { lock.close(); }
  console.log('恢复完成。请重新启动 GooseOps 并刷新各设备页面。');
}
try { await run(); }
catch (err) { console.error(err.message); process.exitCode=1; }
finally { input.close(); }

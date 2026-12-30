import fs from 'node:fs';
import path from 'node:path';
import {backupAll,backupInventory} from './safeJson.mjs';

export function createSystemPanel(dir,version) {
  let retryAt=0;
  function status(sync,mobile) {
    return {
      version, uptime:Math.floor(process.uptime()), checkedAt:Date.now(),
      pendingUpdate:fs.existsSync(path.join(dir,'updater','pending.json')),
      mobile:{verified:Boolean(mobile.tunnelUrl),protected:Boolean(mobile.passcodeEnabled)},
      sync:{
        configured:sync.configured,enabled:sync.enabled,intervalMinutes:sync.intervalMinutes,
        syncing:sync.syncing,progressPct:sync.progressPct,lastSyncAtMs:sync.lastSyncAtMs,nextSyncAtMs:sync.nextSyncAtMs,
        lastSyncError:Boolean(sync.lastSyncError),warningCount:sync.warnings?.length || 0
      },
      backups:backupInventory(dir)
    };
  }
  function backup(req) {
    if(req.headers['x-goose-action']!=='backup' ||
        (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site']!=='same-origin'))
      return {status:403,body:{error:'请从本工作台发起备份'}};
    if(Date.now()<retryAt) return {status:429,body:{error:'请等待 30 秒再备份，避免重复写入'}};
    retryAt=Date.now()+30000;
    const result=backupAll(dir,true);
    return {status:200,body:{count:result.count,failed:result.errors.length}};
  }
  return {status,backup};
}

// Local data only. Never archive .env, tunnel details, credentials files or the ERP cache.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';

export const stores = {
  'ops-v4.json': '复盘、待办、广告快照、进度与采购跟进',
  'cct-goals.json': '年度目标、结算与推演',
  'user-config.json': '用户配置',
  'ops-store.json': '旧版运营记录',
  'freight-tracks.json': '货件轨迹',
  'fbm-anomalies.json': 'FBM 售后记录'
};
const limits = { change:20, day:30, week:12, month:12 };
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const keys = ['tasks','lp','shipTd','done','poTrack','adSnaps'];

function validate(name, v) {
  let valid = Object.hasOwn(stores, name) && object(v);
  if (valid && name === 'ops-v4.json') {
    valid = ['tasks','lp','shipTd','done'].every(k => Object.hasOwn(v,k))
      && keys.every(k => !Object.hasOwn(v,k) ||
        (k === 'tasks' || k === 'adSnaps' ? Array.isArray(v[k]) && v[k].every(object) : object(v[k])));
  }
  if (valid && name === 'cct-goals.json') valid = object(v.years);
  if (valid && name === 'freight-tracks.json') valid = object(v.tracks);
  if (valid && name === 'fbm-anomalies.json') valid = object(v.records);
  if (!valid) throw Error(name + ' 数据结构异常，已停止写入。请使用数据恢复工具。');
  return v;
}

function decode(file, bytes) {
  return validate(path.basename(file), JSON.parse(bytes.toString('utf8')));
}
function existing(file) {
  try { return fs.readFileSync(file); }
  catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

// Same-directory replacement keeps the old file intact until the new bytes are verified.
export function replace(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive:true });
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    const fd = fs.openSync(temp, 'wx', 0o600);
    try { fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    if (!fs.readFileSync(temp).equals(bytes)) throw Error('写入校验失败');
    fs.renameSync(temp, file);
  } finally { fs.rmSync(temp, { force:true }); }
}

function folder(file) {
  if (!Object.hasOwn(stores,path.basename(file))) throw Error('未知数据文件');
  return path.join(path.dirname(file),'backups-v1',path.basename(file));
}
const pattern = /^(change|day|week|month|manual|restore)-\d{13}-[a-f0-9-]{36}\.json\.gz$/;
export function listCopies(file) {
  const dir = folder(file);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(n => pattern.test(n)).map(id => {
    const [type, stamp] = id.split('-');
    return { id, type, time:Number(stamp), size:fs.statSync(path.join(dir,id)).size };
  }).sort((a,b) => b.time-a.time);
}
function snapshot(file, bytes, type, now = Date.now()) {
  decode(file,bytes);
  const id = type + '-' + now + '-' + randomUUID() + '.json.gz';
  const packed = gzipSync(bytes, { level:1 });
  if (!gunzipSync(packed).equals(bytes)) throw Error('备份校验失败');
  replace(path.join(folder(file), id), packed);
  if (limits[type]) {
    const old = listCopies(file).filter(x => x.type === type && x.id !== id);
    for (const item of old.slice(limits[type]-1)) fs.unlinkSync(path.join(folder(file),item.id));
  }
  return id;
}
function period(t,type) {
  const d = new Date(t);
  if (type === 'week') d.setDate(d.getDate() - (d.getDay()+6)%7);
  return [d.getFullYear(),d.getMonth(),type === 'month' ? 1 : d.getDate()].join('/');
}
function periodic(file,bytes,now) {
  const rows = listCopies(file);
  for (const type of ['day','week','month']) {
    if (!rows.some(r => r.type === type && period(r.time,type) === period(now,type)))
      snapshot(file,bytes,type,now);
  }
}
export function backupAll(dir,manual=false,now=Date.now()) {
  const errors = [];
  let count = 0;
  for (const name of Object.keys(stores)) {
    try {
      const file = path.join(dir,name);
      const bytes = existing(file);
      if (!bytes) continue;
      if (manual) snapshot(file,bytes,'manual',now);
      else periodic(file,bytes,now);
      count++;
    } catch (e) { errors.push(name + ': ' + e.message); }
  }
  return {count,errors};
}
export function writeStore(file,value) {
  const bytes = Buffer.from(JSON.stringify(value,null,2));
  decode(file,bytes);
  const old = existing(file);
  if (old) {
    if (old.equals(bytes)) return;
    periodic(file,old,Date.now());
    snapshot(file,old,'change');
  }
  replace(file,bytes);
  if (!old) {
    try { periodic(file,bytes,Date.now()); }
    catch (e) { console.error('[backup]',e.message); }
  }
}
function readCopy(file,id) {
  if (!pattern.test(id)) throw Error('无效的备份编号');
  const bytes = gunzipSync(fs.readFileSync(path.join(folder(file),id)));
  decode(file,bytes);
  return bytes;
}
export function preview(file,id) {
  const before = existing(file);
  const after = readCopy(file,id);
  const summary = v => Object.fromEntries(Object.entries(v).filter(([,x]) =>
    object(x) || Array.isArray(x)).map(([k,x]) => [k,Object.keys(x).length]));
  let current = '无原文件';
  if (before) {
    try { current = summary(decode(file,before)); }
    catch { current = '原文件损坏，将保留原始副本'; }
  }
  return {current, target:summary(decode(file,after)), stamp:digest(before || '') + ':' + digest(after)};
}
export function restore(file,id,stamp) {
  if (stamp !== preview(file,id).stamp) throw Error('数据已变动，请重新预览');
  const bytes = readCopy(file,id);
  const old = existing(file);
  if (old) {
    let corrupt = false;
    try { decode(file,old); } catch { corrupt = true; }
    if (corrupt) replace(path.join(folder(file),'damaged-'+randomUUID()+'.bin'),old);
    else snapshot(file,old,'restore');
  }
  replace(file,bytes);
}

export function readOps(file) {
  const raw = existing(file);
  if (!raw && listCopies(file).length) throw Error('运营文件缺失，已阻止以空数据启动。请先恢复备份。');
  const data = raw ? decode(file,raw) : {tasks:[],lp:{},shipTd:{},done:{}};
  const ops = { ...data, poTrack:data.poTrack ?? {}, adSnaps:data.adSnaps ?? [] };
  return { ops, revision:digest(JSON.stringify(ops)) };
}
export function commitOps(file,body) {
  if (!object(body) || !keys.every(k => Object.hasOwn(body,k))) return {status:400,error:'运营数据不完整，请刷新页面'};
  const {ops,revision} = readOps(file);
  const next = {...ops};
  for (const k of keys) next[k] = body[k];
  try { validate('ops-v4.json',next); } catch (e) { return {status:400,error:e.message}; }
  const version = digest(JSON.stringify(next));
  if (version === revision) return {status:200,ok:true,revision};
  if (body.baseRevision !== revision) return {
    status:409,error:'服务器记录已变化，请先保留草稿并刷新核对',
    ...(body.includeCurrent === true ? {current:ops,revision} : {})
  };
  writeStore(file,next);
  return {status:200,ok:true,revision:version};
}

// Read only the newest copy for each known store. Never return records or paths.
export function backupInventory(dir) {
  return Object.entries(stores).map(([name,label])=>{
    const file=path.join(dir,name);
    const info={label,source:'unknown',copy:'unknown',count:0};
    try {
      const copies=listCopies(file);
      const latest=copies[0];
      info.count=copies.length;
      if(latest) Object.assign(info,{time:latest.time,type:latest.type});
      const raw=existing(file);
      info.source=raw ? 'invalid' : 'missing';
      if(raw) {
        try { decode(file,raw); info.source='valid'; } catch {}
      }
      if(!latest) info.copy='none';
      else {
        info.copy='invalid';
        const saved=readCopy(file,latest.id);
        info.copy=saved.equals(raw || Buffer.alloc(0)) ? 'current' : 'previous';
      }
    } catch { /* Keep unavailable or damaged state, without exposing exception details. */ }
    return info;
  });
}

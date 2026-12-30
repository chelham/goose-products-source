import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn, spawnSync } from 'node:child_process';
import {startServer,stopServer} from '../server/runtime.mjs';
import {randomInt,randomUUID} from 'node:crypto';
import {replace} from '../server/safeJson.mjs';
import {verifyTunnel} from './verify-tunnel.mjs';
import { loadEnv, ROOT_DIR, updateEnv } from '../server/env.mjs';

loadEnv();

const PORT = Number(process.env.PORT || 3456);
const DATA_DIR = path.join(ROOT_DIR, 'data');
const BIN_DIR = path.join(DATA_DIR, 'bin');
const TUNNEL_FILE = path.join(DATA_DIR, 'tunnel-url.txt');

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(question, (ans) => { rl.close(); resolve(ans.trim()); }));
}

const IS_DAEMON = process.argv.includes('--daemon');

async function ensurePasscode() {
  const cur = String(process.env.MOBILE_PASSCODE || '').trim();
  if (cur) return { changed: false };
  let input = '';
  if (!IS_DAEMON) {
    console.log('\n[安全保护] 首次开启外网访问，必须设置一个手机登录口令（电脑本机依然免密）。');
    input = await ask('请输入 4~16 位手机访问口令（直接回车将自动生成 6 位数字口令）: ');
  }
  if (!input) {
    input = String(randomInt(100000,1000000));
    if (!IS_DAEMON) console.log(`[已生成随机口令] ${input}`);
  }
  if (!/^[^\s\r\n]{4,16}$/.test(input)) throw Error('请设置 4 至 16 位口令');
  updateEnv({MOBILE_PASSCODE:input});
  process.env.MOBILE_PASSCODE=input;
  console.log('[OK] 口令已保存到 .env（下次无需重设，可在 .env 中修改 MOBILE_PASSCODE）。');
  return { changed: true };
}

function findCloudflared() {
  const localBin = path.join(BIN_DIR, process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
  if (fs.existsSync(localBin)) return localBin;
  const check = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['cloudflared'], { encoding: 'utf-8' });
  if (check.status === 0 && check.stdout.trim()) {
    return check.stdout.trim().split(/\r?\n/)[0].trim();
  }
  const winPaths = [
    'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe',
    'C:\\Program Files\\cloudflared\\cloudflared.exe',
  ];
  for (const p of winPaths) {
    if (fs.existsSync(p)) return p;
  }
  return '';
}

function detectSystemProxy() {
  let sysProxy = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy || '';
  if (!sysProxy && process.platform === 'win32') {
    try {
      const reg = spawnSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'], { encoding: 'utf-8' });
      const out = reg.stdout || '';
      if (/ProxyEnable\s+REG_DWORD\s+0x1/i.test(out)) {
        const pm = out.match(/ProxyServer\s+REG_SZ\s+(\S+)/i);
        if (pm && pm[1]) {
          let p = pm[1].trim();
          if (p.includes('https=')) p = p.split(';').find((x) => x.startsWith('https='))?.slice(6) || p;
          else if (p.includes('http=')) p = p.split(';').find((x) => x.startsWith('http='))?.slice(5) || p;
          sysProxy = /^https?:\/\//i.test(p) ? p : `http://${p}`;
        }
      }
    } catch {}
  }
  return sysProxy;
}

async function downloadCloudflared(sysProxy) {
  ensureDir(BIN_DIR);
  const isWin = process.platform === 'win32';
  const dst = path.join(BIN_DIR, isWin ? 'cloudflared.exe' : 'cloudflared');
  const tmpDst = dst + '.' + token + '.part';
  const officialUrl = isWin
    ? 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe'
    : 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64';

  const candidates = [
    { name: 'GitHub 官方直连', url: officialUrl },
  ];

  console.log('[INFO] 首次使用，正在下载免安装版 Cloudflare 加密隧道组件（约 35MB，仅需下载一次）...');
  const curlBin = isWin ? 'curl.exe' : 'curl';
  const hasCurl = spawnSync(curlBin, ['--version'], { stdio: 'ignore' }).status === 0;

  for (const c of candidates) {
    try { if (fs.existsSync(tmpDst)) fs.unlinkSync(tmpDst); } catch {}
    console.log(`\n[INFO] 尝试线路：${c.name} ...`);
    if (hasCurl) {
      const args = ['-L', '--fail', '--proto', '=https', '--connect-timeout', '12', '--speed-limit', '10240', '--speed-time', '15', '-#', '-o', tmpDst];
      if (sysProxy) args.push('-x', sysProxy);
      args.push(c.url);
      const r = spawnSync(curlBin, args, { stdio: 'inherit' });
      if (r.status === 0 && fs.existsSync(tmpDst) && fs.statSync(tmpDst).size > 10 * 1024 * 1024) {
        fs.renameSync(tmpDst, dst);
        if (!isWin) fs.chmodSync(dst, 0o755);
        console.log(`\n[OK] 下载完成 (${Math.round(fs.statSync(dst).size / 1024 / 1024)} MB)：${dst}`);
        return dst;
      }
      console.log(`[WARN] 线路 ${c.name} 下载慢或失败，自动切换下一线路...`);
    } else {
      try {
        const resp = await fetch(c.url, { redirect: 'follow', signal: AbortSignal.timeout(30000) });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const buf = Buffer.from(await resp.arrayBuffer());
        if (buf.length < 10 * 1024 * 1024) throw new Error('文件不完整');
        replace(dst, buf);
        if (!isWin) fs.chmodSync(dst, 0o755);
        console.log(`[OK] 下载完成 (${Math.round(buf.length / 1024 / 1024)} MB)：${dst}`);
        return dst;
      } catch (e) {
        console.log(`[WARN] 线路 ${c.name} 失败 (${e.message || e})，切换下一线路...`);
      }
    }
  }
  try { if (fs.existsSync(tmpDst)) fs.unlinkSync(tmpDst); } catch {}
  throw new Error('所有自动下载线路均超时，请用浏览器手动下载 cloudflared-windows-amd64.exe 改名为 cloudflared.exe 放入 data\\bin\\ 目录');
}

function copyToClipboard(text) {
  if (process.platform === 'win32') {
    spawnSync('clip', [], { input: text, encoding: 'utf-8', windowsHide: true });
  }
}

const owner=path.join(DATA_DIR,'tunnel-owner.txt');
const token=randomUUID();
function owns() {
  try { return fs.readFileSync(owner,'utf8')===token; } catch { return false; }
}

async function main() {
  ensureDir(DATA_DIR);
  if(process.argv.includes('--stop')) {
    fs.rmSync(owner,{force:true});
    fs.rmSync(TUNNEL_FILE,{force:true});
    return;
  }
  replace(owner,Buffer.from(token));
  fs.rmSync(TUNNEL_FILE,{force:true});
  const {changed}=await ensurePasscode();
  if(changed) await stopServer();
  const info=await startServer();
  if(!info.protected) throw Error('手机口令未生效，请重启本机工作台');
  const sysProxy=detectSystemProxy();
  let cfBin = findCloudflared();
  if (!cfBin) {
    try {
      cfBin = await downloadCloudflared(sysProxy);
    } catch (err) {
      console.error('\n[ERROR] 自动下载 cloudflared 失败：', err.message || err);
      console.log('替代方案：可在电脑和手机安装 Tailscale (https://tailscale.com) 组永久私密内网，无需公网隧道。');
      process.exit(1);
    }
  }

  console.log('\n[INFO] 正在建立 Cloudflare HTTPS 加密隧道（HTTP/2 兼容模式），请稍等 3~10 秒...');
  const cfEnv = { ...process.env };
  delete cfEnv.MOBILE_PASSCODE;
  delete cfEnv.LINGXING_MCP_KEY;
  if (sysProxy) {
    cfEnv.HTTPS_PROXY = sysProxy;
    cfEnv.HTTP_PROXY = sysProxy;
    cfEnv.https_proxy = sysProxy;
    cfEnv.http_proxy = sysProxy;
    cfEnv.NO_PROXY = '127.0.0.1,localhost';
    cfEnv.no_proxy = '127.0.0.1,localhost';
  }
  if (!owns()) return;
  const child = spawn(cfBin, ['tunnel', '--url', `http://127.0.0.1:${PORT}`, '--protocol', 'http2', '--no-autoupdate'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: cfEnv,
    windowsHide: true,
  });


  let closed=false, candidate='', buffer='', failures=0;
  const monitor=setInterval(()=>{ if(!owns()) close(); },600);
  const startup=setTimeout(()=>close('HTTPS verification timed out'),90000);
  function close(message) {
    if(closed) return;
    closed=true;
    clearInterval(monitor);
    clearTimeout(startup);
    if(owns()) {
      fs.rmSync(TUNNEL_FILE,{force:true});
      fs.rmSync(owner,{force:true});
    }
    if(message) { console.error(message); process.exitCode=1; }
    child.kill();
  }
  async function check() {
    if(closed || !owns()) return;
    const ok=await verifyTunnel(candidate);
    if(closed || !owns()) return;
    if(ok) {
      clearTimeout(startup);
      failures=0;
      const first=!fs.existsSync(TUNNEL_FILE);
      replace(TUNNEL_FILE,Buffer.from(candidate+'\n'+new Date().toLocaleString('zh-CN')+'\n'));
      if(first) {
        copyToClipboard(candidate);
        console.log('HTTPS OK: '+candidate);
      }
    } else {
      failures++;
      if(failures>=2) fs.rmSync(TUNNEL_FILE,{force:true});
      if(failures>=15) return close('HTTPS verification failed');
    }
    setTimeout(()=>check().catch(()=>close('Tunnel check failed')),ok?15000:2500).unref();
  }
  function output(chunk) {
    if(candidate) return;
    buffer=(buffer+chunk.toString()).slice(-8192);
    const match=buffer.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/i);
    if(!match) return;
    candidate=match[0];
    check().catch(()=>close('Tunnel check failed'));
  }
  child.stdout.on('data',output);
  child.stderr.on('data',output);
  child.on('error',()=>close('Cannot start cloudflared'));
  child.on('exit',()=>close('Tunnel exited'));
  for(const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>close());
}

main().catch(err=>{console.error('[ERROR]',err.message);process.exitCode=1;});

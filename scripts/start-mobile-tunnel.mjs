import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn, spawnSync } from 'node:child_process';
import { loadEnv, ROOT_DIR } from '../server/env.mjs';

loadEnv();

const PORT = Number(process.env.PORT || 3456);
const ENV_PATH = path.join(ROOT_DIR, '.env');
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

function savePasscodeToEnv(pass) {
  let content = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, 'utf-8') : '';
  if (/^MOBILE_PASSCODE=/m.test(content)) {
    content = content.replace(/^MOBILE_PASSCODE=.*$/m, `MOBILE_PASSCODE=${pass}`);
  } else {
    if (content && !content.endsWith('\n')) content += '\n';
    content += `\n# 手机外网访问口令（电脑本机访问免密，手机外网访问需输入此口令）\nMOBILE_PASSCODE=${pass}\n`;
  }
  fs.writeFileSync(ENV_PATH, content, 'utf-8');
  process.env.MOBILE_PASSCODE = pass;
}

const IS_DAEMON = process.argv.includes('--daemon');

async function ensurePasscode() {
  const cur = String(process.env.MOBILE_PASSCODE || '').trim();
  if (cur) return { pass: cur, changed: false };
  let input = '';
  if (!IS_DAEMON) {
    console.log('\n[安全保护] 首次开启外网访问，必须设置一个手机登录口令（电脑本机依然免密）。');
    input = await ask('请输入 4~16 位手机访问口令（直接回车将自动生成 6 位数字口令）: ');
  }
  if (!input) {
    input = String(Math.floor(100000 + Math.random() * 900000));
    console.log(`[已生成随机口令] ${input}`);
  }
  savePasscodeToEnv(input);
  console.log('[OK] 口令已保存到 .env（下次无需重设，可在 .env 中修改 MOBILE_PASSCODE）。');
  return { pass: input, changed: true };
}

function stopOldTunnel() {
  try { if (fs.existsSync(TUNNEL_FILE)) fs.unlinkSync(TUNNEL_FILE); } catch {}
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/IM', 'cloudflared.exe', '/F'], { stdio: 'ignore', windowsHide: true });
  }
}

async function isServerAlive() {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/api/status`, { signal: AbortSignal.timeout(2000) });
    return r.ok;
  } catch {
    return false;
  }
}

async function restartOrStartGooseOps(forceRestart) {
  if (forceRestart && process.platform === 'win32') {
    console.log(`[INFO] 正在重启 GooseOps (${PORT}) 使新口令生效...`);
    spawnSync('powershell', ['-NoProfile', '-Command', `Get-NetTCPConnection -LocalPort ${PORT} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }`], { stdio: 'ignore' });
    await new Promise((r) => setTimeout(r, 800));
  }
  const alive = await isServerAlive();
  if (alive) return;
  console.log(`[INFO] 正在后台启动 GooseOps (${PORT})...`);
  if (process.platform === 'win32' && fs.existsSync(path.join(ROOT_DIR, 'scripts', 'start-silent.vbs'))) {
    spawn('wscript.exe', ['//nologo', path.join(ROOT_DIR, 'scripts', 'start-silent.vbs')], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn(process.execPath, [path.join(ROOT_DIR, 'server', 'index.mjs')], { cwd: ROOT_DIR, detached: true, stdio: 'ignore' }).unref();
  }
  for (let i = 0; i < 15; i++) {
    await new Promise((r) => setTimeout(r, 600));
    if (await isServerAlive()) {
      console.log(`[OK] GooseOps 已就绪：http://localhost:${PORT}`);
      return;
    }
  }
  console.log('[WARN] GooseOps 启动较慢，将继续尝试建立外网隧道...');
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
  const tmpDst = dst + '.part';
  const officialUrl = isWin
    ? 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe'
    : 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64';

  const candidates = [
    { name: 'GitHub 官方直连', url: officialUrl },
    { name: '加速镜像 #1 (ghfast)', url: `https://ghfast.top/${officialUrl}` },
    { name: '加速镜像 #2 (gh-proxy)', url: `https://gh-proxy.com/${officialUrl}` },
    { name: '加速镜像 #3 (ghproxy.net)', url: `https://ghproxy.net/${officialUrl}` },
  ];

  console.log('[INFO] 首次使用，正在下载免安装版 Cloudflare 加密隧道组件（约 35MB，仅需下载一次）...');
  const curlBin = isWin ? 'curl.exe' : 'curl';
  const hasCurl = spawnSync(curlBin, ['--version'], { stdio: 'ignore' }).status === 0;

  for (const c of candidates) {
    try { if (fs.existsSync(tmpDst)) fs.unlinkSync(tmpDst); } catch {}
    console.log(`\n[INFO] 尝试线路：${c.name} ...`);
    if (hasCurl) {
      const args = ['-L', '--fail', '--connect-timeout', '12', '--speed-limit', '10240', '--speed-time', '15', '-#', '-o', tmpDst];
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
        fs.writeFileSync(dst, buf);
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

async function main() {
  console.log('=====================================================');
  console.log('   GooseOps 5.9 · 手机出门外网访问（HTTPS 加密隧道）');
  console.log('=====================================================');

  stopOldTunnel();
  const { pass, changed } = await ensurePasscode();
  await restartOrStartGooseOps(changed);

  const sysProxy = detectSystemProxy();
  if (sysProxy) {
    console.log(`[INFO] 已自动识别系统代理：${sysProxy}`);
  }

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
  if (sysProxy) {
    cfEnv.HTTPS_PROXY = sysProxy;
    cfEnv.HTTP_PROXY = sysProxy;
    cfEnv.https_proxy = sysProxy;
    cfEnv.http_proxy = sysProxy;
    cfEnv.NO_PROXY = '127.0.0.1,localhost';
    cfEnv.no_proxy = '127.0.0.1,localhost';
  }
  const child = spawn(cfBin, ['tunnel', '--url', `http://127.0.0.1:${PORT}`, '--protocol', 'http2', '--no-autoupdate'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: cfEnv,
    windowsHide: true,
  });

  let announced = false;
  const recentLines = [];
  const slowTimer = setTimeout(() => {
    if (!announced) {
      console.log('\n[INFO] 正在连接 Cloudflare 节点，最近状态日志：');
      recentLines.slice(-5).forEach((l) => console.log('  ' + l));
    }
  }, 12000);

  const handleOut = (chunk) => {
    const s = chunk.toString('utf-8');
    s.split(/\r?\n/).forEach((line) => {
      const t = line.trim();
      if (!t) return;
      recentLines.push(t);
      if (recentLines.length > 10) recentLines.shift();
      if (!announced && /ERR|failed|error|Registered tunnel/i.test(t)) {
        console.log('  [隧道] ' + t);
      }
    });
    const m = s.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
    if (m && !announced) {
      announced = true;
      clearTimeout(slowTimer);
      const url = m[0];
      ensureDir(DATA_DIR);
      fs.writeFileSync(TUNNEL_FILE, `${url}\n${new Date().toLocaleString('zh-CN')}\n`, 'utf-8');
      copyToClipboard(url);
      console.log('\n=====================================================');
      console.log('  ✅ 手机出门外网访问已就绪！（链接已自动复制到剪贴板）');
      console.log('=====================================================');
      console.log(`  🌐 手机访问地址： ${url}`);
      console.log(`  🔒 手机登录口令： ${pass}`);
      console.log('-----------------------------------------------------');
      console.log('  1. 直接 Ctrl+V 发到手机微信 / 备忘录点开即可用 4G/5G 访问');
      console.log('  2. 手机验证一次口令后，30 天内免重复输入');
      console.log('  3. 也可在电脑端 GooseOps 左下角点「📱 手机外网看」随时复制');
      console.log('  4. 保持本窗口运行（可最小化），关闭本窗口即立刻断开外网访问');
      console.log('=====================================================\n');
    }
  };

  child.stdout.on('data', handleOut);
  child.stderr.on('data', handleOut);

  const cleanup = () => {
    clearTimeout(slowTimer);
    try { if (fs.existsSync(TUNNEL_FILE)) fs.unlinkSync(TUNNEL_FILE); } catch {}
    try { child.kill(); } catch {}
  };
  process.on('SIGINT', () => { cleanup(); process.exit(0); });
  process.on('SIGTERM', () => { cleanup(); process.exit(0); });
  child.on('exit', (code) => {
    cleanup();
    if (!announced && recentLines.length) {
      console.log('\n[ERROR] 隧道未能成功建立，日志如下：');
      recentLines.slice(-6).forEach((l) => console.log('  ' + l));
    }
    console.log(`\n[INFO] 外网隧道已关闭 (code=${code ?? 0})。`);
    process.exit(code || 0);
  });
}

main().catch((err) => {
  console.error('[ERROR]', err.message || err);
  process.exit(1);
});

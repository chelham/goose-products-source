import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { ROOT_DIR } from './env.mjs';

const REPO = 'chelham/goose-products-source';
const BRANCH = 'main';
const ZIP_URL = `https://github.com/${REPO}/archive/refs/heads/${BRANCH}.zip`;

// Files & directories that MUST NEVER be overwritten or deleted during update
const PRESERVE = new Set(['.env', '.env.local', 'data', 'node_modules', '.git']);

function hasGitRepo() {
  if (!fs.existsSync(path.join(ROOT_DIR, '.git'))) return false;
  const res = spawnSync('git', ['--version'], { stdio: 'ignore' });
  return res.status === 0;
}

function copyTreeSafe(srcDir, dstDir, isRoot = false) {
  let count = 0;
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (isRoot && PRESERVE.has(entry.name)) continue;
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      if (!fs.existsSync(dstPath)) fs.mkdirSync(dstPath, { recursive: true });
      count += copyTreeSafe(srcPath, dstPath, false);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
      count++;
    }
  }
  return count;
}

async function run() {
  const dryRun = process.argv.includes('--dry-run');
  console.log('============================================');
  console.log('  GooseOps Auto-Updater (Data Safe Mode)');
  console.log('============================================');
  console.log('[INFO] Protected local files (never touched): .env, data/');

  if (hasGitRepo() && !dryRun) {
    console.log('[INFO] Git repository detected -> running git pull...');
    const res = spawnSync('git', ['pull', '--ff-only', 'origin', BRANCH], {
      cwd: ROOT_DIR,
      stdio: 'inherit',
    });
    if (res.status === 0) {
      console.log('\n[OK] Updated via git pull! All local data (.env & data/) preserved.');
      return;
    }
    console.log('[WARN] git pull could not fast-forward, falling back to safe ZIP sync...');
  }

  console.log(`[INFO] Downloading latest ${REPO} (${BRANCH})...`);
  const resp = await fetch(`${ZIP_URL}?t=${Date.now()}`, { redirect: 'follow', cache: 'no-store' });
  if (!resp.ok) {
    throw new Error(`Download failed: HTTP ${resp.status} ${resp.statusText}`);
  }
  const buf = Buffer.from(await resp.arrayBuffer());
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gooseops-upd-'));
  const zipPath = path.join(tmpDir, 'latest.zip');
  const extractDir = path.join(tmpDir, 'extracted');
  fs.writeFileSync(zipPath, buf);
  fs.mkdirSync(extractDir, { recursive: true });

  console.log(`[INFO] Downloaded ${Math.round(buf.length / 1024)} KB, extracting...`);
  if (process.platform === 'win32') {
    execFileSync(
      'powershell',
      ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`],
      { stdio: 'inherit' }
    );
  } else {
    execFileSync('unzip', ['-qo', zipPath, '-d', extractDir], { stdio: 'inherit' });
  }

  const topEntries = fs.readdirSync(extractDir).filter((n) => fs.statSync(path.join(extractDir, n)).isDirectory());
  if (!topEntries.length) throw new Error('Unexpected archive structure');
  const srcRoot = path.join(extractDir, topEntries[0]);

  if (dryRun) {
    const files = fs.readdirSync(srcRoot).filter((n) => !PRESERVE.has(n));
    console.log('[DRY-RUN] Verified archive OK. Entries ready to sync:', files.join(', '));
  } else {
    const updated = copyTreeSafe(srcRoot, ROOT_DIR, true);
    console.log(`\n[OK] Updated ${updated} code files! Your .env and data/ were NOT modified.`);
  }

  fs.rmSync(tmpDir, { recursive: true, force: true });
}

run().catch((err) => {
  console.error('\n[ERROR] Update failed:', err.message || err);
  process.exit(1);
});

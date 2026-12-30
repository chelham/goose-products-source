import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

export function loadEnv() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf-8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

import { replace } from './safeJson.mjs';

// Keep unrelated local settings (especially mobile login) across MCP changes.
export function updateEnv(values, file=path.join(ROOT_DIR,'.env')) {
  const old=fs.existsSync(file)?fs.readFileSync(file,'utf8'):'';
  const kept=old.split(/\r?\n/).filter(line=>!Object.hasOwn(values,line.split('=')[0].trim()));
  const entries=Object.entries(values).map(([k,v])=>{
    if(/[\r\n]/.test(String(v))) throw Error('配置不可包含换行');
    return k+'='+v;
  });
  replace(file,Buffer.from([...kept,...entries,''].join('\r\n')));
}

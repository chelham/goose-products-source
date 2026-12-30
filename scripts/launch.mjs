import {startServer,origin} from '../server/runtime.mjs';
import {spawnSync} from 'node:child_process';
await startServer();
if(!process.argv.includes('--silent')) spawnSync('explorer.exe',[origin]);

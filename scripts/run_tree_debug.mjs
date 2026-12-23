import { spawn, spawnSync } from 'node:child_process';
import https from 'node:https';
import http from 'node:http';

const args = process.argv.slice(2);
const isHeadless = args.includes('--headless');
const branchArgs = args.filter((a) => !a.startsWith('--'));
const extraPwFlags = args.filter((a) => a.startsWith('--') && a !== '--headless');

const TARGET_URL = 'https://localhost:5173';

function probeServer(url) {
  return new Promise((resolve) => {
    const client = url.startsWith('https') ? https : http;
    const req = client.get(url, { rejectUnauthorized: false, timeout: 2500 }, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

function runSync(cmd, cmdArgs, label) {
  console.log(`\n============================================================`);
  console.log(`[TREE DEBUG] ${label}`);
  console.log(`============================================================`);
  const res = spawnSync(cmd, cmdArgs, {
    stdio: 'inherit',
    shell: process.platform === 'win32'
  });
  if (res.status !== 0) {
    console.error(`\n[TREE DEBUG] FAILED at: ${label} (exit code ${res.status})`);
    process.exit(res.status || 1);
  }
}

async function main() {
  // 1. Static undefined reference check
  runSync('node', ['scripts/check_undef.mjs'], 'Phase 1A: Static Undefined References Check (lint:undef)');

  // 2. Static React Rules of Hooks check (prevents React #310)
  runSync('node', ['scripts/check_hooks.mjs'], 'Phase 1B: Static React Rules of Hooks Check (lint:hooks)');

  // 3. Ensure local Vite dev server is reachable (auto-start if needed)
  let devServerProc = null;
  let serverReady = await probeServer(TARGET_URL);
  if (!serverReady) {
    console.log(`\n[TREE DEBUG] Local dev server not detected at ${TARGET_URL}. Starting Vite dev server...`);
    devServerProc = spawn('npm', ['run', 'dev'], {
      stdio: 'pipe',
      shell: process.platform === 'win32'
    });
    const startedAt = Date.now();
    while (Date.now() - startedAt < 45_000) {
      await new Promise((r) => setTimeout(r, 800));
      serverReady = await probeServer(TARGET_URL);
      if (serverReady) break;
    }
    if (!serverReady) {
      if (devServerProc) devServerProc.kill();
      console.error(`[TREE DEBUG] Timed out waiting for Vite dev server at ${TARGET_URL}`);
      process.exit(1);
    }
    console.log(`[TREE DEBUG] Vite dev server ready at ${TARGET_URL}.`);
  } else {
    console.log(`\n[TREE DEBUG] Reusing running Vite dev server at ${TARGET_URL}.`);
  }

  // 4. Build Playwright CLI args
  const pwTargets =
    branchArgs.length > 0
      ? branchArgs.map((b) => (b.includes('/') || b.endsWith('.spec.js') ? b : `tests/tree/${b}`))
      : ['tests/tree'];

  const pwArgs = ['playwright', 'test', ...pwTargets, ...(isHeadless ? [] : ['--headed']), ...extraPwFlags];

  let exitCode = 0;
  try {
    console.log(`\n============================================================`);
    console.log(`[TREE DEBUG] Phase 2: Running Tree-Branch Playwright Suite (${isHeadless ? 'Headless' : 'Headed Chrome'})`);
    console.log(`[TREE DEBUG] Command: npx ${pwArgs.join(' ')}`);
    console.log(`============================================================\n`);
    const res = spawnSync('npx', pwArgs, {
      stdio: 'inherit',
      shell: process.platform === 'win32',
      env: {
        ...process.env,
        PW_TREE_HEADLESS: isHeadless ? '1' : '0'
      }
    });
    exitCode = res.status || 0;
  } finally {
    if (devServerProc) {
      console.log('\n[TREE DEBUG] Stopping temporary Vite dev server...');
      if (process.platform === 'win32' && devServerProc.pid) {
        spawnSync('taskkill', ['/PID', String(devServerProc.pid), '/T', '/F'], { stdio: 'ignore' });
      } else {
        devServerProc.kill('SIGTERM');
      }
    }
  }

  if (exitCode === 0) {
    console.log('\n✅ [TREE DEBUG] ALL STATIC GUARDS & TREE BRANCHES PASSED WITH ZERO ERRORS!');
  } else {
    console.error(`\n❌ [TREE DEBUG] FAILED (exit code ${exitCode}). Inspect error output or run "npx playwright show-report" for screenshots/traces.`);
  }
  process.exit(exitCode);
}

main();

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const SRC_ROOT = path.resolve(process.cwd(), 'src');

function collectActiveSourceFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'archive_v1') continue;
      collectActiveSourceFiles(full, out);
    } else if (/\.(js|jsx|ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Strip single-line comments, block comments, and string/template literals
 * so prose like `"initial RMA alert ("` is not flagged as a call expression.
 */
function stripCommentsAndStrings(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/`(?:\\.|[^`\\])*`/g, '``');
}

test('zero native window.confirm / alert / prompt calls remain in active src/', () => {
  const files = collectActiveSourceFiles(SRC_ROOT);
  assert.ok(files.length > 20, 'Expected active src/ files to be scanned');

  const violations = [];
  const callRegex = /\b(?:window\.|globalThis\.|self\.)?(confirm|alert|prompt)\s*\(/g;

  for (const filePath of files) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const stripped = stripCommentsAndStrings(raw);
    const lines = stripped.split(/\r?\n/);
    lines.forEach((line, idx) => {
      let m;
      callRegex.lastIndex = 0;
      while ((m = callRegex.exec(line)) !== null) {
        violations.push(`${path.relative(process.cwd(), filePath)}:${idx + 1}: ${m[0]}`);
      }
    });
  }

  assert.deepEqual(
    violations,
    [],
    `Found forbidden native browser popup calls in active src/:\n${violations.join('\n')}`
  );
});

test('ConfirmActionModal uses z-[160] above nested modals and exposes stable testids', () => {
  const modalPath = path.resolve(SRC_ROOT, 'components/ConfirmActionModal.jsx');
  const src = fs.readFileSync(modalPath, 'utf8');
  assert.match(src, /z-\[160\]/, 'ConfirmActionModal must float above nested modals (z-[160])');
  assert.match(src, /data-testid="confirm-action-modal"/);
  assert.match(src, /data-testid="confirm-action-cancel-btn"/);
  assert.match(src, /data-testid="confirm-action-submit-btn"/);
});

test('App.jsx wires global rma-toast listener at z-[180] above ConfirmActionModal', () => {
  const appPath = path.resolve(SRC_ROOT, 'App.jsx');
  const src = fs.readFileSync(appPath, 'utf8');
  assert.match(src, /addEventListener\(['"]rma-toast['"]/);
  assert.match(src, /data-testid="global-app-toast"/);
  assert.match(src, /z-\[180\]/, 'Global toast must float above ConfirmActionModal (z-[180])');
});

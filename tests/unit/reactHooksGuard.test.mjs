import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { scanReactHooks } from '../../scripts/check_hooks.mjs';

test('Static Guard: zero React Rules of Hooks violations (prevents React Error #310)', () => {
  const rootDir = path.resolve(process.cwd());
  const { scannedFiles, parseErrors, issues } = scanReactHooks(rootDir);

  assert.ok(scannedFiles > 50, `Expected >50 scanned src files, got ${scannedFiles}`);
  assert.equal(parseErrors, 0, `Unexpected parse errors while scanning hooks: ${parseErrors}`);
  assert.deepEqual(
    issues,
    [],
    `React Rules of Hooks violation(s) detected:\n${issues
      .map((i) => `  - ${i.file}:${i.line} (${i.fn}) ${i.hook}(): ${i.reason}`)
      .join('\n')}`
  );
});

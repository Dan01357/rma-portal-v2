import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const parser = require('@babel/parser');
const traverseModule = require('@babel/traverse');
const traverse = traverseModule.default || traverseModule;

const HOOK_RE = /^use[A-Z0-9]/;

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'archive_v1' || entry.name === 'node_modules' || entry.name === 'dist') continue;
      walkFiles(full, out);
    } else if (/\.(js|jsx|mjs)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

export function scanReactHooks(rootDir = process.cwd()) {
  const files = walkFiles(path.join(rootDir, 'src'));
  const issues = [];
  let parseErrors = 0;

  for (const filePath of files) {
    const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
    const code = fs.readFileSync(filePath, 'utf8');
    let ast;
    try {
      ast = parser.parse(code, {
        sourceType: 'module',
        plugins: [
          'jsx',
          'importMeta',
          'topLevelAwait',
          'optionalChaining',
          'nullishCoalescingOperator',
          'classProperties',
          'objectRestSpread'
        ]
      });
    } catch (err) {
      parseErrors += 1;
      issues.push({
        file: rel,
        fn: '<parse>',
        line: err?.loc?.line || 0,
        hook: '<parse>',
        reason: `Parse error: ${err.message}`
      });
      continue;
    }

    traverse(ast, {
      'FunctionDeclaration|FunctionExpression|ArrowFunctionExpression'(fnPath) {
        const body = fnPath.node.body;
        if (!body || body.type !== 'BlockStatement') return;

        let fnName = fnPath.node.id?.name || '';
        if (!fnName && fnPath.parent?.type === 'VariableDeclarator' && fnPath.parent.id?.type === 'Identifier') {
          fnName = fnPath.parent.id.name;
        }
        if (!fnName && fnPath.parent?.type === 'ExportDefaultDeclaration') {
          fnName = 'default';
        }
        // Only inspect React function components (PascalCase / default export) and custom hooks (useXxx)
        const isComponentOrHook = /^[A-Z]/.test(fnName) || HOOK_RE.test(fnName) || fnName === 'default';
        if (!isComponentOrHook) return;

        let sawReturn = false;
        let firstReturnLine = null;

        const visitNode = (node, condDepth) => {
          if (!node || typeof node !== 'object') return;
          // Do not descend into nested functions/callbacks/event handlers
          if (
            node.type === 'FunctionDeclaration' ||
            node.type === 'FunctionExpression' ||
            node.type === 'ArrowFunctionExpression'
          ) {
            return;
          }

          if (node.type === 'ReturnStatement') {
            sawReturn = true;
            if (!firstReturnLine) firstReturnLine = node.loc?.start?.line || 0;
          }

          if (node.type === 'CallExpression') {
            let calleeName = '';
            if (node.callee.type === 'Identifier') {
              calleeName = node.callee.name;
            } else if (
              node.callee.type === 'MemberExpression' &&
              node.callee.object?.type === 'Identifier' &&
              node.callee.object.name === 'React' &&
              node.callee.property?.type === 'Identifier'
            ) {
              calleeName = node.callee.property.name;
            }

            if (HOOK_RE.test(calleeName)) {
              if (condDepth > 0) {
                issues.push({
                  file: rel,
                  fn: fnName,
                  line: node.loc?.start?.line || 0,
                  hook: calleeName,
                  reason: 'Hook called conditionally or inside loop/try/switch'
                });
              } else if (sawReturn) {
                issues.push({
                  file: rel,
                  fn: fnName,
                  line: node.loc?.start?.line || 0,
                  hook: calleeName,
                  reason: `Hook called after early return (L${firstReturnLine})`
                });
              }
            }
          }

          const isBranch =
            node.type === 'IfStatement' ||
            node.type === 'ConditionalExpression' ||
            node.type === 'LogicalExpression' ||
            node.type === 'ForStatement' ||
            node.type === 'ForInStatement' ||
            node.type === 'ForOfStatement' ||
            node.type === 'WhileStatement' ||
            node.type === 'DoWhileStatement' ||
            node.type === 'SwitchStatement' ||
            node.type === 'TryStatement';

          const nextCond = isBranch ? condDepth + 1 : condDepth;

          for (const key of Object.keys(node)) {
            if (key === 'loc' || key === 'start' || key === 'end' || key === 'extra' || key === 'comments') continue;
            const child = node[key];
            if (Array.isArray(child)) {
              for (const item of child) visitNode(item, nextCond);
            } else if (child && typeof child === 'object' && child.type) {
              visitNode(child, nextCond);
            }
          }
        };

        for (const stmt of body.body) {
          visitNode(stmt, 0);
        }
      }
    });
  }

  return { scannedFiles: files.length, parseErrors, issues };
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

if (isDirectRun) {
  const { scannedFiles, parseErrors, issues } = scanReactHooks(process.cwd());
  if (issues.length > 0) {
    console.error(`\n[HOOKS VIOLATION] Found ${issues.length} React Rules of Hooks issue(s):`);
    for (const iss of issues) {
      console.error(`  ${iss.file}:${iss.line} (${iss.fn}) -> ${iss.hook}(): ${iss.reason}`);
    }
  }
  console.log(`\nScanned ${scannedFiles} src files. Parse errors: ${parseErrors}, React Hook order violations: ${issues.length}`);
  if (parseErrors > 0 || issues.length > 0) {
    process.exitCode = 1;
  }
}

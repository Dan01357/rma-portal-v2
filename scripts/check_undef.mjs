import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const parser = require('@babel/parser');
const traverseModule = require('@babel/traverse');
const traverse = traverseModule.default || traverseModule;

const GLOBALS = new Set([
  // Standard JS
  'Array', 'ArrayBuffer', 'BigInt', 'Boolean', 'DataView', 'Date', 'Error', 'EvalError',
  'Float32Array', 'Float64Array', 'Function', 'Infinity', 'Int16Array', 'Int32Array',
  'Int8Array', 'Intl', 'JSON', 'Map', 'Math', 'NaN', 'Number', 'Object', 'Promise',
  'Proxy', 'RangeError', 'ReferenceError', 'Reflect', 'RegExp', 'Set', 'SharedArrayBuffer',
  'String', 'Symbol', 'SyntaxError', 'TypeError', 'URIError', 'Uint16Array', 'Uint32Array',
  'Uint8Array', 'Uint8ClampedArray', 'WeakMap', 'WeakSet', 'decodeURI', 'decodeURIComponent',
  'encodeURI', 'encodeURIComponent', 'eval', 'isFinite', 'isNaN', 'parseFloat', 'parseInt',
  'undefined', 'globalThis', 'structuredClone', 'atob', 'btoa', 'TextEncoder', 'TextDecoder',
  'AbortController', 'AbortSignal', 'Event', 'CustomEvent', 'EventTarget', 'FormData',
  'Headers', 'Request', 'Response', 'URL', 'URLSearchParams', 'Blob', 'File', 'FileReader',
  'ReadableStream', 'WritableStream', 'TransformStream', 'CompressionStream', 'DecompressionStream',
  'crypto', 'fetch', 'console', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
  'queueMicrotask', 'performance', 'arguments',
  // Browser DOM
  'window', 'document', 'navigator', 'location', 'history', 'localStorage', 'sessionStorage',
  'screen', 'alert', 'confirm', 'prompt', 'Image', 'Audio', 'HTMLElement', 'Element', 'Node',
  'SVGElement', 'MutationObserver', 'IntersectionObserver', 'ResizeObserver',
  'requestAnimationFrame', 'cancelAnimationFrame', 'getComputedStyle', 'matchMedia',
  'XMLSerializer', 'DOMParser', 'ClipboardItem', 'Notification', 'MediaStream',
  'AudioContext', 'webkitAudioContext', 'FileList', 'DataTransfer', 'CanvasRenderingContext2D',
  'BroadcastChannel',
  // Node / Serverless
  'process', 'Buffer', 'global', '__dirname', '__filename', 'module', 'exports', 'require',
  // React JSX runtime
  'React'
]);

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

const root = process.cwd();
const files = [
  ...walkFiles(path.join(root, 'src')),
  ...walkFiles(path.join(root, 'api'))
];

let totalIssues = 0;
let parseErrors = 0;

for (const filePath of files) {
  const rel = path.relative(root, filePath).replace(/\\/g, '/');
  const code = fs.readFileSync(filePath, 'utf8');
  let ast;
  try {
    ast = parser.parse(code, {
      sourceType: 'module',
      plugins: ['jsx', 'importMeta', 'topLevelAwait', 'optionalChaining', 'nullishCoalescingOperator', 'classProperties', 'objectRestSpread']
    });
  } catch (err) {
    parseErrors += 1;
    console.error(`[PARSE ERROR] ${rel}: ${err.message}`);
    continue;
  }

  const fileIssues = [];
  const seenKey = new Set();

  const reportUndef = (name, loc) => {
    if (!name || GLOBALS.has(name)) return;
    const line = loc?.start?.line || 0;
    const key = `${name}:${line}`;
    if (seenKey.has(key)) return;
    seenKey.add(key);
    fileIssues.push({ name, line });
  };

  traverse(ast, {
    ReferencedIdentifier(p) {
      const name = p.node.name;
      if (GLOBALS.has(name)) return;
      if (p.parentPath?.isUnaryExpression({ operator: 'typeof' })) return;
      if (p.scope.hasBinding(name)) return;
      reportUndef(name, p.node.loc);
    },
    JSXIdentifier(p) {
      const parent = p.parent;
      if (!parent) return;
      // Only check JSX tag names that start with uppercase (React components)
      const isTagName =
        (parent.type === 'JSXOpeningElement' && parent.name === p.node) ||
        (parent.type === 'JSXMemberExpression' && parent.object === p.node);
      if (!isTagName) return;
      const name = p.node.name;
      if (!/^[A-Z]/.test(name)) return;
      if (GLOBALS.has(name)) return;
      if (p.scope.hasBinding(name)) return;
      reportUndef(`<${name}>`, p.node.loc);
    }
  });

  if (fileIssues.length > 0) {
    totalIssues += fileIssues.length;
    console.log(`\n[UNDEF] ${rel} (${fileIssues.length}):`);
    for (const iss of fileIssues) {
      console.log(`  L${iss.line}: ${iss.name}`);
    }
  }
}

console.log(`\nScanned ${files.length} files. Parse errors: ${parseErrors}, Undefined references: ${totalIssues}`);
if (parseErrors > 0 || totalIssues > 0) {
  process.exitCode = 1;
}

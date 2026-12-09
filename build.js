// Build script to finalize ESM output with explicit .js specifiers and package boundary
const fs = require('fs');
const path = require('path');

const distPath = path.join(__dirname, 'dist');
const esmDir = path.join(distPath, 'esm');
const esmIndexEntry = path.join(distPath, 'index.mjs');

function appendJsExtension(specifier) {
  if (
    specifier.endsWith('.js') ||
    specifier.endsWith('.mjs') ||
    specifier.endsWith('.cjs') ||
    specifier.endsWith('.json')
  ) {
    return specifier;
  }
  return `${specifier}.js`;
}

function rewriteEsmImports(dir) {
  if (!fs.existsSync(dir)) {
    return;
  }

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      rewriteEsmImports(fullPath);
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      let content = fs.readFileSync(fullPath, 'utf-8');
      content = content.replace(
        /(from\s+['"])(\.\.?\/[^'"]+)(['"])/g,
        (_, prefix, spec, suffix) => `${prefix}${appendJsExtension(spec)}${suffix}`,
      );
      content = content.replace(
        /(import\s+['"])(\.\.?\/[^'"]+)(['"])/g,
        (_, prefix, spec, suffix) => `${prefix}${appendJsExtension(spec)}${suffix}`,
      );
      fs.writeFileSync(fullPath, content, 'utf-8');
    }
  }
}

if (!fs.existsSync(esmDir)) {
  throw new Error('ESM build directory dist/esm not found. Run tsc -p tsconfig.esm.json first.');
}

rewriteEsmImports(esmDir);
fs.writeFileSync(path.join(esmDir, 'package.json'), '{\n  "type": "module"\n}\n', 'utf-8');
fs.writeFileSync(
  esmIndexEntry,
  "export * from './esm/index.js';\nexport { default } from './esm/index.js';\n",
  'utf-8',
);

console.log('✓ Dual ESM bundle created at dist/index.mjs');

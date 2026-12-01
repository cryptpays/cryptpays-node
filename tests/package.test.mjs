import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

test('package metadata points to built ESM, CommonJS, and declarations', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.name, '@cryptpays/sdk');
  assert.equal(pkg.version, '0.1.0');
  assert.equal(pkg.homepage, 'https://cryptpays.com');
  assert.equal(pkg.repository.url, 'git+https://github.com/cryptpays/cryptpays-node.git');
  assert.equal(pkg.bugs.url, 'https://github.com/cryptpays/cryptpays-node/issues');
  assert.equal(pkg.publishConfig.access, 'public');
  assert.equal(pkg.engines.node, '>=22');
  assert.deepEqual(pkg.dependencies ?? {}, {});
  assert.deepEqual(pkg.exports['.'], {
    types: './dist/esm/index.d.ts',
    import: './dist/esm/index.js',
    require: './dist/cjs/index.js',
  });
  await Promise.all([
    access(new URL(`../${pkg.exports['.'].import}`, import.meta.url)),
    access(new URL(`../${pkg.exports['.'].require}`, import.meta.url)),
    access(new URL(`../${pkg.exports['.'].types}`, import.meta.url)),
  ]);
});

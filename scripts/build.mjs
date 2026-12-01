import { mkdir, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';

await rm(new URL('../dist', import.meta.url), { recursive: true, force: true });

for (const project of ['tsconfig.json', 'tsconfig.cjs.json']) {
  const result = spawnSync(process.execPath, ['./node_modules/typescript/bin/tsc', '-p', project], {
    cwd: new URL('..', import.meta.url),
    stdio: 'inherit',
  });

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

const commonJsDirectory = new URL('../dist/cjs/', import.meta.url);
await mkdir(commonJsDirectory, { recursive: true });
await writeFile(new URL('package.json', commonJsDirectory), '{"type":"commonjs"}\n', 'utf8');

import { spawnSync } from 'node:child_process';

const tests = ['tests/*.test.mjs', 'tests/*.test.cjs'];
const coverageTargets = [
  ['overall ESM build', 'dist/esm/*.js'],
  ['callback verification', 'dist/esm/callback.js'],
  ['authenticated callback parsing', 'dist/esm/parsers.js'],
  ['HTTP transport and retries', 'dist/esm/transport.js'],
];

for (const [name, include] of coverageTargets) {
  process.stdout.write(`\nCoverage threshold: ${name}\n`);
  const result = spawnSync(
    process.execPath,
    [
      '--test',
      ...(name === 'overall ESM build' ? [] : ['--test-reporter=dot']),
      '--experimental-test-coverage',
      `--test-coverage-include=${include}`,
      '--test-coverage-lines=90',
      ...tests,
    ],
    { stdio: 'inherit' },
  );

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

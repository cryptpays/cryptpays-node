import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const yarn = process.platform === 'win32' ? 'yarn.cmd' : 'yarn';
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const typescript = join(repositoryRoot, 'node_modules', '.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc');

function run(command, arguments_, cwd) {
  const result = spawnSync(command, arguments_, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, CI: 'true' },
  });

  if (result.status !== 0) {
    throw new Error(
      [
        `${command} ${arguments_.join(' ')} failed with exit code ${result.status ?? 'unknown'}.`,
        result.stdout,
        result.stderr,
      ]
        .filter(Boolean)
        .join('\n'),
    );
  }

  return result.stdout;
}

async function filesBelow(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await filesBelow(path)));
    } else if (entry.isFile()) {
      files.push(path);
    }
  }

  return files;
}

function assertArchiveManifest(entries) {
  const required = [
    'package/package.json',
    'package/LICENSE',
    'package/README.md',
    'package/dist/esm/index.js',
    'package/dist/esm/index.d.ts',
    'package/dist/cjs/index.js',
  ];
  const forbidden = [
    /^package\/(?:tests|src|scripts|node_modules|coverage|\.git|\.github)(?:\/|$)/u,
    /^package\/DEVELOPMENT\.md$/u,
    /^package\/(?:yarn\.lock|\.gitignore|tsconfig(?:\.[^/]+)?\.json)$/u,
    /^package\/(?:eslint\.config\.js|\.prettier(?:ignore|rc(?:\.json)?))$/u,
    /(?:^|\/)\.env(?:\.|$)/u,
    /(?:^|\/)(?:npm-debug|yarn-error)\.log$/u,
    /(?:^|\/)(?:\.DS_Store|Thumbs\.db)$/u,
    /(?:^|\/)__snapshots__(?:\/|$)/u,
    /\.(?:test|spec)\.[cm]?[jt]sx?$/u,
  ];

  for (const path of required) {
    if (!entries.includes(path)) {
      throw new Error(`The package archive is missing ${path}.`);
    }
  }

  const leaked = entries.filter((entry) => forbidden.some((pattern) => pattern.test(entry)));
  if (leaked.length > 0) {
    throw new Error(`The package archive contains development artifacts:\n${leaked.join('\n')}`);
  }
}

async function assertNoPrivateMaterial(packageDirectory) {
  const privateKeyPattern = /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/u;
  for (const path of await filesBelow(packageDirectory)) {
    const content = await readFile(path);
    if (privateKeyPattern.test(content.toString('utf8'))) {
      throw new Error(`The package archive contains private-key material in ${basename(path)}.`);
    }
  }
}

const temporaryRoot = await mkdtemp(join(tmpdir(), 'cryptpays-sdk-package-'));

try {
  const archive = join(temporaryRoot, 'cryptpays-sdk.tgz');
  run(yarn, ['pack', '--filename', archive], repositoryRoot);

  const entries = run('tar', ['-tzf', archive], repositoryRoot).split('\n').filter(Boolean);
  assertArchiveManifest(entries);

  const extracted = join(temporaryRoot, 'extracted');
  await mkdir(extracted);
  run('tar', ['-xzf', archive, '-C', extracted], repositoryRoot);
  await assertNoPrivateMaterial(join(extracted, 'package'));

  const archivedPackage = JSON.parse(await readFile(join(extracted, 'package', 'package.json'), 'utf8'));
  if (
    archivedPackage.name !== '@cryptpays/sdk' ||
    archivedPackage.version !== '0.1.0' ||
    archivedPackage.homepage !== 'https://cryptpays.com' ||
    archivedPackage.repository?.url !== 'git+https://github.com/cryptpays/cryptpays-node.git' ||
    archivedPackage.bugs?.url !== 'https://github.com/cryptpays/cryptpays-node/issues' ||
    archivedPackage.publishConfig?.access !== 'public'
  ) {
    throw new Error('The package archive identity is incorrect.');
  }

  const consumer = join(temporaryRoot, 'consumer');
  await mkdir(consumer);
  await writeFile(
    join(consumer, 'package.json'),
    JSON.stringify(
      {
        name: 'cryptpays-sdk-smoke-test',
        private: true,
        type: 'module',
      },
      null,
      2,
    ),
  );
  run(npm, ['install', '--ignore-scripts', '--no-audit', '--no-fund', archive], consumer);

  await writeFile(
    join(consumer, 'esm.mjs'),
    [
      "import { CallbackLifecycle, CallbackVerifier, CryptPaysClient } from '@cryptpays/sdk';",
      "if (typeof CryptPaysClient !== 'function' || typeof CallbackVerifier !== 'function' || CallbackLifecycle.Confirmed !== 'sent') process.exit(1);",
    ].join('\n'),
  );
  await writeFile(
    join(consumer, 'commonjs.cjs'),
    [
      "const sdk = require('@cryptpays/sdk');",
      "if (typeof sdk.CryptPaysClient !== 'function' || typeof sdk.CallbackVerifier !== 'function' || sdk.CallbackLifecycle.Pending !== 'pending') process.exit(1);",
      "if ('VerifiedCallback' in sdk) process.exit(1);",
    ].join('\n'),
  );
  await writeFile(
    join(consumer, 'types.ts'),
    [
      "import { CallbackLifecycle, CallbackTransport, CryptPaysClient, RetryPolicy, type CallbackPayload, type CreatePaymentRequest, type VerifiedCallback } from '@cryptpays/sdk';",
      'const client = new CryptPaysClient({ retryPolicy: RetryPolicy.none() });',
      "const request: CreatePaymentRequest = { ticker: 'bep20_usdt', callbackUrl: 'https://merchant.example/callback', addressOut: 'destination', callbackTransport: CallbackTransport.JsonPost };",
      'const verified: VerifiedCallback | undefined = undefined;',
      'const payload: CallbackPayload | undefined = undefined;',
      'void client; void request; void verified; void payload; void CallbackLifecycle.Pending;',
    ].join('\n'),
  );

  run(process.execPath, ['esm.mjs'], consumer);
  run(process.execPath, ['commonjs.cjs'], consumer);
  run(
    typescript,
    [
      '--noEmit',
      '--strict',
      '--skipLibCheck',
      '--module',
      'NodeNext',
      '--moduleResolution',
      'NodeNext',
      '--target',
      'ES2022',
      'types.ts',
    ],
    consumer,
  );

  process.stdout.write(`Package archive and isolated npm install checks passed (${entries.length} entries).\n`);
} finally {
  await rm(temporaryRoot, { recursive: true, force: true });
}

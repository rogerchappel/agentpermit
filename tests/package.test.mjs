import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = process.cwd();

test('packed package contains resolvable bin, main, and exports targets', () => {
  const temp = mkdtempSync(path.join(tmpdir(), 'agentpermit-pack-'));
  try {
    const output = execFileSync('npm', ['pack', '--json', '--pack-destination', temp], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const [{ filename, files }] = JSON.parse(output);
    const packed = new Set(files.map(({ path: file }) => file));
    const metadata = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
    const targets = [metadata.bin.agentpermit, metadata.main, metadata.exports['.'].import];

    for (const target of targets) {
      const relative = target.replace(/^\.\//, '');
      assert.ok(packed.has(relative), `${target} is missing from the package tarball`);
    }

    const packageDir = path.join(temp, 'installed');
    execFileSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--prefix', packageDir, path.join(temp, filename)], {
      cwd: root,
      stdio: 'pipe',
    });
    const installed = path.join(packageDir, 'node_modules', metadata.name);
    for (const target of targets) {
      assert.ok(readFileSync(path.join(installed, target.replace(/^\.\//, ''))).length > 0, `${target} cannot be resolved after install`);
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { checkWorkflow } from '../scripts/check-ci-workflow.mjs';

const validWorkflow = await readFile(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
const npmBranchStart = validWorkflow.indexOf('          elif [ -f package-lock.json ]; then');
const npmBranchEnd = validWorkflow.indexOf('          else\n', validWorkflow.indexOf('npm run package:smoke --if-present', npmBranchStart));
const npmBranch = validWorkflow.slice(npmBranchStart, npmBranchEnd);
const withNpmBranch = (branch) => validWorkflow.slice(0, npmBranchStart) + branch + validWorkflow.slice(npmBranchEnd);

test('CI npm fallback accepts the repository workflow', () => {
  assert.equal(checkWorkflow(validWorkflow), true);
});

test('CI selects the frozen pnpm install when pnpm-lock.yaml exists', () => {
  assert.match(validWorkflow, /if \[ -f pnpm-lock\.yaml \]; then[\s\S]*?pnpm install --frozen-lockfile[\s\S]*?elif \[ -f package-lock\.json \]; then/);
  assert.equal((validWorkflow.match(/^\s+pnpm install --frozen-lockfile$/gm) ?? []).length, 1);
});

test('CI selects npm ci when package-lock.json exists and pnpm lockfile does not', () => {
  assert.match(validWorkflow, /elif \[ -f package-lock\.json \]; then[\s\S]*?npm ci[\s\S]*?npm run release:check/);
  assert.equal((validWorkflow.match(/^\s+npm ci$/gm) ?? []).length, 1);
});

test('CI npm fallback identifies the package-lock branch despite its separate install', () => {
  assert.equal((validWorkflow.match(/^\s+npm ci$/gm) ?? []).length, 1);
  assert.match(validWorkflow, /npm ci\n[\s\S]*npm run check --if-present/);
  assert.equal(checkWorkflow(validWorkflow), true);
});

test('CI npm fallback rejects a missing package-lock install', () => {
  const withoutInstall = validWorkflow.replace('            npm ci\n', '');
  assert.throws(() => checkWorkflow(withoutInstall), /expected npm install in package-lock branch/);
});

test('CI npm fallback rejects missing commands', () => {
  assert.throws(() => checkWorkflow(withNpmBranch(npmBranch.replace('npm run smoke --if-present\n', ''))));
});

test('CI npm fallback rejects reordered commands', () => {
  const reordered = withNpmBranch(npmBranch.replace(
    'npm run check --if-present\n              npm test --if-present',
    'npm test --if-present\n              npm run check --if-present',
  ));
  assert.throws(() => checkWorkflow(reordered));
});

test('CI npm fallback rejects duplicate commands', () => {
  assert.throws(() => checkWorkflow(withNpmBranch(npmBranch.replace(
    'npm run build --if-present\n',
    'npm run build --if-present\n              npm run build --if-present\n',
  ))));
});

test('CI npm fallback rejects changed commands', () => {
  assert.throws(() => checkWorkflow(withNpmBranch(npmBranch.replace('npm test --if-present', 'npm test'))));
});

test('CI npm fallback rejects a missing closing fi', () => {
  const malformed = withNpmBranch(npmBranch.replace('            fi\n', ''));
  assert.throws(() => checkWorkflow(malformed), /expected npm fallback closing fi/);
});

test('CI npm fallback is not spoofed by an unrelated earlier else/fi pair', () => {
  const unrelatedBlock = [
    '          if [ -f unrelated.lock ]; then',
    '            echo unrelated',
    '            else',
    '            echo unrelated fallback',
    '            fi',
  ].join('\n');
  const malformed = `${unrelatedBlock}\n${validWorkflow.replace('            else\n              npm run check --if-present', '            npm run check --if-present')}`;
  assert.throws(() => checkWorkflow(malformed), /expected npm fallback else branch/);
});

test('CI npm fallback rejects nested else/fi that closes the wrong branch', () => {
  const nested = npmBranch.replace(
    '            else\n              npm run check --if-present',
    '            if [ -n "$NESTED" ]; then\n              echo nested\n            else\n              echo nested fallback\n            fi\n            else\n              npm run check --if-present',
  );
  const malformed = withNpmBranch(nested);
  assert.throws(() => checkWorkflow(malformed));
});

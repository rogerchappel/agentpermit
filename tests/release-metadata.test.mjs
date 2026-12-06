import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url)));
const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
const publicationState = JSON.parse(
  await readFile(new URL('../docs/publication-state.json', import.meta.url), 'utf8'),
);
const releaseWorkflow = await readFile(
  new URL('../.github/workflows/release.yml', import.meta.url),
  'utf8',
);

test('release metadata uses the maintainer scope and retains the CLI name', () => {
  assert.equal(manifest.name, '@rogerchappel/agentpermit');
  assert.equal(manifest.publishConfig?.access, 'public');
  assert.equal(manifest.bin?.agentpermit, './dist/cli.js');
});

test('installation docs cannot resolve to the unrelated unscoped package', () => {
  assert.equal(publicationState.npm.package, '@rogerchappel/agentpermit');
  assert.equal(publicationState.npm.published, false);
  assert.doesNotMatch(readme, /npm install @rogerchappel\/agentpermit/);
  assert.doesNotMatch(readme, /npm install(?: --\S+)* agentpermit(?:\s|$)/m);
});

test('tag releases install a trusted-publishing npm CLI before dependencies', () => {
  assert.match(releaseWorkflow, /NPM_VERSION: 11\.5\.1/);
  assert.match(releaseWorkflow, /npm install --global "npm@\$NPM_VERSION"/);
  assert.match(releaseWorkflow, /major > 11 \|\| \(major === 11 && minor >= 5\)/);

  const npmCli = releaseWorkflow.indexOf('npm install --global "npm@$NPM_VERSION"');
  const dependencies = releaseWorkflow.indexOf('run: npm ci');
  assert.ok(npmCli < dependencies, 'publishing npm CLI must be installed before npm ci');
});

test('tag releases publish the exact inspected tarball before announcing it', () => {
  assert.match(releaseWorkflow, /push:\s*\n\s+tags:\s*\n\s+- 'v\*\.\*\.\*'/);
  assert.match(releaseWorkflow, /artifact="\$\(npm pack[\s\S]+printf 'artifact=%s\\n' "\$artifact" >> "\$GITHUB_OUTPUT"/);

  const publish = releaseWorkflow.indexOf(
    'npm publish "${{ steps.package.outputs.artifact }}" --access public --provenance',
  );
  const githubRelease = releaseWorkflow.indexOf(
    'gh release create "${GITHUB_REF_NAME}" --notes-file RELEASE_NOTES.md "${{ steps.package.outputs.artifact }}"',
  );

  assert.notEqual(publish, -1, 'tag workflow must publish to npm');
  assert.notEqual(githubRelease, -1, 'GitHub release must attach the inspected tarball');
  assert.ok(publish < githubRelease, 'npm publication must precede the GitHub release');
});

test('non-tag events cannot enter the publishing workflow', () => {
  assert.doesNotMatch(releaseWorkflow, /pull_request:|workflow_dispatch:/);
  assert.doesNotMatch(releaseWorkflow, /npm publish[^\n]*--dry-run/);
});

test('packed npm metadata preserves package and executable identity', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { execFileSync } = await import('node:child_process');
  const dir = await mkdtemp(join(tmpdir(), 'agentpermit-packed-contract-'));
  try {
    const packed = JSON.parse(execFileSync('npm', ['pack', '--json', '--pack-destination', dir], { encoding: 'utf8' }))[0];
    const metadata = JSON.parse(execFileSync('tar', ['-xOzf', join(dir, packed.filename), 'package/package.json'], { encoding: 'utf8' }));
    assert.equal(metadata.name, '@rogerchappel/agentpermit');
    assert.equal(metadata.version, manifest.version);
    assert.equal(metadata.bin.agentpermit, './dist/cli.js');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

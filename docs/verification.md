# Verification

Release candidates should pass the same gates enforced by `.github/workflows/ci.yml`.
After a clean install (`npm ci`), run the release-check command below; its scripts
cover the workflow gates for tests, type checking, docs, CI configuration, shell
syntax, build, smoke behavior, and packed-package contents. The underlying script
commands are declared in `package.json`.

```sh
npm run release:check
```

For an explicit, auditable gate-by-gate run, use:

```sh
npm test
npm run check
npm run docs:check
npm run ci:check
npm run shell:check
npm run build
npm run smoke
npm run package:smoke
node dist/cli.js check fixtures/mixed --format text
```

The mixed fixture intentionally exits `1` because it contains deny findings. A
passing smoke test asserts that behavior instead of hiding it.

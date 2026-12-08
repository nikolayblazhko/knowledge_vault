# Visual checks

The visual suite uses the locally installed Chrome via Playwright (`channel: 'chrome'`).
It expects a running stack and deterministic data:

```bash
docker compose up -d
npm run seed
VAULT_BASE_URL=http://127.0.0.1:8080 \
VAULT_TEST_EMAIL=e2e@vault.local \
VAULT_TEST_PASSWORD=secret123 \
npm run test:visual
```

`npm run seed` is idempotent: it creates the account, a workspace, a vault and a
fixed set of notes. Run it after every `docker compose down -v`, otherwise the
tests skip or the tree assertions fail.

`baseline.spec.ts` compares against files in `tests/visual/baseline.spec.ts-snapshots/`.
Create or refresh the baselines explicitly:

```bash
VAULT_BASE_URL=... VAULT_TEST_EMAIL=... VAULT_TEST_PASSWORD=... \
npm run test:visual:update
```

Pixel comparisons are tagged `@pixel` and run only locally: font and Chrome
versions on CI runners make them flaky. CI runs the functional specs with
`--grep-invert @pixel`. Baselines are committed for local use.

The account named by `VAULT_TEST_EMAIL` does not have to own a vault: helpers
switch to the first organization workspace when the landing page is empty.

`screens.spec.ts` only writes screenshots to `test-results/visual/` for manual review;
it does not fail on visual changes.

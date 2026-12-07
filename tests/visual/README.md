# Visual checks

The visual suite uses the locally installed Chrome via Playwright (`channel: 'chrome'`).

```bash
VAULT_BASE_URL=http://127.0.0.1:8080 \
VAULT_TEST_EMAIL=qa@example.com \
VAULT_TEST_PASSWORD=secret \
npm run test:visual
```

`baseline.spec.ts` compares against files in `tests/visual/baseline.spec.ts-snapshots/`.
Create or refresh the baselines explicitly:

```bash
VAULT_BASE_URL=... VAULT_TEST_EMAIL=... VAULT_TEST_PASSWORD=... \
npm run test:visual:update
```

The account named by `VAULT_TEST_EMAIL` must own at least one vault: the
administration specs open the user menu, which only exists in the workspace
shell.

`screens.spec.ts` only writes screenshots to `test-results/visual/` for manual review;
it does not fail on visual changes.

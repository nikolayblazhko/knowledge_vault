import { expect, test } from '@playwright/test';
import { CREDENTIALS_MISSING, email, login, openFirstNote, password } from './helpers';

test.skip(!email || !password, CREDENTIALS_MISSING);

type Scale = Record<string, number>;

async function readScale(page: import('@playwright/test').Page): Promise<Scale> {
  return page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    const read = (name: string) => Number.parseInt(style.getPropertyValue(name).trim(), 10);
    return {
      base: read('--z-base'),
      sticky: read('--z-sticky'),
      dropdown: read('--z-dropdown'),
      overlay: read('--z-overlay'),
      modal: read('--z-modal'),
      popover: read('--z-popover'),
      toast: read('--z-toast'),
      tooltip: read('--z-tooltip'),
    };
  });
}

function zIndexOf(page: import('@playwright/test').Page, selector: string) {
  return page.locator(selector).first().evaluate((node) => {
    return Number.parseInt(getComputedStyle(node).zIndex, 10);
  });
}

test('overlays follow the z-index scale', async ({ page }) => {
  await login(page);

  const scale = await readScale(page);
  const order = [
    'base',
    'sticky',
    'dropdown',
    'overlay',
    'modal',
    'popover',
    'toast',
    'tooltip',
  ] as const;

  for (const [index, name] of order.entries()) {
    expect(Number.isFinite(scale[name]), `${name} token is not a number`).toBe(true);
    if (index > 0) expect(scale[name]).toBeGreaterThan(scale[order[index - 1]]);
  }

  const opened = await openFirstNote(page);

  if (opened) {
    await page.locator('.mode-switch').getByRole('button', { name: 'Live' }).click();
    await expect(page.locator('.cm-format-toolbar')).toHaveCount(1);
    expect(await zIndexOf(page, '.cm-format-toolbar')).toBe(scale.popover);

    await page.locator('.tree-row.file[data-tree-path$=".md"]').first().click({ button: 'right' });
    await expect(page.locator('.context-menu')).toBeVisible();
    expect(await zIndexOf(page, '.context-menu')).toBe(scale.tooltip);
    await page.keyboard.press('Escape');
  }

  await page.keyboard.press('Control+,');
  await expect(page.locator('.modal.settings')).toBeVisible();
  expect(await zIndexOf(page, '.modal-scrim')).toBe(scale.modal);
  await page.keyboard.press('Escape');
  await expect(page.locator('.modal-scrim')).toHaveCount(0);
});

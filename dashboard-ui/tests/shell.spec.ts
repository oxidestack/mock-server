// The shell: every view has a route that renders in every language, the navigation menus and the compact menu reach
// them, back and forward move between them, the theme is kept, and the shortcuts list opens from the keyboard.
import { readFileSync } from 'node:fs';
import { expect, test } from './server.ts';

const VIEWS = [
  'get-started', 'composer', 'scenarios', 'grpc', 'async', 'dashboard', 'traffic', 'sessions', 'metrics',
  'verification', 'contract', 'slo', 'drift', 'chaos', 'performance', 'optimise', 'mcp-health', 'breakpoints',
  'audit', 'library', 'cluster',
];
const messages = (lang: string): Record<string, string> =>
  JSON.parse(readFileSync(new URL(`../src/i18n/${lang}.json`, import.meta.url), 'utf8'));

for (const lang of ['en', 'ru', 'zh', 'es']) {
  test(`every view renders in ${lang}`, async ({ page, server }) => {
    const text = messages(lang);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`${server.origin}/mockserver/dashboard/?lang=${lang}#/get-started`);
    for (const view of VIEWS) {
      await page.evaluate((id) => (location.hash = `#/${id}`), view);
      await expect(page.locator('.view-description')).toHaveText(text[`view.${view}.description`]!);
      await expect(page.locator('.view-failed')).toHaveCount(0);
    }
    expect(errors).toEqual([]);
  });
}

test('the navigation menus open views, and back and forward move between them', async ({ page, server }) => {
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=en`);
  await expect(page).toHaveURL(/#\/get-started$/);
  const nav = page.getByRole('navigation', { name: 'Views' }).first();
  await nav.getByRole('button', { name: 'Verify' }).click();
  await page.getByRole('menuitem', { name: /^Drift/ }).click();
  await expect(page).toHaveURL(/#\/drift$/);
  await expect(nav.getByRole('button', { name: 'Verify' })).toHaveClass(/current/);
  await nav.getByRole('button', { name: 'AI' }).click();
  await page.getByRole('menuitem', { name: /^Trace/ }).click();
  await expect(nav.getByRole('button', { name: 'AI' })).toHaveClass(/current/);
  await expect(nav.getByRole('button', { name: 'Observe' })).toHaveClass(/current/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/drift$/);
  await page.goForward();
  await expect(page).toHaveURL(/#\/sessions$/);
  await page.reload();
  await expect(page.locator('.view-description')).toHaveText(messages('en')['view.sessions.description']!);
});

test('an unknown view in the link opens the last view, and mcp-tools opens Mocks', async ({ page, server }) => {
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=en#/mcp-tools`);
  await expect(page).toHaveURL(/#\/composer$/);
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=en#/no-such-view`);
  await expect(page).toHaveURL(/#\/composer$/);
});

test.describe('on a narrow window', () => {
  test.use({ viewport: { width: 800, height: 700 } });
  test('one menu lists every view by group', async ({ page, server }) => {
    await page.goto(`${server.origin}/mockserver/dashboard/?lang=en`);
    await page.getByRole('button', { name: 'All views' }).click();
    await expect(page.getByRole('group', { name: 'Resilience' })).toBeVisible();
    await page.getByRole('group', { name: 'Inspect' }).getByRole('menuitem', { name: /^Cluster/ }).click();
    await expect(page).toHaveURL(/#\/cluster$/);
  });
});

test('the theme follows the system at first, and the choice survives a reload', async ({ page, server }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=en`);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Theme' }).click();
  await expect(page.getByRole('menuitemradio', { name: 'As in the system' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Theme' }).click();
  await page.getByRole('menuitemradio', { name: 'Light' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.getByRole('button', { name: 'Theme' }).click();
  await page.getByRole('menuitemradio', { name: 'As in the system' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('the shell is reachable by keyboard, and ? opens the shortcuts list', async ({ page, server }) => {
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=en`);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'MockServer' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Mock', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: /^Get Started/ })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: /^Mocks/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/composer$/);
  await page.keyboard.press('?');
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Search the log messages');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('the bar keeps its width across views, so it never wraps onto a second row when the view changes', async ({ page, server }) => {
  await page.setViewportSize({ width: 1600, height: 800 });
  const end = page.getByRole('banner').locator('.bar-end');
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=en#/dashboard`);
  await expect(page.getByRole('banner').getByRole('button', { name: 'Following' })).toBeVisible();
  const live = (await end.boundingBox())!.width;
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=en#/slo`);
  await expect(page.getByRole('banner').getByRole('button', { name: 'Following' })).toBeHidden();
  expect((await end.boundingBox())!.width).toBe(live);
});

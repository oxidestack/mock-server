// The language: chosen from the page URL, the stored choice or the browser's languages, switched by the picker without
// a reload, and kept across one.
import { expect, test } from './server.ts';

const titles = {
  en: 'This dashboard is a preview',
  ru: 'Это предварительная версия панели',
  zh: '此控制台为预览版',
  es: 'Este panel es una versión preliminar',
};

test.describe('the language', () => {
  test.use({ locale: 'de-DE' });

  test('is English for a browser in none of the four', async ({ page, server }) => {
    await page.goto(`${server.origin}/mockserver/dashboard/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(titles.en);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });

  test('switches with the picker and survives a reload', async ({ page, server }) => {
    await page.goto(`${server.origin}/mockserver/dashboard/`);
    const picker = page.getByRole('combobox', { name: 'Language' });
    await picker.selectOption({ label: 'Русский' });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(titles.ru);
    await expect(page.getByRole('combobox', { name: 'Язык' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(titles.ru);
    await page.getByRole('combobox', { name: 'Язык' }).selectOption({ label: '中文' });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(titles.zh);
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  });

  test('comes from ?lang= first, and is kept', async ({ page, server }) => {
    await page.goto(`${server.origin}/mockserver/dashboard/?lang=es`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(titles.es);
    await page.goto(`${server.origin}/mockserver/dashboard/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(titles.es);
  });
});

test.describe('for a Russian browser', () => {
  test.use({ locale: 'ru-RU' });

  test('the language is Russian', async ({ page, server }) => {
    await page.goto(`${server.origin}/mockserver/dashboard/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(titles.ru);
  });
});

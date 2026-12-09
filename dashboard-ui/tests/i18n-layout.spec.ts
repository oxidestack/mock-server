// The translations must fit: in Russian, Chinese and Spanish at 1024 px wide the bar stays inside the window, buttons keep
// their label on one line (a Chinese "Copy" once stacked its two characters), and a placeholder is not cut off.
import type { Page } from '@playwright/test';
import { expect, test } from './server.ts';

const LANGUAGES = ['ru', 'zh', 'es'] as const;

test.use({ viewport: { width: 1024, height: 768 } });

const open = async (page: Page, origin: string, lang: string, view: string) => {
  await page.goto(`${origin}/mockserver/dashboard/?lang=${lang}#/${view}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
};

/** Buttons whose label runs over more than one line. */
const wrappedButtons = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('button.button, button[role=tab]')]
      .filter((el) => el.offsetWidth > 0)
      .filter((el) => {
        const style = getComputedStyle(el);
        const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.3;
        return el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) > line * 1.5;
      })
      .map((el) => el.textContent?.trim() ?? ''),
  );

/** Text fields whose placeholder is wider than the field. */
const clippedPlaceholders = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.createElement('canvas').getContext('2d')!;
    return [...document.querySelectorAll<HTMLInputElement>('input[placeholder]')]
      .filter((el) => el.offsetWidth > 0 && el.value === '')
      .filter((el) => {
        const style = getComputedStyle(el);
        canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const room = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        return canvas.measureText(el.placeholder).width > room + 1;
      })
      .map((el) => el.placeholder);
  });

for (const lang of LANGUAGES) {
  test.describe(`in ${lang} at 1024 px`, () => {
    test('the bar and the page stay inside the window', async ({ page, server }) => {
      await open(page, server.origin, lang, 'get-started');
      const outside = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.bar *')].filter((el) => el.offsetWidth > 0 && el.getBoundingClientRect().right > innerWidth + 1).map((el) => el.className));
      expect(outside).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });

    for (const view of ['get-started', 'verification', 'chaos', 'scenarios']) {
      test(`${view}: buttons keep one line and placeholders fit`, async ({ page, server }) => {
        await open(page, server.origin, lang, view);
        expect(await wrappedButtons(page)).toEqual([]);
        expect(await clippedPlaceholders(page)).toEqual([]);
      });
    }
  });
}

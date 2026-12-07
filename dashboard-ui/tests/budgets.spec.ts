// The timing budgets of budgets.json that need a browser, at 4x CPU throttling against a local server.
import { readFileSync } from 'node:fs';
import { expect, test } from './server.ts';

const budgets = JSON.parse(readFileSync(new URL('../budgets.json', import.meta.url), 'utf8')) as {
  browser: { firstRenderMs: number };
};

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

test.describe('in a Russian browser at 4x CPU throttling', () => {
  test.use({ locale: 'ru-RU' });

  test('the shell is drawn in its language within the first-render budget', async ({ page, server }) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const times: number[] = [];
    for (let run = 0; run < 5; run++) {
      // a fresh document each run: going to the same URL again only changes its fragment, which keeps the first
      // load's `shell-ready` mark, so all five runs would read one cold load
      await page.goto('about:blank');
      await page.goto(`${server.origin}/mockserver/dashboard/#/get-started`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Начало работы');
      times.push(await page.evaluate(() => performance.getEntriesByName('shell-ready')[0]!.startTime));
    }
    test.info().annotations.push({ type: 'first render, ms', description: times.map(Math.round).join(', ') });
    expect(median(times)).toBeLessThanOrEqual(budgets.browser.firstRenderMs);
  });
});

// The Import tab in Mocks against a real server: a link opens it with the format it names, an import registers the
// mocks the list then shows, and a mock the import's lint names opens in the editor.
import { expect, test } from './server.ts';

const OPENAPI = `openapi: 3.0.0
info: {title: Pets, version: "1"}
paths:
  /pets:
    get:
      operationId: listPets
      responses:
        "200":
          description: ok
          content:
            application/json:
              example: [{"id": 1}]
`;

test('a link opens the Import tab with its format, and the import lands in the list', async ({ page, ownServer }) => {
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/composer?import=openapi`);
  await expect(page.getByRole('tab', { name: 'Import' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Format')).toHaveValue('openapi');
  await page.getByLabel('Document').fill(OPENAPI);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText('1 expectation created or updated.')).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Existing mocks' }).getByRole('button', { name: /^openapi/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Create' }).click();
  await expect(page).toHaveURL(/#\/composer$/);
  await expect(page.getByRole('button', { name: 'Register' })).toBeVisible();
});

test('the live view empty state opens the import in Mocks', async ({ page, ownServer }) => {
  await page.goto(`${ownServer.origin}/mockserver/dashboard/?lang=en#/dashboard`);
  await page.getByRole('link', { name: /import/i }).first().click();
  await expect(page).toHaveURL(/#\/composer\?import=openapi$/);
  await expect(page.getByLabel('Format')).toHaveValue('openapi');
});

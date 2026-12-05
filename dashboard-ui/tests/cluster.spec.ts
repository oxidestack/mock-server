// Cluster against a real server: a single server shown as its own coordinator and only member, with the cluster
// name from the configuration, the reading paused and resumed, and the view in Chinese.
import { expect, test } from './server.ts';

test('shows a single server as its own coordinator and only member', async ({ page, server }) => {
  const cluster = (await (await fetch(`${server.origin}/mockserver/cluster`)).json()) as { nodeId: string };
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=en#/cluster`);
  await expect(page.locator('.cluster-mode')).toHaveText('Single server');
  await expect(page.getByText('1 member', { exact: true })).toBeVisible();
  await expect(page.getByText(/Start it with clusterEnabled=true/)).toBeVisible();
  await expect(page.locator('.cluster-facts')).toContainText(cluster.nodeId);
  await expect(page.locator('.cluster-facts')).toContainText('(this node)');
  await expect(page.locator('.cluster-facts')).toContainText('mockserver-cluster');
  const row = page.getByRole('row', { name: new RegExp(cluster.nodeId) });
  await expect(row).toContainText('coordinator');
  await expect(row).toContainText('yes');
  await page.getByLabel('Refresh every 5 seconds').uncheck();
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(row).toBeVisible();
});

test('Cluster speaks Chinese', async ({ page, server }) => {
  await page.goto(`${server.origin}/mockserver/dashboard/?lang=zh#/cluster`);
  await expect(page.locator('.cluster-mode')).toHaveText('单机服务器');
  await expect(page.getByRole('columnheader', { name: '角色' })).toBeVisible();
});

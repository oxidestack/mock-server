import { createRoot } from 'solid-js';
import { expect, test } from 'vitest';
import { allFollowing, anyLivePanel, createFollow, toggleAll } from './follow.ts';

test('the bar control sets every registered panel and leaves with its view', () => {
  expect(anyLivePanel()).toBe(false);
  expect(allFollowing()).toBe(false);
  createRoot((dispose) => {
    const a = createFollow();
    const b = createFollow();
    expect(allFollowing()).toBe(true);
    toggleAll();
    expect([a.following(), b.following()]).toEqual([false, false]);
    a.set(true);
    expect(allFollowing()).toBe(false);
    toggleAll();
    expect([a.following(), b.following()]).toEqual([true, true]);
    dispose();
  });
  expect(anyLivePanel()).toBe(false);
});

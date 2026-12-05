import { createContext, useContext } from 'solid-js';
import type { Feed } from './feeds.ts';

/** The active workspace's live feed, for the views. */
export const FeedContext = createContext<Feed>();

export function useFeed(): Feed {
  const feed = useContext(FeedContext);
  if (feed === undefined) throw new Error('useFeed outside the shell');
  return feed;
}

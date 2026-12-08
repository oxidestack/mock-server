// The scripted turns behind an LLM call: when the call went to a conversation mock, the mock's turns in order, each
// with what it waits for (predicates on the latest message) and what it answers (text, tool calls, a fault).
import { CONVERSATION_PREFIX } from './sessions.ts';
import { type StoredConversation, type Turn } from './llm.ts';

export type { StoredConversation };

/** The conversation mock a request path was served by (the first, when several share the path). */
export function conversationAt(conversations: readonly StoredConversation[], path: string): StoredConversation | undefined {
  return conversations.find((c) => c.form.path === path);
}

/** The conversation mock of a lane, by the scenario's name without its prefix and isolation suffix. */
export function conversationNamed(conversations: readonly StoredConversation[], name: string): StoredConversation | undefined {
  return conversations.find((c) => c.scenarioName.slice(CONVERSATION_PREFIX.length).replace(/__iso=.*$/, '') === name);
}

/** What a scripted turn waits for, as `label: value` pairs (empty for a turn that takes any request). */
export function waitsFor(turn: Turn): [string, string][] {
  const pairs: [string, string][] = [];
  if (turn.turnIndex !== '') pairs.push(['turnIndex', turn.turnIndex]);
  if (turn.role !== '') pairs.push(['latestMessageRole', turn.role]);
  if (turn.contains !== '') pairs.push(['latestMessageContains', turn.contains]);
  if (turn.regex !== '') pairs.push(['latestMessageMatches', turn.regex]);
  if (turn.toolResult !== '') pairs.push(['containsToolResultFor', turn.toolResult]);
  return pairs;
}

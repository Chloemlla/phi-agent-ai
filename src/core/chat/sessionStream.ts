// Pure helpers for the live stream and the durable transcript.

import type { SessionDetail } from "../../types";

/// One in-flight model call's streamed text. The backend journals one
/// assistant message per call, so the live view must track calls separately;
/// concatenating every call into one buffer duplicates earlier text once the
/// durable messages arrive.
export type PendingCall = {
  callId: string;
  runId: string;
  text: string;
  completed?: boolean;
  failed?: boolean;
  messageId?: string;
};

export function prunePendingCalls(
  calls: PendingCall[],
  detail: SessionDetail | null,
): PendingCall[] {
  const messages = new Set(detail?.session.messages.map((message) => message.id));
  return calls.filter((call) => !call.messageId || !messages.has(call.messageId));
}

/**
 * Reuse immutable message objects across refreshes. `invoke` returns fresh
 * objects every time; without this, Solid's referential `<For>` rebuilds the
 * whole transcript and resets open tool blocks and inline UI form state.
 */
export function reuseMessages(prev: SessionDetail | null, next: SessionDetail): SessionDetail {
  if (!prev || prev.session.id !== next.session.id) return next;
  const byId = new Map(prev.session.messages.map((message) => [message.id, message]));
  const messages = next.session.messages.map((message) => byId.get(message.id) ?? message);
  return messages.every((message, index) => message === next.session.messages[index])
    ? next
    : { ...next, session: { ...next.session, messages } };
}

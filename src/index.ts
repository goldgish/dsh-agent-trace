import type { Context } from '@deepseek-ai/cordis'

/**
 * Node-side Cordis apply. The mind-map plugin owns no Host service and emits
 * no durable session events; its state machine is a pure client-side
 * projection of the published session event stream. This shell exists to
 * satisfy the dsh client-plugin invariants (a non-empty Node apply plus a
 * type-only invariant companion) so the bundle loader can mount and unmount
 * the package as a unit.
 */
export const name = 'dsh-plugin-mindmap'
export const inject: readonly string[] = []

export function apply(_ctx: Context): void {
  // No Host-side work. The browser half (./client) registers the
  // ConversationNode and the chat-slot renderer.
}

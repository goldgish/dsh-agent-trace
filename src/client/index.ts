import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-connection/client'
import { traceDefinition } from './trace-node.ts'
import type { TraceChatData } from './trace-node.ts'
import { TraceNodeView } from './trace-view.tsx'
import { en, NS, zh, type TraceKey } from './locales.ts'

/* -------------------------------------------------------------------------- */
/* Type-level declarations                                                     */
/* -------------------------------------------------------------------------- */

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Agent Trace card copy. */
    'dsh-agent-trace': TraceKey
  }
}

declare module '@deepseek-ai/dsh-client-ui-conversation/client' {
  interface ChatNodeDataMap {
    /** Data shape published by the trace-turn ConversationNode. */
    'trace-turn': TraceChatData
  }
}

/* -------------------------------------------------------------------------- */
/* Plugin entry                                                               */
/* -------------------------------------------------------------------------- */

export { TraceNodeView } from './trace-view.tsx'
export { traceDefinition } from './trace-node.ts'
export type { TraceChatData, TraceTurnState, TraceStepState, TraceToolCall } from './trace-node.ts'
export type { TraceFlowNode, TraceFlowEdge, TraceNodeData, TraceGraph } from './graph-builder.ts'
export { buildFullGraph, applyCollapse, layoutGraph } from './graph-builder.ts'

/** Required client-side services. */
export const inject = ['conversationEvents', 'slots', 'locale']

/**
 * Browser-half Cordis apply. Registers:
 *   1. The `trace-turn` ConversationNode — accumulates reasoning-delta /
 *      tool-call / tool-result events into one turn-scoped State and publishes
 *      a chat-shaped view node carrying the full state.
 *   2. A locale dictionary for the card's UI copy.
 *   3. A `conversation.chat.node` slot keyed to `trace-turn`, binding the
 *      React renderer to that node kind. The slot's `inject` factory passes
 *      the bound `t` function so the renderer stays free of ctx imports.
 */
export function apply(ctx: ClientContext): void {
  ctx.conversationEvents.register(traceDefinition)

  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-agent-trace: locale dictionaries')

  ctx.slots.inject(
    'conversation.chat.node',
    () => ctx.slots.register({
      name: 'conversation.chat.node',
      key: 'trace-turn',
      locale: NS,
      inject: () => ({
        t: ctx.locale.bind(NS) as (key: TraceKey, params?: Record<string, string | number>) => string,
      }),
    }, TraceNodeView),
  )
}

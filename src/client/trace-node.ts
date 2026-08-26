import type {
  ConversationNodeContext,
  ConversationNodeDefinition,
  ConversationViewNode,
} from '@deepseek-ai/dsh-client-runtime/client'

/* -------------------------------------------------------------------------- */
/* State types — 与 dsh session 事件流对齐                                      */
/* -------------------------------------------------------------------------- */

export type TraceToolCallStatus = 'pending' | 'running' | 'completed' | 'failed'

export interface TraceToolCall {
  readonly callId: string
  readonly name: string
  readonly argsRaw: string
  result?: string
  error?: { readonly name: string; readonly code: string }
  readonly status: TraceToolCallStatus
}

export type TraceStepStatus = 'running' | 'completed'

export interface TraceStepState {
  readonly turn: number
  readonly step: number
  readonly reasoning: string
  readonly text: string
  readonly toolCalls: readonly TraceToolCall[]
  readonly status: TraceStepStatus
}

export type TraceTurnStatus = 'running' | 'completed'

export interface TraceTurnState {
  readonly turn: number
  readonly steps: readonly TraceStepState[]
  readonly status: TraceTurnStatus
}

/* -------------------------------------------------------------------------- */
/* View data — 传给 React 渲染层                                                */
/* -------------------------------------------------------------------------- */

/**
 * 由 buildViewNode 输出、ChatConversationViewNode.data 携带的载荷。
 * 包含 turn 的完整状态副本,view 层根据它和本地 expandedSteps 计算最终图。
 */
export interface TraceChatData {
  readonly turn: number
  readonly status: TraceTurnStatus
  readonly steps: readonly TraceStepState[]
  readonly stepCount: number
  readonly toolCallCount: number
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function readTurn(data: unknown): number | undefined {
  if (data && typeof data === 'object' && 'turn' in data) {
    const v = (data as { turn: unknown }).turn
    return typeof v === 'number' ? v : undefined
  }
  return undefined
}

function readStep(data: unknown): number | undefined {
  if (data && typeof data === 'object' && 'step' in data) {
    const v = (data as { step: unknown }).step
    return typeof v === 'number' ? v : undefined
  }
  return undefined
}

function findStep(state: TraceTurnState, step: number): TraceStepState | undefined {
  return state.steps.find(s => s.step === step)
}

function replaceStep(state: TraceTurnState, step: TraceStepState): TraceTurnState {
  const steps = state.steps.map(s => (s.step === step.step ? step : s))
  return { ...state, steps }
}

function upsertStep(state: TraceTurnState, stepNumber: number): { state: TraceTurnState; step: TraceStepState } {
  const existing = findStep(state, stepNumber)
  if (existing) return { state, step: existing }
  const step: TraceStepState = {
    turn: state.turn, step: stepNumber,
    reasoning: '', text: '', toolCalls: [], status: 'running',
  }
  return { state: { ...state, steps: [...state.steps, step] }, step }
}

/* -------------------------------------------------------------------------- */
/* Event application                                                          */
/* -------------------------------------------------------------------------- */

function applyStepStart(state: TraceTurnState, data: unknown): TraceTurnState {
  const step = readStep(data)
  if (step === undefined) return state
  return upsertStep(state, step).state
}

function applyStepEnd(state: TraceTurnState, data: unknown): TraceTurnState {
  const stepNumber = readStep(data)
  if (stepNumber === undefined) return state
  const step = findStep(state, stepNumber)
  if (!step) return state
  return replaceStep(state, { ...step, status: 'completed' })
}

/**
 * assistant/chunk — 我们只关心 reasoning-delta 和 text-delta。
 * tool-call-delta 增量我们忽略(完整结构由 tool/call 事件提供)。
 */
function applyAssistantChunk(state: TraceTurnState, data: unknown): TraceTurnState {
  if (!data || typeof data !== 'object') return state
  const d = data as { step?: unknown; chunk?: unknown }
  const stepNumber = readStep(d)
  if (stepNumber === undefined) return state
  const chunk = d.chunk
  if (!chunk || typeof chunk !== 'object') return state
  const c = chunk as { type?: unknown; text?: unknown }

  if (c.type !== 'reasoning-delta' && c.type !== 'text-delta') return state
  const text = typeof c.text === 'string' ? c.text : ''
  if (text.length === 0) return state

  const { state: next, step } = upsertStep(state, stepNumber)
  const updated: TraceStepState = c.type === 'reasoning-delta'
    ? { ...step, reasoning: step.reasoning + text }
    : { ...step, text: step.text + text }
  return replaceStep(next, updated)
}

function applyToolCall(state: TraceTurnState, data: unknown): TraceTurnState {
  if (!data || typeof data !== 'object') return state
  const d = data as { step?: unknown; callId?: unknown; name?: unknown; arguments?: unknown }
  const stepNumber = readStep(d)
  if (stepNumber === undefined) return state
  const callId = typeof d.callId === 'string' ? d.callId : (typeof d.callId === 'number' ? String(d.callId) : '')
  const name = typeof d.name === 'string' ? d.name : '<unknown>'
  const argsRaw = typeof d.arguments === 'string' ? d.arguments : ''

  const { state: next, step } = upsertStep(state, stepNumber)
  const existingIdx = step.toolCalls.findIndex(tc => tc.callId === callId && callId.length > 0)
  const newCall: TraceToolCall = { callId, name, argsRaw, status: 'running' }
  const toolCalls = existingIdx >= 0
    ? step.toolCalls.map((tc, i) => i === existingIdx ? { ...tc, ...newCall, status: tc.status } : tc)
    : [...step.toolCalls, newCall]
  return replaceStep(next, { ...step, toolCalls })
}

function applyToolResult(state: TraceTurnState, data: unknown): TraceTurnState {
  if (!data || typeof data !== 'object') return state
  const d = data as { step?: unknown; message?: unknown; callId?: unknown; error?: unknown }
  const stepNumber = readStep(d)
  if (stepNumber === undefined) return state
  const step = findStep(state, stepNumber)
  if (!step) return state

  const callId = typeof d.callId === 'string' ? d.callId : extractCallIdFromMessage(d.message)
  const resultText = extractResultText(d.message)
  const error = extractError(d.error)

  if (callId.length === 0) return state

  const toolCalls = step.toolCalls.map(tc => {
    if (tc.callId !== callId) return tc
    return {
      ...tc,
      result: resultText,
      error,
      status: (error ? 'failed' : 'completed') as TraceToolCallStatus,
    }
  })
  return replaceStep(state, { ...step, toolCalls })
}

function extractCallIdFromMessage(message: unknown): string {
  if (!message || typeof message !== 'object') return ''
  const m = message as { content?: unknown }
  if (!Array.isArray(m.content)) return ''
  for (const item of m.content) {
    if (item && typeof item === 'object' && 'callId' in item) {
      const v = (item as { callId: unknown }).callId
      if (typeof v === 'string') return v
      if (typeof v === 'number') return String(v)
    }
  }
  return ''
}

function extractResultText(message: unknown): string {
  if (!message || typeof message !== 'object') return ''
  const m = message as { content?: unknown }
  if (!Array.isArray(m.content)) return ''
  const parts: string[] = []
  for (const item of m.content) {
    if (!item || typeof item !== 'object') continue
    const obj = item as { type?: unknown; text?: unknown; content?: unknown }
    if (obj.type === 'text' && typeof obj.text === 'string') {
      parts.push(obj.text)
    } else if (typeof obj.content === 'string') {
      parts.push(obj.content)
    }
  }
  return parts.join('\n')
}

function extractError(error: unknown): { name: string; code: string } | undefined {
  if (!error || typeof error !== 'object') return undefined
  const e = error as { name?: unknown; code?: unknown; message?: unknown }
  const name = typeof e.name === 'string' ? e.name : 'Error'
  const code = typeof e.code === 'string' ? e.code : (typeof e.message === 'string' ? e.message : 'unknown')
  return { name, code }
}

function initialState(turn: number): TraceTurnState {
  return { turn, steps: [], status: 'running' }
}

function toViewData(state: TraceTurnState): TraceChatData {
  const toolCallCount = state.steps.reduce((n, s) => n + s.toolCalls.length, 0)
  return {
    turn: state.turn,
    status: state.status,
    steps: state.steps,
    stepCount: state.steps.length,
    toolCallCount,
  }
}

/* -------------------------------------------------------------------------- */
/* ConversationNodeDefinition                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Agent Trace 节点:观察一个完整 turn 的事件流,累积 reasoning / tool calls /
 * text 到一个 turn-scoped State,在 buildViewNode 里把完整 state 投给 React
 * 渲染层。布局、展开/收起等交互由 view 层负责。
 *
 * Context id 是 `turn:<turn>`,由 turn/start 启动。同一 turn 内的所有
 * step/* / assistant/* / tool/* 事件按 seq 升序回放,update() 累积状态。
 */
export const traceDefinition: ConversationNodeDefinition<TraceTurnState> = {
  kind: 'trace-turn',
  target: 'chat',

  match(event) {
    const type = event.type as string
    if (type === 'turn/start') {
      const turn = readTurn(event.data)
      if (turn === undefined) return null
      return { id: `turn:${turn}`, role: 'start' }
    }
    if (type === 'assistant/chunk'
        || type === 'assistant/message'
        || type === 'tool/call'
        || type === 'tool/result'
        || type === 'step/start'
        || type === 'step/end'
        || type === 'turn/end') {
      const turn = readTurn(event.data)
      if (turn === undefined) return null
      return { id: `turn:${turn}`, role: 'update' }
    }
    return null
  },

  start(_context, match) {
    if (match.event.type !== 'turn/start') {
      throw new Error('trace-turn: start must be triggered by turn/start')
    }
    const turn = readTurn(match.event.data)
    if (turn === undefined) {
      throw new Error('trace-turn: turn/start event missing data.turn')
    }
    return initialState(turn)
  },

  update(context, match) {
    const state = context.state
    if (state === undefined) {
      throw new Error('trace-turn: update called before start')
    }
    switch (match.event.type as string) {
      case 'step/start':        return applyStepStart(state, match.event.data)
      case 'step/end':          return applyStepEnd(state, match.event.data)
      case 'assistant/chunk':   return applyAssistantChunk(state, match.event.data)
      case 'assistant/message':  return state
      case 'tool/call':         return applyToolCall(state, match.event.data)
      case 'tool/result':       return applyToolResult(state, match.event.data)
      case 'turn/end':          return { ...state, status: 'completed' as const }
      default:                  return state
    }
  },

  publication(match) {
    if (match.event.type === 'assistant/chunk') return 'animation-frame'
    return 'immediate'
  },

  buildViewNode(context) {
    const state = context.state
    if (state === undefined) return null
    const data = toViewData(state)
    const anchorSeq = context.start?.event.seq ?? context.matches[0]?.event.seq ?? 0
    const viewNode = {
      key: context.key,
      kind: 'trace-turn',
      id: context.id,
      target: 'chat' as const,
      anchorSeq,
      location: context.start?.location ?? { kind: 'unresolved' as const },
      visibility: 'visible' as const,
      data,
    }
    return viewNode as ConversationViewNode
  },
}

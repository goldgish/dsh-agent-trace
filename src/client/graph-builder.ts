import type { TraceTurnState, TraceStepState } from './trace-node.ts'

/* -------------------------------------------------------------------------- */
/* react-flow 节点/边的类型定义                                                 */
/* -------------------------------------------------------------------------- */

export type TraceNodeKind =
  | 'turn'
  | 'step'
  | 'reasoning'
  | 'tool-call'
  | 'tool-result'
  | 'text'

export interface TraceNodeData {
  readonly kind: TraceNodeKind
  readonly turn?: number
  readonly step?: number
  readonly status?: string
  readonly text?: string
  readonly name?: string
  readonly callId?: string
  readonly argsRaw?: string
  readonly result?: string
  readonly error?: { readonly name: string; readonly code: string }
  readonly toolCalls?: readonly { readonly status: string }[]
  readonly reasoning?: string
}

export interface TraceFlowNode {
  readonly id: string
  readonly type: TraceNodeKind
  readonly data: TraceNodeData
  readonly position: { x: number; y: number }
}

export interface TraceFlowEdge {
  readonly id: string
  readonly source: string
  readonly target: string
  readonly animated?: boolean
}

export interface TraceGraph {
  readonly nodes: readonly TraceFlowNode[]
  readonly edges: readonly TraceFlowEdge[]
}

/* -------------------------------------------------------------------------- */
/* 图构建:turn state -> 完整 react-flow nodes & edges                          */
/* -------------------------------------------------------------------------- */

/**
 * 构造完整图(全部 step 展开),返回 { nodes, edges }。
 * view 层再根据 expandedSteps 决定收起哪些 step(替换为 step 卡片)。
 *
 * 边规则:
 *   turn → step1.reasoning
 *   step[k].reasoning → step[k].tool-call[i]      (并行 fan-out)
 *   step[k].tool-call[i] → step[k].tool-result[i]
 *   step[k].tool-result[*] → step[k].text          (fan-in)
 *   step[k].text(或全部 result)→ step[k+1].reasoning
 */
export function buildFullGraph(turn: TraceTurnState): TraceGraph {
  const nodes: TraceFlowNode[] = []
  const edges: TraceFlowEdge[] = []

  nodes.push({
    id: 'turn', type: 'turn',
    data: { kind: 'turn', turn: turn.turn, status: turn.status },
    position: { x: 0, y: 0 },
  })

  let previousExitIds = ['turn']

  turn.steps.forEach((step) => {
    const stepNodes: TraceFlowNode[] = []
    const stepEdges: TraceFlowEdge[] = []

    const reasoningId = `step-${step.step}-reasoning`
    stepNodes.push({
      id: reasoningId, type: 'reasoning',
      data: { kind: 'reasoning', step: step.step, text: step.reasoning },
      position: { x: 0, y: 0 },
    })
    const stepEntry = reasoningId

    const toolCallIds: { callId: string; resultId: string; tc: TraceStepState['toolCalls'][number] }[] = []
    step.toolCalls.forEach((tc, i) => {
      const callId = `step-${step.step}-call-${i}`
      const resultId = `step-${step.step}-result-${i}`
      toolCallIds.push({ callId, resultId, tc })
      stepNodes.push({
        id: callId, type: 'tool-call',
        data: { kind: 'tool-call', name: tc.name, callId: tc.callId, argsRaw: tc.argsRaw, status: tc.status },
        position: { x: 0, y: 0 },
      })
    })

    toolCallIds.forEach(({ resultId, tc }) => {
      stepNodes.push({
        id: resultId, type: 'tool-result',
        data: { kind: 'tool-result', callId: tc.callId, result: tc.result, error: tc.error, status: tc.status },
        position: { x: 0, y: 0 },
      })
    })

    let stepExitIds = [reasoningId]
    const hasText = step.text.trim().length > 0
    if (hasText) {
      const textId = `step-${step.step}-text`
      stepNodes.push({
        id: textId, type: 'text',
        data: { kind: 'text', text: step.text },
        position: { x: 0, y: 0 },
      })
      stepExitIds = [textId]
    } else if (toolCallIds.length > 0) {
      stepExitIds = toolCallIds.map(({ resultId }) => resultId)
    }

    if (toolCallIds.length > 0) {
      toolCallIds.forEach(({ callId, resultId, tc }) => {
        stepEdges.push({ id: `e-${reasoningId}-${callId}`, source: reasoningId, target: callId, animated: tc.status === 'running' })
        stepEdges.push({ id: `e-${callId}-${resultId}`, source: callId, target: resultId, animated: tc.status === 'running' })
      })
      if (hasText) {
        toolCallIds.forEach(({ resultId }) => {
          stepEdges.push({ id: `e-${resultId}-${stepExitIds[0]}`, source: resultId, target: stepExitIds[0] })
        })
      }
    } else if (hasText) {
      stepEdges.push({ id: `e-${reasoningId}-${stepExitIds[0]}`, source: reasoningId, target: stepExitIds[0] })
    }

    stepEdges.unshift(
      ...previousExitIds.map(source => ({
        id: `e-${source}-${stepEntry}`,
        source,
        target: stepEntry,
        animated: step.status === 'running',
      })),
    )

    nodes.push(...stepNodes)
    edges.push(...stepEdges)
    previousExitIds = stepExitIds
  })

  return { nodes, edges }
}

/* -------------------------------------------------------------------------- */
/* 收起逻辑:把未展开的 step 子节点替换为 step 卡片                              */
/* -------------------------------------------------------------------------- */

function mapToStepCard(nodeId: string): string {
  const m = nodeId.match(/^step-(\d+)-(reasoning|call|result|text)/)
  return m ? `step-${m[1]}` : nodeId
}

export function applyCollapse(
  graph: TraceGraph,
  expandedSteps: ReadonlySet<number>,
  turn: TraceTurnState,
): TraceGraph {
  const collapsedSteps = new Set(turn.steps.map(s => s.step).filter(n => !expandedSteps.has(n)))
  if (collapsedSteps.size === 0) return graph

  const hiddenIds = new Set<string>()
  collapsedSteps.forEach(stepNum => {
    hiddenIds.add(`step-${stepNum}-reasoning`)
    hiddenIds.add(`step-${stepNum}-text`)
    const step = turn.steps.find(s => s.step === stepNum)
    if (step) {
      step.toolCalls.forEach((_, i) => {
        hiddenIds.add(`step-${stepNum}-call-${i}`)
        hiddenIds.add(`step-${stepNum}-result-${i}`)
      })
    }
  })

  const filteredNodes = graph.nodes.filter(n => !hiddenIds.has(n.id))

  turn.steps.forEach(step => {
    if (collapsedSteps.has(step.step)) {
      filteredNodes.push({
        id: `step-${step.step}`, type: 'step',
        data: {
          kind: 'step', step: step.step, status: step.status,
          reasoning: step.reasoning, toolCalls: step.toolCalls,
        },
        position: { x: 0, y: 0 },
      })
    }
  })

  const newEdges: TraceFlowEdge[] = []
  const seen = new Set<string>()
  graph.edges.forEach(e => {
    const sIn = hiddenIds.has(e.source)
    const tIn = hiddenIds.has(e.target)
    if (!sIn && !tIn) {
      newEdges.push(e)
      return
    }
    const newSource = sIn ? mapToStepCard(e.source) : e.source
    const newTarget = tIn ? mapToStepCard(e.target) : e.target
    if (newSource === newTarget) return
    const key = `${newSource}->${newTarget}`
    if (seen.has(key)) return
    seen.add(key)
    newEdges.push({ id: `e-${newSource}-${newTarget}`, source: newSource, target: newTarget, animated: e.animated })
  })

  return { nodes: filteredNodes, edges: newEdges }
}

/* -------------------------------------------------------------------------- */
/* dagre 自动布局                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Minimal type stub for dagre. The real package is loaded as a peer dependency;
 * we declare only the slice we call so the build is stable across versions.
 */
interface DagreNode { width: number; height: number; x: number; y: number }
interface DagreGraph {
  setGraph(config: Record<string, unknown>): void
  setDefaultEdgeLabel(fn: () => unknown): void
  setNode(id: string, data: { width: number; height: number }): void
  setEdge(source: string, target: string): void
  node(id: string): DagreNode | undefined
  layout(): void
}

const NODE_SIZES: Record<TraceNodeKind, [number, number]> = {
  turn: [100, 50],
  step: [200, 90],
  reasoning: [220, 120],
  'tool-call': [220, 100],
  'tool-result': [220, 100],
  text: [220, 100],
}

export async function layoutGraph(
  graph: TraceGraph,
  dagreModule: { default: { graphlib: { Graph: new () => DagreGraph }; layout: (g: DagreGraph) => void } },
): Promise<TraceGraph> {
  const dagre = dagreModule.default
  const g = new dagre.graphlib.Graph()
  g.setGraph({ rankdir: 'LR', ranksep: 80, nodesep: 40, marginx: 40, marginy: 40 })
  g.setDefaultEdgeLabel(() => ({}))

  graph.nodes.forEach(n => {
    const [w, h] = NODE_SIZES[n.type] ?? [200, 60]
    g.setNode(n.id, { width: w, height: h })
  })
  graph.edges.forEach(e => g.setEdge(e.source, e.target))
  dagre.layout(g)

  const layoutedNodes = graph.nodes.map(n => {
    const pos = g.node(n.id)
    if (!pos) return n
    return { ...n, position: { x: pos.x - pos.width / 2, y: pos.y - pos.height / 2 } }
  })

  return { nodes: layoutedNodes, edges: graph.edges }
}

export type { TraceTurnState, TraceStepState }

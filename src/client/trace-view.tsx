import { createElement, useCallback, useEffect, useMemo, useState } from 'react'
import ReactFlow, {
  Background, Controls, MiniMap, MarkerType,
  type Node, type Edge, type NodeTypes, type NodeProps,
} from 'reactflow'
import type { TraceChatData, TraceTurnState } from './trace-node.ts'
import {
  applyCollapse, buildFullGraph, layoutGraph,
  type TraceFlowEdge, type TraceFlowNode, type TraceNodeData, type TraceGraph,
} from './graph-builder.ts'
import type { TraceKey } from './locales.ts'

/* -------------------------------------------------------------------------- */
/* Minimal dagre type stub (loaded dynamically to keep the entry chunk light) */
/* -------------------------------------------------------------------------- */
type DagreModule = {
  default: {
    graphlib: { Graph: new () => DagreGraph }
    layout: (g: DagreGraph) => void
  }
}
interface DagreGraph {
  setGraph(config: Record<string, unknown>): void
  setDefaultEdgeLabel(fn: () => unknown): void
  setNode(id: string, data: { width: number; height: number }): void
  setEdge(source: string, target: string): void
  node(id: string): { x: number; y: number; width: number; height: number } | undefined
  layout(): void
}

/* -------------------------------------------------------------------------- */
/* Utility                                                                    */
/* -------------------------------------------------------------------------- */

function truncate(text: string | undefined, max: number): string {
  const c = String(text ?? '').replace(/\s+/g, ' ').trim()
  return c.length <= max ? c : c.slice(0, max) + '…'
}

/* -------------------------------------------------------------------------- */
/* Fallback copy (used when no locale `t` is injected)                        */
/* -------------------------------------------------------------------------- */

const FALLBACK_ZH: Record<TraceKey, string> = {
  'card.title': '执行链路',
  'card.turn': '第 {turn} 轮',
  'card.empty': '尚未观察到 reasoning 或 tool calls。',
  'card.expand': '展开',
  'card.collapse': '收起',
  'card.export': '导出 Graph JSON',
  'card.steps': '{count} 步',
  'card.tools': '{count} 次工具调用',
  'node.reasoning': 'Reasoning',
  'node.toolCall': 'Tool Call',
  'node.toolResult': 'Result',
  'node.toolError': 'Error',
  'node.response': 'Response',
  'node.step': 'Step {step}',
  'node.clickToExpand': '点击展开',
  'node.clickToCollapse': '点击收起',
}

function translate(
  t: ((key: TraceKey, params?: Record<string, string | number>) => string) | undefined,
  key: TraceKey,
  params?: Record<string, string | number>,
): string {
  const template = t?.(key, params) ?? FALLBACK_ZH[key]
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? ''))
}

/* -------------------------------------------------------------------------- */
/* Node components (pure props, no ctx imports)                                */
/* -------------------------------------------------------------------------- */

function Badge({ status }: { status?: string }) {
  const cls = status === 'running' ? 'running' : status === 'failed' ? 'failed' : status === 'completed' ? 'completed' : 'pending'
  return createElement('span', { className: `dsh-trace__badge dsh-trace__badge--${cls}` }, status)
}

function TurnNode({ data }: NodeProps) {
  const d = data as unknown as TraceNodeData
  return createElement('div', { className: 'dsh-trace__node dsh-trace__node--turn' },
    createElement('div', { className: 'dsh-trace__node-title' },
      createElement('span', null, `Turn ${d.turn}`),
      createElement(Badge, { status: d.status })
    )
  )
}

function StepNode({ data }: NodeProps) {
  const d = data as unknown as TraceNodeData
  const toolCount = d.toolCalls?.length ?? 0
  return createElement('div', { className: `dsh-trace__node dsh-trace__node--step ${d.status === 'running' ? 'is-running' : ''}` },
    createElement('div', { className: 'dsh-trace__node-title' },
      createElement('span', null, `Step ${d.step}`),
      createElement(Badge, { status: d.status })
    ),
    createElement('div', { className: 'dsh-trace__node-meta' }, `${toolCount} tool call${toolCount === 1 ? '' : 's'} · click to expand`),
    createElement('div', { className: 'dsh-trace__node-body' }, truncate(d.reasoning, 80))
  )
}

function ReasoningNode({ data }: NodeProps) {
  const d = data as unknown as TraceNodeData
  return createElement('div', { className: 'dsh-trace__node dsh-trace__node--reasoning' },
    createElement('div', { className: 'dsh-trace__node-title' },
      createElement('span', null, '💭 Reasoning'),
      createElement('span', { className: 'dsh-trace__node-meta' }, `Step ${d.step}`)
    ),
    createElement('div', { className: 'dsh-trace__node-body' }, truncate(d.text, 200))
  )
}

function ToolCallNode({ data }: NodeProps) {
  const d = data as unknown as TraceNodeData
  return createElement('div', { className: 'dsh-trace__node dsh-trace__node--tool-call' },
    createElement('div', { className: 'dsh-trace__node-title' },
      createElement('span', null, `🔧 ${d.name}`),
      createElement(Badge, { status: d.status })
    ),
    createElement('div', { className: 'dsh-trace__node-meta' }, truncate(d.callId, 16)),
    createElement('div', { className: 'dsh-trace__node-body' }, truncate(d.argsRaw, 120))
  )
}

function ToolResultNode({ data }: NodeProps) {
  const d = data as unknown as TraceNodeData
  const isError = !!d.error
  const body = isError ? `${d.error?.name}: ${d.error?.code}` : truncate(d.result, 120)
  return createElement('div', { className: `dsh-trace__node dsh-trace__node--tool-result ${isError ? 'is-error' : 'is-ok'}` },
    createElement('div', { className: 'dsh-trace__node-title' },
      createElement('span', null, isError ? '✗ Error' : '✓ Result'),
      createElement('span', { className: 'dsh-trace__node-meta' }, truncate(d.callId, 16))
    ),
    createElement('div', { className: 'dsh-trace__node-body' }, body)
  )
}

function TextNode({ data }: NodeProps) {
  const d = data as unknown as TraceNodeData
  return createElement('div', { className: 'dsh-trace__node dsh-trace__node--text' },
    createElement('div', { className: 'dsh-trace__node-title' },
      createElement('span', null, '📝 Response')
    ),
    createElement('div', { className: 'dsh-trace__node-body' }, truncate(d.text, 160))
  )
}

const nodeTypes: NodeTypes = {
  turn: TurnNode,
  step: StepNode,
  reasoning: ReasoningNode,
  'tool-call': ToolCallNode,
  'tool-result': ToolResultNode,
  text: TextNode,
}

/* -------------------------------------------------------------------------- */
/* Component props                                                            */
/* -------------------------------------------------------------------------- */

export interface TraceNodeViewProps {
  readonly node: {
    readonly data: TraceChatData
  }
  readonly t?: (key: TraceKey, params?: Record<string, string | number>) => string
}

/* -------------------------------------------------------------------------- */
/* Component                                                                  */
/* -------------------------------------------------------------------------- */

export function TraceNodeView({ node, t }: TraceNodeViewProps): JSX.Element {
  const { steps, turn, status, stepCount, toolCallCount } = node.data
  const [expandedSteps, setExpandedSteps] = useState<Set<number>>(new Set())
  const [collapsed, setCollapsed] = useState(false)
  const [dagreModule, setDagreModule] = useState<DagreModule | null>(null)

  // Dynamically load dagre once on mount (keeps the entry chunk light).
  useEffect(() => {
    let cancelled = false
    import('dagre')
      .then((mod: unknown) => { if (!cancelled) setDagreModule(mod as DagreModule) })
      .catch(() => { /* dagre optional: full-expand just falls back to no layout */ })
    return () => { cancelled = true }
  }, [])

  // Reconstruct a TraceTurnState from view data (steps is already the state).
  const turnState: TraceTurnState = useMemo(() => ({
    turn, steps, status,
  }), [turn, steps, status])

  // Compute nodes/edges based on expandedSteps. When dagre is not yet loaded,
  // skip layout (positions stay at 0,0 — react-flow will still render).
  const graph = useMemo<TraceGraph>(() => {
    const full = buildFullGraph(turnState)
    return applyCollapse(full, expandedSteps, turnState)
  }, [turnState, expandedSteps])

  const layoutedGraph = useMemo<TraceGraph>(() => {
    if (!dagreModule) return graph
    // layoutGraph is async in graph-builder.ts but the dagre call itself is
    // synchronous; we replicate the layout step inline here to stay sync.
    return layoutSync(graph, dagreModule)
  }, [graph, dagreModule])

  const rfNodes: Node[] = useMemo(() =>
    layoutedGraph.nodes.map(n => ({
      id: n.id, type: n.type, data: n.data as Record<string, unknown>,
      position: n.position,
    })), [layoutedGraph])

  const rfEdges: Edge[] = useMemo(() =>
    layoutedGraph.edges.map(e => ({
      id: e.id, source: e.source, target: e.target,
      animated: e.animated,
      type: 'smoothstep',
      markerEnd: { type: MarkerType.ArrowClosed, color: '#888' },
      style: { stroke: '#888', strokeWidth: 1.5 },
    })), [layoutedGraph])

  const onNodeClick = useCallback((_: unknown, node: Node) => {
    if (node.type === 'step') {
      const stepNum = (node.data as { step?: number }).step
      if (typeof stepNum !== 'number') return
      setExpandedSteps(prev => {
        const next = new Set(prev)
        if (next.has(stepNum)) next.delete(stepNum)
        else next.add(stepNum)
        return next
      })
    }
  }, [])

  const hasContent = stepCount > 0 || toolCallCount > 0

  if (collapsed) {
    return createElement('div', { className: 'dsh-trace-card is-collapsed' },
      createElement('header', { className: 'dsh-trace-card__header' },
        createElement('span', { className: 'dsh-trace-card__title' },
          translate(t, 'card.title'),
          createElement('span', { className: 'dsh-trace-card__meta' },
            ` · ${translate(t, 'card.turn', { turn })} · ${translate(t, 'card.steps', { count: stepCount })} · ${translate(t, 'card.tools', { count: toolCallCount })}`)
        ),
        createElement('button', {
          className: 'dsh-trace-card__toggle',
          onClick: () => setCollapsed(false),
        }, translate(t, 'card.expand'))
      )
    )
  }

  return createElement('div', { className: 'dsh-trace-card', 'data-status': status },
    createElement('header', { className: 'dsh-trace-card__header' },
      createElement('span', { className: 'dsh-trace-card__title' },
        translate(t, 'card.title'),
        createElement('span', { className: 'dsh-trace-card__meta' },
          ` · ${translate(t, 'card.turn', { turn })} · ${translate(t, 'card.steps', { count: stepCount })} · ${translate(t, 'card.tools', { count: toolCallCount })}`)
      ),
      createElement('div', { className: 'dsh-trace-card__actions' },
        createElement('button', {
          className: 'dsh-trace-card__export',
          onClick: () => downloadGraphJson(layoutedGraph, `turn-${turn}-trace.json`),
          title: translate(t, 'card.export'),
        }, 'JSON'),
        createElement('button', {
          className: 'dsh-trace-card__toggle',
          onClick: () => setCollapsed(true),
        }, translate(t, 'card.collapse'))
      )
    ),
    !hasContent
      ? createElement('p', { className: 'dsh-trace-card__empty' }, translate(t, 'card.empty'))
      : createElement('div', { className: 'dsh-trace-card__canvas' },
          createElement(ReactFlow, {
            nodes: rfNodes, edges: rfEdges,
            nodeTypes, onNodeClick,
            fitView: true,
            fitViewOptions: { padding: 0.15, maxZoom: 1.5 },
            minZoom: 0.2, maxZoom: 3,
            proOptions: { hideAttribution: true },
          },
            createElement(Background, { color: '#e8e8e8', gap: 20 }),
            createElement(Controls, null),
            createElement(MiniMap, {
              nodeStrokeColor: '#888',
              nodeColor: (n: Node) => {
                if (n.type === 'turn') return '#2ecc71'
                if (n.type === 'step') return '#3498db'
                if (n.type === 'reasoning') return '#9b59b6'
                if (n.type === 'tool-call') return '#3498db'
                if (n.type === 'tool-result') return '#27ae60'
                if (n.type === 'text') return '#1abc9c'
                return '#ccc'
              },
            })
          )
        )
  )
}

/* -------------------------------------------------------------------------- */
/* Synchronous dagre layout wrapper                                           */
/* -------------------------------------------------------------------------- */

function layoutSync(graph: TraceGraph, dagreModule: DagreModule): TraceGraph {
  const dagre = dagreModule.default
  const g = new dagre.graphlib.Graph()
  g.setGraph({ rankdir: 'LR', ranksep: 80, nodesep: 40, marginx: 40, marginy: 40 })
  g.setDefaultEdgeLabel(() => ({}))

  const sizes: Record<string, [number, number]> = {
    turn: [100, 50], step: [200, 90], reasoning: [220, 120],
    'tool-call': [220, 100], 'tool-result': [220, 100], text: [220, 100],
  }
  graph.nodes.forEach(n => {
    const [w, h] = sizes[n.type] ?? [200, 60]
    g.setNode(n.id, { width: w, height: h })
  })
  graph.edges.forEach(e => g.setEdge(e.source, e.target))
  dagre.layout(g)

  const layoutedNodes: TraceFlowNode[] = graph.nodes.map(n => {
    const pos = g.node(n.id)
    if (!pos) return n
    return { ...n, position: { x: pos.x - pos.width / 2, y: pos.y - pos.height / 2 } }
  })
  return { nodes: layoutedNodes, edges: graph.edges }
}

/* -------------------------------------------------------------------------- */
/* Export helper                                                              */
/* -------------------------------------------------------------------------- */

function downloadGraphJson(graph: TraceGraph, filename: string): void {
  const payload = JSON.stringify(graph, null, 2)
  const blob = new Blob([payload], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a); a.click(); document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

// Re-export async layoutGraph for callers that want the promise-based API.
export { layoutGraph } from './graph-builder.ts'
export type { TraceFlowNode, TraceFlowEdge, TraceNodeData } from './graph-builder.ts'

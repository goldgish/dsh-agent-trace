export const NS = 'dsh-agent-trace' as const

export type TraceKey =
  | 'card.title'
  | 'card.turn'
  | 'card.empty'
  | 'card.expand'
  | 'card.collapse'
  | 'card.export'
  | 'card.steps'
  | 'card.tools'
  | 'node.reasoning'
  | 'node.toolCall'
  | 'node.toolResult'
  | 'node.toolError'
  | 'node.response'
  | 'node.step'
  | 'node.clickToExpand'
  | 'node.clickToCollapse'

export const en: Record<TraceKey, string> = {
  'card.title': 'Agent Trace',
  'card.turn': 'Turn {turn}',
  'card.empty': 'No reasoning or tool calls observed yet.',
  'card.expand': 'Expand',
  'card.collapse': 'Collapse',
  'card.export': 'Export graph JSON',
  'card.steps': '{count} step(s)',
  'card.tools': '{count} tool call(s)',
  'node.reasoning': 'Reasoning',
  'node.toolCall': 'Tool Call',
  'node.toolResult': 'Result',
  'node.toolError': 'Error',
  'node.response': 'Response',
  'node.step': 'Step {step}',
  'node.clickToExpand': 'Click to expand',
  'node.clickToCollapse': 'Click to collapse',
}

export const zh: Record<TraceKey, string> = {
  'card.title': '执行链路',
  'card.turn': '第 {turn} 轮',
  'card.empty': '尚未观察到 reasoning 或 tool calls。',
  'card.expand': '展开',
  'card.collapse': '收起',
  'card.export': '导出 Graph JSON',
  'card.steps': '{count} 步',
  'card.tools': '{count} 次工具调用',
  'node.reasoning': '思考过程',
  'node.toolCall': '工具调用',
  'node.toolResult': '结果',
  'node.toolError': '错误',
  'node.response': '回复',
  'node.step': 'Step {step}',
  'node.clickToExpand': '点击展开',
  'node.clickToCollapse': '点击收起',
}

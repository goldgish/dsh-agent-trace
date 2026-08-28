import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { applyCollapse, buildFullGraph } from '../src/client/graph-builder.ts'
import type { TraceStepState, TraceTurnState } from '../src/client/trace-node.ts'

function step(
  stepNumber: number,
  options: {
    text?: string
    toolCount?: number
  } = {},
): TraceStepState {
  return {
    turn: 1,
    step: stepNumber,
    reasoning: `reasoning ${stepNumber}`,
    text: options.text ?? '',
    toolCalls: Array.from({ length: options.toolCount ?? 0 }, (_, index) => ({
      callId: `call-${stepNumber}-${index}`,
      name: `tool-${index}`,
      argsRaw: '{}',
      result: `result-${index}`,
      status: 'completed' as const,
    })),
    status: 'completed',
  }
}

function turn(...steps: TraceStepState[]): TraceTurnState {
  return { turn: 1, steps, status: 'completed' }
}

function edgePairs(graph: ReturnType<typeof buildFullGraph>): string[] {
  return graph.edges.map(({ source, target }) => `${source}->${target}`)
}

describe('buildFullGraph', () => {
  it('fans every parallel result into the following step', () => {
    const graph = buildFullGraph(turn(
      step(1, { toolCount: 3 }),
      step(2, { text: 'done' }),
    ))

    const pairs = edgePairs(graph)
    assert.ok(pairs.includes('step-1-result-0->step-2-reasoning'))
    assert.ok(pairs.includes('step-1-result-1->step-2-reasoning'))
    assert.ok(pairs.includes('step-1-result-2->step-2-reasoning'))
  })

  it('uses response text as the single exit when a step has text', () => {
    const graph = buildFullGraph(turn(
      step(1, { toolCount: 2, text: 'summary' }),
      step(2),
    ))

    const pairs = edgePairs(graph)
    assert.ok(pairs.includes('step-1-result-0->step-1-text'))
    assert.ok(pairs.includes('step-1-result-1->step-1-text'))
    assert.ok(pairs.includes('step-1-text->step-2-reasoning'))
    assert.ok(!pairs.includes('step-1-result-0->step-2-reasoning'))
    assert.ok(!pairs.includes('step-1-result-1->step-2-reasoning'))
  })
})

describe('applyCollapse', () => {
  it('deduplicates parallel exits after replacing a step with its card', () => {
    const state = turn(
      step(1, { toolCount: 3 }),
      step(2, { text: 'done' }),
    )
    const graph = applyCollapse(buildFullGraph(state), new Set([2]), state)

    assert.equal(
      edgePairs(graph).filter(pair => pair === 'step-1->step-2-reasoning').length,
      1,
    )
  })
})

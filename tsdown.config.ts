import { defineConfig } from 'tsdown'

/**
 * Three entries mirror the deepseek-harness client-plugin contract:
 *   - index:       the Node-side Cordis apply (empty shell here; the plugin is
 *                  purely a browser-side extension and declares no Host services)
 *   - invariant:   the type-only invariant companion (run-time guards go here)
 *   - client:      the browser-side apply that registers the ConversationNode
 *                  and the chat-slot renderer
 */
export default defineConfig({
  entry: ['src/index.ts', 'src/invariant.ts', 'src/client/index.ts'],
  format: 'esm',
  dts: true,
  clean: true,
  external: [
    '@deepseek-ai/cordis',
    '@deepseek-ai/dsh-client-connection',
    '@deepseek-ai/dsh-client-locale',
    '@deepseek-ai/dsh-client-runtime',
    '@deepseek-ai/dsh-client-ui-conversation',
    '@deepseek-ai/dsh-client-ui-slots',
    'react',
    'react/jsx-runtime',
    'reactflow',
    'dagre',
  ],
})

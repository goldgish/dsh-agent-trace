/**
 * Invariant companion for dsh-plugin-mindmap.
 *
 * The dsh client-plugin contract requires a type-only `./invariant` export
 * next to the Node-side `./index` apply so the workspace loader can verify
 * both halves ship together. The plugin owns no durable session state and no
 * Host-side capability, so no run-time assertions are needed today.
 *
 * Add future run-time guards (e.g. verifying a required client context key
 * exists before applying the browser half) here, keeping them out of the
 * apply path so they don't pay a cost on every reload.
 */
export {}

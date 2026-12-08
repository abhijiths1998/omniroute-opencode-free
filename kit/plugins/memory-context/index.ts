import { Plugin } from "@opencode/plugin"
import { appendFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

// Gives the `engineer` agent (and only it) the index of its saved memories at the start of every
// model step, by adding it to the system context. The memory MCP server (../../mcp/memory) holds
// the memories; this plugin reads them with the same code (store.mjs: index plus the full text of the newest entries that fit a size budget).
const AGENT = "engineer"

// Installed layout: <config>/plugins/memory-context/index.ts and <config>/mcp/memory/store.mjs.
const LOG = fileURLToPath(new URL("memory-context.log", import.meta.url))
const log = (msg: string) => {
  try { appendFileSync(LOG, `${new Date().toISOString()} ${msg}\n`) } catch {}
}

export default Plugin.define({
  id: "memory-context",
  async setup(ctx) {
    const dirs = new Map<string, string>() // sessionID -> working directory
    let store: any
    ctx.session.hook("context", async (input: any) => {
      try {
        if (input.agent !== AGENT) return // every other agent: nothing added
        let dir = dirs.get(input.sessionID)
        if (!dir) {
          const s: any = await ctx.session.get({ sessionID: input.sessionID })
          dir = s?.location?.directory || (ctx as any).location?.directory
          if (dir) dirs.set(input.sessionID, dir)
        }
        if (!dir) { log(`${input.sessionID} no working directory found; no memory injected`); return }
        store ??= await import(new URL("../../mcp/memory/store.mjs", import.meta.url).href)
        const index: string = store.contextText(dir)
        input.system.push({
          type: "text",
          text: `# Memory (from earlier sessions)\nProject directory: ${dir}\n${index}\nApply these memories to the request. Entries not shown in full: open with memory_read. Pass project="${dir}" to every memory_* tool.`,
        })
      } catch (e: any) {
        log(`context hook failed: ${e?.message ?? e}`)
      }
    })
    log("loaded")
  },
})

import { Plugin } from "@opencode/plugin"
import { appendFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

// Priority chain, best first. When the session's current model hits a usage
// limit, the session moves to the next entry (and the last prompt is re-sent).
// Override for testing with env OPENCODE_FALLBACK_CHAIN="prov/model,prov/model".
const CHAIN: string[] = (process.env.OPENCODE_FALLBACK_CHAIN?.split(",").map((s) => s.trim()).filter(Boolean)) ?? [
  "opencode/big-pickle",
  "opencode/hy4-flash-free",
  "opencode/deepseek-v4.1-flash-free",
  "omniroute/free-code",
]

// Trigger: session.execution.failed (i.e. after OpenCode's own retries gave up)
// whose error.type is one of these, AND the session's current model is in CHAIN.
//   provider.free-limit : Zen FreeUsageLimitError
//   provider.quota      : other quota/budget exhaustion
//   provider.rate-limit : provider 429 that survived OpenCode's retries
const TRIGGER_ERRORS = new Set(["provider.free-limit", "provider.quota", "provider.rate-limit"])

const LOG = join(process.env.OPENCODE_CONFIG_DIR || join(homedir(), ".config", "opencode"), "plugins", "model-fallback", "fallback.log")
const log = (msg: string) => {
  try { appendFileSync(LOG, `${new Date().toISOString()} ${msg}\n`) } catch {}
}

const split = (ref: string) => {
  const i = ref.indexOf("/")
  return { providerID: ref.slice(0, i), id: ref.slice(i + 1) }
}

export default Plugin.define({
  id: "model-fallback",
  async setup(ctx) {
    const current = new Map<string, string>() // sessionID -> "provider/model" of latest step
    const lastPrompt = new Map<string, { text: string; files?: any; agents?: any }>()
    const steps = new Map<string, number>() // steps that ended OK since the user's last prompt
    // Process-wide: if the plugin is loaded twice, each failure is still handled once.
    const handled: Set<string> = ((globalThis as any).__modelFallbackHandled ??= new Set<string>())
    const abort = new AbortController()

    const onFailed = async (sessionID: string, error: any, key: string) => {
      if (!TRIGGER_ERRORS.has(error?.type)) return
      const from = current.get(sessionID)
      const idx = from ? CHAIN.indexOf(from) : -1
      if (idx < 0) return // not a model this plugin manages
      const to = CHAIN[idx + 1]
      if (!to) { log(`${sessionID} ${from}: ${error.type}, end of chain, no fallback left`); return }
      if (handled.has(key)) return
      handled.add(key)
      try {
        await ctx.session.switchModel({ sessionID, model: split(to) })
        current.set(sessionID, to)
        log(`${sessionID} switch ${from} -> ${to} (${error.type}: ${String(error.message).slice(0, 120)})`)
        const p = lastPrompt.get(sessionID)
        if ((steps.get(sessionID) ?? 0) > 0) {
          // Earlier steps of this turn already succeeded: don't redo the task.
          await ctx.session.prompt({ sessionID, text: `The previous model hit its usage limit and the session moved to ${to}. Continue the task from where it stopped; don't redo finished steps.` })
          log(`${sessionID} sent continue message on ${to} (${steps.get(sessionID)} steps done)`)
        } else if (p) {
          await ctx.session.prompt({ sessionID, text: p.text, files: p.files, agents: p.agents })
          log(`${sessionID} resubmitted last prompt on ${to}`)
        } else log(`${sessionID} no prompt remembered; user must type "continue"`)
      } catch (e: any) {
        log(`${sessionID} fallback ${from} -> ${to} FAILED: ${e?.message ?? e}`)
      }
    }

    void (async () => {
      const types = ["session.step.started", "session.step.ended", "session.inbox.enqueued", "session.execution.failed"]
      for await (const ev of ctx.event.subscribe({ types, signal: abort.signal }) as AsyncIterable<any>) {
        const d = ev.data
        if (ev.type === "session.step.started") {
          if (d.model) current.set(d.sessionID, `${d.model.providerID}/${d.model.id}`)
        } else if (ev.type === "session.step.ended") {
          steps.set(d.sessionID, (steps.get(d.sessionID) ?? 0) + 1)
        } else if (ev.type === "session.inbox.enqueued" && d.item?.type === "user" && d.item.payload?.text) {
          steps.set(d.sessionID, 0)
          lastPrompt.set(d.sessionID, { text: d.item.payload.text, files: d.item.payload.files, agents: d.item.payload.agents })
        } else if (ev.type === "session.execution.failed") void onFailed(d.sessionID, d.error, `${d.sessionID}:${ev.id}`)
      }
    })().catch((e) => log(`subscription ended: ${e?.message ?? e}`))

    log(`loaded; chain=${CHAIN.join(" > ")}`)
    return () => abort.abort()
  },
})

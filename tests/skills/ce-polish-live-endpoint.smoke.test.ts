import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test"

setDefaultTimeout(20_000)
import { promises as fs } from "fs"
import os from "os"
import path from "path"

// Smoke coverage for skills/ce-polish/scripts/live-endpoint.js: stopping a
// live session and Instant-mode delivery. The full scenario suite lives in
// ce-polish-live-endpoint.test.ts.

const script = path.join(import.meta.dir, "..", "..", "skills", "ce-polish", "scripts", "live-endpoint.js")
const APP_ORIGIN = "http://localhost:3000"
const rootsToStop: string[] = []

type Run = { exitCode: number; stdout: string; stderr: string }

async function run(args: string[], env: Record<string, string> = {}): Promise<Run> {
  const proc = Bun.spawn(["node", script, ...args], {
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, CE_LIVE_WAIT_TIMEOUT_MS: "2000", ...env },
  })
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ])
  return { exitCode, stdout, stderr }
}

async function startEndpoint(): Promise<{ root: string; url: string; pageToken: string; agentToken: string }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ce-polish-live-"))
  rootsToStop.push(root)
  const result = await run(["start", "--root", root, "--app-origin", APP_ORIGIN, "--port", "0"])
  expect(result.exitCode, result.stderr).toBe(0)
  const envelope = JSON.parse(result.stdout.trim())
  const session = JSON.parse(await fs.readFile(path.join(root, "state", "session.json"), "utf8"))
  return { root, url: String(envelope.url), pageToken: String(envelope.page_token), agentToken: String(session.agent_token) }
}

afterEach(async () => {
  while (rootsToStop.length > 0) {
    const root = rootsToStop.pop()!
    await run(["stop", "--root", root])
    await fs.rm(root, { recursive: true, force: true })
  }
})

function envelope(sessionId: string, seq: number, type: string, payload: object) {
  return { schema_version: "live/1", session_id: sessionId, seq, t: Date.now(), type, payload }
}

describe("ce-polish live endpoint smoke", () => {
  test("stop ends a live session, retires both tokens, drops batches and keeps the log", async () => {
    const { root, url, pageToken } = await startEndpoint()
    const sessionId = "s1"
    const page = { Authorization: `Bearer ${pageToken}`, "X-Riffrec-Session": sessionId, "Content-Type": "application/json" }
    const unit = (id: string, seq: number) =>
      envelope(sessionId, seq, "unit", { id, statement: `change ${id}`, transcript_excerpt: id, anchors: [], evidence: { frame_ids: [], annotation_ids: [], transcript_span: { t_start: 0, t_end: 1 } }, status: "initial" })

    const posted = await fetch(`${url}/events`, { method: "POST", headers: page, body: JSON.stringify([unit("u1", 1)]) })
    expect(await posted.json()).toEqual({ acked_seq: 1 })

    const stopped = await run(["stop", "--root", root])
    expect(stopped.exitCode).toBe(0)
    const session = JSON.parse(await fs.readFile(path.join(root, "state", "session.json"), "utf8"))
    expect(session.ended).toBe(true)
    expect(session.page_token).toBeNull()
    expect(session.agent_token).toBeNull()
    expect(await fs.exists(path.join(root, "state", "batches"))).toBe(false)
    expect(await fs.exists(path.join(root, "state", "log", "events.ndjson"))).toBe(true)
    const afterStop = await run(["wait", "--root", root])
    expect(afterStop.exitCode).toBe(1)
    expect(JSON.parse(afterStop.stdout.trim())).toEqual({ status: "session-ended" })
  })

  test("Instant releases every unit as it lands, pushes triaging on the stream before any ack, and a switch to Instant flushes what Smart was holding", async () => {
    const { url, pageToken, agentToken } = await startEndpoint()
    const sessionId = "s3"
    const page = { Authorization: `Bearer ${pageToken}`, "X-Riffrec-Session": sessionId, "Content-Type": "application/json" }
    const agent = { Authorization: `Bearer ${agentToken}`, "Content-Type": "application/json" }
    const post = (body: object) => fetch(`${url}/events`, { method: "POST", headers: page, body: JSON.stringify(body) })
    const unit = (id: string, seq: number) =>
      envelope(sessionId, seq, "unit", { id, statement: id, transcript_excerpt: id, anchors: [], evidence: { frame_ids: [], annotation_ids: [], transcript_span: { t_start: 0, t_end: 1 } }, status: "initial" })

    // The page's stream, read as riffrec's client does: reconnect after each
    // response the helper ends (it ends one after every delivery so buffering
    // proxies flush it), and note each unit's transitions once, in arrival
    // order; the reconnect replay repeats the current status and is ignored.
    const statuses: string[] = []
    let responses = 0
    let streaming = true
    const pump = (async () => {
      while (streaming) {
        let streamResponse: Response
        try {
          streamResponse = await fetch(`${url}/stream`, { headers: { Authorization: `Bearer ${pageToken}`, "X-Riffrec-Session": sessionId } })
        } catch {
          return
        }
        expect(streamResponse.status).toBe(200)
        responses += 1
        const reader = streamResponse.body!.getReader()
        let buffered = ""
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          buffered += new TextDecoder().decode(value)
          for (const m of buffered.matchAll(/event: unit_status\ndata: (.*)\n\n/g)) {
            const data = JSON.parse(m[1]) as { unit_id: string; status: string }
            const transition = `${data.unit_id}:${data.status}`
            if (!statuses.includes(transition)) statuses.push(transition)
          }
          buffered = buffered.replace(/event: unit_status\ndata: .*\n\n/g, "")
        }
        await new Promise((r) => setTimeout(r, 50))
      }
    })()
    const untilStatuses = async (n: number) => {
      const deadline = Date.now() + 5000
      while (statuses.length < n && Date.now() < deadline) await new Promise((r) => setTimeout(r, 20))
      return statuses.slice()
    }

    // Instant: the unit alone, no checkpoint, is a wake, and the page saw triaging first.
    await post([envelope(sessionId, 1, "mode", { mode: "instant" }), unit("a", 2)])
    expect(await untilStatuses(1)).toEqual(["a:triaging"])
    const first = await fetch(`${url}/wait`, { headers: agent })
    expect(first.status).toBe(200)
    const batchA = await first.json()
    expect(batchA.kind).toBe("instant")
    expect(batchA.checkpoint_id).toBe("instant-a")
    expect(batchA.mode_at_checkpoint).toBe("instant")
    expect(batchA.units.map((u: { id: string; status: string }) => `${u.id}:${u.status}`)).toEqual(["a:triaging"])
    await fetch(`${url}/checkpoints/${batchA.checkpoint_id}/ack`, { method: "POST", headers: agent, body: "{}" })

    // Two units in one body are two wakes, in order; a later send checkpoint has nothing left and does not wake.
    await post([unit("b", 3), unit("c", 4), envelope(sessionId, 5, "checkpoint", { id: "ck-send", trigger: "send", mode: "instant" })])
    expect(await untilStatuses(3)).toEqual(["a:triaging", "b:triaging", "c:triaging"])
    const ids: string[] = []
    for (let i = 0; i < 2; i++) {
      const response = await fetch(`${url}/wait`, { headers: agent })
      expect(response.status).toBe(200)
      const batch = await response.json()
      ids.push(`${batch.checkpoint_id}/${batch.kind}/${batch.units.map((u: { id: string }) => u.id).join(",")}`)
      await fetch(`${url}/checkpoints/${batch.checkpoint_id}/ack`, { method: "POST", headers: agent, body: "{}" })
    }
    expect(ids).toEqual(["instant-b/instant/b", "instant-c/instant/c"])
    expect((await fetch(`${url}/wait`, { headers: agent })).status).toBe(204)

    // Smart holds; switching to Instant releases what was held, as a mode_change wake.
    await post([envelope(sessionId, 6, "mode", { mode: "smart" }), unit("d", 7)])
    expect((await fetch(`${url}/wait`, { headers: agent })).status).toBe(204)
    expect(statuses).toHaveLength(3)
    await post([envelope(sessionId, 8, "mode", { mode: "instant" })])
    expect(await untilStatuses(4)).toEqual(["a:triaging", "b:triaging", "c:triaging", "d:triaging"])
    const flushed = await (await fetch(`${url}/wait`, { headers: agent })).json()
    expect(flushed.kind).toBe("mode_change")
    expect(flushed.mode_at_checkpoint).toBe("instant")
    expect(flushed.units.map((u: { id: string }) => u.id)).toEqual(["d"])
    await fetch(`${url}/checkpoints/${flushed.checkpoint_id}/ack`, { method: "POST", headers: agent, body: "{}" })

    // Each delivery ended its response (a buffering tunnel would have flushed
    // it there) and the client reopened: the three deliveries above (a; the
    // b+c burst as one; d) mean at least three responses were served.
    await new Promise((r) => setTimeout(r, 600))
    expect(responses).toBeGreaterThanOrEqual(3)
    streaming = false
    await fetch(`${url}/units/a/status`, { method: "POST", headers: agent, body: JSON.stringify({ status: "accepted" }) })
    await pump.catch(() => undefined)
  })
})

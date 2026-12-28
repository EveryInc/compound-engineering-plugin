import { createHash } from "node:crypto"
import { cpSync, lstatSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

// Most afg tests start by replaying the same real commands, seconds of git and python each time. A step
// that starts from a folder with the same bytes and gets the same inputs ends the same way, so each step
// runs for real once per test file and later tests get a copy of the folder it left. The key covers every
// name, mode, and byte under the root, so a test that changed any of those first runs the step for real.
// Modification times are not covered, nor is anything outside the root.

type Saved = { dir: string; root: string; holdsRoot: string[]; fields: string; result: string | undefined }
const saved = new Map<string, Saved>()
let store: string | undefined

function* entries(root: string, dir = ""): Generator<[string, "dir" | "link" | "file", number]> {
  for (const name of readdirSync(path.join(root, dir)).sort()) {
    const rel = path.join(dir, name)
    const st = lstatSync(path.join(root, rel))
    const kind = st.isSymbolicLink() ? "link" : st.isDirectory() ? "dir" : "file"
    yield [rel, kind, st.mode]
    if (kind === "dir") yield* entries(root, rel)
  }
}

/** Every root has the same length, so a copy can be pointed at another root byte for byte. */
const moved = (bytes: Buffer, from: string, to: string) => Buffer.from(bytes.toString("latin1").replaceAll(from, to), "latin1")

function digest(root: string, inputs: string): string {
  const hash = createHash("sha256").update(inputs.replaceAll(root, "<root>"))
  for (const [rel, kind, mode] of entries(root)) {
    const at = path.join(root, rel)
    hash.update(`\0${kind} ${mode} ${rel}\0`)
    if (kind === "link") hash.update(readlinkSync(at).replaceAll(root, "<root>"))
    if (kind === "file") hash.update(moved(readFileSync(at), root, "<root>"))
  }
  return hash.digest("hex")
}

const copy = (from: string, to: string) => cpSync(from, to, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true })

/** Run `step` for real, or put the folder and fields it left behind the first time in place. */
export function replay<T>(root: string, inputs: unknown, fields: { read(): unknown; write(v: any): void }, step: () => T): T {
  const key = digest(root, JSON.stringify([inputs, fields.read()]))
  const hit = saved.get(key)
  if (hit) {
    for (const name of readdirSync(root)) rmSync(path.join(root, name), { recursive: true, force: true })
    copy(hit.dir, root)
    for (const rel of hit.holdsRoot) writeFileSync(path.join(root, rel), moved(readFileSync(path.join(root, rel)), hit.root, root))
    const text = (s: string) => JSON.parse(s.replaceAll(hit.root, root))
    fields.write(text(hit.fields))
    return hit.result === undefined ? (undefined as T) : text(hit.result)
  }
  const result = step()
  store ??= mkdtempSync(path.join(tmpdir(), "afg-replay-"))
  const holdsRoot: string[] = []
  for (const [rel, kind] of entries(root)) {
    // A link to an absolute path cannot be moved by rewriting bytes. Leave such a folder to run for real.
    if (kind === "link" && readlinkSync(path.join(root, rel)).includes(root)) return result
    if (kind === "file" && readFileSync(path.join(root, rel)).includes(root)) holdsRoot.push(rel)
  }
  const dir = mkdtempSync(path.join(store, "s-"))
  copy(root, dir)
  saved.set(key, { dir, root, holdsRoot, fields: JSON.stringify(fields.read()), result: JSON.stringify(result) })
  return result
}

export function cleanupReplays() {
  if (store) rmSync(store, { recursive: true, force: true })
  store = undefined
  saved.clear()
}

#!/usr/bin/env bun
// Bakes a running Engram into a static data pack, so the monitor in public/monitor works with no server.
// The format is described in public/monitor/static/README.md.
//
//   ENGRAM_DB=<database> engram serve --port 4749
//   bun tools/bake-monitor.ts --db <database> [--api http://127.0.0.1:4749]
//   bun tools/bake-monitor.ts --from <dir>     packs an old bake again (one file per path), no server needed
//
// Output: static/pack/index.json = { api:{ path → response } (singletons), weekOf:{ coord → week coord } }
//         static/pack/week/<week>.json = { path → response } for that week's skeletons + every tree/view of its coords.
import { Database } from 'bun:sqlite'
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const arg = (k: string) => {
  const i = process.argv.indexOf(k)
  return i > 0 ? process.argv[i + 1] : undefined
}
const API = arg('--api') ?? 'http://127.0.0.1:4749'
const FROM = arg('--from')
const DB = arg('--db') ?? ''
if (!DB && !FROM) throw new Error('give --db <database> or --from <dir>')
const OUT = join(import.meta.dir, '../public/monitor/static/pack')
const CONC = 8

// key() of the old per-file scheme — only used to read a `--from` dir
function key(s: string): string {
  let h1 = 0xdeadbeef,
    h2 = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507)
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507)
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return ((h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')).slice(-14)
}

const index: Record<string, unknown> = {} // singletons → index.json
const weeks: Record<string, Record<string, unknown>> = {} // week coord → { path → response }
const weekOf: Record<string, string> = {} // node coord → week coord
let n = 0
function put(path: string, body: string, week?: string) {
  const o = JSON.parse(body)
  if (week) (weeks[week] ??= {})[path] = o
  else index[path] = o
  n++
}
async function get(path: string): Promise<string> {
  if (FROM) return readFileSync(join(FROM, key(path) + '.json'), 'utf8')
  const r = await fetch(API + path)
  if (!r.ok) throw new Error(`${r.status} ${path}`)
  return await r.text()
}
async function pool(paths: string[], fn: (p: string) => Promise<void>) {
  let i = 0,
    done = 0
  const w = async () => {
    while (i < paths.length) {
      await fn(paths[i++]!)
      if (++done % 5000 === 0) console.log(`  ${done}/${paths.length}`)
    }
  }
  await Promise.all(Array.from({ length: CONC }, w))
}
const walk = (t: any, week: string) => {
  if (!t) return
  weekOf[t.coord] ??= week
  for (const c of t.children ?? []) walk(c, week)
}

// 1. singletons
for (const p of ['/api/root', '/api/progress', '/api/briefing']) put(p, await get(p))
put(
  '/api/daemon-status',
  JSON.stringify({ ok: true, running: false, pid: null, uptimeSec: 0, watermarks: {}, narrating: [] }),
) // stub: the real one leaks connector watermarks
put('/api/new-nodes?since=', JSON.stringify({ ok: true, nodes: [], cursor: 0 })) // reference stub; the shim answers every new-nodes?since=<ts> inline

// 2. roots — the API clamps weeks to 12; the full list comes from the DB (W-yyyy-mm-dd → W.d.m.yyyy)
const r12 = await get('/api/roots?weeks=12')
put('/api/roots?weeks=12', r12)
const api12: string[] = JSON.parse(r12).coords
let allWeeks: string[]
if (FROM) {
  // the old bake wrote roots?weeks=<all> too — find it
  let N = 12
  for (let k = 13; k <= 1000; k++) if (existsSync(join(FROM, key(`/api/roots?weeks=${k}`) + '.json'))) N = k
  allWeeks = JSON.parse(await get(`/api/roots?weeks=${N}`)).coords
} else {
  const db = new Database(DB, { readonly: true })
  const weekLegos = (
    db.query("SELECT coord FROM legos WHERE grain='week' ORDER BY start_ts").all() as { coord: string }[]
  ).map(r => r.coord)
  db.close()
  allWeeks = weekLegos.map(lc => {
    const [y, m, d] = lc.slice(2).split('-').map(Number)
    return `W.${d}.${m}.${y}`
  })
}
if (api12.join() !== allWeeks.slice(-api12.length).join())
  throw new Error(`week coord mapping mismatch: ${api12} vs ${allWeeks.slice(-12)}`) // self-check
put(`/api/roots?weeks=${allWeeks.length}`, JSON.stringify({ ok: true, coords: allWeeks }))
console.log(`weeks: ${allWeeks.length} (${allWeeks[0]} → ${allWeeks.at(-1)})`)

// 3. skeletons (plain + all=1) for every week → every node coord the UI can ever ask for, and which week it lives in
for (const w of allWeeks)
  for (const p of [
    `/api/skeleton?coord=${encodeURIComponent(w)}`,
    `/api/skeleton?coord=${encodeURIComponent(w)}&all=1`,
  ]) {
    const body = await get(p)
    put(p, body, w)
    walk(JSON.parse(body).tree, w)
  }
console.log(`nodes: ${Object.keys(weekOf).length}`)

// 4. per-node text: tree depth=0 (index.html lazy queue) + view (brain.html go()) → that coord's week bundle
const perNode = Object.keys(weekOf).flatMap(c => [
  `/api/tree?coord=${encodeURIComponent(c)}&depth=0`,
  `/api/view?coord=${encodeURIComponent(c)}`,
])
await pool(perNode, async p =>
  put(p, await get(p), weekOf[new URLSearchParams(p.slice(p.indexOf('?'))).get('coord')!]),
)
put('/api/tree?coord=W.30.5.2026', await get('/api/tree?coord=W.30.5.2026')) // brain.html loadTree() hardcodes this coord (no depth param) → bake the "not found" answer so it resolves

// 5. write
rmSync(OUT, { recursive: true, force: true })
mkdirSync(join(OUT, 'week'), { recursive: true })
let bytes = 0,
  gz = 0,
  files = 0
const emit = (rel: string, obj: unknown) => {
  const s = JSON.stringify(obj)
  writeFileSync(join(OUT, rel), s)
  bytes += s.length
  gz += Bun.gzipSync(s).length
  files++
}
emit('index.json', { api: index, weekOf })
for (const w of allWeeks) emit(`week/${w}.json`, weeks[w] ?? {})
// NB: writes plain .json but static/shim.js fetches .json.gz (Vercel's 100 MB upload cap) — after baking run (from site/):  find public/monitor/static/pack -name '*.json' -exec gzip -9 {} +
console.log(
  `packed ${n} responses → ${files} files, ${(bytes / 1e6).toFixed(1)} MB (${(gz / 1e6).toFixed(1)} MB gzip) → ${OUT}`,
)

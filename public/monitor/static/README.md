# static/pack: baked answers of the Engram API

`../brain.html` and `../index.html` are the Engram monitor. `shim.js` answers their `/api/` requests from this pack, so no
server is needed. `tools/bake-monitor.ts` makes the pack from `engram serve`. The person in it is fictional: the data is from
Microsoft's [RHELM](https://arxiv.org/abs/2605.31086) dataset (CC BY 4.0, modified). For the bake, set `ENGRAM_NOW` to the day after
the last day in the data.

## Files

- `static/pack/index.json.gz` — gzip of `{ api: { <path>: <response> }, weekOf: { <coord>: <week coord> } }`.
  `api` holds the singletons (below); `weekOf` maps every node coord (date-coords and lego coords,
  week coords map to themselves) to the week whose bundle holds its responses. Fetched once at boot.
- `static/pack/week/<week coord>.json.gz` — gzip of `{ <path>: <response> }`: that week's two skeletons plus
  `tree?coord=…&depth=0` and `view?coord=…` for every coord in them. Fetched on first need, cached.

The pack ships gzipped (`.json.gz`: ~11 MB vs ~84 MB raw — Vercel's Hobby plan caps uploads at 100 MB). The shim
inflates in the browser (`DecompressionStream`) unless the host already served the file with `Content-Encoding: gzip`,
which it detects by the gzip magic bytes. `bake-monitor.ts` writes plain `.json`, so after every bake re-pack:

    find public/monitor/static/pack -name '*.json' -exec gzip -9 {} +

Paths are the exact request path + query the UI sends (`/api/tree?coord=28.12.2025.1&depth=0`,
`/api/view?coord=A-2023-10-01T06%3A00%3A00` — `encodeURIComponent`'d coord, as the UI builds it).

## Shim

```js
fetch(p):  /api/new-nodes?…  → inline stub {ok,nodes:[],cursor:0}
            p in index.api    → that response
            else              → week = index.weekOf[coord from p's query]; fetch+cache week/<week>.json.gz; bundle[p]
            miss              → Response('null', 404)  (jget → null, exactly as against a missing route)
```

## What is baked

| path | notes |
|---|---|
| `/api/root`, `/api/progress`, `/api/briefing` | as served |
| `/api/roots?weeks=12` | as served (the API clamps to 12 — `index.html` `FOREST_WEEKS=12`) |
| `/api/roots?weeks=56` | all weeks, computed from the DB (flip `FOREST_WEEKS` to 56 to show the whole forest) |
| `/api/skeleton?coord=<week>` and `…&all=1` | every week (the active week is fetched with `all=1`) |
| `/api/tree?coord=<c>&depth=0`, `/api/view?coord=<c>` | every node coord reachable from any skeleton (date-coords and, from the `all=1` trees, lego coords) |
| `/api/tree?coord=W.30.5.2026` | the coord `brain.html` `loadTree()` hardcodes → baked "not found" answer |
| `/api/daemon-status` | **stub** `{ok:true,running:false,pid:null,uptimeSec:0,watermarks:{},narrating:[]}` — the real response leaks connector watermarks |
| `/api/new-nodes?since=` | **stub** answered inline by the shim (the `since=` value is the wall clock) |

The three `setInterval` pollers (`_pollHud`, `poll`, `pollNarrating`) are removed; each still runs once at boot.

`bake-monitor.ts --from <dir>` re-packs an older per-file bake (`<dir>/<cyrb53 key(path)>.json`) without a server.

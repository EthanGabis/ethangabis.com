// engram monitor — static shim. Every /api/* request the UI makes is answered from the pack baked by
// site/tools/bake-monitor.ts (see static/README.md) and shipped gzipped (Vercel's 100 MB upload cap; ~8× smaller):
// static/pack/index.json.gz (singletons + coord→week map, fetched once at boot) and static/pack/week/<week>.json.gz
// (every response for that week's coords, fetched once on first need and kept in memory). gj() inflates the bytes
// itself (DecompressionStream) unless the host served them with Content-Encoding: gzip, in which case the browser
// already did — hence the gzip magic-byte check, so the same file works on the Vite dev server, `vite preview` and Vercel.
(function(){
  var JSONH={headers:{'Content-Type':'application/json'}};
  function resp(o){ return o===undefined ? new Response('null',{status:404,headers:JSONH.headers}) : new Response(JSON.stringify(o),JSONH); }   // miss → 404 whose json() is null (jget → null, as against a missing route)
  function gj(url){   // fetch url → parsed JSON (rejects on !ok). Gzip bytes (magic 1f 8b) are inflated via DecompressionStream; anything else is parsed as-is (the host already inflated it)
    return fetch(url).then(function(r){ if(!r.ok) throw new Error(url+' → '+r.status); return r.arrayBuffer(); }).then(function(buf){
      var b=new Uint8Array(buf);
      return b[0]===0x1f&&b[1]===0x8b ? new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).json() : JSON.parse(new TextDecoder().decode(buf));
    });
  }
  var index=gj('static/pack/index.json.gz');
  var weeks={};   // week coord → Promise<bundle>
  function week(w){ return weeks[w]||(weeks[w]=gj('static/pack/week/'+w+'.json.gz').catch(function(){ return {}; })); }   // missing/unreadable bundle → {} (every path in it misses → 404), never throws
  function answer(p){   // resolves to a Response, 404 for anything not baked
    if(p.indexOf('/api/new-nodes')===0) return Promise.resolve(resp({ok:true,nodes:[],cursor:0}));   // since=<now> varies → stub inline
    return index.then(function(ix){
      if(p in ix.api) return resp(ix.api[p]);
      var q=p.indexOf('?'), coord=q<0?null:new URLSearchParams(p.slice(q)).get('coord'), w=coord&&ix.weekOf[coord];   // week coords map to themselves
      return w ? week(w).then(function(b){ return resp(b[p]); }) : resp();
    });
  }
  var realFetch=window.fetch;   // the monitor pages are unchanged copies: they call fetch('/api/...')
  window.fetch=function(p){ return typeof p==='string'&&p.indexOf('/api/')===0 ? answer(p) : realFetch.apply(this,arguments); };
})();

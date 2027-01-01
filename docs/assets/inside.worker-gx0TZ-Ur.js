const e=e=>e instanceof ArrayBuffer?postMessage(e,{transfer:[e]}):postMessage(e);async function t({from:t,kept:n,...r}){e({stage:`Getting the world ready. The first time takes a little longer…`});let i=fetch(`${t}program.json`).then(async e=>e.ok?await e.json():Promise.reject(/* @__PURE__ */ Error(`the simulation is missing (${e.status})`))),{loadPyodide:a}=await import(
/* @vite-ignore */
`${t}pyodide.mjs`),o=await a({indexURL:t});await o.loadPackage(`numpy`,{messageCallback:()=>{}});for(let[e,t]of Object.entries(await i)){let n=`/tonglands/${e}`;o.FS.mkdirTree(n.slice(0,n.lastIndexOf(`/`))),o.FS.writeFile(n,t)}e({stage:n?`Going on with your last world…`:`Making a world…`});let s=await(await o.runPythonAsync(`
import sys
sys.path.insert(0, "/tonglands/src")
from pyodide.ffi import to_js
from tonglands import browser

async def begin(text, data, kept, more):
    return await browser.begin(text, lambda b: data(to_js(b)), kept.to_bytes() if kept else None, **more.to_py())
begin`))(e,t=>e(t.buffer),n?new Uint8Array(n):null,r);return e=>s.ask(e)}let n;addEventListener(`message`,({data:r})=>{if(typeof r==`string`)return void n?.then(e=>e(r),()=>{});n=t(r),n.catch(t=>e({problem:t.message.trim().split(`
`).at(-1)}))});
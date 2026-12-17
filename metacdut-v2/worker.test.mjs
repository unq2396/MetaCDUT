import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import worker from './worker.mjs'
const env={AMAP_SERVICE_KEY:'server-only',AMAP_JS_KEY:'client',AMAP_JS_SECRET:'private'}
const get=(path,bindings=env)=>worker.fetch(new Request('https://metacdut.com'+path),bindings,{})
test('Gaussian routes read only the index and SOG chunks from MODELS',async t=>{
 const keys=[]
 const original=globalThis.caches
 globalThis.caches={default:{match:async()=>null}}
 t.after(()=>{if(original)globalThis.caches=original;else delete globalThis.caches})
 const bindings={MODELS:{get:async key=>{keys.push(key);return {httpEtag:'"test"'}}}}
 for(const name of ['index.json','0-0-0.sog','11-0-1-clean.sog','9-7-mobile.sog']){
  const r=await worker.fetch(new Request('https://metacdut.com/gaussian/'+name,{method:'HEAD'}),bindings,{})
  assert.equal(r.status,200)
  assert.equal(keys.at(-1),'v2/gaussian/'+name)
  assert.equal(r.headers.get('content-type'),name==='index.json'?'application/json':'application/octet-stream')
 }
 for(const name of ['other.json','0-8-0.sog','nested/0-0-0.sog'])assert.equal((await get('/gaussian/'+name)).status,404)
})
test('search excludes off-campus and invalid points',async t=>{
 t.mock.method(globalThis,'fetch',async url=>{
  assert.equal(new URL(url).searchParams.get('key'),env.AMAP_SERVICE_KEY)
  return Response.json({status:'1',pois:[{name:'in',location:'104.144295,30.67821'},{name:'out',location:'104.1372,30.6685'},{name:'invalid',location:'abc'}]})
 })
 const data=await (await get('/api/search?q=test')).json()
 assert.deepEqual(data.map(p=>p.name),['in'])
})
test('walking validates inputs and returns steps',async t=>{
 assert.equal((await get('/api/walk?from=0,0&to=0,0')).status,400)
 t.mock.method(globalThis,'fetch',async()=>Response.json({status:'1',route:{paths:[{steps:[{distance:36}]}]}}))
 const response=await get('/api/walk?from=104.144295,30.67821&to=104.151472,30.676143')
 assert.equal((await response.json()).steps[0].distance,36)
})
test('fail closed without credentials and limit proxy and storage paths',async()=>{
 assert.equal((await get('/api/search?q=x',{})).status,503)
 assert.deepEqual(await (await get('/amap-web.json')).json(),{key:'client',proxy:true})
 assert.equal((await get('/_AMapService/v3/direction/walking?key=client')).status,403)
 assert.equal((await get('/tiles/1-3.bin')).status,404)
 assert.equal((await get('/dom/other')).status,404)
})

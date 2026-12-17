import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Box3,PerspectiveCamera,Vector3} from 'three'
import {tileQueue} from './tileQueue.mjs'

test('prioritize the current view and share a foreground request with prefetch',async t=>{
 const urls=[]
 t.mock.method(globalThis,'fetch',async url=>{
  urls.push(url)
  return new Response(new Uint8Array([42]))
 })
 const tiles=[[0,0,-30],[2,0,-10],[0,0,-10],[0,0,4]].map((xyz,id)=>({
  id,box:new Box3().setFromCenterAndSize(new Vector3(...xyz),new Vector3(1,1,1))
 }))
 const cam=new PerspectiveCamera(60,1,.1,100)
 const q=tileQueue(true)
 q.fill(tiles,cam)
 const data=await q.get(tiles[2],1)
 assert.equal(new Uint8Array(data)[0],42)
 assert.deepEqual(urls,['/tiles/2-1-r4.bin'])
 cam.lookAt(0,0,4)
 q.fill(tiles,cam)
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(urls[1],'/tiles/3-1-r4.bin')
 for(let i=0;i<9;i++){
  q.fill(tiles,cam)
  await new Promise(resolve=>setImmediate(resolve))
 }
 assert.equal(urls.length,8)
 assert.equal(new Set(urls).size,8)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {locationStream} from './locationStream.mjs'

function fixture(){
 const reads=[],listeners=new Map(),updates=[],errors=[]
 let time=100000,id=0
 const feed=locationStream({
  geo:{
   getCurrentPosition(ok,err,options){
    assert.equal(options.maximumAge,0)
    reads.push({ok,err})
   },
   watchPosition(ok,err){listeners.set(++id,{ok,err});return id},
   clearWatch(i){listeners.delete(i)}
  },
  navigating:()=>true,now:()=>time,
  update(fix){updates.push(fix.timestamp);return true},
  report(e){errors.push(e.code)}
 })
 const fix=()=>({timestamp:time})
 const advance=ms=>{time+=ms;feed.tick()}
 async function start(){
  const result=feed.request()
  reads.at(-1).ok(fix())
  assert.ok(await result)
 }
 return {feed,reads,listeners,updates,errors,fix,advance,start}
}
test('silent watch is refreshed and old callbacks cannot rewind progress',async()=>{
 const {start,advance,reads,listeners,updates,feed,fix}=fixture()
 await start()
 const old=listeners.get(1)
 advance(7900)
 assert.equal(reads.length,1)
 advance(200)
 assert.equal(reads.length,2)
 assert.equal(listeners.size,1)
 const pending=feed.request()
 listeners.get(2).ok(fix())
 reads[1].ok({timestamp:103000})
 await pending
 old.ok({timestamp:109000})
 assert.deepEqual(updates,[100000,108100])
})
test('temporary timeout retries automatically, permission denial stops retries',async()=>{
 const {start,advance,reads,listeners,errors,feed,fix}=fixture()
 await start()
 listeners.get(1).err({code:3})
 advance(3100)
 const pending=feed.request()
 reads[1].ok(fix())
 await pending
 listeners.get(2).err({code:1})
 advance(60000)
 assert.equal(listeners.size,0)
 assert.equal(reads.length,2)
 assert.deepEqual(errors,[3,1])
 assert.equal(feed.fresh(),false)
})
test('resume creates one new watch, ignores stale background results',async()=>{
 const {start,advance,reads,listeners,feed,fix,updates}=fixture()
 await start()
 const old=listeners.get(1)
 feed.pause()
 advance(60000)
 assert.equal(reads.length,1)
 feed.resume()
 feed.resume()
 assert.equal(listeners.size,1)
 assert.equal(reads.length,2)
 const pending=feed.request()
 old.ok(fix())
 reads[1].ok(fix())
 await pending
 assert.deepEqual(updates,[100000,160000])
})
test('manual refresh rejects expired position and can retry',async()=>{
 const {feed,reads,start,errors}=fixture()
 const p=feed.request()
 reads[0].ok({timestamp:100})
 assert.equal(await p,false)
 assert.deepEqual(errors,[3])
 await start()
 assert.ok(feed.fresh())
})

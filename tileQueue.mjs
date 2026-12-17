import {modelFile} from './modelDownload.mjs'
import {Ray,Vector3,Frustum,Matrix4} from 'three'

// The queue holds only metadata. Compressed bytes live in the browser cache.
export function tileQueue(mobile){
 const pending=new Map(),ready=new Set(),retryAt=new Map()
 const cache=globalThis.caches?.open('metacdut-mesh-r4').catch(()=>null)
 const urlFor=(t,l)=>'/tiles/'+t.id+'-'+l+'-r4.bin'+(t.id===38&&l===1?'?uv=2':'')
 let background=0
 async function read(url,low){
  const store=await cache
  const hit=await store?.match(url).catch(()=>null)
  if(hit){
   const age=Date.now()-Date.parse(hit.headers.get('date'))
   if(age>=0&&age<86400000){
    // A warm background hit needs only the headers, not another disk read.
    let body
    return ()=>body??=hit.arrayBuffer()
   }
  }
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),60000)
  try{
   const {bytes,headers:sourceHeaders}=await modelFile(url,{signal:controller.signal,priority:low?'low':'high'},
    async res=>({bytes:await res.arrayBuffer(),headers:res.headers}))
   if(!bytes.byteLength)throw Error('Empty tile '+url)
   if(store){
    const headers=new Headers({'Date':sourceHeaders.get('date')||new Date().toUTCString()})
    await store.put(url,new Response(bytes,{headers})).catch(()=>{})
   }
   return ()=>bytes
  }finally{clearTimeout(timer)}
 }
 function requestTile(t,l,low=false){
  const url=urlFor(t,l)
  if(pending.has(url))return pending.get(url)
  const request=read(url,low).then(body=>{
   ready.add(url);retryAt.delete(url)
   return body
  },err=>{
   ready.delete(url);retryAt.set(url,Date.now()+15000)
   throw err
  }).finally(()=>pending.delete(url))
  pending.set(url,request)
  return request
 }
 function fill(tiles,cam){
  const limit=mobile?1:2
  if(background>=limit||ready.size===tiles.length*2)return
  // Re-evaluate the live camera whenever a download slot becomes free.
  const axis=new Ray(cam.position,cam.getWorldDirection(new Vector3()))
  const fr=new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse))
  const order=tiles.map(t=>({
   t,visible:fr.intersectsBox(t.box),
   score:t.box.distanceToPoint(cam.position)+1.5*axis.distanceToPoint(t.box.getCenter(new Vector3()))
  })).sort((a,b)=>b.visible-a.visible||a.score-b.score)
  for(const {t} of order){
   for(const l of [1,2]){
    const url=urlFor(t,l)
    if(ready.has(url)||pending.has(url)||retryAt.get(url)>Date.now())continue
    background++
    requestTile(t,l,true).catch(()=>{}).finally(()=>background--)
    if(background>=limit)return
   }
  }
 }
 async function get(t,l){
  const body=await requestTile(t,l)
  return body()
 }
 return {get,fill}
}

import {Group,Frustum,Matrix4} from 'three'
import {SparkRenderer,SplatMesh} from '@sparkjsdev/spark'

const size=level=>level.reduce((sum,c)=>sum+c.count,0)
function select(tiles,index,camera,target,mobile){
 const view=new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
 const order=tiles.filter(t=>view.intersectsBox(t.box)).map(t=>({
  tile:t, levels:index.get(t.id), distance:t.box.distanceToPoint(camera.position),
  score:t.box.distanceToPoint(target)*2+t.box.distanceToPoint(camera.position)
 })).sort((a,b)=>a.score-b.score)
 let budget=mobile?1100000:2600000
 const jobs=[]
 for(const t of order){
  const count=size(t.levels[5])
  if(count>budget)continue
  budget-=count
  jobs.push({...t,level:5})
 }
 for(const j of jobs){
  const d=j.distance
  const best=d<120?0:d<200?1:d<320?2:d<530?3:d<850?4:5
  for(let l=best;l<5;l++){
   const extra=size(j.levels[l])-size(j.levels[5])
   if(extra<=budget){budget-=extra;j.level=l;break}
  }
 }
 return jobs
}

export async function createGaussian({renderer,scene,camera,target,tiles,mobile,signal,refresh,status,failure}){
 const response=await fetch('/gaussian/index.json',{signal})
 if(!response.ok)throw Error('高斯索引不可用')
 const index=new Map((await response.json()).map(t=>[t.id,t.levels]))
 if(tiles.some(t=>!index.has(t.id)))throw Error('高斯分区不完整')
 signal.throwIfAborted()
 const spark=new SparkRenderer({renderer,enableLod:false,onDirty:refresh,minSortIntervalMs:mobile?60:32})
 const root=new Group()
 // Map local east/north/up to the campus X/Y/Z axes.
 root.rotation.x=-Math.PI/2
 scene.add(root,spark)
 const loaded=new Map(),pending=new Set()
 let jobs=[],next=0,active=false,disposed=false
 function release(entry){
  for(const mesh of entry.meshes){root.remove(mesh);mesh.dispose()}
 }
 function dispose(){
  if(disposed)return
  disposed=true
  scene.remove(spark,root)
  for(const entry of loaded.values())release(entry)
  loaded.clear()
  spark.dispose()
  refresh()
 }
 signal.addEventListener('abort',dispose,{once:true})
 async function load({tile,levels,level}){
  pending.add(tile)
  const entry={level,meshes:[]}
  try{
   for(const {file,count} of levels[level]){
    const res=await fetch('/gaussian/'+file,{signal})
    if(!res.ok)throw Error(file)
    const fileBytes=await res.arrayBuffer()
    signal.throwIfAborted()
    const mesh=new SplatMesh({fileBytes,fileName:file,extSplats:true,raycastable:false,editable:false,lod:false})
    entry.meshes.push(mesh)
    await mesh.initialized
    if(mesh.numSplats!==count)throw Error('高斯点数不匹配 '+file+' '+mesh.numSplats)
    signal.throwIfAborted()
   }
   if(!jobs.some(j=>j.tile===tile&&j.level===level)){release(entry);return}
   if(loaded.has(tile))release(loaded.get(tile))
   loaded.set(tile,entry)
   root.add(...entry.meshes)
   refresh()
  }catch(e){
   release(entry)
   if(!disposed)failure(e)
  }finally{pending.delete(tile)}
 }
 function tick(time){
  if(disposed)return
  if(time>=next){
   next=time+350
   jobs=select(tiles,index,camera,target,mobile)
   const visible=new Set(jobs.map(j=>j.tile))
   for(const [tile,entry] of loaded){
    if(!visible.has(tile)){release(entry);loaded.delete(tile);refresh()}
   }
  }
  for(const j of jobs){
   if(pending.size>=(mobile?2:4))break
   if(!pending.has(j.tile)&&loaded.get(j.tile)?.level!==j.level)load(j)
  }
  if(!active){
   status(loaded.size,jobs.length)
   if(spark.activeSplats>0&&loaded.size>=Math.min(4,jobs.length)){
    active=true;status();refresh()
   }
  }
 }
 return {tick,covers:tile=>active&&loaded.has(tile)}
}

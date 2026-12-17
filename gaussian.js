import {Group,Frustum,Matrix4,DataTexture,RGFormat,FloatType} from 'three'
import {SparkRenderer,SplatMesh} from '@sparkjsdev/spark'

const limit=mobile=>mobile?1_000_000:5_000_000
// Spark 2.4 aligns each generator to a 2048-splat row. Look up its mask
// after sorting, using the displayed mapping rather than the pending scene.
function installMasks(spark){
 const data=new Float32Array(64*64*2)
 const texture=new DataTexture(data,64,64,RGFormat,FloatType)
 const mat=spark.material
 mat.uniforms.lodMasks={value:texture}
 mat.vertexShader='uniform highp sampler2D lodMasks;\nflat out vec2 lodRange;\n'+mat.vertexShader.replace('ivec3 texCoord = splatTexCoord(int(splatIndex));',`
    int rowIndex=int(splatIndex)>>11;
    lodRange=texelFetch(lodMasks,ivec2(rowIndex&63,rowIndex>>6),0).rg;
    if(lodRange.x>=lodRange.y)return;
    ivec3 texCoord = splatTexCoord(int(splatIndex));`)
 mat.fragmentShader='flat in vec2 lodRange;\n'+mat.fragmentShader.replace(/void main\s*\(\s*\)\s*\{/,`
  void main(){
    if(lodRange.x>0.0 || lodRange.y<1.0){
     float noise=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(0.06711056,0.00583715))));
     if(noise<lodRange.x || noise>=lodRange.y) discard;
    }`)
 if(!mat.vertexShader.includes('int rowIndex=')||!mat.fragmentShader.includes('noise<lodRange'))throw Error('Spark shader layout changed')
 let version=-1,changed=true
 const before=spark.onBeforeRender
 spark.onBeforeRender=function(...args){
  before.apply(this,args)
  const frame=this.display
  if(!changed&&version===frame.mappingVersion)return
  version=frame.mappingVersion
  changed=false
  for(const {node,base,count} of frame.mapping){
   const [lo,hi]=node.userData.mask
   const coverage=node.userData.coverage.value
   for(let i=base;i<base+count;i+=2048){
    const offset=(i>>11)*2
    data[offset]=lo;data[offset+1]=Math.min(hi,coverage)
   }
  }
  texture.needsUpdate=true
 }
 return {dirty(){changed=true},dispose(){texture.dispose()}}
}
const size=level=>level.reduce((sum,c)=>sum+c.count,0)
function select(tiles,index,camera,target,loaded,budget,baseReady,baseLevel){
 const view=new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
 const jobs=tiles.map(tile=>({
  tile,levels:index.get(tile.id),level:baseLevel,visible:view.intersectsBox(tile.box),
  distance:tile.box.distanceToPoint(camera.position),
  score:tile.box.distanceToPoint(target)*2+tile.box.distanceToPoint(camera.position)-(loaded.get(tile)?.level<baseLevel?35:0)
 })).sort((a,b)=>b.visible-a.visible||a.score-b.score)
 if(!baseReady)return jobs
 for(const j of jobs){
  if(!j.visible)continue
  const previous=loaded.get(j.tile)?.level
  const thresholds=[120,200,320,530,850,1150,1550]
  let best=0
  while(best<baseLevel&&j.distance>=thresholds[best]*(previous<=best?1.1:.9))best++
  for(let l=best;l<baseLevel;l++){
   const count=size(j.levels[l])
   if(count<=budget){budget-=count;j.level=l;break}
  }
 }
 return jobs
}

// Page lifetime only. Keep compressed base data, never decoded meshes or GPU buffers.
let cachedIndex,detailBytes=0
const baseFiles=new Map(),details=new Map()
function remember(file,bytes,isBase,mobile){
 if(isBase){baseFiles.set(file,bytes);return}
 if(details.has(file))details.delete(file)
 else detailBytes+=bytes.byteLength
 details.set(file,bytes)
 while(detailBytes>(mobile?16:48)*1024*1024){
  const oldest=details.keys().next().value
  detailBytes-=details.get(oldest).byteLength
  details.delete(oldest)
 }
}
export async function createGaussian({renderer,scene,camera,target,tiles,mobile,signal,refresh,status,failure}){
 let index=cachedIndex
 if(!index){
  const response=await fetch('/gaussian/index.json',{signal})
  if(!response.ok)throw Error('高斯索引不可用')
  index=new Map((await response.json()).map(t=>[t.id,t.levels]))
  signal.throwIfAborted()
 }
 const baseLevel=mobile?7:5
 if(tiles.some(t=>!index.get(t.id)?.[baseLevel]))throw Error('高斯分区不完整')
 cachedIndex=index
 const detailBudget=limit(mobile)-tiles.reduce((sum,t)=>sum+size(index.get(t.id)[baseLevel]),0)
 if(detailBudget<0)throw Error('全校高斯基础层超出点数上限')
 signal.throwIfAborted()
 // Keep world positions at full precision as the camera moves across campus.
 const spark=new SparkRenderer({renderer,enableLod:false,accumExtSplats:true,onDirty:refresh,minSortIntervalMs:mobile?60:32})
 const masks=installMasks(spark)
 const fades=new Map(),waiting=new Map(),shown=new Set(),base=new Map(),retryAt=new Map()
 const reduced=matchMedia('(prefers-reduced-motion: reduce)')
 let used=0,exiting=false
 let transition
 const root=new Group()
 // Map local east/north/up to the campus X/Y/Z axes.
 root.rotation.x=-Math.PI/2
 scene.add(root,spark)
 const loaded=new Map(),pending=new Set()
 const displayed=new Set()
 let jobs=[],next=0,active=false,disposed=false,displayVersion=-1,lastSelection=-Infinity
 // Spark sorts asynchronously. The display mapping is the set actually drawn
 // this frame, even if a different set of meshes is already attached to root.
 function syncDisplay(){
  const frame=spark.display
  if(displayVersion===frame.mappingVersion)return
  displayVersion=frame.mappingVersion
  displayed.clear();shown.clear()
  for(const {node,count} of frame.mapping){
   if(count>0){displayed.add(node.userData.tileId);shown.add(node)}
  }
  refresh()
 }
 function attach(entry){
  used+=entry.count
  entry.attached=true
  root.add(...entry.meshes)
  refresh()
 }
 function release(entry){
  if(entry.attached){used-=entry.count;entry.attached=false}
  for(const mesh of entry.meshes){root.remove(mesh);mesh.dispose()}
 }
 function retire(entry){
  // Keep every base chunk resident, masked out under its detailed replacement.
  if(entry.level!==baseLevel)release(entry)
 }
 function dispose(){
  if(disposed)return
  disposed=true
  scene.remove(spark,root)
  const entries=new Set([...base.values(),...loaded.values(),...waiting.values()])
  for(const f of fades.values())entries.add(f.old)
  for(const entry of entries)release(entry)
  base.clear()
  for(const tile of tiles)tile.coverage.value=0
  masks.dispose()
  loaded.clear()
  spark.dispose()
  refresh()
 }
 signal.addEventListener('abort',dispose,{once:true})
 async function load({tile,levels,level}){
  pending.add(tile)
  const entry={level,meshes:[],mask:[0,1],count:size(levels[level])}
  try{
   for(const {file,count} of levels[level]){
    let bytes=baseFiles.get(file)??details.get(file)
    if(!bytes){
     const res=await fetch('/gaussian/'+file,{signal})
     if(!res.ok)throw Error(file)
     bytes=await res.arrayBuffer()
    }
    signal.throwIfAborted()
    // Spark may transfer the input buffer to a worker.
    const fileBytes=bytes.slice(0)
    const mesh=new SplatMesh({fileBytes,fileName:file,extSplats:true,raycastable:false,editable:false,lod:false})
    mesh.userData.tileId=tile.id
    mesh.userData.mask=entry.mask
    mesh.userData.coverage=tile.coverage
    entry.meshes.push(mesh)
    await mesh.initialized
    if(mesh.numSplats!==count)throw Error('高斯点数不匹配 '+file+' '+mesh.numSplats)
    signal.throwIfAborted()
    remember(file,bytes,level===baseLevel,mobile)
   }
   if(!jobs.some(j=>j.tile===tile&&j.level===level)){release(entry);return}
   waiting.set(tile,entry)
   refresh()
  }catch(e){
   release(entry)
   if(disposed||exiting)return
   if(level===baseLevel)failure(e)
   else{
    retryAt.set(tile,performance.now()+15000)
    console.warn('高斯细节加载失败，保留当前高斯层',tile.id,e)
   }
  }finally{pending.delete(tile)}
 }
 // Delay the fade clock until Spark has sorted all chunks of the incoming LOD.
 function advance(time){
  for(const [tile,f] of fades){
   const {old,entry}=f
   if(!entry.meshes.every(mesh=>shown.has(mesh)))continue
   f.start??=time
   const x=reduced.matches?1:Math.min(1,(time-f.start)/180)
   const u=x*x*(3-2*x)
   old.mask[0]=entry.mask[1]=u
   masks.dirty();refresh()
   if(x===1){retire(old);fades.delete(tile)}
  }
 }
 // Only an explicit model switch changes mesh coverage. All tiles start
 // together after the complete base layer reaches Spark's sorted display.
 function blendModels(time){
  const from=tiles[0].coverage.value,goal=exiting?0:1
  if(from===goal){transition=null;return}
  if(transition?.goal!==goal)transition={from,goal,start:time}
  const x=reduced.matches?1:Math.min(1,(time-transition.start)/180)
  const value=x===1?goal:transition.from+(goal-transition.from)*x*x*(3-2*x)
  for(const tile of tiles)tile.coverage.value=value
  masks.dirty();refresh()
 }
 function replace(tile,entry){
  const old=loaded.get(tile)
  if(old){
   entry.mask[0]=entry.mask[1]=0
   fades.set(tile,{old,entry})
  }
  if(entry.level===baseLevel)base.set(tile,entry)
  loaded.set(tile,entry)
  if(!entry.attached)attach(entry)
  masks.dirty();refresh()
 }
 function admit(){
  // Downgrade off-screen tiles without unloading their campus coverage.
  for(const {tile,level} of jobs){
   if(fades.has(tile))continue
   const old=loaded.get(tile)
   if(level===baseLevel&&old&&old.level!==baseLevel)replace(tile,base.get(tile))
  }
  for(const [tile,entry] of waiting){
   if(fades.has(tile))continue
   const old=loaded.get(tile)
   if(used+entry.count>limit(mobile)){
    // If two detail levels cannot coexist, fade via the resident Gaussian layer.
    if(old?.level<baseLevel&&!fades.size)replace(tile,base.get(tile))
    continue
   }
   waiting.delete(tile)
   replace(tile,entry)
  }
 }
 function tick(time,lastMove){
  if(disposed)return
  syncDisplay()
  advance(time)
  if(exiting){
   blendModels(time)
   return tiles[0].coverage.value===0
  }
  if(!active){
   status(displayed.size,tiles.length)
   if(spark.activeSplats>0&&displayed.size===tiles.length){
    active=true;status();next=0;lastSelection=-Infinity
   }
  }
  if(active)blendModels(time)
  const moving=time-lastMove<160
  if(time>=next&&(!moving||time-lastSelection>=700)){
   lastSelection=time
   next=time+180
   jobs=select(tiles,index,camera,target,loaded,detailBudget,active,baseLevel)
   for(const [tile,e] of waiting){
    if(!jobs.some(j=>j.tile===tile&&j.level===e.level)){release(e);waiting.delete(tile)}
   }
  }
  admit()
  for(const j of jobs){
   if(pending.size>=(mobile?2:4))break
   if(fades.has(j.tile)||waiting.has(j.tile)||retryAt.get(j.tile)>time)continue
   if(!pending.has(j.tile)&&loaded.get(j.tile)?.level!==j.level)load(j)
  }
 }
 return {tick,
  setExiting(value){exiting=value;refresh()},
  covers:tile=>tile.coverage.value===1
 }
}

import {layout,width as facadeWidth} from './facade.mjs'
import offsets from './facade-offsets.json'
import * as T from 'three'
import {campusControls} from './controls.js'
import {tileQueue} from './tileQueue.mjs'
import {loadSurface} from './surface.mjs'
import {MeshoptDecoder as dec} from 'meshoptimizer'
import {Line2} from 'three/examples/jsm/lines/Line2.js'
import {LineMaterial} from 'three/examples/jsm/lines/LineMaterial.js'
import {LineGeometry} from 'three/examples/jsm/lines/LineGeometry.js'
const V=T.Vector3, $=s=>document.getElementById(s)
const theme=getComputedStyle(document.documentElement)
export const routeColor=(part,fallback)=>theme.getPropertyValue('--route-'+part).trim()||fallback
export const local=p=>new V((p.lng-104.1506345556)*95822,500,(30.6787826944-p.lat)*110865)
const world=v=>({lng:v.x/95822+104.1506345556,lat:30.6787826944-v.z/110865})
export async function create(places,pick,drop,onYaw,onProgress){
 const el=$('scene'),mobile=matchMedia('(pointer:coarse)').matches
 const r=new T.WebGLRenderer({alpha:true,antialias:!mobile,powerPreference:'high-performance'})
 el.append(r.domElement)
 const scene=new T.Scene(),cam=new T.PerspectiveCamera(44,1,.1,9000)
 let dirty=true,flight,follow=true,labels=true,tiles=[],running=0,scheduled=0,lastMove=0
 const ray=new T.Raycaster()
 const floorAt=await loadSurface()
 function intersectCampus(x,y){
  const rect=el.getBoundingClientRect()
  cam.updateMatrixWorld()
  ray.setFromCamera(new T.Vector2(2*(x-rect.left)/rect.width-1,1-2*(y-rect.top)/rect.height),cam)
  const candidates=tiles.filter(t=>t.base&&ray.ray.intersectsBox(t.box))
  return ray.intersectObjects(candidates.map(t=>t.fine||t.base))[0]
 }
 let navigating=false,pinching=false,lockedAtTouch=false,navYaw=0,yawOffset=0
 let navRadius=108,navHeight=104
 const ctrl=campusControls(cam,el,{
  floorAt,
  beginTouch(){lockedAtTouch=navigating&&follow},
  beginPinch(){
   flight=null
   pinching=navigating&&lockedAtTouch
   follow=pinching
   return pinching
  },
  endPinch(radius){
   if(!pinching)return
   pinching=false
   const scale=radius/Math.hypot(navHeight,navRadius)
   navRadius*=scale;navHeight*=scale
   if(userPoint&&follow)followUser()
  },
  interrupt(orbit=false){
   if(orbit&&navigating&&follow)return
   flight=null;follow=false
  },
  adjustView(delta){
   if(!navigating||!follow){flight=null;return}
   // 保留相机与定位点的相对姿态，跟踪动画仍可继续移动中心。
   const offset=cam.position.clone().sub(ctrl.target)
   navRadius=Math.hypot(offset.x,offset.z)
   navHeight=offset.y
   yawOffset+=delta
   if(flight?.arc){
    flight.arc.start+=delta
    flight.arc.radius=navRadius
    flight.arc.height=navHeight
   }else if(flight&&userPoint)followUser()
  },
  change(){dirty=true;lastMove=performance.now()},
  hitAt:(x,y)=>intersectCampus(x,y)?.point,
  selectPoint:point=>drop(world(point))
 })
 function resize(){cam.aspect=el.clientWidth/el.clientHeight;cam.updateProjectionMatrix();r.setPixelRatio(Math.min(devicePixelRatio,mobile?1.4:1.65));r.setSize(el.clientWidth,el.clientHeight);dirty=true}
 new ResizeObserver(resize).observe(el);resize()
 function fly(to,offset,instant=false){
  if(instant){ctrl.target.copy(to);cam.position.copy(to).add(offset);ctrl.update();dirty=true;flight=null;return}
  flight={time:performance.now(),a:ctrl.target.clone(),b:cam.position.clone(),to,end:to.clone().add(offset)}
 }
 const home=(instant=false)=>{const center=new V(-600,495,170)
  const d=Math.min(3050,Math.max(1730,1290/cam.aspect))
  if(cam.aspect<1){center.z+=130}
  else center.x-=195
  fly(center,new V(0,.78,.63).multiplyScalar(d),instant)}
 home(true)
 $('home').onclick=()=>home()
 for(const [id,k] of [['plus',.8],['minus',1.25]])$(id).onclick=()=>ctrl.zoom(k)
 $('labels').onclick=()=>{labels=!labels;dirty=true;$('labels').classList.toggle('active',!labels)}
 const names=places.map(p=>{
  const b=document.createElement('button');b.className='label';b.hidden=true;b.textContent=p.name;b.onclick=()=>pick(p);el.append(b)
  return {p,b,v:local(p).setY(535),major:/图书馆|西门|东门|餐厅|体育馆|砚湖|第六教学楼|东区操场|自然博物馆/.test(p.name)}
 }).sort((a,b)=>b.major-a.major)
 const selected=document.createElement('button');selected.hidden=true;selected.className='label hot';el.append(selected)
 let active,route=[]
 function showNames(){
  const used=[]
  function put(b,v,priority){
   const a=v.clone().project(cam),x=(a.x+1)*el.clientWidth/2,y=(1-a.y)*el.clientHeight/2
   b.hidden=a.z>1||a.z<0||x<15||x>el.clientWidth-15||y<20||y>el.clientHeight||(!priority&&used.some(q=>Math.abs(x-q[0])<108&&Math.abs(y-q[1])<39))
   if(!b.hidden){used.push([x,y]);b.style.left=x+'px';b.style.top=y+'px'}
  }
  if(active)put(selected,local(active).setY(535),true);else selected.hidden=true
  for(const {p,b,v,major} of names){
   if(!labels||p.name===active?.name||(!major&&ctrl.getDistance()>800)||used.length>(mobile?10:23))b.hidden=true
   else put(b,v,false)
  }
 }
 function dispose(g){if(!g)return;scene.remove(g);g.traverse(o=>{o.geometry?.dispose();o.material?.map?.dispose();o.material?.dispose()})}
 const [ox,oy,sx,sy,w,h]=await (await fetch('/overview.json')).json()
 const atlas=await new T.TextureLoader().loadAsync('/overview.webp')
 atlas.colorSpace=T.SRGBColorSpace
 const overview=new T.MeshLambertMaterial({map:atlas,side:T.DoubleSide,alphaTest:.45})
 const heights=new Uint16Array(await (await fetch('/ground.bin')).arrayBuffer())
 function road(p){
  const v=local(p),x=(v.x+1600)/10-0.5,z=(v.z+600)/10-0.5
  if(x<0||x>=200||z<0||z>=160)return v
  const k=Math.floor(z)*201+Math.floor(x)
  const sample=i=>T.MathUtils.lerp(heights[i],heights[i+1],x%1)
  return v.setY(T.MathUtils.lerp(sample(k),sample(k+201),z%1)/10+1)
 }
 scene.add(new T.AmbientLight(0xffffff,1.65))
 const sun=new T.DirectionalLight(0xfff7ed,1.7);sun.position.set(-400,850,180);scene.add(sun)
 const ground=new T.Mesh(new T.PlaneGeometry(w/sx,h/sy),new T.MeshBasicMaterial({map:atlas,alphaTest:.5}))
 ground.rotation.x=-Math.PI/2;ground.position.set((w/2-ox)/sx,478,(h/2-oy)/sy);scene.add(ground)
 // Complementary screen-space masks keep both meshes opaque and depth-tested.
 // All submeshes of one LOD share the same threshold, including during recompilation.
 function masked(material,range,tile){
  material.onBeforeCompile=shader=>{
   shader.uniforms.lodRange={value:range}
   shader.uniforms.gsCoverage=tile.coverage
   shader.fragmentShader='uniform float gsCoverage; uniform vec2 lodRange;\n'+shader.fragmentShader.replace('#include <clipping_planes_fragment>',`
    #include <clipping_planes_fragment>
    if(gsCoverage>0.0 || lodRange.x>0.0 || lodRange.y<1.0){
     float noise=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(0.06711056,0.00583715))));
     if(noise<gsCoverage || noise<lodRange.x || noise>=lodRange.y) discard;
    }
   `)
  }
  return material
 }
 const fades=new Map(),reduceMotion=matchMedia('(prefers-reduced-motion: reduce)')
 function finish(t,old){
  if(old===t.base)old.visible=false
  else dispose(old)
  fades.delete(t)
  scheduled=0
 }
 function switchLevel(t,fine,level){
  const old=t.fine||t.base,next=fine||t.base
  t.fine=fine;t.level=level
  next.visible=true
  if(fine)scene.add(fine)
  if(!t.inView||gaussian?.covers(t)||reduceMotion.matches)finish(t,old)
  else fades.set(t,{old,next})
  dirty=true
 }
 function animateLevels(time){
  for(const [t,fade] of fades){
   fade.start??=time
   const x=Math.min(1,(time-fade.start)/180)
   const u=x*x*(3-2*x)
   fade.next.userData.range.set(0,u)
   fade.old.userData.range.set(u,1)
   if(x===1){
    if(fade.old===t.base)t.base.userData.range.set(0,1)
    finish(t,fade.old)
   }
   dirty=true
  }
 }
 // Stream a single shared facade atlas after the opening frame. Keep the
 // original top-down UVs on roofs and as fallback if this texture is missing.
 let facadeMap,facadeStarted=false
 const pendingWalls=[]
 function prepareWalls(){
  facadeStarted=true
  new T.TextureLoader().load('/facades.webp',map=>{
   map.colorSpace=T.SRGBColorSpace
   map.flipY=false
   map.generateMipmaps=false
   map.minFilter=T.LinearFilter
   facadeMap=map
   pendingWalls.push(...tiles.filter(t=>t.base).sort((a,b)=>a.score-b.score))
  },undefined,()=>console.warn('立面贴图不可用，保留概览贴图'))
 }
 function applyWalls(t){
  const base=t.base,g=base.geometry,idx=g.index.array,pos=g.attributes.position.array
  const data=[],coords=[],used=new Uint8Array(idx.length/3)
  const height=facadeMap.image.height
  const end=layout(pos,idx,offsets[t.id],(i,k,x,y,w,h,f)=>{
   used[i/3]=1
   for(let j=0;j<3;j++){
    const p=idx[i+(j+k)%3]*3
    data.push(pos[p],pos[p+1],pos[p+2])
   }
   coords.push((x+.5)/facadeWidth,(y+.5)/height,
    (x+w-.5)/facadeWidth,(y+.5)/height,
    (x+.5+f*(w-1))/facadeWidth,(y+h-.5)/height)
  })
  if(!data.length||end!==(offsets[t.id+1]??height))return
  const walls=new T.BufferGeometry()
  walls.setAttribute('position',new T.Float32BufferAttribute(data,3))
  walls.setAttribute('uv',new T.Float32BufferAttribute(coords,2))
  const mesh=new T.Mesh(walls,masked(new T.MeshBasicMaterial({map:facadeMap,side:T.DoubleSide}),base.userData.range,t))
  mesh.userData.tileId=t.id
  base.add(mesh)
  let n=0
  for(let i=0;i<idx.length;i+=3){
   if(!used[i/3]){idx[n++]=idx[i];idx[n++]=idx[i+1];idx[n++]=idx[i+2]}
  }
  g.index.needsUpdate=true
  g.setDrawRange(0,n)
  dirty=true
 }
 async function coarse(t){
  const res=await fetch('/tiles/'+t.id+'-base.bin')
  if(!res.ok)throw Error('Missing overview tile')
  const a=await res.arrayBuffer(),[n,m,vlen]=new Uint32Array(a,0,3),q=new Uint16Array(n*4),idx=new Uint32Array(m)
  dec.decodeVertexBuffer(new Uint8Array(q.buffer),n,8,new Uint8Array(a,12,vlen))
  dec.decodeIndexBuffer(new Uint8Array(idx.buffer),m,4,new Uint8Array(a,12+vlen))
  const g=new T.BufferGeometry(),pos=new Float32Array(n*3),uv=new Float32Array(n*2)
  for(let i=0;i<n;i++){
   for(let j=0;j<3;j++){const [lo,hi]=t.bounds[j];pos[i*3+j]=lo+q[i*4+j]*(hi-lo)/65535}
   uv[2*i]=(ox+pos[i*3]*sx)/w;uv[2*i+1]=1-(oy+pos[i*3+2]*sy)/h
  }
  g.setAttribute('position',new T.BufferAttribute(pos,3));g.setAttribute('uv',new T.BufferAttribute(uv,2));g.setIndex(new T.BufferAttribute(idx,1));g.computeVertexNormals()
  const range=new T.Vector2(0,1)
  t.base=new T.Mesh(g,masked(overview.clone(),range,t));t.base.userData.range=range;t.base.userData.tileId=t.id;scene.add(t.base);dirty=true
  if(facadeMap)pendingWalls.push(t)
 }
 async function load(t,l){
  if(!l)return coarse(t)
  const a=await downloads.get(t,l),view=new DataView(a),group=new T.Group()
  const range=group.userData.range=new T.Vector2(0,1)
  let i=0
  while(i<a.byteLength){
   const read=()=>{i+=4;return view.getUint32(i-4,true)}
   const n=read(),m=read(),vlen=read(),ilen=read(),size=read()
   const q=new Uint16Array(n*6),idx=new Uint32Array(m)
   dec.decodeVertexBuffer(new Uint8Array(q.buffer),n,12,new Uint8Array(a,i,vlen));i+=vlen
   dec.decodeIndexBuffer(new Uint8Array(idx.buffer),m,4,new Uint8Array(a,i,ilen));i+=ilen
   const geo=new T.BufferGeometry(),pos=new Float32Array(n*3),uv=new Uint16Array(n*2)
   for(let k=0;k<n;k++){
    for(let c=0;c<3;c++){const [lo,hi]=t.bounds[c];pos[k*3+c]=lo+q[k*6+c]*(hi-lo)/65535}
    uv[k*2]=q[k*6+3];uv[k*2+1]=q[k*6+4]
   }
   geo.setAttribute('position',new T.BufferAttribute(pos,3));geo.setAttribute('uv',new T.BufferAttribute(uv,2,true));geo.setIndex(new T.BufferAttribute(idx,1))
   const img=await createImageBitmap(new Blob([new Uint8Array(a,i,size)],{type:'image/jpeg'}));i+=size
   const map=new T.Texture(img);map.flipY=false;map.colorSpace=T.SRGBColorSpace;map.needsUpdate=true
   map.addEventListener('dispose',()=>img.close())
   const mesh=new T.Mesh(geo,masked(new T.MeshBasicMaterial({map,side:T.DoubleSide}),range,t))
   mesh.userData.tileId=t.id
   group.add(mesh)
  }
  switchLevel(t,group,l)
 }
 const downloads=tileQueue(mobile)
 let initialTiles,reported=0,firstFrame=false
 const model=$('model'),progress=$('gsStatus')
 const label=progress.querySelector('span'),bar=progress.querySelector('progress')
 let session,gaussian,notice,hasLoadedGaussian=false
 function refresh(){dirty=true}
 function resetModel(){
  session?.abort()
  session=gaussian=null
  model.setAttribute('aria-busy','false')
  model.setAttribute('aria-pressed','false')
  model.title='切换到高斯模型'
  model.setAttribute('aria-label',model.title)
  clearTimeout(notice);progress.hidden=true
  scheduled=0;refresh()
 }
 model.onclick=async()=>{
  if(session){
   if(!gaussian){resetModel();return}
   const exiting=model.getAttribute('aria-pressed')==='true'
   gaussian.setExiting(exiting)
   model.setAttribute('aria-pressed',String(!exiting))
   model.title=exiting?'切换到高斯模型':'切换到三角网格模型'
   model.setAttribute('aria-label',model.title)
   progress.hidden=true
   return
  }
  const control=session=new AbortController()
  model.setAttribute('aria-busy','true')
  const {signal}=control
  model.setAttribute('aria-pressed','true')
  model.title='切换到三角网格模型'
  model.setAttribute('aria-label',model.title)
  clearTimeout(notice)
  progress.classList.remove('error')
  label.textContent='正在加载高斯模型'
  bar.value=0;progress.hidden=hasLoadedGaussian
  function failure(error){
   if(signal.aborted)return
   console.error(error)
   resetModel()
   progress.classList.add('error')
   label.textContent='高斯模型加载失败，已恢复网格模型'
   progress.hidden=false
   notice=setTimeout(()=>progress.hidden=true,4000)
  }
  function status(done,total){
   if(done==null){
    hasLoadedGaussian=true
    model.setAttribute('aria-busy','false')
    clearTimeout(timeout);progress.hidden=true;return
   }
   if(hasLoadedGaussian)return
   if(bar.max!==total)bar.max=total
   if(bar.value!==done)bar.value=done
  }
  const timeout=setTimeout(()=>failure(Error('高斯模型启动超时')),30000)
  signal.addEventListener('abort',()=>clearTimeout(timeout),{once:true})
  try{
   const {createGaussian}=await import('./gaussian.js')
   if(signal.aborted)return
   const layer=await createGaussian({renderer:r,scene,camera:cam,target:ctrl.target,tiles,mobile,signal,refresh,status,failure})
   if(!signal.aborted)gaussian=layer
  }catch(e){failure(e)}
 }
 function schedule(){
  const fr=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse))
  const order=tiles.map(t=>{t.inView=fr.intersectsBox(t.box);t.d=t.box.distanceToPoint(cam.position);t.score=t.d+.7*t.box.getCenter(new V()).distanceTo(ctrl.target)+(t.inView?0:10000);return t}).sort((a,b)=>a.score-b.score)
  if(onProgress&&!initialTiles){
   initialTiles=order.filter(t=>t.inView)
   if(!initialTiles.length)initialTiles=order
  }
  const tasks=[]
  for(const [i,t] of order.entries()){
   let level=0
   if(t.inView&&i<(mobile?7:15)&&t.d<(mobile?480:760))level=1
   if(level&&i<(mobile?2:5)&&t.d<240)level=2
   if(session&&t.base&&!gaussian?.covers(t))continue
   if(!t.base||!firstFrame||session)level=0
   if(t.busy||t.failed||fades.has(t))continue
   if(!level&&t.fine)switchLevel(t,null,0)
   if(!t.base||level!==t.level)tasks.push([t,level])
  }
  tasks.sort((a,b)=>Number(a[1]>0)-Number(b[1]>0))
  for(const [t,l] of tasks){
   if(running>=(mobile?2:4))break
   running++;t.busy=true
   load(t,l).catch(e=>{console.warn(e);t.failed=true;setTimeout(()=>{t.failed=false;dirty=true},15000)}).finally(()=>{t.busy=false;running--;scheduled=0})
  }
 }
 const puck=document.createElement('div');puck.className='puck';puck.hidden=true;el.append(puck)
 let userPoint,routePath
 function draw(points,progress=0){
  dirty=true
  if(points===routePath&&route.length){
   route[2].geometry.instanceCount=progress
   return
  }
  route.forEach(dispose);route=[]
  routePath=points
  if(points.length<2)return
  const samples=points.map(road),coords=[]
  for(let i=0;i<samples.length;i++){
   const p=samples[i],a=samples[i-1],b=samples[i+1]
   // 抑制高程网格局部尖峰，保留起终点和连续坡度。
   let y=p.y
   if(a&&b){
    const d=Math.hypot(p.x-a.x,p.z-a.z),e=Math.hypot(b.x-p.x,b.z-p.z)
    if(d+e>0)y+=T.MathUtils.clamp(((a.y-y)*e+(b.y-y)*d)/(d+e)*.5,-.5,.5)
   }
   coords.push(p.x,y,p.z)
  }
  function segment(color,width,order){
   const geom=new LineGeometry();geom.setPositions(coords)
   const mat=new LineMaterial({color,linewidth:width+1,transparent:true,depthTest:false,depthWrite:false})
   // 仅在线条边缘和圆形端点做约一像素的透明过渡。
   mat.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('float alpha = opacity;',`
     float edge = length(vec2(vUv.x, max(abs(vUv.y) - 1.0, 0.0)));
     float alpha = opacity * (1.0 - smoothstep(1.0 - ${(2/(width+1)).toFixed(6)}, 1.0, edge));
    `)
   }
   mat.customProgramCacheKey=()=>`route-${width}`
   const line=new Line2(geom,mat);line.renderOrder=order;scene.add(line);route.push(line)
  }
  segment(routeColor('outline',0xffffff),9,1)
  segment(routeColor('ahead',0x087bf3),6,2)
  segment(routeColor('walked',0x759092),6,3)
  route[2].geometry.instanceCount=progress
 }
 function followUser(){
  const offset=cam.position.clone().sub(ctrl.target),start=ctrl.getAzimuthalAngle(),d=navYaw+yawOffset-start
  fly(userPoint,new V(0,navHeight,navRadius))
  flight.arc={start,delta:Math.atan2(Math.sin(d),Math.cos(d)),radius:Math.hypot(offset.x,offset.z),height:offset.y}
 }
 function loop(time){
  requestAnimationFrame(loop)
  if(flight){
   const f=flight,x=T.MathUtils.clamp((time-f.time)/(f.arc?450:670),0,1),u=x*x*(3-2*x)
   ctrl.target.lerpVectors(f.a,f.to,u)
   if(f.arc){
    const theta=f.arc.start+u*f.arc.delta,radius=T.MathUtils.lerp(f.arc.radius,navRadius,u)
    cam.position.set(Math.sin(theta)*radius,T.MathUtils.lerp(f.arc.height,navHeight,u),Math.cos(theta)*radius).add(ctrl.target)
   }else cam.position.lerpVectors(f.b,f.end,u)
   ctrl.update()
   if(x>=1)flight=null
  }
  if(firstFrame&&!facadeStarted)prepareWalls()
  for(let i=0;i<2&&pendingWalls.length;i++)applyWalls(pendingWalls.shift())
  if(gaussian?.tick(time,lastMove))resetModel()
  if(fades.size)animateLevels(time)
  if(dirty){
   ground.visible=!gaussian||tiles[0].coverage.value<1
   for(const t of tiles){
    const visible=!gaussian?.covers(t)
    if(t.base)t.base.visible=visible&&!t.fine
    if(t.fine)t.fine.visible=visible
    // Both mesh levels need to render their complementary masks during a fade.
    const fade=fades.get(t)
    if(fade)fade.old.visible=visible
   }
   dirty=false
   r.render(scene,cam);showNames()
   if(onProgress&&initialTiles){
    const count=initialTiles.filter(t=>t.base).length
    if(count!==reported)onProgress(count,initialTiles.length)
    reported=count
    if(count===initialTiles.length){firstFrame=true;onProgress=null;initialTiles=null;scheduled=0}
   }
   if(userPoint){
    const p=userPoint.clone().project(cam)
    puck.hidden=p.z>1||p.z<0
    puck.style.left=(p.x+1)*50+'%';puck.style.top=(1-p.y)*50+'%'
   }else puck.hidden=true
   $('north').firstElementChild.style.transform='rotate('+ctrl.getAzimuthalAngle()+'rad)'
   onYaw(ctrl.getAzimuthalAngle())
  }
  // A failed overview tile must not permanently block the rest of the campus.
  if(!firstFrame&&initialTiles?.every(t=>t.base||t.failed))firstFrame=true
  if(tiles.length&&time>scheduled&&(!tiles.every(t=>t.base)||time-lastMove>140||userPoint)){scheduled=time+450;schedule()}
  if(firstFrame){
   if(model.disabled)model.disabled=false
   if(!session&&running===0)downloads.fill(tiles,cam)
  }
 }
 requestAnimationFrame(loop)
 await dec.ready
 const index=await fetch('/tiles/index.json')
 if(!index.ok)throw Error('Missing model index')
 const manifest=await index.json()
 if(!Array.isArray(manifest)||!manifest.length)throw Error('Empty model index')
 tiles=manifest
 for(const t of tiles){
  t.coverage={value:0}
  t.level=0
  t.box=new T.Box3(new V(...t.bounds.map(b=>b[0])),new V(...t.bounds.map(b=>b[1])))
 }
 return {
  north(){fly(ctrl.target.clone(),new V(0,.82,.57).multiplyScalar(ctrl.getDistance()))},
  select(p,move=true){active=p;dirty=true;if(p){selected.textContent=p.name;selected.onclick=()=>pick(p);if(move)fly(local(p),new V(0,180,152))}},
  route(ps,progress,fit){draw(ps,progress);if(fit){const b=new T.Box3().setFromPoints(ps.map(local));const center=b.getCenter(new V()),len=Math.max(260,b.getSize(new V()).length()*1.5/Math.min(cam.aspect,1));if(cam.aspect>1)center.x-=len*.19;fly(center,new V(0,1,.6).setLength(len))}},
  endNavigation(){navigating=pinching=lockedAtTouch=false;navRadius=108;navHeight=104;yawOffset=0},
  position(p,move,yaw=0,activeNav=false){
   navigating=activeNav;navYaw=yaw
   userPoint=p?road(p):null;dirty=true
   if(!p||!move)return
   if(move===2){follow=true;yawOffset=0}
   if(follow&&!pinching)followUser()
  }
 }
}

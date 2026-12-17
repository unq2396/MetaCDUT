import {Vector3, Spherical, MathUtils} from 'three'

// 相机距观察中心 600 米时沿用稳定版手感，旋转比平移更缓地变速。
const referenceDistance = 600
const rotationSpeed = distance => 0.005 * (0.25 + 1.5 * distance / (distance + referenceDistance))
const panSpeed = distance => 0.5 * Math.min(distance / referenceDistance, 4)
const minRadius=6, maxRadius=6000
const maxPolar=MathUtils.degToRad(82)
export function campusControls(camera, surface, {interrupt, change, hitAt, selectPoint, floorAt,beginTouch,beginPinch,endPinch,adjustView}) {
 const target = new Vector3(), offset = new Vector3(), angles = new Spherical()
 const previous=new Vector3(), previousTarget=new Vector3(), candidate=new Vector3(), sample=new Vector3()
 let initialized=false
 const pointers = new Map()
 let gesture, hold, moved = false, pinchFrame=0
 function update(){
  offset.subVectors(camera.position,target)
  angles.setFromVector3(offset)
  apply()
 }
 function apply(zoomingIn=false){
  angles.phi=MathUtils.clamp(angles.phi,0.00001,maxPolar)
  angles.radius=MathUtils.clamp(angles.radius,minRadius,maxRadius)
  candidate.copy(target).add(offset.setFromSpherical(angles))
  // Sample the swept path, even for a single large pinch or a dropped frame.
  // Zoom stops in front of the first obstacle. Pan, orbit and flights rise over it.
  let floor=floorAt(candidate.x,candidate.z)
  if(initialized&&Math.min(previous.y,candidate.y)<560){
   const steps=Math.max(1,Math.ceil(previous.distanceTo(candidate)))
   for(let i=1;i<=steps;i++){
    sample.lerpVectors(previous,candidate,i/steps)
    const limit=floorAt(sample.x,sample.z)
    if(sample.y>=limit)continue
    if(zoomingIn){
     // A pinch may pan the target too. Stop both at the same fraction.
     const fraction=(i-1)/steps
     candidate.lerpVectors(previous,candidate,fraction)
     target.lerpVectors(previousTarget,target,fraction)
     floor=floorAt(candidate.x,candidate.z)
     break
    }
    floor=Math.max(floor,limit)
   }
  }
  candidate.y=Math.max(candidate.y,floor)
  camera.position.copy(candidate)
  previous.copy(candidate)
  previousTarget.copy(target)
  initialized=true
  // Keep subsequent input relative to the resolved camera, not a blocked position.
  angles.setFromVector3(offset.subVectors(candidate,target))
  camera.lookAt(target)
  change()
 }
 function slide(x,z){
  // 按相机方位角把屏幕拖动投影到 XZ 地面，两个方向始终正交。
  const c=Math.cos(angles.theta),s=Math.sin(angles.theta)
  target.x-=x*c+z*s
  target.z+=x*s-z*c
 }
 function zoom(scale){
  angles.radius*=scale
  apply(scale<1)
  adjustView(0)
 }
 function pair(){
  const [a,b]=pointers.values()
  return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))}
 }
 // 两根手指的 pointermove 分开到达，每帧只用最新的一对坐标。
 function flushPinch(){
  pinchFrame=0
  if(pointers.size!==2||!gesture)return
  const g=gesture,p=pair()
  const next=MathUtils.clamp(angles.radius*g.d/p.d,minRadius,maxRadius)
  const closer=next<angles.radius
  const speed=2*panSpeed((angles.radius+next)/2)
  angles.radius=next
  if(!g.locked)slide((p.x-g.x)*speed,(p.y-g.y)*speed)
  Object.assign(g,p)
  apply(closer)
 }
 function finishPair(){
  if(!pinchFrame)return
  cancelAnimationFrame(pinchFrame)
  flushPinch()
 }
 surface.style.touchAction='none'
 surface.addEventListener('contextmenu',e=>e.preventDefault())
 surface.addEventListener('wheel',e=>{
  e.preventDefault()
  if(e.deltaY)zoom(e.deltaY<0 ? 0.95 : 1.05)
 },{passive:false})
 surface.addEventListener('pointerdown',e=>{
  if(e.button!==0&&e.button!==1)return
  if(e.pointerType==='mouse')e.preventDefault()
  if(e.pointerType==='touch'){
   if(!pointers.size)beginTouch()
  }else interrupt(e.button===0)
  e.target.setPointerCapture(e.pointerId)
  clearTimeout(hold)
  finishPair()
  const x=e.clientX,y=e.clientY
  pointers.set(e.pointerId,{x,y})
  if(pointers.size===1){
   moved=false
   gesture={x,y,ox:x,oy:y,middle:e.button===1}
   if(e.button===0&&e.target.tagName==='CANVAS'){
    hold=setTimeout(()=>{
     moved=true
     gesture=null
     const point=hitAt(x,y)
     if(point)selectPoint(point)
    },550)
   }
  }else{
   moved=true
   gesture=pointers.size===2?{...pair(),locked:beginPinch()}:null
  }
 })
 surface.addEventListener('pointermove',e=>{
  if(!pointers.has(e.pointerId))return
  const x=e.clientX,y=e.clientY
  pointers.set(e.pointerId,{x,y})
  const g=gesture
  if(!g)return
  const previousYaw=angles.theta
  if(pointers.size===2){
   if(!pinchFrame)pinchFrame=requestAnimationFrame(flushPinch)
   return
  }else{
   const touch=e.pointerType==='touch',distance=Math.hypot(x-g.ox,y-g.oy)
   if(!moved&&touch&&distance<=7)return
   if(!moved&&touch)interrupt(true)
   if(distance>4){clearTimeout(hold);moved=true}
   const rotation=rotationSpeed(angles.radius)
   const pan=panSpeed(angles.radius)
   if(g.middle)slide((x-g.x)*pan,(y-g.y)*pan)
   else{
    angles.theta-=(x-g.x)*rotation
    angles.phi-=(y-g.y)*rotation
   }
   g.x=x;g.y=y
  }
  apply()
  if(!g.middle)adjustView(angles.theta-previousYaw)
 })
 function end(e){
  if(!pointers.has(e.pointerId))return
  finishPair()
  pointers.delete(e.pointerId)
  if(pointers.size===2){gesture={...pair(),locked:beginPinch()};return}
  if(pointers.size===1)endPinch(angles.radius)
  clearTimeout(hold)
  gesture=null
 }
 for(const name of ['pointerup','pointercancel','lostpointercapture'])surface.addEventListener(name,end)
 window.addEventListener('blur',()=>{
  clearTimeout(hold)
  cancelAnimationFrame(pinchFrame)
  pinchFrame=0
  if(pointers.size>=2)endPinch(angles.radius)
  pointers.clear()
  gesture=null
 })
 surface.addEventListener('click',e=>{
  if(moved&&e.detail>0)e.stopPropagation()
 },true)
 surface.addEventListener('dblclick',e=>{
  if(moved||e.target.tagName!=='CANVAS')return
  const point=hitAt(e.clientX,e.clientY)
  if(point){interrupt();target.copy(point);apply()}
 })
 return {target,update,zoom,interacting:()=>pointers.size>0,getDistance:()=>angles.radius,getAzimuthalAngle:()=>angles.theta}
}

import {startModelActivity} from './modelDownload.mjs'
import {locationStream} from './locationStream.mjs'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import {create,local,routeColor} from './scene.js'
const $=id=>document.getElementById(id), show=(id,on=true)=>$(id).hidden=!on
const layoutObserver=new ResizeObserver(entries=>{
 for(const {target} of entries){
  const name=target.id||'tools'
  document.body.style.setProperty('--'+name+'-height',target.offsetHeight+'px')
 }
})
for(const el of [$('guide'),$('maneuver'),$('panel'),document.querySelector('aside')])layoutObserver.observe(el)
const paths={layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',search:'M17 17l5 5 M19 11a8 8 0 1 1-16 0 8 8 0 1 1 16 0',x:'M6 6l12 12M6 18 18 6',route:'M12 2 22 12 12 22 2 12Z M9 15v-4h6m-2-2 2 2-2 2',home:'M3 11l9-8 9 8v10h-7v-7h-4v7H3Z',tag:'M3 3h9l9 9-9 9-9-9ZM9 7.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0Z',locate:'M12 2v4m0 12v4M2 12h4m12 0h4M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',plus:'M4 12h16M12 4v16',minus:'M4 12h16',expand:'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6',swap:'M7 20V4L3 8m14-4v16l4-4'}
document.querySelectorAll('[data-i]').forEach(e=>e.innerHTML='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[e.dataset.i]+'"/></svg>')
const wgs=p=>{const [lng,lat]=AMAP_UTILS.gcj02ToWgs84(+p.lng,+p.lat);return {...p,lng,lat}}
const gcj=p=>AMAP_UTILS.wgs84ToGcj02(p.lng,p.lat).join(',')
const ll=p=>[p.lat,p.lng], dist=(a,b)=>local(a).distanceTo(local(b))
let scene,places=[],selected,origin=null,end=null,field='',current,active=false,line=[],steps=[],progress=0,total=0,secs=0,version=0,timer,searchId=0,searchTimer,off=0,lastRequest=0,tracking=true
const msg=(t,ms=3700)=>{$('toast').textContent=t;show('toast');clearTimeout(timer);timer=setTimeout(()=>show('toast',false),ms)}
const map=L.map('map',{attributionControl:false,zoomControl:false,minZoom:15,maxZoom:20,preferCanvas:true}).setView([30.677,104.1443],16)
const bounds=[[30.670707,104.134377],[30.684693,104.154033]]
const aerial=L.tileLayer('/dom/{z}/{x}/{y}.webp',{bounds,maxZoom:20,noWrap:true}).addTo(map)
let vectorMap,vectorActive=false
const vectorPoint=p=>AMAP_UTILS.wgs84ToGcj02(p.lng,p.lat)
// 标记工具的范围坐标为 GCJ-02。未取得有效边界前禁止二维选点。
let campusRing=[]
const boundaryReady=fetch('/boundary.json').then(r=>r.json()).then(ring=>{
 if(Array.isArray(ring)&&ring.length>=3&&ring.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)))campusRing=ring
}).catch(()=>{})
function insideVector(point){
 return inCampus({lng:point.getLng(),lat:point.getLat()},campusRing)
}
function fromVector(point){
 const lng=point.getLng(),lat=point.getLat()
 const p={lng,lat}
 for(let i=0;i<4;i++){
  const [x,y]=vectorPoint(p)
  p.lng+=lng-x;p.lat+=lat-y
 }
 return p
}
function centerMap(p,zoom){
 if(vectorActive){
  if(zoom==null)vectorMap.setCenter(vectorPoint(p),true)
  else vectorMap.setZoomAndCenter(zoom,vectorPoint(p),true)
 }else map.setView(ll(p),zoom??map.getZoom(),{animate:false})
}
// Use native overlays so camera movement and marker projection share one renderer.
const overlays=new Map()
function mirror(layer){
 if(!vectorActive||overlays.has(layer)||!(layer instanceof L.Path))return
 const o=layer.options
 const style={strokeColor:o.color,strokeWeight:o.weight,bubble:true,cursor:'pointer'}
 let item
 if(layer instanceof L.Polyline){
  item=new AMap.Polyline({...style,path:layer.getLatLngs().map(vectorPoint),
   strokeOpacity:o.opacity,strokeStyle:'solid',lineJoin:o.lineJoin,lineCap:o.lineCap,zIndex:o.routeOrder})
 }else{
  const area=layer instanceof L.Circle
  const Type=area?AMap.Circle:AMap.CircleMarker
  item=new Type({...style,center:vectorPoint(layer.getLatLng()),radius:layer.getRadius(),
   fillColor:o.fillColor||o.color,fillOpacity:o.fillOpacity,zIndex:area?5:o.radius===8?40:30})
 }
 overlays.set(layer,item)
 vectorMap.add(item)
}
map.on('layeradd',e=>mirror(e.layer))
map.on('layerremove',({layer})=>{
 const item=overlays.get(layer)
 if(item){vectorMap.remove(item);overlays.delete(layer)}
})
new ResizeObserver(()=>{if(vectorActive)vectorMap.resize()}).observe($('viewport'))
async function loadVector(){
 if(!window.AMap){
  const response=await fetch('/amap-web.json')
  const {key,proxy}=await response.json()
  if(!response.ok||!key)throw Error('高德地图未配置')
  if(proxy)window._AMapSecurityConfig={serviceHost:location.origin+'/_AMapService'}
  await new Promise((resolve,reject)=>{
   const script=document.createElement('script')
   script.src='https://webapi.amap.com/maps?v=2.0&key='+encodeURIComponent(key)
   script.onload=resolve;script.onerror=()=>{script.remove();reject(Error('高德地图 SDK 加载失败'))}
   document.head.append(script)
  })
 }
 const layer=new AMap.Map('amap',{viewMode:'2D',mapStyle:'amap://styles/normal',isHotspot:true,
  center:vectorPoint(map.getCenter()),zoom:map.getZoom(),zooms:[15,20],animateEnable:false,
  dragEnable:true,zoomEnable:true,scrollWheel:false,touchZoom:true,keyboardEnable:false,rotateEnable:false,resizeEnable:true})
 try{
  await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('高德地图初始化超时')),12000)
   layer.on('complete',()=>{clearTimeout(timer);resolve()})
  })
  // 同一次轻触可能同时触发普通点击与热点点击，优先采用热点坐标。
  let pendingPoint,hitPOI=false,insideTap=true
  function resetPick(e){
   clearTimeout(pendingPoint)
   hitPOI=false
   const box=$('amap').getBoundingClientRect()
   insideTap=insideVector(layer.containerToLngLat(new AMap.Pixel(e.clientX-box.left,e.clientY-box.top)))
  }
  $('amap').addEventListener('pointerdown',resetPick,true)
  layer.on('hotspotclick',e=>{
   if(!vectorActive||active||touchDragged||hitPOI||!e.name||!e.lnglat)return
   clearTimeout(pendingPoint)
   hitPOI=true
   if(!insideTap||!insideVector(e.lnglat))return
   pick({...fromVector(e.lnglat),name:e.name,category:'高德',id:e.id},true)
  })
  layer.on('click',e=>{
   if(!vectorActive||active||touchDragged||hitPOI||!insideTap||!insideVector(e.lnglat))return
   const point=fromVector(e.lnglat)
   clearTimeout(pendingPoint)
   pendingPoint=setTimeout(()=>{
    if(vectorActive&&!active&&!touchDragged&&!hitPOI)selectMapPoint(point)
   },100)
  })
  layer.on('dragstart',()=>{if(vectorActive&&!pinchVector&&!touchOrigin)tracking=false})
  layer.on('zoomend',()=>{if(vectorActive&&!pinchVector&&active&&tracking&&current)centerMap(current)})
  return layer
 }catch(err){layer.destroy();throw err}
}
let pinchVector=false,vectorWasTracking=false
let touchOrigin,touchAnchor,touchDragged=false
$('amap').addEventListener('pointerdown',e=>{
 if(e.pointerType==='mouse')touchDragged=false
},true)
$('amap').addEventListener('wheel',e=>{
 if(!vectorActive||!e.deltaY)return
 e.preventDefault()
 e.stopPropagation()
 const z=Math.max(15,Math.min(20,vectorMap.getZoom()-Math.sign(e.deltaY)))
 vectorMap.setZoom(z,true)
},{capture:true,passive:false})
$('amap').addEventListener('touchstart',e=>{
 if(e.touches.length===1){
  vectorWasTracking=tracking
  pinchVector=false
  touchOrigin=e.touches[0]
  touchAnchor=vectorMap.getCenter()
  touchDragged=false
 }
 if(e.touches.length===2){pinchVector=true;touchDragged=true;tracking=vectorWasTracking}
},{capture:true,passive:true})
$('amap').addEventListener('touchmove',e=>{
 if(!vectorActive||e.touches.length!==1||!touchOrigin)return
 if(pinchVector){e.stopPropagation();e.preventDefault();return}
 const t=e.touches[0],dx=t.clientX-touchOrigin.clientX,dy=t.clientY-touchOrigin.clientY
 e.stopPropagation()
 if(!touchDragged&&Math.hypot(dx,dy)<=7)return
 e.preventDefault()
 touchDragged=true
 tracking=false
 const anchor=vectorMap.lngLatToContainer(touchAnchor)
 vectorMap.setCenter(vectorMap.containerToLngLat(new AMap.Pixel(anchor.x-dx,anchor.y-dy)),true)
},{capture:true,passive:false})
for(const event of ['touchend','touchcancel'])$('amap').addEventListener(event,e=>{
 if(e.touches.length)return
 touchOrigin=touchAnchor=null
 if(pinchVector&&vectorActive&&active&&tracking&&current){
  requestAnimationFrame(()=>{if(vectorActive&&!touchOrigin&&active&&tracking&&current)centerMap(current)})
 }
 pinchVector=false
},{capture:true,passive:true})
function switchBase(road){
 pinchVector=false
 touchOrigin=touchAnchor=null
 const center=vectorActive?fromVector(vectorMap.getCenter()):map.getCenter()
 const zoom=vectorActive?vectorMap.getZoom():map.getZoom()
 vectorActive=road
 $('mini').classList.toggle('vector',road)
 if(road){
  map.removeLayer(aerial)
  vectorMap.resize()
  centerMap(center,zoom)
  vectorMap.setRotation(mapYaw*180/Math.PI,true)
  map.eachLayer(mirror)
 }else{
  if(overlays.size)vectorMap.remove([...overlays.values()])
  overlays.clear()
  centerMap(center,Math.round(zoom))
  aerial.addTo(map)
 }
 const button=$('baseMap')
 button.title=road?'切换到校园俯视图':'切换到高德地图'
 button.setAttribute('aria-label',button.title)
}
// Start warming the vector map in the background and share it with the toggle.
let vectorLoading
function prepareVector(){
 if(!vectorLoading){
  vectorLoading=loadVector().then(layer=>vectorMap=layer).catch(error=>{
   vectorLoading=null
   throw error
  })
 }
 return vectorLoading
}
$('baseMap').onclick=async()=>{
 $('baseMap').disabled=true
 try{
  await prepareVector()
  switchBase(!vectorActive)
 }catch{
  switchBase(false)
  msg('高德地图加载失败，已恢复校园俯视图')
 }finally{$('baseMap').disabled=false}
}
const routes=L.layerGroup().addTo(map),marks=L.layerGroup().addTo(map)
let gps,accuracy,simulation
let routeUp=true,routeYaw=0,mapYaw=0,returningNorth=false
function rotateMap(angle){
 if(mapYaw===angle)return
 mapYaw=angle
 if(vectorActive)vectorMap.setRotation(angle*180/Math.PI,true)
 $('map').style.setProperty('--rotation',angle+'rad')
}
function sizeMap(){
 const view=$('viewport')
 // Cover every corner while turning, without stretching the map.
 const side=active?Math.ceil(Math.hypot(view.clientWidth,view.clientHeight))+'px':'100%'
 $('map').style.width=$('map').style.height=side
 map.invalidateSize({animate:false})
}
function followView(move){
 const yaw=active&&routeUp?routeYaw:0
 if(!scene||!active)rotateMap(yaw)
 scene?.position(current,move,yaw,active)
}
function recenter(){
 tracking=true
 centerMap(current)
 followView(2)
}
function updateCompass(){
 const button=$('north')
 button.title=active?(routeUp?'切换为北向朝上':'切换为路线朝上'):'正北'
 button.setAttribute('aria-label',active?'路线朝上':'回到正北')
 if(active)button.setAttribute('aria-pressed',String(routeUp))
 else button.removeAttribute('aria-pressed')
}
$('north').onclick=()=>{
 if(!active)return scene?.north()
 routeUp=!routeUp
 returningNorth=!routeUp&&!!scene
 updateCompass()
 if(current)recenter()
 msg(routeUp?'路线朝上':'北向朝上')
}
let zooming=false,wasTracking=false
$('map').addEventListener('touchstart',e=>{
 if(!active)return
 if(e.touches.length===1)wasTracking=tracking
 if(e.touches.length===2&&wasTracking)tracking=true
},{capture:true,passive:true})
map.on('zoomstart',()=>zooming=true)
map.on('zoomend',()=>{
 zooming=false
 if(active&&tracking&&current)map.panTo(ll(current),{animate:false})
})
map.on('dragstart',()=>{if(!zooming)tracking=false})
// Leaflet 1.9 measures drag offsets in the rotated bounding box.
map.dragging._draggable.on('predrag',function(){
 if(!mapYaw)return
 const d=this._newPos.subtract(this._startPos),c=Math.cos(mapYaw),s=Math.sin(mapYaw)
 const x=d.x*this._parentScale.x,y=d.y*this._parentScale.y
 this._newPos=this._startPos.add(L.point(c*x+s*y,c*y-s*x))
})
const unrotatedPoint=map.mouseEventToContainerPoint.bind(map)
map.mouseEventToContainerPoint=e=>{
 if(!mapYaw)return unrotatedPoint(e)
 const box=$('map').getBoundingClientRect(),x=e.clientX-box.left-box.width/2,y=e.clientY-box.top-box.height/2
 const c=Math.cos(mapYaw),s=Math.sin(mapYaw)
 return map.getSize().divideBy(2).add(L.point(c*x+s*y,c*y-s*x))
}
const marker=(p,color,rad=7)=>L.circleMarker(ll(p),{color:'white',weight:3,fillColor:color,fillOpacity:1,radius:rad}).addTo(marks)
new ResizeObserver(()=>{
 sizeMap()
 if(line.length&&!active)fitRoute()
}).observe($('mini'))
const collapsePath='M10 4v6H4m16 0h-6V4m0 16v-6h6M4 14h6v6'
const fullscreenButton=$('fullscreen')
const inFullscreen=()=>!!(document.fullscreenElement||document.webkitFullscreenElement)
const rootElement=document.documentElement
const canEnter=rootElement.requestFullscreen||rootElement.webkitRequestFullscreen
const startupFullscreen=new AbortController()
async function enterFullscreen(){
 if(rootElement.requestFullscreen)await rootElement.requestFullscreen({navigationUI:'hide'})
 else await rootElement.webkitRequestFullscreen()
}
function syncFullscreen(){
 const full=inFullscreen()
 if(full)startupFullscreen.abort()
 fullscreenButton.title=full?'退出全屏':'进入全屏'
 fullscreenButton.setAttribute('aria-label',fullscreenButton.title)
 fullscreenButton.querySelector('path').setAttribute('d',full?collapsePath:paths.expand)
}
document.addEventListener('fullscreenchange',syncFullscreen)
document.addEventListener('webkitfullscreenchange',syncFullscreen)
syncFullscreen()
if(canEnter&&!inFullscreen()&&!matchMedia('(display-mode: fullscreen)').matches){
 // 浏览器可能要求用户手势。启动时仅补试一次，退出后保持窗口状态。
 const firstInteraction=e=>{
  if(!e.isTrusted||fullscreenButton.contains(e.target)||inFullscreen()||e.target.closest('#locate,#here,#go,#plan,#follow'))return
  if(e.type==='keydown'&&(e.repeat||!['Enter',' '].includes(e.key)))return
  startupFullscreen.abort()
  enterFullscreen().catch(()=>{})
 }
 for(const type of ['click','keydown']){
  document.addEventListener(type,firstInteraction,{capture:true,signal:startupFullscreen.signal})
 }
 enterFullscreen().catch(()=>{})
}
fullscreenButton.onclick=async()=>{
 startupFullscreen.abort()
 try{
  if(inFullscreen())await (document.exitFullscreen||document.webkitExitFullscreen).call(document)
  else if(canEnter)await enterFullscreen()
  else msg('当前浏览器不支持网页全屏')
 }catch{msg('无法切换全屏，请检查浏览器权限')}
}
function setMapSize(large){
 $('mini').classList.toggle('large',large)
 const button=$('expand')
 button.title=large?'缩小二维地图':'放大二维地图'
 button.setAttribute('aria-label',button.title)
 button.setAttribute('aria-expanded',String(large))
 button.querySelector('path').setAttribute('d',large?collapsePath:paths.expand)
}
setMapSize(false)
$('expand').onclick=()=>setMapSize(!$('mini').classList.contains('large'))
function selectMapPoint({lat,lng}){
 if(!active)pick({lat,lng,name:'地图选点',category:'自定义位置'},true)
}
map.on('click',e=>{
 const [lng,lat]=vectorPoint(e.latlng)
 if(!vectorActive&&inCampus({lng,lat},campusRing))selectMapPoint(e.latlng)
})
function drop(p){if(active)return;const near=places.find(q=>dist(p,q)<15);pick(near||{lat:p.lat,lng:p.lng,name:'地图选点',category:'自定义位置'})}
const query=$('query')
function shut(){searchId++;clearTimeout(searchTimer);query.blur();query.value='';show('clear',false);show('results',false);query.placeholder='搜索地点'}
function pick(p,keepView=false){
 if(active)return
 if(field){if(field==='origin')origin=p;else end=p;field='';shut();planner();return}
 selected=p;shut();clearRoute();show('planner',false);show('details');$('name').textContent=p.name;$('kind').textContent=p.category
 scene?.select(p);marks.clearLayers();marker(p,routeColor('selected','#ed6242'));if(!keepView)centerMap(p,18)
}
const recentKey='metacdut.recentPlaces.v1'
let recent=[]
try{
 const saved=JSON.parse(localStorage.getItem(recentKey))
 if(Array.isArray(saved))recent=saved.slice(0,10).filter(p=>typeof p?.name==='string'&&typeof p.category==='string'&&Number.isFinite(p.lng)&&Number.isFinite(p.lat))
}catch{}
const samePlace=(a,b)=>a.name===b.name&&dist(a,b)<10
function rememberPlace(p){
 const {name,category,lng,lat}=p
 recent=[{name,category,lng,lat,catalog:places.includes(p)},...recent.filter(o=>!samePlace(o,p))].slice(0,10)
 try{localStorage.setItem(recentKey,JSON.stringify(recent))}catch{}
}
function results(items){
 const box=$('results');box.replaceChildren();show('results');show('details',false);show('planner',false)
 for(const p of items){const b=document.createElement('button'),s=document.createElement('span');b.textContent=p.name;s.textContent=p.category;b.append(s);b.onclick=()=>{rememberPlace(p);pick(p)};box.append(b)}
 if(!items.length){const b=document.createElement('button');b.textContent='没有匹配的地点，可在地图上选点';b.onclick=()=>shut();box.append(b)}
}
function inCampus({lng:x,lat:y},ring){
 if(!Number.isFinite(x)||!Number.isFinite(y)||ring.length<3)return false
 let hit=false,[a,b]=ring.at(-1)
 for(const [c,d] of ring){
  const cross=(x-a)*(d-b)-(y-b)*(c-a)
  if(Math.abs(cross)<1e-15&&Math.min(a,c)<=x&&x<=Math.max(a,c)&&Math.min(b,d)<=y&&y<=Math.max(b,d))return true
  if((b>y)!==(d>y)&&(cross<0)===(d>b))hit=!hit
  a=c;b=d
 }
 return hit
}
function search(){
 clearTimeout(searchTimer);const seq=++searchId,q=query.value.trim()
 show('clear',true)
 const aliases={'六教':'第六教学楼','水图':'水上图书馆','东图':'东区图书馆','食堂':'餐厅','一教':'第一教学楼','二教':'第二教学楼'}
 const matches=p=>p.name.includes(aliases[q]||q)
 const list=places.filter(matches)
 function render(remote=[]){
  const all=list.concat(remote),top=[]
  for(const saved of recent.filter(matches)){
   let p=all.find(o=>samePlace(o,saved))
   if(!p&&!saved.catalog){
    const [lng,lat]=vectorPoint(saved)
    if(inCampus({lng,lat},campusRing))p=saved
   }
   if(p&&!top.some(o=>samePlace(o,p)))top.push(p)
  }
  results(top.concat(all.filter(p=>!top.includes(p))))
 }
 render()
 $('results').scrollTop=0
 if(!campusRing.length&&recent.length)boundaryReady.then(()=>{if(seq===searchId)render()})
 if(q)searchTimer=setTimeout(async()=>{
  try{const data=await (await fetch('/api/search?q='+encodeURIComponent(q))).json()
   if(seq!==searchId)return
   if(data.error){msg(data.error);return}
   await boundaryReady
   const ring=campusRing
   if(seq!==searchId)return
   render(data.filter(p=>inCampus(p,ring)).map(wgs).filter(p=>!list.some(o=>dist(o,p)<10)))
  }catch{if(seq===searchId)msg('仅显示本地地点')}
 },380)
}
query.oninput=query.onfocus=()=>search()
$('clear').onclick=()=>{const back=field;field='';shut();if(back)planner()}
$('dismiss').onclick=()=>{show('details',false);scene?.select(null);selected=null;marks.clearLayers()}
function clearRoute(){version++;line=[];progress=0;off=0;routes.clearLayers();marks.clearLayers();scene?.route([]);show('summary',false)}
function planner(){
 $('planner').classList.remove('opened')
 field='';shut();clearRoute();show('details',false);show('planner')
 $('origin').textContent=origin?.name||'我的位置';$('end').textContent=end?.name||'选择目的地'
 if(origin)marker(origin,routeColor('start','#00a785'))
 if(end)marker(end,routeColor('end','#fa5b31'))
 scene?.select(end,false)
}
$('nav').onclick=()=>{origin=null;end=selected;planner()}
$('go').onclick=()=>{origin=null;end=selected;planner();plan()}
$('asStart').onclick=()=>{origin=selected;end=null;planner()}
for(const id of ['origin','end'])$(id).onclick=()=>{field=id;query.placeholder=id==='end'?'搜索目的地':'搜索起点';show('planner',false);query.focus()}
$('swap').onclick=()=>{if(!end)return msg('请先选择目的地');[origin,end]=[end,origin||current];planner()}
$('here').onclick=()=>{origin=null;planner();locate(true)}
function stop(){
 show('maneuver',false)
 map.options.touchZoom=L.Browser.touch
 scene?.endNavigation()
 if(active){
  active=false;routeYaw=0;returningNorth=false;rotateMap(0);sizeMap()
  updateCompass()
  scene?.north()
 }
 if(simulation){
  clearInterval(simulation);simulation=null;current=null;gps?.remove();accuracy?.remove();gps=accuracy=null;scene?.position(null)
 }
 active=false;document.body.classList.remove('guiding');show('guide',false);show('panel');show('planner',false);clearRoute();scene?.select(null);selected=origin=end=null;field=''
 // A live GPS watch also feeds the map outside navigation.
 if(!current&&realPosition)pos(realPosition,false)
}
$('cancel').onclick=$('stop').onclick=stop
function pos(p,move){
 current=p
 if(gps){gps.setLatLng(ll(p));accuracy.setLatLng(ll(p)).setRadius(p.accuracy)}
 else{accuracy=L.circle(ll(p),{radius:p.accuracy,color:'#167fee',weight:1,fillOpacity:.12}).addTo(map);gps=L.circleMarker(ll(p),{radius:8,color:'white',weight:3,fillColor:'#137bff',fillOpacity:1}).addTo(map)}
 if(vectorActive){
  overlays.get(gps)?.setCenter(vectorPoint(p))
  overlays.get(accuracy)?.setCenter(vectorPoint(p))
  overlays.get(accuracy)?.setRadius(p.accuracy)
 }
 if(!zooming&&!touchOrigin&&!pinchVector&&(move||active&&tracking))centerMap(p,active?undefined:18)
 if(active&&line.length)advance(p)
 followView(move?2:active?1:0)
}
const decode=g=>({lng:g.coords.longitude,lat:g.coords.latitude,accuracy:g.coords.accuracy,name:'我的位置'})
let locating,locationAnnounced=false,realPosition
function locationError(e){
 if(e.code===1)return '定位权限被拒绝，请在浏览器的网站权限中允许位置访问'
 if(e.code===3)return '定位超时，请检查系统定位和网络，或手动选择起点'
 return '设备未返回位置，请检查系统定位开关，或手动选择起点'
}
const locations=locationStream({
 geo:navigator.geolocation,
 navigating:()=>active&&!simulation,
 update(fix,manual){
  const p=decode(fix)
  if(manual&&!L.latLngBounds(bounds).pad(.04).contains(ll(p))){
   msg('定位结果未在校内',6500)
   return false
  }
  realPosition=p
  if(!simulation){
   if(manual)tracking=true
   pos(p,manual)
  }
  return true
 },
 report(e){
  if(simulation)return
  const text=e.code===1||!realPosition?locationError(e):'定位暂时中断，正在重试'
  if(active)$('road').textContent=text
  msg(text,6500)
 }
})
setInterval(()=>{if(!simulation)locations.tick()},2000)
document.addEventListener('visibilitychange',()=>document.hidden?locations.pause():locations.resume())
window.addEventListener('pagehide',locations.pause)
window.addEventListener('pageshow',locations.resume)
async function requestLocation(){
 if(!window.isSecureContext){
  if(location.port==='8765'&&location.hostname.startsWith('192.168.')){
   const link=document.createElement('a')
   link.href='http://127.0.0.1:8765'+(location.pathname.startsWith('/cyber')?'/cyber/':'/')
   link.textContent='切换到本机定位页面'
   msg('局域网 HTTP 无法定位。手机请保持 USB 调试连接。',20000)
   $('toast').append(link)
  }else msg('当前地址无法定位，请通过 HTTPS 访问',7000)
  return null
 }
 if(!navigator.geolocation){msg('浏览器未提供定位功能，请手动选择起点');return null}
 msg('正在获取当前位置…',15000)
 if(!await locations.request())return null
 if(!locationAnnounced){
  locationAnnounced=true;msg('定位成功')
 }else if($('toast').textContent==='正在获取当前位置…'){
  clearTimeout(timer);show('toast',false)
 }
 return realPosition
}
async function locate(manual=false,center=manual){
 if(simulation){if(center)recenter();return current}
 if(locating)return locating
 if(!manual&&locations.fresh()&&realPosition){
  if(center)recenter()
  return realPosition
 }
 locating=requestLocation().finally(()=>{locating=null})
 return locating
}
$('locate').onclick=()=>locate(true)
function fitRoute(){if(vectorActive){vectorMap.resize();vectorMap.setFitView([...overlays.values()].filter(o=>o instanceof AMap.Polyline),true,[26,26,26,26],19);return}map.fitBounds(line.map(ll),{padding:[26,26],maxZoom:19,animate:false})}
// 仅用于显示。用局部二次曲线圆滑转角，记录原始进度对应的曲线中点。
function roundedRoute(points){
 const path=[points[0]],indices=[0]
 const mix=(a,b,t)=>({lng:a.lng+(b.lng-a.lng)*t,lat:a.lat+(b.lat-a.lat)*t})
 for(let i=1;i<points.length-1;i++){
  const a=points[i-1],b=points[i],c=points[i+1]
  const u=local(b).sub(local(a)),v=local(c).sub(local(b))
  const len=u.length(),next=v.length(),cos=u.dot(v)/(len*next)
  const trim=Math.min(2,len*.45,next*.45)
  if(trim<.1||cos>.9998||cos<-.92){
   indices.push(path.length);path.push(b);continue
  }
  const start=mix(b,a,trim/len),end=mix(b,c,trim/next)
  const n=cos>.85?4:8
  indices.push(path.length+n/2)
  for(let j=0;j<=n;j++){
   const t=j/n
   path.push(mix(mix(start,b,t),mix(b,end,t),t))
  }
 }
 indices.push(path.length);path.push(points.at(-1))
 return {path,indices}
}
let displayRoute,walked
function draw(fit){
 const stroke=(pts,color,weight,routeOrder)=>L.polyline(pts.map(ll),{color,weight,routeOrder,opacity:1,interactive:false,smoothFactor:0,lineCap:'round',lineJoin:'round'}).addTo(routes)
 if(displayRoute?.source!==line){
  routes.clearLayers()
  displayRoute={source:line,...roundedRoute(line)}
  stroke(displayRoute.path,routeColor('outline','white'),9,10)
  stroke(displayRoute.path,routeColor('ahead','#1078f5'),6,13)
 }
 const {path,indices}=displayRoute,index=indices[progress]
 if(walked)routes.removeLayer(walked)
 walked=index?stroke(path.slice(0,index+1),routeColor('walked','#758c94'),6,14):null
 scene?.route(path,index,fit);if(fit)fitRoute()
 marks.eachLayer(m=>m.bringToFront());gps?.bringToFront()
}
const meters=n=>n>=1000?(n/1000).toFixed(2)+' 公里':Math.round(n)+' 米'
async function plan(recalc=false){
 if(!end)return msg('请先选择目的地')
 const id=++version,to=end,from=origin||await locate()
 if(!from||id!==version)return
 if(dist(from,to)<5)return msg('起点和终点距离过近')
 lastRequest=Date.now();$('plan').textContent='规划中…'
 try{
  const data=await (await fetch('/api/walk?from='+gcj(from)+'&to='+gcj(to))).json()
  if(id!==version)return
  if(data.error)return msg(data.error)
  const points=[],turns=[]
  for(const step of data.steps){
   for(const str of step.polyline.split(';').filter(Boolean)){
    const [lng,lat]=str.split(',').map(Number),p=wgs({lng,lat})
    if(!Number.isFinite(lng+lat))continue
    if(points.length){
     const prev=points.at(-1),count=Math.ceil(dist(prev,p)/5)
     for(let j=1;j<count;j++)points.push({lng:prev.lng+(p.lng-prev.lng)*j/count,lat:prev.lat+(p.lat-prev.lat)*j/count})
    }
    if(!points.length||dist(points.at(-1),p)>.1)points.push(p)
   }
   const text=String(step.instruction||'')
   const action=String(step.action||'')||text.match(/(?:向左前方走|向右前方走|左转|右转|掉头|直行|到达目的地)$/)?.[0]
   const road=String(step.road||'')||text.match(/^沿(.+?)(?:向[东西南北]+|步行|走)/)?.[1]
   if(points.length)turns.push({index:points.length-1,text,road,action})
  }
  if(points.length<2)return msg('该处没有有效步行路线')
  line=points;steps=turns;progress=0;total=Number(data.distance);secs=Number(data.duration)
  let left=0;for(let i=line.length-1;i>=0;i--){if(i<line.length-1)left+=dist(line[i],line[i+1]);line[i].left=left}
  marks.clearLayers();marker(line[0],routeColor('start','#00ab89'));marker(line.at(-1),routeColor('end','#fc643a'))
  draw(!recalc);show('summary');$('planner').classList.remove('opened');$('distance').textContent=meters(total)+' 约 '+Math.ceil(secs/60)+' 分钟'
  $('instructions').replaceChildren(...steps.map((s,i)=>{const d=document.createElement('div');d.textContent=(i+1)+'. '+s.text;return d}))
  if(recalc&&current){advance(current);followView(1)}
 }catch{msg('路线请求失败，请稍后重试')}finally{$('plan').textContent='规划路线'}
}
$('plan').onclick=()=>plan()
const title=$('planner').querySelector('strong')
title.textContent='步行路线 详情'
title.style.cursor='pointer'
title.onclick=()=>{
 $('planner').classList.toggle('opened')
 $('planner').scrollTop=0
}
const arrows={
 straight:'M24 41V7M10 21 24 7l14 14',
 turn:'M13 41V24Q13 15 22 15H41M31 5l10 10-10 10',
 slight:'M13 41V31L36 8M18 8h18v18',
 back:'M12 41V19a12 12 0 0 1 24 0v13M28 24l8 8 8-8',
 finish:'M10 42V6M10 8Q18 3 25 8T40 8V26Q33 31 25 26T10 26'
}
function guidance(left,index,arrived=false){
 const step=steps.find(s=>s.index>index)||steps.at(-1)
 const last=step.index===line.length-1
 const distance=Math.max(1,Math.round(left-line[step.index].left))
 const action=last?'到达目的地':step.action||'直行'
 const icon=arrived||last?'finish':/掉头|调头/.test(action)?'back':/前方|微/.test(action)?'slight':/[左右]/.test(action)?'turn':'straight'
 $('arrow').setAttribute('d',$('arrow').dataset[icon]||arrows[icon])
 $('arrow').setAttribute('transform',/左/.test(action)?'translate(48 0) scale(-1 1)':'')
 $('turn').textContent=arrived?'已到达目的地附近':distance+' 米后'+action
 $('road').textContent=arrived?end.name:'沿'+(step.road||'当前道路')+'步行 '+distance+' 米'
 $('remainingDistance').textContent='剩余 '+Math.round(left)+' 米'
 $('eta').textContent='约 '+Math.ceil(secs*left/Math.max(1,line[0].left)/60)+' 分钟'
}
function navigationZoom(){
 if(matchMedia('(max-width:760px), (pointer:coarse) and (max-height:580px)').matches)return 18
 return vectorActive?vectorMap.getZoom():map.getZoom()
}
function startNavigation(demo,zoom=navigationZoom()){
 active=true;tracking=true
 show('panel',false);show('guide');show('maneuver')
 document.body.classList.add('guiding')
 $('destination').textContent=(demo?'模拟步行  ':'')+'目的地 '+end.name
 map.options.touchZoom='center'
 centerMap(line[0],zoom)
 sizeMap();updateCompass();guidance(line[0].left,0)
}
function advance(p){
 if(p.accuracy>55){$('road').textContent='位置精度较低，等待更准的定位';return}
 let min=Infinity,index=0,left=0
 const u=local(p)
 for(let i=0;i<line.length-1;i++){
  const a=local(line[i]),v=local(line[i+1]).sub(a),t=Math.max(0,Math.min(1,u.clone().sub(a).dot(v)/v.lengthSq()))
  const d=u.distanceTo(a.addScaledVector(v,t))
  if(d<min){min=d;index=i;left=line[i].left-t*v.length()}
 }
 if(min>Math.max(28,p.accuracy*1.6)){
  $('road').textContent='偏离路线约 '+meters(min)
  if(++off>=3&&Date.now()-lastRequest>18000){off=0;origin=null;plan(true)}
  return
 }
 off=0
 // Aim along the next 12 metres of route, independent of GPS jitter.
 let ahead=index+1
 while(ahead<line.length-1&&left-line[ahead].left<12)ahead++
 const v=local(line[ahead]).sub(local(line[index]))
 if(v.lengthSq()>.01)routeYaw=Math.atan2(-v.x,-v.z)
 if(progress!==index){progress=index;draw(false)}
 const arrive=left<16&&dist(p,line.at(-1))<22
 guidance(left,index,arrive)
}
$('demo').onclick=()=>{
 if(!line.length||active)return
 startNavigation(true)
 const start=performance.now(),length=line[0].left
 function tick(){
  const left=Math.max(0,length-(performance.now()-start)*.009)
  const k=Math.max(1,line.findIndex(p=>p.left<=left)),a=line[k-1],b=line[k],u=(a.left-left)/(a.left-b.left)
  pos({lng:a.lng+(b.lng-a.lng)*u,lat:a.lat+(b.lat-a.lat)*u,accuracy:4},left>length-.5)
  if(!left)clearInterval(simulation)
 }
 simulation=setInterval(tick,500);tick()
}
$('follow').onclick=async()=>{
 const id=version,zoom=navigationZoom(),p=await locate(true)
 if(!p||id!==version||active)return
 if(dist(p,line[0])>50){origin=null;planner();msg('当前位置与起点较远，正在改用当前位置');await plan();if(!line.length)return}
 startNavigation(false,zoom);pos(realPosition||p,true)
}
async function boot(){
 const endStartup=startModelActivity(0)
 const loading=$('modelLoading'),bar=loading.querySelector('progress')
 const slow=setTimeout(()=>{
  finish()
  msg('模型加载较慢，可先使用二维地图',6000)
 },20000)
 function finish(){
  endStartup()
  clearTimeout(slow)
  loading.classList.add('done')
  setTimeout(()=>loading.remove(),300)
 }
 try{
  places=(await (await fetch('/places.json')).json()).map(wgs)
  scene=await create(places,pick,drop,yaw=>{
   if(!active||!routeUp&&!returningNorth)return
   if(returningNorth&&Math.abs(yaw)<.0001){returningNorth=false;rotateMap(0)}
   else rotateMap(yaw)
  },(count,total)=>{
   bar.max=total;bar.value=count
   if(count===total)finish()
  })
  if(current){
   if(active)recenter()
   else scene.position(current,selected||line.length?0:2)
  }
 }catch(e){finish();console.error(e);setMapSize(true);msg('三维加载失败，仍可使用二维地图')}
}
boot()
prepareVector().catch(()=>{})

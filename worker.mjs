import ring from './public/boundary.json' with {type:'json'}
const xs=ring.map(p=>p[0]),ys=ring.map(p=>p[1])
const polygon=[Math.min(...xs),Math.max(...ys)].join(',')+'|'+[Math.max(...xs),Math.min(...ys)].join(',')
function inside([x,y]){
 let hit=false,[a,b]=ring.at(-1)
 for(const [c,d] of ring){
  const cross=(x-a)*(d-b)-(y-b)*(c-a)
  if(Math.abs(cross)<1e-15&&Math.min(a,c)<=x&&x<=Math.max(a,c)&&Math.min(b,d)<=y&&y<=Math.max(b,d))return true
  if((b>y)!==(d>y)&&(cross<0)===(d>b))hit=!hit
  a=c;b=d
 }
 return hit
}
function point(value){
 const parts=(value||'').split(',').map(Number)
 if(parts.length!==2||!inside(parts))return null
 return parts.map(n=>n.toFixed(6)).join(',')
}
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}})
const error=(message,status)=>json({error:message},status)
async function upstream(url){
 const controller=new AbortController()
 const timer=setTimeout(()=>controller.abort(),9000)
 try{return await fetch(url,{signal:controller.signal,redirect:'manual'})}
 finally{clearTimeout(timer)}
}
async function api(url,env){
 const q=url.searchParams
 let endpoint,params
 if(url.pathname==='/api/search'){
  const keywords=q.get('q')?.trim().slice(0,40)
  if(!keywords)return json([])
  endpoint='v5/place/polygon'
  params={keywords,polygon,page_size:25}
 }else if(url.pathname==='/api/walk'){
  const origin=point(q.get('from')),destination=point(q.get('to'))
  if(!origin||!destination)return error('请选择校内起点和终点',400)
  endpoint='v3/direction/walking'
  params={origin,destination}
 }else return new Response(null,{status:404})
 if(!env.AMAP_SERVICE_KEY)return error('未配置高德服务',503)
 const response=await upstream('https://restapi.amap.com/'+endpoint+'?'+new URLSearchParams({...params,key:env.AMAP_SERVICE_KEY}))
 if(!response.ok)return error('地图请求失败 '+response.status,502)
 const data=await response.json()
 if(data.status!=='1')return error('高德服务暂不可用',502)
 if(params.origin){
  const path=data.route?.paths?.[0]
  return path?.steps?.length?json(path):error('未找到步行路线，请更换起终点',404)
 }
 const list=[]
 for(const item of data.pois||[]){
  if(typeof item.location!=='string'||!point(item.location)||!item.name)continue
  const [lng,lat]=item.location.split(',').map(Number)
  list.push({name:item.name,category:'高德',lng,lat})
 }
 return json(list.slice(0,12))
}
async function sdk(url,env){
 const path=url.pathname.slice('/_AMapService'.length)
 if(!env.AMAP_JS_SECRET||!env.AMAP_JS_KEY||url.searchParams.get('key')!==env.AMAP_JS_KEY||
    !/^\/(v4\/map\/styles|v3\/vectormap|v3\/log\/init|v3\/config|v3\/map|v4\/map\/hotspot|v3\/place\/detail)(\/|$)/.test(path))return new Response(null,{status:403})
 const host=path.startsWith('/v4/map/styles')?'webapi.amap.com':'restapi.amap.com'
 url.searchParams.set('jscode',env.AMAP_JS_SECRET)
 const r=await upstream('https://'+host+path+url.search)
 if(!r.ok)return new Response(null,{status:502})
 return new Response(r.body,{status:r.status,headers:{'Content-Type':r.headers.get('content-type')||'application/octet-stream','Cache-Control':'no-store'}})
}
async function asset(req,url,env,ctx){
 const path=url.pathname
 if(!/^\/(tiles\/(index(-r4)?\.json|\d+-[012]-r4\.bin|24-[12]-r3\.bin|\d+-(base|[12]-r2)\.bin)|dom\/(1[3-9]|20)\/\d+\/\d+\.webp|gaussian\/(index\.json|\d+-[0-7]-(\d+(-clean)?|mobile)\.sog))$/.test(path))return new Response(null,{status:404})
 const cache=caches.default,key=url.origin+path
 const cached=await cache.match(key)
 if(cached)return req.method==='HEAD'?new Response(null,cached):cached
 const obj=await env.MODELS.get('v2'+path)
 if(!obj)return new Response(null,{status:404})
 const headers={'Content-Type':path.endsWith('.json')?'application/json':path.endsWith('.webp')?'image/webp':'application/octet-stream','ETag':obj.httpEtag,'Cache-Control':path.endsWith('.json')?'public,max-age=60':'public,max-age=86400'}
 if(req.method==='HEAD')return new Response(null,{headers})
 const response=new Response(obj.body,{headers})
 ctx.waitUntil(cache.put(key,response.clone()))
 return response
}
export default {
 async fetch(req,env,ctx){
  const url=new URL(req.url),path=url.pathname
  if(url.protocol==='http:'&&url.hostname==='metacdut.com'){url.protocol='https:';return Response.redirect(url.href,308)}
  if(!['GET','HEAD'].includes(req.method))return new Response(null,{status:405})
  try{
   if(path.startsWith('/tiles/')||path.startsWith('/dom/')||path.startsWith('/gaussian/'))return await asset(req,url,env,ctx)
   const isMapApi=path.startsWith('/api/')||path==='/amap-web.json'||path.startsWith('/_AMapService/')
   if(isMapApi&&req.headers.get('Sec-Fetch-Site')==='cross-site')return new Response(null,{status:403})
   if(path==='/amap-web.json')return env.AMAP_JS_KEY&&env.AMAP_JS_SECRET?json({key:env.AMAP_JS_KEY,proxy:true}):error('未配置地图服务',503)
   if(path.startsWith('/_AMapService/'))return await sdk(url,env)
   if(path.startsWith('/api/'))return await api(url,env)
   return env.ASSETS.fetch(req)
  }catch{return error('服务连接失败，请稍后重试',502)}
 }
}

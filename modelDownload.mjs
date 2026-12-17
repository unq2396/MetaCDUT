let pending=0,timer,frame,paths,original

// Project the top face and three visible vertical edges of a turning cube.
function spin(){
 const start=performance.now()
 function draw(now){
  const phase=(now-start)*Math.PI*2/1100
  const a=((phase-.65*Math.sin(phase)+Math.PI)%(2*Math.PI)-Math.PI)/4
  const x=9*Math.sin(a),z=9*Math.cos(a),u=5*Math.sin(a),v=5*Math.cos(a)
  const d='M'+[12+x,7-v]+'L'+[12+z,7+u]+'v10L'+[12-x,17+v]+' '+[12-z,17-u]+'v-10Z'+
          'M'+[12-z,7-u]+'L'+[12-x,7+v]+' '+[12+z,7+u]+'M'+[12-x,7+v]+'v10'
  for(const path of paths)path.setAttribute('d',d)
  frame=requestAnimationFrame(draw)
 }
 frame=requestAnimationFrame(draw)
}

function begin(delay){
 if(typeof document==='undefined'||matchMedia('(prefers-reduced-motion: reduce)').matches)return
 paths=document.querySelectorAll('#model svg path')
 if(!paths.length)return
 original=Array.from(paths,p=>p.getAttribute('d'))
 timer=setTimeout(spin,delay)
}

function stop(){
 if(!paths?.length)return
 clearTimeout(timer)
 cancelAnimationFrame(frame)
 paths.forEach((p,i)=>p.setAttribute('d',original[i]))
 paths=null
}

export function startModelActivity(delay=100){
 if(++pending===1)begin(delay)
 let active=true
 return ()=>{
  if(!active)return
  active=false
  if(--pending===0)stop()
 }
}

export async function trackModel(request){
 const finish=startModelActivity()
 try{return await request}
 finally{finish()}
}

export function modelFile(url,options,read=res=>res.arrayBuffer()){
 return trackModel(fetch(url,options).then(async res=>{
  // Retry a transient edge miss once during a mesh rollout.
  if(res.status===404&&url.startsWith('/tiles/')){
   const retry=url+(url.includes('?')?'&':'?')+'retry=1'
   res=await fetch(retry,{...options,cache:'reload'})
  }
  if(!res.ok||res.headers.get('content-type')?.includes('text/html'))throw Error('Missing model file '+url)
  return read(res)
 }))
}

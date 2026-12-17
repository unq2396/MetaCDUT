const options={enableHighAccuracy:true,maximumAge:0,timeout:15000}

// A watch ID is not proof of a live stream. Some mobile browsers stop sending
// callbacks without reporting an error, particularly after a screen lock.
export function locationStream({geo,update,report,navigating,now=Date.now}){
 let watch,generation=0,last=-Infinity,next=0,enabled=false,paused=false,pending,interrupted=false
 function clear(){
  generation++
  if(watch!=null)geo.clearWatch(watch)
  watch=null
 }
 function fail(e){
  if(e.code===1){
   enabled=false
   last=-Infinity
   clear()
  }else if(!interrupted){
   next=now()+3000
  }
  if(!interrupted||e.code===1)report(e)
  interrupted=true
 }
 function accept(fix,manual){
  const t=fix.timestamp??now()
  if(!Number.isFinite(t)||now()-t>15000||t<last)return false
  if(t===last&&!manual)return false
  if(!update(fix,manual))return false
  last=t
  next=0
  interrupted=false
  return true
 }
 function subscribe(){
  clear()
  if(!enabled||paused)return
  const token=generation
  try{
   watch=geo.watchPosition(fix=>{
    if(token===generation)accept(fix,false)
   },e=>{if(token===generation)fail(e)},options)
  }catch(e){fail(e)}
 }
 function request(manual=true){
  if(pending)return pending
  const token=generation
  const previous=last
  // Some handsets suspend even the browser's own timeout while backgrounded.
  let deadline
  const attempt=new Promise((resolve,reject)=>{
   deadline=setTimeout(()=>reject({code:3}),options.timeout+1000)
   geo.getCurrentPosition(resolve,reject,options)
  })
   .then(fix=>{
    if(token!==generation)return false
    if(!accept(fix,manual)){
     // A newer watch callback can win the race with this one-shot request.
     if(fix.timestamp<last&&fresh())return true
     if(now()-fix.timestamp>15000)fail({code:3})
     return false
    }
    enabled=true
    if(manual||watch==null)subscribe()
    return true
   },e=>{
    if(token!==generation)return false
    if(e.code!==1&&last>previous&&fresh())return true
    fail(e)
    return false
   }).finally(()=>{clearTimeout(deadline);if(pending===attempt)pending=null})
  pending=attempt
  return attempt
 }
 function fresh(){return enabled&&!interrupted&&now()-last<8000}
 function tick(){
  if(!enabled||paused||pending||now()<next)return
  const timeout=navigating()?8000:30000
  if(!interrupted&&now()-last<timeout)return
  next=now()+timeout
  subscribe()
  if(enabled)request(false)
 }
 function pause(){
  if(paused)return
  paused=true
  if(enabled){clear();pending=null}
 }
 function resume(){
  if(!paused)return
  paused=false
  if(enabled){next=now()+8000;subscribe();request(false)}
 }
 return {request,fresh,tick,pause,resume}
}

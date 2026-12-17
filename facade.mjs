// Pack only steep triangles, using their longest edge as the horizontal axis.
// The offline baker and browser must traverse exactly the same decoded indices.
export const width=2048
export function layout(pos,idx,start,visit){
 const patches=[];let x=0,y=start,row=0
 const length=(a,b)=>(pos[a]-pos[b])**2+(pos[a+1]-pos[b+1])**2+(pos[a+2]-pos[b+2])**2
 for(let i=0;i<idx.length;i+=3){
  let a=idx[i]*3,b=idx[i+1]*3,c=idx[i+2]*3,k=0
  const ab=length(a,b),bc=length(b,c),ca=length(c,a)
  if(bc>ab&&bc>=ca){[a,b,c]=[b,c,a];k=1}
  else if(ca>ab&&ca>bc){[a,b,c]=[c,a,b];k=2}
  const base=Math.sqrt(Math.max(ab,bc,ca))
  if(base<1)continue
  const along=(length(a,c)+base*base-length(b,c))/(2*base)
  const height=Math.sqrt(Math.max(0,length(a,c)-along*along))
  const area=base*height
  const top=Math.abs((pos[b]-pos[a])*(pos[c+2]-pos[a+2])-(pos[b+2]-pos[a+2])*(pos[c]-pos[a]))
  if(area<8||top>area*.68)continue
  const w=Math.min(128,Math.ceil(base)+1),h=Math.min(128,Math.ceil(height)+1)
  patches.push({i,k,w,h,f:along/base})
 }
 for(const {i,k,w,h,f} of patches.sort((a,b)=>b.h-a.h)){
  if(x+w>width){x=0;y+=row;row=0}
  visit?.(i,k,x,y,w,h,f)
  x+=w;row=Math.max(row,h)
 }
 return y+row
}

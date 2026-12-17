// Run node tools/bake-facade.mjs from the repository root after updating local tiles.
import {MeshoptDecoder as dec} from 'meshoptimizer'
import fs from 'node:fs'
import {layout,width} from '../facade.mjs'
import sharp from 'sharp'
import * as T from 'three'
import {MeshBVH} from 'three-mesh-bvh'

await dec.ready
const tiles=JSON.parse(fs.readFileSync('public/tiles/index.json'))
function decode(t,data,base){
 const n=data.readUInt32LE(0),m=data.readUInt32LE(4),v=data.readUInt32LE(8)
 const stride=base?4:6,start=base?12:20,end=base?data.length:start+v+data.readUInt32LE(12)
 const q=new Uint16Array(n*stride),idx=new Uint32Array(m),pos=new Float32Array(n*3)
 dec.decodeVertexBuffer(new Uint8Array(q.buffer),n,stride*2,data.subarray(start,start+v))
 dec.decodeIndexBuffer(new Uint8Array(idx.buffer),m,4,data.subarray(start+v,end))
 for(let i=0;i<n;i++)for(let j=0;j<3;j++){
  const [lo,hi]=t.bounds[j]
  pos[i*3+j]=lo+q[i*stride+j]*(hi-lo)/65535
 }
 return {pos,idx,q,end}
}
let y=0,count=0,total=0
for(const [id,t] of tiles.entries()){
 if(t.id!==id)throw Error('Expected sequential campus tile IDs')
 const {pos,idx}=decode(t,fs.readFileSync('public/tiles/'+t.id+'-base.bin'),true)
 t.start=y
 y=layout(pos,idx,y,(i,k,x,y,w,h)=>{count++;total+=w*h})
 t.pos=pos;t.idx=idx
}
console.log(y,count,total,width*y)

// Sample the nearest corrected LOD1 triangle using its own JPEG and UVs.
async function surface(t){
 const data=fs.readFileSync('public/tiles/'+t.id+'-1-r'+(t.id===24?3:2)+'.bin')
 const positions=[],indices=[],us=[],vs=[],maps=[]
 let offset=0
 while(offset<data.length){
  const part=data.subarray(offset),{pos,idx,q,end}=decode(t,part,false)
  const stop=end+part.readUInt32LE(16)
  const img=await sharp(part.subarray(end,stop)).removeAlpha().raw().toBuffer({resolveWithObject:true})
  offset+=stop
  for(const id of idx)indices.push(id+positions.length/3)
  for(const p of pos)positions.push(p)
  for(let i=0;i<q.length;i+=6){
   us.push(q[i+3]/65535);vs.push(q[i+4]/65535);maps.push(img)
  }
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
 g.setIndex(indices)
 const tree=new MeshBVH(g),ids=g.index.array
 const hit={},weights=new T.Vector3(),tri=new T.Triangle()
 return (point,pixels,dst)=>{
  tree.closestPointToPoint(point,hit)
  const n=hit.faceIndex*3,a=ids[n],b=ids[n+1],c=ids[n+2]
  tri.setFromAttributeAndIndices(g.attributes.position,a,b,c)
  if(!tri.getBarycoord(hit.point,weights))weights.set(1,0,0)
  const {info,data}=maps[a]
  const coord=(list,size)=>Math.min(size-1,Math.max(0,Math.floor(size*(list[a]*weights.x+list[b]*weights.y+list[c]*weights.z))))
  const src=3*(coord(vs,info.height)*info.width+coord(us,info.width))
  for(let j=0;j<3;j++)pixels[dst+j]=data[src+j]
 }
}
const pixels=Buffer.alloc(width*y*3,120)
for(const t of tiles){
 const sample=await surface(t)
 const point=new T.Vector3(),a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3()
 layout(t.pos,t.idx,t.start,(i,k,x,y,w,h,f)=>{
  a.fromArray(t.pos,t.idx[i+k]*3)
  b.fromArray(t.pos,t.idx[i+(k+1)%3]*3).sub(a)
  c.fromArray(t.pos,t.idx[i+(k+2)%3]*3).sub(a)
  for(let v=0;v<h;v++){
   const z=v/(h-1)
   for(let u=0;u<w;u++){
    const s=Math.max(0,Math.min(1-z,u/(w-1)-f*z))
    point.copy(a).addScaledVector(b,s).addScaledVector(c,z)
    sample(point,pixels,3*((y+v)*width+x+u))
   }
  }
 })
 if(t.id%10===0)console.log(t.id)
}
await sharp(pixels,{raw:{width,height:y,channels:3}}).webp({quality:74}).toFile('public/facades.webp')
fs.writeFileSync('facade-offsets.json',JSON.stringify(Object.fromEntries(tiles.map(t=>[t.id,t.start])))+'\n')

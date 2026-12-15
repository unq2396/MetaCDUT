export const grid={x0:-1600,z0:-600,width:1000,height:800,step:2,base:460}

// Use the highest surface across all LODs, independently of tile streaming.
export async function loadSurface(){
 const {x0,z0,width,height,step,base}=grid
 const gap=3
 try{
  const response=await fetch('/clearance.bin')
  const data=new Uint8Array(await response.arrayBuffer())
  if(!response.ok||data.length!==width*height)throw Error('Invalid clearance grid')
  return (x,z)=>{
   const col=Math.floor((x-x0)/step),row=Math.floor((z-z0)/step)
   const cell=col>=0&&row>=0&&col<width&&row<height?data[row*width+col]:0
   // Empty cells and the margins beyond the scanned campus have no reliable terrain.
   return (cell?Math.max(478,base+cell):500)+gap
  }
 }catch(error){
  console.warn('高度图加载失败，使用全校最高点限位',error)
  return ()=>560
 }
}

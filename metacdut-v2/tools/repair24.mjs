import fs from 'node:fs'
import {createHash} from 'node:crypto'
import sharp from 'sharp'

// The original tile 24 GLB has MipTile_28's texture_0 in material slot 0.
// Keep both source files and all existing browser tiles immutable.
const source=fs.readFileSync(process.argv[2])
const sha=data=>createHash('sha256').update(data).digest('hex')
if(sha(source)!=='43dac6a99284e4f7e2b224f52cf03a95f9140f5d0ca50b82b780355800148626')throw Error('Expected MipTile_24/texture_0.jpg')
for(const [level,width,quality,digest] of [
 [1,768,78,'5c9f99a4af0b177f0579fe03b05ee5b837a1d437f3094f358ee2d39c0c9c5f21'],
 [2,1536,81,'b5fd4b7add9795c4fc402daacf4fcf694871ad4305b985d0ac054e7c4d8837c6']
]){
 const file=rev=>new URL('../public/tiles/24-'+level+'-r'+rev+'.bin',import.meta.url)
 const old=fs.readFileSync(file(2))
 if(sha(old)!==digest)throw Error('Unexpected tile format or source version')
 const offset=20+old.readUInt32LE(8)+old.readUInt32LE(12)
 const end=offset+old.readUInt32LE(16)
 const img=await sharp(source).resize(width,width,{fit:'inside',withoutEnlargement:true,fastShrinkOnLoad:true}).jpeg({quality}).toBuffer()
 const length=Buffer.alloc(4)
 length.writeUInt32LE(img.length)
 const result=Buffer.concat([old.subarray(0,16),length,old.subarray(20,offset),img,old.subarray(end)])
 if(!fs.existsSync(file(3)))fs.writeFileSync(file(3),result,{flag:'wx'})
 if(!fs.readFileSync(file(3)).equals(result))throw Error('Unexpected existing output')
 console.log(level,result.length,sha(result))
}

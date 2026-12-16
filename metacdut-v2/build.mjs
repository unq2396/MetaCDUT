import {build} from 'esbuild'
import {cpSync,readFileSync,writeFileSync,mkdirSync,renameSync,existsSync,rmSync} from 'node:fs'
import {resolve} from 'node:path'

// Only allow-listed files enter the Pages artifact.
const out='dist-next'
mkdirSync(out)
for(const file of ['boundary.json','places.json','geo.js','ground.bin','clearance.bin','overview.json','overview.webp','facades.webp','style.css','fonts']){
 cpSync('public/'+file,out+'/'+file,{recursive:true})
}
for(const file of ['index.html','theme.css','manifest.webmanifest']){
 writeFileSync(out+'/'+file,readFileSync('public/cyber/'+file,'utf8').replaceAll('/cyber/','/'))
}
writeFileSync(out+'/_headers','/*\n  Permissions-Policy: geolocation=(self)\n  Referrer-Policy: strict-origin-when-cross-origin\n  X-Content-Type-Options: nosniff\n')
writeFileSync(out+'/404.html','<!doctype html><title>404</title>404')
writeFileSync(out+'/_routes.json',JSON.stringify({version:1,include:['/','/tiles/*','/dom/*','/api/*','/amap-web.json','/_AMapService/*'],exclude:[]}))
await build({entryPoints:['app.js'],bundle:true,minify:true,outfile:out+'/bundle.js',loader:{'.png':'file'}})
await build({entryPoints:['worker.mjs'],bundle:true,format:'esm',outfile:out+'/_worker.js'})
if(existsSync('dist')){
 if(!existsSync('dist/_routes.json'))throw Error('Unexpected dist folder')
 rmSync(resolve('dist'),{recursive:true})
}
renameSync(out,'dist')

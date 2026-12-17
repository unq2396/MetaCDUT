import {build} from 'esbuild'
import {pathToFileURL} from 'node:url'

export function frontend(outdir){
 return build({entryPoints:{bundle:'app.js'},bundle:true,format:'esm',splitting:true,
  chunkNames:'chunks/[name]-[hash]',minify:true,outdir,loader:{'.png':'file'}})
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await frontend('public')

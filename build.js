import { readFileSync, writeFileSync, mkdirSync,readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import http from 'node:http'
import { extname } from 'node:path'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
mkdirSync('dist',{recursive:true})
const files=readdirSync('src').sort()
const hash=createHash('sha256')
for (const name of files) {
  const body=readFileSync('src/'+name)
  hash.update(name).update(body)
  writeFileSync('dist/'+name,body)
}
const sw=readFileSync('worker.template','utf8')
const version=hash.update(sw).digest('hex').slice(0,14)
writeFileSync('dist/sw.js',sw.replace('__VERSION__',version).replace('__FILES__',JSON.stringify(files)))
console.log(version, files.length,'assets + sw.js in dist/')
if(process.argv.includes('--serve')){
  const mime={'.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json','.svg':'image/svg+xml'}
  http.createServer((req,res)=>{
    const name=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html'
    if (![...files,'sw.js'].includes(name)) return res.writeHead(404).end()
    res.writeHead(200,{'Content-Type':mime[extname(name)],'Cache-Control':'no-cache'})
    res.end(readFileSync('dist/'+name))
  }).listen(Number(process.env.PORT||4173),'127.0.0.1',function(){console.log('http://127.0.0.1:'+this.address().port)})
}

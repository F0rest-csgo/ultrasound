// Optional regeneration of the bundled PNG icons with Node built-ins.
import {deflateSync,crc32} from 'node:zlib'
import {writeFileSync} from 'node:fs'
function u32(n){const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
function chunk(id,body){
  const content=Buffer.concat([Buffer.from(id),body])
  return Buffer.concat([u32(body.length),content,u32(crc32(content))])
}
for(const n of [192,512]){
  const buf=Buffer.alloc(n*(n*3+1))
  let ptr=0
  for(let y=0;y<n;y++){
    ptr++
    for(let x=0;x<n;x++){
      let a=0
      for(let i=0;i<4;i++)for(let j=0;j<4;j++){
        const u=(x+i/4)/n-.5,v=Math.abs((y+j/4)/n-.5)
        if([.058,.163,.27,.166,.073].some((h,k)=>Math.hypot(u-(k-2)*.127,Math.max(0,v-h+.04))<=.04))a+=1/16
      }
      for(const c of [255-y/n*13,124-y/n*36,65-y/n*31])buf[ptr++]=Math.round(c*(1-a)+255*a)
    }
  }
  writeFileSync('src/icon-'+n+'.png',Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.concat([u32(n),u32(n),Buffer.from([8,2,0,0,0])])),chunk('IDAT',deflateSync(buf)),chunk('IEND',Buffer.alloc(0))]))
}

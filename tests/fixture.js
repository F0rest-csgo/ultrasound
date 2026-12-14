import {writeFileSync} from 'node:fs'
import {Synth} from '../src/synth.js'
import {frame,defaults,STEP} from '../src/modem.js'
import {fragments} from '../src/protocol.js'
export function fixture(path){
const rate=48000
const packet=fragments({from:987654321,to:0,id:77001,text:'声波收到了 🐬 Test 123'})[0]
const seq=frame(packet).map(v=>defaults.base+v*STEP)
const a=new Float32Array(rate*6)
new Synth(rate,{freqs:seq,size:576,gain:.12}).render(a.subarray(rate*2))
const buf=Buffer.alloc(a.length*2+44)
buf.write('RIFF',0);buf.writeUInt32LE(buf.length-8,4);buf.write('WAVEfmt ',8)
buf.writeUInt32LE(16,16);buf.writeUInt16LE(1,20);buf.writeUInt16LE(1,22)
buf.writeUInt32LE(rate,24);buf.writeUInt32LE(rate*2,28);buf.writeUInt16LE(2,32);buf.writeUInt16LE(16,34)
buf.write('data',36);buf.writeUInt32LE(buf.length-44,40)
for(let i=0;i<a.length;i++)buf.writeInt16LE(Math.round(a[i]*32767),44+i*2)
writeFileSync(path,buf)
}

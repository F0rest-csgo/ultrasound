import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Receiver,frame,defaults,samples,crc,encode,decode,validate,ACK,CHAT,STEP,HEADER,SYNC,symbols} from '../src/modem.js'
import {Synth} from '../src/synth.js'
import {Assembly,fragments,Network} from '../src/protocol.js'
import {Statistics,probe,Sweep,recommendation} from '../src/lab-core.js'

const msg={from:0xfabcdeff,to:47,id:42,text:'你好，声屿！🌏 日本語 Hello 🕊️'.repeat(3)}
const ack={from:47,to:msg.from,type:ACK,id:42}
function link(packet,{rate=48000,ms=12,base=defaults.base,offset=79,noise=.002,corrupt=[],drift=0,erase=-1}={}){
  const cfg={...defaults,ms,base},size=samples(rate,ms)
  const seq=frame(packet)
  for(const i of corrupt)seq[SYNC.length+symbols(HEADER)+i]^=7
  const audio=new Float32Array(size*seq.length)
  const synth=new Synth(rate,{freqs:seq.map(t=>base+STEP*t),size,gain:.08})
  for(let i=0;i<audio.length;i+=128)synth.render(audio.subarray(i,i+128))
  if(erase>=0)seq.forEach((t,i)=>{if(t===erase)audio.fill(0,i*size,(i+1)*size)})
  assert.equal(Math.abs(audio[0]),0);assert.equal(Math.abs(audio.at(-1)),0)
  let seed=123
  const input=Float32Array.from({length:audio.length+offset+size*2},(_,i)=>{
    seed=(seed*16807)%2147483647
    const at=(i-offset)*(1+drift),j=Math.floor(at),t=at-j
    return (audio[j]||0)*(1-t)+(audio[j+1]||0)*t+(seed/2147483647-.5)*noise
  })
  const events=[],rx=new Receiver(rate,cfg,e=>{if(e.kind!=='level')events.push(e)})
  for(let i=0;i<input.length;i+=512)rx.feed(input.subarray(i,i+512))
  return events.at(-1)
}
test('CRC-16 CCITT-FALSE reference',()=>assert.equal(crc(new TextEncoder().encode('123456789')),0x29b1))
test('all single-tone substitutions in a Hamming group',()=>{
  const x=Uint8Array.from([0xfa,0x89,0x12])
  for(let i=0;i<14;i++)for(let k=1;k<=7;k++){
    const code=encode(x);code[i]^=k
    assert.deepEqual(decode(code,3).data,x)
  }
})
test('44.1/48 kHz, all symbol periods, independent stream offsets, weak noise and clock error',()=>{
  const packet=fragments(msg)[0]
  for(const rate of [44100,48000])for(const ms of [8,12,16,20,24,32,40]){
    const out=link(packet,{rate,ms,offset:rate%71+ms*19,drift:0.00005})
    assert.equal(out.ok,true,JSON.stringify({rate,ms,out}))
    assert.deepEqual(out.packet.body,packet.body)
    assert.equal(out.packet.from,msg.from)
  }
})
test('preamble calibration recovers one completely filtered carrier',()=>{
  for(const offset of [1,36,72,105,137]){
    const out=link(fragments(msg)[0],{offset,erase:7})
    assert.equal(out.ok,true)
  }
})
test('header-only ACK, custom lower carrier and guard band',()=>{
  for(const offset of [0,1,70,128,270,432,801]){
    const out=link(ack,{base:16500,offset})
    assert.ok(out.ok);assert.equal(out.packet.type,ACK);assert.equal(out.packet.to,msg.from)
  }
  assert.throws(()=>validate({...defaults,base:21000},44100))
})
test('payload correction and corrupted payload rejection',()=>{
  const packet=fragments(msg)[0]
  const fixed=link(packet,{corrupt:[3]})
  assert.ok(fixed.ok);assert.equal(fixed.corrected,3)
  assert.equal(link(packet,{corrupt:[3,4]}).ok,false)
})
test('fragmented multilingual text, duplicate parts, arbitrary order',()=>{
  const parts=fragments(msg).reverse(),join=new Assembly()
  assert.equal(join.accept(parts[0]),null)
  let text
  for(const p of parts)text=join.accept(link(p).packet)
  assert.equal(text,msg.text)
})
test('pre-correction coded BER, CRC failures, missing frames and deduplication',()=>{
  const stats=new Statistics()
  for(const i of [0,0,1,2])stats.add(link(probe(7,9,i),{corrupt:i===1?[4]:i===2?[2,4]:[]}))
  assert.equal(stats.errors,9);assert.equal(stats.good.size,2);assert.equal(stats.loss,.6)
})
test('prefer 19 kHz on fresh installs and when both bands are usable',()=>{
  assert.equal(defaults.base,19000)
  assert.equal(recommendation(0xfff<<12),19000)
  assert.equal(link(fragments(msg)[0],{base:20000}).ok,true)
})
test('recommend only 8 adjacent usable frequencies',()=>{
  const s=new Sweep(),data=new Float32Array(2048).fill(-111)
  for(let i=0;i<10;i++)s.add(data,48000,true)
  for(let f=20000;f<=21750;f+=250)data[Math.round(f*4096/48000)]=-60
  s.add(data,48000,false);s.add(data,48000,false)
  const {mask}=s.result()
  assert.equal(recommendation(mask),20000)
  assert.equal(recommendation(mask&0x007fffff),null)
  assert.equal(recommendation(255),16000)
})
test('broadband noise alone cannot qualify a sweep',()=>{
  const s=new Sweep(),data=new Float32Array(2048).fill(-110)
  for(let i=0;i<10;i++)s.add(data,48000,true)
  data.fill(-50);s.add(data,48000,false);s.add(data,48000,false)
  assert.equal(s.result().mask,0)
})
function device(id){
  const sent=[],received=[],saved=new Set()
  const radio={live:true,cfg:defaults,transmit:async p=>sent.push(p)}
  const net=new Network(radio,{id,name:'手机'+id},{peer:()=>{},message:m=>{received.push(m);saved.add(m.id)},has:k=>saved.has(+k.split('/')[1]),status:(m,s)=>m.status=s,error:e=>{throw e}})
  clearInterval(net.timer)
  return {net,radio,sent,received}
}
test('three devices, busy channel, broadcast, ack suppression and duplicate retry',async()=>{
  const a=device(1),b=device(2),c=device(3)
  const m={from:1,id:2,to:0,text:'嗨'}
  a.net.send(m)
  const item=a.net.queue[0];item.due=0;a.radio.busy=true;await a.net.pump()
  assert.equal(a.sent.length,0)
  item.due=0;a.radio.busy=false;await a.net.pump()
  for(const d of [b,c])await d.net.receive(a.sent[0])
  b.net.responses[0].due=0;await b.net.pump()
  await c.net.receive(b.sent[0]);assert.equal(c.net.responses.length,0)
  await a.net.receive(b.sent[0]);assert.equal(a.net.queue.length,0)
  await b.net.receive(a.sent[0]);assert.equal(b.received.length,1);assert.equal(c.received.length,1)
})
test('private addressing, wrong sender ACK ignored, timeout retry limit',async()=>{
  const a=device(1),b=device(2),c=device(3)
  const m={from:1,id:2,to:2,text:'👋'}
  a.net.send(m)
  const item=a.net.queue[0]
  item.due=0;await a.net.pump()
  await b.net.receive(a.sent[0]);await c.net.receive(a.sent[0])
  assert.equal(c.received.length,0);assert.equal(b.received.length,1)
  await a.net.receive({...b.net.responses[0].packet,from:3})
  for(let i=0;i<5;i++){item.due=0;await a.net.pump()}
  assert.equal(a.sent.length,3);assert.match(m.status,/未确认/)
})

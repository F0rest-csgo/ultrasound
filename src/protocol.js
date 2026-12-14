import {ACK,HELLO,HERE,CHAT,MAX,duration} from './modem.js'
import {random} from './db.js'
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true})
const now=()=>performance.now()
const jitter=n=>Math.random()*n
export const key=p=>p.from+'/'+p.id
export const short=id=>id.toString(16).padStart(8,'0').slice(-4).toUpperCase()
export function fragments(msg){
  const data=encoder.encode(msg.text)
  const total=Math.ceil(data.length/MAX)
  if(total<1||total>64)throw Error('消息长度需在 1 至 '+MAX*64+' 字节之间')
  return Array.from({length:total},(_,index)=>({
    type:CHAT,from:msg.from,to:msg.to,id:msg.id,index,total,body:data.slice(index*MAX,(index+1)*MAX)
  }))
}
export class Assembly{
  constructor(){this.open=new Map()}
  accept(p){
    const k=key(p)
    for(const [id,entry] of this.open)if(now()-entry.start>1800000)this.open.delete(id)
    if(!this.open.has(k)){
      if(this.open.size>=128)this.open.delete(this.open.keys().next().value)
      this.open.set(k,{total:p.total,to:p.to,start:now(),parts:new Map()})
    }
    const a=this.open.get(k)
    if(a.total!==p.total||a.to!==p.to)return false
    a.parts.set(p.index,p.body)
    if(a.parts.size<a.total)return null
    const bytes=[]
    for(let i=0;i<a.total;i++)bytes.push(...a.parts.get(i))
    this.open.delete(k)
    try{return decoder.decode(new Uint8Array(bytes))||false}catch{return false}
  }
}
// Priority responses can interrupt the wait for an outgoing acknowledgement.
export class Network{
  constructor(radio,user,handlers){
    this.radio=radio;this.me=user;this.handlers=handlers
    this.parts=new Assembly();this.queue=[];this.responses=[]
    this.timer=setInterval(()=>this.pump(),45)
  }
  get ackTime(){return duration(0,this.radio.cfg.ms)+180}
  close(){
    this.closed=true;clearInterval(this.timer)
    for(const item of this.queue)if(item.msg)this.handlers.status(item.msg,'中断 · 可重发')
    this.queue=[];this.responses=[]
  }
  discover(){
    if(this.queue.some(x=>!x.msg))return
    this.queue.push({packets:[this.presence(HELLO,0)],tries:0,due:now()+jitter(1200)})
  }
  presence(type,to){return {type,from:this.me.id,to,id:random(),body:encoder.encode(this.me.name)}}
  send(msg){
    this.queue.push({msg,packets:fragments(msg),tries:0,due:now()+350+jitter(600),unconfirmed:0})
  }
  respond(packet,delay,group=false){
    if(this.responses.length>=64)return
    this.responses.push({packet,group,due:now()+delay,expires:now()+30000})
  }
  async receive(p){
    if(this.closed||p.from===this.me.id)return
    if(p.type===ACK){
      // Suppress delayed replies after a peer has acknowledged this broadcast.
      this.responses=this.responses.filter(x=>!(x.group&&x.packet.id===p.id&&x.packet.to===p.to&&x.packet.index===p.index))
      const item=this.queue[0],f=item?.packets[0]
      if(item?.waiting&&f.id===p.id&&f.index===p.index&&p.to===this.me.id&&f.total===p.total&&(!f.to||f.to===p.from))this.advance(item,true)
      return
    }
    if(p.to&&p.to!==this.me.id)return
    if(p.type===HELLO||p.type===HERE){
      let name
      try{name=decoder.decode(p.body).trim()}catch{return}
      if(!name)return
      this.handlers.peer(p.from,name)
      if(p.type===HELLO)this.respond(this.presence(HERE,p.from),400+jitter(4000))
      return
    }
    if(p.type!==CHAT)return
    this.handlers.peer(p.from)
    if(!this.handlers.has(key(p))){
      const text=this.parts.accept(p)
      if(text===false)return
      if(text!==null)await this.handlers.message({from:p.from,id:p.id,to:p.to,text,time:Date.now()})
    }
    if(this.closed)return
    const ack={type:ACK,from:this.me.id,to:p.from,id:p.id,index:p.index,total:p.total}
    const slot=p.to?0:random()%3
    this.respond(ack,310+slot*(this.ackTime+260)+jitter(170),!p.to)
  }
  advance(item,confirmed){
    if(!confirmed)item.unconfirmed++
    item.packets.shift();item.tries=0;item.waiting=false;item.due=now()+380+jitter(420)
    if(item.packets.length===0){
      this.queue.shift()
      if(item.msg)this.handlers.status(item.msg,item.unconfirmed?'有分片未确认 · 可重发':item.msg.to?'对方已确认':'每片均有回执')
    }
  }
  async pump(){
    if(this.closed||this.sending||!this.radio.live)return
    const t=now(),item=this.queue[0]
    this.responses=this.responses.filter(x=>x.expires>t)
    const reply=this.responses.filter(x=>x.due<=t).sort((a,b)=>b.packet.type-a.packet.type)[0]
    const job=reply||item
    if(!job||job.due>t)return
    if(this.radio.busy){
      job.due=t+100+jitter(reply?200:600)
      return
    }
    if(!reply&&item.waiting){
      if(item.tries>=3){this.advance(item,false);return}
      item.waiting=false;item.due=t+350+jitter(900*item.tries);return
    }
    const p=reply?reply.packet:item.packets[0]
    if(reply)this.responses.splice(this.responses.indexOf(reply),1)
    else if(item.msg){
      item.tries++
      this.handlers.status(item.msg,(item.tries===1?'发送中 ':'重传中 ')+(p.index+1)+'/'+p.total)
    }
    this.sending=true
    try{
      await this.radio.transmit(p)
      if(this.closed||reply)return
      if(!item.msg)this.queue.shift()
      else{
        item.waiting=true
        item.due=now()+(p.to?1:3)*(this.ackTime+300)+950
        this.handlers.status(item.msg,'等待回执 '+(p.index+1)+'/'+p.total)
      }
    }catch(e){if(!this.closed)this.handlers.error(e)}
    finally{this.sending=false}
  }
}

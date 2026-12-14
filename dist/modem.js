// The modem works in AudioContext sample frames. Both endpoints agree on Hz and ms.
export const CHAT=1, HELLO=2, HERE=3, ACK=4, TEST=5
export const STEP=250, MAX=36, HEADER=18, SYNC=[0,7,0,7,3,2,6,1,5,0,4,7,2,5,1,6]
export const defaults={base:19000,ms:12,gain:0.12}
export const tones=base=>Array.from({length:8},(_,i)=>base+i*STEP)
export const samples=(rate,ms)=>Math.round(rate*ms/1000)
export const symbols=n=>Math.ceil(n*2/3)*7
export const duration=(len,ms)=>ms*(SYNC.length+symbols(HEADER)+(len?symbols(len+2):0))
export const ceiling=rate=>Math.min(23000,rate/2-250)
export function validate({base,ms,gain},rate){
  if(!Number.isInteger(base)||base<16000||base+7*STEP>ceiling(rate))
    throw Error('当前采样率下，起始频率需在 16000 至 '+Math.floor(ceiling(rate)-7*STEP)+' Hz 之间')
  if(![8,12,16,20,24,32,40].includes(ms)||!(gain>0&&gain<=0.35)) throw Error('请检查符号时间和音量')
}
export function crc(data){
  let r=0xffff
  for(const b of data){
    r^=b<<8
    for(let i=0;i<8;i++)r=((r<<1)^((r&0x8000)?0x1021:0))&65535
  }
  return r
}
// Hamming(7,4), data at positions 3,5,6,7. Each tone carries one
// bit from each of three codewords, so one bad tone can be corrected.
function hamming(n){
  const a=n&1,b=n>>1&1,c=n>>2&1,d=n>>3
  return (a^b^d)|((a^c^d)<<1)|(a<<2)|((b^c^d)<<3)|(b<<4)|(c<<5)|(d<<6)
}
export function encode(data){
  const out=[]
  for(let i=0;i<data.length*2;i+=3){
    const words=[0,1,2].map(k=>hamming((data[(i+k)>>1]>>(((i+k)&1)*4))&15))
    for(let j=0;j<7;j++)out.push((words[0]>>j&1)|(words[1]>>j&1)<<1|(words[2]>>j&1)<<2)
  }
  return out
}
export function decode(code,n){
  const data=new Uint8Array(n)
  let corrected=0
  for(let i=0;i<2*n;i++){
    let word=0,s=0
    for(let j=0;j<7;j++)if((code[Math.floor(i/3)*7+j]>>(i%3))&1){word|=1<<j;s^=j+1}
    if(s){word^=1<<(s-1);corrected++}
    data[i>>1]|=((word>>2&1)|((word>>4)<<1))<<((i%2)*4)
  }
  return {data,corrected}
}
export function protectedBytes(bytes){
  const out=new Uint8Array(bytes.length+2)
  out.set(bytes);new DataView(out.buffer).setUint16(bytes.length,crc(bytes))
  return out
}
function good(data){
  return crc(data.subarray(0,-2))===new DataView(data.buffer).getUint16(data.length-2)
}
export function frame({type,from,to=0,id,index=0,total=1,body=new Uint8Array()}){
  if(body.length>MAX||index>=total||total>64)throw Error('无效分片')
  const h=new Uint8Array(16),v=new DataView(h.buffer)
  h[0]=16|type; v.setUint32(1,from);v.setUint32(5,to);v.setUint32(9,id)
  h.set([index,total,body.length],13)
  return [...SYNC,...encode(protectedBytes(h)),...(body.length?encode(protectedBytes(body)):[])]
}
function parse(h){
  if(!good(h)||h[0]<17||h[0]>21||h[13]>=h[14]||h[14]>64||h[15]>MAX)return
  const v=new DataView(h.buffer)
  const p={type:h[0]&15,from:v.getUint32(1),to:v.getUint32(5),id:v.getUint32(9),index:h[13],total:h[14],length:h[15]}
  if(!p.from||!p.id||(p.type===ACK?(!p.to||p.length):!p.length))return
  return p
}
// Windowed Goertzel power, narrow to the selected eight frequencies.
export class Receiver {
  constructor(rate,cfg,emit){
    validate(cfg,rate)
    this.emit=emit; this.n=samples(rate,cfg.ms);this.ring=new Float32Array(this.n)
    this.coef=tones(cfg.base).map(f=>2*Math.cos(2*Math.PI*f/rate))
    // Ignore boundary leakage from a louder adjacent symbol even at ±1/8 timing error.
    this.win=Float32Array.from(this.ring,(_,i)=>{
      const edge=Math.min(i,this.n-i-1)/this.n
      return .5-.5*Math.cos(Math.PI*Math.min(1,Math.max(0,(edge-.125)/.15)))
    })
    this.norm=(2/this.win.reduce((a,b)=>a+b,0))**2
    this.reset()
  }
  reset(){
    this.ring.fill(0);this.pos=0;this.tick=0;this.next=this.n
    this.search()
  }
  search(){
    this.lock=false;this.history=[];this.best=null;this.header=null;this.code=[]
    this.faded=null
    this.start=this.pos;this.tick=1;this.next=this.pos+Math.round(this.n/4)
  }
  // When a steep low-pass filter erases exactly one carrier, its slots
  // become quiet. Learn that signature from repeated known sync symbols.
  calibrate(observations){
    const peaks=Array(8).fill(-150)
    for(let i=0;i<SYNC.length;i++){
      const k=SYNC[i]
      peaks[k]=Math.max(peaks[k],observations[i].db)
    }
    const order=peaks.map((db,tone)=>({db,tone})).sort((a,b)=>a.db-b.db)
    const [weak,next]=order
    if(next.db-weak.db>=13&&next.db> -94){
      this.faded={tone:weak.tone,threshold:next.db-Math.min(12,(next.db-weak.db)*.55)}
    }
  }
  feed(input){
    for(let i=0;i<input.length;i++){
      this.ring[this.pos%this.n]=input[i];this.pos++
      if(this.pos===this.next)this.read()
    }
  }
  measure(){
    let first=0,second=0,tone=0,sum=0
    const n=this.n,start=this.pos%n
    for(let k=0;k<8;k++){
      const c=this.coef[k]
      let a=0,b=0,j=start
      for(let i=0;i<n;i++){
        const x=this.ring[j]*this.win[i]+c*a-b
        b=a;a=x;if(++j===n)j=0
      }
      const power=a*a+b*b-c*a*b
      sum+=power
      if(power>first){second=first;first=power;tone=k}
      else second=Math.max(second,power)
    }
    const db=10*Math.log10(Math.max(1e-15,first*this.norm))
    return {tone,db,quality:first/(sum+1e-15),active:db> -96&&first>second*2.2}
  }
  read(){
    const m=this.measure()
    if(this.lock){
      this.emit({kind:'level',db:m.db,active:m.active})
      this.next+=this.n
      this.code.push(this.faded&&m.db<this.faded.threshold?this.faded.tone:m.tone)
      if(!this.header&&this.code.length===symbols(HEADER)){
        const decoded=decode(this.code,HEADER)
        this.header=parse(decoded.data);this.corrections=decoded.corrected;this.code=[]
        if(!this.header){this.emit({kind:'badHeader'});return this.search()}
      }
      if(this.header){
        const {length}=this.header
        const n=length?length+2:0
        if(this.code.length===symbols(n)){
          const {data,corrected}=decode(this.code,n)
          this.emit({kind:'packet',packet:{...this.header,body:data.slice(0,-2)},ok:!n||good(data),
            corrected:this.corrections+corrected,raw:this.code})
          this.search()
        }
      }
      return
    }
    this.next=this.start+Math.round(++this.tick*this.n/4)
    const hist=this.history
    hist.push(m);if(hist.length>SYNC.length*4)hist.shift()
    if(this.tick%4===0)this.emit({kind:'level',db:m.db,active:m.active})
    if(hist.length>=SYNC.length*4-3){
      let hits=0,score=0
      for(let i=0;i<SYNC.length;i++){
        const x=hist[hist.length-1-i*4]
        if(x.tone===SYNC[SYNC.length-1-i]&&x.db> -100){hits++;score+=x.quality}
      }
      if(hits>=13&&score>8&&score>(this.best?.score||0)){
        this.best={score,end:this.pos,until:this.best?.until||this.tick+3}
        this.calibrate(SYNC.map((_,i)=>hist[hist.length-1-(SYNC.length-1-i)*4]))
      }
    }
    if(this.best&&this.tick>=this.best.until){
      this.lock=true;this.next=this.best.end+this.n;this.emit({kind:'sync'})
    }
  }
}

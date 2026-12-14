import {STEP,encode,protectedBytes,TEST,defaults} from './modem.js'
export const bands=Array.from({length:29},(_,i)=>16000+i*STEP)
export function recommendation(mask){
  // Prefer the default band, followed by other ultrasonic bands, then lower bands.
  const order=[bands.indexOf(defaults.base),16,17,18,19,20,21,...Array.from({length:16},(_,i)=>15-i)]
  for(const i of order)if(((mask>>>i)&255)===255)return bands[i]
  return null
}
export function binPower(data,rate,f){
  const center=Math.round(f*2*data.length/rate)
  return Math.max(-150,...data.subarray(Math.max(0,center-2),center+3))
}
export function peakInfo(data,rate){
  const hz=rate/(2*data.length)
  let best=-150,index=0,noise=[]
  for(let i=Math.ceil(16000/hz);i<data.length&&i*hz<=23050;i++){
    if(data[i]>best){best=data[i];index=i}
    noise.push(Math.max(-150,data[i]))
  }
  noise.sort((a,b)=>a-b)
  return {frequency:index?Math.round(index*hz):0,db:best,snr:best-(noise[Math.floor(noise.length/2)]??best)}
}
export class Sweep{
  constructor(){
    this.baseline=bands.map(()=>[])
    this.high=bands.map(()=>-150);this.second=[...this.high];this.hits=bands.map(()=>0)
  }
  add(data,rate,quiet){
    bands.forEach((f,i)=>{
      if(f>rate/2-250)return
      const x=binPower(data,rate,f)
      if(quiet){this.baseline[i].push(x);return}
      if(x>=this.high[i]){this.second[i]=this.high[i];this.high[i]=x}
      else if(x>this.second[i])this.second[i]=x
      // Exclude broadband bursts: require two observations above both side bands.
      const floor=Math.max(binPower(data,rate,f-125),binPower(data,rate,f+125))
      if(x-floor>=10&&x> -95)this.hits[i]++
    })
  }
  result(){
    let mask=0
    const rows=bands.map((f,i)=>{
      const arr=this.baseline[i].sort((a,b)=>a-b)
      const snr=arr.length>=5?this.second[i]-Math.max(-115,arr[Math.floor(arr.length/2)]):null
      if(snr>=12&&this.second[i]>-95&&this.hits[i]>=2)mask|=1<<i
      return {f,snr,peak:this.second[i],pass:!!(mask&(1<<i))}
    })
    return {mask,rows}
  }
}
export const COUNT=5
export function probe(from,id,index){
  const body=Uint8Array.from({length:12},(_,i)=>(i*173+index*89+47)&255)
  return {type:TEST,id,index,from,total:COUNT,body}
}
export class Statistics{
  constructor(){this.good=new Set();this.seen=new Set();this.bits=0;this.errors=0;this.corrected=0}
  add(e){
    const p=e.packet
    if(p.type!==TEST||p.total!==COUNT||p.length!==12)return
    const k=p.from+'/'+p.id
    if(this.key&&this.key!==k)return
    this.key=k
    if(this.seen.has(p.index))return
    this.seen.add(p.index)
    const expected=probe(p.from,p.id,p.index).body
    const code=encode(protectedBytes(expected))
    for(let i=0;i<code.length;i++){
      let x=code[i]^e.raw[i]
      this.bits+=3
      while(x){this.errors+=x&1;x>>=1}
    }
    this.corrected+=e.corrected
    if(e.ok&&expected.every((b,i)=>b===p.body[i]))this.good.add(p.index)
  }
  get loss(){return 1-this.good.size/COUNT}
}

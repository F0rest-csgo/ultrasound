// Sample-clocked raised-cosine edges keep the carrier and its derivative smooth.
export class Synth {
  constructor(rate,{freqs,size,gain}){
    this.rate=rate;this.freqs=freqs;this.size=size;this.gain=Math.min(.35,gain)
    this.pos=0;this.phase=0;this.edge=Math.min(size*.13,rate*.004)
  }
  render(out){
    let i=0
    for(;i<out.length&&this.pos<this.size*this.freqs.length;i++,this.pos++){
      const p=this.pos%this.size,f=this.freqs[Math.floor(this.pos/this.size)]
      const x=Math.min(p,this.size-p-1)
      const env=x>=this.edge?1:.5-.5*Math.cos(Math.PI*x/this.edge)
      out[i]=this.gain*Math.sin(this.phase)*env
      this.phase+=2*Math.PI*f/this.rate
      if(this.phase>=2*Math.PI)this.phase-=2*Math.PI
    }
    if(i<out.length)out.fill(0,i)
    return this.pos>=this.size*this.freqs.length
  }
}

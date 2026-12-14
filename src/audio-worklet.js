import {Synth} from './synth.js'
class Link extends AudioWorkletProcessor {
  constructor(){
    super()
    this.chunk=new Float32Array(512);this.offset=0
    this.port.onmessage=({data})=>{
      if(data.stop){this.tx=null;this.tail=Math.round(.18*sampleRate);return}
      this.offset=0;this.tx=new Synth(sampleRate,data)
    }
  }
  process(inputs,outputs){
    const out=outputs[0][0],input=inputs[0]?.[0]
    if(this.tx){
      if(this.tx.render(out)){this.tx=null;this.tail=Math.round(.18*sampleRate)}
    }else if(this.tail>0){
      this.tail-=out.length
      if(this.tail<=0)this.port.postMessage('done')
    }else if(input){
      for(let i=0;i<input.length;i++){
        this.chunk[this.offset++]=input[i]
        if(this.offset===this.chunk.length){
          this.port.postMessage(this.chunk)
          this.offset=0
        }
      }
    }
    return true
  }
}
registerProcessor('sonora-link',Link)

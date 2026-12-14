import { Receiver,validate,samples,frame,ceiling,STEP } from './modem.js'

export class Radio{
  constructor(cfg,onEvent,onError){
    this.cfg=cfg;this.onEvent=onEvent;this.onError=onError
    this.busyUntil=0;this.level=-150;this.streak=0
  }
  get busy(){return !!this.tx||this.decoder?.lock||performance.now()<this.busyUntil}
  get rate(){return this.ctx?.sampleRate||48000}
  async start(){
    if(!isSecureContext)throw Error('麦克风需要 HTTPS，请用可信域名或本机 localhost')
    if(!navigator.mediaDevices?.getUserMedia||!window.AudioContext||!window.AudioWorkletNode)
      throw Error('缺少麦克风、Web Audio 或 AudioWorklet，请升级系统和浏览器')
    try{
      try{this.ctx=new AudioContext({sampleRate:48000})}catch{this.ctx=new AudioContext()}
      const ctx=this.ctx
      if(!ctx.audioWorklet)throw Error('此浏览器不支持 AudioWorklet')
      await ctx.resume()
      if(this.ctx!==ctx)return
      this.decoder=new Receiver(this.rate,this.cfg,e=>this.event(e))
      const stream=await navigator.mediaDevices.getUserMedia({audio:{
        channelCount:{ideal:1},sampleRate:{ideal:48000},autoGainControl:{ideal:false},
        echoCancellation:{ideal:false},noiseSuppression:{ideal:false}
      }})
      if(this.ctx!==ctx){stream.getTracks().forEach(t=>t.stop());return}
      this.stream=stream
      const track=stream.getAudioTracks()[0]
      this.settings=track.getSettings?.()||{}
      if(this.settings.sampleRate&&this.settings.sampleRate/2<=this.cfg.base+1750){
        this.warning='麦克风报告 '+this.settings.sampleRate+' Hz，无法覆盖当前频段。请降低起始频率或更换设备'
      }
      await ctx.audioWorklet.addModule('./audio-worklet.js')
      if(this.ctx!==ctx)return
      const node=this.node=new AudioWorkletNode(ctx,'sonora-link',{outputChannelCount:[1],channelCount:1,channelCountMode:'explicit'})
      const source=this.source=ctx.createMediaStreamSource(stream)
      const fft=this.fft=ctx.createAnalyser()
      fft.fftSize=4096;fft.smoothingTimeConstant=.25
      this.spectrum=new Float32Array(fft.frequencyBinCount)
      source.connect(fft);fft.connect(node);node.connect(ctx.destination)
      node.port.onmessage=({data})=>{
        if(this.ctx!==ctx)return
        if(data==='done'){
          this.tx?.resolve();this.tx=null
          this.busyUntil=performance.now()+60
        }else if(!this.tx)this.decoder.feed(data)
      }
      node.onprocessorerror=()=>this.fail('音频处理器中断，请重新开启')
      track.onended=()=>this.fail('麦克风已断开，请重新开启')
      track.onmute=()=>this.fail('麦克风被系统暂停，请返回前台重新开启')
      ctx.onstatechange=()=>{if(this.ctx===ctx&&ctx.state!=='running')this.fail('音频已被系统暂停，请重新开启')}
      if(ctx.state!=='running'||track.readyState!=='live')throw Error('音频未成功启动，请检查麦克风权限')
      this.live=true
    }catch(e){
      this.stop()
      const message={NotAllowedError:'请在浏览器或系统设置中允许麦克风权限',NotFoundError:'未找到麦克风',NotReadableError:'麦克风被占用或无法读取'}[e.name]
      throw Error(message||('音频启动失败 · '+e.message))
    }
  }
  event(e){
    const now=performance.now()
    if(e.kind==='level'){
      this.level=e.db
      this.streak=e.active?this.streak+1:0
      if(this.streak>=2)this.busyUntil=now+130
    }else{
      this.busyUntil=now+100
      this.onEvent(e)
    }
  }
  transmit(p){
    validate(this.cfg,this.rate)
    return this.play(frame(p).map(t=>this.cfg.base+t*STEP),this.cfg.ms)
  }
  async play(freqs,ms){
    if(!this.live||this.tx)throw Error('请先开启监听并等待发射结束')
    if(freqs.some(f=>!Number.isFinite(f)||f<16000||f>ceiling(this.rate)))throw Error('频率超出当前采样率允许范围')
    this.decoder.reset();this.level=-150;this.streak=0
    let timer
    try{
      await new Promise((resolve,reject)=>{
        this.tx={resolve,reject}
        timer=setTimeout(()=>this.fail('音频发射超时，请重新开启'),ms*freqs.length+4500)
        this.node.port.postMessage({freqs,size:samples(this.rate,ms),gain:this.cfg.gain})
      })
    }finally{clearTimeout(timer)}
  }
  cancel(){if(this.tx)this.node.port.postMessage({stop:true})}
  fail(msg){this.stop();this.onError(Error(msg))}
  stop(){
    this.live=false;this.tx?.reject(Error('监听已关闭'));this.tx=null
    if(this.node){this.node.port.close();this.node.disconnect();this.node=null}
    if(this.stream)for(const t of this.stream.getTracks()){t.onended=t.onmute=null;t.stop()}
    if(this.ctx){this.ctx.onstatechange=null;this.ctx.close().catch(()=>{});this.ctx=null}
    this.decoder=null;this.fft=null;this.level=-150
  }
}

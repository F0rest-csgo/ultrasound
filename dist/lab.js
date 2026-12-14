import {Radio} from './audio.js'
import {bands,peakInfo,recommendation,Sweep,Statistics,COUNT,probe} from './lab-core.js'
import {ceiling} from './modem.js'
import {random,save} from './db.js'
import {initialize,$,state,khz,error,guard,drawIdentity} from './common.js'

let radio,task='',generation=0,started=0,sweep,stats,mask,choice,opening=false
const wait=t=>new Promise(r=>setTimeout(r,t))
function render(){
  const live=!!radio?.live
  $('live').classList.toggle('active',live)
  $('listenText').textContent=opening?'启动中':live?'关闭监听':'开启监听'
  $('listen').disabled=opening
  $('amp').textContent=Math.round(state.cfg.gain*100)+'% 音量'
  $('phase').textContent=task||(live?'监听中':'待机')
  for(const b of document.querySelectorAll('.actions button:not(.stop),#apply'))b.disabled=!!task
  for(const b of document.querySelectorAll('.stop'))b.hidden=!task||!b.parentElement.querySelector('[data-current]')
  $('rate').textContent=live?'音频上下文 '+radio.rate+' Hz':'采样率待检测'
  if(live){
    const s=radio.settings
    $('track').textContent='麦克风 '+(s.sampleRate?s.sampleRate+' Hz':'采样率未知')+' · '+['autoGainControl','noiseSuppression','echoCancellation'].map((k,i)=>['增益','降噪','回声消除'][i]+(s[k]===undefined?'未知':s[k]?'开':'关')).join(' / ')
  }else $('track').textContent='开启监听后查看输入设备参数'
  $('freq').max=live?Math.floor(ceiling(radio.rate)/50)*50:23000
  $('max').textContent=khz($('freq').max)+' kHz'
  $('freqLabel').textContent=khz($('freq').value)+' kHz'
}
function finish(){
  generation++;task=''
  for(const b of document.querySelectorAll('[data-current]'))b.removeAttribute('data-current')
  $('collect').textContent='开始统计'
  render()
}
function stop(){
  if(task==='统计中')$('progress').textContent='统计中断，未计算丢包率'
  if(task==='测量中'||task==='扫频中')$('sweepInfo').textContent='扫频中断，请重试'
  if(task==='发包中')$('progress').textContent='发包中断'
  radio?.stop();radio=null;opening=false;finish()
}
function events(e){
  if(task==='统计中'&&e.kind==='packet'){
    stats.add(e);showStats(false)
    if(stats.seen.size===COUNT){showStats(true);finish()}
  }
}
function showStats(done){
  $('progress').textContent=(done?'统计结束':'统计中')+' · 捕获 '+stats.seen.size+'/'+COUNT+' 个有效包头 · 纠错尝试 '+stats.corrected+' 次'
  $('stats').textContent='有效包 '+stats.good.size+'/'+COUNT+'　误码率 '+(stats.bits?(stats.errors/stats.bits*100).toFixed(2)+'% ('+stats.errors+'/'+stats.bits+')':'—')+'　丢包率 '+(done?Math.round(stats.loss*100)+'%':'待结束')
}
function begin(id,label){
  if(!radio?.live)throw Error('请先点页面顶部的「开启监听」')
  if(task||radio.tx)throw Error('请等待当前测试结束')
  task=label;started=performance.now()
  $(id).dataset.current='yes'
  render()
  return ++generation
}
function transmit(id,label,fn){
  $(id).onclick=guard(async()=>{
    const token=begin(id,label)
    try{await fn(token)}finally{if(token===generation)finish()}
  })
}
function suggest(){
  const val=$('other').value.trim()
  choice=val&&!/^[01][0-9a-f]{7}$/i.test(val)?undefined:recommendation(val?mask&parseInt(val,16):mask)
  $('recommend').textContent=choice===undefined?'接收码格式有误':choice?(val?'双向推荐 ':'单向候选 ')+khz(choice)+' – '+khz(choice+1750)+' kHz':'没有连续 8 个合格频点'
  $('apply').hidden=!choice
}
function results(){
  const out=sweep.result()
  mask=out.mask
  $('mask').textContent=mask.toString(16).padStart(8,'0').toUpperCase()
  $('bars').replaceChildren();$('table').replaceChildren()
  for(const r of out.rows){
    const bar=document.createElement('span'),line=document.createElement('div')
    bar.style.height=Math.max(6,Math.min(100,(r.snr||0)*2))+'%'
    if(r.pass)bar.className='pass'
    line.textContent=khz(r.f)+' kHz　'+(r.snr===null?'未测量':r.peak.toFixed(1)+' dBFS　'+r.snr.toFixed(1)+' dB')+(r.pass?'　✓':'')
    bar.title=line.textContent;$('bars').append(bar);$('table').append(line)
  }
  $('sweepInfo').textContent='测量完成 · 需高于 −95 dBFS，比背景高至少 12 dB，并出现两次窄带峰值。请用数据包复核。'
  $('result').hidden=false;$('other').value='';suggest()
}
function plot(data,rate){
  const c=$('graph'),g=c.getContext('2d'),w=c.clientWidth,h=c.clientHeight,scale=Math.min(2,devicePixelRatio)
  if(c.width!==Math.round(w*scale)||c.height!==Math.round(h*scale)){c.width=Math.round(w*scale);c.height=Math.round(h*scale)}
  g.setTransform(scale,0,0,scale,0,0);g.clearRect(0,0,w,h)
  const X=f=>30+(w-48)*(f-16000)/7000,Y=db=>8+(h-34)*Math.min(1,Math.max(0,-db/120))
  g.fillStyle='#ffffff09';g.fillRect(X(state.cfg.base),8,X(17750)-30,h-34)
  g.strokeStyle='#ffffff20';g.fillStyle='#a5afba';g.font='10px monospace'
  g.beginPath()
  for(let i=0;i<=120;i+=30){g.moveTo(30,Y(-i));g.lineTo(w-18,Y(-i));g.fillText(-i,0,Y(-i)+4)}
  for(let i=16;i<=23;i++){const x=X(i*1000);g.moveTo(x,8);g.lineTo(x,h-26);g.fillText(i+'k',x-8,h-6)}
  g.stroke()
  if(!data)return
  g.beginPath();g.moveTo(30,h-26)
  for(let i=Math.ceil(16000*2*data.length/rate);i<data.length;i++){
    const f=i*rate/2/data.length
    if(f>23000)break
    g.lineTo(X(f),Y(data[i]))
  }
  g.strokeStyle='#ff966b';g.lineWidth=1.6;g.stroke()
  g.lineTo(w-18,h-26);g.closePath()
  const shade=g.createLinearGradient(0,0,0,h);shade.addColorStop(0,'#ff7548aa');shade.addColorStop(1,'#ff754800')
  g.fillStyle=shade;g.fill()
}
function tick(){
  const r=radio?.live?radio:null
  if(r)r.fft.getFloatFrequencyData(r.spectrum)
  plot(r?.spectrum,r?.rate)
  const info=r?peakInfo(r.spectrum,r.rate):null
  $('peak').textContent=info?.frequency?khz(info.frequency)+' kHz':'—'
  $('power').textContent=info?.frequency?info.db.toFixed(1)+' dBFS':'—'
  $('snr').textContent=info?.frequency?info.snr.toFixed(1)+' dB':'—'
  if(r&&task==='测量中'){
    const elapsed=performance.now()-started
    if(elapsed>250)sweep.add(r.spectrum,r.rate,elapsed<2000)
    $('sweepInfo').textContent=elapsed<2000?'正在测量背景，请保持安静…':'请让对端立即发送扫频 · 剩余 '+Math.ceil((22000-elapsed)/1000)+' 秒'
    if(elapsed>=22000){finish();results()}
  }
}
async function main(){
  await initialize(stop)
  $('listen').onclick=guard(async()=>{
    if(radio)return stop()
    opening=true;render()
    const r=radio=new Radio(state.cfg,events,e=>{stop();error(e)})
    try{await r.start();if(r.warning)error(r.warning)}catch(e){stop();throw e}finally{opening=false;render()}
  })
  $('freq').oninput=render
  $('record').onclick=guard(()=>{begin('record','测量中');sweep=new Sweep();$('result').hidden=true})
  $('other').oninput=suggest
  $('apply').onclick=guard(async()=>{
    if(!choice)return
    stop()
    state.cfg={...state.cfg,base:choice}
    await save('config','cfg',state.cfg);drawIdentity();render()
    $('recommend').textContent='已应用，双方请核对参数后重新监听'
  })
  $('collect').onclick=guard(()=>{
    if(task==='统计中'){showStats(true);finish();return}
    begin('collect','统计中');stats=new Statistics();showStats(false)
    $('collect').disabled=false;$('collect').textContent='结束统计'
    $('collect').parentElement.querySelector('.stop').hidden=true
  })
  transmit('tone','单频中',()=>radio.play([+$('freq').value],2000))
  transmit('sweep','扫频中',async token=>{
    $('sweepInfo').textContent='正在发送，请保持两台手机的位置不变…'
    await radio.play(bands.filter(f=>f<=ceiling(radio.rate)),400)
    if(generation===token)$('sweepInfo').textContent='发射完成，请查看对端测量结果'
  })
  transmit('sendTest','发包中',async token=>{
    const id=random()
    for(let i=0;i<COUNT;i++){
      if(token!==generation)return
      $('progress').textContent='正在发射第 '+(i+1)+' / 5 包'
      await radio.transmit(probe(state.user.id,id,i))
      if(i<COUNT-1)await wait(450)
    }
    if(token===generation)$('progress').textContent='已发出 5 包，请在对端查看统计'
  })
  for(const b of document.querySelectorAll('.stop'))b.onclick=()=>{
    radio?.cancel()
    $('sweepInfo').textContent='测试已停止'
    if(task==='发包中')$('progress').textContent='发包已停止'
    finish()
  }
  window.addEventListener('pagehide',stop)
  render();tick();setInterval(tick,70)
}
main().catch(error)

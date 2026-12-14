import {Radio} from './audio.js'
import {Network,key,short,fragments} from './protocol.js'
import {duration,MAX} from './modem.js'
import {all,save,random} from './db.js'
import {initialize,$,state,error,guard} from './common.js'
const messages=new Map(),peers=new Map(),unread=new Map(),drafts=new Map()
let room=0,radio,network,opening=false
const element=(tag,cls,text)=>{
  const el=document.createElement(tag);el.className=cls;el.textContent=text??'';return el
}
const mine=m=>m.from===state.user.id
const channel=m=>!m.to?0:mine(m)?m.to:m.from
const display=id=>peers.get(id)?.name||'设备 '+short(id)
const pending=m=>/排队|发送中|重传中|等待回执/.test(m.status)
const recent=p=>Date.now()-p.time<180000
function menu(show){
  $('sidebar').classList.toggle('open',show);$('shade').hidden=!show
}
function renderPeers(){
  const list=$('people');list.replaceChildren()
  $('public').classList.toggle('selected',!room)
  $('groupBadge').hidden=!unread.get(0);$('groupBadge').textContent=unread.get(0)||''
  const items=[...peers.values()].sort((a,b)=>b.time-a.time)
  $('count').textContent=items.filter(recent).length
  if(!items.length)list.append(element('p','placeholder','开启监听，发现附近的伙伴'))
  for(const p of items){
    const b=element('button','room'+(room===p.id?' selected':''))
    const label=element('span','peerName')
    label.append(element('b','',display(p.id)),element('small','', '#'+short(p.id)+' · '+(recent(p)?'最近听到':'历史设备')))
    b.append(element('span','portrait',Array.from(display(p.id))[0]),label)
    if(unread.get(p.id))b.append(element('span','badge',unread.get(p.id)))
    b.onclick=()=>switchRoom(p.id);list.append(b)
  }
  $('roomTitle').textContent=room?display(room):'公共聊天室'
  $('menu').classList.toggle('unread',[...unread.values()].some(Boolean))
}
function renderMessages(force=false){
  const stream=$('stream'),list=$('messages')
  const bottom=stream.scrollHeight-stream.scrollTop-stream.clientHeight<65
  const rows=[...messages.values()].filter(m=>channel(m)===room).sort((a,b)=>a.time-b.time)
  list.replaceChildren()
  $('empty').hidden=!!rows.length
  for(const m of rows){
    const me=mine(m)
    const line=element('article',me?'mine':'theirs')
    const stamp=new Date(m.time).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
    line.append(element('small','',(me?'我':display(m.from)+' · #'+short(m.from))+'　'+stamp),element('div','bubble',m.text))
    if(me){
      const retry=/可重发/.test(m.status)
      const status=element(retry?'button':'small','delivery',m.status)
      if(retry)status.onclick=guard(async()=>{
        if(!network)throw Error('请先开启监听')
        if(!pending(m)){
          update(m,'排队中');network.send(m)
        }
      })
      line.append(status)
    }
    list.append(line)
  }
  if(force||bottom)stream.scrollTop=stream.scrollHeight
}
function switchRoom(id){
  drafts.set(room,$('text').value);room=id;unread.delete(room)
  $('text').value=drafts.get(room)||''
  $('privacy').textContent=room?'定向发送 · 内容未加密':'仅本机保存 · 声波明文广播'
  menu(false);renderPeers();renderMessages(true);stateUI();typing()
}
function stateUI(){
  const live=radio?.live
  $('live').classList.toggle('active',!!live)
  $('listen').classList.toggle('on',!!live)
  $('listen').disabled=opening
  $('listenText').textContent=opening?'启动中':live?'停止监听':'开启监听'
  $('welcome').textContent=room?'与附近设备私聊':live?'正在聆听附近的声波':'让声音传递消息'
  $('hint').textContent=room?'仅向 #'+short(room)+' 投递。声波可能被旁人接收，消息未经加密。':live?'发送第一条消息，或在侧栏发现附近设备。':'在附近手机上开启监听，\n无需网络即可通过声波聊天。'
  meter()
}
function meter(){
  const live=radio?.live
  const tx=radio?.tx
  $('phase').textContent=!live?'未开启监听':tx?'正在发射':radio.decoder.lock?'正在接收':radio.busy?'信道占用':'监听中'
  $('rate').textContent=live?' · '+radio.rate+' Hz'+(network?.queue.length?' · 队列 '+network.queue.length:''):''
  $('db').textContent=(live&&!tx&&radio.level> -145?Math.round(radio.level):'—')+' dBFS'
  $('meter').classList.toggle('strong',!!(live&&!tx&&radio.level> -90))
}
function update(m,status){
  m.status=status
  save('messages',key(m),m).catch(error)
  if(channel(m)===room)renderMessages()
}
function peer(id,name){
  const old=peers.get(id)
  const p={id,name:name||old?.name||'',time:Date.now()}
  peers.set(id,p);save('peers',id,p).catch(error);renderPeers()
  if(name!==undefined&&old?.name!==name)renderMessages()
}
async function incoming(m){
  await save('messages',key(m),m)
  messages.set(key(m),m)
  const id=channel(m)
  if(id===room)renderMessages()
  else{unread.set(id,(unread.get(id)||0)+1);renderPeers()}
}
function stop(){
  network?.close();network=null;radio?.stop();radio=null;opening=false;stateUI()
}
function fail(e){stop();error(e)}
async function start(){
  if(opening||network)return
  opening=true;stateUI()
  const r=radio=new Radio(state.cfg,e=>{
    if(e.kind==='packet'&&e.ok)network?.receive(e.packet).catch(error)
  },fail)
  try{
    await r.start()
    if(!r.live)return
    if(r.warning)throw Error(r.warning)
    network=new Network(r,state.user,{peer,has:k=>messages.has(k),message:incoming,status:update,error:fail})
    network.discover()
  }catch(e){fail(e)}
  finally{opening=false;stateUI()}
}
function typing(){
  const input=$('text'),n=new TextEncoder().encode(input.value.trim()).length
  input.style.height='auto';input.style.height=Math.min(120,input.scrollHeight)+'px'
  const max=MAX*64
  $('bytes').textContent=n+' / '+max+' B'+(n&&n<=max?' · 发射约 '+Math.ceil(((Math.ceil(n/MAX)-1)*duration(MAX,state.cfg.ms)+duration((n-1)%MAX+1,state.cfg.ms))/1000)+' 秒':'')
  $('bytes').classList.toggle('error',n>max)
  $('send').disabled=n===0||n>max
}
async function main(){
  await initialize(()=>{stop();typing()})
  for(const p of await all('peers'))peers.set(p.id,p)
  for(const m of await all('messages')){
    messages.set(key(m),m)
    if(mine(m)&&pending(m)){m.status='中断 · 可重发';await save('messages',key(m),m)}
  }
  $('listen').onclick=guard(()=>radio?stop():start())
  $('find').onclick=guard(async()=>{
    if(!network)await start()
    else network.discover()
    if(network){
      $('find').lastChild.textContent='已排队'
      setTimeout(()=>$('find').lastChild.textContent='发现',2500)
    }
  })
  $('menu').onclick=()=>menu(true)
  $('shade').onclick=$('hideMenu').onclick=()=>menu(false)
  $('public').onclick=()=>switchRoom(0)
  $('text').oninput=typing
  $('text').onkeydown=e=>{
    if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229&&matchMedia('(pointer:fine)').matches){e.preventDefault();if(!$('send').disabled)$('compose').requestSubmit()}
  }
  $('compose').onsubmit=e=>{
    e.preventDefault()
    guard(async()=>{
      const text=$('text').value.trim()
      if(!text)return
      if(!network)throw Error('请先点右上角「开启监听」，允许使用麦克风')
      const m={from:state.user.id,id:random(),to:room,text,time:Date.now(),status:'排队中'}
      fragments(m)
      const net=network
      $('text').value='';typing()
      try{await save('messages',key(m),m)}catch(e){$('text').value=text;typing();throw e}
      messages.set(key(m),m);renderMessages(true)
      if(net===network)net.send(m)
      else update(m,'中断 · 可重发')
    })()
  }
  window.addEventListener('pagehide',stop)
  setInterval(meter,180);setInterval(renderPeers,30000)
  switchRoom(0)
}
main().catch(error)

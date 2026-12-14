import {openDB,save,get,random} from './db.js'
import {defaults,validate} from './modem.js'
import {short} from './protocol.js'
import {offline} from './offline.js'
export const $=id=>document.getElementById(id)
export const khz=f=>(f/1000).toFixed(2)
const paths={
  group:'M16 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M9 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8M16 3a4 4 0 0 1 0 7.5M18 14a5 5 0 0 1 4 5v2',
  mic:'M9 5a3 3 0 1 1 6 0v7a3 3 0 1 1-6 0ZM5 10v2a7 7 0 0 0 14 0v-2M12 19v3',
  lab:'M2 12h4l3-9 5 18 3-9h5',
  send:'M21 3 3 10l8 3 3 8Z M11 13 21 3',
  settings:'M3 7h5m4 0h9M3 17h10m4 0h4M8 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M13 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  cache:'M12 2 3 6v6q1 7 9 10 8-3 9-10V6ZM8 12l3 3 5-6',
  radar:'M20 12a8 8 0 1 1-8-8M16 12a4 4 0 1 1-4-4M12 12l9-9',
  back:'M20 12H4m7-7-7 7 7 7',close:'M6 6l12 12M6 18 18 6',
  signal:'M4 20v-2m5 2v-7m5 7V8m5 12V3',
  edit:'M4 16 16 4l4 4L8 20l-5 1ZM13 7l4 4',
  lock:'M5 10h14v11H5ZM8 10V7a4 4 0 0 1 8 0v3',
  arrow:'m9 5 7 7-7 7',menu:'M3 6h18M3 12h18M3 18h18',
  chat:'M21 12a9 9 0 0 1-9 9 11 11 0 0 1-5-1l-5 1 1-5a10 10 0 0 1 0-8 9.4 9.4 0 0 1 18 4Z'
}
export function icons(){
  for(const el of document.querySelectorAll('[data-i]'))el.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[el.dataset.i]+'"/></svg>'
}
export function error(e){
  $('notice').hidden=false;$('noticeText').textContent=e?.message||String(e)
}
export function guard(fn){return (...args)=>Promise.resolve().then(()=>fn(...args)).catch(error)}
export const state={}
export function drawIdentity(){
  const {user,cfg}=state
  for(const el of document.querySelectorAll('.name'))el.textContent=user.name
  for(const el of document.querySelectorAll('.avatar'))el.textContent=Array.from(user.name)[0]
  for(const el of document.querySelectorAll('.identifier'))el.textContent='#'+short(user.id)
  for(const el of document.querySelectorAll('.band'))el.textContent=khz(cfg.base)+' – '+khz(cfg.base+1750)+' kHz'
  for(const el of document.querySelectorAll('.symbol'))el.textContent=cfg.ms+' ms'
}
export async function initialize(onChange){
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
  document.body.insertAdjacentHTML('beforeend',`
    <aside id="notice" role="alert" hidden><span id="noticeText"></span><button aria-label="关闭提示" data-i="close" id="dismiss"></button></aside>
    <dialog id="prefs"><form id="options">
      <div class="row"><h2>通信设置</h2><button type="button" id="close" data-i="close" aria-label="关闭"></button></div>
      <label>昵称 <small class="identifier"></small><input id="nickname" required maxlength="16" autocomplete="off"></label>
      <div class="split">
        <label>起始频率 · Hz<input id="base" type="number" inputmode="numeric" min="16000" max="21250" required></label>
        <label>符号时长<select id="ms">${[8,12,16,20,24,32,40].map(n=>'<option value="'+n+'">'+n+' ms</option>').join('')}</select></label>
      </div>
      <p id="range"></p>
      <label>发射音量 <output id="gainLabel"></output><input type="range" id="gain" min="1" max="35"></label>
      <p>音量上限为数字满幅的 35%。部分频率可能听得见，请从低音量开始，远离耳朵，不戴耳机测试。</p>
      <p>请让所有手机的频率和符号时长保持一致。保存会停止当前监听和发送。</p>
      <p class="error" id="prefError" role="alert"></p>
      <div class="row"><button type="button" id="reset">恢复通信默认值</button><button class="primary">保存设置</button></div>
    </form></dialog>`)
  icons()
  $('dismiss').onclick=()=>$('notice').hidden=true
  offline($('cache'))
  window.addEventListener('unhandledrejection',e=>error(e.reason))
  if(!window.indexedDB)throw Error('浏览器不支持 IndexedDB，无法保存聊天记录')
  if(!$('prefs').showModal)throw Error('浏览器不支持设置对话框，请升级浏览器')
  await openDB()
  state.user=await get('config','user')
  if(!state.user){
    const id=random()
    state.user={id,name:'旅人'+short(id)}
    await save('config','user',state.user)
  }
  state.cfg=await get('config','cfg')||{...defaults}
  drawIdentity()
  function preview(){
    $('range').textContent='8 个载波 · '+khz(+$('base').value)+' – '+khz(+$('base').value+1750)+' kHz'
    $('gainLabel').textContent=$('gain').value+'%'
  }
  function fill(cfg){
    $('base').value=cfg.base;$('ms').value=cfg.ms;$('gain').value=Math.round(cfg.gain*100)
    preview()
  }
  $('options').oninput=preview
  $('reset').onclick=()=>fill(defaults)
  $('close').onclick=()=>$('prefs').close()
  for(const b of document.querySelectorAll('[data-settings]'))b.onclick=()=>{
    $('prefError').textContent='';$('nickname').value=state.user.name;fill(state.cfg);$('prefs').showModal()
  }
  $('options').onsubmit=async e=>{
    e.preventDefault()
    try{
      const name=$('nickname').value.trim()
      if(!name||new TextEncoder().encode(name).length>36)throw Error('昵称不能为空，最多 36 个 UTF-8 字节')
      const cfg={base:+$('base').value,ms:+$('ms').value,gain:+$('gain').value/100}
      validate(cfg,48000)
      const user={...state.user,name}
      await save('config','cfg',cfg);await save('config','user',user)
      Object.assign(state,{cfg,user});drawIdentity();onChange();$('prefs').close()
    }catch(e){$('prefError').textContent=e.message}
  }
  $('boot').remove()
}

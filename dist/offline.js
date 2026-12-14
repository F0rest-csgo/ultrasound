export async function offline(el){
  try{
    if(!isSecureContext||!navigator.serviceWorker) throw Error('需 HTTPS 和 Service Worker')
    const reg=await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'})
    const limit=new Promise((_,reject)=>setTimeout(()=>reject(Error('缓存检查超时，请联网刷新')),30000))
    await Promise.race([navigator.serviceWorker.ready,limit])
    const channel=new MessageChannel()
    const status=new Promise(resolve=>channel.port1.onmessage=e=>resolve(e.data))
    reg.active.postMessage('check',[channel.port2])
    const result=await Promise.race([status,limit])
    if(!result.ok)throw Error('缓存不完整，请联网更新')
    el.textContent='离线资源已就绪'
    el.title=result.count+' 个资源已缓存'
    el.parentElement.classList.add('ready')
    function pending(){if(reg.waiting)el.textContent='有更新，请关闭所有窗口再打开'}
    pending()
    reg.addEventListener('updatefound',()=>reg.installing?.addEventListener('statechange',pending))
  }catch(e){el.textContent='无法离线 · '+e.message;el.parentElement.classList.add('error')}
}

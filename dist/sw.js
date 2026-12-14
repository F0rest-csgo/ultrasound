const prefix='sonora:'+self.registration.scope+':'
const cacheName=prefix+'81a51a61cb4999'
const files=["app.webmanifest","audio-worklet.js","audio.js","chat.js","common.js","db.js","icon-192.png","icon-512.png","index.html","lab-core.js","lab.html","lab.js","modem.js","offline.js","plane.svg","protocol.js","style.css","synth.js"].map(f=>new URL(f,self.registration.scope).href)
self.addEventListener('install',e=>e.waitUntil((async()=>{
  const cache=await caches.open(cacheName)
  await cache.addAll(files.map(url=>new Request(url,{cache:'reload'})))
})()))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for (const key of await caches.keys()) if (key.startsWith(prefix)&&key!==cacheName) await caches.delete(key)
  await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url)
  if(e.request.method!=='GET'||!u.href.startsWith(self.registration.scope))return
  u.search=''; u.hash=''
  if(u.href===self.registration.scope) u.pathname+='index.html'
  if(files.includes(u.href))e.respondWith(caches.open(cacheName).then(async c=>(await c.match(u.href))||fetch(e.request)))
})
self.addEventListener('message',e=>{
  if(e.data==='check')e.waitUntil((async()=>{
    const c=await caches.open(cacheName)
    const ok=(await Promise.all(files.map(f=>c.match(f)))).every(Boolean)
    e.ports[0].postMessage({ok,count:files.length})
  })())
})

let db
export function openDB(){
  return new Promise((resolve,reject)=>{
    const r=indexedDB.open('sonora:'+new URL('./',location.href).pathname,1)
    r.onupgradeneeded=()=>{
      for(const name of ['config','messages','peers']) r.result.createObjectStore(name)
    }
    r.onsuccess=()=>{db=r.result;db.onversionchange=()=>db.close();resolve()}
    r.onerror=()=>reject(r.error)
    r.onblocked=()=>reject(Error('请关闭其他声屿标签页后刷新'))
  })
}
function transaction(store,mode,action){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(store,mode)
    const request=action(tx.objectStore(store))
    tx.oncomplete=()=>resolve(request.result)
    tx.onabort=()=>reject(tx.error||Error('本地写入中断'))
  })
}
export const get=(store,key)=>transaction(store,'readonly',s=>s.get(key))
export const all=store=>transaction(store,'readonly',s=>s.getAll())
export const save=(store,key,value)=>transaction(store,'readwrite',s=>s.put(value,key))
export const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]||1

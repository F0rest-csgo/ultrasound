import {spawn} from 'node:child_process'
import {writeFileSync,mkdtempSync} from 'node:fs'
import {resolve} from 'node:path'
import {fixture} from './fixture.js'
import {tmpdir} from 'node:os'
import {existsSync} from 'node:fs'
import assert from 'node:assert/strict'
const binary=process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'
assert(existsSync(binary),'Set CHROME to the absolute path of your Chromium-based browser')
const profile=mkdtempSync(resolve(tmpdir(),'sonora-browser-'))
const audio=resolve(profile,'input.wav')
fixture(audio)
console.log('Virtual input only. Temporary test profile:',profile)
const server=spawn(process.execPath,['build.js','--serve'],{env:{...process.env,PORT:'0'},windowsHide:true})
server.stderr.pipe(process.stderr)
const url=await new Promise(r=>server.stdout.on('data',b=>{const m=b.toString().match(/http:\/\/127.0.0.1:\d+/);if(m)r(m[0]+'/')}))

const chrome=spawn(binary,['--headless=new','--disable-background-networking','--remote-debugging-pipe','--no-first-run','--mute-audio','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture='+audio,'--user-data-dir='+profile,'about:blank'],{stdio:['ignore','ignore','pipe','pipe','pipe'],windowsHide:true})
chrome.stderr.on('data',b=>{if(/FATAL/.test(b)) console.log(b.toString())})
let seq=0,sid,buffer='',pending=new Map()
const wait=n=>new Promise(r=>setTimeout(r,n))
const send=(method,params={},sessionId=sid)=>new Promise((resolve,reject)=>{
  const id=++seq
  pending.set(id,{resolve,reject})
  chrome.stdio[3].write(JSON.stringify({method,params,id,sessionId})+'\0')
})
chrome.stdio[4].setEncoding('utf8')
chrome.stdio[4].on('data',b=>{
  buffer+=b
  while(buffer.includes('\0')){
    const end=buffer.indexOf('\0')
    const e=JSON.parse(buffer.slice(0,end));buffer=buffer.slice(end+1)
    if(e.id){const p=pending.get(e.id);pending.delete(e.id);e.error?p.reject(e.error):p.resolve(e.result)}
    if(e.method==='Runtime.exceptionThrown')console.log('EXCEPTION',e.params.exceptionDetails.exception.description)
  }
})
const evaluate=async expression=>{
  const r=await send('Runtime.evaluate',{expression,awaitPromise:true,userGesture:true,returnByValue:true})
  if(r.exceptionDetails)throw Error(r.exceptionDetails.exception.description)
  return r.result.value
}
const shot=async name=>writeFileSync(resolve(profile,name+'.png'),Buffer.from((await send('Page.captureScreenshot')).data,'base64'))
const view=(width,height,mobile)=>send('Emulation.setDeviceMetricsOverride',{width,height,mobile,deviceScaleFactor:1})
const info=async()=>console.log(await evaluate('document.getElementById("phase").textContent'))
const timer=setTimeout(()=>{server.kill();chrome.kill();process.exit(2)},50000)
try{
  console.log(url)
  const {targetId}=await send('Target.createTarget',{url:'about:blank'})
  sid=(await send('Target.attachToTarget',{targetId,flatten:true})).sessionId
  await send('Runtime.enable');await send('Page.enable')
  await view(1280,820,false)
  await send('Page.navigate',{url});await wait(2000);await info();await shot('desktop')
  assert.match(await evaluate('document.getElementById("cache").textContent'),/就绪/)
  await view(390,844,true);await wait(250);await shot('mobile')
  await evaluate('document.querySelector(".telemetry button").click();document.getElementById("nickname").value="测试者";document.getElementById("options").requestSubmit()')
  await wait(300)
  server.kill()
  await send('Page.reload');await wait(1200);await info()
  assert.equal(await evaluate('document.querySelector(".name").textContent'),'测试者')
  await evaluate('document.getElementById("listen").click()');await wait(12000);await info();await shot('receive');assert.ok(await evaluate('document.body.innerText.includes("声波收到了")'))
  assert.equal(await evaluate('document.getElementById("listenText").textContent'),'停止监听')
  await evaluate('document.getElementById("text").value="离线测试🙂";document.getElementById("text").dispatchEvent(new Event("input"));document.getElementById("compose").requestSubmit()')
  await wait(4200);await info()
  await evaluate('document.getElementById("listen").click()');await wait(200)
  await send('Page.navigate',{url:url+'lab.html'});await wait(1000);await info();await shot('lab')
  await evaluate('document.getElementById("listen").click()');await wait(1000)
  await evaluate('document.getElementById("tone").click()');await wait(2600);await info()
  assert.equal(await evaluate('document.getElementById("phase").textContent'),'监听中')
  await send('Page.navigate',{url});await wait(900)
  assert.equal(await evaluate('document.querySelector(".mine .bubble").textContent'),'离线测试🙂')

  await evaluate('Object.defineProperty(navigator.mediaDevices,"getUserMedia",{value:()=>Promise.reject(new DOMException("test","NotAllowedError"))});document.getElementById("listen").click()')
  await wait(400)
  assert.match(await evaluate('document.getElementById("noticeText").textContent'),/允许麦克风/)
  console.log('PASS: offline reload, virtual acoustic RX and TX path, settings, messages, lab, permission error')
}finally{server.kill();send('Browser.close');await wait(350);chrome.kill();clearTimeout(timer)}

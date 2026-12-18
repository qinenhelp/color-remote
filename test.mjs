import {chromium,firefox,webkit} from 'playwright'
import {PNG} from 'pngjs'
import qr from 'jsqr'
import assert from 'node:assert/strict'
const url=process.env.TARGET||'http://127.0.0.1:8789'
const mode=process.argv[2]||'firefox';
const direct=mode==='chrome'
const browsers=[]
const colors=[[255,0,0],[0,255,0],[0,0,255],[255,255,255],[0,0,0]]
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
try{
const b=await chromium.launch({channel:'chrome'});browsers.push(b);
const b2=await (direct?chromium:mode==='ios'?webkit:firefox).launch(direct?{channel:'chrome'}:{});browsers.push(b2)
const c=await b.newContext({viewport:{width:1280,height:780}})
const m=await b2.newContext({viewport:{width:390,height:844},hasTouch:true,...(mode==='firefox'?{}:{isMobile:true})})
const display=await c.newPage()
const phone=await m.newPage()
for(const p of [display,phone]){
 p.setDefaultTimeout(20000);p.setDefaultNavigationTimeout(60000)
 p.on('pageerror',e=>console.log('error',e.message))
 p.on('response',r=>{if(r.status()>=400)console.log('err HTTP',r.status(),new URL(r.url()).pathname)})
 if(!direct)await p.addInitScript(()=>{Object.defineProperty(window,"RTCPeerConnection",{value:undefined})})
 else await p.addInitScript(()=>{const P=RTCPeerConnection;window.RTCPeerConnection=class extends P{constructor(...args){super(...args);window.pc=this}}})
}
await display.goto(url+'/?mode=display')
await display.getByText('Экран готов',{exact:true}).waitFor()
const key=(await display.locator('code').innerText()).replaceAll(' ','')
const data=PNG.sync.read(await display.locator('.qr').screenshot())
const link=qr(new Uint8ClampedArray(data.data),data.width,data.height).data
assert(link===url+'/?v=3#join='+key)
console.log('QR decoded OK')
if(mode==='firefox'){
 await phone.goto(url)
 await phone.locator('.pair').tap()
 await phone.locator('input').fill('0000 0000 0000 0000')
 await phone.locator('form button').tap()
 await phone.locator('[role=alert]').waitFor()
 await phone.locator('input').fill(key)
 await phone.locator('form button').tap()
}else await phone.goto(link,{waitUntil:"domcontentloaded"})
await phone.getByText('Экран подключён').waitFor()
assert(!phone.url().includes(key))
console.log(mode,'paired')
await display.locator('.primary').click()
await display.waitForFunction(()=>!!document.fullscreenElement)
console.log('Fullscreen API OK')
if(direct) {
 await phone.waitForFunction(()=>window.pc?.connectionState==='connected',null,{timeout:16000})
 console.log('WebRTC connected')
}
async function check(n,shots=false){
 await display.waitForFunction(rgb=>getComputedStyle(document.querySelector('.surface')).backgroundColor==='rgb('+rgb.join(', ')+')',colors[n])
 if(shots){
 const img=PNG.sync.read(await display.screenshot())
 for(let i=0;i<img.data.length;i+=4)for(let j=0;j<3;j++)if(img.data[i+j]!==colors[n][j])throw Error('wrong pixel '+i+' on '+n)
 }
}
for(let n=0;n<5;n++){
 const button=phone.locator('.pad').nth(n)
 await button.tap()
 const t=Date.now()
 await check(n)
 console.log(n,'after tap',Date.now()-t)
 assert.equal(await button.getAttribute('aria-pressed'),'true')
 await check(n,true)
}
console.log('5 full pixel checks OK')
await phone.screenshot({path:'connected-'+mode+'.png'})
await c.setOffline(true)
await phone.locator('.c2').tap()
await sleep(700)
await c.setOffline(false)
await check(2)
console.log('display reconnect OK')
await m.setOffline(true)
await sleep(400)
await phone.locator('.c1').tap()
await phone.locator('.c3').tap()
await sleep(400)
await m.setOffline(false)
await check(3)
console.log('phone reconnect OK')
await display.mouse.click(400,300)
await display.waitForFunction(()=>!document.fullscreenElement)
await display.reload()
await display.getByText('Экран готов').waitFor()
await check(3)
console.log('reload OK')
await display.getByRole('button',{name:'Сменить код'}).click()
await display.locator('article .primary').click()
await display.waitForFunction(k=>document.querySelector('code').innerText.replaceAll(' ','')!==k,key)
await display.getByText('Экран готов').waitFor()
await phone.locator('.c1').tap()
await sleep(600)
await check(4)
await phone.getByText('Ожидание экрана').waitFor()
console.log('isolation + presence expiry OK')
}finally{for(const b of browsers)await b.close()}
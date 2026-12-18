import { chromium,firefox,webkit } from "playwright";
import assert from "node:assert/strict";
const url=process.env.TARGET||"http://127.0.0.1:8789";
const which=process.argv[2]||"both";
const browser=await chromium.launch({channel:"chrome"});
const phone=await (which==="phone"?webkit:firefox).launch();
try{
  const a=await browser.newPage({serviceWorkers:"block"});
  const b=await phone.newPage({serviceWorkers:"block",hasTouch:true,viewport:{width:390,height:844}});
  for(const [page,device] of [[a,"screen"],[b,"phone"]]){
    page.setDefaultTimeout(20000);
    page.setDefaultNavigationTimeout(60000);
    page.on("pageerror",e=>console.log(device,e.message));
    page.on("websocket",w=>{
      console.log(device,"relay",new URL(w.url()).host);
      w.on("socketerror",e=>console.log(device,"socket error",e));
    });
    if(which==="both"||which===device)await page.route("**/api/room",r=>r.abort("failed"));
  }
  await a.goto(url+"/?mode=display",{waitUntil:"domcontentloaded"});
  await a.getByText(/Экран готов/).waitFor();
  const key=(await a.locator("code").innerText()).replaceAll(" ","");
  console.log("screen",await a.locator('[role=status]').innerText());
  await b.goto(url,{waitUntil:"domcontentloaded"});
  await b.locator(".pair").tap();
  await b.locator("input").pressSequentially(key.toLowerCase(),{delay:20});
  assert((await b.locator("input").inputValue()).replaceAll(" ","")===key);
  await b.locator("form button").tap();
  await b.getByText("Экран подключён").waitFor();
  console.log("manual entry OK");
  const colors=["255, 0, 0","0, 255, 0","0, 0, 255","255, 255, 255","0, 0, 0"];
  for(const i of [0,1,2,3,4,1]){
    await b.locator(".c"+i).tap();
    await a.waitForFunction(c=>getComputedStyle(document.querySelector(".surface")).backgroundColor==="rgb("+c+")",colors[i],{timeout:6500});
    console.log("color OK",i);
  }
  await a.reload({waitUntil:"domcontentloaded"});
  await a.getByText(/Экран готов/).waitFor();
  assert((await a.locator("code").innerText()).replaceAll(" ","")===key);
  await b.locator(".c2").tap();
  await a.waitForFunction(()=>getComputedStyle(document.querySelector(".surface")).backgroundColor==="rgb(0, 0, 255)",null,{timeout:15000});
  console.log("reconnected",which);
}finally{await phone.close();await browser.close()}
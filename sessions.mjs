import {chromium,firefox,webkit} from 'playwright';
import {strict as assert} from 'node:assert';
const url=process.env.TARGET||'http://127.0.0.1:8789';
const engine=process.argv[2]||"chrome";
const N=Number(process.argv[3]||7);
const browser=await (engine==="chrome"?chromium:engine==="firefox"?firefox:webkit).launch(engine==="chrome"?{channel:"chrome"}:{});
const profile=await browser.newContext({viewport:{width:800,height:748}});
const rgb=['255, 0, 0','0, 255, 0','0, 0, 255','255, 255, 255','0, 0, 0'];
const delay=n=>new Promise(r=>setTimeout(r,n));
const check=async(p,n)=>p.waitForFunction(v=>getComputedStyle(document.querySelector('.surface')).backgroundColor==="rgb("+v+")",rgb[n],{timeout:9000});
const getKey=async p=>(await p.locator('code').innerText()).replaceAll(' ','');
const issues=[];
profile.on("response",r=>{
  if(r.status()>=400 && new URL(r.url()).pathname==="/api/room") issues.push("room HTTP "+r.status());
});
profile.on("page",p=>{p.on("pageerror",e=>issues.push(e.name));p.on("crash",()=>issues.push("crash"))});
const ready=async p=>p.getByText('Экран готов',{exact:true}).waitFor({timeout:25000});
const paired=async p=>p.getByText("Экран подключён",{exact:true}).waitFor({timeout:22000});
const tab=async path=>{
  const p=await profile.newPage();
  await p.goto(url+path,{waitUntil:"domcontentloaded",timeout:60000});
  return p;
};
const duplicate=async p=>{
  const wait=p.waitForEvent("popup");
  await p.evaluate(()=>{window.open(location.href,"_blank")});
  return wait;
};
try{
  const first=await tab('/?mode=display&v=3');
  await ready(first);
  const screens=[first,await duplicate(first)];
  screens.push(...await Promise.all(Array.from({length:N-2},()=>tab("/?mode=display&v=3"))));
  await Promise.all(screens.map(ready));
  const keys=await Promise.all(screens.map(getKey));
  assert.equal(new Set(keys).size,N,"duplicate session key");
  console.log(engine,N,"unique display keys within one profile, including copied tab");
  const controls=await Promise.all(screens.map((p,i)=>tab('/?v=3#join='+keys[i])));
  await Promise.all(controls.map(paired));
  const mirror=await duplicate(controls[0]);
  await mirror.getByText("Экран не подключён").waitFor({timeout:8000});
  await mirror.close();
  console.log("copied controller correctly unpaired");
  const sweep=async(offset)=>{
    await Promise.all(controls.map(async(p,i)=>{
      const n=(offset+i)%5;
      await p.locator('.c'+n).click();
      await check(screens[i],n);
    }));
    await delay(450);
    for(let i=0;i<N;i++){
      assert.deepEqual(await controls[i].locator('.pad').allTextContents(),['А','Б','С','Д','']);
      assert.equal(await controls[i].locator('.c4').getAttribute('aria-label'),'Чёрный');
      assert.equal(await screens[i].locator('.surface').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb('+rgb[(offset+i)%5]+')');
    }
  };
  for(let j=0;j<5;j++)await sweep(j);
  console.log(N*5,"independent color changes, only four letters and a blank black button OK");
  await Promise.all([...screens,...controls].map(p=>p.reload({waitUntil:"domcontentloaded",timeout:60000})));
  await Promise.all(screens.map(ready));await Promise.all(controls.map(paired));
  for(let i=0;i<N;i++)assert(await getKey(screens[i])===keys[i],"reload changed key");
  await sweep(3);
  console.log("concurrent reload preserves independent screen keys and controller pairings");
  await screens[0].getByRole("button",{name:"Сменить код"}).click();
  await screens[0].locator("article .primary").click();
  await ready(screens[0]);
  await delay(300);
  const rotated=await Promise.all(screens.map(getKey));
  assert.equal(rotated.filter((k,i)=>k!==keys[i]).length,1);
  assert(rotated[0]!==keys[0]);
  await controls[0].locator(".c0").click();
  await controls[1].locator(".c3").click();
  await check(screens[1],3);
  await delay(650);
  await check(screens[0],4);
  await controls[0].getByText("Ожидание экрана",{exact:true}).waitFor({timeout:14000});
  for(let i=2;i<N;i++)await check(screens[i],(i+3)%5);
  console.log("rotation changes only first key, former controller cannot change the new screen");
  await controls[1].locator(".pair").click();
  await controls[1].locator("article .primary").click();
  await controls[1].reload({waitUntil:"domcontentloaded"});
  await controls[1].getByText("Экран не подключён").waitFor();
  await controls[2].locator('.c3').click();
  await check(screens[2],3);
  await screens[2].getByText("Пульт",{exact:true}).click();
  await screens[2].getByText("Экран",{exact:true}).click();
  await ready(screens[2]);
  assert((await getKey(screens[2]))===keys[2]);
  await check(screens[2],3);
  assert.deepEqual(issues,[]);
  console.log("disconnect, mode switch, color recovery OK, no room HTTP errors, crashes or browser exceptions");
}finally{await browser.close()}

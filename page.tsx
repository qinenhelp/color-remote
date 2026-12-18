"use client";
import {useEffect,useState,useRef} from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, CircleHelp, Copy, Download, Link2, Maximize, Monitor, RefreshCw, Smartphone, Unlink, X, LockKeyhole, Share, PlusSquare } from "lucide-react";
import {palette, validCode, validColor} from "./colors";
import {Link, type Mode,type State, newKey,read,save,pair,ownsSession,request} from "./link";

type Panel="join"|"install"|"help"|"renew"|"leave"|null;
type Install = Event & {prompt:()=>Promise<void>};
const pretty=(key:string)=>key.match(/.{1,4}/g)?.join(" ")??"";
const padLetters=["А","Б","С","Д",""];
const clean=(key:string)=>key.split("#join=").pop()!.toUpperCase().replace(/[АВЕКМНОРСТУХ]/g,c=>"ABEKMHOPCTYX"["АВЕКМНОРСТУХ".indexOf(c)]).replace(/[\s-]/g,"").replace(/O/g,"0").replace(/[IL]/g,"1");
const statusText={backup:"Экран готов · резерв",offline:"Восстанавливаем связь…",waiting:"Ожидание экрана",online:"Экран подключён",missing:"Комната не найдена",connecting:"Подключение…"};

export default function Home(){
  const [mode,setMode]=useState<Mode>("controller");
  const [keys,setKeys]=useState({display:"",controller:""});
  const [color,setColor]=useState<number>(4);
  const [status,setStatus]=useState<State>("connecting");
  const [code,setCode]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [panel,setPanel]=useState<Panel>(null);
  const [copied,setCopied]=useState(false);
  const [origin,setOrigin]=useState("");
  const [full,setFull]=useState(false);
  const [installed,setInstalled]=useState(false);
  const [install,setInstall]=useState<Install>();
  const link=useRef<Link|null>(null);
  const surface=useRef<HTMLDivElement>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  const key=keys[mode];
  const display=mode==="display";
  const url=origin+"/?v=3#join="+keys.display;
  const attempt=useRef(0);

  function close(){attempt.current++;setBusy(false);setPanel(null);setError("");setCode("")}
  async function join(input:string){
    const k=clean(input);
    if(!validCode(k)){setError("Проверьте код. В нём должно быть 16 символов.");return}
    const id=++attempt.current;
    setError("");setBusy(true);
    try{
      const r=await pair(k);
      if(attempt.current!==id)return;
      save("cr.controller",k);
      save("cr.color."+k,String(r.color));
      setKeys(old=>({...old,controller:k}));
      setColor(r.color);
      close();
    }catch(e){
      if(attempt.current!==id)return;
      setBusy(false);
      setError(e instanceof Error && e.message==="inactive"?"Этот экран не в сети. Проверьте код в открытой вкладке «Экран».":e instanceof Error && e.message==="missing"?"Код не найден. Сверьте все 16 символов с открытым экраном.":"Экран не ответил. Откройте на компьютере qinenhelp.github.io в режиме «Экран» и повторите подключение.");
    }
  }
  useEffect(()=>{
    setOrigin(location.origin);
    let active=true;
    function navigate(){
      const input=location.hash.slice(6);
      if(location.hash.startsWith("#join=")){
        history.replaceState(null,"","/?mode=controller&v=3");
        save("cr.controller","");setKeys(o=>({...o,controller:""}));
        setMode("controller");setPanel("join");setCode(input);join(input);
      } else setMode(new URLSearchParams(location.search).get("mode")==="display"?"display":"controller");
    }
    const restore=(e:PageTransitionEvent)=>{if(e.persisted)location.reload()};
    window.addEventListener("pageshow",restore);
    ownsSession().then(restoreKeys=>{
      if(!active)return;
      const stored=restoreKeys?read("cr.display"):null;
      const display=validCode(stored)?stored:newKey();
      save("cr.display",display);
      const controller=restoreKeys?read("cr.controller"):null;
      setKeys({display,controller:validCode(controller)?controller:""});
      navigate();
    });
    const ready=(e:Event)=>{e.preventDefault();setInstall(e as Install)};
    const done=()=>{setInstalled(true);setPanel(null)};
    setInstalled(matchMedia("(display-mode: standalone)").matches);
    window.addEventListener("beforeinstallprompt",ready);
    window.addEventListener("appinstalled",done);
    window.addEventListener("popstate",navigate);
    if("serviceWorker" in navigator)navigator.serviceWorker.register("/sw.js").catch(()=>{});
    return ()=>{
      active=false;window.removeEventListener("pageshow",restore);
      window.removeEventListener("beforeinstallprompt",ready);
      window.removeEventListener("appinstalled",done);
      window.removeEventListener("popstate",navigate);
    };
  },[]);
  useEffect(()=>{
    if(!key)return;
    const cached=Number(read("cr.color."+key)??4);
    setColor(validColor(cached)?cached:4);
    setStatus("connecting");
    const session=new Link(key,mode,n=>{save("cr.color."+key,String(n));setColor(n)},setStatus);
    link.current=session;
    return ()=>{session.stop();link.current=null};
  },[key,mode]);
  useEffect(()=>{
    if(panel)dialog.current?.showModal();else dialog.current?.close();
  },[panel]);
  useEffect(()=>{
    if(!full)return;
    let wake:WakeLockSentinel|undefined,dead=false;
    async function keepAwake(){
      if(document.visibilityState!=="visible")return;
      try{wake=await navigator.wakeLock.request("screen");if(dead)wake.release()}catch{}
    }
    keepAwake();
    const change=()=>{if(!document.fullscreenElement)setFull(false)};
    const escape=(e:KeyboardEvent)=>{if(e.key==="Escape")setFull(false)};
    document.addEventListener("fullscreenchange",change);
    document.addEventListener("keydown",escape);
    document.addEventListener("visibilitychange",keepAwake);
    return ()=>{dead=true;wake?.release();document.removeEventListener("fullscreenchange",change);document.removeEventListener("keydown",escape);document.removeEventListener("visibilitychange",keepAwake)};
  },[full]);
  function toggleFull(){
    if(full){
      if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});
      setFull(false);
    }else{
      setFull(true);
      surface.current?.requestFullscreen?.({navigationUI:"hide"}).catch(()=>{});
    }
  }
  function switchMode(next:Mode){
    if(next===mode)return;
    history.replaceState(null,"","/?mode="+next+"&v=3");
    setMode(next);setColor(4);setCopied(false);setStatus("connecting");
  }
  function renew(){
    const next=newKey();
    link.current?.stop();
    if(keys.display)void request(keys.display,"leave").catch(()=>{});
    save("cr.display",next);
    setStatus("connecting");setCopied(false);setColor(4);
    setKeys(o=>({...o,display:next}));
    close();
  }
  async function copy(){
    try{await navigator.clipboard.writeText(keys.display);setCopied(true);setTimeout(()=>setCopied(false),1700)}
    catch{const s=window.getSelection();const el=document.querySelector("code");if(s&&el)s.selectAllChildren(el)}
  }
  function choose(n:number){
    if(!key){setPanel("join");return}
    setColor(n);link.current?.choose(n);
  }
  const titles={help:"Как подключиться",install:"Установка на телефон",join:"Подключить экран",renew:"Сменить код?",leave:"Отключить пульт?"};
  return <>
    <header><div className="top">
      <h1><img src="/favicon.svg" width="36" height="36" alt=""/>Color Remote</h1>
      <div className="tools">
        {!installed&&<button className="install" aria-label="Установить приложение" onClick={()=>{if(install){install.prompt();setInstall(undefined)}else setPanel("install")}}><Download size={18}/><span>Установить</span></button>}
        <button className="help" aria-label="Помощь" onClick={()=>setPanel("help")}><CircleHelp size={23}/></button>
      </div>
    </div></header>
    <main>
      <nav aria-label="Режим">
        <button aria-pressed={!display} onClick={()=>switchMode("controller")}><Smartphone/>Пульт</button>
        <button aria-pressed={display} onClick={()=>switchMode("display")}><Monitor/>Экран</button>
      </nav>
      {!display ? <>
        <div className="connection">
          <span role="status" className={key?status:"idle"}><i/>{key?statusText[status]:"Экран не подключён"}</span>
          <button className="pair" onClick={()=>setPanel(key?"leave":"join")}>{key?<Unlink/>:<Link2/>}{key?"Отключить":"Подключить"}</button>
        </div>
        <section aria-label="Цвет экрана" className="pads">
          {palette.map(([label,hex],n)=><button className={"pad c"+n} key={hex} aria-label={padLetters[n] ? padLetters[n]+" — "+label : label} aria-pressed={color===n && !!key} onClick={()=>choose(n)}>
            <svg className="waves" width="350" height="350" aria-hidden="true" viewBox="0 0 350 350">
              {Array.from({length:17},(_,i)=><circle key={i} cx="175" cy="175" r={27+i*9} stroke="currentColor" opacity={.29-i*.016} fill="none"/>)}
            </svg>
            {color===n && key && <span className="tick"><Check size={19} strokeWidth={3}/></span>}
            {padLetters[n] && <span className="padLetter">{padLetters[n]}</span>}
          </button>)}
        </section>
      </> : <section className="screenSetup">
        <h2>Подключите телефон</h2>
        <p>Сканируйте QR-код камерой телефона<br/>или введите код этой вкладки на пульте.</p>
        <div className="qr">{keys.display&&<QRCodeSVG value={url} size={184} level="M" marginSize={4}/>}</div>
        <div className="secret"><button onClick={copy} aria-label="Скопировать код"><code>{pretty(keys.display)}</code>{copied?<Check/>:<Copy/>}</button>
        <button aria-label="Сменить код" onClick={()=>setPanel("renew")}><RefreshCw/></button></div>
        <span role="status" className={status==="backup"?"online":status}><i/>{status==="online"?"Экран готов":statusText[status]}</span>
        <button className="primary" onClick={toggleFull}><Maximize size={19}/>На весь экран</button>
        <small>Для выхода нажмите Esc или коснитесь экрана</small>
      </section>}
    </main>
    <div ref={surface} className={"surface"+(full?" shown":"")} style={{backgroundColor:palette[color][1]}} onClick={toggleFull}/>
    <dialog ref={dialog} onCancel={close} onClick={e=>{if(e.target===dialog.current)close()}} aria-labelledby="title">
      <article>
        <div className="dialogTop"><h2 id="title">{panel&&titles[panel]}</h2><button aria-label="Закрыть" onClick={close}><X/></button></div>
        {panel==="join"&&<form onSubmit={e=>{e.preventDefault();join(code)}}>
          <p>Откройте «Экран» на компьютере. Сканируйте QR-код камерой телефона или введите код комнаты.</p>
          <label htmlFor="code">Код комнаты</label>
          <input id="code" spellCheck="false" autoComplete="off" autoCapitalize="characters" autoCorrect="off" lang="en" placeholder="XXXX XXXX XXXX XXXX" value={pretty(code)} onChange={e=>setCode(clean(e.target.value).slice(0,16))}/>
          {error&&<p role="alert">{error}</p>}
          <button className="primary" disabled={busy}>{busy?"Проверяем соединение…":"Подключиться"}</button>
        </form>}
        {panel==="help"&&<>
          <ol><li>На компьютере откройте «Экран».</li><li>Телефоном отсканируйте QR-код или откройте «Пульт» и нажмите «Подключить», чтобы ввести код.</li><li>На компьютере нажмите «На весь экран». Выберите цвет на телефоне.</li></ol>
          <p className="note"><LockKeyhole size={18}/>Каждая вкладка экрана получает свой код. При обновлении вкладки он сохраняется. Держите его в секрете. Чтобы отключить все пульты, смените код на экране. Если основной сервер недоступен, используется зашифрованный резервный канал EMQX.</p>
        </>}
        {panel==="install"&&<>
          <h3>iPhone · Safari</h3><p>Нажмите «Поделиться» <Share size={17}/> и выберите «На экран “Домой”» <PlusSquare size={17}/>.</p>
          <h3>Android · Chrome</h3><p>В меню ⋮ нажмите «Добавить на главный экран» или «Установить приложение».</p>
          <p className="note">После установки откройте пульт с главного экрана и при необходимости введите код комнаты.</p>
        </>}
        {panel==="leave"&&<><p>Чтобы снова управлять этим экраном, понадобится код комнаты.</p><button className="primary" onClick={()=>{save("cr.controller","");setKeys(o=>({...o,controller:""}));close()}}>Отключить</button></>}
        {panel==="renew"&&<><p>Старый код больше не будет управлять этим экраном. Подключите телефон заново.</p><button className="primary" onClick={renew}>Сменить код</button></>}
      </article>
    </dialog>
  </>
}

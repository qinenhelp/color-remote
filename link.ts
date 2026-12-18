import {Relay} from "./relay";
import {alphabet, validColor, type Snapshot} from "./colors";

export type Mode = "display"|"controller";
export type State = "waiting"|"offline"|"online"|"missing"|"connecting"|"backup";
type Reply = Snapshot & {offerTime:number};
export const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b=>alphabet[b%32]).join("");
const token = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b=>b.toString(16).padStart(2,"0")).join("");
export function save(k:string,v:string) { try {sessionStorage.setItem(k,v)} catch {} }
export function read(k:string) { try {return sessionStorage.getItem(k)} catch {return null} }

// A duplicated tab may start with an exact copy of sessionStorage. Reserve
// its random tab ID for the lifetime of this document, never a shared room.
let identity:Promise<boolean>|undefined;
export function ownsSession():Promise<boolean> {
  if(identity)return identity;
  const old=read("cr3.tab");
  const fresh=()=>{
    save("cr3.tab",token());
    save("cr.display","");save("cr.controller","");
    return false;
  };
  const prior=old && /^[a-f0-9]{24}$/.test(old);
  const fallback=()=>{
    const nav=performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming|undefined;
    return prior && nav?.type==="reload"?true:fresh();
  };
  if(!navigator.locks)return identity=Promise.resolve(fallback());
  identity=new Promise<boolean>(resolve=>{
    function reserve(id:string,restore:boolean){
      navigator.locks.request("cr3:"+id,{ifAvailable:true},lock=>{
        if(!lock){reserve(token(),false);return}
        save("cr3.tab",id);
        if(!restore){save("cr.display","");save("cr.controller","")}
        resolve(restore);
        return new Promise<void>(release=>window.addEventListener("pagehide",()=>release(),{once:true}));
      }).catch(()=>resolve(fallback()));
    }
    reserve(prior?old!:token(),!!prior);
  });
  return identity;
}

export async function request(key:string,action:string,extra:object={},signal?:AbortSignal):Promise<Reply> {
  const abort=new AbortController();
  const stop=()=>abort.abort();
  const timer=setTimeout(stop,8500);
  signal?.addEventListener("abort",stop);
  try {
    const remote=location.origin==="https://qinenhelp.github.io";
    const url=remote?"https://color-remote-yud5y8.yummyfluke7.chatgpt.site/api/room":"/api/room";
    const response=await fetch(url,{method:"POST",credentials:"same-origin",referrerPolicy:"no-referrer",
      headers:{"Content-Type":remote?"text/plain":"application/json"},
      cache:"no-store",body:JSON.stringify({key,action,...extra}),signal:abort.signal});
    if (!response.ok) throw Error(response.status===404?"missing":"network");
    return await response.json();
  } finally {clearTimeout(timer);signal?.removeEventListener("abort",stop)}
}

// Keep the successful probe alive while React switches from the pairing dialog to the remote.
const probes=new Map<string,Relay>();
export function pair(key:string):Promise<{color:number}>{
  return new Promise((resolve,reject)=>{
    let finished=false,missing=false,waiting:Reply|undefined,probe:Relay|undefined;
    const start=()=>{
      if(finished||probe)return;
      probe=new Relay(key,false,()=>4,(up,color)=>{
        if(!up||finished||color===undefined||!probe)return;
        finished=true;clearTimeout(deadline);
        const open=probe;
        probes.get(key)?.close();
        probes.set(key,open);
        window.setTimeout(()=>{if(probes.get(key)===open){open.close();probes.delete(key)}},6000);
        resolve({color});
      });
    };
    const deadline=window.setTimeout(()=>{
      if(finished)return;
      finished=true;probe?.close();
      if(waiting)reject(Error("inactive"));
      else reject(Error(missing?"missing":"network"));
    },9500);
    window.setTimeout(start,700);
    request(key,"get").then(r=>{
      if(finished)return;
      if(!r.online){
        waiting=r;start();
        window.setTimeout(()=>{
          if(finished)return;
          request(key,"get").then(next=>{
            if(!finished&&next.online){finished=true;clearTimeout(deadline);probe?.close();resolve(next)}
          }).catch(()=>{});
        },1400);
        return;
      }
      finished=true;clearTimeout(deadline);probe?.close();resolve(r);
    }).catch(e=>{missing=e.message==="missing";start()});
  });
}

// The database orders durable changes. RTC is an optional fast path while a write is in flight.
export class Link {
  private stopped=false;
  private running=false;
  private timer=0;
  private poll?:AbortController;
  private rev=-1;
  private failures=0;
  private writing=false;
  private queued?:{color:number;command:string};
  private preview?:{command:string;until:number};
  private peer?:RTCPeerConnection;
  private channel?:RTCDataChannel;
  private ticket="";
  private offerTime=0;
  private retryRTC=0;
  private initialized=false;
  private relay?:Relay;
  private secondary=false;
  private cloud:State="connecting";
  private latest=4;
  private update=(s:State)=>{
    if(this.stopped)return;
    this.cloud=s;
    if(s==="online" && this.mode==="controller" && this.relay){
      this.relay.close();this.relay=undefined;this.secondary=false;
    }
    if(this.mode==="controller" && s!=="online" && s!=="connecting")this.listen();
    this.status(s==="online"?"online":this.secondary?(this.mode==="display"?"backup":"online"):s);
  };
  private reported=(ok:boolean,n?:number)=>{
    if(this.stopped)return;
    this.secondary=ok;
    if(ok && n!==undefined && this.mode==="controller" && this.cloud!=="online" && !this.queued){
      this.latest=n;this.paint(n);
    }
    if(ok && this.mode==="controller" && this.queued && this.cloud!=="online"){
      this.relay?.select(this.queued.color);
      this.queued=undefined;
    }
    this.update(this.cloud);
  };
  private listen(){
    if(this.relay||this.stopped)return;
    if(this.mode==="controller" && probes.has(this.key)){
      this.relay=probes.get(this.key)!;
      probes.delete(this.key);this.relay.state=this.reported;
      this.secondary=true;this.status("online");return;
    }
    this.relay=new Relay(this.key,this.mode==="display",()=>this.latest,this.reported,(n)=>{
      this.latest=n;this.preview=undefined;this.paint(n);
      save("cr.pending."+this.key,String(n));
      this.choose(n);
    });
  }
  constructor(private key:string,private mode:Mode,private paint:(color:number)=>void,private status:(state:State)=>void) {
    this.latest=Number(read("cr.color."+key)??4);
    if(mode==="display"){
      const pending=read("cr.pending."+key);
      if(pending && validColor(Number(pending)))this.queued={color:Number(pending),command:token()};
      this.listen();
    }else if(probes.has(key))this.listen();
    window.addEventListener("offline",this.offline);
    window.addEventListener("online",this.resume);
    window.addEventListener("pageshow",this.resume);
    document.addEventListener("visibilitychange",this.visible);
    this.tick();
  }
  private offline=()=>{
    this.secondary=false;this.update("offline");
    this.poll?.abort();
    this.closePeer();
  };
  private resume=()=>{
    if(this.stopped)return;
    this.failures=0;
    this.poll?.abort();
    this.tick();
    this.flush();
  };
  private visible=()=>{if(document.visibilityState==="visible")this.resume()};
  stop() {
    this.stopped=true;this.relay?.close();
    clearTimeout(this.timer);
    this.poll?.abort();
    this.closePeer();
    window.removeEventListener("offline",this.offline);
    window.removeEventListener("online",this.resume);
    window.removeEventListener("pageshow",this.resume);
    document.removeEventListener("visibilitychange",this.visible);
  }
  private accept(r:Reply) {
    if(this.stopped || r.revision<this.rev || !validColor(r.color))return;
    this.rev=r.revision;
    if(this.preview?.command===r.command || (this.preview && Date.now()>this.preview.until))this.preview=undefined;
    if(!this.preview && !this.queued && !(this.secondary && this.mode==="controller" && !r.online)) {this.latest=r.color;this.paint(r.color)}
    this.update(this.mode==="display" || r.online?"online":"waiting");
  }
  choose(color:number){
    if(this.mode==="controller" && this.secondary && this.cloud!=="online"){
      this.relay?.select(color);this.latest=color;return;
    }
    this.queued={color,command:token()};
    if(this.channel?.readyState==="open") {
      try { this.channel.send(JSON.stringify(this.queued)) } catch {}
    }
    this.flush();
  }
  private async flush(){
    if(this.writing || this.stopped || (this.mode==="display" && !this.initialized))return;
    this.writing=true;
    try {
      while(this.queued && !this.stopped){
        const item=this.queued;
        const r=await request(this.key,"set",item);
        if(this.queued===item){
          this.queued=undefined;
          if(this.mode==="display")save("cr.pending."+this.key,"");
          if(this.mode==="controller" && !r.online && this.secondary)this.relay?.select(item.color);
        }
        this.accept(r);
      }
    } catch {if(!this.stopped){this.update("offline");if(this.secondary && this.mode==="controller" && this.queued){this.relay?.select(this.queued.color);this.queued=undefined}}}
    finally {this.writing=false}
  }
  private async tick(){
    if(this.running || this.stopped)return;
    this.running=true;
    clearTimeout(this.timer);
    const controller=this.poll=new AbortController();
    const display=this.mode==="display";
    let wait=display?0:2000;
    try {

      if(display && !this.initialized){
        const created=await request(this.key,"create",{},controller.signal);
        if(this.stopped)return;
        this.initialized=true;
        this.accept(created);
      }
      const r=await request(this.key,display?"screen":"get",{revision:display && !this.firstScreen ? -1 : this.rev,
        offerTime:this.offerTime,direct:this.channel?.readyState==="open"},controller.signal);
      if(this.stopped)return;
      this.firstScreen=true;
      this.failures=0;
      this.accept(r);
      this.flush();
      if(display) {
        this.offerTime=r.offerTime;
        if(r.offer && this.ticket!==r.offer.slice(0,24)) this.connect(r.offer).catch(()=>{});
      } else if(r.online && typeof RTCPeerConnection!=="undefined") {
        if(this.channel?.readyState!=="open" && Date.now()>=this.retryRTC) this.connect().catch(()=>{});
        else if(r.answer && r.answer.startsWith(this.ticket) && this.peer?.signalingState==="have-local-offer"){
          this.peer.setRemoteDescription({type:"answer",sdp:r.answer.slice(24)}).catch(()=>{});
        }
        if(this.channel?.readyState!=="open" && this.peer?.signalingState==="have-local-offer")wait=600;
      }
    } catch(err) {
      if(this.stopped)return;
      if(controller.signal.aborted && navigator.onLine)wait=0;
      else {
        this.update(err instanceof Error && err.message==="missing"?"missing":"offline");
        wait=Math.min(6000,350*2**Math.min(5,this.failures++));
      }
    } finally {
      this.running=false;
      if(!this.stopped)this.timer=window.setTimeout(()=>this.tick(),wait);
    }
  }
  private firstScreen=false;
  private closePeer(){
    this.channel?.close();
    this.peer?.close();
    this.channel=undefined;
    this.peer=undefined;
    this.ticket="";
    this.retryRTC=0;
  }
  private async connect(offer?:string){
    this.closePeer();
    this.retryRTC=Date.now()+25000;
    const ticket=this.ticket=offer?.slice(0,24)??token();
    const pc=this.peer=new RTCPeerConnection({iceServers:[{urls:"stun:stun.cloudflare.com:3478"}]});
    if(offer) {
      pc.ondatachannel=({channel})=>{
        if(this.peer!==pc)return;
        this.channel=channel;
        channel.onmessage=e=>{
          if(this.peer!==pc || this.stopped || typeof e.data!=="string" || e.data.length>128)return;
          try {
            const msg=JSON.parse(e.data);
            if(validColor(msg.color) && /^[a-f0-9]{24}$/.test(msg.command)){
              this.latest=msg.color;this.preview={command:msg.command,until:Date.now()+2200};
              this.paint(msg.color);
            }
          } catch {}
        };
      };
      await pc.setRemoteDescription({type:"offer",sdp:offer.slice(24)});
      await pc.setLocalDescription(await pc.createAnswer());
    } else {
      this.channel=pc.createDataChannel("color");
      await pc.setLocalDescription(await pc.createOffer());
    }
    if(pc.iceGatheringState!=="complete")await new Promise<void>(done=>{
      const timeout=setTimeout(done,1600);
      pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==="complete"){clearTimeout(timeout);done()}};
    });
    if(this.stopped || this.peer!==pc)return;
    await request(this.key,offer?"answer":"offer",{ticket,sdp:pc.localDescription?.sdp});
  }
}

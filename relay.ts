import Paho from "paho-mqtt";
import {validColor} from "./colors";

const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(12)),n=>n.toString(16).padStart(2,"0")).join("");
const validId=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{24}$/.test(x);
const encode=(s:string)=>new TextEncoder().encode(s);
const hash=(s:string)=>crypto.subtle.digest("SHA-256",encode(s));

type Frame={kind:"hello"|"state"|"set";id:string;screen?:string;n:number;color?:number};
// This path needs neither the main API nor an account. The broker only gets an
// opaque topic and non-retained authenticated ciphertext. Never publish the code.
export class Relay {
  private client?:InstanceType<typeof Paho.Client>;
  private id=random();
  private screen="";
  private topic="";
  private secret!:CryptoKey;
  private ready=false;
  private stopped=false;
  private timer=0;
  private retry=0;
  private last=0;
  private count=0;
  private ack=-1;
  private peers=new Map<string,number>();
  private pending?:Frame;
  private backoff=1000;
  private serial=Promise.resolve();
  constructor(key:string,private display:boolean,private current:()=>number,
    public state:(available:boolean,color?:number)=>void,private change?:(n:number)=>void){
    this.init(key).catch(()=>{});
  }
  private async init(key:string){
    const [tag,material]=await Promise.all([hash("cr/v2/topic/"+key),hash("cr/v2/aes/"+key)]);
    this.topic="cr2/"+Array.from(new Uint8Array(tag),n=>n.toString(16).padStart(2,"0")).join("");
    this.secret=await crypto.subtle.importKey("raw",material,"AES-GCM",false,["encrypt","decrypt"]);
    if(this.stopped)return;
    this.open();
    if(!this.display)this.timer=window.setInterval(()=>this.ping(),2400);
  }
  private open(){
    if(this.stopped)return;
    const lost=()=>{
      if(this.stopped||this.retry)return;
      this.ready=false;
      this.state(false);
      this.retry=window.setTimeout(()=>{this.retry=0;this.open()},this.backoff);
      this.backoff=Math.min(20000,this.backoff*2);
    };
    try {
      const c=this.client=new Paho.Client("wss://broker.emqx.io:8084/mqtt","cr"+random().slice(0,20));
      c.onConnectionLost=lost;
      c.onMessageArrived=(e:{payloadBytes:Uint8Array;retained:boolean})=>{
        if(e.retained||e.payloadBytes.length>480||this.stopped)return;
        this.serial=this.serial.then(()=>this.receive(new Uint8Array(e.payloadBytes))).catch(()=>{});
      };
      c.connect({useSSL:true,mqttVersion:4,timeout:7,keepAliveInterval:30,onFailure:lost,onSuccess:()=>{
        if(this.stopped||c!==this.client){c.disconnect();return}
        c.subscribe(this.topic+(this.display?"/request":"/reply"),{timeout:6,onFailure:()=>{c.disconnect();lost()},onSuccess:()=>{
          this.ready=true;
          this.backoff=1000;
          if(this.stopped)return;
          if(this.display)this.state(true);else this.ping();
        }});
      }});
    }catch{lost()}
  }
  private send(f:Frame){
    if(!this.ready||this.stopped)return;
    const iv=crypto.getRandomValues(new Uint8Array(12));
    crypto.subtle.encrypt({name:"AES-GCM",iv},this.secret,encode(JSON.stringify(f))).then(buf=>{
      if(!this.ready||this.stopped)return;
      const bytes=new Uint8Array(12+buf.byteLength);
      bytes.set(iv);bytes.set(new Uint8Array(buf),12);
      this.client?.send(this.topic+(this.display?"/reply":"/request"),bytes.buffer,0,false);
    }).catch(()=>{});
  }
  private async receive(data:Uint8Array<ArrayBuffer>){
    const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:data.slice(0,12)},this.secret,data.slice(12));
    const f=JSON.parse(new TextDecoder().decode(plain)) as Frame;
    if(this.stopped||!validId(f.id)||!Number.isSafeInteger(f.n)||f.n<0)return;
    if(this.display){
      if(f.kind==="set"){
        if(f.screen!==this.id||!validColor(f.color))return;
        const last=this.peers.get(f.id)??-1;
        if(f.n<last)return;
        if(f.n>last){
          if(this.peers.size>=128&&!this.peers.has(f.id))return;
          this.peers.set(f.id,f.n);
          this.change?.(f.color);
        }
      }else if(f.kind!=="hello")return;
      this.send({kind:"state",id:f.id,screen:this.id,n:f.n,color:this.current()});
    }else if(f.kind==="state"&&f.id===this.id&&validId(f.screen)&&validColor(f.color)&&f.n>this.ack&&f.n<=this.count){
      this.ack=f.n;this.last=Date.now();
      this.screen=f.screen;
      if(this.pending && this.pending.n===f.n && this.pending.screen===this.screen)this.pending=undefined;
      if(this.pending && (this.pending.screen!==this.screen || this.pending.n<f.n))this.select(this.pending.color!);
      this.state(true,this.pending?.color??f.color);
    }
  }
  private ping(){
    if(!this.ready||this.stopped)return;
    if(Date.now()-this.last>6500){this.state(false);this.screen=""}
    if(this.pending && this.screen && Date.now()-this.last<4000)this.send(this.pending);
    else this.send({kind:"hello",id:this.id,n:++this.count});
  }
  select(color:number){
    this.pending={kind:"set",id:this.id,screen:this.screen,color,n:++this.count};
    if(this.screen)this.send(this.pending);
  }
  close(){
    this.stopped=true;
    clearInterval(this.timer);clearTimeout(this.retry);
    try{this.client?.disconnect()}catch{}
  }
}

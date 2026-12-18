import { env } from "cloudflare:workers";
import { validCode, validColor } from "./colors";

export const dynamic = "force-dynamic";
const pagesOrigin = "https://qinenhelp.github.io";
const cors = {"access-control-allow-origin":pagesOrigin,"cache-control":"no-store"};
// Bounded, best-effort throttling per Worker isolate. Store only digests of addresses.
const budgets = new Map<string,{left:number;at:number}>();
function allow(id:string, capacity:number, perSecond:number, now:number) {
  const previous=budgets.get(id);
  const left=previous?Math.min(capacity,previous.left+Math.max(0,now-previous.at)*perSecond/1000):capacity;
  if (left<1)return false;
  if(budgets.size>=4096)budgets.delete(budgets.keys().next().value!);
  budgets.set(id,{left:left-1,at:now});
  return true;
}
export function OPTIONS(req:Request) {
  if(req.headers.get("origin")!==pagesOrigin)return new Response(null,{status:403});
  return new Response(null,{status:204,headers:{...cors,"access-control-allow-methods":"POST, OPTIONS","access-control-allow-headers":"Content-Type","access-control-max-age":"3600"}});
}
const respond = (v: unknown, status = 200) => Response.json(v, {status, headers:cors});
const bad = () => respond({error:"invalid"},400);
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve,ms));
type Room = {color:number; revision:number; seen:number; command:string; offer:string; answer:string; offer_time:number};
async function digest(code:string) {
  const data = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(code));
  return Array.from(new Uint8Array(data),n=>n.toString(16).padStart(2,"0")).join("");
}

export async function POST(req: Request) {
  const fromPages=req.headers.get("origin")===pagesOrigin;
  const type=req.headers.get("content-type")?.split(";")[0];
  if ((type!=="application/json" && !(fromPages && type==="text/plain")) ||
    (!fromPages && req.headers.get("sec-fetch-site")==="cross-site") ||
    Number(req.headers.get("content-length"))>20000) return bad();
  const body = await req.json().catch(()=>null) as Record<string,unknown>|null;
  if (!body || !validCode(body.key)) return bad();
  const db = env.DB!;
  const id = await digest(body.key);
  const now = Date.now();
  const {action, color, command, sdp, ticket} = body;
  const client=req.headers.get("cf-connecting-ip");
  if(client) {
    // Tabs on one Wi-Fi share a public IP. A simultaneous reload or WebRTC
    // negotiation must not consume the budget for colors and presence.
    const ip=await digest("client:"+client);
    const permitted=action==="create"?allow("create:"+ip,32,2,now)
      :action==="offer"||action==="answer"?allow("rtc:"+ip,64,6,now)
      :allow("sync:"+ip,180,48,now);
    if(!permitted)return respond({error:"rate-limit"},429);
  }
  const read = () => db.prepare("SELECT * FROM rooms WHERE id=?").bind(id).first<Room>();
  let row: Room|null;
  if (action==="create") {
    await db.prepare("INSERT OR IGNORE INTO rooms(id,seen) VALUES(?,?)").bind(id,now).run();
    row = await read();
  } else if (action==="leave") {
    // End this room's presence immediately on key rotation.
    await db.prepare("UPDATE rooms SET seen=0,offer='',answer='',offer_time=0 WHERE id=?").bind(id).run();
    return respond({ok:true});
  } else if (action==="set") {
    if (!validColor(color) || typeof command!=="string" || !/^[a-f0-9]{24}$/.test(command)) return bad();
    row = await db.prepare("UPDATE rooms SET color=?,revision=revision+1,command=? WHERE id=? RETURNING *")
      .bind(color,command,id).first<Room>();
  } else if (action==="screen") {
    // Write a presence lease only when needed. Bound long polls well below the Worker query limit.
    row=await read();
    if (row && now-row.seen>2200) {
      await db.prepare("UPDATE rooms SET seen=? WHERE id=?").bind(now,id).run();
    }
    const until=now+3000;
    for(let i=0;row && i<26 && Date.now()<until && row.revision===body.revision && (row.offer_time===body.offerTime || now-row.offer_time>30000);i++) {
      if(req.signal.aborted) break;
      await delay(body.direct ? 420 : 105);
      row=await read();
    }
  } else if (action==="offer" || action==="answer") {
    if(typeof sdp!=="string" || sdp.length>10000 || !sdp.startsWith("v=0") || !sdp.includes("m=application") ||
       /m=(audio|video)/.test(sdp) || typeof ticket!=="string" || !/^[a-f0-9]{24}$/.test(ticket)) return bad();
    if(action==="offer") {
      await db.prepare("UPDATE rooms SET offer=?,answer='',offer_time=? WHERE id=?")
        .bind(ticket+sdp,now,id).run();
    } else {
      await db.prepare("UPDATE rooms SET answer=? WHERE id=? AND substr(offer,1,24)=?")
        .bind(ticket+sdp,id,ticket).run();
    }
    return respond({ok:true});
  } else if(action==="get") {
    row=await read();
    if(row?.offer && now-row.offer_time>30000) {
      await db.prepare("UPDATE rooms SET offer='',answer='' WHERE id=? AND offer_time=?").bind(id,row.offer_time).run();
    }
  } else return bad();
  if(!row) return respond({error:"missing"},404);
  if(action==="screen" && row.offer && Date.now()-row.offer_time>30000){
    await db.prepare("UPDATE rooms SET offer='',answer='' WHERE id=? AND offer_time=?").bind(id,row.offer_time).run();
  }
  const fresh=Date.now()-row.offer_time<30000;
  return respond({color:row.color, revision:row.revision, command:row.command, online:Date.now()-row.seen<9500,
    offerTime:row.offer_time, offer:action==="screen" && fresh ? row.offer : "",
    answer:action==="get" && fresh ? row.answer : ""});
}

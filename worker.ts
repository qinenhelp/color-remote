import { POST, OPTIONS } from "./room";
export default {
  async fetch(request: Request): Promise<Response> {
    if(new URL(request.url).pathname!=="/api/room")return new Response("Not found",{status:404});
    if(request.method==="POST")return POST(request);
    if(request.method==="OPTIONS")return OPTIONS(request);
    return new Response(null,{status:405});
  }
};
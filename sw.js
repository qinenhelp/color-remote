// Only public, immutable UI assets may be cached. Never cache private HTML, room requests or login redirects.
const cacheName="color-ui-1";
self.addEventListener("install",()=>self.skipWaiting());
self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));
self.addEventListener("fetch",e=>{
  const url=new URL(e.request.url);
  if(e.request.method!=="GET" || url.origin!==location.origin || !/\.(woff2|png|svg)$/.test(url.pathname))return;
  e.respondWith((async()=>{
    const cached=await caches.open(cacheName);
    const asset=await cached.match(e.request);
    if(asset)return asset;
    const response=await fetch(e.request);
    if(response.ok&&!response.redirected&&/^(font|image)\//.test(response.headers.get("content-type")||""))await cached.put(e.request,response.clone());
    return response;
  })());
});
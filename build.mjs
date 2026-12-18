import {build} from "esbuild";
import {mkdir,copyFile} from "node:fs/promises";
await mkdir("dist",{recursive:true});
await build({entryPoints:["main.tsx"],bundle:true,minify:true,jsx:"automatic",
  define:{"process.env.NODE_ENV":'"production"'},target:"es2020",
  format:"esm",outfile:"dist/app.js",loader:{".woff2":"dataurl"},legalComments:"inline"});
for(const file of ["index.html","manifest.webmanifest","apple.png","icon-192.png","icon-512.png","favicon.svg","sw.js","OFL.txt"])
  await copyFile(file,"dist/"+file);

import http from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.woff2':'font/woff2','.ttf':'font/ttf','.png':'image/png'};
for(const [i,key]of ['clinic','realest','law'].entries()){
 const dir=path.join(root,key,'dist');
 http.createServer(async(req,res)=>{try{
  const raw=decodeURIComponent(new URL(req.url,'http://localhost').pathname);let file=path.resolve(dir,'.'+raw);if(!file.startsWith(dir+path.sep)&&file!==dir){res.writeHead(403);res.end();return;}
  try{if((await stat(file)).isDirectory())file=path.join(file,'index.html');await stat(file);}catch{file=path.join(dir,key==='clinic'?'index.html':'404.html');if(key!=='clinic')res.statusCode=404;}
  const headers=await readFile(path.join(dir,'_headers'),'utf8');for(const line of headers.split('\n')){const match=line.match(/^  ([^:]+): (.*)$/);if(match)res.setHeader(match[1],match[2]);}
  res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');res.end(await readFile(file));
 }catch{res.writeHead(500);res.end('Preview error');}}).listen(4391+i,'127.0.0.1',()=>console.log(`${key}: http://127.0.0.1:${4391+i}`));
}

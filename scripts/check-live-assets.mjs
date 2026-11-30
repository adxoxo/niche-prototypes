import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const output=process.env.CHECK_OUT||new URL('../check-output',import.meta.url).pathname;
const manifest=JSON.parse(await readFile(output+'/reviewed-artifacts.json','utf8'));
const checked=[];
for(const [key,app]of Object.entries(manifest.apps)){
 for(const [name,expected]of Object.entries(app.assets)){
  if(name==='_headers')continue;
  const response=await fetch('https://'+app.domain+'/'+name,{signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw new Error(`${key}/${name}: HTTP ${response.status}`);
  const actual=createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');
  if(actual!==expected)throw new Error(`${key}/${name}: deployed hash mismatch`);
  checked.push(`${key}/${name}`);
 }
}
await writeFile(output+'/live-assets.json',JSON.stringify({passed:checked.length,checked},null,2)+'\n');
console.log(JSON.stringify({matchingPublicAssets:checked.length}));

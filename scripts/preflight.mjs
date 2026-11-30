import {readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
const account='17d5bc145fe11735e9f635dee3533a0d';
const config=await readFile(process.env.WRANGLER_CONFIG||join(homedir(),'.config/.wrangler/config/default.toml'),'utf8');
const token=config.match(/^oauth_token\s*=\s*"([^"]+)"/m)?.[1];
if(!token)throw new Error('Existing Cloudflare OAuth credential unavailable.');
async function get(path){const r=await fetch('https://api.cloudflare.com/client/v4/'+path,{signal:AbortSignal.timeout(15000),headers:{Authorization:`Bearer ${token}`}});const data=await r.json();if(!data.success)throw new Error(`Cloudflare preflight failed: ${r.status} ${JSON.stringify(data.errors?.map(e=>({code:e.code,message:e.message})))}`);return data.result;}
const zones=await get('zones?name=aquryu.space');
if(zones.length!==1)throw new Error('Expected one aquryu.space zone.');
const hosts=['clinic.aquryu.space','realest.aquryu.space','law.aquryu.space'];
const domains=await get(`accounts/${account}/workers/domains`);
const records=await Promise.all(hosts.map(async host=>{const r=await fetch('https://dns.google/resolve?name='+host+'&type=A',{signal:AbortSignal.timeout(10000),headers:{Accept:'application/dns-json'}});if(!r.ok)throw new Error('Public DNS lookup failed.');const result=await r.json();return {name:host,status:result.Status,answers:result.Answer||[]};}));
console.log(JSON.stringify({account,zone:'aquryu.space',targets:hosts.map(host=>({host,workerDomain:domains.filter(d=>d.hostname===host).map(d=>({service:d.service,environment:d.environment})),dns:records.filter(d=>d.name===host).map(d=>({status:d.status,answerCount:d.answers.length}))}))},null,2));

import type { MaintenanceItem, CompletionRecord, CompletionPhoto } from './domain/types';
type StoredPhoto={id:string;name:string;blob:Blob};
type StoredCompletion={date:string;note:string;photos:StoredPhoto[]};
type SavedWorkspace={items:MaintenanceItem[];completions:Record<string,StoredCompletion>};
function open():Promise<IDBDatabase>{return new Promise((resolve,reject)=>{const request=indexedDB.open('property-workspace-v1',1);request.onupgradeneeded=()=>request.result.createObjectStore('workspace');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);request.onblocked=()=>reject(new Error('Browser storage is blocked.'));});}
export async function loadWorkspace():Promise<{items:MaintenanceItem[];completions:Record<string,CompletionRecord>}|null>{
 const db=await open();
 try{const saved=await new Promise<SavedWorkspace|undefined>((resolve,reject)=>{const tx=db.transaction('workspace');const request=tx.objectStore('workspace').get('current');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)});if(!saved)return null;
 if(!Array.isArray(saved.items)||!saved.completions)throw new Error('The saved workspace is invalid.');
 const completions:Record<string,CompletionRecord>={};
 for(const [key,value]of Object.entries(saved.completions)){completions[key]={date:value.date as CompletionRecord['date'],note:value.note,photos:value.photos.map(p=>({id:p.id,name:p.name,url:URL.createObjectURL(p.blob)}))};}
 return{items:saved.items,completions};}finally{db.close()}
}
export async function saveWorkspace(items:MaintenanceItem[],completions:Record<string,CompletionRecord>):Promise<void>{
 const stored:Record<string,StoredCompletion>={};
 for(const [key,value]of Object.entries(completions)){
  const photos:StoredPhoto[]=await Promise.all(value.photos.map(async(p:CompletionPhoto)=>({id:p.id,name:p.name,blob:await fetch(p.url).then(r=>r.blob())})));
  stored[key]={date:value.date,note:value.note,photos};
 }
 const db=await open();try{await new Promise<void>((resolve,reject)=>{const tx=db.transaction('workspace','readwrite');tx.objectStore('workspace').put({items,completions:stored},'current');tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error('Save cancelled.'))})}finally{db.close()}
}

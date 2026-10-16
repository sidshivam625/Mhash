// Bounded tab-local read cache. Cached evidence is labelled with its original cutoff and always
// revalidated in the background; sessionStorage makes a reload feel immediate in the same tab.
const PREFIX='signal-view-v1:';
const MAX_ENTRIES=20;
type Entry<T>={ savedAt:number; value:T };
const memory=new Map<string,Entry<unknown>>();

export function readView<T>(key:string,maxAgeMs=300_000):T|null {
  let entry=memory.get(key) as Entry<T>|undefined;
  if(!entry) {
    try {
      const raw=sessionStorage.getItem(PREFIX+key);
      if(raw) entry=JSON.parse(raw) as Entry<T>;
    } catch { return null; }
  }
  if(!entry || !Number.isFinite(entry.savedAt) || Date.now()-entry.savedAt>maxAgeMs || entry.savedAt>Date.now()+1000) {
    memory.delete(key);
    try { sessionStorage.removeItem(PREFIX+key); } catch { /* private storage */ }
    return null;
  }
  memory.set(key,entry);
  return entry.value;
}

export function writeView<T>(key:string,value:T):void {
  const entry={savedAt:Date.now(),value};
  memory.delete(key); memory.set(key,entry);
  if(memory.size>MAX_ENTRIES) memory.delete(memory.keys().next().value!);
  try { sessionStorage.setItem(PREFIX+key,JSON.stringify(entry)); } catch { /* memory still works */ }
}

export function clearViews():void {
  memory.clear();
  try {
    for(let i=sessionStorage.length-1;i>=0;i--) {
      const key=sessionStorage.key(i);
      if(key?.startsWith(PREFIX)) sessionStorage.removeItem(key);
    }
  } catch { /* private storage */ }
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { isAbort } from '@/api/http';
import { readView, writeView } from '@/lib/viewCache';
import { usePolling } from './usePolling';
import type { AsyncState } from './useAsync';

/** Shows the last cutoff immediately on a remount, then revalidates it. */
export function useCachedResource<T>(key:string,load:(signal:AbortSignal)=>Promise<T>,refreshMs:number|null=null,maxAgeMs=300_000):AsyncState<T> {
  const [version,setVersion]=useState(0);
  const [state,setState]=useState<{key:string;data:T|null;error:Error|null;loading:boolean}>(()=>({
    key,data:readView<T>(key,maxAgeMs),error:null,loading:true
  }));
  const loadRef=useRef(load); loadRef.current=load;
  useEffect(()=>{
    const controller=new AbortController();
    const cached=readView<T>(key,maxAgeMs);
    setState({key,data:cached,error:null,loading:true});
    loadRef.current(controller.signal).then(data=>{
      if(controller.signal.aborted) return;
      writeView(key,data);
      setState({key,data,error:null,loading:false});
    },cause=>{
      if(controller.signal.aborted||isAbort(cause)) return;
      setState(previous=>({key,data:previous.key===key?previous.data:cached,error:cause instanceof Error?cause:new Error(String(cause)),loading:false}));
    });
    return ()=>controller.abort();
  },[key,version,maxAgeMs]);
  const reload=useCallback(()=>setVersion(value=>value+1),[]);
  usePolling(reload,refreshMs??0,refreshMs!==null);
  const active=state.key===key?state:{key,data:readView<T>(key,maxAgeMs),error:null,loading:true};
  return {data:active.data,error:active.error,loading:active.loading,reload};
}

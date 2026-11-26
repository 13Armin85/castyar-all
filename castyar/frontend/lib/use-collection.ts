"use client";
import {useCallback,useEffect,useRef,useState} from 'react';
import {request} from './api';
import type {Page} from './pagination';
export function useCollection<T>(path:string,enabled=true) {
 const [position,setPosition]=useState({path,page:1}),[revision,setRevision]=useState(0);
 const page=position.path===path?position.page:1;
 const [snapshot,setSnapshot]=useState<{path:string;page:number;data:Page<T>}|null>(null),[error,setError]=useState(''),[pending,setPending]=useState(false);
 const generation=useRef(0),url=path+(path.includes('?')?'&':'?')+`page=${page}&limit=12`;
 useEffect(()=>{if(!enabled)return;const id=++generation.current;setPending(true);setError('');
  request<Page<T>>(url).then(data=>{if(id===generation.current)setSnapshot({path,page,data})}).catch(e=>{if(id===generation.current)setError(e instanceof Error?e.message:'دریافت اطلاعات ممکن نشد')}).finally(()=>{if(id===generation.current)setPending(false)});
  return ()=>{generation.current++};
 },[path,page,url,revision,enabled]);
 const refresh=useCallback(()=>setRevision(n=>n+1),[]),setPage=useCallback((n:number)=>setPosition({path,page:n}),[path]);
 const data=snapshot?.path===path&&snapshot.page===page?snapshot.data:null;
 return {data,page,setPage,refresh,error,loading:enabled&&(pending||(!data&&!error))};
}

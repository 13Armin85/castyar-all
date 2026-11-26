"use client";
import {useEffect,useId,useRef,useState} from 'react';
import {Dialog} from '../dialog';
import {Icon} from '../icon';
import {siteNumber} from '@/lib/public-site';
import type {Page} from '@/lib/pagination';

type City={name:string;provinces:string[]};
export function CityFilter({value=''}:{value?:string}) {
 const id=useId(),native=useRef<HTMLInputElement>(null),search=useRef<HTMLInputElement>(null);
 const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[page,setPage]=useState(1),[retry,setRetry]=useState(0);
 const [result,setResult]=useState<Page<City>|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{
  if(!open)return;const controller=new AbortController();setBusy(true);setError('');setResult(null);
  const timer=setTimeout(async()=>{try{
   const response=await fetch('/api/v1/public/cities?limit=30&page='+page+'&q='+encodeURIComponent(query),{signal:controller.signal,cache:'no-store'});
   if(!response.ok)throw new Error('دریافت شهرها ممکن نشد.');
   const data=await response.json() as Page<City>;
   if(!controller.signal.aborted)setResult(data);
  }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'دریافت شهرها ممکن نشد.')}finally{if(!controller.signal.aborted)setBusy(false)}},query?250:0);
  return ()=>{controller.abort();clearTimeout(timer)};
 },[open,query,page,retry]);
 useEffect(()=>{if(!open)return;const timer=setTimeout(()=>search.current?.focus(),50);return ()=>clearTimeout(timer)},[open]);
 const choose=(name:string)=>{
  if(!native.current)return;native.current.value=name;setOpen(false);native.current.form?.requestSubmit();
 };
 return <div className="f-field">
  <label htmlFor="filter-city">شهر</label>
  <input ref={native} type="hidden" name="city" defaultValue={value}/>
  <span className={'sel-wrap'+(value?' is-set':'')}>
   <button type="button" id="filter-city" className="select city-filter-trigger" aria-haspopup="dialog" aria-expanded={open} aria-controls={id+'-dialog'} onClick={()=>{setQuery('');setPage(1);setOpen(true)}}>{value||'همه شهرها'}</button>
   <Icon name="chevron-down"/>
  </span>
  {open&&<Dialog id={id+'-dialog'} open onClose={()=>setOpen(false)} labelledBy={id+'-title'} closeAttribute="data-close-city" wrapClass="centered-select-wrap" className="modal centered-select-dialog city-filter-dialog">
   <div className="picker-heading"><span className="picker-symbol"><Icon name="map-pin"/></span><h3 id={id+'-title'}>انتخاب شهر</h3><button className="icon-btn" type="button" aria-label="بستن" onClick={()=>setOpen(false)}><Icon name="x"/></button></div>
   <div className="picker-search"><Icon name="search"/><input ref={search} type="search" className="input" aria-label="جست‌وجوی شهر یا استان" placeholder="نام شهر یا استان را بنویسید…" value={query} maxLength={80} autoComplete="off" onChange={e=>{setQuery(e.target.value);setPage(1)}} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault()}}/></div>
   <div className="picker-options" role="listbox" aria-label="شهرهای ایران" aria-busy={busy} onKeyDown={e=>{
    const options=[...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]')],at=options.indexOf(document.activeElement as HTMLButtonElement);
    const next=e.key==='ArrowDown'?(at+1)%options.length:e.key==='ArrowUp'?(at-1+options.length)%options.length:e.key==='Home'?0:e.key==='End'?options.length-1:-1;
    if(next>=0&&options[next]){e.preventDefault();options[next].focus()}
   }}>
    <button type="button" role="option" aria-selected={!value} onClick={()=>choose('')}>همه شهرها{!value&&<Icon name="check"/>}</button>
    {busy?<p className="picker-empty" role="status">در حال دریافت شهرها…</p>:error?<div className="picker-empty" role="alert">{error}<button type="button" className="btn" onClick={()=>setRetry(n=>n+1)}>تلاش دوباره</button></div>:<>
     {result?.items.map(city=><button type="button" role="option" key={city.name} aria-selected={value===city.name} className="city-filter-option" onClick={()=>choose(city.name)}><span>{city.name}<small>{city.provinces.join('، ')}</small></span>{value===city.name&&<Icon name="check"/>}</button>)}
     {!result?.items.length&&<p className="picker-empty" role="status">شهری پیدا نشد.</p>}
    </>}
   </div>
   {result&&result.total>result.pageSize&&<nav className="city-filter-pager" aria-label="صفحه‌بندی شهرها"><button type="button" className="btn btn-sm" disabled={busy||page<=1} onClick={()=>setPage(n=>n-1)}>قبلی</button><small>صفحه {siteNumber(page)} از {siteNumber(Math.ceil(result.total/result.pageSize))}</small><button type="button" className="btn btn-sm" disabled={busy||page*result.pageSize>=result.total} onClick={()=>setPage(n=>n+1)}>بعدی</button></nav>}
  </Dialog>}
 </div>;
}

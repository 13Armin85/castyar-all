"use client";
import {fa} from '@/lib/content';
import {pageNumbers,type Page} from '@/lib/pagination';
export function CollectionPager({data,onPage,busy=false}:{data:Page<unknown>|null;onPage:(page:number)=>void;busy?:boolean}) {
 if(!data)return null;const total=Math.ceil(data.total/data.pageSize);
 return total>1?<nav className="collection-pager" aria-label="صفحه‌بندی">
  <button className="btn" type="button" disabled={busy||data.page<=1} onClick={()=>onPage(data.page-1)}>قبلی</button>
  {pageNumbers(data.page,total).map((n,i)=>n===null?<span key={'gap'+i}>…</span>:<button className={'btn'+(n===data.page?' btn-accent':'')} type="button" disabled={busy} key={n} aria-current={n===data.page?'page':undefined} onClick={()=>onPage(n)}>{fa(n)}</button>)}
  <button className="btn" type="button" disabled={busy||data.page>=total} onClick={()=>onPage(data.page+1)}>بعدی</button>
  <small>{fa(data.total)} مورد</small>
 </nav>:null;
}

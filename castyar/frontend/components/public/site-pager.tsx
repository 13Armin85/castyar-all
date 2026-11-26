import Link from 'next/link';
import {siteNumber,siteQuery,type SiteSearchParams} from '@/lib/public-site';
import {pageNumbers} from '@/lib/pagination';
export function SitePager({path,query,page}:{path:string;query:SiteSearchParams;page:{total:number;page:number;pageSize:number}}) {
 const total=Math.ceil(page.total/page.pageSize),href=(n:number)=>path+'?'+siteQuery({...query,page:String(n)});
 return total>1?<nav className="pager" aria-label="صفحه‌بندی">
  {page.page>1&&<Link prefetch={false} href={href(page.page-1)} aria-label="صفحه قبل">قبلی</Link>}
  {pageNumbers(page.page,total).map((n,i)=>n===null?<span key={'gap'+i} aria-hidden>…</span>:<Link prefetch={false} key={n} href={href(n)} className={n===page.page?'on':''} aria-label={'صفحه '+siteNumber(n)} aria-current={n===page.page?'page':undefined}>{siteNumber(n)}</Link>)}
  {page.page<total&&<Link prefetch={false} href={href(page.page+1)} aria-label="صفحه بعد">بعدی</Link>}
 </nav>:null;
}

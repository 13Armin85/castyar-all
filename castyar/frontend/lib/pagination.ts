export interface Page<T> { items:T[]; total:number; page:number; pageSize:number; counts?:Record<string,number> }
export function pageNumbers(current:number,total:number):(number|null)[] {
  const pages=new Set([1,total,current-1,current,current+1]);
  if(current<=3) {pages.add(2);pages.add(3);pages.add(4)}
  if(current>=total-2) {pages.add(total-1);pages.add(total-2);pages.add(total-3)}
  const sorted=[...pages].filter(n=>n>=1&&n<=total).sort((a,b)=>a-b),out:(number|null)[]=[];
  for(const n of sorted) {if(out.length&&n-(out[out.length-1] as number)>1)out.push(null);out.push(n)}
  return out;
}

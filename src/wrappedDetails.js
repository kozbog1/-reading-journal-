import { getLocalIsoDate } from './yearWrapped.js';
import { splitBookAuthors } from './bookAuthors.js';
const DAY=86400000;
const stamp=s=>Date.parse(s+'T00:00:00Z');
const iso=n=>new Date(n).toISOString().slice(0,10);
const valid=s=>typeof s==='string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(stamp(s)) && iso(stamp(s))===s;
export function buildReadingDetails(year,{books=[],readingLog=[],annualGoals=[]}={},today=getLocalIsoDate(new Date(),'Europe/Budapest')) {
 const start=year+'-01-01', end=year+'-12-31', cutoff=today<end?today:end;
 const logs=new Map();
 for(const row of readingLog) {
  const d=getLocalIsoDate(row.log_date,'Europe/Budapest'), pages=Number(row.pages)||0;
  if(valid(d)&&d>=start&&d<=cutoff&&!logs.has(d)) logs.set(d,Math.max(0,pages));
 }
 const days=[...logs].filter(([,p])=>p>0).sort(([a],[b])=>a.localeCompare(b));
 const pages=days.reduce((a,[,p])=>a+p,0);
 const completed=books.filter(b=>b.status==='elolvasva'&&valid(b.date)&&b.date>=start&&b.date<=end);
 const lengths=completed.map(b=>Number(b.pages)).filter(n=>n>0);
 const totalDays=cutoff<start?0:Math.round((stamp(cutoff)-stamp(start))/DAY)+1;
 const calendar=Array.from({length:12},(_,m)=>Array.from({length:new Date(Date.UTC(year,m+1,0)).getUTCDate()},(_,i)=>{
  const date=year+'-'+String(m+1).padStart(2,'0')+'-'+String(i+1).padStart(2,'0');
  return {date,pages:logs.get(date)||0,future:date>today};
 }));
 let streak=null, run=null;
 for(const [date] of days) {
  if(run && stamp(date)-stamp(run.end)===DAY) {run.end=date;run.days++} else run={start:date,end:date,days:1};
  if(!streak||run.days>streak.days) streak={...run};
 }
 const weekday=Array.from({length:7},()=>({read:0,possible:0}));
 for(let n=0;n<totalDays;n++){const d=iso(stamp(start)+n*DAY);weekday[new Date(stamp(d)).getUTCDay()].possible++;if((logs.get(d)||0)>0)weekday[new Date(stamp(d)).getUTCDay()].read++}
 const maxRate=Math.max(0,...weekday.map(w=>w.possible?w.read/w.possible:0));
 const weekdays=weekday.flatMap((w,i)=>w.possible&&maxRate&&Math.abs(w.read/w.possible-maxRate)<1e-10?[i]:[]);
 const months=calendar.map((ds,i)=>({month:i+1,pages:ds.reduce((a,d)=>a+d.pages,0),days:ds.filter(d=>d.pages>0).length,books:completed.filter(b=>Number(b.date.slice(5,7))===i+1).length}));
 const best=(key)=>{const max=Math.max(0,...months.map(m=>m[key]));return max?months.filter(m=>m[key]===max).map(m=>m.month):[]};
 const records=[];
 const bookRecord=(label,items,key,highest,unit)=>{if(!items.length)return;const value=(highest?Math.max:Math.min)(...items.map(b=>b[key]));records.push({label,value,unit,books:items.filter(b=>b[key]===value)})};
 const known=completed.filter(b=>Number(b.pages)>0);
 bookRecord('Leghosszabb könyv',known,'pages',true,'oldal');bookRecord('Legrövidebb könyv',known,'pages',false,'oldal');
 const timed=completed.filter(b=>valid(b.startDate)&&b.startDate<=b.date).map(b=>({...b,elapsed:Math.round((stamp(b.date)-stamp(b.startDate))/DAY)+1}));
 bookRecord('Leggyorsabb befejezés',timed,'elapsed',false,'nap');bookRecord('Leghosszabb olvasási idő',timed,'elapsed',true,'nap');
 const rated=completed.filter(b=>Number(b.rating)>0);
 bookRecord('Legmagasabb értékelés',rated,'rating',true,'/ 5');bookRecord('Legalacsonyabb értékelés',rated,'rating',false,'/ 5');
 const counts=(values)=>{const map=new Map();for(const v of values.filter(Boolean))map.set(v,(map.get(v)||0)+1);const max=Math.max(0,...map.values());return [...map].filter(([,n])=>n===max).map(([name,count])=>({name,count}))};
 const dailyBest=days.length?Math.max(...days.map(([,p])=>p)):0;
 const weeks=new Map();for(const [d,p] of days){const t=stamp(d),w=new Date(t).getUTCDay();const key=iso(t-((w+6)%7)*DAY);weeks.set(key,(weeks.get(key)||0)+p)}
 const bestWeek=Math.max(0,...weeks.values());
 const goals=annualGoals.filter(g=>Number(g.year)===Number(year)&&Number(g.target)>0).map(g=>{
  const actual=g.unit==='pages'?pages:completed.length,target=Number(g.target);
  const cumulative=g.unit==='pages'?days.map(([date,p])=>[date,p]):completed.slice().sort((a,b)=>a.date.localeCompare(b.date)).map(b=>[b.date,1]);
  let sum=0,reached=null;for(const [d,n] of cumulative){sum+=n;if(sum>=target){reached=d;break}}
  return {...g,target,actual,percent:Math.round(actual/target*100),extra:Math.max(0,actual-target),reached};
 });
 return {pages,days:days.length,books:completed.length,averageDaily:days.length?pages/days.length:null,averageBook:lengths.length?lengths.reduce((a,b)=>a+b,0)/lengths.length:null,
  paperMm:pages/2*0.08,calendar,totalDays,unread:totalDays-days.length,percent:totalDays?days.length/totalDays*100:0,streak,weekdays,months,bestPages:best('pages'),bestBooks:best('books'),bestDays:best('days'),
  records,authors:counts(completed.flatMap(b=>[...new Set(splitBookAuthors(b.author))])),genres:counts(completed.flatMap(b=>[...new Set(b.genres||[])])),
  monthlyRecords:{pages:best('pages'),books:best('books'),maxPages:Math.max(0,...months.map(m=>m.pages)),maxBooks:Math.max(0,...months.map(m=>m.books))},
  dailyRecord:dailyBest?{pages:dailyBest,dates:days.filter(([,p])=>p===dailyBest).map(([d])=>d)}:null,
  weeklyRecord:bestWeek?{pages:bestWeek,dates:[...weeks].filter(([,p])=>p===bestWeek).map(([d])=>d)}:null,goals};
}
export function paperHeight(mm) {
 const [value,unit]=mm>=1000?[mm/1000,'m']:mm>=10?[mm/10,'cm']:[mm,'mm'];
 return {value,unit};
}
export function paperStackGraphic(mm) {
 const height=Math.round(12+84*Math.min(1,Math.log1p(Math.max(0,mm)/10)/Math.log1p(1000/10)));
 const y=108-height;
 return {height,y,svg:`<svg viewBox="0 0 192 120" role="presentation" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><defs><pattern id="paper-lines" width="1" height="3" patternUnits="userSpaceOnUse"><rect width="1" height="3" fill="#fff6e8"/><path d="M0 0H1" stroke="#cbb9d5" stroke-width="1"/></pattern><filter id="paper-shadow" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="3"/></filter></defs><rect x="10" y="106" width="155" height="5" rx="2" fill="#b19acb" opacity=".55" filter="url(#paper-shadow)"/><rect x="10" y="${y}" width="155" height="${height}" fill="url(#paper-lines)" stroke="#d6c6df"/><path d="M173 ${y}h12 M179 ${y}V108 M173 108h12" fill="none" stroke="currentColor" stroke-width="2"/></svg>`};
}
export const formatPaperHeight = value => new Intl.NumberFormat('hu-HU',{maximumFractionDigits:2}).format(value);


// Older archived snapshots may contain totals without the underlying daily log.
export function getWrappedPaperSummary(metrics) {
 const details = metrics?.details;
 const pages = details?.pages ?? (metrics?.coverage?.readingLog ? Number(metrics.loggedPages) : null);
 if (!Number.isFinite(pages) || pages <= 0) return null;
 const days = details?.days ?? (metrics?.coverage?.readingLog ? metrics.readingDays : null);
 const books = details?.books ?? (metrics?.coverage?.completedBooks ? metrics.booksRead : null);
 const lengths = (metrics.completedBooks || metrics.sourceBooks || []).filter(b => b.status !== 'kivansaglista')
   .map(b => Number(b.pages)).filter(n => Number.isFinite(n) && n > 0);
 return {
  ...details, pages, days, books,
  paperMm: pages / 2 * 0.08,
  averageDaily: details?.averageDaily ?? (days > 0 ? pages / days : null),
  averageBook: details?.averageBook ?? (lengths.length ? lengths.reduce((a,b)=>a+b,0)/lengths.length : null)
 };
}

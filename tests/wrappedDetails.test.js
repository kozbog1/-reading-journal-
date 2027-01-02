import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReadingDetails, paperHeight, getWrappedPaperSummary } from '../src/wrappedDetails.js';
import { buildWrappedSlides } from '../src/yearWrapped.js';

test('régi archívumban is megjelenik az oldalak becsült magassága', () => {
 const metrics = {year:2026,loggedPages:24311,readingDays:100,booksRead:20,coverage:{readingLog:true,completedBooks:true}};
 const paper = getWrappedPaperSummary(metrics);
 assert.equal(paper.paperMm,1944.88);
 assert.equal(paperHeight(paper.paperMm).unit,'m'); assert.ok(Math.abs(paperHeight(paper.paperMm).value-1.94488)<1e-10);
 assert.equal(paper.averageDaily,243.11);
 assert.ok(buildWrappedSlides(metrics).some(s=>s.type==='paper' && s.details.pages===24311));
 assert.equal(getWrappedPaperSummary({coverage:{readingLog:false}}),null);
});
test('szökőév, egyedi napok, jövő és sorozatok',()=>{
 const d=buildReadingDetails(2024,{readingLog:[
  {log_date:'2024-02-28',pages:10},{log_date:'2024-02-28',pages:10},
  {log_date:'2024-02-29',pages:20},{log_date:'2024-03-01',pages:5},{log_date:'2024-03-04',pages:99}
 ],books:[{status:'elolvasva',title:'A',date:'2024-02-29',startDate:'2024-02-29',pages:100}]},'2024-03-01');
 assert.equal(d.calendar[1].length,29);
 assert.equal(d.pages,35);assert.equal(d.days,3);assert.equal(d.streak.days,3);
 assert.equal(d.unread,58);assert.equal(d.records.find(r=>r.label==='Leggyorsabb befejezés').value,1);
 assert.equal(paperHeight(1944.88).unit,'m'); assert.ok(Math.abs(paperHeight(1944.88).value-1.94488)<1e-10);
});
test('túlteljesített cél és hiányzó adatok',()=>{
 const books=Array.from({length:3},(_,i)=>({status:'elolvasva',date:'2026-01-0'+(i+1),pages:100}));
 const d=buildReadingDetails(2026,{books,annualGoals:[{year:2026,target:2,unit:'books'}]},'2026-01-04');
 assert.equal(d.goals[0].percent,150);assert.equal(d.goals[0].extra,1);
 assert.equal(d.goals[0].reached,'2026-01-02');
 assert.equal(d.averageDaily,null);
});


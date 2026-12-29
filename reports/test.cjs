const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const rows=Array.from({length:32},(_,i)=>({name:'Unit '+i,late:i,open:1,reopened:2,other:3}));
const grid=rows.map(r=>[r.name,...Array(10).fill(-1),'']);
const date=new Date(Date.now()+10800000).toISOString().slice(0,10);
const body={date,rows,totals:{late:300,open:25,reopened:50,other:75},dryRun:true};
let count=0,fail=false;
const sheet={getLastRow:()=>34,getRange(r,c,h=1,w=1){
 assert.ok(r>=2&&r+h<=34);
 const getValues=()=>grid.slice(r-2,r-2+h).map(a=>a.slice(c-1,c-1+w));
 function setValue(v){
   assert.ok(c===12 || (c===2 && w===(r<27?4:2)));
   count++;grid[r-2].splice(c-1,w,...(Array.isArray(v)?v:[v]));
 }
 return {getValues,getValue:()=>fail?'':getValues()[0][0],setValue,setValues:a=>setValue(a[0])};
}};
const ctx={Date,REPORTS_CONFIG:{mainCount:25,extraCount:7},Utilities:{formatDate:d=>new Date(+d+10800000).toISOString().slice(0,10)},SpreadsheetApp:{openById:()=>({getSheetByName:()=>sheet}),flush(){}}};
vm.runInNewContext(fs.readFileSync(__dirname+'/Reports.gs','utf8'),ctx);
const run=b=>ctx.reportsApply_(b);
assert.equal(run(body).matchedRows,32);
for(const change of [b=>b.rows.pop(),b=>b.rows[0]=b.rows[1],b=>b.rows[2].name='missing',b=>b.totals.open++,b=>b.rows[26].late=-1]){
 const b=structuredClone(body);change(b);assert.throws(()=>run(b));
}
assert.equal(count,0);
body.dryRun=false;
fail=true;assert.throws(()=>run(body));assert.equal(grid[0][1],-1);fail=false;
assert.equal(run(body).verified,true);
assert.ok(grid.slice(25).every(r=>r[3]===-1&&r[4]===-1));
console.log('Sheet safeguards passed');


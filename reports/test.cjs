const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const context = {Utilities:{formatDate:()=> 'today'}, SpreadsheetApp:{flush(){}}};
vm.runInNewContext(fs.readFileSync(__dirname+'/Reports.gs','utf8'),context);
const entities = Array.from({length:32},(_,i)=>({name:'جهة '+i,row:i+2,sub:i<4}));
const config = {entities,nameKey:'name',fields:{B:'b',C:'c',D:'d',E:'e',L:'l'}};
const grid = entities.map(e=>[e.name,...Array(11).fill(90)]);
const sheet = {getRange(...a){assert.deepEqual(a,[2,1,32,12]);return {getValues:()=>structuredClone(grid)}}};
const body = {date:'today',dryRun:true,rows:entities.map(e=>({name:'بلدية محافظة '+e.name,b:'١',c:2,d:3,e:4,l:5})).reverse(),
  totals:{b:32,c:64,d:96,e:128,l:160}};
const run = (b,commit=()=>assert.fail())=>context.executeReport(b,config,sheet,commit);
assert.equal(run(body).matchedRows,32);
body.dryRun=false;
for (const [edit,code] of [
  [b=>b.rows.pop(),'ROW_COUNT'],[b=>b.rows[1]=b.rows[0],'DUPLICATE'],
  [b=>b.rows[0].name='unknown','NAME'],[b=>b.totals.b++,'TOTALS'],
  [b=>b.rows[0].c=null,'VALUE'],[b=>b.date='old','STALE']]){
  const b=structuredClone(body);edit(b);assert.throws(()=>run(b),e=>e===code);
}
assert.throws(()=>run(body,()=>{}),e=>e==='VERIFY');
assert.equal(run(body,writes=>{
  assert.equal(writes.length,152);
  for(const w of writes){
    assert.ok(w.row>=2 && w.row<34 && [2,3,4,5,12].includes(w.index));
    assert.ok(w.row>=6 || ![4,5].includes(w.index));
    grid[w.row-2][w.index-1]=w.value;
  }
}).verified,true);
console.log('Sheet safeguards passed');

import test from 'node:test';
import assert from 'node:assert/strict';
import {createDb} from '../scripts/local-db.mjs';
import {migrate} from '../scripts/migrate-paid.mjs';
import {withPaidRecords} from '../server/paid-records.mjs';
import application from '../server/application.mjs';
function destination() {
  let current=null;
  return {read:async()=>structuredClone(current),save:async(revision,records)=>{
    if (revision!==(current?.revision||0)) throw Object.assign(Error('conflict'),{status:409});
    current={revision:revision+1,records:structuredClone(records)};
  }};
}
function operation(path,body) {
  return db=>application.fetch(new Request('https://example.invalid/api/'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','oai-authenticated-user-id':'qa'},body:body&&JSON.stringify(body)}),{DB:db});
}
test('transfer and reopen with original ids, categories, cents and ownership; reject overwrite',async()=>{
 const source=createDb();const client=destination();
 try{
   source.sqlite.exec("insert into owners values('o','Dono','dono','teal'); insert into vehicles(id,name,plate,purchase,purchased_at,owner_id) values('v','Carro','QA',558900,'2026-10-10','o'); insert into entries values('e','v','expense','Vaga',4700,'2026-11-01','Mensal');");
   assert.equal((await migrate(source.sqlite,client)).verified,true);
   assert.equal((await migrate(source.sqlite,client)).vehicles,1);
   const run=(path,input)=>withPaidRecords(client,()=>createDb(),!!input,operation(path,input));
   const data=await (await run('data')).json();
   assert.equal(data.owners[0].id,'o');assert.equal(data.vehicles[0].owner_id,'o');
   assert.equal(data.vehicles[0].purchase,558900);assert.deepEqual(data.entries[0],{id:'e',vehicle_id:'v',kind:'expense',category:'Vaga',amount:4700,date:'2026-11-01',description:'Mensal'});
   assert.equal((await run('entry',{vehicle_id:'v',kind:'income',amount:12345,date:'2026-12-04',description:''})).status,200);
   assert.equal((await (await run('data')).json()).entries.length,2);
   await assert.rejects(migrate(source.sqlite,client),/divergente/);
   const results=await Promise.allSettled([run('company',{company:'A'}),run('company',{company:'B'})]);
   assert.equal(results.filter(r=>r.status==='rejected'&&r.reason.status===409).length,1);
 }finally{source.sqlite.close();}
});

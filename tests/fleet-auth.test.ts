import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {registerHooks} from 'node:module';
const hooks=registerHooks({resolve(specifier,context,next){return next(specifier==='next/headers'?'next/headers.js':specifier,context);}});
const fleet=await import('../lib/fleet-auth.ts');
const original=await import('../lib/cloud-auth.ts');hooks.deregister();
function context(){
 const names=['ANOTA_STORAGE','SUPABASE_URL','SUPABASE_ANON_KEY','ANOTA_MANAGER_USER_IDS','ANOTA_FLEET_AUTH_URL','ANOTA_FLEET_BRIDGE_SECRET','ANOTA_FLEET_LOGIN_EMAIL','ANOTA_FLEET_DATA_OWNER_ID','ANOTA_FLEET_AUTH_KEY','ANOTA_FLEET_AUTH_USER_ID','ANOTA_WHATSAPP_ENCRYPTION_KEY'];
 const saved=Object.fromEntries(names.map(k=>[k,process.env[k]])),fetch=globalThis.fetch,g=globalThis as unknown as {anotaDb?:DatabaseSync;anotaInvitationsReady?:boolean},previous=g.anotaDb,ready=g.anotaInvitationsReady,db=new DatabaseSync(':memory:'),owner=randomUUID();
 g.anotaDb=db;g.anotaInvitationsReady=false;
 delete process.env.ANOTA_FLEET_AUTH_KEY;delete process.env.ANOTA_FLEET_AUTH_USER_ID;
 Object.assign(process.env,{ANOTA_STORAGE:'supabase',SUPABASE_URL:'https://original-blocked.example.invalid',SUPABASE_ANON_KEY:'synthetic-original-key',ANOTA_WHATSAPP_ENCRYPTION_KEY:'synthetic-private-session-key-at-least-32',ANOTA_MANAGER_USER_IDS:owner,ANOTA_FLEET_AUTH_URL:'https://aaaaaaaaaaaaaaaaaaaa.supabase.co',ANOTA_FLEET_BRIDGE_SECRET:'s'.repeat(43),ANOTA_FLEET_LOGIN_EMAIL:'fleet-owner@example.invalid',ANOTA_FLEET_DATA_OWNER_ID:owner});
 const identity={email:process.env.ANOTA_FLEET_LOGIN_EMAIL!,version:'v'.repeat(43)},calls:{action:string;password?:string}[]=[];
 globalThis.fetch=async(input,init)=>{const url=new URL(String(input));assert.equal(url.href,process.env.ANOTA_FLEET_AUTH_URL+'/functions/v1/minha-frota-private-auth');assert.equal(new Headers(init?.headers).get('x-minha-frota-key'),'s'.repeat(43));assert.equal(init?.redirect,'error');assert.equal(init?.method,'POST');const body=JSON.parse(String(init?.body));assert.ok(['verify','status'].includes(body.action));calls.push(body);return Response.json(identity);};
 return {db,owner,identity,calls,restore(){globalThis.fetch=fetch;db.close();g.anotaDb=previous;g.anotaInvitationsReady=ready;for(const k of names){if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];}}};
}
test('frota usa somente a função privada e preserva o titular original sem conta do site',async()=>{
 const c=context();try{
  const own=await fleet.loginFleet(c.identity.email,'Test1234');assert.match(own.token,/^[A-Za-z0-9_-]{43}$/);assert.equal(own.user.id,c.owner);assert.equal((await fleet.fleetSession(own.token)).id,c.owner);
  assert.deepEqual(c.calls.map(v=>v.action),['verify','status']);assert.equal(c.calls[1].password,undefined);
  assert.equal(c.db.prepare("SELECT name FROM sqlite_master WHERE name='cloud_sessions'").get(),undefined);
  const row=c.db.prepare('SELECT * FROM fleet_private_sessions').get();assert.ok(!JSON.stringify(row).includes(own.token));assert.ok(!JSON.stringify(row).includes('Test1234'));
 }finally{c.restore();}
});
test('outro e-mail, conta do site e identidade divergente não recebem a frota',async()=>{
 const c=context();try{
  await assert.rejects(()=>fleet.loginFleet('other@example.invalid','Test1234'),(e:any)=>e.status===401);assert.equal(c.calls.length,0);
  c.identity.email='other@example.invalid';await assert.rejects(()=>fleet.loginFleet(process.env.ANOTA_FLEET_LOGIN_EMAIL!,'Test1234'),(e:any)=>e.status===503);
  assert.equal(c.db.prepare("SELECT name FROM sqlite_master WHERE name='fleet_private_sessions'").get(),undefined);
 }finally{c.restore();}
});
test('sessão da frota não concede sessão geral nem aceita cookie do Anotaí',async()=>{
 const c=context();try{
  const general=original.createCloudSession({access_token:'synthetic-access',refresh_token:'synthetic-refresh',expires_in:3600,user:{id:c.owner,email:c.identity.email}}),own=await fleet.loginFleet(c.identity.email,'Test1234');c.calls.length=0;
  await assert.rejects(()=>fleet.fleetSession(general.token),(e:any)=>e.status===401);await assert.rejects(()=>original.cloudSession(own.token),(e:any)=>e.status===401);assert.equal(c.calls.length,0);
 }finally{c.restore();}
});
test('troca do destino, ponte, e-mail ou titular invalida sessão antes de enviar segredo',async()=>{
 const c=context();try{
  const own=await fleet.loginFleet(c.identity.email,'Test1234');c.calls.length=0;
  for(const [name,value] of [['ANOTA_FLEET_AUTH_URL','https://bbbbbbbbbbbbbbbbbbbb.supabase.co'],['ANOTA_FLEET_BRIDGE_SECRET','k'.repeat(43)],['ANOTA_FLEET_LOGIN_EMAIL','changed@example.invalid']]){const before=process.env[name];process.env[name]=value;await assert.rejects(()=>fleet.fleetSession(own.token),(e:any)=>e.status===401);process.env[name]=before;}
  process.env.ANOTA_FLEET_DATA_OWNER_ID=randomUUID();process.env.ANOTA_MANAGER_USER_IDS=process.env.ANOTA_FLEET_DATA_OWNER_ID;await assert.rejects(()=>fleet.fleetSession(own.token),(e:any)=>e.status===401);assert.equal(c.calls.length,0);
 }finally{c.restore();}
});
test('alterar a credencial privada revoga sessões e logout só encerra a sessão pedida',async()=>{
 const c=context();try{
  const first=await fleet.loginFleet(c.identity.email,'Test1234'),second=await fleet.loginFleet(c.identity.email,'Test1234');c.calls.length=0;
  await fleet.logoutFleet(first.token);assert.equal(c.calls.length,0);await assert.rejects(()=>fleet.fleetSession(first.token),(e:any)=>e.status===401);assert.equal((await fleet.fleetSession(second.token)).id,c.owner);
  c.identity.version='w'.repeat(43);await assert.rejects(()=>fleet.fleetSession(second.token),(e:any)=>e.status===401);assert.equal(c.db.prepare('SELECT count(*) as n FROM fleet_private_sessions').get()?.n,0);
 }finally{c.restore();}
});
test('configuração incompleta, gestor revogado, sessão vencida e provedor indisponível falham fechados',async()=>{
 const c=context();try{
  delete process.env.ANOTA_FLEET_BRIDGE_SECRET;assert.equal(fleet.independentFleetAuth(),true);await assert.rejects(()=>fleet.loginFleet(c.identity.email,'Test1234'),(e:any)=>e.status===503);assert.equal(c.calls.length,0);
  process.env.ANOTA_FLEET_BRIDGE_SECRET='s'.repeat(43);process.env.ANOTA_MANAGER_USER_IDS=randomUUID();await assert.rejects(()=>fleet.loginFleet(c.identity.email,'Test1234'),(e:any)=>e.status===403);
  process.env.ANOTA_MANAGER_USER_IDS=c.owner;const own=await fleet.loginFleet(c.identity.email,'Test1234');c.db.prepare('UPDATE fleet_private_sessions SET expires=0').run();await assert.rejects(()=>fleet.fleetSession(own.token),(e:any)=>e.status===401);
  for(const status of [401,402,403,429,503]){globalThis.fetch=async()=>Response.json({private:'diagnostic'},{status});await assert.rejects(()=>fleet.loginFleet(c.identity.email,'Test1234'),(e:any)=>e.status===(status===401?401:status===429?429:503)&&!e.message.includes('diagnostic'));}
 }finally{c.restore();}
});

test('login privado aceita somente senhas de 4 a 12 caracteres sem chamar o provedor fora do limite',async()=>{
 const c=context();try{for(const password of ['abc','x'.repeat(13)])await assert.rejects(()=>fleet.loginFleet(c.identity.email,password),(e:any)=>e.status===401);assert.equal(c.calls.length,0);for(const password of ['Ab12','Ab1234567890'])assert.equal((await fleet.loginFleet(c.identity.email,password)).user.id,c.owner);}finally{c.restore();}
});

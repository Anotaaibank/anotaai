import test from 'node:test';
import assert from 'node:assert/strict';
import {createDatabaseCredentialStore,type FleetCredential} from '../fleet-auth-edge/handler.ts';
import {createHash,randomBytes} from 'node:crypto';
import {registerHooks} from 'node:module';
import {DatabaseSync} from 'node:sqlite';
const hooks=registerHooks({resolve(s,c,next){return next(s==='next/headers'?'next/headers.js':s,c);}});
const {activateFleet}=await import('../lib/fleet-auth.ts');
hooks.deregister();
const {createFleetAuthHandler}=await import('../fleet-auth-edge/handler.ts');

test('ativação privada é atômica, não troca senha existente e exige a ponte antes de acessar banco',async()=>{
 const key=randomBytes(32).toString('base64url'),email='fleet@example.invalid';
 let credential:FleetCredential|null=null,reads=0;
 const handler=createFleetAuthHandler(()=>JSON.stringify({mode:'database',bridgeKey:key,email}),{
  async get(){reads++;return credential;},
  async initialize(value){if(credential)return false;credential=value;return true;}
 });
 const call=(action:string,extra:object={},bridge=key)=>handler(new Request('https://example.invalid',{method:'POST',headers:{'Content-Type':'application/json','x-minha-frota-key':bridge},body:JSON.stringify({action,...extra})}));
 assert.equal((await call('status',{},'x'.repeat(43))).status,403);assert.equal(reads,0);
 assert.equal((await call('status')).status,404);
 assert.equal((await call('initialize',{email:'wrong@example.invalid',passwordHash:'pbkdf2_sha256$600000$'+'a'.repeat(22)+'$'+'b'.repeat(43)})).status,400);
 const encoded='pbkdf2_sha256$600000$'+'a'.repeat(22)+'$'+'b'.repeat(43);
 const responses=await Promise.all([call('initialize',{email,passwordHash:encoded}),call('initialize',{email,passwordHash:encoded})]);
 assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
 assert.equal((await call('initialize',{email,passwordHash:encoded.slice(0,-1)+'c'})).status,409);
 assert.equal(credential!.passwordHash,encoded);
 assert.equal((await call('verify',{email,password:'Wrong123'})).status,401);
});

test('acesso ao banco usa somente RPCs fixas e mantém a chave do projeto no servidor da função',async()=>{
 const calls:string[]=[],env=(name:string)=>({SUPABASE_URL:'https://aaaaaaaaaaaaaaaaaaaa.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'synthetic-platform-key'}[name]);
 const send:typeof fetch=async(input,init)=>{calls.push(String(input));assert.equal(new Headers(init?.headers).get('apikey'),'synthetic-platform-key');assert.equal(init?.redirect,'error');return Response.json(calls.length===1?[]:false);};
 const store=createDatabaseCredentialStore(env,send);
 assert.equal(await store.get(),null);assert.equal(await store.initialize({email:'fleet@example.invalid',passwordHash:'synthetic'}),false);
 assert.deepEqual(calls,['https://aaaaaaaaaaaaaaaaaaaa.supabase.co/rest/v1/rpc/minha_frota_private_read','https://aaaaaaaaaaaaaaaaaaaa.supabase.co/rest/v1/rpc/minha_frota_private_initialize']);
 const broken=createDatabaseCredentialStore(env,async()=>Response.json({message:'private-diagnostic'},{status:500}));
 await assert.rejects(()=>broken.get(),e=>e instanceof Error&&!e.message.includes('private-diagnostic'));
});

test('ativação verifica senha real, preserva o titular e recusa link errado, vencido ou tentativa de redefinição',async()=>{
 const names=['ANOTA_FLEET_AUTH_URL','ANOTA_FLEET_BRIDGE_SECRET','ANOTA_FLEET_LOGIN_EMAIL','ANOTA_FLEET_DATA_OWNER_ID','ANOTA_MANAGER_USER_IDS','ANOTA_FLEET_SETUP_TOKEN_HASH','ANOTA_FLEET_SETUP_EXPIRES_AT'];
 const saved=Object.fromEntries(names.map(n=>[n,process.env[n]])),send=globalThis.fetch;
 const runtime=globalThis as unknown as {anotaDb?:DatabaseSync;anotaInvitationsReady?:boolean},old=runtime.anotaDb,ready=runtime.anotaInvitationsReady,db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE limits(key TEXT PRIMARY KEY,count INTEGER NOT NULL,start INTEGER NOT NULL)');runtime.anotaDb=db;runtime.anotaInvitationsReady=false;
 const token=randomBytes(32).toString('base64url'),owner='11111111-1111-4111-8111-111111111111',email='fleet@example.invalid',bridge=randomBytes(32).toString('base64url');
 Object.assign(process.env,{ANOTA_FLEET_AUTH_URL:'https://aaaaaaaaaaaaaaaaaaaa.supabase.co',ANOTA_FLEET_BRIDGE_SECRET:bridge,ANOTA_FLEET_LOGIN_EMAIL:email,ANOTA_FLEET_DATA_OWNER_ID:owner,ANOTA_MANAGER_USER_IDS:owner,ANOTA_FLEET_SETUP_TOKEN_HASH:createHash('sha256').update(token).digest('hex'),ANOTA_FLEET_SETUP_EXPIRES_AT:new Date(Date.now()+600000).toISOString()});
 let credential:FleetCredential|null=null,calls=0;
 const handler=createFleetAuthHandler(()=>JSON.stringify({mode:'database',bridgeKey:bridge,email}),{async get(){return credential;},async initialize(v){if(credential)return false;credential=v;return true;}});
 globalThis.fetch=async(input,init)=>{assert.equal(String(input),process.env.ANOTA_FLEET_AUTH_URL+'/functions/v1/minha-frota-private-auth');calls++;return handler(new Request(String(input),init));};
 try{
  await assert.rejects(()=>activateFleet('wrong','Ab12'),(e:any)=>e.status===403);assert.equal(calls,0);
  process.env.ANOTA_FLEET_SETUP_EXPIRES_AT=new Date(0).toISOString();await assert.rejects(()=>activateFleet(token,'Ab12'),(e:any)=>e.status===403);assert.equal(calls,0);
  process.env.ANOTA_FLEET_SETUP_EXPIRES_AT=new Date(Date.now()+600000).toISOString();
  await assert.rejects(()=>activateFleet(token,'abc'),(e:any)=>e.status===400);
  const session=await activateFleet(token,'Ab12');assert.equal(session.user.id,owner);assert.equal(calls,2);assert.match(credential!.passwordHash,/^pbkdf2_sha256/);assert.ok(!credential!.passwordHash.includes('Ab12'));
  const hash=credential!.passwordHash;await assert.rejects(()=>activateFleet(token,'Different1'),(e:any)=>e.status===401);assert.equal(credential!.passwordHash,hash);
  assert.equal((await activateFleet(token,'Ab12')).user.id,owner);
 }finally{
  globalThis.fetch=send;db.close();runtime.anotaDb=old;runtime.anotaInvitationsReady=ready;
  for(const n of names){if(saved[n]===undefined)delete process.env[n];else process.env[n]=saved[n];}
 }
});

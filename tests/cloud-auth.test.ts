import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID,scryptSync} from 'node:crypto';
import {registerHooks} from 'node:module';
import type {CloudTokens} from '../lib/cloud-auth.ts';
const cloudHooks=registerHooks({resolve(specifier,context,next){return next(specifier==='next/headers'?'next/headers.js':specifier,context);}});
const {createCloudSession,cloudSession,loginCloud,logoutCloud}=await import('../lib/cloud-auth.ts');
cloudHooks.deregister();
function context(){
 const names=['ANOTA_STORAGE','SUPABASE_URL','SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY','ANOTA_WHATSAPP_ENCRYPTION_KEY'];
 const env=Object.fromEntries(names.map(key=>[key,process.env[key]])),fetch=globalThis.fetch,global=globalThis as unknown as {anotaDb?:DatabaseSync;anotaInvitationsReady?:boolean},oldDb=global.anotaDb,oldReady=global.anotaInvitationsReady,db=new DatabaseSync(':memory:');
 global.anotaDb=db;global.anotaInvitationsReady=false;
 Object.assign(process.env,{ANOTA_STORAGE:'supabase',SUPABASE_URL:'https://cloud.example',SUPABASE_ANON_KEY:'synthetic-anon',SUPABASE_SERVICE_ROLE_KEY:'synthetic-service',ANOTA_WHATSAPP_ENCRYPTION_KEY:'synthetic-cloud-session-key-1234567890'});
 return {db,restore(){globalThis.fetch=fetch;db.close();global.anotaDb=oldDb;global.anotaInvitationsReady=oldReady;for(const key of names){if(env[key]===undefined)delete process.env[key];else process.env[key]=env[key];}}};
}
test('sessão cloud guarda tokens cifrados, renova uma vez em concorrência e encerra ao sair',async()=>{
 const c=context();try{
  const id=randomUUID(),tokens:CloudTokens={access_token:'synthetic-access-old',refresh_token:'synthetic-refresh',expires_in:-1,user:{id,email:'session@example.invalid',user_metadata:{name:'Sessão de teste'}}};
  const session=createCloudSession(tokens);assert.match(session.token,/^[A-Za-z0-9_-]{43}$/);
  const stored=c.db.prepare('SELECT cipher FROM cloud_sessions').get() as {cipher:string};assert.equal(stored.cipher.includes(tokens.access_token),false);assert.equal(stored.cipher.includes(tokens.refresh_token),false);
  let refreshed=0,revoked=0;
  globalThis.fetch=async(url,init)=>{const path=new URL(String(url)).pathname;
   if(path.endsWith('/token')){refreshed++;await new Promise(done=>setTimeout(done,10));return Response.json({...tokens,access_token:'synthetic-access-new',refresh_token:'synthetic-refresh-new',expires_in:3600});}
   if(path.endsWith('/user')){assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer synthetic-access-new');return Response.json(tokens.user);}
   if(path.endsWith('/logout')){assert.equal(new URL(String(url)).searchParams.get('scope'),'local');revoked++;return new Response(null,{status:204});}throw Error('Unexpected request');};
  const concurrent=await Promise.all([cloudSession(session.token),cloudSession(session.token),cloudSession(session.token)]);assert.equal(refreshed,1);assert.ok(concurrent.every(value=>value.user.id===id));
  await logoutCloud(session.token);assert.equal(revoked,1);await assert.rejects(()=>cloudSession(session.token),/expirou/);
 }finally{c.restore();}
});
test('sair de um dispositivo preserva a renovação da outra sessão do casal',async()=>{
 const c=context();try{
  const user={id:randomUUID(),email:'couple@example.invalid'},first=createCloudSession({access_token:'access-one',refresh_token:'refresh-one',expires_in:3600,user}),second=createCloudSession({access_token:'access-two',refresh_token:'refresh-two',expires_in:-1,user});
  const revoked=new Set<string>();let refreshed=0;
  globalThis.fetch=async(url,init)=>{const u=new URL(String(url));
   if(u.pathname.endsWith('/logout')){assert.equal(u.searchParams.get('scope'),'local');assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer access-one');revoked.add('refresh-one');return new Response(null,{status:204});}
   if(u.pathname.endsWith('/token')){const input=JSON.parse(String(init?.body));assert.equal(input.refresh_token,'refresh-two');assert.equal(revoked.has(input.refresh_token),false);refreshed++;return Response.json({access_token:'access-two-new',refresh_token:'refresh-two-new',expires_in:3600,user});}
   if(u.pathname.endsWith('/user')){assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer access-two-new');return Response.json(user);}throw Error('Unexpected request');};
  await logoutCloud(first.token);await assert.rejects(()=>cloudSession(first.token),/expirou/);
  assert.equal((await cloudSession(second.token)).user.id,user.id);assert.equal(refreshed,1);assert.equal((c.db.prepare('SELECT count(*) AS total FROM cloud_sessions').get() as {total:number}).total,1);
 }finally{c.restore();}
});
test('renovação não pode trocar o dono da sessão',async()=>{
 const c=context();try{
  const tokens:CloudTokens={access_token:'synthetic-access',refresh_token:'synthetic-refresh',expires_in:-1,user:{id:randomUUID(),email:'owner@example.invalid'}},session=createCloudSession(tokens);
  globalThis.fetch=async()=>Response.json({...tokens,expires_in:3600,user:{...tokens.user,id:randomUUID()}});
  await assert.rejects(()=>cloudSession(session.token),/inválida/);
 }finally{c.restore();}
});
test('senha local migra só depois da verificação e não permite tomar uma conta com outro e-mail',async()=>{
 const c=context();try{
  const id=randomUUID(),password='synthetic-password-123',salt='01'.repeat(16),hash=salt+':'+scryptSync(password,salt,64).toString('hex');let updates=0,grants=0,cleared=0;
  globalThis.fetch=async(url,init)=>{const u=new URL(String(url));
   if(u.pathname.endsWith('/anota_legacy_login'))return Response.json({user_id:id,email:'legacy@example.invalid',password_hash:hash});
   if(u.pathname.endsWith('/anota_clear_legacy_login')){cleared++;return new Response(null,{status:204});}
   if(u.pathname.endsWith('/token')){grants++;return updates?Response.json({access_token:'synthetic-access',refresh_token:'synthetic-refresh',expires_in:3600,user:{id,email:'legacy@example.invalid'}}):Response.json({code:'invalid_credentials'}, {status:400});}
   if(u.pathname.endsWith('/admin/users/'+id)){if(init?.method==='PUT'){updates++;return Response.json({id,email:'legacy@example.invalid'});}return Response.json({id,email:'legacy@example.invalid'});}throw Error('Unexpected request');};
  await assert.rejects(()=>loginCloud('legacy@example.invalid','incorrect-password'),/inválidos/);assert.equal(updates,0);
  const tokens=await loginCloud('legacy@example.invalid',password);assert.equal(tokens.user.id,id);assert.equal(updates,1);assert.equal(cleared,1);assert.equal(grants,3);
 }finally{c.restore();}
});


test('bloqueio do provedor e indisponibilidade não consultam legado nem alteram credenciais',async()=>{
 const c=context();try{
  for(const status of [402,429,500,503]){
   let calls=0;
   globalThis.fetch=async(url)=>{calls++;assert.ok(new URL(String(url)).pathname.endsWith('/token'));return Response.json({message:'private upstream diagnostic'},{status});};
   await assert.rejects(()=>loginCloud('owner@example.invalid','synthetic-password'),(error:any)=>{
    assert.equal(error.status,status===429?429:503);assert.doesNotMatch(error.message,/private upstream|senha inválidos/);return true;
   });assert.equal(calls,1);
  }
  globalThis.fetch=async()=>{throw Error('private network diagnostic');};
  await assert.rejects(()=>loginCloud('owner@example.invalid','synthetic-password'),(error:any)=>error.status===503&&!error.message.includes('private network'));
 }finally{c.restore();}
});

test('conta não confirmada não dispara migração de senha',async()=>{
 const c=context();try{
  let calls=0;globalThis.fetch=async()=>{calls++;return Response.json({code:'email_not_confirmed'},{status:400});};
  await assert.rejects(()=>loginCloud('owner@example.invalid','synthetic-password'),/Confirme seu e-mail/);assert.equal(calls,1);
 }finally{c.restore();}
});

test('restrição do provedor preserva a sessão sem tratá-la como expirada',async()=>{
 const c=context();try{
  for(const expires_in of [-1,3600]){
   const session=createCloudSession({access_token:'synthetic-access',refresh_token:'synthetic-refresh',expires_in,user:{id:randomUUID(),email:'owner@example.invalid'}});
   const before=c.db.prepare('SELECT cipher FROM cloud_sessions ORDER BY rowid DESC LIMIT 1').get() as {cipher:string};
   globalThis.fetch=async()=>Response.json({message:'restricted'},{status:402});
   await assert.rejects(()=>cloudSession(session.token),(error:any)=>error.status===503&&!error.message.includes('expirou'));
   const after=c.db.prepare('SELECT cipher FROM cloud_sessions ORDER BY rowid DESC LIMIT 1').get() as {cipher:string};assert.equal(after.cipher,before.cipher);
  }
 }finally{c.restore();}
});

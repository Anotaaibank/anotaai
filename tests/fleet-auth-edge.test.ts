import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,pbkdf2Sync} from 'node:crypto';
import {createFleetAuthHandler} from '../fleet-auth-edge/handler.ts';
const password='Test1234',salt=randomBytes(16),key=randomBytes(32).toString('base64url');
const config={bridgeKey:key,email:'fleet@example.invalid',passwordHash:'pbkdf2_sha256$600000$'+salt.toString('base64url')+'$'+pbkdf2Sync(password,salt,600000,32,'sha256').toString('base64url')};
function request(body:unknown,secret=key){return new Request('https://example.invalid/private-auth',{method:'POST',headers:{'Content-Type':'application/json','x-minha-frota-key':secret},body:JSON.stringify(body)});}
test('função privada exige chave própria e ignora tokens do site',async()=>{
 const handler=createFleetAuthHandler(()=>JSON.stringify(config));
 const blocked=await handler(request({action:'verify',email:config.email,password},'wrong-key'));assert.equal(blocked.status,403);assert.equal(blocked.headers.get('Access-Control-Allow-Origin'),null);
 const site=new Request('https://example.invalid',{method:'POST',headers:{Authorization:'Bearer synthetic-site-token','Content-Type':'application/json'},body:JSON.stringify({action:'status'})});assert.equal((await handler(site)).status,403);
 assert.equal((await handler(new Request('https://example.invalid'))).status,405);
 assert.equal((await createFleetAuthHandler(()=>undefined)(request({action:'status'}))).status,503);
});
test('função verifica hash forte com sal, nunca retorna senha, hash ou segredo',async()=>{
 const handler=createFleetAuthHandler(()=>JSON.stringify(config));
 for(const input of [{email:config.email,password:'Wrong123'},{email:'other@example.invalid',password}])assert.equal((await handler(request({action:'verify',...input}))).status,401);
 const response=await handler(request({action:'verify',email:config.email,password}));assert.equal(response.status,200);assert.equal(response.headers.get('Cache-Control'),'no-store');const identity=await response.json();assert.equal(identity.email,config.email);assert.match(identity.version,/^[A-Za-z0-9_-]{43}$/);assert.deepEqual(Object.keys(identity).sort(),['email','version']);
 const status=await (await handler(request({action:'status'}))).json();assert.deepEqual(status,identity);
 const changed=createFleetAuthHandler(()=>JSON.stringify({...config,passwordHash:config.passwordHash.slice(0,-1)+(config.passwordHash.endsWith('A')?'B':'A')}));assert.notEqual((await (await changed(request({action:'status'}))).json()).version,identity.version);
});
test('função limita corpo, rejeita ações extras e não usa fetch nem banco do projeto pago',async()=>{
 const fetch=globalThis.fetch;globalThis.fetch=async()=>{throw Error('Network access forbidden');};
 try{const handler=createFleetAuthHandler(()=>JSON.stringify(config));assert.equal((await handler(request({action:'admin'}))).status,400);assert.equal((await handler(request({action:'verify',password:'x'.repeat(3000)}))).status,400);assert.equal((await handler(request({action:'status'}))).status,200);}finally{globalThis.fetch=fetch;}
});

test('verificador privado valida os dois limites da senha de 4 a 12 caracteres',async()=>{
 for(const password of ['Ab12','Ab1234567890']){const hash='pbkdf2_sha256$600000$'+salt.toString('base64url')+'$'+pbkdf2Sync(password,salt,600000,32,'sha256').toString('base64url');const handler=createFleetAuthHandler(()=>JSON.stringify({...config,passwordHash:hash}));assert.equal((await handler(request({action:'verify',email:config.email,password}))).status,200);for(const invalid of ['abc','x'.repeat(13)])assert.equal((await handler(request({action:'verify',email:config.email,password:invalid}))).status,401);}
});

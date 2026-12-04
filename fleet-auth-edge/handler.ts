 // Credentials for this app live in its own private schema, never in Supabase Auth.
export type FleetCredential={email:string;passwordHash:string};
export type FleetCredentialStore={get():Promise<FleetCredential|null>;initialize(value:FleetCredential):Promise<boolean>};
type Settings={bridgeKey:string;email:string;passwordHash?:string;mode?:'database'};
const pattern=/^pbkdf2_sha256\$600000\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/;
const encoder=new TextEncoder();
const bytes=(s:string)=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const base64url=(value:ArrayBuffer)=>btoa(String.fromCharCode(...new Uint8Array(value))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const equal=(a:Uint8Array,b:Uint8Array)=>{let difference=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)difference|=(a[i]||0)^(b[i]||0);return difference===0;};
const hash=async(value:string)=>new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value)));
const reply=(status:number,data:unknown)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
function settings(raw:string|undefined):Settings{
 const value=JSON.parse(raw||'null') as Settings;
 if(!value||! /^[A-Za-z0-9_-]{43}$/.test(value.bridgeKey)||typeof value.email!=='string'||value.email!==value.email.trim().toLowerCase()||value.email.length>254||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email)||(value.mode!=='database'&&!pattern.test(value.passwordHash||'')))throw Error('Unconfigured');
 return value;
}
async function limitedBody(request:Request){
 if(!request.body)throw Error('Empty body');
 const reader=request.body.getReader(),parts:Uint8Array[]=[];let size=0;
 try{for(;;){const item=await reader.read();if(item.done)break;size+=item.value.byteLength;if(size>2048)throw Error('Body too large');parts.push(item.value);}}
 finally{await reader.cancel();reader.releaseLock();}
 const buffer=new Uint8Array(size);let offset=0;for(const part of parts){buffer.set(part,offset);offset+=part.length;}
 return JSON.parse(new TextDecoder().decode(buffer)) as Record<string,unknown>;
}
// This store calls only two fixed RPCs. The platform key stays inside this function;
// it is never returned to or configured in the Anotai server/browser.
export function createDatabaseCredentialStore(readEnv:(name:string)=>string|undefined,send:typeof fetch=fetch):FleetCredentialStore{
 async function rpc(name:string,input:unknown){
  const origin=readEnv('SUPABASE_URL')||'',key=readEnv('SUPABASE_SERVICE_ROLE_KEY')||'';
  if(!/^https:\/\/[a-z]{20}\.supabase\.co\/?$/.test(origin)||!key)throw Error('Unavailable');
  const response=await send(origin.replace(/\/$/,'')+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(input),redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error('Unavailable');
  return response.json();
 }
 return {
  async get(){const rows=await rpc('minha_frota_private_read',{});if(!Array.isArray(rows)||rows.length>1)throw Error('Unavailable');if(!rows.length)return null;const row=rows[0];if(typeof row.email!=='string'||!pattern.test(row.password_hash||''))throw Error('Unavailable');return {email:row.email,passwordHash:row.password_hash};},
  async initialize(value){const result=await rpc('minha_frota_private_initialize',{p_email:value.email,p_password_hash:value.passwordHash});if(typeof result!=='boolean')throw Error('Unavailable');return result;}
 };
}
export function createFleetAuthHandler(readSecret:()=>string|undefined,store?:FleetCredentialStore){
 return async(request:Request):Promise<Response>=>{
  if(request.method!=='POST')return reply(405,{error:'Method not allowed'});
  let config:Settings;try{config=settings(readSecret());}catch{return reply(503,{error:'Unavailable'});}
  const presented=request.headers.get('x-minha-frota-key')||'';
  if(presented.length!==43||!equal(await hash(presented),await hash(config.bridgeKey)))return reply(403,{error:'Forbidden'});
  if(!request.headers.get('content-type')?.startsWith('application/json'))return reply(415,{error:'JSON required'});
  let input:Record<string,unknown>;try{input=await limitedBody(request);}catch{return reply(400,{error:'Invalid request'});}
  if(!input||typeof input!=='object'||!['verify','status','initialize'].includes(String(input.action)))return reply(400,{error:'Invalid request'});
  try{
   if(input.action==='initialize'){
    if(config.mode!=='database'||!store)return reply(409,{error:'Already configured'});
    if(input.email!==config.email||typeof input.passwordHash!=='string'||!pattern.test(input.passwordHash))return reply(400,{error:'Invalid request'});
    if(!await store.initialize({email:config.email,passwordHash:input.passwordHash}))return reply(409,{error:'Already configured'});
   }
   const credential=config.mode==='database'?(store?await store.get():null):{email:config.email,passwordHash:config.passwordHash!};
   if(!credential)return reply(404,{error:'Activation required'});
   if(credential.email!==config.email||!pattern.test(credential.passwordHash))return reply(503,{error:'Unavailable'});
   const version=base64url(await crypto.subtle.digest('SHA-256',encoder.encode(config.email+'\0'+credential.passwordHash)));
   if(input.action==='status'||input.action==='initialize')return reply(200,{email:config.email,version});
   if(typeof input.email!=='string'||typeof input.password!=='string'||input.password.length<4||input.password.length>12)return reply(401,{error:'Invalid credentials'});
   const [,iterations,salt,expected]=credential.passwordHash.split('$');
   const key=await crypto.subtle.importKey('raw',encoder.encode(input.password),'PBKDF2',false,['deriveBits']);
   const actual=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:bytes(salt),iterations:Number(iterations)},key,256);
   if(!equal(new Uint8Array(actual),bytes(expected))||input.email!==config.email)return reply(401,{error:'Invalid credentials'});
   return reply(200,{email:config.email,version});
  }catch{return reply(503,{error:'Unavailable'});}
 };
}

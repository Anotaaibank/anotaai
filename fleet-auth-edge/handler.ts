// No Auth client, customer tables, Storage, database or service-role key is used here.
type Settings={bridgeKey:string;email:string;passwordHash:string};
const encoder=new TextEncoder();
const bytes=(s:string)=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const base64url=(value:ArrayBuffer)=>btoa(String.fromCharCode(...new Uint8Array(value))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const equal=(a:Uint8Array,b:Uint8Array)=>{let difference=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)difference|=(a[i]||0)^(b[i]||0);return difference===0;};
const hash=async(value:string)=>new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value)));
const reply=(status:number,data:unknown)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
function settings(raw:string|undefined):Settings{
 const value=JSON.parse(raw||'null') as Settings;
 if(!value||! /^[A-Za-z0-9_-]{43}$/.test(value.bridgeKey)||typeof value.email!=='string'||value.email!==value.email.trim().toLowerCase()||value.email.length>254||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email)||! /^pbkdf2_sha256\$600000\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/.test(value.passwordHash))throw Error('Unconfigured');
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
export function createFleetAuthHandler(readSecret:()=>string|undefined){
 return async(request:Request):Promise<Response>=>{
  if(request.method!=='POST')return reply(405,{error:'Method not allowed'});
  let config:Settings;try{config=settings(readSecret());}catch{return reply(503,{error:'Unavailable'});}
  const presented=request.headers.get('x-minha-frota-key')||'';
  if(presented.length!==43||!equal(await hash(presented),await hash(config.bridgeKey)))return reply(403,{error:'Forbidden'});
  // No CORS headers. Only the Anotai server has this independent bridge secret.
  if(!request.headers.get('content-type')?.startsWith('application/json'))return reply(415,{error:'JSON required'});
  let input:Record<string,unknown>;try{input=await limitedBody(request);}catch{return reply(400,{error:'Invalid request'});}
  if(!input||typeof input!=='object'||(input.action!=='verify'&&input.action!=='status'))return reply(400,{error:'Invalid request'});
  const version=base64url(await crypto.subtle.digest('SHA-256',encoder.encode(config.email+'\0'+config.passwordHash)));
  if(input.action==='status')return reply(200,{email:config.email,version});
  if(typeof input.email!=='string'||typeof input.password!=='string'||input.password.length<1||input.password.length>128)return reply(401,{error:'Invalid credentials'});
  try{
   const [,iterations,salt,expected]=config.passwordHash.split('$');
   const key=await crypto.subtle.importKey('raw',encoder.encode(input.password),'PBKDF2',false,['deriveBits']);
   const actual=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:bytes(salt),iterations:Number(iterations)},key,256);
   if(!equal(new Uint8Array(actual),bytes(expected))||input.email!==config.email)return reply(401,{error:'Invalid credentials'});
   return reply(200,{email:config.email,version});
  }catch{return reply(503,{error:'Unavailable'});}
 };
}

import {createHash,randomBytes} from 'node:crypto';
import {cookies} from 'next/headers';
import {AppError,uuid,type User} from './model.ts';
import {localDb} from './local-db.ts';
import {authorizeIdentity} from './server.ts';
import {requireManager} from './commerce.ts';

type Provider={url:string;secret:string;email:string;owner:string;scope:string};
type Identity={email:string;version:string};
const names=['ANOTA_FLEET_AUTH_URL','ANOTA_FLEET_BRIDGE_SECRET','ANOTA_FLEET_LOGIN_EMAIL','ANOTA_FLEET_DATA_OWNER_ID'] as const;
export const fleetCookieName='anota-ai-fleet-session';
const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
export function independentFleetAuth(){return [...names,'ANOTA_FLEET_AUTH_KEY','ANOTA_FLEET_AUTH_USER_ID'].some(name=>!!process.env[name]);}
function provider():Provider{
 const [raw,secret,email,owner]=names.map(name=>process.env[name]||'');
 let url:URL;try{url=new URL(raw);}catch{throw new AppError('Configure o acesso privado da Minha Frota no servidor.',503);}
 if(url.protocol!=='https:'||! /^[a-z]{20}\.supabase\.co$/.test(url.hostname)||url.port||url.username||url.password||url.search||url.hash||url.pathname!=='/'||! /^[A-Za-z0-9_-]{43}$/.test(secret)||email!==email.trim().toLowerCase()||email.length>254||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!uuid(owner)||process.env.ANOTA_FLEET_AUTH_KEY||process.env.ANOTA_FLEET_AUTH_USER_ID)throw new AppError('Configure o acesso privado da Minha Frota no servidor.',503);
 requireManager(owner);
 return {url:url.origin,secret,email,owner,scope:digest(JSON.stringify([url.origin,digest(secret),email,owner]))};
}
async function verify(p:Provider,action:'verify'|'status',password?:string):Promise<Identity>{
 let response:Response;
 try{response=await fetch(p.url+'/functions/v1/minha-frota-private-auth',{method:'POST',headers:{'Content-Type':'application/json','x-minha-frota-key':p.secret},body:JSON.stringify({action,...(action==='verify'?{email:p.email,password}:{})}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});}
 catch{throw new AppError('O serviço de acesso da Minha Frota está temporariamente indisponível.',503);}
 if(response.status===429)throw new AppError('Muitas tentativas. Aguarde alguns minutos antes de entrar novamente.',429);
 if(response.status===401&&action==='verify')throw new AppError('E-mail ou senha inválidos para este acesso.',401);
 if(!response.ok)throw new AppError('O serviço de acesso da Minha Frota está temporariamente indisponível.',503);
 let identity:Identity;try{identity=await response.json() as Identity;}catch{throw new AppError('Não foi possível confirmar seu acesso à Minha Frota.',503);}
 if(identity?.email!==p.email||! /^[A-Za-z0-9_-]{43}$/.test(identity?.version||''))throw new AppError('Não foi possível confirmar seu acesso à Minha Frota.',503);
 return identity;
}
function sessions(){const db=localDb();db.exec('CREATE TABLE IF NOT EXISTS fleet_private_sessions(hash TEXT PRIMARY KEY,scope TEXT NOT NULL,version TEXT NOT NULL,expires INTEGER NOT NULL)');return db;}
const user=(p:Provider):User=>({id:p.owner,email:p.email,name:p.email.split('@')[0]});
export async function loginFleet(email:string,password:string){
 const p=provider();
 if(email!==p.email||typeof password!=='string'||password.length<4||password.length>12)throw new AppError('E-mail ou senha inválidos para este acesso.',401);
 const identity=await verify(p,'verify',password),token=randomBytes(32).toString('base64url');
 const db=sessions();db.prepare('DELETE FROM fleet_private_sessions WHERE expires<=?').run(Date.now());
 db.prepare('INSERT INTO fleet_private_sessions VALUES(?,?,?,?)').run(digest(token),p.scope,identity.version,Date.now()+86400000);
 return {token,user:user(p)};
}
export async function fleetSession(token:string){
 const p=provider();
 if(! /^[A-Za-z0-9_-]{43}$/.test(token))throw new AppError('Entre na Minha Frota para continuar.',401);
 const hash=digest(token),row=sessions().prepare('SELECT version FROM fleet_private_sessions WHERE hash=? AND scope=? AND expires>?').get(hash,p.scope,Date.now()) as {version:string}|undefined;
 if(!row)throw new AppError('Sua sessão da Minha Frota expirou. Entre novamente.',401);
 const identity=await verify(p,'status');
 if(identity.version!==row.version){sessions().prepare('DELETE FROM fleet_private_sessions WHERE hash=?').run(hash);throw new AppError('Sua sessão da Minha Frota expirou. Entre novamente.',401);}
 return user(p);
}
export async function logoutFleet(token:string){if(/^[A-Za-z0-9_-]{43}$/.test(token))sessions().prepare('DELETE FROM fleet_private_sessions WHERE hash=?').run(digest(token));}
export async function authorizeFleetOwner(){
 if(!independentFleetAuth()){const {user}=await authorizeIdentity();requireManager(user.id);return user.id;}
 const token=(await cookies()).get(fleetCookieName)?.value;
 if(!token)throw new AppError('Entre na Minha Frota para continuar.',401);
 return (await fleetSession(token)).id;
}

import {cookies} from 'next/headers';
import {AppError} from '@/lib/model';
import {body,failure,json,sameOrigin} from '@/lib/server';
import {throttleLocal} from '@/lib/local-db';
import {GET as originalGet,POST as originalPost,DELETE as originalDelete} from '@/app/api/session/route';
import {fleetCookieName,independentFleetAuth,loginFleet,fleetSession,logoutFleet} from '@/lib/fleet-auth';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(){if(!independentFleetAuth())return originalGet();try{const token=(await cookies()).get(fleetCookieName)?.value;if(!token)throw new AppError('Entre na Minha Frota para continuar.',401);return json({user:await fleetSession(token)});}catch(error){return failure(error);}}
export async function POST(request:Request){if(!independentFleetAuth())return originalPost(request);try{
 sameOrigin(request);const input=await body(request),email=typeof input.email==='string'?input.email.trim().toLowerCase():'',password=input.password;
 if(input.action!=='login'||email.length>254||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||typeof password!=='string'||password.length<1||password.length>128)throw new AppError('Confira seu e-mail e senha.');
 throttleLocal('fleet-login:private',10,600000);const result=await loginFleet(email,password);
 (await cookies()).set(fleetCookieName,result.token,{httpOnly:true,secure:true,sameSite:'strict',path:'/minha-frota',maxAge:86400});return json({user:result.user});
 }catch(error){return failure(error);}}
export async function DELETE(request:Request){if(!independentFleetAuth())return originalDelete(request);try{sameOrigin(request);const jar=await cookies(),token=jar.get(fleetCookieName)?.value;if(token)await logoutFleet(token);jar.set(fleetCookieName,'',{httpOnly:true,secure:true,sameSite:'strict',path:'/minha-frota',maxAge:0});return json({ok:true});}catch(error){return failure(error);}}

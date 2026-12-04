import {cookies} from 'next/headers';
import {activateFleet,fleetCookieName} from '@/lib/fleet-auth';
import {body,failure,json,sameOrigin} from '@/lib/server';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function POST(request:Request){
 try{
  sameOrigin(request);
  const input=await body(request,2048);
  const result=await activateFleet(input.token,input.password);
  (await cookies()).set(fleetCookieName,result.token,{httpOnly:true,secure:true,sameSite:'strict',path:'/minha-frota',maxAge:86400});
  return json({user:result.user});
 }catch(error){return failure(error);}
}

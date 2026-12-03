import {sameOrigin} from '@/lib/server';
import {authorizeFleetOwner} from '@/lib/fleet-auth';
import {handleHostedFleet} from '@/frota-us-start/server/host.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
function handle(request:Request){return handleHostedFleet(request,{authenticate:authorizeFleetOwner,sameOrigin});}
export const GET=handle;
export const POST=handle;

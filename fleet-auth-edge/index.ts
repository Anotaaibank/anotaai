import {createFleetAuthHandler,createDatabaseCredentialStore} from './handler.ts';
import {createRecordsHandler} from './records.ts';
declare const Deno:{env:{get(name:string):string|undefined};serve(handler:(request:Request)=>Promise<Response>):void};
const env = (name:string) => Deno.env.get(name);
const auth = createFleetAuthHandler(()=>env('MINHA_FROTA_PRIVATE_AUTH'),createDatabaseCredentialStore(env));
const records = createRecordsHandler(env);
Deno.serve(request => new URL(request.url).pathname.endsWith('/records') ? records(request) : auth(request));

import {createFleetAuthHandler,createDatabaseCredentialStore} from './handler.ts';
declare const Deno:{env:{get(name:string):string|undefined};serve(handler:(request:Request)=>Promise<Response>):void};
Deno.serve(createFleetAuthHandler(()=>Deno.env.get('MINHA_FROTA_PRIVATE_AUTH'),createDatabaseCredentialStore(name=>Deno.env.get(name))));

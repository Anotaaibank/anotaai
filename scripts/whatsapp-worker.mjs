import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

// Public customer links keep APP_URL; containers use an internal worker route.
export function workerConnection(env){
 const origin=env.ANOTA_WORKER_URL||env.APP_URL;
 const secret=env.ANOTA_WORKER_SECRET;
 try{
  const url=new URL(origin||'');
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw Error();
 }catch{throw new Error('Configure APP_URL ou ANOTA_WORKER_URL como origem HTTP/HTTPS.');}
 if(typeof secret!=='string'||secret.length<32)throw new Error('Configure ANOTA_WORKER_SECRET com pelo menos 32 caracteres.');
 return {origin,secret};
}

const policies={messages:{base:1000,idle:30000,key:'processed'},reminders:{base:60000,idle:60000,key:'reminders'},invitations:{base:5000,idle:60000,key:'invitations'},communications:{base:3000,idle:60000,key:'communications'}};

/**
 * @param {Record<string,string|undefined>} env
 * @param {{fetch?:typeof globalThis.fetch,schedule?:(run:()=>void,delay:number)=>unknown,cancel?:(timer:unknown)=>void,now?:()=>number,log?:Pick<Console,'info'|'error'>}} [options]
 */
// Each task schedules its next attempt only after the previous one finishes.
export function startWorker(env,{fetch:request=globalThis.fetch,schedule=setTimeout,cancel=clearTimeout,now=Date.now,log=console}={}){
 const {origin,secret}=workerConnection(env);let stopped=false;
 const tasks=Object.entries(policies).map(([task,policy])=>({task,policy,idle:policy.base,failures:0,timer:null,abort:null}));
 async function tick(state){
  if(stopped)return;
  const {task,policy}=state;let delay=policy.base,retryAfter=0;
  state.abort=new AbortController();
  try{
   const response=await request(new URL('/api/whatsapp/worker',origin),{
    method:'POST',headers:{Authorization:'Bearer '+secret,'x-anotei-task':task},
    signal:AbortSignal.any([state.abort.signal,AbortSignal.timeout(180000)])
   });
   if(!response.ok){
    const retry=response.headers.get('retry-after');
    if(retry){const seconds=/^\d+$/.test(retry)?Number(retry)*1000:Date.parse(retry)-now();if(Number.isFinite(seconds)&&seconds>0)retryAfter=seconds;}
    throw new Error('HTTP '+response.status);
   }
   const result=await response.json(),count=result?.[policy.key];
   if(!Number.isSafeInteger(count)||count<0)throw new Error('Resposta inválida');
   if(state.failures)log.info('Worker retomado:',task);
   state.failures=0;
   state.idle=count>0?policy.base:Math.min(policy.idle,state.idle*2);
   delay=state.idle;
  }catch{
   if(stopped)return;
   state.failures++;
   // No queue is cleared on errors; durable work remains available for recovery.
   delay=Math.max(retryAfter,Math.min(300000,30000*2**Math.min(state.failures-1,4)));
   log.error('Worker indisponível:',task,'Nova tentativa em',Math.ceil(delay/1000),'segundos. A fila permanece no banco.');
  }finally{
   state.abort=null;
   if(!stopped)state.timer=schedule(()=>void tick(state),delay);
  }
 }
 for(const state of tasks)void tick(state);
 return {stop(){stopped=true;for(const state of tasks){if(state.timer!==null)cancel(state.timer);state.abort?.abort();}}};
}

// Importing the helper never reads credentials or starts network activity.
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{process.loadEnvFile('.env.local');}catch{}
 startWorker(process.env);
}

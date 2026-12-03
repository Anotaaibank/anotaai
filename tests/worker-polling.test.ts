import test from 'node:test';
import assert from 'node:assert/strict';
import {startWorker} from '../scripts/whatsapp-worker.mjs';

const keys:Record<string,string>={messages:'processed',reminders:'reminders',invitations:'invitations',communications:'communications'};
function harness(receive:(task:string,signal:AbortSignal)=>Promise<Response>|Response=task=>Response.json({[keys[task]]:0})){
 let time=0,id=0;const timers=new Map<number,{at:number;run:()=>void}>(),calls:{task:string;at:number}[]=[],logs:string[]=[];
 const worker=startWorker({ANOTA_WORKER_URL:'http://worker.example.invalid',ANOTA_WORKER_SECRET:'synthetic-worker-secret-at-least-32-characters'},{
  fetch:async(input:Parameters<typeof fetch>[0],init?:RequestInit)=>{const url=new URL(String(input));assert.equal(url.origin,'http://worker.example.invalid');const task=new Headers(init?.headers).get('x-anotei-task')!;calls.push({task,at:time});return receive(task,init?.signal!);},
  schedule:(run:()=>void,delay:number)=>{const timer=++id;timers.set(timer,{at:time+delay,run});return timer;},cancel:(timer:unknown)=>{timers.delete(Number(timer));},now:()=>time,
  log:{error:(...args:unknown[])=>logs.push(args.join(' ')),info:(...args:unknown[])=>logs.push(args.join(' '))}
 });
 async function flush(){for(let i=0;i<12;i++)await Promise.resolve();}
 async function advance(ms:number){await flush();const target=time+ms;for(;;){const next=[...timers].filter(([,t])=>t.at<=target).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;timers.delete(next[0]);time=next[1].at;next[1].run();await flush();}time=target;await flush();}
 return {worker,calls,logs,timers,advance,flush};
}

test('uma hora sem trabalho reduz mais de 90% das verificações e mantém todas as filas ativas',async()=>{
 const h=harness();try{
  await h.advance(3600000);
  const previousHourly=3600+120+720+1200;
  assert.ok(h.calls.length<previousHourly*.1,'consultas em repouso devem cair pelo menos 90%');
  for(const task of Object.keys(keys))assert.ok(h.calls.filter(c=>c.task===task).length>=60);
  assert.ok(h.calls.length<400);
 }finally{h.worker.stop();}
 assert.equal(h.timers.size,0);
});

test('trabalho novo retorna ao intervalo rápido depois do repouso',async()=>{
 let work=false;const h=harness(task=>Response.json({[keys[task]]:task==='messages'&&work?1:0}));try{
  await h.advance(180000);work=true;const count=h.calls.filter(c=>c.task==='messages').length;
  await h.advance(30000);assert.ok(h.calls.filter(c=>c.task==='messages').length>count);
  const before=h.calls.filter(c=>c.task==='messages').length;await h.advance(1000);
  assert.equal(h.calls.filter(c=>c.task==='messages').length,before+1);
 }finally{h.worker.stop();}
});

test('limitação do provedor respeita Retry-After sem insistir em nenhuma fila',async()=>{
 const h=harness(()=>Response.json({error:'synthetic'},{status:429,headers:{'Retry-After':'120'}}));try{
  await h.advance(119999);assert.equal(h.calls.length,4);
  await h.advance(1);assert.equal(h.calls.length,8);
  assert.equal(h.logs.some(l=>l.includes('synthetic-worker-secret')),false);
 }finally{h.worker.stop();}
});

test('falha prolongada espaça as tentativas até cinco minutos e recuperação volta a consultar',async()=>{
 let failed=true;const h=harness(task=>failed?Response.json({},{status:503}):Response.json({[keys[task]]:0}));try{
  await h.advance(1049999);
  assert.deepEqual(h.calls.filter(c=>c.task==='messages').map(c=>c.at),[0,30000,90000,210000,450000,750000]);
  failed=false;await h.advance(1);assert.ok(h.logs.some(l=>l.includes('Worker retomado: messages')));
  const before=h.calls.length;await h.advance(2000);assert.ok(h.calls.length>before);
 }finally{h.worker.stop();}
});

test('consulta lenta não sobrepõe outra execução e parar cancela requisições e timers',async()=>{
 let release!:(response:Response)=>void,signal!:AbortSignal;
 const h=harness((task,s)=>{if(task==='messages'){signal=s;return new Promise<Response>(resolve=>release=resolve);}return Response.json({[keys[task]]:0});});
 await h.advance(180000);assert.equal(h.calls.filter(c=>c.task==='messages').length,1);
 h.worker.stop();assert.equal(signal.aborted,true);assert.equal(h.timers.size,0);
 release(Response.json({processed:0}));await h.flush();await h.advance(300000);
 assert.equal(h.calls.filter(c=>c.task==='messages').length,1);assert.equal(h.timers.size,0);
});

test('resposta inesperada não se passa por fila vazia nem entra em repetição rápida',async()=>{
 const h=harness(()=>Response.json({unexpected:true}));try{await h.advance(29999);assert.equal(h.calls.length,4);await h.advance(1);assert.equal(h.calls.length,8);}finally{h.worker.stop();}
});

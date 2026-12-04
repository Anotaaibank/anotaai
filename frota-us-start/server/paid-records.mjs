const columns = {
  owners:['id','name','name_key','color'],
  vehicles:['id','name','plate','year','purchase','purchased_at','status','notes','owner_id'],
  entries:['id','vehicle_id','kind','category','amount','date','description'],
  settings:['id','company']
};
export function extractRecords(sqlite) {
  return Object.fromEntries(Object.entries(columns).map(([table,fields])=>{
    const rows = sqlite.prepare('SELECT * FROM '+table+' ORDER BY id').all();
    const actual = sqlite.prepare('PRAGMA table_info('+table+')').all().map(c=>c.name);
    if (actual.length !== fields.length || fields.some(f=>!actual.includes(f))) throw Error('Formato da frota incompatível.');
    return [table,rows.map(row=>Object.fromEntries(fields.map(f=>[f,row[f]])))];
  }));
}
export function loadRecords(sqlite,records) {
  for (const [table,fields] of Object.entries(columns)) {
    if (!Array.isArray(records?.[table])) throw Error('Cópia incompleta.');
    const insert = sqlite.prepare('INSERT INTO '+table+'('+fields.join(',')+') VALUES('+fields.map(()=>'?').join(',')+')');
    for (const row of records[table]) {
      if (!row || Object.keys(row).length !== fields.length || fields.some(f=>!Object.hasOwn(row,f))) throw Error('Registro incompatível.');
      insert.run(...fields.map(f=>row[f]));
    }
  }
}
export function paidRecordsClient(owner, env=process.env, send=fetch) {
  const secret = env.ANOTA_FLEET_BRIDGE_SECRET || '';
  const origin = env.ANOTA_FLEET_AUTH_URL || '';
  if (!owner || owner !== env.ANOTA_FLEET_DATA_OWNER_ID || !/^[A-Za-z0-9_-]{43}$/.test(secret) ||
      !/^https:\/\/[a-z]{20}\.supabase\.co\/?$/.test(origin)) throw Object.assign(Error('Destino da frota não configurado.'),{status:503});
  async function call(input) {
    const body = JSON.stringify({...input,owner});
    if (Buffer.byteLength(body)>8*1024*1024) throw Object.assign(Error('A frota excedeu o limite de gravação.'),{status:413});
    const result = await send(origin.replace(/\/$/,'')+'/functions/v1/minha-frota-private-auth/records',{
      method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),
      headers:{'Content-Type':'application/json','x-minha-frota-key':secret},body
    });
    if (result.status === 409) throw Object.assign(Error('A frota mudou em outra tela. Atualize antes de salvar.'),{status:409});
    if (!result.ok) throw Object.assign(Error('Não foi possível acessar o banco da frota.'),{status:503});
    return result.json();
  }
  return {read:()=>call({action:'read'}),save:(revision,records)=>call({action:'save',revision,records})};
}
export async function withPaidRecords(client,openMemory,write,operation) {
  const current = await client.read();
  if (!current || !Number.isSafeInteger(current.revision) || current.revision<1) throw Object.assign(Error('Frota ainda não transferida.'),{status:503});
  const db = openMemory();
  try {
    loadRecords(db.sqlite,current.records);
    const result = await operation(db);
    if (write && result.ok) await client.save(current.revision,extractRecords(db.sqlite));
    return result;
  } finally { db.sqlite.close(); }
}

import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {join,dirname} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {extractRecords,paidRecordsClient} from '../server/paid-records.mjs';

// Run inside the deployed Anotai service during the copy-only stage.
export async function migrate(sqlite,client) {
  sqlite.exec('BEGIN');
  let records;
  try {
    if (sqlite.prepare('PRAGMA foreign_key_check').all().length) throw Error('Vínculos inconsistentes na origem.');
    records=extractRecords(sqlite);
    sqlite.exec('COMMIT');
  } catch(error) { sqlite.exec('ROLLBACK'); throw error; }
  if (!records.vehicles.length || !records.owners.length) throw Error('Origem vazia. Transferência interrompida.');
  const existing=await client.read();
  if (!existing) await client.save(0,records);
  const copy=await client.read();
  if (!isDeepStrictEqual(copy?.records,records)) throw Error('Destino divergente. Nenhum registro existente foi substituído.');
  return {verified:true,vehicles:records.vehicles.length,owners:records.owners.length,entries:records.entries.length};
}
import {pathToFileURL} from 'node:url';
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  if (process.env.ANOTA_FLEET_RECORDS_MODE!=='copy') throw Error('Ative primeiro o modo de cópia que bloqueia alterações.');
  const owner=process.env.ANOTA_FLEET_DATA_OWNER_ID;
  const client=paidRecordsClient(owner);
  const dir=process.env.ANOTA_FLEET_DIRECTORY||join(dirname(process.env.ANOTA_DATABASE_PATH||'/data/anota-ai.sqlite'),'minha-frota');
  const source=new DatabaseSync(join(dir,createHash('sha256').update(owner).digest('hex')+'.sqlite'),{readOnly:true});
  try { console.log(JSON.stringify(await migrate(source,client))); } finally { source.close(); }
}

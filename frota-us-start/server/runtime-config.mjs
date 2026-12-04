import {createHash, randomUUID} from 'node:crypto';
import {linkSync, mkdirSync, readFileSync, unlinkSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';

// Only this exact deployment document can be installed. It includes a random
// 256-bit server credential. Its digest is safe to distribute with the release.
const expectedDigest = '256186817f7fe647225504bdf4a620beefaac59c82b6280794d518ad45a0c76f';
const digest = text => createHash('sha256').update(text).digest('hex');
const configKeys = ['ANOTA_FLEET_AUTH_URL', 'ANOTA_FLEET_BRIDGE_SECRET', 'ANOTA_FLEET_LOGIN_EMAIL',
  'ANOTA_FLEET_DATA_OWNER_ID', 'ANOTA_FLEET_SETUP_TOKEN_HASH', 'ANOTA_FLEET_SETUP_EXPIRES_AT', 'ANOTA_FLEET_RECORDS_MODE'];

function location(env) {
  const root = dirname(env.ANOTA_DATABASE_PATH || join(process.cwd(), '.data', 'anota-ai.sqlite'));
  return join(root, 'minha-frota-private', 'connection.json');
}

export function approvedFleetConfig(raw) {
  if (digest(raw) !== expectedDigest) return null;
  const parsed = JSON.parse(raw);
  return Object.fromEntries(configKeys.map(key => [key, parsed[key]]));
}

export function fleetEnvironment(env = process.env) {
  let raw;
  try { raw = readFileSync(location(env), 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return env; throw error; }
  const approved = approvedFleetConfig(raw);
  if (!approved) throw Error('Configuração privada da frota inválida.');
  return {...env, ...approved};
}

export function installFleetConfig(raw, env = process.env) {
  if (!approvedFleetConfig(raw)) throw Error('Configuração não autorizada.');
  const target = location(env);
  mkdirSync(dirname(target), {recursive:true,mode:0o700});
  const temporary = join(dirname(target), randomUUID() + '.tmp');
  writeFileSync(temporary, raw, {flag:'wx',mode:0o600});
  try {
    try { linkSync(temporary, target); }
    catch (error) {
      if (error.code !== 'EEXIST' || readFileSync(target,'utf8') !== raw) throw error;
    }
  } finally { unlinkSync(temporary); }
}

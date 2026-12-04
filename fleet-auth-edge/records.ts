type Env = (name: string) => string | undefined;
const response = (value: unknown, status = 200) => Response.json(value, {status, headers: {'Cache-Control':'private, no-store'}});
const maxBytes = 8 * 1024 * 1024;

async function readBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw Error('Body required');
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const {value,done} = await reader.read();
      if (done) break;
      length += value.length;
      if (length > maxBytes) throw Error('Too large');
      chunks.push(value);
    }
  } finally { await reader.cancel(); reader.releaseLock(); }
  const joined = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { joined.set(chunk,offset); offset += chunk.length; }
  return JSON.parse(new TextDecoder().decode(joined));
}

export function createRecordsHandler(env: Env, send: typeof fetch = fetch) {
  return async (request: Request) => {
    if (request.method !== 'POST') return response({},405);
    try {
      const config = JSON.parse(env('MINHA_FROTA_PRIVATE_AUTH') || '{}');
      const presented = request.headers.get('x-minha-frota-key') || '';
      if (config.mode !== 'database' || !/^[A-Za-z0-9_-]{43}$/.test(config.bridgeKey || '') ||
          !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(config.owner || '')) return response({},503);
      if (presented.length !== 43) return response({},403);
      const key = await crypto.subtle.importKey('raw',new TextEncoder().encode(config.bridgeKey),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
      const payload = new Uint8Array([1]);
      const presentedKey = await crypto.subtle.importKey('raw',new TextEncoder().encode(presented),{name:'HMAC',hash:'SHA-256'},false,['sign']);
      if (!await crypto.subtle.verify('HMAC',key,await crypto.subtle.sign('HMAC',presentedKey,payload),payload)) return response({},403);
      if (!request.headers.get('content-type')?.startsWith('application/json')) return response({},415);
      let input;
      try { input = await readBody(request); } catch { return response({},400); }
      if (input?.owner !== config.owner) return response({},403);
      const read = input.action === 'read';
      if (!read && (input.action !== 'save' || !Number.isSafeInteger(input.revision) || input.revision < 0 ||
          !['vehicles','owners','entries','settings'].every(k=>Array.isArray(input.records?.[k])))) return response({},400);
      const origin = env('SUPABASE_URL') || '', serviceKey = env('SUPABASE_SERVICE_ROLE_KEY');
      if (!/^https:\/\/[a-z]{20}\.supabase\.co\/?$/.test(origin) || !serviceKey) return response({},503);
      const rpc = read ? 'minha_frota_records_read' : 'minha_frota_records_save';
      const result = await send(origin.replace(/\/$/,'')+'/rest/v1/rpc/'+rpc,{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
        headers:{'Content-Type':'application/json',apikey:serviceKey,Authorization:'Bearer '+serviceKey},
        body:JSON.stringify(read ? {p_owner:config.owner} : {p_owner:config.owner,p_revision:input.revision,p_records:input.records})
      });
      if (!result.ok) return response({},503);
      const output = await result.json();
      if (read) return Array.isArray(output) && output.length<=1 ? response(output[0] ?? null) : response({},503);
      if (output === 0) return response({},409);
      return output === input.revision+1 ? response({revision:output}) : response({},503);
    } catch { return response({},503); }
  };
}

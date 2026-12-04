import {requireManager} from '@/lib/commerce';
import {body} from '@/lib/server';
import {approvedFleetConfig,installFleetConfig} from '@/frota-us-start/server/runtime-config.mjs';
import {paidRecordsClient} from '@/frota-us-start/server/paid-records.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const result = (status:number) => new Response(null,{status,headers:{'Cache-Control':'no-store'}});

// Short-lived operator handoff. Accepts a single precommitted document,
// never browser credentials, arbitrary settings, records or a replacement.
export async function POST(request:Request) {
  if (request.headers.get('host') !== 'icom-anotei.pqaykh.easypanel.host' ||
      Date.now() >= Date.parse('2026-12-05T16:00:00Z')) return result(404);
  try {
    const raw = JSON.stringify(await body(request,2048));
    const config = approvedFleetConfig(raw);
    if (!config) return result(403);
    const owner = config.ANOTA_FLEET_DATA_OWNER_ID;
    requireManager(owner);
    const copy = await paidRecordsClient(owner,{...process.env,...config}).read();
    if (!copy || !Number.isSafeInteger(copy.revision) || !Array.isArray(copy.records?.vehicles)) return result(503);
    installFleetConfig(raw);
    return result(204);
  } catch { return result(400); }
}

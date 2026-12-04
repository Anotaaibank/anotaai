begin;
-- One versioned fleet per original owner. No Auth account or site table is involved.
create table minha_frota_private.fleet (
  owner_id uuid primary key,
  revision integer not null check (revision > 0),
  records jsonb not null check (
    jsonb_typeof(records) = 'object' and records ?& array['owners','vehicles','entries','settings']
    and jsonb_typeof(records->'owners') = 'array'
    and jsonb_typeof(records->'vehicles') = 'array'
    and jsonb_typeof(records->'entries') = 'array'
    and jsonb_typeof(records->'settings') = 'array'
  )
);
alter table minha_frota_private.fleet enable row level security;
revoke all on minha_frota_private.fleet from public, anon, authenticated, service_role;
grant select,insert,update(revision,records) on minha_frota_private.fleet to service_role;

create function public.minha_frota_records_read(p_owner uuid)
returns table(revision integer, records jsonb)
language sql stable security invoker set search_path = ''
as $$ select f.revision,f.records from minha_frota_private.fleet f where f.owner_id=p_owner $$;

create function public.minha_frota_records_save(p_owner uuid,p_revision integer,p_records jsonb)
returns integer language plpgsql volatile security invoker set search_path = ''
as $$
declare saved integer;
begin
 if p_revision=0 then
   insert into minha_frota_private.fleet(owner_id,revision,records) values(p_owner,1,p_records)
   on conflict(owner_id) do nothing returning revision into saved;
 else
   update minha_frota_private.fleet f set revision=f.revision+1,records=p_records
   where f.owner_id=p_owner and f.revision=p_revision returning revision into saved;
 end if;
 return coalesce(saved,0);
end
$$;
revoke all on function public.minha_frota_records_read(uuid),public.minha_frota_records_save(uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.minha_frota_records_read(uuid),public.minha_frota_records_save(uuid,integer,jsonb) to service_role;
notify pgrst,'reload schema';
commit;

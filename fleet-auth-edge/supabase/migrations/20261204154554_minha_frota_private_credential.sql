-- Paid-project-only migration. Never apply in the Anotai database.
-- No site/Auth/Storage table is read or changed.
begin;
create schema minha_frota_private;
revoke all on schema minha_frota_private from public, anon, authenticated;
grant usage on schema minha_frota_private to service_role;

create table minha_frota_private.credential (
 id smallint primary key check (id = 1),
 email text not null check (email = lower(btrim(email)) and length(email) <= 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'),
 password_hash text not null check (password_hash ~ '^pbkdf2_sha256[$]600000[$][A-Za-z0-9_-]{22}[$][A-Za-z0-9_-]{43}$'),
 created_at timestamptz not null default now()
);
alter table minha_frota_private.credential enable row level security;
revoke all on minha_frota_private.credential from public, anon, authenticated, service_role;
grant select, insert on minha_frota_private.credential to service_role;

create function public.minha_frota_private_read()
returns table(email text, password_hash text)
language sql stable security invoker set search_path = ''
as $$ select c.email, c.password_hash from minha_frota_private.credential c where c.id = 1 $$;
revoke all on function public.minha_frota_private_read() from public, anon, authenticated;
grant execute on function public.minha_frota_private_read() to service_role;

create function public.minha_frota_private_initialize(p_email text, p_password_hash text)
returns boolean
language sql volatile security invoker set search_path = ''
as $$
 with inserted as (
  insert into minha_frota_private.credential(id,email,password_hash)
  values (1,p_email,p_password_hash)
  on conflict (id) do nothing returning id
 ) select exists(select 1 from inserted)
$$;
revoke all on function public.minha_frota_private_initialize(text,text) from public, anon, authenticated;
grant execute on function public.minha_frota_private_initialize(text,text) to service_role;
notify pgrst, 'reload schema';
commit;

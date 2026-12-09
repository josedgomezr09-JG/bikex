-- VehiX Pro · Pega todo esto en Supabase → SQL Editor → New query → Run.

-- 1) Suscripciones: solo el servidor (webhook) escribe; cada usuario lee la suya.
create table if not exists public.suscripciones (
  user_id         uuid primary key references auth.users(id) on delete cascade,
  plan            text not null default 'mes' check (plan in ('mes','anio')),
  estado          text not null default 'pending',   -- pending | authorized | paused | cancelled
  mp_preapproval  text unique,
  pro_hasta       date,
  actualizado     timestamptz not null default now()
);
alter table public.suscripciones enable row level security;
drop policy if exists "leer mi suscripcion" on public.suscripciones;
create policy "leer mi suscripcion" on public.suscripciones for select using (auth.uid() = user_id);

-- 2) Datos en la nube (gratis para todos): cada usuario solo ve y guarda los suyos.
create table if not exists public.respaldos (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  datos       jsonb not null,
  updated_at  timestamptz not null default now()
);
alter table public.respaldos enable row level security;
create or replace function public.es_pro(u uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.suscripciones s where s.user_id = u and s.pro_hasta >= current_date)
$$;
drop policy if exists "leer mi respaldo" on public.respaldos;
drop policy if exists "crear mi respaldo" on public.respaldos;
drop policy if exists "actualizar mi respaldo" on public.respaldos;
create policy "leer mi respaldo"       on public.respaldos for select using (auth.uid() = user_id);
create policy "crear mi respaldo"      on public.respaldos for insert with check (auth.uid() = user_id);
create policy "actualizar mi respaldo" on public.respaldos for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- Límite de tamaño por copia (500 KB) para cuidar el plan gratis.
alter table public.respaldos drop constraint if exists respaldo_tamano;
alter table public.respaldos add constraint respaldo_tamano check (pg_column_size(datos) < 512000);

-- 3) Permisos para la app (por si "Grant API access to new tables" quedó apagado).
--    La seguridad real la ponen las reglas RLS de arriba: cada usuario solo ve lo suyo.
grant usage on schema public to anon, authenticated;
grant select on public.suscripciones to authenticated;
grant select, insert, update on public.respaldos to authenticated;
grant all on public.suscripciones, public.respaldos to service_role;
grant execute on function public.es_pro(uuid) to authenticated;

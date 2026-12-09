-- VehiX · Panel de administrador. Pega todo en Supabase → SQL Editor → Run.
-- Seguridad: solo los correos de la tabla "admins" pueden ver usuarios, dar Pro, publicar avisos o cambiar ajustes.

-- 1) Administradores (por correo)
create table if not exists public.admins (email text primary key);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;

create or replace function public.es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins a where a.email = lower(coalesce(auth.jwt() ->> 'email', '')))
$$;
grant execute on function public.es_admin() to anon, authenticated;

-- 2) Ajustes de la app (una sola fila): todos los leen, solo el admin los cambia
create table if not exists public.ajustes (
  id             int primary key default 1 check (id = 1),
  precio_mes     int  not null default 4900,
  precio_anio    int  not null default 39900,
  prueba_dias    int  not null default 7,
  pagos          boolean not null default false,
  mantenimiento  boolean not null default false,
  mensaje_mant   text not null default 'Estamos mejorando VehiX. Vuelve en unos minutos.',
  actualizado    timestamptz not null default now()
);
insert into public.ajustes (id) values (1) on conflict do nothing;
alter table public.ajustes enable row level security;
drop policy if exists "todos leen ajustes" on public.ajustes;
drop policy if exists "admin cambia ajustes" on public.ajustes;
create policy "todos leen ajustes"   on public.ajustes for select using (true);
create policy "admin cambia ajustes" on public.ajustes for update using (public.es_admin()) with check (public.es_admin());
grant select on public.ajustes to anon, authenticated;
grant update on public.ajustes to authenticated;

-- 3) Avisos y novedades que ven todos en la app
create table if not exists public.avisos (
  id        bigint generated always as identity primary key,
  titulo    text not null check (length(titulo) between 1 and 80),
  texto     text not null default '' check (length(texto) <= 600),
  tipo      text not null default 'info' check (tipo in ('info','nuevo','importante')),
  activo    boolean not null default true,
  creado    timestamptz not null default now()
);
alter table public.avisos enable row level security;
drop policy if exists "todos leen avisos activos" on public.avisos;
drop policy if exists "admin maneja avisos" on public.avisos;
create policy "todos leen avisos activos" on public.avisos for select using (activo or public.es_admin());
create policy "admin maneja avisos"       on public.avisos for all using (public.es_admin()) with check (public.es_admin());
grant select on public.avisos to anon, authenticated;
grant insert, update, delete on public.avisos to authenticated;

-- 4) Resumen y lista de usuarios (solo admin)
create or replace function public.admin_resumen() returns json
language plpgsql stable security definer set search_path = public, auth as $$
declare r json;
begin
  if not public.es_admin() then raise exception 'solo administrador'; end if;
  select json_build_object(
    'total',      (select count(*) from auth.users),
    'nuevos7',    (select count(*) from auth.users where created_at > now() - interval '7 days'),
    'activos7',   (select count(*) from auth.users where last_sign_in_at > now() - interval '7 days'),
    'pro',        (select count(*) from public.suscripciones where pro_hasta >= current_date),
    'pagando',    (select count(*) from public.suscripciones where pro_hasta >= current_date and estado = 'authorized'),
    'porDia',     (select coalesce(json_agg(json_build_object('d', d::date, 'n', n) order by d), '[]'::json) from (
                     select date_trunc('day', created_at) d, count(*) n from auth.users
                     where created_at > now() - interval '14 days' group by 1) x),
    'usuarios',   (select coalesce(json_agg(u order by u.creado desc), '[]'::json) from (
                     select au.email, au.created_at creado, au.last_sign_in_at ultimo,
                            s.pro_hasta, s.estado, s.plan,
                            coalesce(jsonb_array_length(r.datos -> 'vehs'), 0) vehiculos,
                            r.datos #>> '{cuenta,nombre}' nombre
                     from auth.users au
                     left join public.suscripciones s on s.user_id = au.id
                     left join public.respaldos r on r.user_id = au.id
                     order by au.created_at desc limit 300) u)
  ) into r;
  return r;
end $$;
revoke all on function public.admin_resumen() from public, anon;
grant execute on function public.admin_resumen() to authenticated;

-- 5) Dar o quitar Pro a mano (regalos, familia, soporte)
create or replace function public.admin_dar_pro(correo text, dias int) returns date
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid; nueva date;
begin
  if not public.es_admin() then raise exception 'solo administrador'; end if;
  if dias is null or dias < 1 or dias > 3650 then raise exception 'días inválidos'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(correo));
  if uid is null then raise exception 'Ese correo todavía no tiene cuenta en VehiX'; end if;
  insert into public.suscripciones as s (user_id, plan, estado, pro_hasta, actualizado)
  values (uid, 'mes', 'regalo', current_date + dias, now())
  on conflict (user_id) do update
    set pro_hasta = greatest(coalesce(s.pro_hasta, current_date), current_date) + dias,
        estado = case when s.estado = 'authorized' then s.estado else 'regalo' end,
        actualizado = now()
  returning pro_hasta into nueva;
  return nueva;
end $$;

create or replace function public.admin_quitar_pro(correo text) returns void
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid;
begin
  if not public.es_admin() then raise exception 'solo administrador'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(correo));
  if uid is null then raise exception 'Ese correo no tiene cuenta'; end if;
  update public.suscripciones set pro_hasta = current_date - 1, estado = 'cancelled', actualizado = now() where user_id = uid;
end $$;
revoke all on function public.admin_dar_pro(text, int), public.admin_quitar_pro(text) from public, anon;
grant execute on function public.admin_dar_pro(text, int), public.admin_quitar_pro(text) to authenticated;

-- 6) La suscripción puede ser un regalo del administrador
alter table public.suscripciones drop constraint if exists suscripciones_estado_check;

-- VehiX · Estadísticas de uso (instalaciones, uso diario, secciones). Pega en SQL Editor → Run.
-- Cada teléfono tiene un código anónimo; no se guarda nada de lo que la persona escribe.

create table if not exists public.dispositivos (
  dispositivo  text primary key check (length(dispositivo) between 8 and 64),
  plataforma   text not null default 'web',
  primera      timestamptz not null default now(),
  ultima       timestamptz not null default now(),
  user_id      uuid references auth.users(id) on delete set null
);
create table if not exists public.uso_diario (
  dia          date not null default current_date,
  dispositivo  text not null references public.dispositivos(dispositivo) on delete cascade,
  plataforma   text not null default 'web',
  user_id      uuid references auth.users(id) on delete set null,
  eventos      jsonb not null default '{}'::jsonb,
  primary key (dia, dispositivo)
);
create index if not exists uso_diario_dia on public.uso_diario (dia);
alter table public.dispositivos enable row level security;
alter table public.uso_diario enable row level security;
revoke all on public.dispositivos, public.uso_diario from anon, authenticated;

-- La app solo puede SUMAR contadores de su propio teléfono a través de esta función.
create or replace function public.registrar_uso(p_disp text, p_plat text, p_ev jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare plat text := left(coalesce(nullif(p_plat, ''), 'web'), 20); ev jsonb;
begin
  if p_disp is null or length(p_disp) not between 8 and 64 then return; end if;
  -- solo contadores numéricos pequeños, nombres cortos, máximo 40 claves
  select coalesce(jsonb_object_agg(left(k, 32), least(greatest(v::int, 0), 500)), '{}'::jsonb) into ev
  from (select key k, value v from jsonb_each_text(coalesce(p_ev, '{}'::jsonb)) where value ~ '^\d{1,4}$' limit 40) x;
  insert into public.dispositivos (dispositivo, plataforma, user_id) values (p_disp, plat, auth.uid())
  on conflict (dispositivo) do update set ultima = now(), plataforma = plat, user_id = coalesce(auth.uid(), dispositivos.user_id);
  insert into public.uso_diario as u (dia, dispositivo, plataforma, user_id, eventos)
  values (current_date, p_disp, plat, auth.uid(), ev)
  on conflict (dia, dispositivo) do update set
    user_id = coalesce(auth.uid(), u.user_id),
    eventos = (select coalesce(jsonb_object_agg(k, s), '{}'::jsonb) from (
                 select k, sum(v)::int s from (
                   select key k, value::int v from jsonb_each_text(u.eventos)
                   union all select key, value::int from jsonb_each_text(ev)) a group by k) b);
end $$;
grant execute on function public.registrar_uso(text, text, jsonb) to anon, authenticated;

-- Panel: todas las estadísticas (solo administrador)
create or replace function public.admin_estadisticas() returns json
language plpgsql stable security definer set search_path = public, auth as $$
declare r json;
begin
  if not public.es_admin() then raise exception 'solo administrador'; end if;
  with u30 as (select * from public.uso_diario where dia > current_date - 30),
       ev as (select e.key k, sum(e.value::int) n from u30, jsonb_each_text(u30.eventos) e group by 1),
       vehs as (select v from public.respaldos r, jsonb_array_elements(coalesce(r.datos -> 'vehs', '[]'::jsonb)) v)
  select json_build_object(
    'instalaciones', (select count(*) from public.dispositivos),
    'porPlataforma', (select coalesce(json_agg(json_build_object('p', plataforma, 'n', n) order by n desc), '[]') from
                       (select plataforma, count(*) n from public.dispositivos group by 1) x),
    'instPorDia',    (select coalesce(json_agg(json_build_object('d', d, 'n', n) order by d), '[]') from
                       (select primera::date d, count(*) n from public.dispositivos where primera > now() - interval '14 days' group by 1) x),
    'hoy',    (select count(*) from public.uso_diario where dia = current_date),
    'semana', (select count(distinct dispositivo) from public.uso_diario where dia > current_date - 7),
    'mes',    (select count(distinct dispositivo) from u30),
    'activosPorDia', (select coalesce(json_agg(json_build_object('d', dia, 'n', n) order by dia), '[]') from
                       (select dia, count(*) n from public.uso_diario where dia > current_date - 14 group by 1) x),
    'secciones', (select coalesce(json_agg(json_build_object('k', substr(k, 5), 'n', n) order by n desc), '[]') from ev where k like 'sec_%'),
    'acciones',  (select coalesce(json_agg(json_build_object('k', k, 'n', n) order by n desc), '[]') from ev where k not like 'sec_%'),
    'tipos',     (select coalesce(json_agg(json_build_object('k', t, 'n', n) order by n desc), '[]') from
                   (select coalesce(v #>> '{ficha,tipo}', 'moto') t, count(*) n from vehs group by 1) x),
    'marcas',    (select coalesce(json_agg(json_build_object('k', m, 'n', n) order by n desc), '[]') from
                   (select initcap(lower(trim(v #>> '{ficha,marca}'))) m, count(*) n from vehs
                    where coalesce(trim(v #>> '{ficha,marca}'), '') <> '' group by 1 order by 2 desc limit 8) x),
    'registros', (select json_build_object(
                    'vehiculos', count(*),
                    'cambios',   coalesce(sum(jsonb_array_length(coalesce(v -> 'hist', '[]'::jsonb))), 0),
                    'tanqueos',  coalesce(sum(jsonb_array_length(coalesce(v -> 'tanq', '[]'::jsonb))), 0),
                    'lujos',     coalesce(sum(jsonb_array_length(coalesce(v -> 'lujos', '[]'::jsonb))), 0)) from vehs),
    'topUsuarios', (select coalesce(json_agg(json_build_object('email', email, 'dias', dias, 'aperturas', ab) order by dias desc, ab desc), '[]') from
                   (select au.email, count(distinct u.dia) dias, coalesce(sum((u.eventos ->> 'abrir')::int), 0) ab
                    from u30 u join auth.users au on au.id = u.user_id group by au.email order by 2 desc, 3 desc limit 10) x)
  ) into r;
  return r;
end $$;
revoke all on function public.admin_estadisticas() from public, anon;
grant execute on function public.admin_estadisticas() to authenticated;

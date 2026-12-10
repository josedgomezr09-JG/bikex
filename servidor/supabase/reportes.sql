-- VehiX · Reportes de fallos y sugerencias que llegan al panel de administrador
create table if not exists public.reportes (
  id          bigint generated always as identity primary key,
  user_id     uuid default auth.uid() references auth.users(id) on delete set null,
  email       text check (length(email) <= 120),
  tipo        text not null default 'fallo' check (tipo in ('fallo','sugerencia','pago','otro')),
  mensaje     text not null check (length(mensaje) between 5 and 1500),
  seccion     text check (length(seccion) <= 40),
  version     text check (length(version) <= 20),
  plataforma  text check (length(plataforma) <= 30),
  equipo      text check (length(equipo) <= 300),
  errores     text check (length(errores) <= 2000),
  estado      text not null default 'nuevo' check (estado in ('nuevo','visto','resuelto')),
  respuesta   text check (length(respuesta) <= 1000),
  creado      timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
alter table public.reportes enable row level security;
drop policy if exists "crear reporte" on public.reportes;
drop policy if exists "ver mis reportes" on public.reportes;
drop policy if exists "admin maneja reportes" on public.reportes;
drop policy if exists "admin borra reportes" on public.reportes;
-- Cualquiera puede reportar (también si no pudo iniciar sesión); queda a su nombre si tiene sesión
create policy "crear reporte" on public.reportes for insert with check (user_id is null or user_id = auth.uid());
create policy "ver mis reportes" on public.reportes for select using (user_id = auth.uid() or public.es_admin());
create policy "admin maneja reportes" on public.reportes for update using (public.es_admin()) with check (public.es_admin());
create policy "admin borra reportes" on public.reportes for delete using (public.es_admin());
grant insert on public.reportes to anon, authenticated;
grant select, update, delete on public.reportes to authenticated;
-- el usuario no puede cambiar estado ni respuesta al crear
create or replace function public.reporte_limpio() returns trigger language plpgsql as $$
begin
  if not public.es_admin() then new.estado := 'nuevo'; new.respuesta := null; end if;
  return new;
end $$;
drop trigger if exists reporte_limpio on public.reportes;
create trigger reporte_limpio before insert on public.reportes for each row execute function public.reporte_limpio();

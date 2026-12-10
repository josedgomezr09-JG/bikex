-- VehiX · Pro gratis automático para cada cuenta nueva (días según ajustes.prueba_dias)
update public.ajustes set prueba_dias = 30, actualizado = now() where id = 1;

create or replace function public.dar_prueba_nuevo_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
declare dias int;
begin
  select coalesce(prueba_dias, 30) into dias from public.ajustes where id = 1;
  if coalesce(dias, 0) > 0 then
    insert into public.suscripciones (user_id, plan, estado, pro_hasta)
    values (new.id, 'mes', 'prueba', current_date + dias)
    on conflict (user_id) do nothing;
  end if;
  return new;
end $$;

drop trigger if exists vehix_prueba_nuevo on auth.users;
create trigger vehix_prueba_nuevo after insert on auth.users
  for each row execute function public.dar_prueba_nuevo_usuario();

-- Los que ya tienen cuenta y nunca tuvieron Pro también reciben sus 30 días desde hoy
insert into public.suscripciones (user_id, plan, estado, pro_hasta)
select u.id, 'mes', 'prueba', current_date + 30 from auth.users u
where not exists (select 1 from public.suscripciones s where s.user_id = u.id);

select (select count(*) from public.suscripciones where estado = 'prueba') as en_prueba;

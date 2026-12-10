-- VehiX · El usuario puede borrar su propia cuenta y todos sus datos (exigido por Google Play)
create or replace function public.borrar_mi_cuenta() returns void
language plpgsql security definer set search_path = public, auth as $$
declare yo uuid := auth.uid();
begin
  if yo is null then raise exception 'inicia sesión primero'; end if;
  delete from public.respaldos where user_id = yo;
  delete from public.suscripciones where user_id = yo;
  update public.dispositivos set user_id = null where user_id = yo;
  update public.uso_diario set user_id = null where user_id = yo;
  delete from auth.users where id = yo;
end $$;
revoke all on function public.borrar_mi_cuenta() from public, anon;
grant execute on function public.borrar_mi_cuenta() to authenticated;

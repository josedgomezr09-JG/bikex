-- VehiX · Control de Pro desde el panel (modo y funciones)
alter table public.ajustes add column if not exists pro_modo text not null default 'normal';
alter table public.ajustes drop constraint if exists ajustes_pro_modo_check;
alter table public.ajustes add constraint ajustes_pro_modo_check check (pro_modo in ('normal','gratis','apagado'));
alter table public.ajustes add column if not exists pro_funciones jsonb not null default '{"resumen":true,"pdf":true,"fotos":true}'::jsonb;
select pro_modo, pro_funciones, prueba_dias from public.ajustes;

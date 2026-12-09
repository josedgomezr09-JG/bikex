// Crea la suscripción en Mercado Pago para el usuario que llama y devuelve el link de pago (init_point).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const PRECIOS = { mes: { monto: 4900, frecuencia: 1, nombre: 'VehiX Pro mensual' }, anio: { monto: 39900, frecuencia: 12, nombre: 'VehiX Pro anual' } } as const;
const APP_URL = Deno.env.get('APP_URL') ?? 'https://josedgomezr09-jg.github.io/bikex/';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'método no permitido' }, 405);

  // ¿Quién es? (token de la sesión de la app)
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data: { user } } = await sb.auth.getUser();
  if (!user?.email) return json({ error: 'inicia sesión primero' }, 401);

  const { plan } = await req.json().catch(() => ({}));
  const base = PRECIOS[plan as keyof typeof PRECIOS];
  if (!base) return json({ error: 'plan inválido' }, 400);
  // Precios del panel de administrador (tabla ajustes); si falla, usa los de arriba.
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: aj } = await admin.from('ajustes').select('precio_mes,precio_anio,pagos').eq('id', 1).maybeSingle();
  if (aj && aj.pagos === false) return json({ error: 'pagos apagados' }, 403);
  const monto = plan === 'anio' ? (aj?.precio_anio || base.monto) : (aj?.precio_mes || base.monto);
  const p = { ...base, monto };

  const r = await fetch('https://api.mercadopago.com/preapproval', {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('MP_ACCESS_TOKEN')}`, 'Content-Type': 'application/json', 'X-Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify({
      reason: p.nombre,
      external_reference: user.id,
      payer_email: user.email,
      back_url: APP_URL + '#pro',
      status: 'pending',
      auto_recurring: { frequency: p.frecuencia, frequency_type: 'months', transaction_amount: p.monto, currency_id: 'COP' },
    }),
  });
  const mp = await r.json();
  if (!r.ok || !mp.init_point) { console.error('MP', r.status, mp); return json({ error: 'Mercado Pago no respondió' }, 502); }

  // Guarda el intento (el webhook lo activa cuando el pago se aprueba).
  await admin.from('suscripciones').upsert({ user_id: user.id, plan, estado: 'pending', mp_preapproval: mp.id, actualizado: new Date().toISOString() }, { onConflict: 'user_id', ignoreDuplicates: false });
  // No baja pro_hasta de alguien que ya pagó: upsert sin pro_hasta lo conserva.
  return json({ init_point: mp.init_point });
});

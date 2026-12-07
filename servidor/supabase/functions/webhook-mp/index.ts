// Recibe los avisos de Mercado Pago, verifica la firma y actualiza la suscripción del usuario.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const MP = 'https://api.mercadopago.com';
const token = () => Deno.env.get('MP_ACCESS_TOKEN')!;
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

async function firmaValida(req: Request, dataId: string) {
  const secreto = Deno.env.get('MP_WEBHOOK_SECRET');
  if (!secreto) return false;
  const partes = Object.fromEntries((req.headers.get('x-signature') ?? '').split(',').map((p) => p.trim().split('=') as [string, string]));
  const reqId = req.headers.get('x-request-id') ?? '';
  if (!partes.ts || !partes.v1) return false;
  const manifiesto = `id:${dataId.toLowerCase()};request-id:${reqId};ts:${partes.ts};`;
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(manifiesto))) === partes.v1;
}

const mas = (d: Date, dias: number) => { const x = new Date(d); x.setUTCDate(x.getUTCDate() + dias); return x.toISOString().slice(0, 10); };

async function actualizarDesdePreapproval(id: string) {
  const r = await fetch(`${MP}/preapproval/${id}`, { headers: { Authorization: `Bearer ${token()}` } });
  if (!r.ok) return;
  const s = await r.json();
  const userId = s.external_reference;
  if (!userId) return;
  const plan = s.auto_recurring?.frequency === 12 ? 'anio' : 'mes';
  const fila: Record<string, unknown> = { user_id: userId, plan, estado: s.status, mp_preapproval: s.id, actualizado: new Date().toISOString() };
  if (s.status === 'authorized') {
    // Pro hasta el próximo cobro + 3 días de gracia por si el cobro se demora.
    const prox = s.next_payment_date ? new Date(s.next_payment_date) : new Date(Date.now() + (plan === 'anio' ? 365 : 31) * 864e5);
    fila.pro_hasta = mas(prox, 3);
  }
  // Si cancela o pausa, se conserva pro_hasta: sigue Pro hasta el final de lo que ya pagó.
  await admin.from('suscripciones').upsert(fila, { onConflict: 'user_id' });
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const body = await req.json().catch(() => ({} as any));
  const tipo = body.type ?? url.searchParams.get('type') ?? url.searchParams.get('topic');
  const dataId = String(url.searchParams.get('data.id') ?? body.data?.id ?? '');
  if (!dataId) return new Response('ok');
  if (!(await firmaValida(req, dataId))) return new Response('firma inválida', { status: 401 });

  if (tipo === 'subscription_preapproval') await actualizarDesdePreapproval(dataId);
  if (tipo === 'subscription_authorized_payment') {
    // Cada cobro mensual/anual aprobado: renueva desde la suscripción.
    const r = await fetch(`${MP}/authorized_payments/${dataId}`, { headers: { Authorization: `Bearer ${token()}` } });
    if (r.ok) { const p = await r.json(); if (p.preapproval_id) await actualizarDesdePreapproval(p.preapproval_id); }
  }
  return new Response('ok');
});

// Configuración de VehiX. La URL y la "publishable key" de Supabase son públicas (no son contraseñas):
// la seguridad la ponen las reglas RLS de la base de datos.
window.VEHIX_CFG = {
  supabaseUrl: 'https://uuwdqmpnvhpsipgpgmte.supabase.co',
  supabaseAnonKey: 'sb_publishable_cLIcAqBFbc3weIAvZXDFcg_OPw-IAnt',
  pagos: false   // true cuando el servidor de pagos de Mercado Pago esté subido
};

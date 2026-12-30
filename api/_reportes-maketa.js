// «Reportar un problema» de MAKETA (Bruno, 30-dic-2026): sus reportes caen en ESTA lista, marcados «Maketa».
//
//   POST ?recurso=reportes-maketa   header  x-maketa-llave: <MAKETA_LLAVE>
//     { autor, tipo, texto, gravedad?, fotos?, seccion?, url? }   → { ok, id }
//
// 🔴 Sin sesión: la llama el SERVIDOR de Maketa, y la llave es la puerta. Por eso es un archivo aparte de `_reportes.js`
// (un verbo abierto no convive con verbos con login) y SÓLO crea: ⛔ lee, ⛔ marca, ⛔ cambia nada.
// El autor viaja en el cuerpo, al revés que allá: Maketa lo saca de su propia sesión.
import { createClient } from '@supabase/supabase-js';
import { reporteDeMaketa } from '../lib/reportes/core.core.js';
import { HEADER_LLAVE_MAKETA, esLlaveDeMaketa } from '../lib/solicitudes/para-maketa.core.js';

export default async function handler(req, res) {
  if (!esLlaveDeMaketa(req.headers[HEADER_LLAVE_MAKETA], process.env.MAKETA_LLAVE)) {
    return res.status(403).json({ error: 'Llave de Maketa inválida.' });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Esta puerta sólo crea reportes.' });

  let fila;
  try {
    fila = reporteDeMaketa(req.body);
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY;
  if (!key) return res.status(500).json({ error: 'Faltan credenciales de Supabase.' });
  try {
    const sb = createClient(process.env.SUPABASE_URL || 'https://srqzzffmiiescffabtlc.supabase.co', key);
    const { data, error } = await sb.from('reportes').insert(fila).select('id').single();
    if (error) throw new Error(error.message);
    return res.status(200).json({ ok: true, id: data.id });
  } catch (e) {
    return res.status(500).json({ error: e.message || 'Error inesperado' });
  }
}

// Los errores del monitor, guardados solos (Bruno, 16-dic-2026). Tabla `errores_monitor` (sql/migrate-errores-monitor.sql).
//
//   POST { recurso:'errores', action:'guardar', errores:[…] }   → { ok, guardados }        cualquiera con sesión
//   GET  ?recurso=errores&dias=7                                → { ok, dias, total, grupos }   ⚠️ SOLO admin (lo lee /bruno)
//
// ⛔ Archivo `_`: NO es una ruta, entra por `api/datos.js` con `?recurso=errores` (el plan admite 12 funciones).
// 1. **No valida `store`**: base de BDI, como `_reportes.js`.
// 2. 🔑 **`usuario` sale de `perfil.name`, NUNCA del body.**
// 3. El texto se limpia OTRA VEZ acá (`errorValido`): lo que manda el navegador ⛔ se da por limpio.
import { createClient } from '@supabase/supabase-js';
import { exigirUsuario } from './_auth.js';
import { esAdmin } from '../lib/permisos.core.js';
import { agruparErrores, errorValido, MAX_POR_ENVIO } from '../lib/errores/core.core.js';

const CAMPOS = 'ocurrio_en, usuario, marca, pantalla, tipo, accion, estado, texto, huella, normal';
/** PostgREST corta en 1000 por respuesta: se lee de a páginas hasta este tope, y si se llega se dice. */
const PAGINA = 1000;
const TOPE = 5000;

const sinTabla = (e) => /errores_monitor/.test(String((e && e.message) || '')) && /does not exist|schema cache/.test(String((e && e.message) || ''));
const FALTA_SQL = 'Falta correr sql/migrate-errores-monitor.sql en la base de BDI.';

export default async function handler(req, res) {
  const perfil = await exigirUsuario(req, res);
  if (!perfil) return;
  const yo = perfil.name || null;
  if (!yo) return res.status(400).json({ error: 'La sesión no tiene nombre; volvé a entrar.' });

  const url = process.env.SUPABASE_URL || 'https://srqzzffmiiescffabtlc.supabase.co';
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY;
  if (!key) return res.status(500).json({ error: 'Faltan credenciales de Supabase.' });
  const sb = createClient(url, key);

  try {
    if (req.method === 'GET') {
      if (!esAdmin(perfil)) return res.status(403).json({ error: 'Los errores los ve un admin.' });
      const dias = Math.min(90, Math.max(1, Math.trunc(Number(req.query && req.query.dias)) || 7));
      const desde = new Date(Date.now() - dias * 864e5).toISOString();
      const filas = [];
      while (filas.length < TOPE) {
        const { data, error } = await sb.from('errores_monitor').select(CAMPOS).gte('ocurrio_en', desde)
          .order('ocurrio_en', { ascending: false }).order('id').range(filas.length, filas.length + PAGINA - 1);
        if (error && sinTabla(error)) return res.status(409).json({ error: FALTA_SQL });
        if (error) throw new Error(error.message);
        filas.push(...(data || []));
        if (!data || data.length < PAGINA) break;
      }
      return res.status(200).json({ ok: true, dias, total: filas.length, cortado: filas.length >= TOPE, grupos: agruparErrores(filas) });
    }

    if (req.method === 'POST') {
      const b = req.body || {};
      if (b.action !== 'guardar') return res.status(400).json({ error: 'action inválida (guardar)' });
      const filas = (Array.isArray(b.errores) ? b.errores : []).slice(0, MAX_POR_ENVIO).map((e) => errorValido(e)).filter(Boolean);
      if (!filas.length) return res.status(400).json({ error: 'Sin errores para guardar.' });
      // El mismo id dos veces en una tanda haría fallar el upsert entero.
      const unicas = [...new Map(filas.map((f) => [f.id, { ...f, usuario: yo }])).values()];
      const { error } = await sb.from('errores_monitor').upsert(unicas, { onConflict: 'id', ignoreDuplicates: true });
      if (error && sinTabla(error)) return res.status(409).json({ error: FALTA_SQL });
      if (error) throw new Error(error.message);
      return res.status(200).json({ ok: true, guardados: unicas.length });
    }

    return res.status(405).json({ error: 'Método no permitido' });
  } catch (e) {
    return res.status(500).json({ error: e.message || 'Error inesperado' });
  }
}

// «Ayuda / problemas» — el botón de abajo a la derecha (Bruno, 12-oct-2026). Tabla `reportes`.
//
//   GET  ?recurso=reportes                          → { ok, reportes }   ⚠️ SOLO admin (sin los del panel)
//   GET  ?recurso=reportes&de=panel                 → los del panel de WhatsApp, para quien ve el panel (Darío, 14-dic)
//   POST { recurso:'reportes', action:'crear', tipo, texto, gravedad?, fotos?, seccion?, url? }   → { ok, id }
//   POST { recurso:'reportes', action:'estado', id, estado }                   ⚠️ SOLO admin
//   POST { recurso:'reportes', action:'gravedad', id, gravedad|null }          ⚠️ SOLO admin
//
// ⛔ Archivo `_`: NO es una ruta, entra por `api/datos.js` con `?recurso=reportes`. El plan Hobby de
// Vercel admite 12 funciones: un `api/reportes.js` frena todos los deploys sin error visible.
//
// 1. **No valida `store`**: el monitor es uno solo; base de BDI, como `_organizacion.js`.
// 2. **Crear lo puede cualquiera con sesión** —es la contracara de que exista—; leer y resolver, un admin.
// 3. 🔑 **`autor` sale de `perfil.name`, NUNCA del body.**
import { createClient } from '@supabase/supabase-js';
import { exigirUsuario } from './_auth.js';
import { esAdmin, puedeVerAlguna } from '../lib/permisos.core.js';
import { esDelPanel, gravedadValida, reporteValido, SECCION_PANEL } from '../lib/reportes/core.core.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CAMPOS = 'id, creado_en, autor, tipo, texto, gravedad, fotos, seccion, url, estado, resuelto_por, resuelto_en';

/** Siempre la base de BDI: acá no hay marca. */
function cfgMaestra() {
  return {
    url: process.env.SUPABASE_URL || 'https://srqzzffmiiescffabtlc.supabase.co',
    key: process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY,
  };
}

const sinTabla = (e) => /reportes/.test(String((e && e.message) || '')) && /does not exist|schema cache/.test(String((e && e.message) || ''));

export default async function handler(req, res) {
  const perfil = await exigirUsuario(req, res);
  if (!perfil) return;
  const yo = perfil.name || null;
  if (!yo) return res.status(400).json({ error: 'La sesión no tiene nombre; volvé a entrar.' });

  const cfg = cfgMaestra();
  if (!cfg.url || !cfg.key) return res.status(500).json({ error: 'Faltan credenciales de Supabase.' });
  const sb = createClient(cfg.url, cfg.key);
  const admin = esAdmin(perfil);
  // El mismo gate que el panel (`app/[[...seccion]]/page.tsx` y `api/_crm.js`).
  const delPanel = puedeVerAlguna(perfil, 'bdi', ['clientes']);

  try {
    if (req.method === 'GET') {
      if (req.query && req.query.de === 'panel') {
        if (!delPanel) return res.status(403).json({ error: 'Tu usuario no tiene acceso al panel.' });
        const { data, error } = await sb.from('reportes').select(CAMPOS).like('seccion', `${SECCION_PANEL}%`).order('creado_en', { ascending: false }).limit(200);
        if (error && sinTabla(error)) return res.status(409).json({ error: 'Falta correr sql/migrate-reportes.sql, sql/migrate-reportes-gravedad.sql o sql/migrate-reportes-fotos.sql en la base de BDI.' });
        if (error) throw new Error(error.message);
        return res.status(200).json({ ok: true, reportes: data || [] });
      }
      if (!admin) return res.status(403).json({ error: 'Los reportes los ve un admin.' });
      const { data, error } = await sb.from('reportes').select(CAMPOS).order('creado_en', { ascending: false }).limit(300);
      if (error && sinTabla(error)) return res.status(409).json({ error: 'Falta correr sql/migrate-reportes.sql, sql/migrate-reportes-gravedad.sql o sql/migrate-reportes-fotos.sql en la base de BDI.' });
      if (error) throw new Error(error.message);
      // Los del panel son de Darío: ⛔ van a la lista general.
      return res.status(200).json({ ok: true, reportes: (data || []).filter((r) => !esDelPanel(r.seccion)).slice(0, 200) });
    }

    if (req.method === 'POST') {
      const b = req.body || {};
      if (b.action === 'crear') {
        let r;
        try {
          r = reporteValido(b);
        } catch (e) {
          return res.status(400).json({ error: e.message });
        }
        const { data, error } = await sb.from('reportes').insert({ ...r, autor: yo }).select('id').single();
        if (error && sinTabla(error)) return res.status(409).json({ error: 'Falta correr sql/migrate-reportes.sql, sql/migrate-reportes-gravedad.sql o sql/migrate-reportes-fotos.sql en la base de BDI.' });
        if (error) throw new Error(error.message);
        return res.status(200).json({ ok: true, id: data.id });
      }
      if (b.action === 'estado') {
        const id = String(b.id || '');
        if (!UUID.test(id)) return res.status(400).json({ error: 'id inválido.' });
        if (!admin) {
          // Quien usa el panel marca los suyos (los del panel), aunque no sea admin.
          if (!delPanel) return res.status(403).json({ error: 'Sólo un admin marca un reporte.' });
          const { data: actual, error: e1 } = await sb.from('reportes').select('seccion').eq('id', id).maybeSingle();
          if (e1) throw new Error(e1.message);
          if (!actual) return res.status(404).json({ error: 'Ese reporte no existe.' });
          if (!esDelPanel(actual.seccion)) return res.status(403).json({ error: 'Sólo un admin marca un reporte.' });
        }
        if (!['abierto', 'resuelto'].includes(b.estado)) return res.status(400).json({ error: 'Estado inválido.' });
        const resuelto = b.estado === 'resuelto';
        const { data, error } = await sb.from('reportes')
          .update({ estado: b.estado, resuelto_por: resuelto ? yo : null, resuelto_en: resuelto ? new Date().toISOString() : null })
          .eq('id', id).select(CAMPOS).maybeSingle();
        if (error) throw new Error(error.message);
        if (!data) return res.status(404).json({ error: 'Ese reporte no existe.' });
        return res.status(200).json({ ok: true, reporte: data });
      }
      if (b.action === 'gravedad') {
        if (!admin) return res.status(403).json({ error: 'Sólo un admin cambia la gravedad.' });
        const id = String(b.id || '');
        if (!UUID.test(id)) return res.status(400).json({ error: 'id inválido.' });
        const gravedad = b.gravedad || null;
        if (gravedad && !gravedadValida(gravedad)) return res.status(400).json({ error: 'Gravedad inválida.' });
        const { data, error } = await sb.from('reportes').update({ gravedad }).eq('id', id).select(CAMPOS).maybeSingle();
        if (error) throw new Error(error.message);
        if (!data) return res.status(404).json({ error: 'Ese reporte no existe.' });
        return res.status(200).json({ ok: true, reporte: data });
      }
      return res.status(400).json({ error: 'action inválida (crear, estado, gravedad)' });
    }

    return res.status(405).json({ error: 'Método no permitido' });
  } catch (e) {
    return res.status(500).json({ error: e.message || 'Error inesperado' });
  }
}

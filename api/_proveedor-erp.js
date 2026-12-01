// El proveedor de cada producto según Areben Gestión (`producto.proveedor_id` → `proveedor`), para completar el análisis.
//
//   GET/POST /api/datos?recurso=proveedor-erp&store=zattia   → { ok, proveedores: { '<product_id>': '<nombre>' },
//                                                               codigos: { '<product_id>': '<código del proveedor>' } }
//
// POR QUÉ (Darío 1-dic, Bruno no veía todo FEI en «Ventas por proveedor»): el análisis agrupa por `productos.proveedor`, el
// texto de la copia de GN. Lo que entró después por Ingresos (OC-3058 de FEI, los bikinis de la OC 3067, …) tiene el
// proveedor en la ficha del ERP (`fichaDeIngresos` lo pone en `producto.proveedor_id`) pero ese texto vacío ⇒ quedaba afuera:
// medido 1-dic en Zattia, 130 productos (52 Zattia, 21 Natural Ind, 13 Psychic, 4 de FEI…).
//
// - Devuelve SÓLO los que tienen ficha de proveedor. El nombre es el de GN (`nombre_gn`) si lo hay, así cae en el mismo
//   grupo que los que ya venían con texto; si no, el de la ficha.
// - Pide sesión y nada más: los nombres de proveedor ya viajaban a todos en `productos.proveedor`.
// - 🔴 Quien llama lo usa sólo para completar el vacío (`lib/proveedor-erp.ts`): el texto de GN que ya está ⛔ se pisa.
// - `codigos` (Darío 1-dic): el código del proveedor de la ficha (`producto.codigo_proveedor`), para que el buscador de
//   Análisis › Productos encuentre «26w-210» como ya lo hace ERP › Productos. Viaja igual que el nombre: sólo con sesión.
import { exigirUsuario } from './_auth.js';
import { conMotor } from './_motor-pg.js';

export async function leerProveedoresErp(db) {
  const { rows } = await db.query(`select p.id::text as id, coalesce(nullif(trim(pr.nombre_gn), ''), pr.nombre) as nombre
    from producto p join proveedor pr on pr.empresa_id = p.empresa_id and pr.id = p.proveedor_id
    where p.proveedor_id is not null`);
  const proveedores = {};
  for (const r of rows) if (r.nombre && r.nombre.trim()) proveedores[r.id] = r.nombre.trim();
  return proveedores;
}

export async function leerCodigosErp(db) {
  const { rows } = await db.query(`select id::text as id, trim(codigo_proveedor) as codigo from producto
    where nullif(trim(codigo_proveedor), '') is not null`);
  const codigos = {};
  for (const r of rows) codigos[r.id] = r.codigo;
  return codigos;
}

export default async function handler(req, res) {
  const perfil = await exigirUsuario(req, res);
  if (!perfil) return;
  const store = String(req.query?.store || (req.body && req.body.store) || '').toLowerCase();
  if (!['bdi', 'zattia'].includes(store)) return res.status(400).json({ error: 'store inválido (usá bdi o zattia)' });
  try {
    const r = await conMotor(store, 'El proveedor de los productos', async (db) => ({ proveedores: await leerProveedoresErp(db), codigos: await leerCodigosErp(db) }));
    if (r.status) return res.status(r.status).json({ ok: false, error: r.error });
    return res.status(200).json({ ok: true, proveedores: r.proveedores, codigos: r.codigos });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
}

/**
 * Las prendas de Stunned que se miden en Descripción y medidas, EN EL ORDEN en que se miden.
 *
 * 🆕 Bruno, 11-dic-2026: el equipo mide las prendas del Drop 3 en la sesión de fotos «en orden de
 * importancia» y, a medida que miden, la tabla se sube a la tienda de Stunned por tandas.
 *
 * 🔴 **El orden de esta lista ES la prioridad que ve el equipo.** Hoy es el de la tienda: el de
 * importancia lo elige Bruno (pendiente al escribir esto). Cambiar el orden = mover renglones acá.
 *
 * Los `id` son los productos de Tienda Nube de Stunned (store 7516263): son las 23 del Drop 3 que
 * se cargaron el 10-dic (`~/Documents/stunned-drop-3/descripciones/borrador.json`).
 */
export const PRENDAS_STUNNED = [
  { id: '386224345', nombre: 'REMERA RACING' },
  { id: '386224360', nombre: 'REMERA RAGLAN CAMO' },
  { id: '386224374', nombre: 'REMERA SPORTY' },
  { id: '386224388', nombre: 'REMERA STARS' },
  { id: '386224400', nombre: 'REMERA SETTLE' },
  { id: '386224412', nombre: 'REMERA COOLS' },
  { id: '386224423', nombre: 'REMERA STARRY RED' },
  { id: '386224436', nombre: 'REMERA STAR' },
  { id: '386224452', nombre: 'REMERA BURST' },
  { id: '386224459', nombre: 'REMERA NN' },
  { id: '386224468', nombre: 'REMERA BOX' },
  { id: '386224481', nombre: 'REMERA BUTTER' },
  { id: '386224497', nombre: 'BUZO LION' },
  { id: '386224510', nombre: 'BUZO LEMON' },
  { id: '386224521', nombre: 'BUZO SKY' },
  { id: '386224537', nombre: 'REMERA CAMO' },
  { id: '386224549', nombre: 'REMERA RESERVED' },
  { id: '386224558', nombre: 'REMERA CROSS' },
  { id: '386224568', nombre: 'BERMUDA CAMO NN' },
  { id: '386224586', nombre: 'BERMUDA BASIC' },
  { id: '386224594', nombre: 'BERMUDA SWOOSH' },
  { id: '386224606', nombre: 'BERMUDA SPLIT' },
  { id: '386224616', nombre: 'BERMUDA NIGHT' },
];

/** Los talles de Stunned. La tabla de la tienda va siempre de S a XL. */
export const TALLES_STUNNED = ['S', 'M', 'L', 'XL'];

/**
 * Qué se le mide a una prenda de Stunned, por su nombre: la familia del diccionario de medidas.
 *
 * - Remeras ⇒ `tops` y buzos ⇒ `abrigo`: ancho, largo y largo de manga (la tabla de la tienda).
 * - Bermudas ⇒ `pantalon`: contorno de cintura (la mitad, se publica ×2), ancho de pierna y largo.
 *   Lo decidió Bruno el 11-dic-2026: «lo del pantalón».
 *
 * Un nombre que no empieza con ninguna ⇒ `null`: la pantalla ⛔ dibuja casilleros que no sabe.
 */
export function familiaStunned(nombre) {
  const n = String(nombre || '').trim().toUpperCase();
  if (n.startsWith('REMERA')) return 'tops';
  if (n.startsWith('BUZO')) return 'abrigo';
  if (n.startsWith('BERMUDA')) return 'pantalon';
  return null;
}

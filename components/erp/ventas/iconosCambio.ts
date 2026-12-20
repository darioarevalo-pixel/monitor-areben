/** Los íconos de la maqueta del cambio de productos (v6.6), tal cual: trazos de 24×24 (`.ctn .ic`). */
export const ICONOS_CAMBIO: Record<string, string> = {
  // La falla con envío (Tablero 2557 parte 6): copiar el mensaje y subir la foto.
  'copiar': '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/>',
  'camara': '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  'bolsa': '<path d="M6 7h12l-1 14H7z"/><path d="M9 7a3 3 0 0 1 6 0"/>',
  'casa': '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/>',
  'tienda': '<path d="M4 10v10h16V10"/><path d="M3 10 5 4h14l2 6"/><path d="M3 10a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M10 20v-5h4v5"/>',
  'camion': '<path d="M3 7h11v9H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="1.6"/><circle cx="17" cy="18" r="1.6"/>',
  'tarjeta': '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h3"/>',
  'deposito': '<path d="M3 9 12 4l9 5v11H3z"/><path d="M7 20v-7h10v7M7 16h10"/>',
  'factura': '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  'persona': '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  'cambio': '<path d="M7 7h13l-3-3M17 17H4l3 3"/>',
  'sacar': '<path d="M6 6l12 12M18 6 6 18"/>',
  'volver': '<path d="M4 9h11a5 5 0 0 1 0 10H9"/><path d="m8 5-4 4 4 4"/>',
  'mas': '<path d="M12 5v14M5 12h14"/>',
  'check': '<path d="m5 12.5 4.5 4.5L19 7"/>',
  'caja': '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/>',
  'cajavacia': '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="m9.5 10.5 5 5M14.5 10.5l-5 5"/>',
  'pide': '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M17 9a2.5 2.5 0 1 1 2.5 2.5V13M19.5 16v.01"/>',
  'puntos': '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
  'lapiz': '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  'afuera': '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',
  'x': '<path d="M6 6l12 12M18 6 6 18"/>',
  'lupa': '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  'banco': '<path d="M3 10 12 4l9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/>',
  'billete': '<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9.5v5M18 9.5v5"/>',
  'regalo': '<rect x="3.5" y="9" width="17" height="11" rx="1.5"/><path d="M2.5 9h19M12 9v11M12 9c-2-4-6-4-6-1.5S10 9 12 9c2 0 6 1 6-1.5S14 5 12 9"/>',
  'campana': '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  'sube': '<path d="M12 19V5M6 11l6-6 6 6"/>',
  'baja': '<path d="M12 5v14M6 13l6 6 6-6"/>',
  'igual': '<path d="M5 9h14M5 15h14"/>',
  // «Cancelar» con motivo (maqueta 14-dic): el botón, Arrepentimiento / Vuelve a, Pendiente de devolución.
  'anular': '<circle cx="12" cy="12" r="9"/><path d="m8.5 8.5 7 7M15.5 8.5l-7 7"/>',
  'retorno': '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  'reloj': '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  'etiqueta': '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8" r="1.2"/>',
  'flecha': '<path d="M5 12h14M13 6l6 6-6 6"/>',
  'candado': '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  'ajuste': '<path d="M3 9 12 4l9 5v11H3z"/><path d="M9 15h6"/>',
  'dots': '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
  'print': '<path d="M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z"/>',
  'plata': '<path d="M12 3v18M16.5 7.5c0-1.7-2-3-4.5-3s-4.5 1.3-4.5 3 2 2.7 4.5 3 4.5 1.3 4.5 3-2 3-4.5 3-4.5-1.3-4.5-3"/>',
}

/** Los colores de las fundas (la maqueta); lo que no está, gris. */
export const COLOR_FUNDA: Record<string, string> = { Blanco: '#f8fafc', Gris: '#9ca3af', Negro: '#1f2937', Rosa: '#f9a8d4', Transparente: '#dbeafe', 'Marrón': '#92400e', Pink: '#ec4899', Rojo: '#ef4444', Azul: '#3b82f6', Verde: '#22c55e', Lila: '#c4b5fd', Celeste: '#7dd3fc', Amarillo: '#fde047', Beige: '#e7d8c9', Dorado: '#d4af37', Plateado: '#cbd5e1', Violeta: '#8b5cf6', Naranja: '#fb923c', Fucsia: '#d946ef', Nude: '#e8c4a8', Crema: '#fdf6e3', Chocolate: '#7b3f00', Bordo: '#7f1d1d', Coral: '#fb7185', Mostaza: '#d4a017', Turquesa: '#2dd4bf', Menta: '#a7f3d0', Lavanda: '#e9d5ff' }
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const COLOR_NORM = new Map(Object.entries(COLOR_FUNDA).map(([k, v]) => [norm(k), v]))
/** El color de una variante: el primer valor que es un color conocido. */
export const colorDe = (valores: string[]): string | null => { for (const v of valores) { const c = COLOR_NORM.get(norm(String(v).trim())); if (c) return c } return null }


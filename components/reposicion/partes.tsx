'use client'

/**
 * Las piezas de Reposición con la forma del POS (Bruno y Darío, 12-dic-2026; prototipo
 * https://claude.ai/artifact/At5PiVonU5wBjcN8T5ZgCg): la barra oscura de arriba, la foto del producto, los íconos de las
 * marcas y la franja de pasos de la preparación. Sin lógica: las usan la lista, la preparación, el Historial y Configurar.
 */

import { useState, type ReactNode } from 'react'
import { Chips, Icono, Lightbox, color, font, radius, space, weight } from '@/components/ui'
import type { OrdenLista } from '@/lib/reposicion/orden'

/** La barra oscura del POS (`--mo-side-bg`): a la izquierda qué es, a la derecha las acciones de la pantalla. */
export function BarraRepo({ izquierda, derecha }: { izquierda: ReactNode; derecha: ReactNode }) {
  return (
    <header className="repo-top">
      <style>{`
        .repo-top { display: flex; align-items: center; flex-wrap: wrap; gap: ${space[2]}px ${space[3]}px; min-height: 56px; padding: ${space[2]}px ${space[4]}px; background: ${color.sideBg}; color: ${color.sideInk}; border-radius: ${radius.xl}px; margin-bottom: ${space[3]}px; }
        .repo-top .repo-tbtn { height: 36px; padding: 0 ${space[3]}px; border-radius: ${radius.md}px; border: 1px solid ${color.sideLine}; background: transparent; color: ${color.sideInk}; font-size: ${font.base}px; font-weight: ${weight.semibold}; white-space: nowrap; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: ${space[2]}px; }
        .repo-top .repo-tbtn:hover { background: ${color.sideHover}; }
        .repo-top .repo-tbtn:disabled { opacity: .45; cursor: not-allowed; }
        .repo-top .repo-tbtn.icono { width: 36px; padding: 0; }
        .repo-top .repo-tbtn[aria-pressed="true"] { color: ${color.sideAccent}; border-color: ${color.sideAccent}; }
        .repo-seg { display: flex; gap: 4px; background: rgba(255,255,255,.06); padding: 3px; border-radius: 9px; }
        .repo-seg button { height: 30px; padding: 0 12px; border-radius: 7px; border: 0; background: transparent; color: ${color.sideInk2}; font-weight: ${weight.semibold}; font-size: ${font.base}px; cursor: pointer; }
        .repo-seg button[aria-pressed="true"] { background: ${color.sideBg2}; color: ${color.sideActiveInk}; }
        .repo-seg button:disabled { cursor: not-allowed; opacity: .6; }
        .repo-tabs { display: flex; gap: 2px; align-self: stretch; margin-left: ${space[2]}px; }
        .repo-tabs button { height: 56px; padding: 0 ${space[3]}px; border: 0; background: transparent; color: ${color.sideInk2}; font-size: ${font.md}px; font-weight: ${weight.bold}; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; box-shadow: inset 0 -3px 0 transparent; }
        .repo-tabs button[aria-current="page"] { color: ${color.sideActiveInk}; box-shadow: inset 0 -3px 0 ${color.sideAccent}; }
        .repo-tab-n { font-size: 11px; font-weight: ${weight.bold}; padding: 1px 7px; border-radius: 999px; background: rgba(255,255,255,.12); color: ${color.sideInk}; }
      `}</style>
      {izquierda}
      <div style={{ marginLeft: 'auto', display: 'flex', gap: space[2], flexWrap: 'wrap', alignItems: 'center' }}>{derecha}</div>
    </header>
  )
}

/** El ⓘ de la barra: la explicación va en una ventana, ⛔ en un párrafo fijo (la regla del POS). */
export const IconoInfo = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v6M12 7.5v.5" />
  </svg>
)

/** Las cuatro marcas de un producto, con su ícono sutil (Bruno 12-dic: «lo más sutiles posibles»). */
export type Marca = 'pedido' | 'exhibir' | 'alarma' | 'noEncontrado'
const TONO: Record<Marca, { fg: string; bg: string; borde: string }> = {
  pedido: { fg: color.successInk, bg: color.successBg, borde: color.successBorder },
  exhibir: { fg: color.warningInk, bg: color.warningBg, borde: color.warningBorder },
  alarma: { fg: color.brand, bg: color.brandBg, borde: color.brandBorder },
  noEncontrado: { fg: color.dangerInk, bg: color.dangerBg, borde: color.dangerBorder },
}
/** Las palabras que la pantalla YA decía (Bruno 12-dic: «la referencia está fuera del vocabulario»). */
export const PALABRA_MARCA: Record<Marca, string> = { pedido: 'para pedido', exhibir: 'para exhibir', alarma: 'con alarma, sin precio', noEncontrado: 'No encontrado' }

function TrazoMarca({ m, size }: { m: Marca; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none' }}>
      {m === 'pedido' && (
        <>
          <path d="M6 7h12l-1 13H7z" />
          <path d="M9 7a3 3 0 0 1 6 0" />
        </>
      )}
      {m === 'exhibir' && (
        <>
          <path d="M3 12V4h8l9 9-8 8z" />
          <circle cx="7.5" cy="8.5" r="1.2" />
        </>
      )}
      {m === 'alarma' && (
        <>
          <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" />
          <path d="M10 20.5a2 2 0 0 0 4 0" />
        </>
      )}
      {m === 'noEncontrado' && (
        <>
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="M15.5 15.5L20 20" />
          <path d="M8.5 8.5l4 4M12.5 8.5l-4 4" />
        </>
      )}
    </svg>
  )
}

/** La marca sólo con el ícono (la lista: «así no ensancha la vista»); la palabra, al pasar el mouse. */
export function IconoMarca({ m, title, texto }: { m: Marca; title?: string; /** Al lado del ícono: el número del pedido. */ texto?: string }) {
  const t = TONO[m]
  if (texto) return <ChipMarca m={m} texto={texto} title={title} />
  return (
    <span role="img" aria-label={PALABRA_MARCA[m]} title={title ?? PALABRA_MARCA[m]} style={{ width: 22, height: 22, borderRadius: 999, border: `1px solid ${t.borde}`, background: t.bg, color: t.fg, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
      <TrazoMarca m={m} size={12} />
    </span>
  )
}

/** La marca con su palabra (la preparación, la referencia de arriba de la lista). */
export function ChipMarca({ m, texto, title }: { m: Marca; texto?: string; title?: string }) {
  const t = TONO[m]
  return (
    <span title={title} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10.5, fontWeight: weight.semibold, padding: '1px 6px', borderRadius: 999, border: `1px solid ${t.borde}`, background: t.bg, color: t.fg, whiteSpace: 'nowrap' }}>
      <TrazoMarca m={m} size={11} />
      {texto ?? PALABRA_MARCA[m]}
    </span>
  )
}

/** Una etiqueta chica (estado, cuenta). */
export function Pastilla({ tono, children, title }: { tono: 'ok' | 'wa' | 'br' | 'da' | 'ne' | 'dev'; children: ReactNode; title?: string }) {
  const t = {
    ok: { fg: color.successInk, bg: color.successBg, borde: color.successBorder },
    wa: { fg: color.warningInk, bg: color.warningBg, borde: color.warningBorder },
    br: { fg: color.brand, bg: color.brandBg, borde: color.brandBorder },
    da: { fg: color.dangerInk, bg: color.dangerBg, borde: color.dangerBorder },
    ne: { fg: color.ink2, bg: color.bg2, borde: color.line },
    dev: { fg: '#c11574', bg: '#fdf2fa', borde: '#fcceee' },
  }[tono]
  return (
    <span title={title} style={{ display: 'inline-block', fontSize: 11, fontWeight: weight.semibold, padding: '2px 8px', borderRadius: 999, border: `1px solid ${t.borde}`, background: t.bg, color: t.fg, whiteSpace: 'nowrap' }}>
      {children}
    </span>
  )
}

/** Las iniciales de un producto, para cuando no tiene foto en Tienda Nube. */
const iniciales = (nombre: string) =>
  nombre
    .split(/\s+/)
    .filter((w) => /[A-ZÁÉÍÓÚÑ0-9]/i.test(w))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('')

/** La foto del producto (la de Tienda Nube); tocándola se ve grande. Sin foto, sus iniciales. */
export function FotoProducto({ src, nombre, size = 36, insumo = false }: { src: string | null | undefined; nombre: string; size?: number; /** Un insumo ⛔ tiene foto: va su ícono. */ insumo?: boolean }) {
  const [grande, setGrande] = useState(false)
  const base: React.CSSProperties = { width: size, height: size, borderRadius: size >= 90 ? 12 : 8, flex: 'none' }
  if (!src)
    return (
      <span aria-hidden="true" style={{ ...base, background: color.bg2, color: color.mut, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: Math.round(size / 3) }}>
        {insumo ? <Icono nombre="insumos" size={Math.round(size * 0.6)} /> : iniciales(nombre)}
      </span>
    )
  return (
    <>
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setGrande(true)} aria-label={`Ver la foto de ${nombre}`} style={{ ...base, height: size, padding: 0, border: 0, background: color.bg2, cursor: 'zoom-in', overflow: 'hidden' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      </button>
      {grande && <Lightbox src={src} alt={nombre} onCerrar={() => setGrande(false)} />}
    </>
  )
}

/** La franja de pasos de la preparación (la regla del POS: «los pasos se ven»). */
export function Pasos({ nombres, actual, hecho }: { nombres: string[]; actual: number; hecho: boolean }) {
  return (
    <nav aria-label="Pasos" style={{ background: color.surface, border: `1px solid ${color.line}`, borderRadius: radius.xl, padding: `${space[3]}px ${space[4]}px`, display: 'flex', gap: 28, alignItems: 'center', flexWrap: 'wrap', marginBottom: space[3] }}>
      {nombres.map((n, i) => {
        const ok = i < actual || hecho
        const ahora = i === actual && !hecho
        return (
          <span key={n} aria-current={ahora ? 'step' : undefined} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: font.base, fontWeight: weight.semibold, color: ok ? color.successInk : ahora ? color.brand : color.mut2 }}>
            <span style={{ width: 20, height: 20, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, boxSizing: 'border-box', ...(ok ? { background: color.success, color: '#fff', border: `1.5px solid ${color.success}` } : ahora ? { border: `1.5px solid ${color.brandSolid}`, color: color.brand } : { border: `1.5px solid ${color.line2}`, color: color.mut2 }) }}>
              {ok ? '✓' : i + 1}
            </span>
            {n}
          </span>
        )
      })}
    </nav>
  )
}

/** Una ventana chica con la explicación (el ⓘ). */
export type Parrafo = { k: string; v: string }

/**
 * «Ordenar por: Grupo | Posición | Variante» (Bruno 15 y 30-dic-2026), en la preparación y en Imprimir. Sin `conGrupo` (la lista tiene un
 * solo grupo) «Grupo» ⛔ se ofrece: da lo mismo que «Posición», y ésa queda marcada. ⛔ Le saca el foco al lector: el
 * próximo código que se escanea tiene que entrar igual.
 */
export function OrdenarPor({ orden, conGrupo, onOrden }: { orden: OrdenLista; conGrupo: boolean; onOrden: (o: OrdenLista) => void }) {
  return (
    <div onMouseDown={(e) => e.preventDefault()} style={{ display: 'flex', alignItems: 'center', gap: space[2], flexWrap: 'wrap' }}>
      <span style={{ fontSize: font.sm, color: color.mut }}>Ordenar por</span>
      <Chips
        value={!conGrupo && orden === 'grupo' ? 'posicion' : orden}
        onChange={onOrden}
        opciones={[
          ...(conGrupo ? [{ key: 'grupo' as const, label: 'Grupo', title: 'Primero Pedidos y después Reposición' }] : []),
          { key: 'posicion', label: 'Posición', title: 'Una sola pasada por el depósito' },
          { key: 'variante', label: 'Variante', title: 'Del S al XL y, dentro, por posición' },
        ]}
      />
    </div>
  )
}

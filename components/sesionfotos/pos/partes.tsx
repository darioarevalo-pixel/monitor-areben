'use client'

/**
 * Las piezas de Sesión de fotos con la forma del POS (prototipo https://claude.ai/artifact/FGRbnZ8rGw4UxqbMAXS87S): los
 * estilos, el sonido del escaneo, el campo grande del lector y el cartel rojo que frena. Sin lógica de solicitudes.
 */

import { useEffect, useRef, type ReactNode } from 'react'
import { color, font, radius, space, weight } from '@/components/ui'
import type { Origen } from '@/lib/sesionfotos/tipos'

/** Los estilos de la pantalla. Todo `<button>` lleva su `height` (la regla del kit). */
export const ESTILOS = `
  .sfp-pantalla { min-height: 100vh; box-sizing: border-box; background: ${color.bg}; padding: 0 ${space[4]}px ${space[6]}px; }
  .sfp-pantalla .repo-top { margin: 0 -${space[4]}px 0; border-radius: 0; position: sticky; top: 0; z-index: 20; }
  .sfp-card { background: ${color.surface}; border: 1px solid ${color.line}; border-radius: 14px; }
  .sfp-b { height: 36px; padding: 0 14px; border-radius: 8px; border: 1px solid ${color.line2}; background: #fff; color: ${color.ink2}; font-weight: ${weight.semibold}; font-size: 13px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
  .sfp-b:disabled, .sfp-bp:disabled { opacity: .45; cursor: not-allowed; }
  .sfp-bp { height: 36px; padding: 0 16px; border-radius: 8px; border: 1px solid ${color.brandSolid}; background: ${color.brandSolid}; color: #fff; font-weight: ${weight.bold}; font-size: 13px; cursor: pointer; white-space: nowrap; display: inline-flex; align-items: center; gap: 6px; }
  .sfp-bg { height: 30px; padding: 0 10px; border-radius: 7px; border: 0; background: transparent; color: ${color.brand}; font-weight: ${weight.semibold}; font-size: 12.5px; cursor: pointer; white-space: nowrap; }
  .sfp-bg:disabled { opacity: .45; cursor: not-allowed; }
  .sfp-in { height: 36px; border: 1px solid ${color.line2}; border-radius: 8px; padding: 0 10px; font: inherit; font-size: 13px; box-sizing: border-box; background: #fff; color: ${color.ink}; }
  .sfp-k { font-size: 12px; color: ${color.mut}; }
  .sfp-sec { font-size: 11.5px; font-weight: 800; letter-spacing: .04em; color: ${color.ink2}; }
  .sfp-fila { display: flex; gap: 12px; align-items: center; padding: 10px 16px; border-bottom: 1px solid ${color.bg2}; flex-wrap: wrap; }
  .sfp-menu { position: absolute; right: 0; top: 36px; z-index: 40; min-width: 240px; padding: 6px; display: grid; background: #fff; border: 1px solid ${color.line}; border-radius: 12px; box-shadow: 0 12px 30px rgba(16,24,40,.18); }
  .sfp-menu button { height: 34px; text-align: left; }
  /* Teléfono: el resumen queda pegado abajo con el botón principal (arriba de «Reportar un problema»); el detalle por lado se ve en los bloques. */
  @media (max-width: 760px) {
    .sfp-resumen { position: sticky !important; top: auto !important; bottom: 60px; max-width: none !important; z-index: 15; box-shadow: 0 -8px 24px rgba(16,24,40,.12); }
    .sfp-resumen-det { display: none !important; }
  }
`

/** El botón grande del resumen (`listo` = verde, sin acción). */
export function BotonGrande({ texto, onClick, off, listo }: { texto: string; onClick?: () => void; off?: boolean; listo?: boolean }) {
  return (
    <button
      type="button"
      onClick={listo ? undefined : onClick}
      disabled={off && !listo}
      style={{ height: 52, width: '100%', borderRadius: 12, border: 0, background: listo ? color.success : off ? color.brandBorder : color.brandSolid, color: '#fff', fontWeight: 800, fontSize: 16, cursor: listo ? 'default' : off ? 'not-allowed' : 'pointer' }}
    >
      {texto}
    </button>
  )
}

export type Tono = 'ok' | 'wa' | 'br' | 'da' | 'ne'
const TONOS: Record<Tono, { fg: string; bg: string; borde: string }> = {
  ok: { fg: color.successInk, bg: color.successBg, borde: color.successBorder },
  wa: { fg: color.warningInk, bg: color.warningBg, borde: color.warningBorder },
  br: { fg: color.brand, bg: color.brandBg, borde: color.brandBorder },
  da: { fg: color.dangerInk, bg: color.dangerBg, borde: color.dangerBorder },
  ne: { fg: color.ink2, bg: color.bg2, borde: color.line },
}

export function Etiqueta({ tono, children, title }: { tono: Tono; children: ReactNode; title?: string }) {
  const t = TONOS[tono]
  return (
    <span title={title} style={{ display: 'inline-block', fontSize: 11, fontWeight: weight.semibold, padding: '2px 8px', borderRadius: 999, border: `1px solid ${t.borde}`, background: t.bg, color: t.fg, whiteSpace: 'nowrap' }}>
      {children}
    </span>
  )
}

/** Una pestaña de la lista o un segmento (Destino, Preparación / Recepción). */
export function Segmento<T extends string>({ opciones, valor, onChange, ancho }: { opciones: Array<{ v: T; txt: string }>; valor: T; onChange: (v: T) => void; ancho?: number }) {
  return (
    <div role="group" style={{ display: 'flex', gap: 4, background: color.bg2, padding: 4, borderRadius: 10, width: ancho, alignSelf: 'flex-start' }}>
      {opciones.map((o) => (
        <button
          key={o.v}
          type="button"
          aria-pressed={o.v === valor}
          onClick={() => onChange(o.v)}
          style={{ flex: 1, height: 32, padding: '0 12px', borderRadius: 7, border: 0, background: o.v === valor ? '#fff' : 'transparent', boxShadow: o.v === valor ? '0 1px 2px rgba(16,24,40,.12)' : 'none', color: o.v === valor ? color.ink : color.ink2, fontWeight: 700, fontSize: 13, cursor: 'pointer', whiteSpace: 'nowrap' }}
        >
          {o.txt}
        </button>
      ))}
    </div>
  )
}

/** Las iniciales de un producto (la foto del prototipo). */
export function Iniciales({ nombre, size = 36 }: { nombre: string; size?: number }) {
  const ini = String(nombre || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('')
  return (
    <span aria-hidden="true" style={{ width: size, height: size, borderRadius: size >= 60 ? 12 : 8, flex: 'none', background: color.bg2, color: color.mut, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: Math.round(size / 3) }}>
      {ini || '?'}
    </span>
  )
}

/** Los sonidos del lector: ✓, completo, «ya estaba» y el error. ⛔ Ningún aviso depende sólo del sonido. */
let ctx: AudioContext | null = null
export function sonar(tipo: 'ok' | 'fin' | 'mira' | 'no') {
  try {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    ctx = ctx || new C()
    const tonos = { ok: [[880, 0.08]], fin: [[880, 0.08], [1320, 0.14]], mira: [[660, 0.1], [990, 0.1], [660, 0.1]], no: [[220, 0.45]] }[tipo]
    let t = ctx.currentTime
    for (const [f, d] of tonos) {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.frequency.value = f
      o.type = tipo === 'no' ? 'square' : 'sine'
      g.gain.value = 0.08
      o.connect(g)
      g.connect(ctx.destination)
      o.start(t)
      o.stop(t + d)
      t += d + 0.04
    }
  } catch {
    /* sin sonido */
  }
}

/** El campo grande del lector: Enter manda, se limpia y vuelve el foco. */
export function CampoEscaneo({ placeholder, onLeer, disabled, foco }: { placeholder: string; onLeer: (c: string) => void; disabled?: boolean; foco?: number }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!disabled) ref.current?.focus()
  }, [disabled, foco])
  return (
    <label style={{ display: 'block', position: 'relative' }}>
      <span style={{ position: 'absolute', left: -9999 }}>Código de barras a escanear</span>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" style={{ position: 'absolute', left: 14, top: 16, color: color.mut2 }}>
        <path d="M4 6v12M8 6v12M11 6v12M15 6v12M18 6v12M21 6v12" />
      </svg>
      <input
        ref={ref}
        type="text"
        autoComplete="off"
        spellCheck={false}
        data-1p-ignore=""
        data-lpignore="true"
        placeholder={placeholder}
        disabled={disabled}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          const v = e.currentTarget.value.trim()
          e.currentTarget.value = ''
          if (v) onLeer(v)
        }}
        style={{ width: '100%', height: 52, boxSizing: 'border-box', padding: '0 14px 0 44px', font: 'inherit', fontSize: 18, border: `2px solid ${color.brandSolid}`, borderRadius: 12, outline: 'none' }}
      />
    </label>
  )
}

/** La pantalla roja que frena (lo que no va). Se cierra con «Continuar» (o Enter). */
export function CartelRojo({ titulo, texto, onCerrar }: { titulo: string; texto: string; onCerrar: () => void }) {
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => ref.current?.focus(), [])
  return (
    <div role="alertdialog" aria-label={titulo} style={{ position: 'fixed', inset: 0, zIndex: 100, background: '#d92d20', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ maxWidth: 600, textAlign: 'center' }}>
        <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M12 3l10 18H2z" />
          <path d="M12 10v5M12 18v.5" />
        </svg>
        <div style={{ fontSize: 32, fontWeight: 800, marginTop: 12 }}>{titulo}</div>
        <div style={{ fontSize: 18, marginTop: 12 }}>{texto}</div>
        <button ref={ref} type="button" onClick={onCerrar} style={{ marginTop: 24, height: 48, padding: '0 24px', borderRadius: radius.md, border: 0, background: '#fff', color: color.ink, fontWeight: 700, fontSize: font.md, cursor: 'pointer' }}>
          Continuar
        </button>
      </div>
    </div>
  )
}

/** `1800000000000` → `13/12 14:05`. */
export function cuando(ts?: number): string {
  if (!ts) return ''
  return new Date(ts).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '')
}

export const LADO: Record<Origen, string> = { deposito: 'Depósito', local: 'Local' }

/** El ⓘ de la barra. */
export const IconoInfo = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v6M12 7.5v.5" />
  </svg>
)

export const IconoImpresora = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M6 9V3h12v6" />
    <rect x="3" y="9" width="18" height="8" rx="2" />
    <path d="M6 14h12v7H6z" />
  </svg>
)

export const IconoPapelera = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
  </svg>
)

/** La foto de un producto (Tienda Nube), o `null`. */
export type FotoDe = (x: { sku?: string | null; nombre: string }) => string | null

/** La hora de una acción (fuera del render: la llaman los handlers). */
export const ahora = (): number => Date.now()

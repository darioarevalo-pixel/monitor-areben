'use client'

/**
 * ElegirBuscando — elegir UNA opción de una lista larga escribiendo (Bruno 1-dic: «que escriba directamente fei, hoy son un
 * montón los proveedores»). Reemplaza a un `<select>` cuando la lista no se recorre a ojo.
 *
 * - Encuentra sin mayúsculas ni tildes y por cualquier parte del nombre (`normalizar`); primero los que EMPIEZAN con lo escrito.
 * - ↑ ↓ para moverse, Enter elige, Escape cierra. Al clickear afuera se cierra y vuelve a mostrar lo elegido.
 * - `vacio`: la opción «todos» (valor `''`). Sin ella, siempre hay una elegida y ⛔ hay ✕.
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { normalizar } from '@/lib/texto'
import { color, font, radius, shadow, space } from '@/components/ui/tokens'

/** Las opciones que coinciden con lo escrito: primero las que empiezan así, después las que lo tienen en el medio. */
export function filtrarOpciones(opciones: string[], texto: string): string[] {
  const q = normalizar(texto).trim()
  if (!q) return opciones
  const empiezan: string[] = []
  const tienen: string[] = []
  for (const o of opciones) {
    const n = normalizar(o)
    if (n.startsWith(q)) empiezan.push(o)
    else if (n.includes(q)) tienen.push(o)
  }
  return [...empiezan, ...tienen]
}

export function ElegirBuscando({
  opciones,
  valor,
  onCambiar,
  vacio,
  placeholder = 'Buscar…',
  ancho = 190,
  ariaLabel,
}: {
  opciones: string[]
  valor: string
  onCambiar: (v: string) => void
  /** El texto de «todos» (valor `''`). Sin él no se puede dejar vacío. */
  vacio?: string
  placeholder?: string
  ancho?: number
  ariaLabel?: string
}) {
  const [abierto, setAbierto] = useState(false)
  const [texto, setTexto] = useState('')
  const [marcado, setMarcado] = useState(0)
  const caja = useRef<HTMLDivElement>(null)
  const lista = useRef<HTMLDivElement>(null)
  const idLista = useId()

  const filtradas = useMemo(() => filtrarOpciones(opciones, abierto ? texto : ''), [opciones, texto, abierto])
  // «Todos» va arriba sólo si no se escribió nada.
  const filas = useMemo(() => (vacio && !texto.trim() ? ['', ...filtradas] : filtradas), [vacio, texto, filtradas])

  useEffect(() => {
    if (!abierto) return
    const fuera = (e: MouseEvent) => {
      if (caja.current && !caja.current.contains(e.target as Node)) setAbierto(false)
    }
    document.addEventListener('mousedown', fuera)
    return () => document.removeEventListener('mousedown', fuera)
  }, [abierto])

  useEffect(() => {
    lista.current?.querySelector<HTMLElement>(`[data-i="${marcado}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [marcado])

  const elegir = (v: string) => {
    onCambiar(v)
    setTexto('')
    setAbierto(false)
  }

  const onTecla = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setAbierto(true)
      setMarcado((m) => Math.min(m + 1, filas.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setMarcado((m) => Math.max(m - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (abierto && filas[marcado] !== undefined) elegir(filas[marcado])
    } else if (e.key === 'Escape') {
      setTexto('')
      setAbierto(false)
    }
  }

  const mostrado = abierto ? texto : valor || vacio || ''
  const activo = !!valor && !!vacio

  return (
    <div ref={caja} style={{ position: 'relative', width: ancho, maxWidth: '100%' }}>
      <input
        className="mo-input"
        aria-label={ariaLabel}
        role="combobox"
        aria-expanded={abierto}
        aria-controls={idLista}
        value={mostrado}
        placeholder={abierto ? placeholder : vacio || placeholder}
        onFocus={(e) => {
          setAbierto(true)
          setTexto('')
          setMarcado(0)
          e.currentTarget.select()
        }}
        onChange={(e) => {
          setTexto(e.target.value)
          setAbierto(true)
          setMarcado(0)
        }}
        onKeyDown={onTecla}
        style={{
          width: '100%',
          paddingRight: activo ? 28 : undefined,
          ...(activo && !abierto ? { borderColor: color.brandBorder, background: color.brandBg, color: color.brand, fontWeight: 600 } : null),
        }}
      />
      {activo && !abierto && (
        <button
          type="button"
          aria-label="Limpiar"
          onClick={() => onCambiar('')}
          style={{ position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)', height: 'auto', padding: '0 4px', border: 'none', background: 'transparent', color: color.brand, cursor: 'pointer', fontSize: font.sm, lineHeight: 1 }}
        >
          ✕
        </button>
      )}

      {abierto && (
        <div
          ref={lista}
          id={idLista}
          role="listbox"
          style={{
            position: 'absolute',
            zIndex: 40,
            top: 'calc(100% + 4px)',
            left: 0,
            minWidth: '100%',
            maxHeight: 280,
            overflowY: 'auto',
            background: color.surface,
            border: `1px solid ${color.line}`,
            borderRadius: radius.lg,
            boxShadow: shadow.pop,
            padding: space[1],
          }}
        >
          {filas.length === 0 && <div style={{ padding: '6px 8px', fontSize: font.sm, color: color.mut }}>Sin resultados</div>}
          {filas.map((o, i) => (
            <div
              key={o || '__todos'}
              data-i={i}
              role="option"
              aria-selected={o === valor}
              onMouseDown={(e) => {
                e.preventDefault()
                elegir(o)
              }}
              onMouseEnter={() => setMarcado(i)}
              style={{
                padding: '6px 8px',
                fontSize: font.base,
                color: o === '' ? color.mut : color.ink2,
                cursor: 'pointer',
                borderRadius: radius.sm,
                whiteSpace: 'nowrap',
                background: i === marcado ? color.brandBg : 'transparent',
                fontWeight: o === valor ? 600 : undefined,
              }}
            >
              {o === '' ? vacio : o}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

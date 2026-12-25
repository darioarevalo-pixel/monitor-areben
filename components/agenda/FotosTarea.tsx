'use client'

/**
 * Las fotos de un pendiente (Darío, 19-oct-2026: *«a veces quiero poner varias»*).
 *
 * Dos piezas: `EditorFotos` en el formulario —quien asigna adjunta una o varias, y saca la que no
 * va antes de guardar— y `MiniaturasFotos` en el renglón de Hoy, que se agrandan al tocarlas.
 *
 * 🔑 Las fotos se suben al Blob al elegirlas (carpeta `agenda/`) y el ítem guarda sólo las URLs en
 * `datos.fotos`. ⚠️ Sacar una foto del formulario ⛔ no la elimina del Blob: queda sin dueño, y de
 * eso se ocupa la pantalla Archivos (ver `docs/secciones/archivos.md`).
 *
 * También las usa «Reportar un problema» (Lorena, `#39bf9fcd`), con su `carpeta` y con `pegar`: una captura se pega con Ctrl+V.
 */

import { useEffect, useRef, useState } from 'react'
import { Button, color, font, space } from '@/components/ui'
import { achicarADataUrl, subirBlob, type PrefijoBlob } from '@/lib/imagenes'

const TOPE = 10

export function EditorFotos({ fotos, onChange, carpeta = 'agenda', tope = TOPE, pegar = false, soltadas, onSubiendo }: {
  fotos: string[]
  onChange: (f: string[]) => void
  carpeta?: PrefijoBlob
  tope?: number
  /** Acepta una imagen pegada en cualquier lado de la pantalla mientras el formulario está abierto. */
  pegar?: boolean
  /** Archivos soltados afuera del editor (el botón, el formulario): una lista NUEVA cada vez que sueltan. */
  soltadas?: File[]
  /** Hay fotos subiendo: el formulario ⛔ deja guardar, o la foto se pierde. */
  onSubiendo?: (si: boolean) => void
}) {
  const galeria = useRef<HTMLInputElement>(null)
  const [subiendo, setSubiendo] = useState(0)
  const [error, setError] = useState<string | null>(null)

  // Lo último, ⛔ lo del render: con dos pegadas seguidas, la segunda en terminar pisaba a la primera.
  const actuales = useRef(fotos)
  const enCamino = useRef(0)
  useEffect(() => {
    actuales.current = fotos
  }, [fotos])

  async function subir(todos: File[]) {
    const archivos = todos.slice(0, Math.max(0, tope - actuales.current.length - enCamino.current))
    if (!archivos.length) return
    setError(null)
    enCamino.current += archivos.length
    setSubiendo(enCamino.current)
    onSubiendo?.(true)
    let fallaron = 0
    // De a una: el servidor corta el cuerpo en 1,5 MB y una tanda de diez juntas no tiene sentido.
    for (const a of archivos) {
      try {
        const url = await subirBlob(await achicarADataUrl(a), carpeta)
        actuales.current = [...actuales.current, url]
        onChange(actuales.current)
      } catch {
        fallaron++
      }
      enCamino.current--
      setSubiendo(enCamino.current)
    }
    if (!enCamino.current) onSubiendo?.(false)
    if (fallaron) setError(fallaron === 1 ? 'Una foto no se pudo subir.' : `${fallaron} fotos no se pudieron subir.`)
  }

  const alPegar = useRef(subir)
  useEffect(() => {
    alPegar.current = subir
  })
  const yaTomadas = useRef<File[] | undefined>(undefined)
  useEffect(() => {
    if (!soltadas?.length || yaTomadas.current === soltadas) return
    yaTomadas.current = soltadas
    void alPegar.current(soltadas)
  }, [soltadas])
  useEffect(() => {
    if (!pegar) return
    const oir = (e: ClipboardEvent) => {
      const imagenes = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'))
      if (!imagenes.length) return // texto: sigue de largo
      e.preventDefault()
      void alPegar.current(imagenes)
    }
    document.addEventListener('paste', oir)
    return () => document.removeEventListener('paste', oir)
  }, [pegar])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: space[2] }}>
      {fotos.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: space[2] }}>
          {fotos.map((u) => (
            <button
              key={u}
              type="button"
              title="Sacar esta foto"
              aria-label="Sacar esta foto"
              onClick={() => onChange(fotos.filter((x) => x !== u))}
              style={{ ...MINI, width: 64, height: 64 }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={u} alt="" style={IMG} />
              <span style={CRUZ}>×</span>
            </button>
          ))}
        </div>
      )}
      {fotos.length < tope && (
        <div>
          <Button variant="outline" disabled={subiendo > 0} onClick={() => galeria.current?.click()}>
            {subiendo > 0 ? `Subiendo ${subiendo}…` : fotos.length ? '📷 Agregar más' : '📷 Adjuntar fotos'}
          </Button>
        </div>
      )}
      {/* Sin `capture`: en el teléfono el selector ya ofrece la cámara y la galería, y deja elegir varias. */}
      <input
        ref={galeria}
        type="file"
        accept="image/*"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          const elegidas = [...(e.currentTarget.files || [])]
          // Se limpia ya: sin esto, elegir dos veces la misma foto ⛔ dispara el onChange.
          e.currentTarget.value = ''
          void subir(elegidas)
        }}
      />
      {error && <div style={{ fontSize: font.sm, color: color.dangerInk }}>{error}</div>}
    </div>
  )
}

export function MiniaturasFotos({ fotos }: { fotos: string[] | undefined }) {
  const [grande, setGrande] = useState<string | null>(null)
  if (!fotos || !fotos.length) return null
  return (
    <>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: space[2], marginTop: space[2] }}>
        {fotos.map((u) => (
          <button key={u} type="button" title="Ver foto" aria-label="Ver foto" onClick={() => setGrande(u)} style={{ ...MINI, width: 56, height: 56 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={u} alt="" style={IMG} />
          </button>
        ))}
      </div>
      {grande && (
        <div
          role="dialog"
          aria-label="Foto"
          onClick={() => setGrande(null)}
          style={{
            position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(2,6,23,.88)', cursor: 'zoom-out',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={grande} alt="Foto" style={{ maxWidth: '100%', maxHeight: '100%', borderRadius: 10 }} />
        </div>
      )}
    </>
  )
}

const MINI: React.CSSProperties = {
  position: 'relative', padding: 0, borderRadius: 8, overflow: 'hidden', cursor: 'pointer', flex: '0 0 auto',
  border: `1px solid ${color.line2}`, background: 'transparent',
}
const IMG: React.CSSProperties = { width: '100%', height: '100%', objectFit: 'cover', display: 'block' }
const CRUZ: React.CSSProperties = {
  position: 'absolute', top: 2, right: 2, width: 20, height: 20, borderRadius: 10, lineHeight: '20px',
  textAlign: 'center', fontSize: 13, color: '#fff', background: 'rgba(15,23,42,.75)',
}

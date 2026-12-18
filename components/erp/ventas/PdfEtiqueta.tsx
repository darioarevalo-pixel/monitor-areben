'use client'
/**
 * El PDF de la etiqueta (Bruno 18-dic): lo imprime quien prepara. Va del navegador al Blob directo (`api/blob-upload.js`, carpeta
 * `etiquetas`); acá queda la dirección, que se guarda con la etiqueta.
 */
import { useState } from 'react'
import { upload } from '@vercel/blob/client'
import { sobreDeAuth } from '@/lib/api-fetch'
import { motivoDeSubida, RUTA_PERMISO } from '@/lib/blob-motivo'
import { I } from './CambiarProductoTN'

/** Con un nombre fijo: el del archivo puede traer el de la clienta. El Blob le suma un sufijo al azar. */
const NOMBRE = 'etiquetas/etiqueta.pdf'

export function PdfEtiqueta({ nombre, url, poner, ocupado }: { nombre: string; url: string | null; poner: (u: string | null) => void; ocupado: (si: boolean) => void }) {
  const [subiendo, setSubiendo] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const subir = async (f: File) => {
    setError(null)
    if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') { setError('Tiene que ser un PDF.'); return }
    setSubiendo(true); ocupado(true)
    let pedido: Parameters<typeof motivoDeSubida>[1] = { pathname: NOMBRE }
    try {
      const sobre = await sobreDeAuth()
      if (!sobre) { setError('No encuentro tu sesión del Monitor. Entrá de nuevo y volvé a probar.'); return }
      pedido = { pathname: NOMBRE, headers: { 'x-monitor-auth': sobre } }
      poner((await upload(NOMBRE, f, { access: 'public', handleUploadUrl: RUTA_PERMISO, headers: pedido.headers, contentType: 'application/pdf' })).url)
    } catch (e) {
      setError(await motivoDeSubida(e, pedido))
    } finally { setSubiendo(false); ocupado(false) }
  }
  return (
    <div style={{ marginTop: 8 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        {url && <><a className="pill t-br" href={url} target="_blank" rel="noopener noreferrer"><I k="etiqueta" />{nombre} · PDF</a>
          <button type="button" className="ib" aria-label={`Sacar el PDF de ${nombre.toLowerCase()}`} title="Sacar" onClick={() => poner(null)}><I k="x" c="ic16" /></button></>}
        <label className="b" style={{ cursor: subiendo ? 'default' : 'pointer' }}>{subiendo ? 'Subiendo…' : url ? 'Cambiar PDF' : 'Adjuntar PDF'}
          <input type="file" accept="application/pdf,.pdf" aria-label={`PDF de ${nombre.toLowerCase()}`} disabled={subiendo} style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void subir(f) }} /></label>
      </div>
      {error && <div className="recalc wa" role="alert">{error}</div>}
    </div>
  )
}

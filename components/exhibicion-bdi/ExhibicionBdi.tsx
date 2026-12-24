'use client'

/**
 * Exhibición (BDI · Local): la pared de fundas del local, qué hay en cada uno de los 151 lugares y los cambios. Maqueta aprobada por
 * Bruno y Darío (23-dic-2026): https://claude.ai/artifact/LCXEKQiGo19GET7pKcjAqj · ficha: `docs/secciones/exhibicion.md`.
 *
 * Las reglas corren en el servidor (`lib/exhibicion-bdi/reglas.core.js`): esta pantalla muestra lo que él calculó y, después de cada
 * acción, vuelve a leer.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSesion } from '@/components/SesionProvider'
import { HeaderAcciones } from '@/components/layout/acciones'
import { useTnPromo } from '@/components/productos/useTnImages'
import { Button, Esqueleto, Notice, Tabs, space, useToast } from '@/components/ui'
import {
  ajustarExhibida, configurarExhibicion, deshacerCambio, elegirFundas, enviarAReposicion, escanearFunda, leerPared, transferirRetiradas,
  type Funda, type ParedBdi,
} from '@/lib/exhibicion-bdi/cliente'
import { buscadorDe, cuentasDeCambios, filasDeCambios, paraEnviar, type FiltroPared } from '@/lib/exhibicion-bdi/vista'
import { avisar } from '@/lib/sonido'
import { imagenDe } from '@/lib/tn'
import { Cambios, type Voz } from './Cambios'
import { Configurar, ElegirFunda, NuevoAjuste, TransferirRetiradas } from './Dialogos'
import { Pared } from './Pared'
import type { Buscador } from './partes'

type Dialogo = { tipo: 'elegir' | 'ajuste'; lugar: string } | { tipo: 'transferir' | 'configurar' } | null

export function ExhibicionBdi() {
  const { marca } = useSesion()
  if (marca !== 'bdi') return <Notice tone="warning">Exhibición es de BDI.</Notice>
  return <Pantalla />
}

function Pantalla() {
  const toast = useToast()
  const fotos = useTnPromo('bdi')
  const [pared, setPared] = useState<ParedBdi | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<'pared' | 'cambios'>('pared')
  const [filtro, setFiltro] = useState<FiltroPared>('todas')
  const [lugar, setLugar] = useState('A1')
  const [dialogo, setDialogo] = useState<Dialogo>(null)
  const [ocupado, setOcupado] = useState(false)
  const [voz, setVoz] = useState<Voz>(null)

  // Dos lecturas pueden cruzarse (un escaneo atrás de otro): vale la última que se pidió.
  const vuelta = useRef(0)
  const leer = useCallback(async () => {
    const mia = ++vuelta.current
    try {
      const p = await leerPared()
      if (mia === vuelta.current) { setPared(p); setError(null) }
    } catch (e) {
      if (mia === vuelta.current) setError((e as Error).message)
    }
  }, [])
  useEffect(() => {
    const t = setTimeout(() => void leer(), 0)
    return () => clearTimeout(t)
  }, [leer])

  const filas = useMemo(() => (pared ? filasDeCambios(pared) : []), [pared])
  const b = useMemo<Buscador>(() => {
    const base = buscadorDe(pared?.disenos ?? [])
    return { ...base, foto: (f) => { const d = base.diseno(f); return d && fotos ? imagenDe({ sku: base.variante(f)?.sku ?? null, name: `${d.nombre} CASE` }, fotos) ?? imagenDe({ name: d.nombre }, fotos) : null } }
  }, [pared, fotos])

  /** Una acción: la corre, avisa y vuelve a leer, haya salido bien o no (si falló por un cambio de otro, se ve el estado nuevo). */
  async function hacer(accion: () => Promise<string>) {
    setOcupado(true)
    try {
      toast.ok(await accion())
      setDialogo(null)
    } catch (e) {
      toast.error((e as Error).message)
    }
    await leer()
    setOcupado(false)
  }

  // Los escaneos van de a uno y en orden: el segundo depende de lo que dejó el primero.
  const cola = useRef<Promise<void>>(Promise.resolve())
  const enCola = useRef(0)
  function escanear(codigo: string) {
    enCola.current += 1
    cola.current = cola.current.then(async () => {
      try {
        const r = await escanearFunda(codigo)
        const hecho = r.accion === 'retirar' ? 'retirada' : 'exhibida'
        setVoz({ texto: `${r.lugar} · ${r.nombre} ${hecho}.`, bien: true })
        avisar('ok', hecho)
      } catch (e) {
        setVoz({ texto: (e as Error).message, bien: false })
        avisar('no')
      }
      enCola.current -= 1
      if (enCola.current === 0) await leer()
    })
  }

  if (!pared) return error ? <Notice tone="danger">{error} <Button size="sm" onClick={() => void leer()}>Reintentar</Button></Notice> : <Esqueleto />
  const cerrar = () => setDialogo(null)
  const elegir = (l: string) => setDialogo({ tipo: 'elegir', lugar: l })
  const nombre = (l: string) => { const f = pared.lugares.find((x) => x.lugar === l)?.funda ?? null; return [b.diseno(f)?.nombre, b.variante(f)?.celular].filter(Boolean).join(' · ') }

  return (
    <>
      <HeaderAcciones>
        <Button disabled={ocupado} onClick={() => void hacer(async () => 'Actualizado.')}>Actualizar</Button>
        {pared.puede.editar && <Button onClick={() => setDialogo({ tipo: 'configurar' })}>Configurar</Button>}
      </HeaderAcciones>
      {error && <Notice tone="danger" style={{ marginBottom: space[3] }}>{error}</Notice>}
      {!pared.activa && <Notice tone="warning" style={{ marginBottom: space[3] }}>La ubicación Exhibición no está activa.</Notice>}
      <Tabs variant="underline" value={tab} onChange={(k) => setTab(k as typeof tab)} style={{ marginBottom: space[4] }}
        items={[{ key: 'pared', label: `Pared (${pared.lugares.length})` }, { key: 'cambios', label: `Cambios (${cuentasDeCambios(filas).abiertos})` }]} />
      {tab === 'pared' ? (
        <Pared pared={pared} filas={filas} b={b} filtro={filtro} onFiltro={setFiltro} lugar={lugar} onLugar={setLugar} ocupado={ocupado}
          onElegir={elegir} onAjuste={(l) => setDialogo({ tipo: 'ajuste', lugar: l })} onDeshacer={(id) => void hacer(async () => { await deshacerCambio(id); return 'Cambio deshecho.' })} />
      ) : (
        <Cambios pared={pared} filas={filas} b={b} voz={voz} ocupado={ocupado} onEscanear={escanear} onElegir={elegir} onTransferir={() => setDialogo({ tipo: 'transferir' })}
          onEnviar={() => void hacer(async () => { const r = await enviarAReposicion(paraEnviar(filas)); return r.enviadas === 1 ? '1 funda enviada a Reposición.' : `${r.enviadas} fundas enviadas a Reposición.` })} />
      )}
      {dialogo?.tipo === 'elegir' && <ElegirFunda pared={pared} filas={filas} lugar={dialogo.lugar} ocupado={ocupado} onCerrar={cerrar}
        onGuardar={(f: Funda) => void hacer(async () => { await elegirFundas([{ lugar: dialogo.lugar, ...f }]); return `${dialogo.lugar} guardado.` })} />}
      {dialogo?.tipo === 'ajuste' && <NuevoAjuste lugar={dialogo.lugar} nombre={nombre(dialogo.lugar)} ocupado={ocupado} onCerrar={cerrar}
        onGuardar={(m) => void hacer(async () => { const r = await ajustarExhibida(dialogo.lugar, m); return `Ajuste A-${r.numero} guardado.` })} />}
      {dialogo?.tipo === 'transferir' && <TransferirRetiradas unidades={pared.retiradas.length} ocupado={ocupado} onCerrar={cerrar}
        onGuardar={(d) => void hacer(async () => { const r = await transferirRetiradas(d); return `T-${r.numero} · ${r.recibida ? 'en el Local' : 'en camino'}.` })} />}
      {dialogo?.tipo === 'configurar' && <Configurar stockMinimo={pared.stockMinimo} ocupado={ocupado} onCerrar={cerrar}
        onGuardar={(n) => void hacer(async () => { await configurarExhibicion(n); return 'Configuración guardada.' })} />}
    </>
  )
}

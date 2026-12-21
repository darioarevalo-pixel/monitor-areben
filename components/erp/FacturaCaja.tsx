'use client'

/**
 * ERP › Caja › Factura: la factura A PEDIDO en el mostrador. Se busca la venta propia, se elige B (consumidor
 * final, con o sin DNI/CUIT) o A (CUIT y condición de IVA) y sale UNA factura con su CAE, por el mismo lote que
 * la facturación masiva (`facturar-venta` en `api/_erp.js`). El PDF es el mismo de «Facturas del monitor».
 *
 * 🔑 La A deja la FICHA de la clienta (CUIT, razón social, condición, domicilio; contrato §11): la próxima vez se
 * busca por CUIT o nombre y se completa sola. Un CUIT de 11 que ya tiene ficha también completa lo que esté vacío.
 *
 * 🔑 Hasta el corte de GN la venta es de PRUEBA y la factura real del local sale de GN: en producción el
 * servidor la frena (`puedeFacturar`). 🔴 Una factura con CAE ⛔ se elimina: se anula con nota de crédito.
 */

import { useTiendaErp } from '@/lib/erp/linea-erp'
import { useEffect, useState } from 'react'
import {
  Badge, Button, ConfirmDetalle, EmptyState, Field, Input, MoneyText, Notice, SectionCard, Select, TableWrap, TBody, Td, Th, THead, Tr, space, useConfirmar,
} from '@/components/ui'
import { cuandoCorto } from '@/components/ui/PiezasLista'
import { useSesion } from '@/components/SesionProvider'
import { marcaParaPOS, usarMarcaCaja } from '@/lib/caja/marca'
import { descargarFactura, numeroComprobante, type FacturaEmitida } from '@/lib/arca/factura-pdf'
import { bajarFacturaTicket, imprimirFacturaTicket, vaEnTicket } from '@/lib/arca/factura-ticket'
import { buscarClientas, leerPadronCaja, buscarVentas, facturarCambio, facturarVenta, leerCorteDeLinea, leerFichaDeVenta, refacturarVenta, simularRefactura, type CambioFacturado, type Clienta, type FacturaActual, type FichaDeVenta, type MarcaErp, type PedidoFactura, type VentaPropia } from '@/lib/erp/cliente'
import { NOMBRE_MARCA } from '@/lib/erp/venta.core.js'
import { seOfreceParaFacturar } from '@/lib/erp/factura.core.js'

export function FacturaCaja({ ventaInicial = null, cajaInicial = null, store: storeDado, alCambiar }: {
  /** Viene de «Facturar» en la ficha de la venta: abre con ella cargada (Bruno, 9-nov). */ ventaInicial?: string | null
  /** Viene de «Facturar» en la Caja (Bruno, 22-nov): el id de la venta de la CAJA (`caja_venta.id`); abre sólo esa, sin buscador. */ cajaInicial?: string | null
  /** La tienda de la Caja que abrió la ventana (fuera del ERP ⛔ hay marca del menú). */ store?: MarcaErp
  /** Se facturó (o se trajo la que ya estaba): la Caja marca la venta. */ alCambiar?: () => void
}) {
  const { marca: delShell } = useSesion()
  const store = storeDado ?? (marcaParaPOS(null, delShell) as MarcaErp)
  const desdeCaja = !!cajaInicial
  // Las ventas de la tienda del menú: mirando Stunned, ⛔ las de Zattia (Bruno, 30-oct).
  const tienda = useTiendaErp()
  usarMarcaCaja(store)
  const { confirmar } = useConfirmar()
  // ¿Esta línea ya factura de verdad acá? Se prende solo con su corte (`erp_corte`). Sin poder leerlo ⛔ se afirma nada.
  const [corte, setCorte] = useState<{ linea: string; enErp: boolean } | null>(null)
  useEffect(() => {
    let vivo = true
    leerCorteDeLinea(tienda).then((r) => { if (vivo) setCorte({ linea: tienda, enErp: r.en_erp }) }).catch(() => {})
    return () => { vivo = false }
  }, [tienda])
  const sinCortar = corte?.linea === tienda && !corte.enErp

  const [q, setQ] = useState('')
  const [ventas, setVentas] = useState<VentaPropia[] | null>(null)
  const [ficha, setFicha] = useState<FichaDeVenta | null>(null)
  const [clase, setClase] = useState<'A' | 'B'>('B')
  const [doc, setDoc] = useState('')
  // B con documento: el nombre deja la ficha de la clienta y la venta a su nombre (Bruno, 22-nov).
  const [nombre, setNombre] = useState('')
  const [condicion, setCondicion] = useState<'' | 'ri' | 'monotributo'>('')
  const [razonSocial, setRazonSocial] = useState('')
  const [domicilio, setDomicilio] = useState('')
  const [buscaClienta, setBuscaClienta] = useState('')
  const [clientas, setClientas] = useState<Clienta[]>([])
  const [deFicha, setDeFicha] = useState<string | null>(null)
  /** El padrón de ARCA para un CUIT sin ficha: consultando, completado o lo que dijo ARCA. */
  const [arca, setArca] = useState<null | 'consultando' | 'ok' | { error: string }>(null)
  const [hecha, setHecha] = useState<{ factura: FacturaEmitida; yaEstaba: boolean } | null>(null)
  const [planCambio, setPlanCambio] = useState<Extract<CambioFacturado, { simulado: true }> | null>(null)
  const [cambioHecho, setCambioHecho] = useState<{ nc: FacturaEmitida | null; factura: FacturaEmitida | null; yaEstaban: boolean } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [trabajando, setTrabajando] = useState(false)
  /** «Facturar a otra empresa» (Darío 21-dic): la factura que se reemplaza (null = cerrado) y lo que salió. */
  const [otra, setOtra] = useState<{ actual: FacturaActual } | null>(null)
  const [otraHecha, setOtraHecha] = useState<{ nc: FacturaEmitida | null; factura: FacturaEmitida } | null>(null)

  async function correr(fn: () => Promise<void>, fallo: string) {
    setTrabajando(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : fallo)
    } finally {
      setTrabajando(false)
    }
  }

  const limpiarA = () => { setCondicion(''); setRazonSocial(''); setDomicilio(''); setBuscaClienta(''); setClientas([]); setDeFicha(null); setArca(null) }
  const limpiar = () => { setFicha(null); setClase('B'); setDoc(''); setNombre(''); limpiarA(); setHecha(null); setPlanCambio(null); setCambioHecho(null); setOtra(null); setOtraHecha(null) }

  /** Completa la A con la ficha elegida (lo que la ficha ⛔ tiene queda como estaba). */
  const usarFicha = (c: Clienta) => {
    setDoc(c.doc ?? '')
    setRazonSocial(c.razonSocial || c.nombre)
    if (c.domicilio) setDomicilio(c.domicilio)
    if (c.condicion) setCondicion(c.condicion)
    setDeFicha(c.doc)
    setClientas([])
    setBuscaClienta('')
  }

  // La búsqueda de la ficha, mientras se escribe (desde 2 letras o números).
  useEffect(() => {
    const t = buscaClienta.trim()
    if (clase !== 'A' || t.length < 2) return
    let vivo = true
    const id = setTimeout(() => {
      buscarClientas(store, t).then((r) => {
        if (!vivo) return
        setClientas(r.clientas)
        // Un CUIT completo sin ficha: va al campo CUIT y se consulta ARCA (antes ⛔ pasaba nada, Bruno 7-dic).
        const cuit = t.replace(/\D/g, '')
        if (cuit.length === 11 && /^[\d.\s-]+$/.test(t) && !r.clientas.length) { setDoc(cuit); setDeFicha(null); setBuscaClienta('') }
      }).catch((e) => { if (vivo) setError(e instanceof Error ? e.message : 'No se pudo buscar la clienta.') })
    }, 300)
    return () => { vivo = false; clearTimeout(id) }
  }, [buscaClienta, clase, store])

  // Un CUIT completo que ya tiene ficha: completa lo vacío (⛔ pisa lo que la cajera ya escribió).
  const cuitA = clase === 'A' ? doc.replace(/\D/g, '') : ''
  useEffect(() => {
    if (cuitA.length !== 11 || deFicha === cuitA) return
    let vivo = true
    buscarClientas(store, cuitA).then(async ({ clientas: [c] }) => {
      if (!vivo) return
      if (c && c.doc === cuitA) {
        setRazonSocial((x) => x || c.razonSocial || c.nombre)
        setDomicilio((x) => x || c.domicilio || '')
        setCondicion((x) => x || c.condicion || '')
        setDeFicha(c.doc)
        return
      }
      // Sin ficha: el padrón de ARCA (Bruno 7-dic). Completa lo vacío; la cajera lo puede corregir antes de facturar.
      setArca('consultando')
      try {
        const p = await leerPadronCaja(store, cuitA)
        if (!vivo) return
        setRazonSocial((x) => x || p.razonSocial || '')
        setDomicilio((x) => x || p.domicilio || '')
        setCondicion((x) => x || p.condicion || '')
        setDeFicha(cuitA)
        setArca(p.condicion ? 'ok' : { error: 'En ARCA no es responsable inscripto ni monotributista: Factura B.' })
      } catch (e) {
        if (vivo) setArca({ error: e instanceof Error ? e.message : 'No se pudo: volvé a intentar.' })
      }
    }).catch(() => {})
    return () => { vivo = false }
  }, [cuitA, deFicha, store])

  const buscar = () => correr(async () => {
    limpiar()
    setVentas((await buscarVentas(store, { q, desde: '', hasta: '', propias: true })).ventas.filter((v) => seOfreceParaFacturar(v) && (tienda === 'bdi' || v.marca === tienda)))
  }, 'No se pudo buscar.')

  const abrir = (id: string, deCaja = false) => correr(async () => {
    limpiar()
    const f = await leerFichaDeVenta(store, id, { deCaja })
    setFicha(f)
    // Si la venta ya tiene cliente identificado, su documento y su nombre vienen puestos.
    if (f.cliente?.doc) setDoc(f.cliente.doc)
    if (f.cliente?.nombre && f.cliente?.doc) setNombre(f.cliente.nombre)
    // Un cambio: cuánto saldría de nota de crédito y de factura (⛔ pide nada a ARCA). Si ⛔ se puede, dice por qué.
    if (f.venta.tipo === 'cambio') {
      const r = await facturarCambio(store, id, true)
      if (r.simulado) setPlanCambio(r)
    }
  }, 'No se pudo leer la venta.')

  async function facturarElCambio() {
    if (!ficha || !planCambio) return
    // Si las dos ya están, sólo se traen de nuevo (para el PDF): ⛔ hace falta confirmar nada.
    const yaEstan = (planCambio.ncYa || !planCambio.nc) && (planCambio.facturaYa || !planCambio.factura)
    const ok = yaEstan || await confirmar({
      titulo: `Facturar el cambio #${ficha.venta.numero}`,
      mensaje: (
        <div>
          {planCambio.nc > 0 && <ConfirmDetalle label={`Nota de crédito ${planCambio.clase} (lo devuelto)`} valor={<MoneyText value={planCambio.nc} />} />}
          {planCambio.factura > 0 && <ConfirmDetalle label={`Factura ${planCambio.clase} (${planCambio.sinFacturaOriginal ? 'lo cobrado hoy' : 'lo nuevo'})`} valor={<MoneyText value={planCambio.factura} />} />}
          <p style={{ marginTop: space[3] }}>
            {planCambio.sinFacturaOriginal ? `La venta #${ficha.original?.numero} no tiene factura: sale sólo la de lo cobrado hoy, a consumidor final.` : `A nombre de la factura de la venta #${ficha.original?.numero}.`} Con CAE no se eliminan.
          </p>
        </div>
      ),
      ok: 'Facturar el cambio',
      tono: 'warning',
    })
    if (!ok) return
    await correr(async () => {
      const r = await facturarCambio(store, ficha.venta.id)
      if (r.simulado) return
      setCambioHecho({ nc: r.nc, factura: r.factura, yaEstaban: r.yaEstaban })
      if (r.avisos.length) setError(r.avisos.join(' · '))
      setFicha(await leerFichaDeVenta(store, ficha.venta.id))
    }, 'No se pudo facturar el cambio.')
  }

  // Desde la ficha: la venta ya está elegida, ⛔ se busca de nuevo.
  useEffect(() => {
    if (!ventaInicial && !cajaInicial) return
    const t = setTimeout(() => void (cajaInicial ? abrir(cajaInicial, true) : abrir(ventaInicial!)), 0)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ventaInicial, cajaInicial])

  // B: un DNI o CUIT completo que ya tiene ficha trae el nombre (⛔ pisa lo que la cajera ya escribió).
  const docB = clase === 'B' ? doc.replace(/\D/g, '') : ''
  useEffect(() => {
    if (![7, 8, 11].includes(docB.length)) return
    let vivo = true
    buscarClientas(store, docB).then(({ clientas: [c] }) => {
      if (vivo && c && c.doc === docB) setNombre((x) => x || c.nombre)
    }).catch(() => {})
    return () => { vivo = false }
  }, [docB, store])

  const docLimpio = doc.replace(/\D/g, '')
  const faltaDato = clase === 'A' ? docLimpio.length !== 11 || !condicion || razonSocial.trim().length < 2 || domicilio.trim().length < 3 : !!docLimpio && ![7, 8, 11].includes(docLimpio.length)
  const nombreB = clase === 'B' && docLimpio ? nombre.trim() : ''

  async function facturar() {
    if (!ficha) return
    const pedido: PedidoFactura = {
      ventaId: ficha.venta.id, clase, ...(docLimpio ? { doc: docLimpio } : {}), ...(nombreB ? { nombre: nombreB } : {}),
      ...(clase === 'A' ? { condicion: condicion || undefined, razonSocial: razonSocial.trim(), domicilio: domicilio.trim() } : {}),
    }
    const ok = await confirmar({
      titulo: `¿Facturar la venta #${ficha.venta.numero}?`,
      mensaje: (
        <div>
          <ConfirmDetalle label="Tipo" valor={`Factura ${clase}`} />
          <ConfirmDetalle label="Total" valor={<MoneyText value={ficha.venta.total} />} />
          <ConfirmDetalle label="Para" valor={clase === 'A' ? `${razonSocial.trim()} · CUIT ${docLimpio} · ${condicion === 'ri' ? 'Responsable inscripto' : 'Monotributista'}` : docLimpio ? `${nombreB || 'Consumidor final'} · ${docLimpio}` : 'Consumidor final sin identificar'} />
          {(clase === 'A' || nombreB) && <p style={{ marginTop: space[2] }}>La clienta queda guardada y la venta, a su nombre.</p>}
          {clase === 'A' && <ConfirmDetalle label="Domicilio" valor={domicilio.trim()} />}
          <p style={{ marginTop: space[3] }}>No se puede eliminar.</p>
        </div>
      ),
      ok: 'Facturar',
      tono: 'warning',
    })
    if (!ok) return
    await correr(async () => {
      const r = await facturarVenta(store, pedido)
      setHecha({ factura: r.factura, yaEstaba: r.yaEstaba })
      const avisos = [r.sinAtar, r.sinFicha].filter(Boolean)
      if (avisos.length) setError(avisos.join(' · '))
      setFicha(await leerFichaDeVenta(store, ficha.venta.id))
      alCambiar?.()
    }, 'No se pudo facturar.')
  }

  /** Abre «Facturar a otra empresa»: trae cuál factura se reemplaza y deja el formulario vacío (A por defecto). */
  const abrirOtra = () => correr(async () => {
    if (!ficha) return
    const r = await simularRefactura(store, ficha.venta.id)
    setOtraHecha(null); setHecha(null)
    setClase('A'); setDoc(''); setNombre(''); limpiarA()
    setOtra({ actual: r.actual })
  }, 'No se pudo leer la factura.')

  async function facturarOtra() {
    if (!ficha || !otra) return
    const a = otra.actual
    const pedido: PedidoFactura = {
      ventaId: ficha.venta.id, clase, ...(docLimpio ? { doc: docLimpio } : {}), ...(nombreB ? { nombre: nombreB } : {}),
      ...(clase === 'A' ? { condicion: condicion || undefined, razonSocial: razonSocial.trim(), domicilio: domicilio.trim() } : {}),
    }
    const comprobante = (x: NonNullable<FacturaActual>) => `${x.tipo === 1 ? 'A' : 'B'} ${String(x.ptoVta).padStart(5, '0')}-${String(x.numero).padStart(8, '0')}`
    const ok = await confirmar({
      titulo: `¿Pasar la factura de la venta #${ficha.venta.numero} a otra empresa?`,
      mensaje: (
        <div>
          {a?.vigente && <ConfirmDetalle label={`Nota de crédito (anula la ${comprobante(a)})`} valor={<MoneyText value={a.total} />} />}
          <ConfirmDetalle label={`Factura ${clase} nueva`} valor={<MoneyText value={a?.total ?? 0} />} />
          <ConfirmDetalle label="Para" valor={clase === 'A' ? `${razonSocial.trim()} · CUIT ${docLimpio} · ${condicion === 'ri' ? 'Responsable inscripto' : 'Monotributista'}` : docLimpio ? `${nombreB || 'Consumidor final'} · ${docLimpio}` : 'Consumidor final sin identificar'} />
          {clase === 'A' && <ConfirmDetalle label="Domicilio" valor={domicilio.trim()} />}
          {a && !a.vigente && <p style={{ marginTop: space[2] }}>La {comprobante(a)} ya tiene su nota de crédito: sale sólo la factura nueva.</p>}
          <p style={{ marginTop: space[3] }}>La venta, el stock y la cuenta no cambian. No se puede eliminar.</p>
        </div>
      ),
      ok: 'Facturar a otra empresa',
      tono: 'warning',
    })
    if (!ok) return
    await correr(async () => {
      try {
        const r = await refacturarVenta(store, pedido)
        setOtraHecha({ nc: r.nc, factura: r.factura })
        setOtra(null)
        if (r.avisos.length) setError(r.avisos.join(' · '))
      } finally {
        setFicha(await leerFichaDeVenta(store, ficha.venta.id))
        alCambiar?.()
      }
    }, 'No se pudo facturar a otra empresa.')
  }

  /** La factura que ya tiene la venta, para el PDF: el servidor devuelve la MISMA, ⛔ pide otra a ARCA. */
  const reimprimir = () => correr(async () => {
    if (!ficha) return
    const r = await facturarVenta(store, { ventaId: ficha.venta.id, clase: 'B', reimprimir: true })
    setHecha({ factura: r.factura, yaEstaba: true })
    await sacar(r.factura)
  }, 'No se pudo hacer el PDF.')

  /**
   * La A sale en TICKET (Bruno 7-dic: «fc a en formato ticket»): en la Caja va a la térmica; en Areben Gestión, el mismo
   * papel de 80 mm como PDF. La B sigue en A4.
   */
  const mayorista = ficha?.venta.canal === 'mayorista' || ficha?.venta.origen === 'mayorista'
  const sacar = (f0: FacturaEmitida) => {
    // La línea decide el logo (Stunned o Zattia): la factura recién hecha ⛔ la trae, la pantalla sí.
    const f = { ...f0, linea: f0.linea ?? (tienda === 'stunned' ? 'stunned' : undefined) }
    // La de un MAYORISTA sale en A4, como desde el panel (Darío 21-dic: la de Juan Dotti salió en ticket).
    return !vaEnTicket(f) || mayorista ? descargarFactura(f) : desdeCaja ? imprimirFacturaTicket(f) : bajarFacturaTicket(f)
  }
  const rotulo = (f: FacturaEmitida, pdf = 'Descargar PDF') => (vaEnTicket(f) && desdeCaja && !mayorista ? 'Imprimir' : pdf)
  const bajar = (f: FacturaEmitida) => correr(() => sacar(f), 'No se pudo hacer el PDF.')

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: space[4] }}>
      {desdeCaja ? (sinCortar && <Notice tone="warning">{NOMBRE_MARCA[tienda] ?? tienda}: solo facturas de prueba.</Notice>) : (
      <SectionCard title={`Factura · ${NOMBRE_MARCA[tienda] ?? tienda}`}>
        {sinCortar && <Notice tone="warning">{NOMBRE_MARCA[tienda] ?? tienda}: solo facturas de prueba.</Notice>}
        <form onSubmit={(e) => { e.preventDefault(); void buscar() }} style={{ display: 'flex', gap: space[2], marginTop: space[3], flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <Field label="Venta" style={{ flex: '1 1 220px' }}>
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="#123, nombre, DNI o mail" />
          </Field>
          <Button type="submit" disabled={trabajando}>Buscar</Button>
        </form>
      </SectionCard>
      )}

      {error && <Notice tone="danger" onClose={() => setError(null)}>{error}</Notice>}
      {hecha && (
        <Notice tone="success" onClose={() => setHecha(null)}>
          {hecha.yaEstaba ? 'La venta ya tenía esta factura' : 'Factura autorizada'}: {numeroComprobante(hecha.factura)} · CAE {hecha.factura.cae}
          {hecha.factura.ambiente !== 'produccion' && ' (de prueba, sin validez fiscal)'}.{' '}
          <Button variant="outline" disabled={trabajando} onClick={() => void bajar(hecha.factura)}>{rotulo(hecha.factura)}</Button>
        </Notice>
      )}

      {cambioHecho && (
        <Notice tone="success" onClose={() => setCambioHecho(null)}>
          {cambioHecho.yaEstaban ? 'El cambio ya estaba facturado' : 'Cambio facturado'}:{' '}
          {[cambioHecho.nc && `nota de crédito ${numeroComprobante(cambioHecho.nc)}`, cambioHecho.factura && `factura ${numeroComprobante(cambioHecho.factura)}`].filter(Boolean).join(' y ')}
          {(cambioHecho.nc ?? cambioHecho.factura)?.ambiente !== 'produccion' && ' (de prueba, sin validez fiscal)'}.{' '}
          {cambioHecho.nc && <Button variant="outline" disabled={trabajando} onClick={() => void bajar(cambioHecho.nc!)}>{rotulo(cambioHecho.nc, 'Descargar la nota de crédito')}</Button>}{' '}
          {cambioHecho.factura && <Button variant="outline" disabled={trabajando} onClick={() => void bajar(cambioHecho.factura!)}>{rotulo(cambioHecho.factura)}</Button>}
        </Notice>
      )}

      {otraHecha && (
        <Notice tone="success" onClose={() => setOtraHecha(null)}>
          Listo: {[otraHecha.nc && `nota de crédito ${numeroComprobante(otraHecha.nc)}`, `factura ${numeroComprobante(otraHecha.factura)}`].filter(Boolean).join(' y ')}
          {otraHecha.factura.ambiente !== 'produccion' && ' (de prueba, sin validez fiscal)'}.{' '}
          {otraHecha.nc && <Button variant="outline" disabled={trabajando} onClick={() => void bajar(otraHecha.nc!)}>{rotulo(otraHecha.nc, 'Descargar la nota de crédito')}</Button>}{' '}
          <Button variant="outline" disabled={trabajando} onClick={() => void bajar(otraHecha.factura)}>{rotulo(otraHecha.factura)}</Button>
        </Notice>
      )}

      {ventas && !ficha && (
        <SectionCard title="Ventas">
          {!ventas.length ? <EmptyState title="No hay ventas para facturar con esa búsqueda." /> : (
            <TableWrap>
              <table>
                <THead><Tr><Th>Nº</Th><Th>Fecha</Th><Th>Cliente</Th><Th style={{ textAlign: 'right' }}>Total</Th></Tr></THead>
                <TBody>
                  {ventas.map((v) => (
                    <Tr key={v.id} onClick={() => void abrir(v.id)} style={{ cursor: 'pointer' }}>
                      <Td>#{v.numero}{v.tipo === 'cambio' && <> <Badge tone="neutral">Cambio</Badge></>}{v.prueba && <> <Badge tone="warning">Prueba</Badge></>}</Td>
                      <Td>{cuandoCorto(v.ocurridaEn)}</Td>
                      <Td>{v.cliente ?? 'Consumidor final'}</Td>
                      <Td style={{ textAlign: 'right' }}><MoneyText value={v.total} /></Td>
                    </Tr>
                  ))}
                </TBody>
              </table>
            </TableWrap>
          )}
        </SectionCard>
      )}

      {ficha && (
        <SectionCard title={`Venta #${ficha.venta.numero}`} subtitle={`${cuandoCorto(ficha.venta.ocurridaEn)} · ${ficha.cliente?.nombre ?? 'Consumidor final'}`}>
          {!desdeCaja && (
          <div style={{ marginBottom: space[3] }}>
            <Button variant="outline" onClick={limpiar}>Volver a las ventas</Button>
          </div>
          )}
          <TableWrap>
            <table>
              <THead><Tr><Th>Producto</Th><Th style={{ textAlign: 'right' }}>Cant.</Th><Th style={{ textAlign: 'right' }}>Importe</Th></Tr></THead>
              <TBody>
                {ficha.lineas.map((l) => (
                  <Tr key={l.id}>
                    <Td>{l.nombre ?? l.sku ?? 'Sin nombre'}{l.talleNombre && ` · ${l.talleNombre}`}</Td>
                    <Td style={{ textAlign: 'right' }}>{l.cantidad}</Td>
                    <Td style={{ textAlign: 'right' }}><MoneyText value={l.importe} /></Td>
                  </Tr>
                ))}
                <Tr><Td><strong>Total cobrado</strong></Td><Td /><Td style={{ textAlign: 'right' }}><strong><MoneyText value={ficha.venta.total} /></strong></Td></Tr>
              </TBody>
            </table>
          </TableWrap>

          {ficha.venta.tipo === 'cambio' ? (
            <div style={{ marginTop: space[3] }}>
              <p>
                {planCambio?.sinFacturaOriginal
                  ? <>Cambio de la venta #{ficha.original?.numero}, que no tiene factura: se factura sólo lo cobrado hoy (factura B a consumidor final).</>
                  : 'Nota de crédito por lo devuelto y factura por lo nuevo.'}
              </p>
              {planCambio && (
                <div style={{ display: 'flex', gap: space[3], alignItems: 'center', flexWrap: 'wrap', marginTop: space[2] }}>
                  {planCambio.nc > 0 && <span>Nota de crédito {planCambio.clase}: <MoneyText value={planCambio.nc} />{planCambio.ncYa && ' (ya está)'}</span>}
                  {planCambio.factura > 0 && <span>Factura {planCambio.clase}: <MoneyText value={planCambio.factura} />{planCambio.facturaYa && ' (ya está)'}</span>}
                  <Button disabled={trabajando} onClick={() => void facturarElCambio()}>
                    {(planCambio.ncYa || !planCambio.nc) && (planCambio.facturaYa || !planCambio.factura) ? 'Traer los comprobantes' : 'Facturar el cambio'}
                  </Button>
                </div>
              )}
            </div>
          ) : ficha.facturada ? (
            <Notice tone="neutral">
              Esta venta ya tiene factura.{' '}
              <Button variant="outline" disabled={trabajando} onClick={() => void reimprimir()}>Descargar PDF</Button>{' '}
              {ficha.venta.estado === 'confirmada' && !otra && (
                <Button variant="outline" disabled={trabajando} onClick={() => void abrirOtra()}>Facturar a otra empresa</Button>
              )}
            </Notice>
          ) : null}
          {/* Ya facturada: sólo el PDF (arriba). El formulario ofrecía «Facturar» otra vez (caminado 16-oct, #235). */}
          {otra && (
            <Notice tone="info" onClose={() => setOtra(null)}>
              {otra.actual?.vigente ? 'Sale una nota de crédito que anula la factura actual y una factura nueva por el mismo importe.' : 'Sale una factura nueva por el mismo importe.'}
            </Notice>
          )}
          {ficha.venta.tipo !== 'cambio' && (!ficha.facturada || otra) && (<>
          <div style={{ display: 'flex', gap: space[2], marginTop: space[3], flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <Field label="¿A quién se factura?">
              <Select value={clase} onChange={(e) => { setClase(e.target.value as 'A' | 'B'); limpiarA() }}>
                <option value="B">Factura B · consumidor final</option>
                <option value="A">Factura A · responsable inscripto o monotributista</option>
              </Select>
            </Field>
            {clase === 'A' && (
              <Field label="Buscar cliente" style={{ flex: '1 1 100%' }}>
                <Input value={buscaClienta} onChange={(e) => setBuscaClienta(e.target.value)} placeholder="CUIT o nombre" />
                {buscaClienta.trim().length >= 2 && clientas.length > 0 && (
                  <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap', marginTop: space[2] }}>
                    {clientas.map((c) => (
                      <Button key={c.doc} variant="outline" onClick={() => usarFicha(c)}>{c.razonSocial || c.nombre} · {c.doc}</Button>
                    ))}
                  </div>
                )}
              </Field>
            )}
            <Field label={clase === 'A' ? 'CUIT' : 'DNI o CUIT'} style={{ flex: '1 1 180px' }}>
              <Input value={doc} onChange={(e) => { setDoc(e.target.value); setDeFicha(null); if (arca === 'ok') { setRazonSocial(''); setDomicilio(''); setCondicion('') } setArca(null) }} inputMode="numeric" placeholder={clase === 'A' ? '30-12345678-9' : 'Opcional'} />
            </Field>
            {clase === 'B' && (
              <Field label="Nombre y apellido" hint="Con el DNI o CUIT, la clienta queda guardada y la venta a su nombre." style={{ flex: '2 1 220px' }}>
                <Input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={120} disabled={!docLimpio} placeholder={docLimpio ? 'Opcional' : 'Primero el DNI o CUIT'} />
              </Field>
            )}
            {clase === 'A' && arca && (
              <div style={{ flex: '1 1 100%' }}>
                {arca === 'consultando' ? <Notice tone="info">Leyendo…</Notice>
                  : arca === 'ok' ? <Notice tone="neutral">Datos de ARCA</Notice>
                  : <Notice tone="warning">{arca.error}</Notice>}
              </div>
            )}
            {clase === 'A' && (
              <Field label="Razón social" style={{ flex: '2 1 220px' }}>
                <Input value={razonSocial} onChange={(e) => setRazonSocial(e.target.value)} placeholder="Como figura en ARCA" />
              </Field>
            )}
            {clase === 'A' && (
              <Field label="Domicilio" style={{ flex: '2 1 220px' }}>
                <Input value={domicilio} onChange={(e) => setDomicilio(e.target.value)} />
              </Field>
            )}
            {clase === 'A' && (
              <Field label="Condición de IVA">
                <Select value={condicion} onChange={(e) => setCondicion(e.target.value as '' | 'ri' | 'monotributo')}>
                  <option value="">Elegir…</option>
                  <option value="ri">Responsable inscripto</option>
                  <option value="monotributo">Monotributista</option>
                </Select>
              </Field>
            )}
            <Button disabled={trabajando || faltaDato} onClick={() => void (otra ? facturarOtra() : facturar())}>{otra ? 'Facturar a otra empresa' : 'Facturar'}</Button>
          </div>
          </>)}
        </SectionCard>
      )}
    </div>
  )
}

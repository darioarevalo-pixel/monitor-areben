'use client'
/**
 * EL PAGO DE MERCADO PAGO DE UNA CORRECCIÓN A TRANSFERENCIA (Bruno 23-dic-2026): al corregir la forma de pago de una venta o de un cambio
 * se elige el pago que entró, y el sistema lo da por usado. ⛔ Es obligatorio: «Sin pago» corrige igual y el cobro lo dice.
 * La lista es la de «Registrar cobro» (`DiferenciaVenta`): los del mismo monto primero, y los que ya tomó otra venta apagados.
 */
import { useCallback, useState } from 'react'
import { conectarPagoDeCorreccion, leerPagosDeCorreccion, type MarcaErp } from '@/lib/erp/cliente'
import { Dialogo, PagosRecibidos, useGuardar, usePagosRecibidos } from './DiferenciaVenta'
import { Cu } from './CambiarProductoTN'

export function usePagoDeCorreccion({ marca, ventaId, monto, activo }: { marca: MarcaErp; ventaId: string; monto: number; activo: boolean }) {
  const [sinPago, setSinPago] = useState(false)
  const leer = useCallback((n: number) => leerPagosDeCorreccion(marca, ventaId, n), [marca, ventaId])
  const pagos = usePagosRecibidos(leer, monto, activo && !sinPago)
  return {
    monto, pagos, sinPago, setSinPago,
    /** Lo que viaja al corregir. */
    pago: activo && !sinPago ? pagos.pago : null,
    /** Falta elegir: o un pago, o «Sin pago». */
    falta: activo && !sinPago && !pagos.pago,
    limpiar: () => { setSinPago(false); pagos.elegir(null) },
  }
}

export function PagoDeCorreccion({ p, antes }: { p: ReturnType<typeof usePagoDeCorreccion>; antes: string }) {
  return (
    <div className="ctn corta" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <span className="lbl" style={{ margin: 0 }}>Pago de Mercado Pago</span>
      <div className="tiles dos">
        <button type="button" className={`tile bajo ${p.sinPago ? '' : 'on'}`} aria-pressed={!p.sinPago} onClick={() => p.setSinPago(false)}><Cu k="lupa" tono="ne" tam="s" />Pago recibido</button>
        <button type="button" className={`tile bajo ${p.sinPago ? 'on' : ''}`} aria-pressed={p.sinPago} onClick={() => p.setSinPago(true)}><Cu k="sacar" tono="ne" tam="s" />Sin pago</button>
      </div>
      {!p.sinPago && <PagosRecibidos p={p.pagos} monto={p.monto} antes={antes} />}
    </div>
  )
}

const plata = (n: number) => `$ ${Math.round(n).toLocaleString('es-AR')}`
/** «Conectar pago» desde «Cobros»: se corrigió «Sin pago» y el pago apareció después (Bruno 23-dic). */
export function ConectarPago({ marca, ventaId, de, monto, antes, onCerrar, onHecho }: { marca: MarcaErp; ventaId: string; de: string; monto: number; antes: string; onCerrar: () => void; onHecho: (aviso: string) => void }) {
  const g = useGuardar()
  const leer = useCallback((n: number) => leerPagosDeCorreccion(marca, ventaId, n), [marca, ventaId])
  const p = usePagosRecibidos(leer, monto, true)
  return (
    <Dialogo titulo={`Conectar pago ${de}`} icono="banco" ok={`Conectar · ${plata(monto)}`} iconoOk="check" traba={!p.pago} trabajando={g.trabajando} error={g.error} onCerrar={onCerrar}
      onOk={() => void g.guardar(async () => { await conectarPagoDeCorreccion(marca, ventaId, p.pago!); onHecho('Pago conectado.') })}>
      <PagosRecibidos p={p} monto={monto} antes={antes} />
    </Dialogo>
  )
}

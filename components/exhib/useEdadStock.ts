'use client'

import { useEffect, useState } from 'react'

/** Cuándo leyó esta pantalla el stock. `undefined` = todavía leyendo · `null` = ⛔ se pudo leer. */
export type StockLeidoEn = Date | null | undefined

/**
 * 🔴 **De cuándo es el stock contra el que se está comparando.** El local vende **~160 unidades por día**: una lista
 * hecha contra un stock leído hace rato manda a buscar prendas que ya se vendieron. Lo usan el balance del sector, el
 * cierre del relevamiento y el reporte del chequeo.
 *
 * 🔑 **Es la hora en que la pantalla LO LEYÓ** (17-dic-2026), porque desde el 23-nov la tabla `inventario` se corrige
 * sola con cada movimiento de Areben Gestión (motor sql/094): lo leído recién ES lo de ahora. Antes salía de
 * `sync_state`, la hora del sync de Gestión Nube, que quedó **parada el 23-nov**: decía «Stock de hace 500 h» con el
 * stock al día y el reporte disparaba una actualización en cada apertura.
 */
export function useEdadStock(leidoEn: StockLeidoEn) {
  // ⚠️ El reloj va en el estado y ⛔ se lee en el render (lo prohíbe el lint). Se mueve solo cada minuto: la pantalla
  // queda abierta horas en el local, y el aviso tiene que aparecer sin que nadie toque nada.
  const [ahora, setAhora] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])

  const stockDe = leidoEn && { fecha: leidoEn, horas: Math.max(0, ahora - leidoEn.getTime()) / 36e5 }
  // 🔑 Dos horas es el corte, y sale de la venta real: a ~160 unidades por día, dos horas de local
  // abierto son unas 20 prendas que lo leído ⛔ conoce. Y **no saber ⛔ es estar al día**: sin dato, se avisa igual.
  const stockViejo = stockDe === null || (!!stockDe && stockDe.horas > 2)
  const texto =
    stockDe === undefined ? 'Stock…' : stockDe === null ? '⚠️ Stock de hora desconocida' : stockDe.horas < 1 ? '✓ Stock de recién' : `⚠️ Stock de hace ${Math.round(stockDe.horas)} h`
  return { stockDe, stockViejo, texto }
}

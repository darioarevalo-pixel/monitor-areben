// Caja — el POS propio del local de Zattia (plan del 3-oct-2026, F2). La venta se cobra en el
// monitor y viaja a Gestión Nube con su número, su cuenta de cobro y bajando el stock.
//
//   GET  ?recurso=caja&action=config              → { reglas, politica_cambio } (la siembra si ⛔ hay)
//   GET  ?recurso=caja&action=referencias         → { cuentas: [{ id, nombre, regla }] } — SIN saldos
//   GET  ?recurso=caja&action=producto&codigo=…   → la variante del código + stock Local / Depósito;
//        si el código ⛔ está y tiene letras, busca por NOMBRE y talle ⇒ { candidatos, mas }
//   GET  ?recurso=caja&action=producto&product_id=…&size_id=…  → la variante elegida de la lista
//   GET  ?recurso=caja&action=buscar&q=…         → la lista MIENTRAS se escribe, POR PRODUCTO: { conStock, sinStock, masCon, masSin }
//        de `{ product_id, product_name, local, variantes[] }` (`productosPorStock`)
//        con el stock del local de anoche (⛔ pega a GN: tipear ⛔ gasta el cupo de 60/min)
//   GET  ?recurso=caja&action=stock-producto&product_id=…  → { variantes: [{ size_id, size_name, local }] }: el stock del
//        local AHORA de todo el producto (el tótem). Si GN o el ERP ⛔ contestan, 503: ⛔ cae al espejo, «no sé» ⛔ se dibuja como dato
//   GET  ?recurso=caja&action=cuentas-mp          → { enUso, cuentas? }: dónde se detectan las transferencias
//        (la cuenta de MP en uso de Pagos recibidos, `mp_cuenta_uso`); la lista sólo para admin
//   GET  ?recurso=caja&action=pendientes          → las ventas que ⛔ llegaron a GN
//   GET  ?recurso=caja&action=ventas&turno=…      → las ventas del turno (sin `turno`, el abierto), para reimprimir (B1)
//   GET  ?recurso=caja&action=pedidos-web         → los pedidos de TN por empaquetar (v2, W1):
//        { pedidos, porSku, noLeidas, leidoEn } — ver lib/caja/pedidos-web.core.js
//   GET  ?recurso=caja&action=gift-lotes          → sólo admin: los lotes de gift cards generados (W6)
//   GET  ?recurso=caja&action=gift-lote&lote=…    → sólo admin: { nombre, csv } del lote, para la imprenta
//   GET  ?recurso=caja&action=turnos&desde=&hasta= → los turnos abiertos en esos días (ERP › Ventas › Cajas), con su
//        `numero` y `arqueo` y `arqueo: { disponible }` (sin sql/migrate-caja-arqueo.sql, las filas de siempre y el aviso)
//   GET  ?recurso=caja&action=arqueo&codigo=Z-0142 → la caja de ese sobre + `sobre` (lo que tiene que traer, `sobreEsperado`)
//   GET  ?recurso=caja&action=turno[&fresco=1]   → el turno abierto (o null) con su resumen y salidas, y
//        los últimos cerrados (v2, W3), con el efectivo cobrado EN GN durante el turno (W3b) — ver lib/caja/cierre.core.js
//   POST ?recurso=caja  { action: 'confirmar', id, items, pagos, total, descuentoVenta, email?, pagaCon? }
//   POST ?recurso=caja  { action: 'reintentar', id }
//   POST ?recurso=caja  { action: 'reintentar-pendientes' } → el POS, cada 3 min: manda las cobradas sin llegar a GN (auditoría E)
//   POST ?recurso=caja  { action: 'cruzar', id, pago? }    → ¿llegó la transferencia? (F5) — `pago` lo elige la cajera
//   POST ?recurso=caja  { action: 'cancelar', id }         → una venta que esperaba la transferencia y ⛔ llegó
//   POST ?recurso=caja  { action: 'confirmar-comprobante', id, operacion? } → «Comprobante verificado»: sale ya, el pago se ata después (4-dic)
//   POST ?recurso=caja  { action: 'confirmar-con-pin', id, encargada: { persona, pin }, motivo, operacion?, pago? } → la plata llegó y el sistema ⛔ la conecta (ítem 769)
//   POST ?recurso=caja  { action: 'confirmar-transferencia', id, comprobante } → sólo admin: la transferencia que el cruce ⛔ ve (B3)
//   POST ?recurso=caja  { action: 'resolver', id, como: 'a_mano' | 'descartar', nota, gn_number? } → la venta que GN RECHAZÓ (B2)
//   POST ?recurso=caja  { action: 'abrir-turno', fondo, conteo? }   → abre el turno (uno solo abierto por marca)
//   GET  ?recurso=caja&action=publicidad → las ventas con publicidad a las que les sobró algo a favor (últimos 120 días)
//   GET  ?recurso=caja&action=mis-gastos → los gastos (caja chica + oficina) que cargó ESTA cuenta (admin: todos + lo PARA REVISAR), últimos DIAS_MIS_GASTOS días
//   POST action=gasto-oficina   { monto, categoria, detalle, fecha? } → un gasto de la oficina (⛔ sale de la caja), PARA REVISAR
//   POST action=revisar-gasto   { origen, id, decision: aprobar|rechazar, categoria?, negocio?, motivo? } → sólo admin; aprobar lo escribe en el dashboard
//   POST ?recurso=caja  { action: 'salida', monto, motivo, tipo? } → saca (o con `tipo: 'aporte'`, suma) efectivo del turno abierto;
//        la carga la cuenta que abrió el turno o un admin (A8)
//   POST ?recurso=caja  { action: 'anular-mov', id, motivo } → anula una salida o un aporte del turno abierto (B4)
//   POST ?recurso=caja  { action: 'contar', id, conteo }   → conteo intermedio de billetes: ⛔ cierra ni mueve plata
//        🔑 `confirmar` y `contar` sólo los hace la cuenta que abrió el turno (`puedeUsarPOS`, fase C): 403
//   POST ?recurso=caja  { action: 'cerrar-turno', id, contado, nota?, conteo?, sinCobrosGN? } → cierra con el efectivo contado
//        Si GN ⛔ contestó los cobros del turno: 409 `sinCobrosGN`; con `sinCobrosGN: true` + nota, cierra igual.
//        `conteo` (fase B, 5-oct): `{ [billete]: cantidad }` de la calculadora; el servidor rearma el
//        total con `lib/caja/conteo.core.js` y, si ⛔ es el fondo o el contado, 400.
//   POST ?recurso=caja  { action: 'usar-mp', cuenta_id } → sólo admin: cambia la cuenta de MP en uso (la MISMA de Pagos recibidos)
//   POST ?recurso=caja  { action: 'gift-lote', cantidad, nota? } → sólo admin: genera N tarjetas INACTIVAS (W6,
//        sql/migrate-caja-gift-card.sql); el código lo arma `lib/caja/gift.core.js` con `crypto.randomInt`
//   GET  ?recurso=caja&action=gift&codigo=… → la tarjeta escaneada: { gift: { fin, estado, saldo, vence }, producto } (parte 2)
//   POST ?recurso=caja  { action: 'gift', codigo, encargada: { persona, pin } } → lo mismo, con el número TIPEADO
//        En `confirmar`: el renglón de la que se vende lleva `gift: <código>`; con las que se paga, `giftPagos: [{ codigo, monto }]`.
//   GET  ?recurso=caja&action=saldo&doc=…   → 💳 el saldo a favor de la clienta por DNI (Bruno 18-dic, «Gift card o DNI»): { cliente, saldo }
//        En `confirmar`: `saldoPago: { doc, monto }`. Lo vuelve a mirar el motor al registrar la venta (`SALDO_INSUFICIENTE`).
//   POST ?recurso=caja  { action: 'promos', promos }       → sólo admin: la lista entera de promos (W5), en `caja_config.reglas.promos`
//   POST ?recurso=caja  { action: 'arqueo', id, contado, nota?, corregir? } → sólo admin: el ARQUEO del sobre de una caja
//        cerrada (`lib/caja/arqueo.core.js`): llegó bien (⇒ Lista) o con diferencia (nota obligatoria). ⛔ Toca el cierre.
//   POST ?recurso=caja  { action: 'recalcular-cierre', id, guardar? } → sólo admin: el cierre de una caja CERRADA rearmado
//        con lo de hoy (una venta corregida después). Sin `guardar`, sólo qué cambia; ⛔ toca lo contado ni el sobre.
//   POST ?recurso=caja  { action: 'politica', texto }      → sólo admin: la política de cambio del ticket
//   POST ?recurso=caja  { action: 'logo', logo: { src, ancho, alto } | null } → sólo admin: el logo del ticket (sql/migrate-caja-logo.sql)
//   POST ?recurso=caja  { action: 'bajadas', transferenciaPorMp?: { mp, gn }, billetes?, feriaProductos? } → sólo admin: a qué cuenta
//        de GN va la transferencia de cada cuenta de MP (bajadas de línea: ⛔ las decide la cajera) y los billetes de la calculadora
//
// ⛔ Archivo `_`: NO es una ruta, entra por `api/datos.js` con `?recurso=caja` (12 funciones de Hobby).
//
// 🔑 EL DINERO SE CALCULA ACÁ OTRA VEZ. La pantalla manda renglones y pagos, y el servidor rearma el
// cobro con `lib/caja/core.core.js` —el mismo que usa la pantalla— y las reglas de `caja_config`. Si
// el total de la pantalla ⛔ coincide, 409 y ⛔ se manda nada: la cajera vio un número y GN tendría otro.
//
// 🔑 LA VENTA SE GUARDA ANTES DE MANDARLA, y su `id` es el `integration_id` de GN ⇒ reintentar ⛔
// duplica (GN contesta 409, que es «ya está»: ver `lib/caja/gn.core.js`). Reintentar manda el
// `payload` guardado tal cual: ⛔ se rearma con las reglas de hoy.
//
// 📌 EL PRECIO lo pone la pantalla: es el MISMO de la etiqueta (`construirPrecios`, lib/etiquetas/
// core.ts: TN con su oferta vigente, si no `retailer_price`), y la cajera puede cambiarlo como en el
// POS de GN. Medido el 3-oct sobre 15 renglones de Mi Local: 11 cobrados al precio de TN, 4 a un
// número redondo tipeado a mano. `retailer_price` solo ⛔ sirve: en feria cobra el de antes.
// ⛔ `price_list_id`: GN lo ignora en el POST (#30046).
//
// 🔑 EL TURNO ES DE LA CAJA (v2, W3, Bruno 4-oct): la API de GN ⛔ tiene turnos y el de GN se deja de
// usar. Sin turno abierto ⛔ se cobra (409): cada venta queda en el turno donde se cobró (`turno_id`).
//
// 🔑 LA TRANSFERENCIA SE ESPERA (F5), SIEMPRE (Bruno, 5-oct): si el cobro tiene un pago por
// TRANSFERENCIA —la cuenta de GN que sea: normal, feria, Caja Gerencia— (`montoAEsperar`), la venta queda en `esperando_pago` y ⛔ sale a GN ni se imprime: la pantalla pide
// `cruzar` cada pocos segundos, que lee Mercado Pago con la MISMA lectura de Pagos recibidos y busca
// el monto exacto (`cruzarTransferencia`). Recién con el pago encontrado la venta pasa a `borrador` y
// se manda. El id del pago de MP queda en la fila con índice ÚNICO: un pago confirma UNA venta.
import { waitUntil } from '@vercel/functions'
import { createHash, randomInt } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { exigirUsuario } from './_auth.js'
import { esAdmin, puedeErp, puedeVerAlguna } from '../lib/permisos.core.js'
import { DIAS_MIS_GASTOS, FALTA_GASTO, FALTA_REVISION, NEGOCIOS_DASHBOARD, categoriaDeOficinaValida, categoriaValida, cuerpoParaDashboard, delQueCarga, detalleDeMotivo, estadoDeGasto, faltaColumnaGasto, faltaRevision, motivoDeGasto, negocioPorDefecto } from '../lib/caja/gasto.core.js'
import { mandarGastoAlDashboard } from '../lib/caja/gasto-puente.js'
import { cfgDeMarca } from './_recepciones-base.js'
import { GN_BASE, dormir, gnFetch } from './_gn.js'
import { filasVivas } from '../lib/gn/inventario-vivo.core.js'
import { limpiarRepetida } from '../lib/caja/repetida.core.js'
import { armarVentaGN, cobro, exigirCuentas, exigirFeria, cuentaDeOferta, idsDeFeria, medioDeCuenta, mismaVenta, montoAEsperar, nombreParaTicket, normalizarOferta, normalizarPctCampanias, normalizarPreciosFijos, reglaDeCuenta, renglones } from '../lib/caja/core.core.js'
import { promosDeCreditoEnMostrador } from '../lib/agenda/promos.core.js'
import { TOLERANCIA_TRANSFERENCIA, cruzarTransferencia, pagoParaAtar, pagosRecientes, sumarCobros } from '../lib/pagos-recibidos/core.core.js'
import { aOtraCuenta, cuentaRealDe, mailAlerta, pasoLaEspera, titularDe } from '../lib/caja/otra-cuenta.core.js'
import { pedirAvisoInterno } from '../lib/mailer/aviso.core.js'
import { pagosDeDiferencias } from './_pagos-diferencias.js'
import { cuentasDe, pagosDelDia, ponerEnUso, usosDe } from './_pagos-recibidos.js'
import { diaArgentino } from '../lib/envios/portal.core.js'
import { fechaLocal, normCode, sinSecretos } from '../lib/caja/gn.core.js'
import { filtrarPorNombre, ordenParaLaBase, palabrasDeBusqueda, productosPorStock } from '../lib/caja/buscar.core.js'
import { COLUMNAS_VENTA as COLUMNAS, SIN_LLEGAR, enviarVenta, pendientesParaReintentar } from '../lib/caja/enviar.core.js'
import { enviarVentaErp } from '../lib/caja/enviar-erp.core.js'
import { enviarTicketA } from '../lib/caja/ticket-mail.core.js'
import { destinoPorCorte, lineaDelRenglon, lineasErpDeStore, todoEnErp } from '../lib/caja/corte-caja.core.js'
import { lineaEnErp } from '../lib/erp/corte.core.js'
import { lineaDe } from '../lib/lineas.core.js'
import { cortesDeCaja } from './_caja-corte.js'
import { claveDe } from '../lib/ubicaciones-local/core.core.js'
import { MARCA_POR_DEFECTO, ladoDelEspejo, marcaDeCaja, tokenDe } from '../lib/caja/marcas.core.js'
import { exigirConjuntos, marcaDe as marcaDeConjunto } from '../lib/caja/conjuntos.core.js'
import { productoGift, anotarEnMotor, autorizarPinDeVenta, avisoDelMotor, conjuntosDeCaja, cuentasRealesDeCaja, eventoActivo, faltanEnElLibro, precioLocalDelErp, preciosLocalStunned, registrarEnErp, repasarMotor, stockDelProductoLibro, stockDelLibro } from './_caja-motor.js'
import { pidePinDeVenta } from '../lib/caja/pin-venta.core.js'
import { errorDelPuesto, faltaColumnaDeposito, puestoDe } from '../lib/caja/puesto.core.js'
import { ANTES_MANUAL_MS, AVISO_SIN_PAGO_MS, COMPETIDORAS_MS, RECIENTES_CAJA, RECIENTES_SUMAR, diasDelCruce, intentoDeCruce, sumarIntento } from '../lib/caja/cruce.core.js'
import { reglasDeHoy as reglasDeHoyDe } from './_caja-reglas.js'
import { aplicarFormasDePago, cuentasDeReglas } from '../lib/caja/formas-pago.core.js'
import { indicePorSku, ordenesSinLeer, pedidosSinArmar } from '../lib/caja/pedidos-web.core.js'
import { anuladasEnGN, avisoDeCierre, cobrosDeERP, diferenciasEnEfectivo, cobrosDeGN, diferencia, fotoDelCierre, recalcularCierre, puedeAnularMov, puedeMoverEfectivo, puedeUsarPOS, quienesSeEnteranDelCierre, resumenTurno, usuarioDe } from '../lib/caja/cierre.core.js'
import { billetesDe, limpiarConteo, totalDeConteo } from '../lib/caja/conteo.core.js'
import { anotarAnuladasDelCierre } from '../lib/caja/anuladas.js'
import { FALTA_ARQUEO, armarArqueo, billetesDelSobre, faltaColumnaArqueo, leerCodigo, sobreEsperado } from '../lib/caja/arqueo.core.js'
import { aplicarPromos, normalizarPromos } from '../lib/caja/promos.core.js'
import { aFavorDeCanje, cobroConPublicidad, conSaldo, cubreTodo, descuentoDePublicidad, limpiarPublicidad, resumenDePublicidad } from '../lib/caja/publicidad.core.js'
import { canjeParaCobrar, canjesParaElPos, cerrarCanjeDeFundas, entregarCanjeEnPos, soltarCanje, tomarCanje } from './_caja-canje.js'
import { MARCAS_CANJE_FUNDAS, esFundaDeCanje, loQueAutoriza, notaDePublicidad, repartoDeFundas } from '../lib/caja/canje-fundas.core.js'
/** «Publicidad con saldo»: cuántos días para atrás se miran. */
const DIAS_PUBLICIDAD = 120
import { MAX_LOTE, csvDeLote, enmascarado, esCodigo, estadoGift, generarCodigos, normalizarCodigo } from '../lib/caja/gift.core.js'
import { cobroConGift, errorDeGift, filasConGift, leerGift, leerSaldo, promosSinGift } from '../lib/caja/gift-cobro.core.js'
import { CUENTA_GIFT, CUENTA_SALDO } from '../lib/caja/core.core.js'
import { cobroEnCero, leerCero, notaConCero } from '../lib/caja/cero.core.js'
import { saldoDeClienta } from './_erp.js'

// 🔑 La marca es CONFIGURACIÓN (rediseño, fase 5 + V4): el nombre, el local, el depósito, el modo Local,
// los tokens de GN y la siembra de las formas de pago salen de `lib/caja/marcas.core.js`. Zattia y BDI
// (V4, 12-oct). Cada marca tiene SU base (`cfgDeMarca`) y su `caja_config`.
const STORE = MARCA_POR_DEFECTO
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * El token que escribe ventas y el que lee el inventario, de ESA marca (`tokenVentas` / `tokenLectura` en
 * `marcas.core.js`). Zattia: `GN_TOKEN_VENTAS` es el de `crear-venta.js` y el de Zattia también puede
 * (medido el 3-oct); el de ventas ⛔ lee `inventario`. BDI: `GN_TOKEN_VENTAS_BDI` / `GN_TOKEN`.
 */
const tokensGN = (marca) => ({ ventas: tokenDe(marca.tokenVentas, process.env), lectura: tokenDe(marca.tokenLectura, process.env) })
const cabeceras = (token) => ({ Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' })

/** Las cuentas de GN POR MARCA (cada una es otra empresa en GN), cacheadas por instancia: cambian una vez por año. */
const cacheCuentas = new Map()
const FALTA_TOKEN_GN = 'Falta el token de Gestión Nube para escribir ventas.'

// Los pedidos web se leen del audit de bdi-catalogo (el mismo de Envíos y Cobranzas) en TRAMOS de 3
// días: el audit corta en 200 órdenes y 10 días de Zattia eran 240 (medido el 4-oct) ⇒ de un saque
// se perdían las más viejas, que son las más urgentes. El pedido sin armar más viejo de ese día tenía
// 6 días: 9 días alcanzan, y lo que ⛔ se leyó se cuenta en `noLeidas`.
const AUDIT = process.env.CATALOGO_AUDIT_URL || 'https://bdi-catalogo.vercel.app/api/tiendanube-audit'
const TRAMOS_PEDIDOS = [[0, 2], [3, 5], [6, 8]]
const DIA_MS = 86_400_000
/** 60 s por instancia: dos pantallas de caja ⛔ le duplican el pedido a TN. */
let cachePedidos = null
export const olvidarPedidosWeb = () => { cachePedidos = null }

export async function leerPedidosWeb(sobre, ahora, store = STORE) {
  if (cachePedidos && cachePedidos.store === store && ahora - cachePedidos.en < 60_000) return cachePedidos.datos
  // Los tres EN PARALELO: de a uno tardaba ~4 s en frío y el aviso del renglón llegaba después del
  // escaneo (visto en prod, 4-oct). Son 6 consultas a TN contra un cupo de 40; si corta, lo dice `noLeidas`.
  const respuestas = await Promise.all(TRAMOS_PEDIDOS.map(async ([a, b]) => {
    const qs = new URLSearchParams({ ordenes: '1', modo: 'lista', store, from: diaArgentino(ahora - b * DIA_MS), to: diaArgentino(ahora - a * DIA_MS), limite: '200' })
    const r = await fetch(`${AUDIT}?${qs}`, { headers: { 'x-monitor-auth': sobre } })
    const d = await r.json().catch(() => null)
    if (!r.ok || !d || !d.ok) throw new Error(`Tienda Nube no contestó los pedidos (${(d && d.error) || r.status}).`)
    return d
  }))
  const porNumero = new Map()
  let noLeidas = 0
  for (const d of respuestas) {
    const lista = Array.isArray(d.ordenes) ? d.ordenes : []
    for (const o of lista) porNumero.set(o.number, o)
    noLeidas += ordenesSinLeer(d, lista.length)
  }
  // El corte de la tienda (`erp_corte`): desde ahí la funda baja del libro al PREPARAR, ⛔ al pagar (Bruno 16-nov).
  // Stunned tiene su Tienda Nube pero vive en la base de Zattia (`docs/lineas.md`): el corte se lee de ahí, con su línea.
  const cortes = await cortesDeCaja(store === 'stunned' ? 'zattia' : store)
  const pedidos = pedidosSinArmar([...porNumero.values()], ahora, { corte: cortes[store] ?? null })
  const datos = { pedidos, porSku: indicePorSku(pedidos), noLeidas, leidoEn: new Date(ahora).toISOString() }
  cachePedidos = { en: ahora, store, datos }
  return datos
}

// Los cobros de GN del turno (W3b): el filtro de fechas de `GET /ventas` es por el día de la VENTA,
// ⛔ del cobro, y el pedido web se paga al retirar: 16 de 22 cobros en efectivo de pedidos web se
// cargaron OTRO día que la venta, hasta 5 después (medido el 4-oct sobre 60 días) ⇒ 10 días atrás.
// 🔴 19-oct: ⛔ alcanzaba. El pedido web #7170 (venta del 5-oct) se cobró en efectivo el 16-oct, 11 días
// después: quedó afuera del esperado y el cierre de la tarde dio SOBRA $24.976 (con él, −$116). Hay
// pedidos de retiro sin pagar desde el 1-oct ⇒ 45 días: 1 página de Efectivo y 3 de Feria, ~4,5 s (medido 19-oct).
const DIAS_COBROS_GN = 45
/** 60 s por instancia y por turno: la pantalla del turno ⛔ le gasta el cupo a GN. El cierre lee fresco. */
let cacheCobrosGN = null
/** Lo mismo para las anuladas en GN (A12): una lectura de `ventas/obtener` por día del turno. */
let cacheAnuladas = null
export const olvidarCobrosGN = () => { cacheCobrosGN = null; cacheAnuladas = null; cacheCuentas.clear() }

/**
 * Una lectura de GN para el turno. 🔴 GN corta a **2 consultas por segundo, COMPARTIDAS con la casa** (el
 * POS, los syncs): un 429 con `retry-after: 1` (medido el 13-oct) ⛔ es «GN no contestó». Con un solo
 * intento, el cierre frenaba en las dos cajas con GN contestando bien. Se espera lo que dice (1 a 5 s) y
 * se reintenta, hasta 4 veces: ⛔ más, que el techo de la función es 30 s.
 */
async function gnLeerTurno(url, tok) {
  for (let intento = 1; ; intento++) {
    const r = await gnFetch(url, { headers: cabeceras(tok) }, 1)
    if (r.status !== 429 || intento >= 4) return r
    await dormir(Math.min(Math.max(Number(r.headers?.get?.('retry-after')) || 1, 1), 5) * 1000)
  }
}

async function leerJson(r) {
  const t = await r.text()
  try { return JSON.parse(t) } catch { return t.slice(0, 300) }
}

/** PostgREST contesta 42P01 / PGRST205 cuando la tabla ⛔ existe (falta `sql/migrate-caja-gift-card.sql`). */
const faltaGift = (e) => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /caja_gift.*(does not exist|schema cache)|Could not find the table/i.test(e.message || ''))
const FALTA_GIFT = 'Falta correr sql/migrate-caja-gift-card.sql en la base de la marca.'

export default async function handler(req, res) {
  const perfil = await exigirUsuario(req, res)
  if (!perfil) return

  const store = String(req.query.store || (req.body && req.body.store) || STORE).toLowerCase()
  const marca = marcaDeCaja(store)
  if (!marca) return res.status(400).json({ error: 'La Caja es de Zattia y BDI.' })
  // 🔴 `puedeVerAlguna` y ⛔ `puedeVer` pelado: es el gate del servidor (ver lib/permisos.core.js).
  if (!puedeVerAlguna(perfil, store, ['caja'])) return res.status(403).json({ error: 'No tenés acceso a la Caja.' })

  const cfg = cfgDeMarca(store)
  if (!cfg.url || !cfg.key) return res.status(500).json({ error: `Faltan credenciales de Supabase de ${marca.nombre}.` })
  const sb = createClient(cfg.url, cfg.key)
  const { ventas: token, lectura: tokenLectura } = tokensGN(marca)
  const accion = String(req.query.action || (req.body && req.body.action) || '')
  // El puesto (29-oct): el local o el EVENTO, cada uno con su turno (lib/caja/puesto.core.js). Sin nada = el local.
  const puesto = puestoDe(req.query.deposito ?? (req.body && req.body.deposito), store)
  if (!puesto) return res.status(400).json({ error: 'Puesto de caja inválido.' })

  /**
   * La configuración del cobro. La primera vez se siembra con lo que muestra el POS de GN DE ESA MARCA
   * (`marca.reglasIniciales`: las cuentas de Zattia ⛔ existen en el GN de BDI).
   */
  async function leerConfig() {
    const { data, error } = await sb.from('caja_config').select('reglas, politica_cambio, actualizado_en').eq('store', store).maybeSingle()
    if (error) throw new Error(error.message)
    if (data) return data
    const fila = { store, reglas: marca.reglasIniciales, politica_cambio: null, actualizado_por: perfil.name || null }
    const ins = await sb.from('caja_config').upsert(fila, { onConflict: 'store', ignoreDuplicates: true })
    if (ins.error) throw new Error(ins.error.message)
    return { reglas: marca.reglasIniciales, politica_cambio: null, actualizado_en: null }
  }

  /**
   * Robustez (auditoría, 11-oct): `promos` y `bajadas` reescribían `reglas` ENTERO y dos admins a la vez
   * se pisaban. Ahora se escribe sólo si la fila ⛔ cambió desde que se leyó (`actualizado_en`), y si
   * cambió se vuelve a leer y a aplicar el cambio (que toca sólo SU clave). Con `version` (la de la
   * lista que editó la pantalla, `versionDe`), si ESA lista cambió ⇒ `{ conflicto }`: la pantalla recarga.
   * @param {(reglas: any) => any} mutar @param {{ clave: string, version: unknown } | null} lista
   */
  async function guardarReglas(mutar, lista) {
    for (let i = 0; i < 4; i++) {
      const fila = await leerConfig()
      if (lista && lista.version != null && versionDe(fila.reglas, lista.clave) !== String(lista.version)) return { conflicto: true }
      const nuevas = mutar(fila.reglas)
      let q = sb.from('caja_config').update({ reglas: nuevas, actualizado_por: perfil.name || null, actualizado_en: new Date().toISOString() }).eq('store', store)
      q = fila.actualizado_en == null ? q.is('actualizado_en', null) : q.eq('actualizado_en', fila.actualizado_en)
      const up = await q.select('reglas').maybeSingle()
      if (up.error) throw new Error(up.error.message)
      if (up.data) return { reglas: up.data.reglas }
    }
    return { conflicto: true }
  }

  /** Las reglas con las que se cobra HOY: viven en `api/_caja-reglas.js` (las usa también el cambio de `erp › Caja`). */
  const reglasDeHoy = (reglas) => reglasDeHoyDe(sb, store, reglas)

  /** Las campañas de Liquidación, para que un admin elija cuáles son de feria. */
  async function campaniasLiq() {
    const { data, error } = await sb.from('liquidaciones').select('id, nombre, estado').eq('store', store).order('created_at', { ascending: false }).limit(30)
    if (error) return []
    return (data || []).map((c) => ({ id: c.id, nombre: c.nombre, estado: c.estado }))
  }

  /**
   * ¿Hay HOY una promo bancaria de crédito con descuento en el mostrador? (A6) La lee el servidor de la
   * Agenda —la MISMA de la banda de promos del POS—, ⛔ la manda la pantalla. La Agenda vive en la base
   * de BDI (ver `cfgMaestra` en api/_agenda.js).
   */
  async function promoCreditoHoy() {
    const url = process.env.SUPABASE_URL || 'https://srqzzffmiiescffabtlc.supabase.co'
    const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY
    const { data, error } = await createClient(url, key).from('agenda_promos')
      .select('banco, medio, beneficio, regla, desde, hasta, canales, marcas, activa').eq('activa', true)
    if (error) throw new Error('No se pudo leer la Agenda para ver la promo de crédito de hoy. Reintentar.')
    return promosDeCreditoEnMostrador(data || [], fechaLocal(new Date()), store).length > 0
  }

  /**
   * Las cuentas para CONFIGURAR las formas de pago: las de GN. 🔑 Con TODAS las líneas de esta Caja en el ERP (`erp_corte`), si GN ⛔
   * contesta (token revocado, GN apagado) valen las que ya están en las reglas; antes del corte, el error de siempre.
   */
  async function cuentasParaConfigurar() {
    try {
      return await cuentasGN()
    } catch (e) {
      const cortes = await cortesDeCaja(store).catch(() => null)
      if (!cortes || !todoEnErp(cortes, store, new Date())) throw e
      return cuentasDeReglas((await leerConfig()).reglas)
    }
  }

  /** Las cuentas de GN (id y nombre), cacheadas por instancia. Lanza si GN ⛔ contesta. */
  async function cuentasGN() {
    if (cacheCuentas.has(store)) return cacheCuentas.get(store)
    const resp = await gnFetch(`${GN_BASE}/ventas/referencias`, { headers: cabeceras(token) }, 1)
    if (!resp.ok) throw new Error(`Gestión Nube contestó ${resp.status} al pedir las cuentas.`)
    const d = await leerJson(resp)
    // 🔴 Lista blanca: `cuentas` trae el SALDO de cada cuenta (`balance`), que ⛔ va al navegador.
    const lista = (d && Array.isArray(d.cuentas) ? d.cuentas : []).map(c => ({ id: Number(c.id), nombre: String(c.name || '') }))
    cacheCuentas.set(store, lista)
    return lista
  }

  /**
   * El turno abierto de la marca EN ESTE PUESTO, o null. Uno solo por puesto: lo asegura el índice único parcial
   * `(store, deposito)`. Sin `sql/migrate-caja-turno-deposito.sql` ⛔ hay columna ⇒ el local lee como antes y el evento ⛔ existe.
   */
  async function turnoAbierto() {
    const r = await sb.from('caja_turno').select(`${COLS_TURNO}, deposito`).eq('store', store).eq('deposito', puesto).is('cerrado_en', null).maybeSingle()
    if (!r.error) return r.data
    if (!faltaColumnaDeposito(r.error)) throw new Error(r.error.message)
    if (puesto !== 'local') return null
    const { data, error } = await sb.from('caja_turno').select(COLS_TURNO).eq('store', store).is('cerrado_en', null).maybeSingle()
    if (error) throw new Error(error.message)
    return data
  }

  /**
   * El ARQUEO (sql/migrate-caja-arqueo.sql, 30-oct): el número del cierre (el código del sobre) y la foto del sobre, en
   * una lectura APARTE de `COLS_TURNO` a propósito: sin la migración la Caja cierra igual que siempre y esto devuelve las
   * filas como venían con `disponible: false` (la pantalla lo dice). Cualquier otro error, sí se tira.
   * @param {Array<Record<string, any>>} filas
   */
  async function conArqueo(filas) {
    const ids = filas.map((f) => f && f.id).filter(Boolean)
    if (!ids.length) return { filas, disponible: true }
    const { data, error } = await sb.from('caja_turno').select('id, numero, arqueo').in('id', ids)
    if (error) {
      if (faltaColumnaArqueo(error)) return { filas, disponible: false }
      throw new Error(error.message)
    }
    const de = new Map((data || []).map((r) => [r.id, r]))
    return { filas: filas.map((f) => (f && de.has(f.id) ? { ...f, numero: de.get(f.id).numero, arqueo: de.get(f.id).arqueo } : f)), disponible: true }
  }
  /** Un turno con su número, para el ticket del cierre. ⛔ Frena: el cierre ya está guardado; sin número, el ticket sale sin código. */
  async function conNumero(t) {
    try { return (await conArqueo([t])).filas[0] } catch (e) { console.warn(`[caja] cierre sin número de arqueo: ${e.message}`); return t }
  }

  /**
   * El depósito del ERP de donde sale una venta: el de su TURNO (el evento descuenta del Evento). Sin turno o sin la
   * columna (⛔ puede haber turnos del evento) = el local. Otro error LANZA: callarlo descontaría del local lo del evento.
   */
  async function depositoDeVenta(v) {
    let turnoId = v && v.turno_id
    if (!turnoId && v && v.id) {
      // La fila del envío puede venir sin `turno_id` (depende de qué columnas se leyeron): se busca, ⛔ se supone el local.
      const r = await sb.from('caja_venta').select('turno_id').eq('id', v.id).maybeSingle()
      if (r.error) throw new Error(r.error.message)
      turnoId = r.data && r.data.turno_id
    }
    if (!turnoId) return 'local'
    const { data, error } = await sb.from('caja_turno').select('deposito').eq('id', turnoId).maybeSingle()
    if (error) { if (faltaColumnaDeposito(error)) return 'local'; throw new Error(error.message) }
    return (data && data.deposito) || 'local'
  }

  /**
   * El efectivo cobrado en GN dentro del turno que ⛔ es venta presencial (W3b). `null` si GN ⛔ contesta:
   * el turno se muestra igual y dice que faltan.
   */
  async function cobrosGNDelTurno(turno, reglas, fresco, cortes) {
    if (turno.deposito === 'evento') return []   // el evento cobra sólo Stunned, en el ERP: ⛔ hay GN que mirar
    // 🔑 Todas las líneas de esta Caja ya estaban en el ERP al abrirla (`erp_corte`): GN ⛔ tiene ventas de este local, y
    // el día que se apague leerlo frenaría el cierre. Sin saber los cortes (`null`), GN como siempre.
    if (cortes && todoEnErp(cortes, store, new Date(turno.abierto_en))) return []
    const ahora = Date.now()
    if (!fresco && cacheCobrosGN && cacheCobrosGN.turno === turno.id && ahora - cacheCobrosGN.en < 60_000) return cacheCobrosGN.datos
    const cuentas = Object.entries(reglas.cuentas || {}).filter(([, r]) => r && r.efectivo).map(([id]) => Number(id))
    const tok = tokenLectura || token
    try {
      const ventas = []
      for (const cuenta of cuentas) {
        for (let pag = 1; pag <= 5; pag++) {
          const qs = new URLSearchParams({
            account_id: String(cuenta), include_payments: '1', per_page: '200', page: String(pag),
            dateFrom: diaArgentino(Date.parse(turno.abierto_en) - DIAS_COBROS_GN * DIA_MS), dateTo: diaArgentino(ahora),
          })
          const r = await gnLeerTurno(`${GN_BASE}/ventas?${qs}`, tok)
          if (!r.ok) throw new Error(`GN ${r.status}`)
          const d = await leerJson(r)
          ventas.push(...(d && Array.isArray(d.data) ? d.data : []))
          if (!(d && d.meta && d.meta.has_more_pages)) break
          // Auditoría (11-oct): cortaba en 5 páginas CALLADO. Leído a medias es ⛔ leído: el cierre frena.
          if (pag === 5) throw new Error('más de 5 páginas de cobros')
        }
      }
      // Las de la Caja entre las que cobraron en el turno (cualquier turno: una reintentada lleva la hora del
      // reintento). Por NÚMERO de GN y ⛔ por ventana de fechas: 45 días de la Caja pasan las 1.000 filas
      // que PostgREST corta callado.
      const hasta = turno.cerrado_en || new Date(ahora).toISOString()
      const candidatas = [...new Set(cobrosDeGN({ ventas, desde: turno.abierto_en, hasta, cuentas, deCaja: [] }).map((c) => c.venta).filter((n) => n != null))]
      let deCaja = []
      if (candidatas.length) {
        const propias = await sb.from('caja_venta').select('gn_sale_id').in('gn_number', candidatas).not('gn_sale_id', 'is', null)
        if (propias.error) throw new Error(propias.error.message)
        deCaja = (propias.data || []).map((v) => Number(v.gn_sale_id))
      }
      const datos = cobrosDeGN({ ventas, desde: turno.abierto_en, hasta, cuentas, deCaja })
      cacheCobrosGN = { turno: turno.id, en: ahora, datos }
      return datos
    } catch {
      return null
    }
  }

  /**
   * El efectivo de los pedidos web que se cobraron en el turno y nacen en el ERP, ⛔ en GN (Stunned desde el 29-oct): los de
   * cada línea de esta Caja que ya cortó (`erp_corte`: BDI 15/16-nov, Zattia 23-nov). Ninguna ⇒ `[]`. `null` si la base o
   * los cortes ⛔ contestan: ⛔ suman y el cierre frena, como con GN. Las ventas del ERP viven en la base de la marca, la misma
   * de `caja_venta`.
   */
  async function cobrosERPDelTurno(turno, cortes) {
    // Los pedidos de TN cobrados van al cierre del LOCAL, ⛔ al del evento.
    if (turno.deposito === 'evento') return []
    if (!cortes) return null
    const lineas = lineasErpDeStore(cortes, store)
    if (!lineas.length) return []
    const hasta = turno.cerrado_en || new Date().toISOString()
    const { data, error } = await sb.from('venta')
      .select('id, numero, estado, origen, tipo, prueba, ocurrida_en, detalle')
      // Los pedidos de TN y los CAMBIOS de la Caja (7-dic: su efectivo está en el cajón y ⛔ tienen `caja_venta`).
      .in('marca', lineas).or('origen.eq.tn,and(origen.eq.caja,tipo.eq.cambio)').eq('estado', 'confirmada').eq('prueba', false)
      .gte('ocurrida_en', turno.abierto_en).lt('ocurrida_en', hasta).limit(500)
    if (error) return null
    // La DIFERENCIA de un «Cambiar producto» cobrada (o devuelta) en efectivo está en el cajón del día en que se cobró, ⛔ el de la
    // venta (Bruno 14-dic: si retira, la paga al retirar).
    const deDif = await diferenciasDelTurno(lineas, turno.abierto_en, hasta)
    if (!deDif) return null
    if (!(data || []).length) return deDif
    const aparte = await sb.from('venta_diferencia').select('venta_pago_id').in('que', ['cobro', 'devolucion']).in('venta_id', data.map((v) => v.id))
    if (aparte.error && !sinTabla(aparte.error)) return null
    const deLaDiferencia = new Set((aparte.data || []).map((x) => x.venta_pago_id))
    // 🔴 El pago como VALE HOY (`venta_pago_vigente`, ⛔ `venta_pago`): «Corregir medio» ⛔ edita el pago, agrega una corrección.
    // Eligió «Efectivo» en TN y pagó con tarjeta ⇒ corregido, ⛔ suma al cajón.
    const pagos = await sb.from('venta_pago_vigente').select('id, venta_id, monto, cuenta_cobro_id').in('venta_id', data.map((v) => v.id))
    if (pagos.error) return null
    pagos.data = (pagos.data || []).filter((p) => !deLaDiferencia.has(p.id))
    const ids = [...new Set((pagos.data || []).map((p) => p.cuenta_cobro_id))]
    const cuentas = ids.length ? await sb.from('cuenta_cobro').select('id, medio').in('id', ids) : { data: [] }
    if (cuentas.error) return null
    const medio = new Map((cuentas.data || []).map((c) => [c.id, c.medio]))
    const ventas = data.map((v) => ({ ...v, venta_pago: (pagos.data || []).filter((p) => p.venta_id === v.id).map((p) => ({ monto: p.monto, cuenta: { medio: medio.get(p.cuenta_cobro_id) ?? null } })) }))
    return [...cobrosDeERP({ ventas, desde: turno.abierto_en, hasta }), ...deDif]
  }
  /** La tabla de las diferencias todavía ⛔ está (antes de la migración del motor). */
  const sinTabla = (e) => e.code === '42P01' || e.code === 'PGRST205'
  /** Las diferencias cobradas o devueltas EN EFECTIVO en el turno. `null` si la base ⛔ contesta (el cierre frena). */
  async function diferenciasDelTurno(lineas, desde, hasta) {
    const d = await sb.from('venta_diferencia').select('venta_pago_id, en, detalle, venta:venta_id(numero, detalle)').in('marca', lineas).in('que', ['cobro', 'devolucion']).eq('prueba', false)
      .gte('en', desde).lt('en', hasta).limit(500)
    if (d.error) return sinTabla(d.error) ? [] : null
    if (!(d.data || []).length) return []
    const p = await sb.from('venta_pago_vigente').select('id, monto, cuenta_cobro_id').in('id', d.data.map((x) => x.venta_pago_id))
    if (p.error) return null
    const c = await sb.from('cuenta_cobro').select('id, medio').in('id', [...new Set(p.data.map((x) => x.cuenta_cobro_id))])
    if (c.error) return null
    return diferenciasEnEfectivo({ diferencias: d.data, pagos: p.data, cuentas: c.data })
  }

  /**
   * La línea de cada renglón del ticket, del PRODUCTO del espejo (`productos`: SKU y, en Zattia, el proveedor de respaldo) y
   * el SKU de la variante (`lineaDelRenglon`). En BDI todo es BDI: ⛔ se consulta. TIRA si la base ⛔ contesta.
   */
  async function lineasDelTicket(renglones) {
    if (store !== 'zattia') return renglones.map((r) => lineaDelRenglon(store, r, null))
    const ids = [...new Set(renglones.map((r) => Number(r.product_id)).filter(Number.isInteger))]
    const { data, error } = ids.length ? await sb.from('productos').select('id, sku, proveedor').in('id', ids) : { data: [], error: null }
    if (error) throw new Error(error.message)
    const porId = new Map((data || []).map((p) => [Number(p.id), p]))
    return renglones.map((r) => lineaDelRenglon(store, r, porId.get(Number(r.product_id))))
  }

  /** El nombre y el SKU de cada renglón según el inventario (la misma tabla del buscador de la Caja), en el orden de `renglones`. */
  async function productosDelTicket(renglones) {
    const ids = [...new Set(renglones.map((r) => Number(r.product_id)).filter(Number.isInteger))]
    const { data, error } = await sb.from('inventario').select('product_id, size_id, product_name, sku').in('product_id', ids).limit(1000)
    if (error) throw new Error('No se pudo leer el inventario: la venta NO se guardó. Probá de nuevo en un momento.')
    return renglones.map((r) => {
      const p = (data || []).find((x) => Number(x.product_id) === Number(r.product_id) && Number(x.size_id) === Number(r.size_id)) || (data || []).find((x) => Number(x.product_id) === Number(r.product_id))
      if (!p) throw new Error(`No se encontró el producto ${r.product_id} en el inventario.`)
      return { nombre: p.product_name || null, sku: p.sku || null }
    })
  }

  /**
   * El conteo de billetes que mandó la pantalla, con el total RECALCULADO acá. `null` si ⛔ vino;
   * `{ error }` si una cantidad está mal o, con `monto`, si el total ⛔ es ese monto (el fondo o el contado).
   */
  async function conteoContra(conteo, monto, que) {
    if (conteo == null) return null
    const billetes = billetesDe((await leerConfig()).reglas)
    let limpio, total
    try {
      limpio = limpiarConteo(conteo, billetes)
      total = totalDeConteo(limpio, billetes)
    } catch (e) {
      return { error: e.message }
    }
    if (monto != null && total !== monto) return { error: `Los billetes suman ${pesos(total)} y ${que} dice ${pesos(monto)}.` }
    return { billetes: limpio, total, en: new Date().toISOString(), por: perfil.name || null }
  }

  /**
   * Las ventas del turno que GN ya ⛔ tiene (A12): una anulada a mano en GN desaparece de `ventas/obtener`.
   * Se leen ENTEROS los días de las ventas `en_gn` del turno; ⛔ se pudo ⇒ `null` (el cierre frena).
   */
  async function anuladasDelTurno(turno, ventas, fresco) {
    const ahora = Date.now()
    if (!fresco && cacheAnuladas && cacheAnuladas.turno === turno.id && ahora - cacheAnuladas.en < 60_000) return cacheAnuladas.datos
    const enGN = ventas.filter((v) => v.estado === 'en_gn' && Number(v.gn_sale_id) > 0)
    const dias = [...new Set(enGN.map((v) => fechaLocal(new Date(v.creada_en))))]
    const tok = tokenLectura || token
    try {
      const ids = []
      for (const dia of dias) {
        for (let pag = 1; ; pag++) {
          if (pag > 5) throw new Error('más de 5 páginas de ventas en un día')
          const r = await gnLeerTurno(`${GN_BASE}/ventas/obtener?from=${dia}&to=${dia}&per_page=200&page=${pag}`, tok)
          if (!r.ok) throw new Error(`GN ${r.status}`)
          const d = await leerJson(r)
          if (!d || !Array.isArray(d.data)) throw new Error('GN contestó otra cosa')
          ids.push(...d.data.map((x) => Number(x && x.id)))
          if (!(d.meta && d.meta.has_more_pages)) break
        }
      }
      const datos = anuladasEnGN({ ventas: enGN, idsGN: ids })
      cacheAnuladas = { turno: turno.id, en: ahora, datos }
      return datos
    } catch {
      return null
    }
  }

  /** El turno con lo que cobró, por cuenta, y sus movimientos. Los nombres de las cuentas, los de GN si contesta. */
  async function conResumen(turno, fresco = false) {
    const [ventas, movs, { reglas }] = await Promise.all([
      sb.from('caja_venta').select('id, estado, renglones, pagos, total, creada_en, gn_sale_id, gn_number, erp_numero, a_mano, anulada').eq('turno_id', turno.id).limit(2000),
      sb.from('caja_turno_mov').select(COLS_MOV).eq('turno_id', turno.id).order('creado_en', { ascending: true }),
      leerConfig(),
    ])
    if (ventas.error) throw new Error(ventas.error.message)
    if (movs.error) throw new Error(movs.error.message)
    const nombres = {}
    try {
      for (const c of await cuentasGN()) if (c.nombre) nombres[c.id] = c.nombre
    } catch { /* caen los nombres de las reglas */ }
    // De a una, ⛔ en paralelo: las dos juntas ya pasaban las 2 consultas por segundo de GN.
    const cortes = await cortesDeCaja(store).catch((e) => { console.error('[caja] erp_corte:', e && e.message); return null })
    const cobrosGN = await cobrosGNDelTurno(turno, reglas, fresco, cortes)
    const anuladasGN = await anuladasDelTurno(turno, ventas.data || [], fresco)
    const cobrosERP = await cobrosERPDelTurno(turno, cortes)
    const resumen = resumenTurno({ turno, ventas: ventas.data || [], movs: movs.data || [], reglas, nombres, cobrosGN, cobrosERP, anuladasGN })
    // 🔑 Todas las líneas de esta Caja ya estaban en el ERP al abrirla (BDI desde su corte): GN ⛔ cuenta nada y la pantalla
    // ⛔ lo nombra. Sin saber los cortes (`null`), como siempre.
    resumen.soloErp = !!cortes && todoEnErp(cortes, store, new Date(turno.abierto_en))
    // `salidas` sigue siendo el nombre de la lista (la pantalla la lee así): son TODOS los movimientos.
    return { ...turno, resumen, salidas: movs.data || [] }
  }

  // El ticket por mail (F4): sin `MAILER_URL` o `MAILER_TICKET_KEY` la venta sale igual, sin mail.
  const mailer = { url: process.env.MAILER_URL, key: process.env.MAILER_TICKET_KEY, fetch }
  // 🔑 Opción (a) (Bruno, 14-oct): la que llega a GN se anota TAMBIÉN en el motor (`prueba`). ⛔ Frena: falla ⇒ log y el repaso.
  /**
   * 🎁 Las gift cards de estas ventas, para el ticket: los últimos 4, qué pasó (`cargada` / `usada`), el monto, el saldo que quedó y hasta
   * cuándo vale. ⛔ El código entero. Si ⛔ se puede leer, la venta sale igual sin ese bloque.
   */
  async function conGift(ventas) {
    const con = ventas.filter((v) => v && ((v.renglones || []).some((r) => r && r.gift) || (v.pagos || []).some((p) => Number(p.cuenta) === CUENTA_GIFT)))
    if (!con.length) return ventas
    const m = await sb.from('caja_gift_mov').select('codigo, tipo, monto, saldo_despues, venta_id').in('venta_id', con.map((v) => String(v.id)))
    const t = m.error ? m : await sb.from('caja_gift_card').select('codigo, vence_en').in('codigo', [...new Set((m.data || []).map((x) => x.codigo))])
    if (t.error) { console.error('[caja] gift cards del ticket:', t.error.message); return ventas }
    const vence = new Map((t.data || []).map((x) => [x.codigo, x.vence_en]))
    const de = (id) => (m.data || []).filter((x) => String(x.venta_id) === String(id) && ['activacion', 'recarga', 'canje'].includes(x.tipo))
      .map((x) => ({ fin: enmascarado(x.codigo), que: x.tipo === 'canje' ? 'usada' : 'cargada', monto: Math.abs(Number(x.monto)), saldo: Number(x.saldo_despues), vence: vence.get(x.codigo) ?? null }))
    return ventas.map((v) => (con.includes(v) ? { ...v, gift_tarjetas: de(v.id) } : v))
  }

  /** La tarjeta: qué es y qué saldo tiene. El control que vale es el de la base al guardar la venta. */
  async function responderGift(texto) {
    const codigo = normalizarCodigo(texto)
    if (!esCodigo(codigo)) return res.status(400).json({ error: 'El número de la gift card está mal leído: escaneala de nuevo.' })
    const { data, error } = await sb.from('caja_gift_card').select('codigo, estado, saldo, vence_en').eq('store', store).eq('codigo', codigo).maybeSingle()
    if (faltaGift(error)) return res.status(409).json({ error: 'Las gift cards todavía no están habilitadas.' })
    if (error) throw new Error(error.message)
    if (!data) return res.status(404).json({ error: 'Esa gift card no existe.' })
    const producto = await productoGift(store)
    if (producto.error) return res.status(409).json({ error: producto.error })
    return res.status(200).json({ gift: { fin: enmascarado(codigo), estado: estadoGift(data, fechaLocal(new Date())), saldo: Number(data.saldo) || 0, vence: data.vence_en }, producto })
  }

  const enviar = async (fila) => {
    const out = await mandar(fila)
    const limpia = out.venta ? sinPayload(out.venta) : out.venta
    const [venta] = await conGift([limpia]).catch(() => [limpia])
    return { ...out, venta }
  }
  const mandar = async (fila) => {
    // 🔑 Stunned (26-oct): su ticket va al ERP, ⛔ a GN. `destino` queda en la fila, así un reintento no lo manda a GN.
    if (fila.destino === 'erp') return enviarVentaErp(fila, { sb, mailer, enCola: waitUntil, registrar: async (v) => registrarEnErp(store, { ...v, deposito: await depositoDeVenta(v) }, { reglas: await leerConfig().then((c) => c.reglas, () => null) }) })
    // 🔑 El token de GN se exige acá, sólo a lo que VA a GN: lo del ERP ⛔ lo usa, y el día de revocarlo la Caja sigue cobrando.
    if (!token) throw new Error(FALTA_TOKEN_GN)
    const out = await enviarVenta(fila, { sb, gnFetch, base: GN_BASE, token, mailer })
    const aviso = avisoDelMotor(await anotarEnMotor(store, out.venta).catch((e) => ({ error: e.message })), 'al mandar')
    if (aviso) console.warn(aviso)
    return out
  }

  /**
   * El mail EN EL MOMENTO a Darío y Bruno («Comprobante verificado» y «Cambiar cuenta», Bruno 10-dic) por el Mailer (SES).
   * Devuelve lo que se anota en `confirmacion.mail`; el que ⛔ sale ⛔ frena la venta.
   */
  async function mandarAlerta(m) {
    const para = String(process.env.MAIL_CAJA_A || 'brunoarevalo@arebensrl.com,darioarevalo@arebensrl.com').split(',').map((x) => x.trim()).filter(Boolean)
    const r = await pedirAvisoInterno(mailer, { para, ...m })
    return r.ok ? { enviado_en: new Date().toISOString(), a: r.enviados } : { error: r.configurado ? r.motivo : 'Falta la conexión con Mailer' }
  }

  /**
   * Los pagos de MP que puede tomar una venta que espera la transferencia, y los que ya tomó otra. Se
   * leen los días desde el de la venta hasta hoy (A4: un pago después de medianoche ⛔ cruzaba nunca).
   * Tomados = el `mp_pago_id` de cada venta + los de `caja_venta_mp` (las que se completaron sumando
   * cobros, 12-oct). `null` = Pagos recibidos ⛔ tiene una cuenta de MP conectada.
   */
  async function pagosParaCruzar(venta) {
    const usos = await usosDe(sb, store)
    if (!usos.length) return null
    const desde = new Date(Date.parse(venta.creada_en) - 2 * 86400000).toISOString()
    const dias = diasDelCruce(Date.parse(venta.creada_en), Date.now())
    const [porDia, deDiferencias, unoSolo, sumados] = await Promise.all([
      Promise.all(dias.map((dia) => pagosDelDia(sb, usos, dia))),
      // Los que cobraron la diferencia de un «Cambiar producto», de las dos marcas (Bruno 14-dic, Tablero 2556).
      pagosDeDiferencias({ sb, store, desde }),
      sb.from('caja_venta').select('mp_pago_id').eq('store', store).not('mp_pago_id', 'is', null).gte('creada_en', desde),
      sb.from('caja_venta_mp').select('mp_pago_id').eq('store', store).gte('creado_en', desde),
    ])
    if (unoSolo.error) throw new Error(unoSolo.error.message)
    // Sin `sql/migrate-caja-cobros.sql` la tabla ⛔ está: el cruce de un pago sigue andando.
    if (sumados.error && sumados.error.code !== '42P01') throw new Error(sumados.error.message)
    const vistos = new Set()
    const pagos = porDia.flatMap((x) => x.pagos).filter((p) => !vistos.has(p.id) && vistos.add(p.id))
    const reclamados = [...(unoSolo.data || []), ...((sumados.data) || [])].map((r) => r.mp_pago_id).concat(deDiferencias)
    return { pagos, reclamados }
  }

  /**
   * Anota en la venta qué vio este intento de cruce (`mp_intentos`, Bruno 3-dic: la #32342 ⛔ se pudo explicar porque
   * Vercel guarda los logs ~1 h). Es una AYUDA: sin la columna (falta `sql/migrate-caja-transferencia-pin.sql`) o con
   * cualquier error, ⛔ frena el cruce.
   */
  async function anotarIntento(id, intento) {
    try {
      const r = await sb.from('caja_venta').select('mp_intentos').eq('id', id).eq('store', store).maybeSingle()
      if (r.error) { if (r.error.code !== '42703') console.warn('[caja] intentos:', r.error.message); return }
      const lista = sumarIntento(r.data && r.data.mp_intentos, intento)
      if (!lista) return
      const u = await sb.from('caja_venta').update({ mp_intentos: lista }).eq('id', id).eq('store', store)
      if (u.error) console.warn('[caja] intentos:', u.error.message)
    } catch (e) {
      console.warn('[caja] intentos:', e && e.message)
    }
  }

  try {
    if (req.method === 'GET') {
      if (accion === 'config') {
        // El logo del ticket va aparte y tolerante: sin la columna (falta `sql/migrate-caja-logo.sql`)
        // la Caja carga igual y el ticket sale con el nombre.
        const logo = await sb.from('caja_config').select('ticket_logo').eq('store', store).maybeSingle()
        const { actualizado_en: _v, ...leida } = await leerConfig()
        const conf = { ...leida, reglas: await reglasDeHoy(leida.reglas), ...(esAdmin(perfil) ? { campaniasLiq: await campaniasLiq() } : {}) }
        // `versiones`: las de las listas que la pantalla manda ENTERAS, para ⛔ pisar la de otro admin.
        const versiones = { promos: versionDe(conf.reglas, 'promos'), feriaProductos: versionDe(conf.reglas, 'feriaProductos') }
        // El precio LOCAL de Stunned cargado en el ERP (28-oct). Si ⛔ se puede leer, la Caja carga igual (cobra el de TN) y lo AVISA.
        const local = store === 'zattia' ? await preciosLocalStunned() : null
        if (local && !local.precios) console.error('[caja] precio local de Stunned:', local.error || 'sin conexión al motor')
        const stunnedLocal = store !== 'zattia' ? {} : local.precios ? { stunned_local: local.precios } : { stunned_local: null, stunned_local_error: local.error ? 'No se pudo leer el precio local de Stunned de Areben Gestión: se cobra el de Tienda Nube.' : 'Sin conexión a Areben Gestión: el precio local de Stunned es el de Tienda Nube.' }
        // 🔑 Las líneas de esta Caja que ya venden por el ERP (`erp_corte`): la pantalla frena el ticket mezclado y ofrece el
        // cambio. Sin poder leerlas, `null`: la Caja carga igual y el servidor decide al cobrar.
        const erpLineas = await cortesDeCaja(store).then((c) => lineasErpDeStore(c, store)).catch((e) => { console.error('[caja] erp_corte:', e && e.message); return null })
        // ¿Se ofrece la «Caja del evento»? Sólo con el depósito Evento PRENDIDO en el ERP. Si el ERP ⛔ contesta, ⛔ se ofrece.
        const ev = erpLineas && erpLineas.includes('stunned') ? await eventoActivo(store).catch(() => ({ activo: false })) : { activo: false }
        // 🩱 Las bikinis (Bruno 21/22-nov): cada una con sus partes y lo que vale cada parte. Si ⛔ se pueden leer, la Caja carga igual
        // y una parte escaneada ⛔ se cobra (la pantalla lo dice): ⛔ se vende suelta.
        const kits = await conjuntosDeCaja(store).catch((e) => ({ error: e && e.message }))
        if (!kits.conjuntos) console.error('[caja] conjuntos:', kits.error || 'sin conexión al motor')
        const conjuntos = kits.conjuntos ? { conjuntos: kits.conjuntos } : { conjuntos: null, conjuntos_error: 'No se pudieron leer las bikinis de Areben Gestión: recargá la Caja antes de cobrar una.' }
        return res.status(200).json({ ...conf, versiones, ...conjuntos, evento_activo: ev.activo === true, ...logosDeFila(logo.error ? null : logo.data && logo.data.ticket_logo), ...stunnedLocal, erp_lineas: erpLineas, stunned_erp: !!erpLineas && erpLineas.includes('stunned'), stunned_prueba: !(erpLineas && erpLineas.includes('stunned')), marca: { store, nombre: marca.nombre, tienda: marca.tienda, ...(marca.tiendaStunned ? { tiendaStunned: marca.tiendaStunned } : {}) } })
      }

      if (accion === 'logo-tn') {
        // V4 (Bruno, 12-oct): el logo por defecto es el de la Tienda Nube de la marca. La tienda pública lo
        // trae en su HTML (`"logo": "https://acdn-us.mitiendanube.com/…png"`, verificado el 12-oct en las dos);
        // la CDN contesta con CORS abierto ⇒ la pantalla lo achica y lo pasa a PNG como uno subido a mano.
        if (!esAdmin(perfil)) return res.status(403).json({ error: 'Sólo un admin cambia el logo del ticket.' })
        // `de=stunned` (29-oct): el de la Tienda Nube de Stunned, sólo en la Caja de Zattia (Stunned es una línea de Zattia).
        const tienda = req.query.de === 'stunned' ? marca.tiendaStunned || null : marca.tienda
        if (!tienda) return res.status(404).json({ error: `${req.query.de === 'stunned' ? 'Stunned' : marca.nombre} no tiene Tienda Nube propia acá: el logo se sube a mano.` })
        const r = await fetch(`https://${tienda}/`, { signal: AbortSignal.timeout(10_000) }).catch(() => null)
        const html = r && r.ok ? await r.text() : ''
        const url = logoDeTienda(html)
        if (!url) return res.status(502).json({ error: `No se encontró el logo en ${tienda}.` })
        return res.status(200).json({ url })
      }

      if (accion === 'referencias') {
        let lista
        try {
          lista = await cuentasParaConfigurar()
        } catch (e) {
          return res.status(502).json({ error: e.message })
        }
        const reglas = await reglasDeHoy((await leerConfig()).reglas)
        const cuentas = lista.map(c => {
          let regla = null
          try { regla = reglaDeCuenta(c.id, reglas) } catch { /* sin regla o con recargo: la Caja ⛔ la cobra */ }
          return { ...c, regla }
        })
        return res.status(200).json({ cuentas })
      }

      if (accion === 'producto') {
        const codigo = String(req.query.codigo || '').trim()
        const pid = Number(req.query.product_id), sid = Number(req.query.size_id)
        let variantes
        if (pid > 0 && sid > 0) {
          // La elegida de la lista: por la variante EXACTA. Re-escanear su barcode volvía a dar la lista
          // si el código lo comparten varias prendas.
          variantes = await variantesExactas(sb, marca, pid, sid)
          if (!variantes.length) return res.status(404).json({ error: 'Ese producto no está en el inventario.' })
        } else {
          if (!codigo) return res.status(400).json({ error: 'Falta el código.' })
          variantes = await variantesDelCodigo(sb, marca, codigo)
          let mas = 0
          const palabras = palabrasDeBusqueda(codigo)
          if (!variantes.length && palabras.length) ({ grupos: variantes, mas } = await variantesDelNombre(sb, marca, palabras))
          if (!variantes.length) return res.status(404).json({ error: palabras.length ? `Ningún producto se llama «${codigo}».` : `El código ${codigo} no está en el inventario.` })
          // Con la lista va el stock del LOCAL de anoche: alcanza para elegir; el vivo se lee al elegir.
          if (variantes.length > 1) return res.status(200).json({ candidatos: variantes.map(v => ({ ...v.variante, local: v.espejo.local })), mas })
        }
        const [{ variante, espejo }] = variantes
        let stock
        // 🔑 Una línea que ya está en el ERP (`erp_corte`): el stock es el del LIBRO, ⛔ el de GN (la venta del ERP ⛔ baja GN:
        // tras la #25 el POS decía «ÚLTIMA» con el local en 0, prueba del corte de Stunned 28-oct). Si el ERP ⛔ contesta, el
        // espejo (las filas de la línea cortada también salen del libro) y la pantalla lo dice.
        const lineaVar = lineaDe(store, variante.sku)
        let cortesStock
        try {
          cortesStock = await cortesDeCaja(store)
        } catch (e) {
          stock = { ...espejo, fuente: 'espejo', motivo: sinSecretos(`No se pudo saber si la marca ya vende por Areben Gestión (${e && e.message})`) }
          stock.atras = await estantesDe(sb, store, variante.sku)
          return res.status(200).json({ variante, stock })
        }
        if (lineaEnErp(cortesStock, lineaVar)) {
          const l = await stockDelLibro(store, lineaVar, variante.product_id, variante.size_id)
          // En la caja del EVENTO, «local» es lo que está en el evento y «para reponer», lo que quedó en el local y el depósito.
          stock = l.error ? { ...espejo, fuente: 'espejo', motivo: sinSecretos(l.error) }
            : puesto === 'evento' ? { local: l.evento, deposito: l.local + l.deposito, fuente: 'erp' }
            : { local: l.local, deposito: l.deposito, fuente: 'erp' }
          stock.atras = await estantesDe(sb, store, variante.sku)
          // El precio del ERP, por si la lista de la Caja todavía ⛔ tiene el producto (importado hoy; #cd9acd08). Lo usa sólo si le falta.
          const precioErp = await precioLocalDelErp(store, lineaVar, variante.product_id)
          if (precioErp) stock.precio = precioErp
          return res.status(200).json({ variante, stock })
        }
        try {
          // 🔴 Con el token de LECTURA de Zattia, ⛔ el de ventas: en producción `GN_TOKEN_VENTAS` caía
          // siempre al espejo (4-oct), y con éste `inventario/{id}` contesta 200 (es el de los Conteos).
          const resp = await gnFetch(`${GN_BASE}/inventario/${variante.product_id}`, { headers: cabeceras(tokenLectura || token) }, 1)
          if (!resp.ok) throw new Error(`Gestión Nube contestó ${resp.status}`)
          const filas = filasVivas(await leerJson(resp), [marca.local, marca.deposito]).filter(f => Number(f.size_id) === variante.size_id)
          const de = (s) => filas.filter(f => f.store_id === s).reduce((t, f) => t + Number(f.available_quantity || 0), 0)
          stock = { local: de(marca.local), deposito: de(marca.deposito), fuente: 'vivo' }
        } catch (e) {
          // GN cortó (el tope de 60/min es compartido): el stock de anoche, y la pantalla lo dice. El
          // motivo viaja: un catch callado escondió el 4-oct que el token ⛔ podía leer inventario.
          stock = { ...espejo, fuente: 'espejo', motivo: sinSecretos(e && e.message) }
        }
        stock.atras = await estantesDe(sb, store, variante.sku)
        return res.status(200).json({ variante, stock })
      }

      if (accion === 'stock-producto') {
        const pid = Number(req.query.product_id)
        if (!(pid > 0)) return res.status(400).json({ error: 'Falta el producto.' })
        const { data, error } = await sb.from('inventario').select('size_id, size_name, sku').eq('product_id', pid).limit(500)
        if (error) throw new Error(error.message)
        const talles = new Map()
        for (const f of data || []) if (!talles.has(Number(f.size_id))) talles.set(Number(f.size_id), f)
        if (!talles.size) return res.status(404).json({ error: 'Ese producto no está en el inventario.' })
        try {
          const cortes = await cortesDeCaja(store)
          const local = new Map()
          const delLibro = new Map()
          const deGn = []
          for (const [sizeId, f] of talles) {
            const linea = lineaDe(store, f.sku)
            if (lineaEnErp(cortes, linea)) delLibro.set(linea, [...(delLibro.get(linea) || []), sizeId])
            else deGn.push(sizeId)
          }
          for (const [linea, sizeIds] of delLibro) {
            const l = await stockDelProductoLibro(store, linea, pid, sizeIds)
            if (l.error) throw new Error(l.error)
            for (const sizeId of sizeIds) local.set(sizeId, puesto === 'evento' ? l.por[sizeId].evento : l.por[sizeId].local)
          }
          if (deGn.length) {
            const resp = await gnFetch(`${GN_BASE}/inventario/${pid}`, { headers: cabeceras(tokenLectura || token) }, 1)
            if (!resp.ok) throw new Error(`Gestión Nube contestó ${resp.status}`)
            const filas = filasVivas(await leerJson(resp), [marca.local]).filter(f => f.store_id === marca.local)
            for (const sizeId of deGn) local.set(sizeId, filas.filter(f => Number(f.size_id) === sizeId).reduce((t, f) => t + Number(f.available_quantity || 0), 0))
          }
          return res.status(200).json({ variantes: [...talles].map(([size_id, f]) => ({ size_id, size_name: f.size_name, local: local.get(size_id) })) })
        } catch (e) {
          return res.status(503).json({ error: sinSecretos(e && e.message) })
        }
      }

      if (accion === 'buscar') {
        const palabras = palabrasDeBusqueda(String(req.query.q || ''))
        const vacio = { conStock: [], sinStock: [], masCon: 0, masSin: 0 }
        if (!palabras.length) return res.status(200).json(vacio)
        // Por PRODUCTO (Bruno, 5-oct): la tarjeta es el producto y la variante se elige en el modal.
        const r = await variantesDelNombre(sb, marca, palabras, productosPorStock, (x) => x.conStock.length + x.sinStock.length > 0)
        return res.status(200).json(r || vacio)
      }

      if (accion === 'cuentas-mp') {
        // Dónde se detectan las transferencias (Bruno, 5-oct): la cuenta de MP en uso de Pagos
        // recibidos. Todos ven cuál es; la lista para cambiarla, sólo admin.
        const { cuentas } = await cuentasDe(sb, store)
        const enUso = cuentas.find((x) => x.enUso) || null
        return res.status(200).json({ enUso: enUso && { cuenta_id: enUso.cuenta_id, nombre: enUso.nombre }, ...(esAdmin(perfil) ? { cuentas: cuentas.map((x) => ({ cuenta_id: x.cuenta_id, nombre: x.nombre })) } : {}) })
      }

      if (accion === 'pendientes') {
        const { data, error } = await sb.from('caja_venta').select(COLUMNAS)
          .eq('store', store).in('estado', [...SIN_LLEGAR, 'esperando_pago']).order('creada_en', { ascending: true }).limit(100)
        if (error) throw new Error(error.message)
        return res.status(200).json({ ventas: data || [] })
      }
      if (accion === 'ventas') {
        // B1 (auditoría, 11-oct): las ventas del turno, para reimprimir. Sin `turno`, el abierto.
        let turnoId = String(req.query.turno || '')
        if (turnoId && !UUID.test(turnoId)) return res.status(400).json({ error: 'id de caja inválido.' })
        if (!turnoId) {
          const t = await turnoAbierto()
          if (!t) return res.status(200).json({ ventas: [] })
          turnoId = t.id
        }
        const { data, error } = await sb.from('caja_venta').select(COLUMNAS)
          .eq('store', store).eq('turno_id', turnoId).order('creada_en', { ascending: false }).limit(500)
        if (error) throw new Error(error.message)
        return res.status(200).json({ ventas: await conGift((data || []).map(sinPayload)) })
      }
      if (accion === 'canjes') {
        // El canje de bikinis en el POS (Bruno, 2-dic): los canjes de la marca que se pueden retirar, para el buscador de Publicidad.
        return res.status(200).json({ canjes: await canjesParaElPos(store) })
      }
      if (accion === 'publicidad') {
        // «Publicidad con saldo» (Bruno, 25-nov): las ventas con publicidad a las que les SOBRÓ algo, para que lo organice quien
        // acordó el monto (`conSaldo`, `lib/caja/publicidad.core.js`). Últimos DIAS_PUBLICIDAD días.
        const desde = new Date(Date.now() - DIAS_PUBLICIDAD * 86_400_000).toISOString()
        const { data, error } = await sb.from('caja_venta').select('id, estado, subtotal, total, a_mano, anulada, gn_number, erp_numero, usuario, creada_en')
          .eq('store', store).gte('creada_en', desde).not('a_mano->publicidad', 'is', null).order('creada_en', { ascending: false }).limit(500)
        if (error) throw new Error(error.message)
        return res.status(200).json({ ventas: conSaldo(data || []), dias: DIAS_PUBLICIDAD })
      }
      if (accion === 'pedidos-web') {
        try {
          return res.status(200).json(await leerPedidosWeb(req.headers && req.headers['x-monitor-auth'], Date.now(), store))
        } catch (e) {
          return res.status(502).json({ error: sinSecretos(e && e.message) })
        }
      }
      if (accion === 'turno') {
        const turno = await turnoAbierto()
        // `liviano=1` (13-oct, «abrir el POS demora»): sólo la fila, para que el POS se dibuje ya. El resumen
        // lee GN de a una consulta (1 a 10 s medidos) y el POS lo pide por detrás, con la lectura entera.
        if (req.query.liviano === '1') return res.status(200).json({ turno: turno || null, ultimos: [] })
        const ultimos = await sb.from('caja_turno').select(COLS_TURNO).eq('store', store).not('cerrado_en', 'is', null)
          .order('abierto_en', { ascending: false }).limit(10)
        if (ultimos.error) throw new Error(ultimos.error.message)
        // `fresco=1` (22-oct): la ventana de cierre relee GN sin el cache de 60 s —el POS leía el turno al cargar
        // y el cierre del martes 20 mostró «sobran $13.000» por un cobro web cargado después—.
        const conNumeros = await conArqueo(ultimos.data || []).catch(() => ({ filas: ultimos.data || [] }))
        return res.status(200).json({ turno: turno ? await conResumen(turno, req.query.fresco === '1') : null, ultimos: conNumeros.filas })
      }
      // ERP › Ventas › Cargar un gasto (30-oct): la caja chica. Cada uno ve SÓLO lo que cargó: el corte es acá (`delQueCarga`).
      if (accion === 'mis-gastos') {
        if (!puedeErp(perfil, store, 'cargar-gasto')) return res.status(403).json({ error: 'No tenés permiso para cargar gastos.' })
        const admin = esAdmin(perfil)
        const cuenta = usuarioDe(perfil)
        if (!admin && !cuenta) return res.status(200).json({ gastos: [] })
        const desde = new Date(Date.now() - DIAS_MIS_GASTOS * 864e5).toISOString()
        // Tanda 2 (30-oct): la caja chica Y la oficina, con su revisión. El admin ve además TODO lo PARA REVISAR, de cuando sea:
        // un gasto sin revisar ⛔ se cae de la bandeja porque pasó el mes.
        const deCaja = (ventana) => {
          let q = sb.from('caja_turno_mov').select(`${COLS_MOV}, ${COLS_REVISION}, categoria, caja_turno!inner(store)`).eq('caja_turno.store', store).not('categoria', 'is', null)
          q = ventana ? q.gte('creado_en', desde) : q.is('revision', null).is('anulado_en', null)
          return admin ? q.order('creado_en', { ascending: false }).limit(300) : q.eq('usuario_cuenta', cuenta).order('creado_en', { ascending: false }).limit(300)
        }
        const deOficina = (ventana) => {
          let q = sb.from('gasto_oficina').select(COLS_OFICINA).eq('store', store)
          q = ventana ? q.gte('creado_en', desde) : q.is('revision', null)
          return admin ? q.order('creado_en', { ascending: false }).limit(300) : q.eq('usuario_cuenta', cuenta).order('creado_en', { ascending: false }).limit(300)
        }
        const lecturas = await Promise.all([deCaja(true), deOficina(true), ...(admin ? [deCaja(false), deOficina(false)] : [])])
        const conError = lecturas.find((r) => r.error)
        if (conError && faltaColumnaGasto(conError.error)) return res.status(409).json({ error: FALTA_GASTO })
        if (conError && faltaRevision(conError.error)) return res.status(409).json({ error: FALTA_REVISION })
        if (conError) throw new Error(conError.error.message)
        const vistos = new Set()
        const caja = [lecturas[0], lecturas[2]].flatMap((r) => (r && r.data) || []).map(({ caja_turno: _t, ...g }) => ({ ...g, origen: 'caja', detalle: detalleDeMotivo(g.categoria, g.motivo) }))
        const oficina = [lecturas[1], lecturas[3]].flatMap((r) => (r && r.data) || []).map((g) => ({ ...g, origen: 'oficina' }))
        const gastos = delQueCarga([...caja, ...oficina], cuenta, admin)
          .filter((g) => !vistos.has(`${g.origen}:${g.id}`) && vistos.add(`${g.origen}:${g.id}`))
          .map((g) => ({ ...g, estado: estadoDeGasto(g), negocio: negocioPorDefecto(g.origen, store) }))
          .sort((a, b) => String(b.creado_en).localeCompare(String(a.creado_en)))
        return res.status(200).json({ gastos, dias: DIAS_MIS_GASTOS })
      }
      // ERP › Ventas › Cajas (20-oct, sólo lectura): los turnos ABIERTOS en el período, días argentinos `desde`..`hasta`.
      if (accion === 'turnos') {
        const dia = /^\d{4}-\d{2}-\d{2}$/
        const desde = String(req.query.desde || ''), hasta = String(req.query.hasta || '')
        if (!dia.test(desde) || !dia.test(hasta) || desde > hasta) return res.status(400).json({ error: 'Período inválido' })
        const { data, error } = await sb.from('caja_turno').select(COLS_TURNO).eq('store', store)
          .gte('abierto_en', `${desde}T00:00:00-03:00`).lte('abierto_en', `${hasta}T23:59:59.999-03:00`)
          .order('abierto_en', { ascending: false }).limit(500)
        if (error) throw new Error(error.message)
        const a = await conArqueo(data || [])
        return res.status(200).json({ turnos: a.filas, arqueo: a.disponible ? { disponible: true } : { disponible: false, error: FALTA_ARQUEO } })
      }
      // El ARQUEO (30-oct): el sobre por su código (`Z-0142` escaneado o tipeado) ⇒ la caja, con lo que tiene que traer.
      if (accion === 'arqueo') {
        const numero = leerCodigo(req.query.codigo, store)
        if (!numero) return res.status(400).json({ error: 'Ese código no es de un sobre de esta caja.' })
        const { data, error } = await sb.from('caja_turno').select(`${COLS_TURNO}, numero, arqueo`).eq('store', store).eq('numero', numero).maybeSingle()
        if (faltaColumnaArqueo(error)) return res.status(409).json({ error: FALTA_ARQUEO })
        if (error) throw new Error(error.message)
        if (!data) return res.status(404).json({ error: 'No hay ninguna caja con ese código.' })
        return res.status(200).json({ turno: data, sobre: sobreEsperado(data, billetesDe()), billetes: billetesDelSobre(data, billetesDe()) })
      }
      if (accion === 'gift') return responderGift(req.query.codigo)
      if (accion === 'saldo') {
        // 💳 El saldo a favor es del libro REAL de la marca (la Caja vende al ERP desde el corte): ⛔ el de prueba.
        if (store !== 'zattia') return res.status(400).json({ error: 'El saldo a favor en el cobro es de Zattia.' })
        const r = await saldoDeClienta({ marca: store, doc: req.query.doc, prueba: false })
        return res.status(r.status || 200).json(r.status ? { error: r.error === 'Documento inválido' ? 'El DNI va con 7 u 8 números.' : r.error } : r)
      }

      if (accion === 'gift-lotes' || accion === 'gift-lote') {
        if (!esAdmin(perfil)) return res.status(403).json({ error: 'Los lotes de gift cards los ve un admin.' })
        if (accion === 'gift-lotes') {
          const { data, error } = await sb.from('caja_gift_lote').select('id, cantidad, nota, creado_en, creado_por').eq('store', store).order('creado_en', { ascending: false }).limit(50)
          if (faltaGift(error)) return res.status(409).json({ error: FALTA_GIFT })
          if (error) throw new Error(error.message)
          return res.status(200).json({ lotes: data || [] })
        }
        const lote = Number(req.query.lote)
        if (!Number.isInteger(lote) || lote <= 0) return res.status(400).json({ error: 'Falta el lote.' })
        const { data, error } = await sb.from('caja_gift_card').select('codigo').eq('store', store).eq('lote_id', lote).order('creada_en', { ascending: true }).order('codigo', { ascending: true }).limit(MAX_LOTE)
        if (faltaGift(error)) return res.status(409).json({ error: FALTA_GIFT })
        if (error) throw new Error(error.message)
        if (!data || !data.length) return res.status(404).json({ error: 'Ese lote no tiene tarjetas.' })
        return res.status(200).json({ nombre: `gift-cards-${store}-lote-${lote}.csv`, csv: csvDeLote(data) })
      }
      return res.status(400).json({ error: 'action inválida (config, referencias, producto, buscar, cuentas-mp, pendientes, ventas, pedidos-web, turno, turnos, arqueo, gift-lotes, gift-lote)' })
    }

    if (req.method === 'POST') {
      const b = req.body || {}
      // 🧾 El ARQUEO DE CAJA (Bruno, 30-oct): el sobre de una caja CERRADA llegó bien o con diferencia. Sólo admin.
      // ⛔ Toca el cierre (contado, esperado, resumen): guarda aparte la foto del sobre. Ya arqueado ⇒ 409, salvo `corregir`.
      if (accion === 'arqueo') {
        if (!esAdmin(perfil)) return res.status(403).json({ error: 'El arqueo de caja lo hace un admin.' })
        const id = String(b.id || '')
        if (!UUID.test(id)) return res.status(400).json({ error: 'id de caja inválido.' })
        const { data: t, error } = await sb.from('caja_turno').select(`${COLS_TURNO}, numero, arqueo`).eq('id', id).eq('store', store).maybeSingle()
        if (faltaColumnaArqueo(error)) return res.status(409).json({ error: FALTA_ARQUEO })
        if (error) throw new Error(error.message)
        if (!t) return res.status(404).json({ error: 'Esa caja no existe.' })
        if (!t.cerrado_en) return res.status(409).json({ error: 'Esa caja todavía está abierta: el sobre sale al cerrarla.' })
        if (t.arqueo && b.corregir !== true) return res.status(409).json({ error: 'Ese sobre ya tiene su arqueo.', turno: t })
        // La revisión billete por billete (30-oct): lo esperado de cada billete lo rearma el SERVIDOR, ⛔ viaja de la pantalla.
        const r = armarArqueo({ esperado: sobreEsperado(t, billetesDe()), contado: b.contado, nota: b.nota,
          ...(b.verificados != null ? { verificados: b.verificados, esperados: billetesDelSobre(t, billetesDe()) } : {}) })
        if ('error' in r) return res.status(400).json({ error: r.error })
        const arqueo = { ...r.arqueo, por: perfil.name || null, por_usuario: usuarioDe(perfil), en: new Date().toISOString(), ...(t.arqueo ? { anterior: t.arqueo } : {}) }
        let q = sb.from('caja_turno').update({ arqueo }).eq('id', id).not('cerrado_en', 'is', null)
        q = t.arqueo ? q : q.is('arqueo', null)
        const up = await q.select(`${COLS_TURNO}, numero, arqueo`).maybeSingle()
        if (up.error) throw new Error(up.error.message)
        if (!up.data) return res.status(409).json({ error: 'Otro admin acaba de arquear ese sobre. Recargá la lista.' })
        return res.status(200).json({ turno: up.data })
      }
      // 🔄 RECALCULAR UN CIERRE (Bruno, 31-oct): una venta corregida después de cerrar (el medio de un pedido web, una
      // anulada en GN) ⇒ el esperado se rearma con lo de HOY. Sin `guardar` sólo muestra qué cambiaría; con `guardar`
      // lo escribe y anota lo anterior en `resumen.recalculos`. ⛔ Toca lo contado ni el sobre (`recalcularCierre`).
      if (accion === 'recalcular-cierre') {
        if (!esAdmin(perfil)) return res.status(403).json({ error: 'Recalcular un cierre lo hace un admin.' })
        const id = String(b.id || '')
        if (!UUID.test(id)) return res.status(400).json({ error: 'id de caja inválido.' })
        let r = await sb.from('caja_turno').select(`${COLS_TURNO}, deposito`).eq('id', id).eq('store', store).maybeSingle()
        if (r.error && faltaColumnaDeposito(r.error)) r = await sb.from('caja_turno').select(COLS_TURNO).eq('id', id).eq('store', store).maybeSingle()
        if (r.error) throw new Error(r.error.message)
        const t = r.data
        if (!t) return res.status(404).json({ error: 'Esa caja no existe.' })
        if (!t.cerrado_en || t.contado == null) return res.status(409).json({ error: 'Esa caja todavía está abierta: se recalcula al cerrarla.' })
        const con = await conResumen(t, true)
        // Con algo sin leer, el esperado nuevo saldría MAL: ⛔ se guarda a medias.
        if (con.resumen.cobrosGN === null || con.resumen.anuladasGN === null || con.resumen.cobrosERP === null) {
          return res.status(409).json({ error: 'Gestión Nube o Areben Gestión no contestaron: sin eso el cierre saldría mal. Reintentar en un minuto.' })
        }
        const rc = recalcularCierre({ turno: t, con, por: perfil.name || null, porUsuario: usuarioDe(perfil), en: new Date().toISOString() })
        const vista = { antes: rc.antes, despues: rc.despues, cambia: rc.cambia, efectivoAntes: (t.resumen && t.resumen.efectivo) || null, efectivoDespues: rc.foto.resumen.efectivo }
        if (b.guardar !== true) return res.status(200).json(vista)
        if (!rc.cambia) return res.status(409).json({ error: 'El cierre ya está al día: no hay nada que recalcular.', ...vista })
        // Si otro admin lo recalculó en el medio, ⛔ se pisa: se vuelve a mirar.
        const up = await sb.from('caja_turno').update(rc.foto).eq('id', id).eq('esperado', t.esperado).not('cerrado_en', 'is', null).select(COLS_TURNO).maybeSingle()
        if (up.error) throw new Error(up.error.message)
        if (!up.data) return res.status(409).json({ error: 'Otro admin acaba de cambiar ese cierre. Recargá la lista.' })
        return res.status(200).json({ ...vista, turno: await conNumero(up.data) })
      }
      if (accion === 'politica') {
        if (!esAdmin(perfil)) return res.status(403).json({ error: 'Sólo un admin cambia la política de cambio del ticket.' })
        const texto = String(b.texto ?? '').trim().slice(0, 1000) || null
        await leerConfig() // la fila tiene que existir: la siembra si ⛔ hay
        const { error } = await sb.from('caja_config').update({ politica_cambio: texto, actualizado_por: perfil.name || null, actualizado_en: new Date().toISOString() }).eq('store', store)
        if (error) throw new Error(error.message)
        return res.status(200).json({ politica_cambio: texto })
      }
      if (accion === 'usar-mp') {
        if (!esAdmin(perfil)) return res.status(403).json({ error: 'Sólo un admin cambia la cuenta de Mercado Pago.' })
        const idMp = Number(b.cuenta_id)
        const { cuentas, enUso } = await cuentasDe(sb, store)
        if (!cuentas.some((x) => x.cuenta_id === idMp)) return res.status(404).json({ error: 'Esa cuenta de Mercado Pago no está cargada (se carga en Pagos recibidos).' })
        if (enUso !== idMp) await ponerEnUso(sb, store, idMp, perfil)
        const x = cuentas.find((y) => y.cuenta_id === idMp)
        return res.status(200).json({ enUso: { cuenta_id: idMp, nombre: x.nombre } })
      }
      if (accion === 'logo') {
        if (!esAdmin(perfil)) return res.status(403).json({ error: 'Sólo un admin cambia el logo del ticket.' })
        // Bruno, 12-oct: el ticket lleva el logo de la MARCA de lo que se vende ⇒ uno por marca. El de Stunned
        // va adentro de la misma columna (`ticket_logo.stunned`): ⛔ una migración para un campo.
        // V4: el logo propio es el de la marca de la Caja (`store`); Stunned es una línea de Zattia.
        const marcaLogo = b.marca == null ? store : String(b.marca)
        if (![store, ...(store === 'zattia' ? ['stunned'] : [])].includes(marcaLogo)) return res.status(400).json({ error: 'Marca de logo inválida.' })
        let logo = null
        if (b.logo != null) {
          const src = String(b.logo.src || '')
          const ancho = Number(b.logo.ancho)
          const alto = Number(b.logo.alto)
          if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(src)) return res.status(400).json({ error: 'El logo tiene que ser un PNG o un JPG.' })
          if (src.length > 300_000) return res.status(400).json({ error: 'El logo pesa demasiado (más de 300 KB).' })
          if (!Number.isInteger(ancho) || !Number.isInteger(alto) || ancho <= 0 || alto <= 0 || ancho > 2000 || alto > 2000) return res.status(400).json({ error: 'Falta el tamaño del logo.' })
          logo = { src, ancho, alto }
        }
        await leerConfig() // la fila tiene que existir: la siembra si ⛔ hay
        const previa = await sb.from('caja_config').select('ticket_logo').eq('store', store).maybeSingle()
        if (previa.error && /ticket_logo/.test(previa.error.message || '')) return res.status(409).json({ error: `Falta correr sql/migrate-caja-logo.sql en la base de ${marca.nombre}.` })
        if (previa.error) throw new Error(previa.error.message)
        const actual = logosDeFila(previa.data && previa.data.ticket_logo)
        const propio = marcaLogo === store ? logo : actual.ticket_logo
        const stunned = marcaLogo === 'stunned' ? logo : actual.ticket_logo_stunned
        const fila = propio || stunned ? { ...(propio || {}), ...(stunned ? { stunned } : {}) } : null
        const { error } = await sb.from('caja_config').update({ ticket_logo: fila, actualizado_por: perfil.name || null, actualizado_en: new Date().toISOString() }).eq('store', store)
        if (error && /ticket_logo/.test(error.message || '')) return res.status(409).json({ error: `Falta correr sql/migrate-caja-logo.sql en la base de ${marca.nombre}.` })
        if (error) throw new Error(error.message)
        return res.status(200).json(logosDeFila(fila))
      }
      if (accion === 'gift') {
        // El número TIPEADO (el lector no la lee) pide el PIN de la encargada: escaneada es que la tarjeta está en la mano.
        const a = await autorizarPinDeVenta(store, b.encargada && b.encargada.persona, b.encargada && b.encargada.pin)
        if (a.error) return res.status(a.status).json({ error: a.error })
        return responderGift(b.codigo)
      }
      if (accion === 'gift-lote') {
        // 🏁 W6 (Bruno, 11-oct): la tarjeta es FÍSICA ⇒ los códigos nacen acá, INACTIVOS, y van a la imprenta.
        // 🔴 Al azar con `crypto.randomInt` (⛔ `Math.random`, ⛔ correlativos): un código adivinable es plata.
        if (!esAdmin(perfil)) return res.status(403).json({ error: 'Los lotes de gift cards los genera un admin.' })
        const cantidad = Number(b.cantidad)
        if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > MAX_LOTE) return res.status(400).json({ error: `La cantidad va de 1 a ${MAX_LOTE}.` })
        const nota = String(b.nota ?? '').trim().slice(0, 200) || null
        const lote = await sb.from('caja_gift_lote').insert({ store, cantidad, nota, creado_por: perfil.name || null }).select('id, cantidad, nota, creado_en, creado_por').single()
        if (faltaGift(lote.error)) return res.status(409).json({ error: FALTA_GIFT })
        if (lote.error) throw new Error(lote.error.message)
        // Todo el lote en UN insert (todo o nada). Si un código chocó con uno de otro lote (1 en 10^12), se
        // vuelve a sortear el lote entero.
        for (let i = 0; i < 3; i++) {
          const filas = generarCodigos(cantidad, randomInt).map((codigo) => ({ codigo, store, lote_id: lote.data.id }))
          const ins = await sb.from('caja_gift_card').insert(filas)
          if (!ins.error) return res.status(200).json({ lote: lote.data })
          if (ins.error.code !== '23505') {
            await sb.from('caja_gift_lote').delete().eq('id', lote.data.id)
            throw new Error(ins.error.message)
          }
        }
        await sb.from('caja_gift_lote').delete().eq('id', lote.data.id)
        return res.status(500).json({ error: 'No se pudo generar el lote: los códigos chocaron tres veces. Probá de nuevo.' })
      }
      if (accion === 'promos') {
        // 🔑 W5 (Bruno, 5-oct): las promos son configuración, como los productos de feria: van en
        // `reglas` (⛔ tabla propia: ⛔ SQL). La pantalla manda la lista ENTERA.
        if (!esAdmin(perfil)) return res.status(403).json({ error: 'Sólo un admin carga las promos.' })
        let promos
        try {
          promos = normalizarPromos(b.promos)
        } catch (e) {
          return res.status(400).json({ error: e.message })
        }
        const g = await guardarReglas((reglas) => ({ ...reglas, promos }), { clave: 'promos', version: b.version })
        if (g.conflicto) return res.status(409).json({ error: 'Otro admin cambió las promos recién. Recargá la Caja y volvé a cargar el cambio.', conflicto: true })
        return res.status(200).json({ reglas: await reglasDeHoy(g.reglas), versiones: { promos: versionDe(g.reglas, 'promos'), feriaProductos: versionDe(g.reglas, 'feriaProductos') } })
      }
      if (accion === 'formas-pago') {
        // 🔑 V4 (Bruno, 12-oct): las formas de pago son DATO DE LA TIENDA: cuenta de GN y % de cada una, las
        // cuotas, las cuentas de la oferta y si la transferencia se verifica en Mercado Pago. Se valida
        // contra las cuentas de GN de ESTA marca (`aplicarFormasDePago`) y se escribe con `guardarReglas`.
        if (!esAdmin(perfil)) return res.status(403).json({ error: 'Sólo un admin cambia las formas de pago.' })
        let lista
        try {
          lista = await cuentasParaConfigurar()
        } catch (e) {
          return res.status(502).json({ error: e.message })
        }
        try {
          aplicarFormasDePago((await leerConfig()).reglas, b.formas, lista)
        } catch (e) {
          return res.status(400).json({ error: e.message })
        }
        const g = await guardarReglas((actual) => {
          const { feria: _f, transferenciaA: _t, feriaIdsCampania: _x, feriaPrecios: _p, ...resto } = actual
          return aplicarFormasDePago(resto, b.formas, lista)
        }, null)
        if (g.conflicto) return res.status(409).json({ error: 'Otro admin cambió la configuración recién. Recargá la Caja y volvé a cargar el cambio.', conflicto: true })
        return res.status(200).json({ reglas: await reglasDeHoy(g.reglas), versiones: { promos: versionDe(g.reglas, 'promos'), feriaProductos: versionDe(g.reglas, 'feriaProductos') } })
      }
      if (accion === 'bajadas') {
        if (!esAdmin(perfil)) return res.status(403).json({ error: 'Sólo un admin cambia a dónde van las transferencias o los productos en oferta.' })
        const { reglas } = await leerConfig()
        if (!reglas.medios) return res.status(409).json({ error: 'La Caja todavía no tiene las formas de pago: falta correr sql/migrate-caja-medios.sql.' })
        // Lo que cambia, validado UNA vez; se aplica sobre la fila que esté al guardar (`guardarReglas`).
        const nuevas = {}
        // A qué cuenta de GN va la transferencia de UNA cuenta de Mercado Pago (Bruno, 11-oct): `{ mp, gn }`.
        // Qué campañas de Liquidación son feria (Bruno, 11-oct): la lista entera de ids.
        if (b.feriaCampanias != null) {
          if (!Array.isArray(b.feriaCampanias) || b.feriaCampanias.length > 20) return res.status(400).json({ error: 'La lista de campañas de oferta es inválida.' })
          nuevas.feriaCampanias = [...new Set(b.feriaCampanias.map((x) => String(x).slice(0, 80)).filter(Boolean))]
        }
        // Qué campañas mandan el precio del local (Bruno, 1-nov, Cyber Monday): la lista entera de ids.
        if (b.precioCampanias != null) {
          if (!Array.isArray(b.precioCampanias) || b.precioCampanias.length > 20) return res.status(400).json({ error: 'La lista de campañas que mandan el precio es inválida.' })
          nuevas.precioCampanias = [...new Set(b.precioCampanias.map((x) => String(x).slice(0, 80)).filter(Boolean))]
        }
        // Los precios cargados a mano para el local (Bruno, 1-nov, Cyber de BDI): el mapa entero, `{}` los saca.
        if (b.preciosFijos != null) {
          try {
            nuevas.preciosFijos = normalizarPreciosFijos(b.preciosFijos)
          } catch (e) {
            return res.status(400).json({ error: e.message })
          }
        }
        // Qué campañas pagan un % propio en efectivo y transferencia (Bruno, 1-nov, Cyber Monday): la lista entera.
        if (b.pctCampanias != null) {
          try {
            nuevas.pctCampanias = normalizarPctCampanias(b.pctCampanias)
          } catch (e) {
            return res.status(400).json({ error: e.message })
          }
        }
        // Un id mal escrito ⛔ da error en ningún otro lado: la Caja cobraría callada lo de siempre.
        const idsACheckear = [...(nuevas.pctCampanias || []).map((c) => c.campania), ...(nuevas.precioCampanias || [])]
        if (idsACheckear.length) {
          const { data, error } = await sb.from('liquidaciones').select('id').eq('store', store).in('id', idsACheckear)
          if (error) throw new Error(error.message)
          const falta = idsACheckear.find((x) => !(data || []).some((c) => c.id === x))
          if (falta) return res.status(404).json({ error: `La campaña ${falta} no existe en esta marca.` })
        }
        let parMp = null
        if (b.transferenciaPorMp != null) {
          const mp = Number(b.transferenciaPorMp.mp), gn = Number(b.transferenciaPorMp.gn)
          if (!reglas.medios.transferencia.opciones.includes(gn)) return res.status(400).json({ error: `La cuenta ${b.transferenciaPorMp.gn} no es de transferencias.` })
          const { cuentas } = await cuentasDe(sb, store)
          if (!cuentas.some((x) => x.cuenta_id === mp)) return res.status(404).json({ error: 'Esa cuenta de Mercado Pago no está cargada (se carga en Pagos recibidos).' })
          parMp = { mp, gn }
        }
        // Los productos de feria trabados: `[{ id, nombre }]`, la lista entera (la pantalla manda todo).
        if (b.feriaProductos != null) {
          if (!Array.isArray(b.feriaProductos) || b.feriaProductos.length > 2000) return res.status(400).json({ error: 'La lista de productos en oferta es inválida.' })
          const vistos = new Set()
          const lista = []
          for (const x of b.feriaProductos) {
            const idP = Number(x && x.id)
            if (!Number.isInteger(idP) || idP <= 0) return res.status(400).json({ error: 'Un producto en oferta sin id.' })
            if (vistos.has(idP)) continue
            vistos.add(idP)
            lista.push({ id: idP, nombre: String((x && x.nombre) || '').slice(0, 200) })
          }
          nuevas.feriaProductos = lista
        }
        // Cómo se cobra la oferta por forma de pago (Bruno, 12-oct): la configuración entera, validada.
        if (b.oferta != null) {
          try {
            nuevas.oferta = normalizarOferta(b.oferta)
            // V4: `final` / `recargo` piden la cuenta de oferta de ESA tienda (BDI ⛔ tiene).
            for (const md of ['efectivo', 'transferencia', 'debito', 'credito']) {
              if (nuevas.oferta[md] === 'final' || nuevas.oferta[md] === 'recargo') cuentaDeOferta(md, reglas)
            }
          } catch (e) {
            return res.status(400).json({ error: e.message })
          }
        }
        const deLista = b.feriaProductos != null ? { clave: 'feriaProductos', version: b.version } : null
        const g = await guardarReglas((actual) => {
          const { feria: _f, transferenciaA: _t, feriaIdsCampania: _x, feriaPrecios: _p, pctDePrendas: _pp, preciosDeCampania: _pc, ...resto } = actual
          return { ...resto, ...nuevas, ...(parMp ? { transferenciaPorMp: { ...(actual.transferenciaPorMp || {}), [String(parMp.mp)]: parMp.gn } } : {}) }
        }, deLista)
        if (g.conflicto) return res.status(409).json({ error: 'Otro admin cambió la configuración recién. Recargá la Caja y volvé a cargar el cambio.', conflicto: true })
        return res.status(200).json({ reglas: await reglasDeHoy(g.reglas), versiones: { promos: versionDe(g.reglas, 'promos'), feriaProductos: versionDe(g.reglas, 'feriaProductos') } })
      }
      if (accion === 'abrir-turno') {
        const fondo = Number(b.fondo)
        if (b.fondo === '' || b.fondo == null || !Number.isFinite(fondo) || fondo < 0) return res.status(400).json({ error: 'El fondo tiene que ser un monto (0 o más).' })
        const c = await conteoContra(b.conteo, fondo, 'el fondo')
        if (c && c.error) return res.status(400).json({ error: c.error })
        // `abierto_por_usuario`: el dato de la cuenta que ⛔ cambia (el mail del padrón): la fase C lo usa para el POS.
        const fila = { store, fondo, abierto_por: perfil.name || null, abierto_por_usuario: usuarioDe(perfil) }
        if (c) fila.conteos = { apertura: c }
        // La caja del EVENTO sólo con el depósito Evento PRENDIDO en el ERP (Configuración del ERP › Depósito Evento).
        if (puesto === 'evento') {
          const ev = await eventoActivo(store)
          if (ev.error) return res.status(409).json({ error: ev.error })
          if (!ev.activo) return res.status(409).json({ error: 'El depósito Evento está apagado: activalo en Areben Gestión antes de abrir la caja del evento.' })
          fila.deposito = 'evento'
        }
        const ins = await sb.from('caja_turno').insert(fila).select(COLS_TURNO).single()
        // El índice único: ya hay un turno abierto (otra pantalla lo abrió recién).
        if (ins.error && ins.error.code === '23505') return res.status(409).json({ error: puesto === 'evento' ? 'Ya hay una caja del evento abierta. Recargá la Caja.' : 'Ya hay una caja abierta. Recargá la Caja.' })
        if (ins.error) throw new Error(ins.error.message)
        return res.status(200).json({ turno: await conResumen(ins.data) })
      }
      // La OFICINA (Bruno 30-oct, tanda 2): un gasto que ⛔ sale de la caja. Queda PARA REVISAR; ⛔ toca el efectivo ni el cierre.
      if (accion === 'gasto-oficina') {
        if (!puedeErp(perfil, store, 'gasto-oficina')) return res.status(403).json({ error: 'Los gastos de la oficina los carga Administración.' })
        if (!categoriaDeOficinaValida(b.categoria)) return res.status(400).json({ error: 'Esa categoría de gasto no existe.' })
        const monto = Number(b.monto)
        if (!Number.isFinite(monto) || monto <= 0 || monto > MAX_MOVIMIENTO) return res.status(400).json({ error: 'El gasto tiene que ser un monto mayor a cero.' })
        const detalle = String(b.detalle ?? '').trim().slice(0, 200)
        if (!detalle) return res.status(400).json({ error: 'Falta el detalle: de qué es el gasto.' })
        const hoy = diaArgentino(Date.now())
        const fecha = b.fecha == null || b.fecha === '' ? hoy : String(b.fecha)
        if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(fecha))) return res.status(400).json({ error: 'La fecha del gasto no se entiende.' })
        if (fecha > hoy) return res.status(400).json({ error: 'La fecha del gasto no puede ser de un día que todavía no pasó.' })
        const ins = await sb.from('gasto_oficina').insert({ store, categoria: b.categoria, detalle, monto, fecha, usuario: perfil.name || null, usuario_cuenta: usuarioDe(perfil) }).select(COLS_OFICINA).single()
        if (ins.error && faltaRevision(ins.error)) return res.status(409).json({ error: FALTA_REVISION })
        if (ins.error) throw new Error(ins.error.message)
        return res.status(200).json({ gasto: { ...ins.data, origen: 'oficina', estado: 'revisar' } })
      }
      // LA REVISIÓN (Bruno 30-oct): Bruno o Darío (admin) aprueban o rechazan. Aprobar ⇒ el SERVIDOR lo escribe en el dashboard
      // (`lib/caja/gasto-puente.js`) y RECIÉN después queda aprobado acá: si el dashboard ⛔ contesta, sigue para revisar. El id de la
      // fila es el candado del dashboard ⇒ reintentar (o apretar dos veces) carga UN gasto.
      if (accion === 'revisar-gasto') {
        if (!esAdmin(perfil)) return res.status(403).json({ error: 'Los gastos los revisa un admin.' })
        const origen = b.origen === 'caja' || b.origen === 'oficina' ? b.origen : null
        const id = String(b.id || '')
        const decision = b.decision === 'aprobar' || b.decision === 'rechazar' ? b.decision : null
        if (!origen || !UUID.test(id) || !decision) return res.status(400).json({ error: 'Falta qué gasto y qué hacer con él.' })
        const tabla = origen === 'caja' ? 'caja_turno_mov' : 'gasto_oficina'
        const leida = origen === 'caja'
          ? await sb.from('caja_turno_mov').select(`${COLS_MOV}, ${COLS_REVISION}, categoria, caja_turno!inner(store)`).eq('id', id).eq('caja_turno.store', store).not('categoria', 'is', null).maybeSingle()
          : await sb.from('gasto_oficina').select(COLS_OFICINA).eq('id', id).eq('store', store).maybeSingle()
        if (leida.error && faltaRevision(leida.error)) return res.status(409).json({ error: FALTA_REVISION })
        if (leida.error) throw new Error(leida.error.message)
        const fila = leida.data
        if (!fila) return res.status(404).json({ error: 'Ese gasto no existe en esta marca.' })
        const estado = estadoDeGasto(fila)
        if (estado === 'aprobado') {
          if (decision === 'aprobar') return res.status(200).json({ gasto: { ...fila, origen, estado }, repetida: true })
          return res.status(409).json({ error: 'Ese gasto ya está en el dashboard: se corrige allá.' })
        }
        if (estado === 'anulado') return res.status(409).json({ error: 'Ese gasto se anuló en la caja: no hay nada que revisar.' })
        const quien = perfil.name || usuarioDe(perfil) || null
        const marcar = (cambios) => sb.from(tabla).update({ ...cambios, revisado_por: quien, revisado_en: new Date().toISOString() })
          .eq('id', id).or('revision.is.null,revision.eq.rechazado').select(origen === 'caja' ? `${COLS_MOV}, ${COLS_REVISION}, categoria` : COLS_OFICINA).maybeSingle()
        if (decision === 'rechazar') {
          const motivo = String(b.motivo ?? '').trim().slice(0, 200)
          if (!motivo) return res.status(400).json({ error: 'Falta por qué se rechaza.' })
          const up = await marcar({ revision: 'rechazado', revision_motivo: motivo })
          if (up.error) throw new Error(up.error.message)
          return res.status(200).json({ gasto: { ...(up.data || fila), origen, estado: 'rechazado' } })
        }
        const categoria = b.categoria == null || b.categoria === '' ? fila.categoria : String(b.categoria)
        const negocio = b.negocio == null || b.negocio === '' ? negocioPorDefecto(origen, store) : String(b.negocio)
        if (!NEGOCIOS_DASHBOARD.includes(negocio)) return res.status(400).json({ error: 'Esa marca no existe en el dashboard.' })
        const fecha = origen === 'caja' ? diaArgentino(Date.parse(fila.creado_en)) : String(fila.fecha).slice(0, 10)
        const armado = cuerpoParaDashboard({ origen, fila, categoria, negocio, fecha, aprobadoPor: quien })
        if (!armado.ok) return res.status(400).json({ error: armado.error })
        const enviado = await mandarGastoAlDashboard(armado.cuerpo)
        if (!enviado.ok) return res.status(enviado.status).json({ error: enviado.error })
        const up = await marcar({ revision: 'aprobado', revision_motivo: null, categoria, dashboard_gasto_id: enviado.gastoId })
        // El dashboard YA lo tiene: si acá ⛔ se pudo anotar, reintentar es seguro (contesta lo de la 1ª vez).
        if (up.error) return res.status(502).json({ error: `El gasto entró al dashboard pero acá no se pudo marcar aprobado (${up.error.message}). Volvé a aprobarlo: no se carga dos veces.` })
        return res.status(200).json({ gasto: { ...(up.data || fila), origen, estado: 'aprobado' } })
      }
      if (accion === 'salida') {
        // B4: `tipo: 'aporte'` es el efectivo que ENTRA (el cambio que trae alguien): suma al esperado.
        const tipo = b.tipo === 'aporte' ? 'aporte' : 'salida'
        // La CAJA CHICA (30-oct): una salida con `categoria` es un gasto ⇒ pide además `cargar-gasto` del ERP.
        const categoria = tipo === 'salida' && b.categoria != null && b.categoria !== '' ? b.categoria : null
        if (categoria !== null && !categoriaValida(categoria)) return res.status(400).json({ error: 'Esa categoría de gasto no existe.' })
        if (categoria !== null && !puedeErp(perfil, store, 'cargar-gasto')) return res.status(403).json({ error: 'No tenés permiso para cargar gastos.' })
        const nombre = categoria ? 'El gasto' : tipo === 'aporte' ? 'El ingreso' : 'La salida'
        const monto = Number(b.monto)
        const motivo = categoria ? (String(b.motivo ?? '').trim() ? motivoDeGasto(categoria, b.motivo) : '') : String(b.motivo ?? '').trim().slice(0, 200)
        if (!Number.isFinite(monto) || monto <= 0 || monto > MAX_MOVIMIENTO) return res.status(400).json({ error: `${nombre} tiene que ser un monto mayor a cero.` })
        if (!motivo) return res.status(400).json({ error: categoria ? 'Falta el detalle: de qué es el gasto.' : `Falta el motivo ${tipo === 'aporte' ? 'del ingreso' : 'de la salida'}.` })
        const turno = await turnoAbierto()
        if (!turno) return res.status(409).json({ error: 'No hay una caja abierta.' })
        // 🔑 A8 (Bruno, 11-oct): la cuenta que abrió el turno y los admins; ⛔ otra cuenta con permiso de Caja.
        if (!puedeMoverEfectivo(turno, perfil, esAdmin(perfil))) return res.status(403).json({ error: `La caja la abrió ${turno.abierto_por || 'otra cuenta'}: sólo esa cuenta o un admin cargan efectivo que sale o entra.` })
        const ins = await sb.from('caja_turno_mov').insert({ turno_id: turno.id, tipo, monto, motivo, usuario: perfil.name || null, usuario_cuenta: usuarioDe(perfil), ...(categoria ? { categoria } : {}) })
        if (ins.error && faltaColumnaGasto(ins.error)) return res.status(409).json({ error: FALTA_GASTO })
        if (ins.error && turnoCerrado(ins.error)) return res.status(409).json({ error: 'La caja se cerró recién. Recargá la Caja.' })
        if (ins.error) throw new Error(ins.error.message)
        return res.status(200).json({ turno: await conResumen(turno) })
      }
      if (accion === 'anular-mov') {
        // B4: ⛔ se borra: la fila queda tachada con quién, cuándo y por qué. Sólo en el turno ABIERTO: el
        // cerrado ya tiene su foto.
        const id = String(b.id || '')
        const motivo = String(b.motivo ?? '').trim().slice(0, 200)
        if (!id) return res.status(400).json({ error: 'Falta el movimiento.' })
        if (!motivo) return res.status(400).json({ error: 'Falta por qué se anula.' })
        const turno = await turnoAbierto()
        if (!turno) return res.status(409).json({ error: 'No hay una caja abierta: la cerrada ya tiene su foto.' })
        const mov = await sb.from('caja_turno_mov').select('id, turno_id, tipo, usuario, usuario_cuenta, anulado_en').eq('id', id).eq('turno_id', turno.id).maybeSingle()
        if (mov.error) throw new Error(mov.error.message)
        if (!mov.data) return res.status(404).json({ error: 'Ese movimiento no es de la caja abierta.' })
        if (!puedeAnularMov(mov.data, turno, perfil, esAdmin(perfil))) return res.status(403).json({ error: 'Lo anula quien lo cargó (si abrió la caja) o un admin.' })
        // Tanda 2: un gasto de caja chica ya APROBADO está en el dashboard ⇒ anularlo acá dejaría el gasto allá y el efectivo acá.
        const rev = await sb.from('caja_turno_mov').select('revision').eq('id', id).maybeSingle()
        if (!rev.error && rev.data && rev.data.revision === 'aprobado') return res.status(409).json({ error: 'Ese gasto ya se aprobó y está en el dashboard: anularlo pide sacarlo de allá primero.' })
        if (!mov.data.anulado_en) {
          const up = await sb.from('caja_turno_mov').update({ anulado_en: new Date().toISOString(), anulado_por: perfil.name || null, anulado_motivo: motivo })
            .eq('id', id).is('anulado_en', null).select('id').maybeSingle()
          if (up.error) throw new Error(up.error.message)
        }
        return res.status(200).json({ turno: await conResumen(turno) })
      }
      // El conteo INTERMEDIO (fase B): cuántos billetes hay ahora contra lo que tiene que haber. ⛔ Cierra
      // nada ni mueve plata: queda en `conteos.intermedios` para que se vea desde cualquier pantalla.
      if (accion === 'contar') {
        const id = String(b.id || '')
        if (!UUID.test(id)) return res.status(400).json({ error: 'id de caja inválido.' })
        if (b.conteo == null) return res.status(400).json({ error: 'Falta el conteo de billetes.' })
        const c = await conteoContra(b.conteo, null, '')
        if (c.error) return res.status(400).json({ error: c.error })
        const turno = await turnoAbierto()
        if (!turno || turno.id !== id) return res.status(409).json({ error: 'Esa caja ya está cerrada. Recargá la Caja.' })
        if (!puedeUsarPOS(turno, perfil)) return res.status(403).json({ error: `La caja la abrió ${turno.abierto_por || 'otra cuenta'}: sólo esa cuenta puede contar los billetes de la caja.` })
        // Fresco, como el cierre: el conteo se compara con lo que tiene que haber AHORA.
        const con = await conResumen(turno, true)
        const esperado = con.resumen.efectivo.esperado
        const previos = (turno.conteos && Array.isArray(turno.conteos.intermedios)) ? turno.conteos.intermedios : []
        const conteos = { ...(turno.conteos || {}), intermedios: [...previos, { ...c, esperado, diferencia: diferencia(c.total, esperado) }].slice(-MAX_INTERMEDIOS) }
        const up = await sb.from('caja_turno').update({ conteos }).eq('id', id).is('cerrado_en', null).select(COLS_TURNO).maybeSingle()
        if (up.error) throw new Error(up.error.message)
        if (!up.data) return res.status(409).json({ error: 'Esa caja ya está cerrada. Recargá la Caja.' })
        return res.status(200).json({ turno: { ...con, conteos } })
      }
      if (accion === 'cerrar-turno') {
        const id = String(b.id || '')
        if (!UUID.test(id)) return res.status(400).json({ error: 'id de caja inválido.' })
        const contado = Number(b.contado)
        if (b.contado === '' || b.contado == null || !Number.isFinite(contado) || contado < 0) return res.status(400).json({ error: 'Falta el efectivo contado.' })
        const c = await conteoContra(b.conteo, contado, 'el efectivo contado')
        if (c && c.error) return res.status(400).json({ error: c.error })
        const nota = String(b.nota ?? '').trim().slice(0, 500) || null
        const turno = await turnoAbierto()
        if (!turno || turno.id !== id) return res.status(409).json({ error: 'Esa caja ya está cerrada. Recargá la Caja.' })
        // Fresco: un cobro cargado en GN hace un minuto tiene que entrar en la foto del cierre.
        const corteGN = new Date()
        const con = await conResumen(turno, true)
        // 🔴 Auditoría A3 (11-oct): sin los cobros de GN el esperado queda CORTO y el cierre dice que
        // sobra plata, y ⛔ se reabre. Se frena; cerrar igual es una decisión explícita y con nota. Lo mismo
        // si ⛔ se pudo mirar qué ventas se anularon en GN (A12): el esperado podría quedar LARGO.
        // Lo mismo sin los pedidos web de Stunned cobrados en el ERP (29-oct): el esperado queda CORTO. Misma salida con nota,
        // ⛔ un freno sin salida: una lectura rota del ERP ⛔ puede dejar la caja sin cerrar.
        if (con.resumen.cobrosERP === null && b.sinCobrosGN !== true) return res.status(409).json({ error: 'No se pudieron leer los pedidos web cobrados en efectivo (Areben Gestión): sin eso el esperado puede quedar corto. Reintentar en un minuto.', sinCobrosGN: true })
        if (con.resumen.cobrosGN === null || con.resumen.anuladasGN === null || con.resumen.cobrosERP === null) {
          if (b.sinCobrosGN !== true) return res.status(409).json({ error: 'Gestión Nube no contestó (los cobros web en efectivo o las ventas anuladas): sin eso el esperado puede quedar mal. Reintentar en un minuto.', sinCobrosGN: true })
          if (!nota) return res.status(400).json({ error: 'Para cerrar sin lo de Gestión Nube hace falta una nota.' })
        }
        // 🔑 La foto del cierre queda guardada: si después se toca una venta, el cierre ⛔ cambia.
        // (Si se corrige una venta DESPUÉS, un admin lo recalcula: `recalcular-cierre`, con lo anterior anotado.)
        const foto = (x) => fotoDelCierre({ con: x, contado, conteos: c ? turno.conteos : null, conteoCierre: c })
        const up = await sb.from('caja_turno')
          .update({ cerrado_en: new Date().toISOString(), cerrado_por: perfil.name || null, contado, nota, ...foto(con) })
          .eq('id', id).is('cerrado_en', null).select(COLS_TURNO).maybeSingle()
        if (up.error) throw new Error(up.error.message)
        if (!up.data) return res.status(409).json({ error: 'Esa caja ya está cerrada. Recargá la Caja.' })
        // 🔴 A7 (11-oct): una venta (o una salida) que se guardó mientras se cerraba quedaba en el turno y
        // ⛔ en su foto. Ya cerrado, ⛔ entra nada más (el trigger de sql/migrate-caja-auditoria.sql): se
        // relee y, si cambió, la foto se rehace con lo que de verdad quedó adentro.
        const despues = await conResumen(up.data)
        // Las anuladas en GN quedan anotadas en la venta (`anulada_en_gn`, para el libro de stock). ⛔ Frena el cierre.
        try {
          const r = await anotarAnuladasDelCierre(sb, (despues.resumen.anuladasGN || []).map((v) => v.id), corteGN)
          if (r.frenado) console.warn(`[caja] ${r.frenado}`)
          if (r.sinColumna) console.warn('[caja] anuladas en GN sin anotar: falta sql/migrate-caja-anulada-en-gn.sql en esta base')
        } catch (e) {
          console.warn(`[caja] anuladas en GN sin anotar: ${e.message}`)
        }
        // 🧾 El aviso al celular de los admins con cómo fue el turno (Bruno, 30-oct), de la foto que QUEDÓ.
        // ⛔ Frena el cierre: la caja ya está cerrada.
        const avisarCierre = async (t) => {
          try {
            const { avisar } = await import('./_push.js') // recién acá: ⛔ carga web-push en cada cobro
            const r = await avisar(quienesSeEnteranDelCierre(), { ...avisoDeCierre(t, marca.nombre, { sinGN: b.sinCobrosGN === true }), tag: `cierre-${id}` })
            if (r.falta || !r.enviados) console.warn(`[caja] cierre sin avisar: ${r.falta || `${r.telefonos} teléfonos, ${r.fallas} fallas`}`)
          } catch (e) {
            console.warn(`[caja] cierre sin avisar: ${e.message}`)
          }
        }
        if (JSON.stringify(despues.resumen) === JSON.stringify(con.resumen) && JSON.stringify(despues.salidas) === JSON.stringify(con.salidas)) {
          await avisarCierre(up.data)
          return res.status(200).json({ turno: await conNumero(up.data) })
        }
        const fix = await sb.from('caja_turno').update(foto(despues)).eq('id', id).select(COLS_TURNO).maybeSingle()
        if (fix.error) throw new Error(fix.error.message)
        await avisarCierre(fix.data || up.data)
        return res.status(200).json({ turno: await conNumero(fix.data || up.data), cambioAlCerrar: true })
      }

      if (accion === 'confirmar') {
        const id = String(b.id || '')
        if (!UUID.test(id)) return res.status(400).json({ error: 'id inválido: lo genera la pantalla (uuid).' })
        const email = b.email == null || b.email === '' ? null : String(b.email).trim().toLowerCase()
        if (email && !MAIL.test(email)) return res.status(400).json({ error: 'El mail no es válido.' })

        // Idempotente: si la venta ya se guardó (doble click, reintento de la pantalla) se manda la
        // guardada y ⛔ se rearma.
        const previa = await sb.from('caja_venta').select(COLUMNAS_ENVIO).eq('id', id).maybeSingle()
        if (previa.error) throw new Error(previa.error.message)
        if (previa.data) {
          // 🔴 Auditoría A1 (11-oct): con el MISMO id pero OTRO pedido (la respuesta se perdió y la cajera
          // agregó una prenda) ⛔ es un reintento: devolver la vieja dejaba la prenda nueva sin cobrar.
          const guardada = previa.data.payload && previa.data.payload.gift
          const firma = (xs) => JSON.stringify((xs || []).map((x) => `${normalizarCodigo(x.codigo)}:${Number(x.monto)}`).sort())
          const mismasGift = firma(guardada && guardada.canjes) === firma(b.giftPagos) && firma(guardada && guardada.ventas) === firma((Array.isArray(b.items) ? b.items : []).filter((it) => it && it.gift).map((it) => ({ codigo: it.gift, monto: it.precio })))
          const firmaSaldo = (s) => (s && s.doc ? `${String(s.doc).replace(/\D/g, '')}:${Number(s.monto)}` : '')
          const mismoSaldo = firmaSaldo(previa.data.payload && previa.data.payload.saldo) === firmaSaldo(b.saldoPago)
          if (!mismasGift || !mismoSaldo || !mismaVenta({ ...previa.data, pagos: previa.data.pagos.filter((p) => Number(p.cuenta) !== CUENTA_GIFT && Number(p.cuenta) !== CUENTA_SALDO) }, b)) {
            const v = previa.data
            const cual = v.gn_number ? `#${v.gn_number}` : `provisoria ${String(v.id).slice(0, 8).toUpperCase()}`
            return res.status(409).json({ error: `Con este número ya se cobró la venta ${cual} por ${pesos(v.total)}, con otro pedido. Si el pedido de ahora es otro, cobralo como venta nueva.`, yaCobrada: true, venta: sinPayload(v) })
          }
          if (!SIN_LLEGAR.includes(previa.data.estado)) return res.status(200).json({ venta: sinPayload(previa.data) })
          const out = await enviar(previa.data)
          return res.status(200).json(out)
        }

        const turno = await turnoAbierto()
        if (!turno) return res.status(409).json({ error: 'No hay una caja abierta: abrí la caja para cobrar.', sinTurno: true })
        // 🔑 Fase C (Bruno, 5-oct): cobra sólo la cuenta que abrió la caja. Cerrarla queda abierto a todos.
        if (!puedeUsarPOS(turno, perfil)) return res.status(403).json({ error: `La caja la abrió ${turno.abierto_por || 'otra cuenta'}: sólo esa cuenta puede cobrar.`, otraCuenta: true })
        const reglas = await reglasDeHoy((await leerConfig()).reglas)
        let filas, c, payload, espera, conPromo, descuentoVenta, publicidad, publicidadCubre = false
        // 🎁 La venta en $0 (Bruno 21-dic, `lib/caja/cero.core.js`): sin forma de pago, con el PIN de la encargada y motivo.
        let enCero = null
        const pideCero = leerCero(b.cero)
        if (pideCero && 'error' in pideCero) return res.status(400).json({ error: pideCero.error })
        // El canje de fundas de BDI (Bruno, 22-dic, `lib/caja/canje-fundas.core.js`): el canje leído, cómo queda el pedido y lo que autoriza la encargada.
        let deFundas = null, autorizaPub = null, pidePinPub = false
        let gift = null, saldoUso = null
        try {
          gift = leerGift({ items: b.items, usadas: b.giftPagos, conDescuento: b.descuentoVenta != null || b.publicidad != null })
          if (gift && gift.canjes.length && b.publicidad != null) throw new Error('Con publicidad no se usa una gift card.')
          // 💳 El saldo a favor por DNI (Bruno 18-dic): se mira ACÁ (la cajera lo vio hace un rato) y lo vuelve a exigir el motor al registrar.
          saldoUso = leerSaldo({ items: b.items, saldo: b.saldoPago })
          if (saldoUso && b.publicidad != null) throw new Error('Con publicidad no se usa saldo a favor.')
          if (saldoUso) {
            if (store !== 'zattia') throw new Error('El saldo a favor en el cobro es de Zattia.')
            const s = await saldoDeClienta({ marca: store, doc: saldoUso.doc, prueba: false })
            if (s.status) return res.status(s.status === 400 ? 400 : 503).json({ error: `${s.error}. La venta NO se guardó.` })
            if (!s.cliente) throw new Error(`Ninguna clienta con el DNI ${saldoUso.doc}.`)
            if (s.saldo + 0.004 < saldoUso.monto) return res.status(409).json({ error: `A favor ${pesos(s.saldo)}: sacalo y volvé a buscarlo.` })
            saldoUso = { ...saldoUso, nombre: s.cliente.nombre }
          }
          if (gift && gift.ventas.length) {
            const g = await productoGift(store)
            if (g.error) return res.status(503).json({ error: `${g.error} La venta NO se guardó.` })
            if (b.items.some((it) => it && it.gift && (Number(it.product_id) !== g.product_id || Number(it.size_id) !== g.size_id))) throw new Error('Recargá la Caja: cambió el producto «Gift card».')
          }
          // 🔑 «Publicidad» (Bruno, 25-nov, `lib/caja/publicidad.core.js`): la persona y lo que tiene a favor, descontado del total. Reemplaza
          // al descuento a mano a la venta y a la promo de compra.
          publicidad = limpiarPublicidad(b.publicidad)
          if (publicidad && b.descuentoVenta != null) throw new Error('Con publicidad no va un descuento a mano a la venta: lo a favor ya es el descuento.')
          // 🔑 Con un canje (Bruno, 2-dic): la persona y lo acordado salen de Canjes; ⛔ de la pantalla.
          if (publicidad && publicidad.canjeId) {
            const k = await canjeParaCobrar(store, publicidad.canjeId, ...(MARCAS_CANJE_FUNDAS.includes(store) ? [id] : []))
            if (k.error) throw new Error(k.error)
            if (k.fundas != null) deFundas = { canje: k.canje }
            publicidad = { ...publicidad, persona: k.persona, ...(k.fundas != null ? { fundas: k.fundas } : { bikinis: k.bikinis }) }
          }
          // 🔑 W5: las promos se aplican ACÁ también, con las de la base y la fecha argentina: la
          // pantalla manda los renglones con el descuento A MANO nada más. Las categorías de TN las
          // manda la pantalla (el servidor ⛔ tiene el catálogo de TN): mentirlas da, a lo sumo, una
          // promo — lo mismo que ya puede hacer la cajera con un descuento a mano.
          const crudos = (Array.isArray(b.items) ? b.items : []).map((it) => ({
            ...it,
            categorias: Array.isArray(it && it.categorias) ? it.categorias.slice(0, 30).map((x) => String(x).slice(0, 80)) : [],
          }))
          // 🩱 Cada bikini entera y a su precio (`exigirConjuntos`). Sin poder leer las bikinis, una venta que trae una ⛔ se cobra; una
          // sin ninguna sigue (una parte sin marcar ⛔ tiene precio en la pantalla: ⛔ llega acá por la Caja).
          const kits = await conjuntosDeCaja(store).catch((e) => ({ error: e && e.message }))
          if (kits.conjuntos) exigirConjuntos(crudos, kits.conjuntos)
          else if (crudos.some((it) => marcaDeConjunto(it))) {
            console.error('[caja] conjuntos al cobrar:', kits.error || 'sin conexión al motor')
            return res.status(503).json({ error: 'No se pudieron leer las bikinis de Areben Gestión: la venta NO se guardó. Probá de nuevo en un momento.' })
          }
          conPromo = promosSinGift(crudos, (items) => aplicarPromos({ items, promos: reglas.promos, feriaIds: idsDeFeria(reglas), hoy: fechaLocal(new Date()) }))
          filas = renglones(conPromo.items)
          // 🔑 La cajera elige una forma de pago; detrás va una cuenta. Una cuenta que ⛔ está detrás de
          // ninguna forma de pago ⛔ se cobra (Mercado Pago, Naranja X…: fuera de la Caja).
          if (reglas.medios) for (const p of b.pagos || []) {
            if (!medioDeCuenta(p.cuenta, reglas)) throw new Error(`La cuenta ${p.cuenta} no es una forma de pago de la Caja.`)
          }
          autorizaPub = publicidad ? loQueAutoriza(b.publicidad, filas.length) : null
          if (autorizaPub && autorizaPub.bonificados.length && !deFundas) throw new Error('Lo bonificado va sólo con lo acordado de BDI.')
          if (deFundas) {
            // Qué es cada producto (funda, vidrio, accesorio) lo dice el inventario, ⛔ la pantalla.
            const ps = await productosDelTicket(filas)
            const rs = filas.map((f, i) => ({ ...ps[i], cantidad: f.cantidad, importe: f.importe, bonificar: autorizaPub.bonificados.includes(i) }))
            const r = repartoDeFundas(publicidad.fundas, rs)
            if (r.lleva === 0) throw new Error(`Tiene ${publicidad.fundas === 1 ? '1 funda acordada' : `${publicidad.fundas} fundas acordadas`} y en la venta no hay ninguna.`)
            publicidad = { ...publicidad, aFavor: r.aFavor, lleva: r.lleva, deMas: r.deMas, bonificado: r.bonificados.map((i) => rs[i].nombre || `Producto ${filas[i].product_id}`) }
            deFundas = { ...deFundas, salen: rs.map((x, i) => ({ i, funda: esFundaDeCanje(x) })).filter((x) => x.funda || r.bonificados.includes(x.i)) }
            pidePinPub = r.pidePin
          } else if (publicidad && !publicidad.canjeId) {
            // La persona y el monto a mano: PIN y motivo en las dos marcas (Bruno, 22-dic).
            pidePinPub = true
          } else if (publicidad) {
            const { aFavor, lleva } = aFavorDeCanje(publicidad.bikinis, conPromo.items, filas)
            if (lleva === 0) throw new Error(`Tiene ${publicidad.bikinis === 1 ? '1 bikini acordada' : `${publicidad.bikinis} bikinis acordadas`} y en la venta no hay ninguna.`)
            publicidad = { ...publicidad, aFavor, lleva }
          }
          publicidadCubre = !!publicidad && cubreTodo(publicidad, filas)
          // 🔴 Productos de feria trabados (Bruno, 5-oct): sólo efectivo o transferencia, la parte de
          // feria a la cuenta de feria. La pantalla ya los arma así; acá se EXIGE (si no, `curl`).
          // El descuento a mano a la venta REEMPLAZA a la promo de compra (Bruno, 5-oct). La de la pantalla
          // viaja como `{ tipo, valor }` y nada más; la promo, SIN la feria (A9).
          const aManoVenta = b.descuentoVenta == null ? null : { tipo: b.descuentoVenta.tipo, valor: b.descuentoVenta.valor }
          descuentoVenta = publicidad ? null : aManoVenta ?? (conPromo.venta ? { tipo: 'pesos', valor: conPromo.venta.pesos, sinFeria: true } : null)
          // 🎁 Con gift card, la diferencia se exige y se cobra sobre lo que la tarjeta ⛔ tapó (`gift-cobro.core.js`).
          const usado = centavosJs((gift ? gift.canjes.reduce((s, x) => s + x.monto, 0) : 0) + (saldoUso ? saldoUso.monto : 0))
          const resto = usado > 0 ? filasConGift({ filas, usado, reglas, descuentoVenta }) : null
          const aCobrar = resto ? resto.filas : filas
          const giftCubre = !!resto && resto.cubre
          enCero = !publicidad && !resto ? cobroEnCero({ filas, reglas, descuentoVenta }) : null
          if (enCero && !pideCero) throw new Error('La venta queda en $0: la autoriza la encargada con su PIN y lleva motivo.')
          if (pideCero && !enCero) throw new Error('La venta no queda en $0: se cobra.')
          if (enCero && (b.pagos || []).length) throw new Error('La venta en $0 va sin forma de pago.')
          if (reglas.medios && !publicidadCubre && !giftCubre && !enCero) exigirFeria({ filas: aCobrar, pagos: b.pagos || [], reglas })
          // 🔴 A6 (11-oct): cada pago a la cuenta que corresponde HOY (modo feria, la de transferencias, la
          // promo de crédito de la Agenda, el mínimo de 6 cuotas). La Agenda se lee sólo si hace falta.
          if (reglas.medios && !publicidadCubre && !giftCubre && !enCero) {
            const usaPromo = (b.pagos || []).some((p) => Number(p && p.cuenta) === reglas.medios.credito.promo)
            exigirCuentas({ filas: aCobrar, pagos: b.pagos || [], reglas, descuentoVenta: resto ? resto.descuentoVenta : publicidad ? descuentoDePublicidad(publicidad, filas.reduce((t, f) => t + f.importe, 0)) : descuentoVenta, promoCreditoHoy: usaPromo ? await promoCreditoHoy() : false })
          }
          c = enCero ? enCero : resto ? cobroConGift({ filas, canjes: gift ? gift.canjes : [], saldo: saldoUso ? saldoUso.monto : 0, resto, pagos: b.pagos || [], reglas }) : publicidad ? cobroConPublicidad({ filas, pagos: b.pagos || [], reglas, publicidad }) : cobro({ filas, pagos: b.pagos, reglas, descuentoVenta })
          espera = montoAEsperar(c.pagos, reglas)
          // Con todo a favor ⛔ hay pagos y GN ⛔ toma una venta sin pagos: ésa va SÓLO al ERP (se frena abajo si fuera a GN). `payload` es NOT NULL.
          // Con gift card, la venta va SÓLO al ERP (se frena abajo): el payload guarda las tarjetas, ⛔ la venta de GN.
          payload = gift || saldoUso ? { ...(gift ? { gift } : {}), ...(saldoUso ? { saldo: saldoUso } : {}) } : publicidadCubre ? { publicidad: true } : enCero ? { cero: true } : armarVentaGN({ filas, pagos: c.pagos, modoLocal: marca.modoLocal, integrationId: id, fecha: fechaLocal(new Date()), email, cajera: perfil.name || null })
        } catch (e) {
          return res.status(400).json({ error: e.message })
        }
        if (Number(b.total) !== c.total) {
          return res.status(409).json({ error: `El total de la pantalla ($${b.total}) no coincide con el del servidor ($${c.total}). Recargá la Caja: puede haber cambiado un descuento.`, total: c.total })
        }
        const pagaCon = b.pagaCon == null || b.pagaCon === '' ? null : Number(b.pagaCon)
        if (pagaCon != null && !(Number.isFinite(pagaCon) && pagaCon >= 0 && pagaCon <= MAX_MOVIMIENTO)) return res.status(400).json({ error: 'El monto con que paga no es válido.' })
        // Lo que el ticket por mail necesita y la plata ⛔: el nombre de la prenda, el talle y la foto
        // (los manda la pantalla), y la forma de pago de cada cuenta («Tarjeta de crédito»: la cuenta de
        // GN es interna, Bruno 4-oct). Van a la fila, ⛔ al payload de GN.
        const aTexto = (x, max) => (typeof x === 'string' ? x.trim().slice(0, max) : '') || null
        const conNombre = filas.map((f, i) => {
          const it = b.items[i] || {}
          const promos = conPromo.items[i].promos
          // B5: el precio de la etiqueta cuando la cajera lo cambió (lo manda la pantalla: es para mostrar).
          const lista = Number(it.precioLista)
          // La prenda repetida (14-oct): qué contestó la cajera al escanearla de nuevo. Queda para revisar después.
          const repetida = limpiarRepetida(it.repetida)
          const cambiado = Number.isFinite(lista) && lista > 0 && Math.round(lista * 100) !== Math.round(f.precio * 100)
          if (it.gift) return { ...f, nombre: 'Gift card', talle: enmascarado(it.gift), sku: 'GIFTCARD', foto: null, gift: enmascarado(it.gift) }
          return { ...f, nombre: aTexto(it.nombre, 120), talle: aTexto(it.talle, 60), sku: aTexto(it.sku, 80), foto: /^https:\/\//.test(String(it.foto || '')) ? aTexto(it.foto, 500) : null, ...(promos ? { promos } : {}), ...(cambiado ? { precio_lista: lista } : {}), ...(repetida ? { repetida } : {}) }
        })
        // 🔑 B5 (Bruno, 11-oct): el descuento a mano y el cambio de precio son LIBRES, pero A LA VISTA: la
        // fila guarda cuánto se rebajó a mano (a la venta, a las prendas, bajando el precio) y el turno lo suma.
        const aMano = {
          venta: b.descuentoVenta == null || publicidad ? 0 : c.aVenta,
          prendas: centavosJs(filas.reduce((s, f, i) => s + (conPromo.items[i].promos ? 0 : f.cantidad * f.precio - f.importe), 0)),
          precios: centavosJs(conNombre.reduce((s, f) => s + (f.precio_lista ? Math.max(0, f.precio_lista - f.precio) * f.cantidad : 0), 0)),
          // Publicidad (25-nov): ⛔ es descuento a mano (el turno ⛔ lo suma así); la persona, lo que tenía, lo que usó y lo que sobra.
          ...(publicidad ? { publicidad: resumenDePublicidad(publicidad, c.aVenta) } : {}),
          // La nota de la venta (Bruno 7-dic): la escribe la cajera; al entrar al ERP queda como nota de la venta.
          ...(aTexto(b.nota, 300) ? { nota: aTexto(b.nota, 300) } : {}),
        }
        // 🔑 Un ticket es de UNA marca (Bruno, 26-oct), y va al ERP si su línea ya cortó (`erp_corte`: Stunned 28-oct, BDI
        // 15/16-nov, Zattia 23-nov), ⛔ por una llave. La línea sale del PRODUCTO, ⛔ de la pantalla. Sin saber los cortes ⇒ 503.
        let aDonde, lineasT
        try {
          const cortes = await cortesDeCaja(store)
          lineasT = await lineasDelTicket(conNombre)
          aDonde = destinoPorCorte({ cortes, lineas: lineasT })
        } catch (e) {
          console.error('[caja] destino del ticket:', e && e.message)
          return res.status(503).json({ error: 'No se pudo saber si esta marca ya vende por Areben Gestión: la venta NO se guardó. Probá de nuevo en un momento.' })
        }
        if (aDonde.error) return res.status(400).json({ error: aDonde.error, mixto: true })
        if (gift && (aDonde.destino !== 'erp' || aDonde.marca !== store)) return res.status(400).json({ error: 'La gift card es de Zattia: los productos de Stunned se cobran aparte.' })
        if (saldoUso && (aDonde.destino !== 'erp' || aDonde.marca !== store)) return res.status(400).json({ error: 'El saldo a favor es de Zattia: los productos de Stunned se cobran aparte.' })
        if (enCero && aDonde.destino !== 'erp') return res.status(400).json({ error: 'La venta en $0 se registra sólo en Areben Gestión, y esta marca todavía vende por Gestión Nube.' })
        if (publicidadCubre && aDonde.destino !== 'erp') return res.status(400).json({ error: 'Lo que tiene a favor cubre toda la compra: eso se registra sólo en Areben Gestión, y esta marca todavía vende por Gestión Nube.' })
        // Lo que va a GN sin su token ⛔ se guarda: la venta quedaría cobrada y sin salir.
        if (aDonde.destino !== 'erp' && !token) return res.status(500).json({ error: FALTA_TOKEN_GN })
        const malPuesto = errorDelPuesto(turno, aDonde.destino)
        if (malPuesto) return res.status(400).json({ error: malPuesto })
        // 🔑 Lo que el ERP da sin stock pide el PIN de la encargada, ANTES de guardar (`lib/caja/pin-venta.core.js`). Sin poder leer el
        // libro ⛔ se frena al local: la venta sigue, y si el ERP está caído lo dice al registrarla.
        let autoriza = null
        if (pidePinDeVenta(aDonde.destino, aDonde.marca)) {
          const faltan = await faltanEnElLibro(store, aDonde.marca, await depositoDeVenta({ turno_id: turno.id }), conNombre.filter((r) => !r.gift))
            .catch((e) => ({ error: e && e.message }))
          if ('error' in faltan) console.warn('[caja] no se pudo leer el stock de Areben Gestión:', faltan.error)
          else if (faltan.length) {
            if (!b.encargada) return res.status(409).json({ error: 'El sistema dice que no hay stock: autoriza la encargada.', sinStock: true, faltan })
            const a = await autorizarPinDeVenta(store, b.encargada.persona, b.encargada.pin)
            if (!('autoriza' in a)) return res.status(a.status).json({ error: a.error, sinStock: true, faltan })
            autoriza = a.autoriza
          }
        }
        // 🎁 La venta en $0: el PIN de la encargada SIEMPRE (⛔ depende de la llave del stock) y el motivo, a la ficha de la venta.
        if (enCero) {
          if (!b.encargada) return res.status(400).json({ error: 'La venta en $0 la autoriza la encargada con su PIN.' })
          const a = await autorizarPinDeVenta(store, b.encargada.persona, b.encargada.pin)
          if (!('autoriza' in a)) return res.status(a.status).json({ error: a.error })
          aMano.cero = { motivo: pideCero.motivo, autoriza: a.autoriza.usuario }
          aMano.nota = notaConCero(aMano.cero, aMano.nota ?? null)
        }
        // Fundas de más, algo bonificado, o la persona y el monto a mano: PIN de la encargada y motivo. Queda en la venta quién y por qué.
        if (pidePinPub) {
          if (!b.encargada) return res.status(400).json({ error: 'La publicidad la autoriza la encargada con su PIN.', pidePin: true })
          if (!autorizaPub.motivo) return res.status(400).json({ error: 'Escribí el motivo.', pidePin: true })
          const a = await autorizarPinDeVenta(store, b.encargada.persona, b.encargada.pin)
          if (!('autoriza' in a)) return res.status(a.status).json({ error: a.error, pidePin: true })
          aMano.publicidad = { ...aMano.publicidad, motivo: autorizaPub.motivo, autoriza: a.autoriza.usuario }
          aMano.nota = notaDePublicidad(aMano.publicidad, aMano.nota ?? null)
        }
        const pagosConNombre = c.pagos.map(p => ({ ...p, nombre: nombreParaTicket(p.cuenta, reglas) }))
        const fila = {
          id, store, estado: espera > 0 ? 'esperando_pago' : 'borrador', espera_monto: espera > 0 ? espera : null, renglones: conNombre.map((f, i) => ({ ...f, linea: lineasT[i] })), pagos: pagosConNombre, subtotal: c.subtotal, total: c.total,
          paga_con: Number.isFinite(pagaCon) ? pagaCon : null, email, payload: autoriza ? { ...payload, autoriza } : payload, usuario: perfil.name || null, turno_id: turno.id, a_mano: aMano,
          // Sólo se manda la columna si el ticket va al ERP: sin `sql/migrate-caja-erp.sql` las ventas de GN siguen entrando.
          ...(aDonde.destino === 'erp' ? { destino: 'erp' } : {}),
          // La columna que leen los triggers del saldo (sql/migrate-caja-gift-uso.sql); sin gift card ⛔ se manda.
          ...(gift ? { gift } : {}),
        }
        // 🔑 El canje de fundas se toma ANTES de guardar la venta: de dos cobros a la vez, el segundo ⛔ vende. Si la venta ⛔ se guarda, se suelta.
        if (deFundas) {
          const tomado = await tomarCanje({ store, canje: deFundas.canje, ventaId: id, usuario: perfil.name || null })
          if (!tomado) return res.status(409).json({ error: 'Lo acordado ya figura entregado en Canjes. La venta NO se guardó.' })
          deFundas.previo = tomado.previo
        }
        const ins = await sb.from('caja_venta').insert(fila).select(COLUMNAS_ENVIO).single()
        // `23505`: esta MISMA venta ya entró por otro pedido ⇒ el canje sigue siendo suyo.
        if (ins.error && ins.error.code !== '23505' && deFundas && deFundas.previo) {
          await soltarCanje({ canje: deFundas.previo, ventaId: id }).catch((e) => console.error('[caja] canje sin soltar:', e && e.message))
        }
        if (ins.error && ins.error.code === '23505') {
          // Otro «confirmar» con el mismo id la guardó entre la lectura y el insert: ése la manda.
          return res.status(409).json({ error: 'La venta ya se está mandando. Mirá Pendientes en unos segundos.' })
        }
        // A7: el turno se cerró entre que se leyó y se guardó la venta (el trigger lo frena): ⛔ quedó guardada.
        if (ins.error && turnoCerrado(ins.error)) return res.status(409).json({ error: 'La caja se cerró mientras se cobraba: la venta NO se guardó. Abrí la caja y cobrala de nuevo.', sinTurno: true })
        // La base revisa la tarjeta en la misma transacción (saldo, vencimiento, estado): ⛔ quedó nada guardado.
        if (ins.error && errorDeGift(ins.error)) return res.status(409).json({ error: errorDeGift(ins.error), gift: true })
        if (ins.error) throw new Error(ins.error.message)
        // El canje de bikinis (2-dic): con la venta guardada, el canje queda entregado. Si ⛔ se pudo, la venta sigue y se avisa.
        const entregarCanje = async (numero) => {
          if (!(publicidad && publicidad.canjeId)) return null
          try {
            if (deFundas) {
              await cerrarCanjeDeFundas({ store, canjeId: publicidad.canjeId, ventaId: id, numero, usuario: perfil.name || null, publicidad: aMano.publicidad, renglones: deFundas.salen.map((x) => ({ ...conNombre[x.i], funda: x.funda })) })
              return null
            }
            const ok = await entregarCanjeEnPos({ store, canjeId: publicidad.canjeId, ventaId: id, numero, usuario: perfil.name || null, lleva: publicidad.lleva, bikinis: publicidad.bikinis })
            return ok ? null : 'En Canjes ya figuraba entregado: revisalo ahí.'
          } catch (e) {
            console.error('[caja] canje sin entregar:', e && e.message)
            return deFundas ? 'La venta se guardó, pero en Canjes no quedó el detalle: revisalo ahí.' : 'La venta se guardó, pero en Canjes no quedó entregado: marcalo ahí.'
          }
        }
        // La transferencia todavía ⛔ llegó: la venta espera, y la pantalla pide `cruzar`.
        if (ins.data.estado === 'esperando_pago') {
          const avisoCanje = await entregarCanje(null)
          return res.status(200).json({ venta: sinPayload(ins.data), ...(avisoCanje ? { avisoCanje } : {}) })
        }
        const out = await enviar(ins.data)
        const avisoCanje = await entregarCanje(out && out.venta ? out.venta.erp_numero ?? out.venta.gn_number ?? null : null)
        return res.status(200).json(avisoCanje ? { ...out, avisoCanje } : out)
      }

      if (accion === 'enviar-ticket') {
        // ✉️ «Enviar» / «Reenviar» el ticket de una venta ya cobrada (Bruno 24-dic, #ded54b58). ⛔ pide la caja abierta: ⛔ mueve plata.
        const id = String(b.id || '')
        if (!UUID.test(id)) return res.status(400).json({ error: 'id inválido.' })
        const { data, error } = await sb.from('caja_venta').select(COLUMNAS).eq('id', id).eq('store', store).maybeSingle()
        if (error) throw new Error(error.message)
        if (!data) return res.status(404).json({ error: 'La venta no existe.' })
        const r = await enviarTicketA(data, { email: b.email, reenvio: b.reenvio }, { sb, ...mailer })
        return r.ok ? res.status(200).json({ email: r.email, ticket_mail: r.ticket_mail }) : res.status(r.status).json({ error: r.error })
      }

      if (accion === 'reintentar') {
        const id = String(b.id || '')
        if (!UUID.test(id)) return res.status(400).json({ error: 'id inválido.' })
        const { data, error } = await sb.from('caja_venta').select(COLUMNAS_ENVIO).eq('id', id).eq('store', store).maybeSingle()
        if (error) throw new Error(error.message)
        if (!data) return res.status(404).json({ error: 'La venta no existe.' })
        if (data.estado === 'en_gn') return res.status(200).json({ venta: sinPayload(data) })
        // 🔴 Reintentar ⛔ saltea el cruce: una venta que espera la transferencia sale a GN sólo con el pago.
        if (!SIN_LLEGAR.includes(data.estado)) return res.status(409).json({ error: data.estado === 'cancelada' ? 'La venta está cancelada.' : 'La venta espera la transferencia: se manda sola cuando llega.' })
        return res.status(200).json(await enviar(data))
      }

      if (accion === 'reintentar-pendientes') {
        // 🔑 Auditoría E (11-oct): el POS reintenta SOLO cada 3 min mientras está abierto. El respaldo de
        // la cola de GitHub corrió ~3 veces por día, ⛔ cada 10 min: con GN caído una venta quedaba horas
        // afuera. De a una y pocas: el techo de la función es 30 s y el cupo de GN es compartido.
        const { pendientes } = await pendientesParaReintentar(sb, store, { corteMs: 2 * 60 * 1000, limite: REINTENTOS_POR_VUELTA, ahora: Date.now() })
        let llegaron = 0
        for (const v of pendientes) {
          if (v.destino !== 'erp' && !token) continue // sin token de GN, ⛔ traba las del ERP que vienen atrás
          const { venta } = await enviar(v)
          if (venta && venta.estado === 'en_gn') llegaron++
        }
        // El repaso del motor va en la misma vuelta (cada 3 min con el POS abierto): sube las que quedaron afuera.
        const motor = await repasarMotor(sb, store).catch((e) => ({ error: e.message }))
        const aviso = avisoDelMotor(motor, 'repaso')
        if (aviso) console.warn(aviso)
        return res.status(200).json({ intentadas: pendientes.length, llegaron, ...(motor && motor.anotadas ? { motor: motor.anotadas } : {}) })
      }

      if (accion === 'cruzar') {
        const id = String(b.id || '')
        if (!UUID.test(id)) return res.status(400).json({ error: 'id inválido.' })
        const v = await sb.from('caja_venta').select(COLUMNAS_ENVIO).eq('id', id).eq('store', store).maybeSingle()
        if (v.error) throw new Error(v.error.message)
        if (!v.data) return res.status(404).json({ error: 'La venta no existe.' })
        if (v.data.estado !== 'esperando_pago') return res.status(200).json({ venta: sinPayload(v.data), cruce: { estado: v.data.estado === 'cancelada' ? 'cancelada' : 'ya' } })

        const mp = await pagosParaCruzar(v.data)
        if (!mp) return res.status(200).json({ venta: sinPayload(v.data), cruce: { estado: 'sin_cuenta', motivo: 'Esta tienda todavía no tiene la cuenta de Mercado Pago conectada: mirá el comprobante en el teléfono de la clienta y, si está bien, tocá «Transferencia confirmada».' } })
        const { pagos, reclamados } = mp
        // Robustez (11-oct): sólo las de las últimas horas. Una venta vieja olvidada esperando el mismo
        // monto trababa el cruce automático de TODAS las de ese monto, para siempre. Con la tolerancia
        // (12-oct) compite toda venta que espera un monto a menos de $100 de éste.
        const espera = Number(v.data.espera_monto)
        const competidoras = await sb.from('caja_venta').select('id').eq('store', store).eq('estado', 'esperando_pago')
          .gte('espera_monto', espera - TOLERANCIA_TRANSFERENCIA).lte('espera_monto', espera + TOLERANCIA_TRANSFERENCIA).neq('id', id)
          .gte('creada_en', new Date(Date.now() - COMPETIDORAS_MS).toISOString())
        if (competidoras.error) throw new Error(competidoras.error.message)
        // Las cobradas con comprobante (4-dic) también esperan su pago: ⛔ se lo lleva sola una venta nueva del mismo monto.
        // 🔴 Sólo la primera hora (`AVISO_SIN_PAGO_MS`, 10-dic): después ya ⛔ busca su pago (`atarPendientes`) y una vieja
        // trababa todo el día el cruce automático de las nuevas del mismo monto (la de Camila de las 12:11, $45.000).
        const conComprobante = await sb.from('caja_venta').select('id').eq('store', store).eq('mp_cruce', 'comprobante').is('mp_pago_id', null)
          .gte('espera_monto', espera - TOLERANCIA_TRANSFERENCIA).lte('espera_monto', espera + TOLERANCIA_TRANSFERENCIA).neq('id', id)
          .gte('creada_en', new Date(Date.now() - AVISO_SIN_PAGO_MS).toISOString())
        if (conComprobante.error) throw new Error(conComprobante.error.message)
        const d = cruzarTransferencia({
          monto: espera, desde: v.data.creada_en, pagos, antesManual: ANTES_MANUAL_MS,
          reclamados, competidoras: (competidoras.data || []).length + (conComprobante.data || []).length,
          elegido: b.pago == null ? null : String(b.pago),
        })
        await anotarIntento(id, intentoDeCruce({ en: new Date().toISOString(), monto: espera, tolerancia: TOLERANCIA_TRANSFERENCIA, pagos, reclamados, competidoras: (competidoras.data || []).length, resultado: d }))
        if (d.estado !== 'llego') {
          // Paso «Confirmar transferencia» (Bruno, 12-oct): los últimos pagos de la cuenta —de ahí la cajera
          // suma cobros si transfirió de menos (`confirmar-varios`)— y en qué cuenta de MP se están mirando.
          // `todos`: la cajera está sumando y necesita ver más que los últimos 5.
          const recientes = pagosRecientes({ monto: espera, desde: v.data.creada_en, pagos, reclamados, cuantos: b.todos ? RECIENTES_SUMAR : RECIENTES_CAJA })
          let cuentaMp = null
          try { cuentaMp = (await cuentasDe(sb, store)).enUso?.nombre ?? null } catch { /* el nombre es una ayuda */ }
          return res.status(200).json({ venta: sinPayload(v.data), cruce: d, recientes, cuentaMp })
        }

        // 🔑 Se toma el pago SÓLO si la venta sigue esperando: dos `cruzar` a la vez ⇒ uno lo toma.
        // El índice único de `mp_pago_id` frena que el MISMO pago confirme otra venta (23505).
        const ahora = new Date().toISOString()
        const tom = await sb.from('caja_venta')
          .update({ estado: 'borrador', mp_pago_id: d.pago.id, mp_pago_en: d.pago.cuando, mp_cruce: d.por, mp_diferencia: d.pago.diferencia || 0, actualizada_en: ahora })
          .eq('id', id).eq('estado', 'esperando_pago').select(COLUMNAS_ENVIO).maybeSingle()
        if (tom.error && tom.error.code === '23505') return res.status(409).json({ error: 'Ese pago lo acaba de tomar otra venta. Esperá la transferencia de ésta.' })
        if (tom.error) throw new Error(tom.error.message)
        if (!tom.data) {
          // Otro `cruzar` (la otra pantalla) la tomó primero: ése la manda e imprime, ⛔ éste.
          const ya = await sb.from('caja_venta').select(COLUMNAS).eq('id', id).maybeSingle()
          if (ya.error) throw new Error(ya.error.message)
          return res.status(200).json({ venta: ya.data, cruce: { estado: 'ya' } })
        }
        return res.status(200).json({ ...(await enviar(tom.data)), cruce: { estado: 'llego', por: d.por, pago: d.pago } })
      }

      if (accion === 'confirmar-varios') {
        // Bruno, 12-oct («13.300 + 100»): transfirió de menos y mandó lo que faltaba. La cajera SUMA pagos de
        // MP hasta el total (con la tolerancia); `caja_venta_mp` es el candado: un pago, UNA venta (la PK).
        const id = String(b.id || '')
        if (!UUID.test(id)) return res.status(400).json({ error: 'id inválido.' })
        const elegidos = Array.isArray(b.pagos) ? b.pagos.slice(0, 10).map(String) : []
        const v = await sb.from('caja_venta').select(COLUMNAS_ENVIO).eq('id', id).eq('store', store).maybeSingle()
        if (v.error) throw new Error(v.error.message)
        if (!v.data) return res.status(404).json({ error: 'La venta no existe.' })
        if (v.data.estado !== 'esperando_pago') return res.status(409).json({ error: v.data.estado === 'cancelada' ? 'La venta está cancelada.' : 'La venta ya no espera la transferencia.', venta: sinPayload(v.data) })
        const mp = await pagosParaCruzar(v.data)
        if (!mp) return res.status(409).json({ error: 'Pagos recibidos no tiene una cuenta de Mercado Pago conectada.' })
        const s2 = sumarCobros({ monto: Number(v.data.espera_monto), desde: v.data.creada_en, pagos: mp.pagos, reclamados: mp.reclamados, elegidos, antesManual: ANTES_MANUAL_MS })
        if (s2.estado !== 'llego') return res.status(409).json({ error: s2.motivo })
        const ahora = new Date().toISOString()
        const candado = await sb.from('caja_venta_mp').insert(s2.pagos.map((p) => ({ mp_pago_id: String(p.id), venta_id: id, store, monto: Number(p.monto), pago_en: p.cuando })))
        if (candado.error && candado.error.code === '23505') return res.status(409).json({ error: 'Uno de esos pagos lo acaba de tomar otra venta. Elegí de nuevo.' })
        if (candado.error) throw new Error(candado.error.message)
        const confirmacion = { por: perfil.name || null, en: ahora, cobros: s2.pagos.map((p) => ({ id: String(p.id), monto: Number(p.monto), cuando: p.cuando })) }
        const tom = await sb.from('caja_venta')
          .update({ estado: 'borrador', mp_pago_id: String(s2.pagos[0].id), mp_pago_en: s2.pagos[0].cuando, mp_cruce: 'varios', mp_diferencia: s2.diferencia, confirmacion, actualizada_en: ahora })
          .eq('id', id).eq('estado', 'esperando_pago').select(COLUMNAS_ENVIO).maybeSingle()
        if (tom.error || !tom.data) {
          // ⛔ Quedó tomada: se sueltan los pagos (la venta cambió o el primero ya lo tenía otra venta).
          await sb.from('caja_venta_mp').delete().eq('venta_id', id)
          if (tom.error && tom.error.code === '23505') return res.status(409).json({ error: 'Uno de esos pagos lo acaba de tomar otra venta. Elegí de nuevo.' })
          if (tom.error) throw new Error(tom.error.message)
          return res.status(409).json({ error: 'La venta ya no espera la transferencia.' })
        }
        return res.status(200).json({ ...(await enviar(tom.data)), cruce: { estado: 'llego', por: 'varios' } })
      }

      if (accion === 'confirmar-otra-cuenta') {
        // «Cambiar cuenta» (Bruno 12-oct; ventana nueva 10/13-dic, Tablero 2529): la clienta transfirió a OTRA cuenta (Areben
        // Comercial, Darío o Terceros): el cruce ⛔ la ve nunca. 10 s después de guardar la venta + PIN de la encargada; banco y
        // nota opcionales. 🔑 Adónde fue la plata lo dice la CUENTA REAL (`cuentaRealDe`, la aplica `registrarEnErp`). Mail a
        // Darío y Bruno EN EL MOMENTO; el que ⛔ sale ⛔ frena la venta: queda anotado.
        const id = String(b.id || '')
        if (!UUID.test(id)) return res.status(400).json({ error: 'id inválido.' })
        const reglasOtra = (await leerConfig()).reglas
        const titular = titularDe(b.titular, reglasOtra)
        if (!titular) return res.status(400).json({ error: 'Falta la cuenta.' })
        const banco = String(b.banco ?? '').trim().slice(0, 80) || null
        const nota = String(b.nota ?? '').trim().slice(0, 300) || null
        if (!b.encargada || typeof b.encargada !== 'object') return res.status(400).json({ error: 'Tocá la inicial de la encargada y escribí su PIN.' })
        const t = await turnoAbierto()
        if (!esAdmin(perfil) && !puedeUsarPOS(t, perfil)) return res.status(403).json({ error: 'Lo hace la cuenta que tiene la caja abierta, o un admin.' })
        const v = await sb.from('caja_venta').select(COLUMNAS_ENVIO).eq('id', id).eq('store', store).maybeSingle()
        if (v.error) throw new Error(v.error.message)
        if (!v.data) return res.status(404).json({ error: 'La venta no existe.' })
        if (v.data.estado !== 'esperando_pago') return res.status(409).json({ error: v.data.estado === 'cancelada' ? 'La venta está cancelada.' : 'La venta ya no espera la transferencia.', venta: sinPayload(v.data) })
        if (!pasoLaEspera(v.data.creada_en)) return res.status(409).json({ error: 'Esperá unos segundos.' })
        // 🔴 Tanda del 769 (Bruno, 3-dic): #32342 y #32343 se marcaron «otra cuenta» con el pago SÍ en el MP en uso y quedó
        // suelto. Si hay un pago del monto sin tomar, ⛔ fue a otra cuenta: que lo elija (la cuenta es la del MP).
        const mpOtra = await pagosParaCruzar(v.data)
        if (mpOtra) {
          const ya = pagoParaAtar({ monto: Number(v.data.espera_monto), desde: v.data.creada_en, pagos: mpOtra.pagos, reclamados: mpOtra.reclamados, antesManual: ANTES_MANUAL_MS })
          if (ya.estado === 'atar' || ya.estado === 'hay') return res.status(409).json({ error: 'Una transferencia de este monto entró en Mercado Pago: elegila en la lista.', yaEntro: true })
        }
        const reales = await cuentasRealesDeCaja(store)
        if (reales.error) return res.status(503).json({ error: 'No se pudo: volvé a intentar.' })
        const cuentaReal = cuentaRealDe(titular.id, reales.cuentas)
        if (!cuentaReal) return res.status(409).json({ error: `Todavía no disponible: falta la cuenta ${titular.nombre} en Areben Gestión.` })
        let cambio
        try {
          cambio = aOtraCuenta({ pagos: v.data.pagos || [], payload: v.data.payload, titular, cuentaReal, reglas: reglasOtra })
        } catch (e) {
          return res.status(409).json({ error: e.message })
        }
        // El PIN al final: cada intento fallido cuenta para el bloqueo, ⛔ se gasta en una venta que igual ⛔ se podía confirmar.
        const a = await autorizarPinDeVenta(store, b.encargada.persona, b.encargada.pin)
        if (!('autoriza' in a)) return res.status(a.status).json({ error: a.error })
        const ahora = new Date().toISOString()
        const confirmacion = { por: perfil.name || null, en: ahora, titular: titular.nombre, cuenta_real: cuentaReal, autoriza: a.autoriza.usuario, ...(banco ? { banco } : {}), ...(nota ? { nota } : {}) }
        const tom = await sb.from('caja_venta')
          .update({ estado: 'borrador', mp_cruce: 'otra_cuenta', pagos: cambio.pagos, payload: cambio.payload, confirmacion, actualizada_en: ahora })
          .eq('id', id).eq('store', store).eq('estado', 'esperando_pago').select(COLUMNAS_ENVIO).maybeSingle()
        if (tom.error) throw new Error(tom.error.message)
        if (!tom.data) return res.status(409).json({ error: 'La venta ya no espera la transferencia.' })
        const out = await enviar(tom.data)
        const venta = out.venta || tom.data
        let configurada = null
        try { configurada = (await cuentasDe(sb, store)).enUso?.nombre ?? null } catch { /* el nombre es una ayuda */ }
        const mail = await mandarAlerta(mailAlerta({ que: 'cuenta', marca: store.toUpperCase(), venta: { ...tom.data, ...venta }, configurada, titular, banco, autoriza: a.autoriza.usuario, por: perfil.name || null, nota }))
        const conMail = await sb.from('caja_venta').update({ confirmacion: { ...confirmacion, mail } }).eq('id', id).select(COLUMNAS).maybeSingle()
        return res.status(200).json({ ...out, venta: conMail.data || venta, mail })
      }

      if (accion === 'confirmar-comprobante') {
        // «Comprobante verificado» (Bruno 4-dic; ventana nueva 10/13-dic, Tablero 2529): la cajera vio el comprobante en el
        // teléfono de la clienta. La ÚNICA salida para saltear a Mercado Pago: 10 s después de guardar la venta + PIN de la
        // encargada (era «Autoriza la encargada»: ahora es lo mismo) y nota opcional. Si la cajera eligió un pago de la lista
        // (puede ⛔ ser del monto), se ata ése; si no, el único del monto; si ⛔ hay, lo ata el cron (`api/_caja-atar.js`) y a
        // la hora sin pago sale el mail. `mp_cruce = 'comprobante'`. Mail a Darío y Bruno EN EL MOMENTO.
        const id = String(b.id || '')
        if (!UUID.test(id)) return res.status(400).json({ error: 'id inválido.' })
        const operacion = String(b.operacion ?? '').trim().slice(0, 60) || null
        const nota = String(b.nota ?? '').trim().slice(0, 300) || null
        if (!b.encargada || typeof b.encargada !== 'object') return res.status(400).json({ error: 'Tocá la inicial de la encargada y escribí su PIN.' })
        const t = await turnoAbierto()
        if (!esAdmin(perfil) && !puedeUsarPOS(t, perfil)) return res.status(403).json({ error: 'Lo hace la cuenta que tiene la caja abierta, o un admin.' })
        const v = await sb.from('caja_venta').select(COLUMNAS_ENVIO).eq('id', id).eq('store', store).maybeSingle()
        if (v.error) throw new Error(v.error.message)
        if (!v.data) return res.status(404).json({ error: 'La venta no existe.' })
        if (v.data.estado !== 'esperando_pago') return res.status(409).json({ error: v.data.estado === 'cancelada' ? 'La venta está cancelada.' : 'La venta ya no espera la transferencia.', venta: sinPayload(v.data) })
        if (!pasoLaEspera(v.data.creada_en)) return res.status(409).json({ error: 'Esperá unos segundos.' })
        const mp = await pagosParaCruzar(v.data)
        if (!mp) return res.status(409).json({ error: 'Esta tienda no tiene la cuenta de Mercado Pago conectada.' })
        const atar = pagoParaAtar({ monto: Number(v.data.espera_monto), desde: v.data.creada_en, pagos: mp.pagos, reclamados: mp.reclamados, elegido: b.pago == null ? null : String(b.pago), antesManual: ANTES_MANUAL_MS })
        if (atar.estado === 'invalido') return res.status(409).json({ error: atar.motivo })
        if (atar.estado === 'hay') return res.status(409).json({ error: 'Entró más de una transferencia de este monto: elegí cuál es la de esta clienta.', yaEntro: true })
        const a = await autorizarPinDeVenta(store, b.encargada.persona, b.encargada.pin)
        if (!('autoriza' in a)) return res.status(a.status).json({ error: a.error })
        const ahora = new Date().toISOString()
        const pago = atar.estado === 'atar' ? atar.pago : null
        const confirmacion = { por: perfil.name || null, en: ahora, autoriza: a.autoriza.usuario, ...(nota ? { nota } : {}), ...(operacion ? { operacion } : {}), ...(pago ? { atado: { id: String(pago.id), monto: Number(pago.monto), cuando: pago.cuando } } : {}) }
        const tom = await sb.from('caja_venta')
          .update({ estado: 'borrador', mp_cruce: 'comprobante', confirmacion, actualizada_en: ahora, ...(pago ? { mp_pago_id: String(pago.id), mp_pago_en: pago.cuando, mp_diferencia: pago.diferencia || 0 } : {}) })
          .eq('id', id).eq('store', store).eq('estado', 'esperando_pago').select(COLUMNAS_ENVIO).maybeSingle()
        if (tom.error && tom.error.code === '23505') return res.status(409).json({ error: 'Ese pago lo acaba de tomar otra venta. Elegí de nuevo.' })
        if (tom.error && tom.error.code === '23514') return res.status(503).json({ error: 'Falta preparar la base para cobrar con comprobante: avisale a un admin. La venta sigue esperando.' })
        if (tom.error) throw new Error(tom.error.message)
        if (!tom.data) return res.status(409).json({ error: 'La venta ya no espera la transferencia.' })
        const out = await enviar(tom.data)
        const venta = out.venta || tom.data
        let configurada = null
        try { configurada = (await cuentasDe(sb, store)).enUso?.nombre ?? null } catch { /* el nombre es una ayuda */ }
        const mail = await mandarAlerta(mailAlerta({ que: 'comprobante', marca: store.toUpperCase(), venta: { ...tom.data, ...venta }, configurada, autoriza: a.autoriza.usuario, por: perfil.name || null, nota, operacion, pago: pago ? { id: String(pago.id), monto: Number(pago.monto), cuando: pago.cuando } : null }))
        const conMail = await sb.from('caja_venta').update({ confirmacion: { ...confirmacion, mail } }).eq('id', id).select(COLUMNAS).maybeSingle()
        return res.status(200).json({ ...out, venta: conMail.data || venta, mail })
      }

      if (accion === 'confirmar-con-pin') {
        // Ítem 769 de Tablero (Bruno, 2/3-dic): la plata llegó y el sistema ⛔ la conecta —transferencia mal hecha, monto
        // erróneo, el cruce ⛔ la vio— y sin ticket la cajera usaba «otra cuenta» («es la unica opcion para que imprima el
        // ticket»). Autoriza la ENCARGADA con su PIN (el mismo de vender sin stock, `autorizarPinDeVenta`) y la venta sale
        // con la cuenta de transferencia de siempre (la del MP en uso). Si el pago está en MP, se ATA (`pagoParaAtar`): ⛔
        // queda suelto para la venta siguiente del mismo monto. `mp_cruce = 'pin'`.
        const id = String(b.id || '')
        if (!UUID.test(id)) return res.status(400).json({ error: 'id inválido.' })
        const motivo = String(b.motivo ?? '').trim().slice(0, 200)
        if (motivo.length < 3) return res.status(400).json({ error: 'Falta el motivo: qué pasó con la transferencia.' })
        const operacion = String(b.operacion ?? '').trim().slice(0, 60) || null
        if (!b.encargada || typeof b.encargada !== 'object') return res.status(400).json({ error: 'Elegí a la encargada y escribí su PIN.' })
        const t = await turnoAbierto()
        if (!esAdmin(perfil) && !puedeUsarPOS(t, perfil)) return res.status(403).json({ error: 'Lo hace la cuenta que tiene la caja abierta, o un admin.' })
        const v = await sb.from('caja_venta').select(COLUMNAS_ENVIO).eq('id', id).eq('store', store).maybeSingle()
        if (v.error) throw new Error(v.error.message)
        if (!v.data) return res.status(404).json({ error: 'La venta no existe.' })
        if (v.data.estado !== 'esperando_pago') return res.status(409).json({ error: v.data.estado === 'cancelada' ? 'La venta está cancelada.' : 'La venta ya no espera la transferencia.', venta: sinPayload(v.data) })
        const mp = await pagosParaCruzar(v.data)
        const atar = mp
          ? pagoParaAtar({ monto: Number(v.data.espera_monto), desde: v.data.creada_en, pagos: mp.pagos, reclamados: mp.reclamados, elegido: b.pago == null ? null : String(b.pago), antesManual: ANTES_MANUAL_MS })
          : { estado: 'libre' }
        if (atar.estado === 'invalido') return res.status(409).json({ error: atar.motivo })
        if (atar.estado === 'hay') return res.status(409).json({ error: 'Entró más de una transferencia de este monto: elegí en la lista cuál es la de esta clienta.', yaEntro: true })
        // El PIN al final: cada intento fallido cuenta para el bloqueo, ⛔ se gasta en una venta que igual ⛔ se podía confirmar.
        const a = await autorizarPinDeVenta(store, b.encargada.persona, b.encargada.pin)
        if (!('autoriza' in a)) return res.status(a.status).json({ error: a.error })
        const ahora = new Date().toISOString()
        const pago = atar.estado === 'atar' ? atar.pago : null
        const confirmacion = { por: perfil.name || null, en: ahora, autoriza: a.autoriza.usuario, motivo, ...(operacion ? { operacion } : {}), ...(pago ? { atado: { id: String(pago.id), monto: Number(pago.monto), cuando: pago.cuando } } : {}) }
        const tom = await sb.from('caja_venta')
          .update({ estado: 'borrador', mp_cruce: 'pin', confirmacion, actualizada_en: ahora, ...(pago ? { mp_pago_id: String(pago.id), mp_pago_en: pago.cuando, mp_diferencia: pago.diferencia || 0 } : {}) })
          .eq('id', id).eq('store', store).eq('estado', 'esperando_pago').select(COLUMNAS_ENVIO).maybeSingle()
        if (tom.error && tom.error.code === '23505') return res.status(409).json({ error: 'Ese pago lo acaba de tomar otra venta. Elegí de nuevo.' })
        if (tom.error && tom.error.code === '23514') return res.status(503).json({ error: 'Falta preparar la base para aceptar con PIN: avisale a un admin. La venta sigue esperando.' })
        if (tom.error) throw new Error(tom.error.message)
        if (!tom.data) return res.status(409).json({ error: 'La venta ya no espera la transferencia.' })
        return res.status(200).json(await enviar(tom.data))
      }

      if (accion === 'resolver') {
        // B2 (auditoría, 11-oct): una venta que GN RECHAZÓ (`error` y ⛔ reintentable) quedaba en rojo para
        // siempre. Dos salidas: «cargada a mano en GN» (con su número: sigue sumando al turno, la clienta
        // pagó) o «descartar» (⛔ se cobró: deja de sumar). 🔴 Sólo la rechazada: una con error
        // reintentable puede estar en GN (timeout) y cargarla a mano la DUPLICARÍA.
        const id = String(b.id || '')
        if (!UUID.test(id)) return res.status(400).json({ error: 'id inválido.' })
        const como = b.como === 'a_mano' ? 'a_mano' : b.como === 'descartar' ? 'descartada' : null
        if (!como) return res.status(400).json({ error: 'Falta cómo se resuelve (a_mano o descartar).' })
        const nota = String(b.nota ?? '').trim().slice(0, 300)
        if (nota.length < 3) return res.status(400).json({ error: 'Falta una nota: qué pasó con la venta.' })
        const admin = esAdmin(perfil)
        // Descartar saca plata del esperado ⇒ sólo un admin (como anular un aporte). La cargada a mano ⛔
        // mueve plata: también la cuenta que tiene la caja abierta.
        if (como === 'descartada' && !admin) return res.status(403).json({ error: 'Descartar una venta lo hace un admin.' })
        if (como === 'a_mano' && !admin) {
          const t = await turnoAbierto()
          if (!puedeUsarPOS(t, perfil)) return res.status(403).json({ error: 'Lo hace la cuenta que tiene la caja abierta, o un admin.' })
        }
        const gnNumber = Number(b.gn_number)
        if (como === 'a_mano' && !(Number.isInteger(gnNumber) && gnNumber > 0)) return res.status(400).json({ error: 'Falta el número de la venta que se cargó en Gestión Nube.' })
        const v = await sb.from('caja_venta').select(COLUMNAS).eq('id', id).eq('store', store).maybeSingle()
        if (v.error) throw new Error(v.error.message)
        if (!v.data) return res.status(404).json({ error: 'La venta no existe.' })
        if (!(v.data.estado === 'error' && v.data.reintentable === false)) return res.status(409).json({ error: 'Se resuelve a mano sólo una venta que Gestión Nube rechazó. Ésta se sigue reintentando sola.', venta: v.data })
        // 🔴 La que iba al ERP (Stunned, BDI desde su corte) ⛔ se «carga a mano en GN»: quedaría `en_gn` con un número de GN y el
        // ERP ⛔ la tendría (stock y cuenta sin mover). Nunca pasó (0 rechazadas en las dos bases, 11-nov) ⇒ sólo descartar.
        if (como === 'a_mano' && v.data.destino === 'erp') return res.status(409).json({ error: 'Esta venta iba a Areben Gestión: no se carga a mano en Gestión Nube. Un admin la descarta y se carga por Areben Gestión › Ventas.', venta: v.data })
        const ahora = new Date().toISOString()
        const resolucion = { tipo: como, por: perfil.name || null, en: ahora, nota, ...(como === 'a_mano' ? { gn_number: gnNumber } : {}) }
        const cambios = como === 'a_mano'
          ? { estado: 'en_gn', gn_number: gnNumber, reintentable: null, en_gn_en: ahora, resolucion, actualizada_en: ahora }
          : { estado: 'descartada', reintentable: null, resolucion, actualizada_en: ahora }
        const up = await sb.from('caja_venta').update(cambios).eq('id', id).eq('estado', 'error').select(COLUMNAS).maybeSingle()
        if (up.error) throw new Error(up.error.message)
        if (!up.data) return res.status(409).json({ error: 'La venta cambió recién. Recargá la Caja.' })
        return res.status(200).json({ venta: up.data })
      }

      if (accion === 'confirmar-transferencia') {
        // B3 (auditoría, 11-oct): una transferencia que el cruce ⛔ ve nunca (la de Caja Gerencia es la cuenta
        // de un particular, ⛔ cae en el MP de la empresa) quedaba sin salida. La confirma un ADMIN con el
        // comprobante (número de operación o lo que lo identifique) y la venta sale a GN como con el cruce.
        // 🔑 V4 (Bruno, 12-oct): en una tienda SIN cuenta de MP conectada (BDI, hasta que la tenga) la confirma la
        // CAJERA de la caja abierta, mirando el comprobante («Transferencia confirmada»): la venta pasa igual por
        // «esperando» para que no se pierda la costumbre. Con la cuenta conectada, sólo el cruce o un admin.
        const id = String(b.id || '')
        if (!UUID.test(id)) return res.status(400).json({ error: 'id inválido.' })
        const admin = esAdmin(perfil)
        let sinCuentaMp = false
        if (!admin) {
          sinCuentaMp = (await usosDe(sb, store)).length === 0
          if (!sinCuentaMp) return res.status(403).json({ error: 'Esta tienda ve las transferencias en Mercado Pago: la confirma el cruce, o un admin a mano.' })
          if (!puedeUsarPOS(await turnoAbierto(), perfil)) return res.status(403).json({ error: 'La confirma la cuenta que tiene la caja abierta, o un admin.' })
        }
        const comprobante = String(b.comprobante ?? '').trim().slice(0, 200)
        if (admin && comprobante.length < 4) return res.status(400).json({ error: 'Falta el comprobante: el número de operación o lo que identifique la transferencia.' })
        const ahora = new Date().toISOString()
        const tom = await sb.from('caja_venta')
          .update({ estado: 'borrador', mp_cruce: admin ? 'admin' : 'cajera', confirmacion: { por: perfil.name || null, en: ahora, comprobante: comprobante || null, ...(sinCuentaMp ? { sinCuentaMp: true } : {}) }, actualizada_en: ahora })
          .eq('id', id).eq('store', store).eq('estado', 'esperando_pago').select(COLUMNAS_ENVIO).maybeSingle()
        if (tom.error) throw new Error(tom.error.message)
        if (!tom.data) {
          const ya = await sb.from('caja_venta').select(COLUMNAS).eq('id', id).eq('store', store).maybeSingle()
          if (ya.error) throw new Error(ya.error.message)
          if (!ya.data) return res.status(404).json({ error: 'La venta no existe.' })
          return res.status(409).json({ error: ya.data.estado === 'cancelada' ? 'La venta está cancelada.' : 'La venta ya no espera la transferencia.', venta: ya.data })
        }
        return res.status(200).json(await enviar(tom.data))
      }

      if (accion === 'cancelar') {
        const id = String(b.id || '')
        if (!UUID.test(id)) return res.status(400).json({ error: 'id inválido.' })
        const ahora = new Date().toISOString()
        const can = await sb.from('caja_venta')
          // `cambio_pago` (Bruno, 12-oct): ⛔ «no llegó», la clienta paga de otra forma y el carrito vuelve al POS.
          .update({ estado: 'cancelada', cancelada_por: perfil.name || null, cancelada_motivo: b.motivo === 'cambio_pago' ? 'cambio_pago' : null, actualizada_en: ahora })
          .eq('id', id).eq('store', store).eq('estado', 'esperando_pago').select(COLUMNAS).maybeSingle()
        if (can.error) throw new Error(can.error.message)
        if (can.data) return res.status(200).json({ venta: can.data })
        // ⛔ estaba esperando: o ya llegó el pago (y salió a GN) o ⛔ existe. ⛔ Se cancela una venta cobrada.
        const ya = await sb.from('caja_venta').select(COLUMNAS).eq('id', id).eq('store', store).maybeSingle()
        if (ya.error) throw new Error(ya.error.message)
        if (!ya.data) return res.status(404).json({ error: 'La venta no existe.' })
        if (ya.data.estado === 'cancelada') return res.status(200).json({ venta: ya.data })
        return res.status(409).json({ error: 'La transferencia ya llegó: la venta está cobrada y no se cancela desde acá.', venta: ya.data })
      }
      return res.status(400).json({ error: 'action inválida (confirmar, reintentar, reintentar-pendientes, cruzar, confirmar-varios, confirmar-otra-cuenta, confirmar-comprobante, confirmar-con-pin, cancelar, resolver, confirmar-transferencia, usar-mp, politica, logo, gift-lote, bajadas, abrir-turno, salida, anular-mov, contar, cerrar-turno, arqueo, recalcular-cierre)' })
    }
    return res.status(405).json({ error: 'Método no permitido' })
  } catch (e) {
    return res.status(500).json({ error: sinSecretos(e && e.message) })
  }
}

const COLUMNAS_ENVIO = `${COLUMNAS}, payload`
/** Cuántas ventas manda el POS por vuelta de `reintentar-pendientes`: cada una puede tardar hasta ~10 s. */
const REINTENTOS_POR_VUELTA = 2
// 🔴 `conteos` y `abierto_por_usuario` son de `sql/migrate-caja-conteos.sql`: sin correrlo, el turno ⛔ carga.
const COLS_MOV = 'id, tipo, monto, motivo, usuario, usuario_cuenta, creado_en, anulado_en, anulado_por, anulado_motivo'
// La revisión de los gastos (sql/migrate-gasto-revision.sql): en la caja chica y en la oficina, las mismas columnas.
const COLS_REVISION = 'revision, revisado_por, revisado_en, revision_motivo, dashboard_gasto_id'
const COLS_OFICINA = `id, store, categoria, detalle, monto, fecha, usuario, usuario_cuenta, creado_en, ${COLS_REVISION}`
const COLS_TURNO = 'id, abierto_en, abierto_por, abierto_por_usuario, fondo, cerrado_en, cerrado_por, contado, esperado, resumen, nota, conteos'
/** Los conteos intermedios que guarda un turno: los últimos. Un turno normal cuenta dos o tres veces. */
const MAX_INTERMEDIOS = 50
const pesos = (n) => `$${Number(n).toLocaleString('es-AR')}`
/** La versión de una lista de `reglas` (promos, productos de feria): cambia si cambia la lista. */
export const versionDe = (reglas, clave) => createHash('sha1').update(JSON.stringify((reglas && reglas[clave]) || [])).digest('hex').slice(0, 12)
/** Lo que vuelve al navegador: ⛔ el payload ni `gift` (tienen el código entero de la tarjeta, que es plata). */
const sinPayload = ({ payload: _p, gift: _g, ...v }) => v
/** El tope de una salida o un aporte: lo que pasa de esto es un error de tipeo. */
const MAX_MOVIMIENTO = 50_000_000
const centavosJs = (n) => Math.round(n * 100) / 100
/** El error del trigger de `sql/migrate-caja-auditoria.sql` (A7): el insert llegó con el turno ya cerrado. */
const turnoCerrado = (e) => /caja_turno_cerrado/.test(String((e && e.message) || ''))

/**
 * Los logos del ticket guardados en `caja_config.ticket_logo`: el de la marca es la fila misma ({ src, ancho,
 * alto }) y el de Stunned (sólo Zattia) va en `.stunned` (Bruno, 12-oct). Al navegador van separados: el de
 * la marca sigue siendo `ticket_logo` para la pantalla de la clienta y el tótem.
 */
/** La URL del logo en el HTML de una Tienda Nube pública, o null. Sólo de la CDN de TN. */
export function logoDeTienda(html) {
  const m = /"logo"\s*:\s*"(https:(?:\\\/|\/){2}[a-z0-9.-]*mitiendanube\.com[^"\s]+)"/i.exec(String(html || ''))
  return m ? m[1].replace(/\\\//g, '/') : null
}

function logosDeFila(fila) {
  const uno = (x) => (x && typeof x.src === 'string' && x.src ? { src: x.src, ancho: Number(x.ancho), alto: Number(x.alto) } : null)
  return { ticket_logo: uno(fila), ticket_logo_stunned: uno(fila && fila.stunned) }
}


/**
 * Las variantes del espejo (`inventario`) que corresponden al código del lector: barcode exacto,
 * barcode normalizado, y SKU — el mismo orden que el chequeo de exhibición (`coincidencias`).
 * Devuelve una entrada por variante (product_id + size_id), con su stock de anoche por si GN ⛔ contesta.
 */
async function variantesDelCodigo(sb, marca, codigo) {
  const COLS = 'product_id, product_name, size_id, size_name, sku, barcode, available_quantity, store_name'
  const nc = normCode(codigo)
  const escapar = (x) => x.replace(/[\\%_]/g, (m) => `\\${m}`)
  const intentos = [
    () => sb.from('inventario').select(COLS).eq('barcode', codigo),
    () => sb.from('inventario').select(COLS).eq('barcode', nc),
    // Robustez (11-oct): el SKU TAL CUAL antes que el normalizado: `normCode` le saca los guiones y
    // `RVE-0047-NG` ⛔ se encontraba nunca por SKU.
    () => sb.from('inventario').select(COLS).ilike('sku', escapar(String(codigo).trim())),
    () => sb.from('inventario').select(COLS).ilike('sku', escapar(nc)),
  ]
  for (const q of intentos) {
    const { data, error } = await q().limit(50)
    if (error) throw new Error(error.message)
    if (data && data.length) return agrupar(data, marca)
  }
  return []
}

async function variantesExactas(sb, marca, productId, sizeId) {
  const COLS = 'product_id, product_name, size_id, size_name, sku, barcode, available_quantity, store_name'
  const { data, error } = await sb.from('inventario').select(COLS).eq('product_id', productId).eq('size_id', sizeId).limit(50)
  if (error) throw new Error(error.message)
  return agrupar(data || [], marca)
}

/**
 * Por nombre y talle: la base filtra por una palabra (la más larga primero) y el resto lo decide
 * `buscar.core.js`. Si esa palabra ⛔ trae nada se prueba la siguiente: `ilike` ⛔ ignora las tildes,
 * y «corazon» ⛔ encuentra «CORAZÓN» (la de al lado sí puede).
 */
async function variantesDelNombre(sb, marca, palabras, armar = filtrarPorNombre, hay = (r) => r.grupos.length > 0) {
  const COLS = 'product_id, product_name, size_id, size_name, sku, barcode, available_quantity, store_name'
  for (const p of ordenParaLaBase(palabras).slice(0, 3)) {
    // 🔴 PostgREST corta en 1.000 filas SIN avisar, y una fila es variante × sucursal: «top» pasaba de
    // largo y la lista salía recortada. Se pagina (hasta 5.000 filas).
    const filas = []
    for (let desde = 0; desde < 5000; desde += 1000) {
      const { data, error } = await sb.from('inventario').select(COLS).ilike('product_name', `%${p}%`)
        .order('product_id').order('size_id').order('store_name').range(desde, desde + 999)
      if (error) throw new Error(error.message)
      filas.push(...(data || []))
      if (!data || data.length < 1000) break
    }
    const r = armar(agrupar(filas, marca), palabras)
    if (hay(r)) return r
  }
  return armar === filtrarPorNombre ? { grupos: [], mas: 0 } : null
}

/** Por variante, con el stock de anoche del Local y del Depósito DE LA MARCA (`ladoDelEspejo`). */
function agrupar(filas, marca) {
  const por = new Map()
  for (const f of filas) {
    const k = `${f.product_id}_${f.size_id}`
    if (!por.has(k)) {
      por.set(k, {
        variante: { product_id: Number(f.product_id), size_id: Number(f.size_id), product_name: f.product_name, size_name: f.size_name, sku: f.sku, barcode: f.barcode },
        espejo: { local: 0, deposito: 0 },
      })
    }
    const lado = ladoDelEspejo(marca, f.store_name)
    if (lado) por.get(k).espejo[lado] += Number(f.available_quantity || 0)
  }
  return [...por.values()]
}

/**
 * En qué estantes del depósito de atrás está el producto (Ubicaciones depósito): «atrás: A1 · A2».
 * ⛔ Frena la venta: si la tabla ⛔ existe o la consulta falla, la Caja simplemente ⛔ lo dice.
 */
async function estantesDe(sb, store, sku) {
  const clave = claveDe(sku)
  if (!clave) return []
  try {
    const { data, error } = await sb.from('ubicacion_local').select('estante').eq('store', store).eq('clave', clave)
    if (error) return []
    return [...new Set((data || []).map((f) => f.estante))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))
  } catch {
    return []
  }
}

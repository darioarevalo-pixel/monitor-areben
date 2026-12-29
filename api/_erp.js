/**
 * ERP (key `erp`): lo que el monitor va construyendo para reemplazar a Gestión Nube. Por ahora una
 * pestaña, Facturación. Entra por `api/datos.js?recurso=erp` (⛔ un archivo de ruta nuevo: el plan
 * Hobby admite 12 funciones).
 *
 * 🔴 PERMISOS POR ROL en el servidor (`puedeErp`; hasta abrir la llave, sólo admin — Bruno, 12-oct: «que lo vean Bruno y Darío» mientras se
 * construye). ⛔ alcanza con esconderlo del menú: acá se pide un CAE.
 *
 *   GET  ?recurso=erp&vista=facturacion&mes=YYYY-MM   el mes: techo, facturado, pendiente, ventas
 *   GET  ?recurso=erp&vista=facturas&mes=YYYY-MM      las facturas del monitor del mes (para el PDF)
 *   POST {recurso:'erp', accion:'facturar', mes, marca, ventaIds}   factura esas ventas (un lote)
 *   POST {recurso:'erp', accion:'nota-credito', facturaId}            anula ENTERA una factura del monitor con NC (ARCA)
 *   POST {recurso:'erp', accion:'nota-debito', facturaId, monto}      SUMA `monto` (IVA incl.) a una factura del monitor con ND (ARCA)
 *   POST {recurso:'erp', accion:'cerrar', mes}                      congela el techo del mes
 *   GET  ?recurso=erp&vista=pedidos-tn&marca=…                      los pedidos de TN abiertos y sin pagar (retienen stock)
 *   GET  ?recurso=erp&vista=conciliacion&tienda=bdi|zattia|stunned&fecha=…  lo que ⛔ cierra contra TN y GN ese día (motor sql/024)
 *   GET  ?recurso=erp&vista=stock-lista&marca=bdi|zattia              la lista de Stock: cada prenda por depósito (`api/_erp-stock.js`)
 *   GET  ?recurso=erp&vista=cargar-venta&marca=…  ·  POST { accion: 'cargar-venta' }   Ventas › Cargar venta (`api/_erp-cargar.js`, sólo admin)
 *   GET  ?recurso=erp&vista=gastos&marca=bdi|zattia&linea=…&desde&hasta&prueba=0|1   Gastos comerciales de UNA línea (sólo admin; `api/_erp-gastos.js`)
 *   POST { accion: 'registrar-gasto', marca, fecha, tipo, monto, detalle, cuenta?, prueba }                  cargar un gasto a mano (sólo admin)
 *   GET  ?recurso=erp&vista=empujes-stock&marca=bdi|zattia|stunned    los últimos envíos de stock a TN de esa tienda (sólo admin; `api/_erp-empuje-stock.js`)
 *   POST { accion: 'mandar-stock', marca }                                                                  mandar el stock del ERP a TN, la tienda entera (sólo admin; SECO hasta `STOCK_TN_MANDA`)
 *   GET  ?recurso=erp&vista=cobros&marca=bdi|zattia&desde&hasta&prueba=0|1   Ventas › Cobros: `cobrosDe` del motor (`api/_erp-cobros.js`)
 *   GET  ?recurso=erp&vista=ventas-producto&marca=bdi|zattia&desde&hasta  Ventas › Por producto: renglones del espejo de GN (`api/_erp-por-producto.js`)
 *   GET  ?recurso=erp&vista=productos-lista&marca=bdi|zattia          la lista de Productos: uno por fila (`api/_erp-productos.js`)
 *   GET  ?recurso=erp&vista=movimientos&marca=…&desde=…&hasta=…     Stock › Movimientos: cada fila del libro (`api/_erp-stock.js`)
 *   GET  ?recurso=erp&vista=transferencias&marca=…                    Stock › Transferencias: cada una con su paso (`api/_erp-stock.js`)
 *   GET  ?recurso=erp&vista=comparacion&marca=…                       Stock › Comparación: el ERP contra Tienda Nube (`api/_erp-stock.js`)
 *   GET  ?recurso=erp&vista=clientes-lista&marca=bdi|zattia           Clientes: uno por fila (`api/_erp-clientes.js`)
 *   GET  ?recurso=erp&vista=cliente-ficha&marca=…&clave=…             la ficha de un cliente: compras y cuenta corriente
 *   GET  ?recurso=erp&vista=cuentas-corrientes&marca=…&prueba=0|1     Cuenta corriente: una fila por cliente × línea
 *   GET  ?recurso=erp&vista=cuenta-cliente&marca=…&cliente=…&linea=…  su estado y el mayor (desde/hasta) con su CSV
 *   GET  ?recurso=erp&vista=cuenta-panel&gnId=…&tel=…&prueba=0|1      la cuenta del cliente del chat (panel de WhatsApp, BDI)
 *   POST { accion: 'anotar-whatsapp' | 'sacar-whatsapp', … }           las personas que compran por la empresa (panel)
 *   GET  ?vista=clientes-panel&q=… · POST { accion: 'cliente-nuevo-panel' }   «¿Es de un cliente que ya tenés?» / «Es nuevo»
 *   GET  ?vista=pedidos-panel&cliente=…&tel=… · pedido-panel&id=… · pedido-productos&id=…&q=… · preparados-sin-pagar · pedidos-sin-cliente · estado-pedidos-panel&numeros=… · pedidos-abiertos-panel   el pedido mayorista en el panel
 *   POST { accion: 'pedido-entrar' | 'pedido-cambiar' | 'pedido-a-preparar' | 'pedido-anular' | 'pedido-envio', pedidoId, … }  (VENTA_MAYORISTA_REAL)
 *   POST { accion: 'poner-credito', marca, clienteId, credito, tope?, dias? }   marcar o sacar el crédito (permiso cuentas)
 *   GET  ?vista=pagos-agendados[&numero=…] · POST { accion: 'agendar-pagos', numero, cuotas: [{ fecha, monto }], base }   fechas de pago de un pedido
 *   POST { accion: 'poner-contacto', marca, clienteId, whatsapp?, email? }       cargar o corregir el contacto (sólo admin)
 *   GET  ?recurso=erp&vista=inicio-resultado&marca=bdi|zattia[&mes=AAAA-MM]   Inicio: vendido, costo y margen del mes, o de uno de antes (`api/_erp-inicio.js`)
 *   GET  ?recurso=erp&vista=stock&marca=bdi|zattia&q=texto            busca prendas (SKU, código, nombre)
 *   GET  ?recurso=erp&vista=precio&marca=…&producto=ID                precio por lista y costo del producto, con GN y TN al lado
 *   POST {recurso:'erp', accion:'cargar-precio'|'cargar-costo', marca, producto, monto, lista?, desde?, motivo?, proveedor?, proveedorId?}
 *   POST {recurso:'erp', accion:'soltar-precio', marca, producto, lista, motivo?}   el precio cargado de una lista vuelve a seguir (018)
 *   GET  ?recurso=erp&vista=proveedores&marca=…&q=…                  los proveedores del ERP (sql/013) para elegir en el costo
 *   POST {recurso:'erp', accion:'guardar-proveedor', marca, nombre, cuit?}   alta a mano de un proveedor
 *   GET  ?recurso=erp&vista=stock&marca=…&producto=ID&talle=ID       el libro y GN de esa prenda, con historial
 *   GET  ?recurso=erp&vista=historial-prenda&marca=…&producto=ID&talle=ID   «Movimientos» de la prenda, como tabla (`lib/erp/historial-prenda.core.js`)
 *   GET  ?recurso=erp&vista=ventas&marca=…&q=nº|cliente&desde&hasta    busca ventas propias (las del motor)
 *   GET  ?recurso=erp&vista=venta&marca=…&id=UUID                      la ficha: prendas, pagos, factura, estado
 *   POST {recurso:'erp', accion:'anular', marca, ventaId, motivo, devolucion:{forma}, cliente?}  anula una venta propia (por el motor, §17)
 *   POST {recurso:'erp', accion:'resolver-vuelta', marca, ventaId, recibidas, deposito, motivo}  «A recibir»: Recibir / No volvió (Bruno 12-dic)
 *   POST {recurso:'erp', accion:'confirmar-vuelta', marca, ventaId}    la prenda de una anulada a desarmar/recibir volvió (§17)
 *   GET  ?recurso=erp&vista=saldo&marca=…&doc=DNI                      el saldo a favor de la clienta (el de prueba)
 *   GET  ?recurso=erp&vista=clientas&marca=…&q=CUIT|nombre[&linea=…]    las fichas de clientas (factura A en la Caja; con línea, el ⌘K)
 *   POST {recurso:'erp', accion:'cambiar', marca, id, ventaId, devueltas, items, pagos, total, desde?, pago?, comprobante?, cliente?}
 *        el cambio en el local: cobra la diferencia con el descuento de la forma de pago y, con transferencia,
 *        contesta `esperando` hasta que llega el pago (la pantalla repite el MISMO pedido)
 *   POST {recurso:'erp', accion:'facturar-venta', marca, ventaId, clase:'A'|'B', doc?, nombre?, condicion?, razonSocial?, domicilio?, reimprimir?}
 *   POST {recurso:'erp', accion:'refacturar-venta', marca, ventaId, clase, doc?, …, simular?}   «Facturar a otra empresa»: NC de la vigente + factura nueva
 *   POST {recurso:'erp', accion:'facturar-cambio', marca, ventaId, simular?}   NC por lo devuelto + factura por lo nuevo
 *        la factura A PEDIDO de una venta propia (la Caja): una, con su CAE, y atada a la venta en el motor
 *   POST {recurso:'erp', accion:'nota-credito-venta', marca, ventaId}  la NC de una venta propia ANULADA con factura
 *   GET  ?recurso=erp&vista=reglas&marca=…                             las reglas comerciales (motor sql/016) + Agenda + Caja
 *   POST {recurso:'erp', accion:'guardar-regla'|'sembrar-reglas'|'simular-reglas'|'prender-caja-reglas', marca, …}   `api/_erp-reglas.js`
 *   GET  ?recurso=erp&vista=rutas&marca=…                              las cuentas de cobro: qué cuenta recibe cada medio (motor sql/019-020)
 *   POST {recurso:'erp', accion:'poner-ruta', marca, linea?, canal, medio, cuenta_real_id, …}   `api/_erp-rutas.js`
 *   GET  ?recurso=erp&vista=redondeo&marca=…                           a cuánto se redondea el precio de cada canal (motor sql/029)
 *   POST {recurso:'erp', accion:'reintentar-entregas', marca}        vuelve a cobrar las entregas de Logística sin cobrar (`api/_erp-cobros.js`)
 *   POST {recurso:'erp', accion:'poner-redondeo', marca, linea?, canal, paso, modo, desde?}   `api/_erp-redondeo.js`
 *   GET  ?recurso=erp&vista=vinculos|vinculos-buscar&marca=…&tienda=…    y POST accion:'poner-vinculo'   `api/_erp-vincular.js`
 *   GET  ?recurso=erp&vista=ingresos-productos|ingresos-excepcional&marca=bdi|zattia          y POST accion:'importar-ingresos'|'importar-ingresos-excepcional'   `api/_erp-ingresos-productos.js`
 *   GET  ?recurso=erp&vista=estructura&marca=…   Configuración › Cuentas y Marcas, depósitos y puntos de venta (`api/_erp-estructura.js`, sólo lee)
 *   GET  ?recurso=erp&vista=ajustes&linea=bdi|zattia|stunned           los ajustes de stock (motor sql/026) + la lista «A contar»
 *   POST {recurso:'erp', accion:'crear-ajuste'|'aprobar-ajuste'|'descartar-ajuste'|'eliminar-ajuste', linea, …}   `api/_erp-ajustes.js`
 *   GET  ?recurso=erp&vista=corte&marca=…   ¿la línea ya cortó? (`erp_corte`)
 *   GET  ?recurso=erp&vista=transferencias-doc&marca=…   las transferencias como DOCUMENTO del motor (sql/034) + lo en tránsito
 *   POST {recurso:'erp', accion:'transferencia-crear'|'-armar'|'-enviar'|'-recibir'|'-cancelar', linea, …}   `api/_erp-transferencia.js`
 *   GET  ?recurso=erp&vista=salidas&marca=…   las salidas con vuelta (fotos, producción) del motor (sql/048)
 *   POST {recurso:'erp', accion:'salida-crear'|'-devolver'|'-cerrar'|'-cancelar', linea, …}   `api/_erp-salida.js`
 *   GET  ?recurso=erp&vista=depositos&marca=stunned   los depósitos con activo y unidades (el Evento, motor sql/058)
 *   POST {recurso:'erp', accion:'deposito-activar'|'deposito-desactivar', linea, deposito}   `api/_erp-depositos.js`
 *   GET  ?recurso=erp&vista=producto-historial&marca=…&productId=…   quién cambió qué en un producto (sql/037)
 *   POST {recurso:'erp', accion:'producto-editar'|'variante-editar'|'variante-agregar', marca, productId, …}   `api/_erp-catalogo.js` (sólo admin)
 *   GET  ?recurso=erp&vista=roles                                       los roles de cada permiso (defecto + guardados) · POST poner-roles / restablecer-roles (`api/_erp-permisos-rol.js`)
 *   GET  ?recurso=erp&vista=permisos                                   lo que el perfil puede en el ERP, por marca (`permisosErp`)
 *
 * El monto de cada factura lo rearma el SERVIDOR con los cobros: del navegador sólo viajan los ids.
 * Contra qué ARCA se factura lo decide `ambienteDeEntorno` (homologación por defecto).
 */
import { createClient } from '@supabase/supabase-js'
import { exigirUsuario, padronParaEncargadas } from './_auth.js'
import { aprobacionesDeMarca, esAdmin, perfilVistoComo, permisoErpDe, permisosErp, puedeErp } from '../lib/permisos.core.js'
import { reglasDelLibro } from './_erp-chequeo-libro.js'
import { ETIQUETA_LINEA, baseDeLinea, skuParaLinea } from '../lib/lineas.core.js'
import { lineaEnErp, lineasEnErp } from '../lib/erp/corte.core.js'
import { lineaDelRenglon, marcaDelCambio } from '../lib/caja/corte-caja.core.js'
import { cortesDe } from './_erp-corte.js'
import { SQL_CTE_LINEA_GN, lineasDeVenta } from '../lib/erp/linea-gn.core.js'
import { fechaLocal } from '../lib/caja/gn.core.js'
import { cfgDeMarca } from './_recepciones-base.js'
import { leerTodo } from '../lib/supabase/paginar.core.js'
import { armarHistorial } from '../lib/erp/historial-prenda.core.js'
import { SIN_ARCA, arcaConectado, baseFacturacion, clienteArcaDelEntorno, repoFacturas } from './_facturacion.js'
import { CBTE, COND_IVA, DOC, ambienteDeEntorno, cuitValido, ptoVtaDe } from '../motor/arca/arca.core.js'
import { techoDelMes } from '../motor/arca/techo.core.js'
import { claveVenta, resumenDelMes, ventasParaFacturar } from '../motor/arca/mes.core.js'
import { RENGLON_PAGO, SQL_CUENTAS_SIN_PLATA, SQL_FICHAS_ERP, SQL_PAGOS_A_CUENTA_ERP, cobrosDeVentasErp, esPagoACuenta } from '../lib/erp/facturacion-erp.core.js'
import { POR_PEDIDO, facturarLote } from '../motor/arca/lote.core.js'
import { diaArgentino } from '../lib/envios/portal.core.js'
import { stockDeVariante } from '../lib/erp/stock.core.js'
import { TOPE_FILAS, pedidoDeBusqueda, prendasEncontradas } from '../lib/erp/buscar-prenda.core.js'
import { leerFecha } from '../lib/erp/dia.core.js'
import { armarConciliacion, TIENDAS as TIENDAS_CONCILIACION } from '../lib/erp/conciliacion.core.js'
import { entradaInvalida } from '../lib/erp/entrada.core.js'
import { NO_SIN_PAGAR, STATUS_POR_COBRAR, armarPedidosSinPagar, cobradosEnGN } from '../lib/erp/pedidos-tn.core.js'
import { ARMADO, DEVUELTA } from '../motor/venta/pago-tn.mjs'
import { aLaListaDeLaCaja } from '../motor/venta/armar.mjs'
import { esEntregadoSinCobrarTN } from '../motor/venta/pago-tn.mjs'
import { armarPrecioDeProducto, leerCarga, leerSoltar, lineaDelProducto, sinCostos } from '../lib/erp/precio.core.js'
import { configPg } from '../lib/pg.core.js'
import { armarFicha, bonificarNuevas, cambiadasDe, devolucionDeFicha, cobroDelCambio, nuevasDelCambio, diferenciaDeCambio, diferenciaDeCambioSuelto, filaDeVenta, repartirCopia, leerAnular, leerBusqueda, leerCambiar, listaEnGN, rangoDeDias, textoDelMotor } from '../lib/erp/venta.core.js'
import { marcaDeCaja } from '../lib/caja/marcas.core.js'
import { cobroCambioParaLaFicha, corregirCobroCambioErp } from './_erp-cobro-cambio.js'
import { cancelarConCaja, cierreDeLaVenta, conAjusteDeCaja } from './_erp-ajuste-cierre.js'
import { corregirDescuentoErp, descuentosParaLaFicha } from './_erp-descuento.js'
import { anotarAnuladaDelErp } from '../lib/caja/anulada-erp.core.js'
import { NC_DESDE_LA_VENTA, receptorDeFicha as receptorDeLaFicha, envioDeVenta, totalAFacturar, armarFacturaDelCambio, claveDeFactura, esDeVentaPropia, clavesDeFactura, distintaDeLaPedida, leerFacturar, mesDeVenta, opcionDeCondicion, puedeFacturar, puedeFacturarCambio, puedeHacerNC, renglonesDeVenta, ultimaFacturaAtada, claveDeRefactura, vivasYAcreditadas, puedeRefacturar } from '../lib/erp/factura.core.js'
import { cruzarTransferencia, pagoParaAtar, pagosRecientes, sumarCobros } from '../lib/pagos-recibidos/core.core.js'
import { cuentaRealDe, mailAlerta, pasoLaEspera, titularDe } from '../lib/caja/otra-cuenta.core.js'
import { pagosSinCajaGerencia } from '../lib/caja/motor.core.js'
import { pedirAvisoInterno } from '../lib/mailer/aviso.core.js'
import { medioDeCuenta } from '../lib/caja/core.core.js'
import { feriaDeCampanias, reglasDeHoy, reglasGuardadas } from './_caja-reglas.js'
import { cortesDeCaja } from './_caja-corte.js'
import { enviarTicketA } from '../lib/caja/ticket-mail.core.js'
import { COLUMNAS_VENTA } from '../lib/caja/enviar.core.js'
import { conjuntosDeCaja } from './_caja-motor.js'
import { detalleDeConjuntos, exigirConjuntos, piezasSueltas, tallesDeParte } from '../lib/caja/conjuntos.core.js'
import { cuentasDe, pagosDelDia, usosDe } from './_pagos-recibidos.js'
import { ANTES_MANUAL_MS, RECIENTES_CAJA, RECIENTES_SUMAR, diasDelCruce } from '../lib/caja/cruce.core.js'
import { guardarReglaErp, prenderCajaErp, reglasDeMarca, sembrarReglasErp, simularReglasErp } from './_erp-reglas.js'
import { ponerRedondeoErp, redondeoDeMarca } from './_erp-redondeo.js'
import { buscarVariantesVinculo, ponerVinculoErp, vinculosDeTienda } from './_erp-vincular.js'
import { importarDeIngresosErp, productosDeIngresos } from './_erp-ingresos-productos.js'
import { ponerRutaErp, rutasDeMarca } from './_erp-rutas.js'
import { estructuraDeMarca } from './_erp-estructura.js'
import { configuracionDeMarcas, interruptoresDeMarcas, ponerInterruptorErp } from './_erp-interruptores.js'
import { autorizarConPin, encargadasErp, pinesErp, ponerPinErp, quitarPinErp, verificarPinErp } from './_erp-pin.js'
import { actividadTokenErp, crearTokenErp, editarTokenErp, probarTokenErp, regenerarTokenErp, revocarTokenErp, tokensErp } from './_erp-tokens.js'
import { ponerRolesErp, restablecerRolesErp, rolesGuardadosDeMarcas, vistaRoles } from './_erp-permisos-rol.js'
import { ajustarLocalErp, ajustesDeLinea, crearAjusteErp, eliminarAjusteErp, resolverAjusteErp } from './_erp-ajustes.js'
import { accionDeTransferencia, documentosDeLinea } from './_erp-transferencia.js'
import { transferenciaEnErp } from './_repo-documento.js'
import { ACCIONES as ACCIONES_TRANSFERENCIA } from '../lib/erp/transferencia-doc.core.js'
import { accionDeSalida, salidasDeLinea } from './_erp-salida.js'
import { ACCIONES_DEPOSITO, accionDeDeposito, depositosDeLinea } from './_erp-depositos.js'
import { ACCIONES as ACCIONES_SALIDA } from '../lib/erp/salida.core.js'
import { accionDeCatalogo, historialDeProducto } from './_erp-catalogo.js'
import { ACCIONES as ACCIONES_CATALOGO } from '../lib/erp/catalogo-edicion.core.js'
import { anularPagoCuentaErp, corregirSaldoInicialErp, precioACuentaErp, cobrarCuentaErp, cobrarPedidoErp, cobrarVentaErp, cobrosDeVentaErp, conectarPagoErp, corregirMedioErp, corregirMontoErp, corregirPrecioErp, corregirProductosErp, editarVentaErp, extraDeVenta, historialPedidoErp, buscarEnVentas, listaDeVentas, notaDeVentaErp, ventasAnteriores } from './_erp-ventas.js'
import { cambiosEnvioDe, cancelarCambioEnvioErp, crearCambioEnvioErp, datosCambioEnvio } from './_erp-cambio-envio.js'
import { ACCIONES_CAMBIO_PLATA, accionDelCambio, pagosDelCambio } from './_erp-cambio-envio-plata.js'
import { alDepositoDe, conRetiros, frenoDelRetiro, ventaDelCB } from './_erp-retiro-local.js'
import { MARCAS_CAMBIO_ENVIO, veCambioEnvio, ventaFueraDePlazo, veRetiro } from '../lib/erp/cambio-envio.core.js'
import { ACCIONES_NO_ENCONTRADO, accionNoEncontrado, noEncontradoDe } from './_erp-no-encontrado.js'
import { ACCIONES_FALLA, accionFalla, datosFallaEnvio, fallasEnvioDe } from './_erp-falla-envio.js'
import { crearRedespachoErp, datosRedespacho, reclamoRedespachoErp } from './_erp-redespacho.js'
import { veRedespacho } from '../lib/erp/redespacho.core.js'
import { ACCIONES_DEVOLUCION, accionDevolucion, datosDevolucion, devolucionesDe } from './_erp-devolucion.js'
import { veDevolucion } from '../lib/erp/devolucion.core.js'
import { accionRecibir, datosRecibir, productosDelPedido } from './_erp-posventa-recibir.js'
import { ACCIONES_POSVENTA, accionPosventa, datosPosventa, datosPosventaCerradas, preguntarAlCorreo } from './_erp-posventa.js'
import { MARCAS_FALLA_ENVIO, veFallaEnvio } from '../lib/erp/falla-envio.core.js'
import { aplicarCambioTN, cotizarCambioTN, datosCambioTN } from './_erp-cambio-tn.js'
import { cancelarVentaPropia, registrarDevolucionPropia } from './_erp-cancelar.js'
import { pagosDeCorreccion, ACCIONES_DIFERENCIA, accionDeDiferencia, pagosDeLaDiferencia, ventasConPagoPosible } from './_erp-diferencia.js'
import { pagosDeDiferencias } from './_pagos-diferencias.js'
import { comparacionConTiendas, listaDeMovimientos, listaDeStock, listaDeTransferencias, pedidosParaStock, resolverPaqueteErp } from './_erp-stock.js'
import { listaDeProductos } from './_erp-productos.js'
import { anotarWhatsappPanel, bcraDelPanel, clienteNuevoPanel, clientesDelPanel, cuentaDeCliente, cuentaDelPanel, cuentasDeLaMarca, libroDePruebaDelPanel, sacarWhatsappPanel, fichaDeCliente, listaDeClientes, ponerContactoCliente, ponerCreditoCliente, sqlClienteDeGn, sqlClienteDeLinea } from './_erp-clientes.js'
import { conFacturacion, enviarFacturaPanel, facturaLibrePanel, facturarPedidoPanel, facturasDeClientePanel, padronDelPanel, partePedidoPanel, repoConExtras } from './_erp-factura-mayorista.js'
import { accionMayorista, catalogoMayorista, clientesMayorista, pedidoMayorista, pedidosMayorista } from './_erp-mayorista.js'
import { puedeAnularPedido } from '../lib/crm/anular-pedido.core.js'
import { ACCIONES_PEDIDO, accionDePedido, estadoDePedidosDelPanel, pedidoDelPanel, pedidosAbiertosDelPanel, pedidosDelPanel, pedidosSinClienteDelPanel, preparadosSinPagarDelPanel, productosParaElPanel } from './_erp-pedido.js'
import { resultadoDelMes } from './_erp-inicio.js'
import { ventasPorProducto } from './_erp-por-producto.js'
import { cobrosDelPeriodo, reintentarEntregasErp } from './_erp-cobros.js'
import { accionDeCheque, carteraDeCheques } from './_erp-cheques.js'
import { gastosDelPeriodo, registrarGastoErp } from './_erp-gastos.js'
import { empujesDeStock, mandarStock } from './_erp-empuje-stock.js'
import { cargarVentaManual, datosParaCargar } from './_erp-cargar.js'
import { enArreglo } from '../lib/erp/a-recibir.core.js'

const MARCAS = ['bdi', 'zattia']

/**
 * 🔑 La línea que pide una pantalla del ERP (Bruno, 30-oct: «cada marca ve sus propias ventas»). BDI no tiene líneas; en Zattia
 * es OBLIGATORIA (`zattia` | `stunned`): sin ella la vista contestaba las dos sumadas y nadie se enteraba ⇒ `null` = 400.
 */
export const lineaDelPedido = (marca, linea) => (marca === 'bdi' ? 'bdi' : marca === 'zattia' && (linea === 'zattia' || linea === 'stunned') ? linea : null)
const SIN_LINEA = { status: 400, error: 'Falta la línea (Zattia o Stunned).' }
/** Desde este monto la factura B pide DNI (ARCA). ⚠️ Confirmar con el contador antes de producción. */
export const UMBRAL_IDENTIFICAR = 10_000_000

const finDeMes = (mes) => {
  const [y, m] = mes.split('-').map(Number)
  return `${mes}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`
}

/** Días que ARCA deja ir para atrás a una factura de SERVICIOS (concepto 2, RG 4291). */
export const DIAS_SERVICIOS = 10

/**
 * La fecha de cierre de un mes que ya terminó: su último día, si hoy está a ⛔ más de 10 días (ARCA). Devuelve la fecha y el
 * período del servicio, o `{ error }` si no se puede (mes en curso o futuro, o ya pasaron los 10 días).
 * @param {string} mes 'YYYY-MM' @param {string} hoy 'YYYY-MM-DD'
 */
export function fechaDeCierre(mes, hoy) {
  if (!/^\d{4}-\d{2}$/.test(String(mes || '')) || !(mes < hoy.slice(0, 7))) return { error: 'La fecha de cierre es sólo para un mes que ya terminó.' }
  const fin = finDeMes(mes)
  const dias = Math.round((Date.parse(hoy) - Date.parse(fin)) / 86_400_000)
  if (dias > DIAS_SERVICIOS) return { error: `Ya pasaron ${dias} días del cierre: ARCA deja facturar servicios hasta ${DIAS_SERVICIOS} días para atrás.` }
  return { fecha: fin, dias, servicio: { desde: `${mes}-01`, hasta: fin, vtoPago: fin } }
}

export function ambienteSeguro() {
  try { return { ambiente: ambienteDeEntorno(process.env) } } catch (e) {
    console.error('[erp] facturación no disponible:', e.message)
    return { ambiente: null, error: 'Facturación no disponible.' }
  }
}

/**
 * La LÍNEA de cada venta de GN de Zattia, para facturar (Bruno, 30-oct: «cada marca ve sus propias ventas»): una venta es UNA
 * factura ⇒ de Stunned sólo si TODOS sus renglones son STU (criterio `factura` de `lib/erp/linea-gn.core.js`); la mixta y la que
 * ⛔ tiene renglones, de Zattia. `venta_detalles` ⛔ trae SKU: sale de `productos` con `skuParaLinea` (respaldo del proveedor).
 * @returns {Promise<Map<string, 'zattia' | 'stunned'>>} id de la venta → línea
 */
export async function lineasDeVentasGN(b, ids) {
  const nums = [...new Set(ids.map(String))].filter((id) => /^\d+$/.test(id))
  const skus = new Map(nums.map((id) => [id, []]))
  const productos = new Set()
  const renglones = []
  for (let i = 0; i < nums.length; i += 300) {
    const d = await leerTodo(b, 'venta_detalles', (q) => q.select('id, sale_id, product_id').in('sale_id', nums.slice(i, i + 300)).order('id'))
    for (const r of d) { renglones.push(r); if (r.product_id != null) productos.add(Number(r.product_id)) }
  }
  const pids = [...productos]
  const skuDe = new Map()
  for (let i = 0; i < pids.length; i += 200) {
    const ps = await leerTodo(b, 'productos', (q) => q.select('id, sku, proveedor').in('id', pids.slice(i, i + 200)).order('id'))
    for (const p of ps) skuDe.set(String(p.id), skuParaLinea(p))
  }
  for (const r of renglones) skus.get(String(r.sale_id))?.push(skuDe.get(String(r.product_id)) ?? null)
  return new Map([...skus].map(([id, s]) => [id, lineasDeVenta(s, 'factura')[0]]))
}

/** Todo lo que hace falta para mostrar (o facturar) un mes. */
export async function leerMes(mes) {
  const sb = baseFacturacion()
  const { ambiente, error: errorAmbiente } = ambienteSeguro()
  const desde = `${mes}-01`, hasta = finDeMes(mes)

  const [cuentas, periodo] = await Promise.all([
    leerTodo(sb, 'cuentas_cobro', (q) => q.select('nombre, tipo')),
    sb.from('facturacion_mes').select('*').eq('mes', mes).maybeSingle(),
  ])
  if (periodo.error) throw new Error(`facturacion_mes: ${periodo.error.message}`)
  const tipos = new Map(cuentas.map((c) => [c.nombre, c.tipo]))

  // Cobros del mes y facturas de GN, de la base de cada marca.
  /** @type {Map<string, string>} `marca:venta` → línea */
  const lineaGN = new Map()
  // Lo cobrado por las ventas del ERP (una línea cortada ⛔ llega a `ventas_cobros`). Sin poder leerlo FRENA: un tope sin esas
  // ventas parecería bueno y sería menor, y cerrar el mes lo dejaría fijo.
  /** @type {Map<string, { numero: string|null, cliente: string|null }>} `marca:venta` → lo que se muestra */
  const datosErp = new Map()
  const soloTope = new Set()
  const yaFacturadasErp = new Set()
  const delErp = await Promise.all(MARCAS.map(async (marca) => {
    const leido = await conMotor(marca, 'La facturación de las ventas de Areben Gestión', async (db) => {
      const { cobrosPropios } = await import('../motor/venta/facturar.mjs')
      const { cobros: propios, cambios } = await cobrosPropios(db, mes)
      const ids = [...new Set(propios.map((c) => c.venta_id))]
      const [fichas, pagos, sinPlata] = await Promise.all([
        ids.length ? db.query(SQL_FICHAS_ERP, [ids]) : { rows: [] },
        db.query(SQL_PAGOS_A_CUENTA_ERP, [mes]),
        db.query(SQL_CUENTAS_SIN_PLATA),
      ])
      return { propios, cambios, fichas: fichas.rows, pagos: pagos.rows, sinPlata: sinPlata.rows.map((r) => r.nombre) }
    })
    if (leido.error) throw new Error(leido.error)
    const e = cobrosDeVentasErp(marca, leido)
    for (const id of e.facturadas) yaFacturadasErp.add(claveVenta(marca, id))
    for (const [id, l] of e.lineas) lineaGN.set(claveVenta(marca, id), l)
    for (const [id, d] of e.datos) datosErp.set(claveVenta(marca, id), d)
    for (const id of e.soloTope) soloTope.add(claveVenta(marca, id))
    return e.cobros
  }))
  const porMarca = await Promise.all(MARCAS.map(async (marca) => {
    const { url, key } = cfgDeMarca(marca)
    const b = createClient(url, key)
    const cobros = await leerTodo(b, 'ventas_cobros', (q) => q.select('venta_id, fecha, cuenta, monto').gte('fecha', desde).lte('fecha', hasta).order('venta_id').order('n'))
    const facturasGNDelMes = await leerTodo(b, 'ventas_factura_gn', (q) => q.select('venta_id, monto').gte('fecha', desde).lte('fecha', hasta).order('venta_id'))
    // Una venta cobrada este mes pudo facturarse en GN en OTRO mes: se busca por id, ⛔ por fecha.
    const ids = [...new Set(cobros.map((c) => c.venta_id))]
    const conFacturaGN = new Set()
    for (let i = 0; i < ids.length; i += 300) {
      const { data, error } = await b.from('ventas_factura_gn').select('venta_id').in('venta_id', ids.slice(i, i + 300))
      if (error) throw new Error(`ventas_factura_gn (${marca}): ${error.message}`)
      for (const f of data) conFacturaGN.add(claveVenta(marca, f.venta_id))
    }
    // Cada venta con su línea (Zattia o Stunned); en BDI, la marca.
    const lineas = marca === 'zattia' ? await lineasDeVentasGN(b, [...ids, ...facturasGNDelMes.map((f) => f.venta_id)]) : new Map()
    for (const [id, l] of lineas) lineaGN.set(claveVenta(marca, id), l)
    return {
      cobros: cobros.map((c) => ({ ...c, marca })),
      facturasGN: facturasGNDelMes.map((f) => ({ ...f, marca })),
      conFacturaGN,
    }
  }))

  const facturasMonitor = ambiente
    ? await leerTodo(sb, 'facturas', (q) => q.select('marca, venta_id, tipo, total, estado, mes').eq('ambiente', ambiente).neq('estado', 'rechazada').order('creado_en'))
    : []
  const yaFacturadas = new Set([...porMarca.flatMap((p) => [...p.conFacturaGN]), ...yaFacturadasErp])
  for (const f of facturasMonitor) if (f.tipo === CBTE.FACTURA_A || f.tipo === CBTE.FACTURA_B) yaFacturadas.add(claveVenta(f.marca, f.venta_id))

  const cobros = [...porMarca.flatMap((p) => p.cobros), ...delErp.flat()]
  const calculado = techoDelMes(cobros, tipos, mes)
  const cerrado = periodo.data?.estado === 'cerrado'
  const techo = cerrado ? Number(periodo.data.techo) : calculado.total
  const resumen = resumenDelMes({
    techo,
    facturasGN: porMarca.flatMap((p) => p.facturasGN),
    facturasMonitor: facturasMonitor.filter((f) => f.mes === mes),
  })
  const lineaDe = (marca, id) => (marca === 'bdi' ? 'bdi' : lineaGN.get(claveVenta(marca, id)) ?? 'zattia')
  return {
    sb, ambiente, errorAmbiente, tipos, cobros, yaFacturadas, calculado,
    periodo: periodo.data || null, resumen, lineaDe, datosErp,
    ventas: ventasParaFacturar(cobros, tipos, mes, yaFacturadas)
      .filter((v) => !soloTope.has(claveVenta(v.marca, v.ventaId)))
      .map((v) => ({ ...v, linea: lineaDe(v.marca, v.ventaId) })),
  }
}

/**
 * Lo que la PANTALLA de Facturación muestra además del mes (🎨 Diseño 7): el Nº y la clienta de GN de cada venta sin
 * factura, y las facturas de GN del mes (`ventas_factura_gn`, por el día de la VENTA). Sólo lectura: ⛔ entra en
 * `facturarVentas` ni en el tope.
 */
async function vistaDeFacturacion(mes, ventas, lineaDe, datosErp) {
  const desde = `${mes}-01`, hasta = finDeMes(mes)
  const porMarca = await Promise.all(MARCAS.map(async (marca) => {
    const { url, key } = cfgDeMarca(marca)
    const b = createClient(url, key)
    const gn = await leerTodo(b, 'ventas_factura_gn', (q) => q.select('venta_id, numero, tipo, cae, estado, fecha, monto').gte('fecha', desde).lte('fecha', hasta).order('venta_id'))
    const ids = [...new Set([...ventas.filter((v) => v.marca === marca).map((v) => v.ventaId), ...gn.map((f) => String(f.venta_id))])].filter((id) => /^\d+$/.test(id))
    const datos = new Map()
    for (let i = 0; i < ids.length; i += 300) {
      const { data, error } = await b.from('ventas').select('id, number, client_name').in('id', ids.slice(i, i + 300))
      if (error) throw new Error(`ventas (${marca}): ${error.message}`)
      for (const v of data) datos.set(String(v.id), { numero: v.number != null ? String(v.number) : null, cliente: v.client_name || null })
    }
    return { marca, gn, datos }
  }))
  const de = (marca, id) => datosErp.get(claveVenta(marca, id)) ?? porMarca.find((p) => p.marca === marca)?.datos.get(String(id)) ?? { numero: null, cliente: null }
  return {
    ventas: ventas.map((v) => ({ ...v, ...de(v.marca, v.ventaId) })),
    facturasGN: porMarca.flatMap((p) => p.gn.map((f) => ({
      marca: p.marca, linea: lineaDe(p.marca, f.venta_id), ventaId: String(f.venta_id), numero: f.numero, tipo: f.tipo, cae: f.cae, estado: f.estado, fecha: f.fecha,
      monto: Number(f.monto), venta: de(p.marca, f.venta_id),
    }))),
  }
}

/**
 * Factura esas ventas de una marca (un lote). Devuelve `{ status, error }` si no se puede, o el
 * resultado del lote. Exportada para la prueba de punta a punta contra homologación.
 */
export async function facturarVentas({ mes, marca, linea, ventaIds, usuario, alCierre = false }) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  // «Con fecha de cierre» (Darío + el contador, 9-dic-2026): las facturas de un mes que ya terminó salen con el ÚLTIMO día de ese
  // mes, como SERVICIOS (concepto 2), que ARCA deja hasta 10 días atrás. Sin esto salen con la fecha de hoy, como siempre.
  const hoyDia = diaArgentino(Date.now())
  const cierre = alCierre ? fechaDeCierre(mes, hoyDia) : null
  if (cierre?.error) return { status: 409, error: cierre.error }
  // 🔴 El lote es de UNA línea (30-oct): una venta de Stunned en el lote de Zattia salía con el PV de Zattia.
  const l = lineaDelPedido(marca, linea)
  if (!l) return SIN_LINEA
  const pedidos = [...new Set((Array.isArray(ventaIds) ? ventaIds : []).map(String))]
  if (!pedidos.length) return { status: 400, error: 'No hay ventas elegidas' }
  if (pedidos.length > POR_PEDIDO) return { status: 400, error: `Hasta ${POR_PEDIDO} ventas por vez` }
  if (!arcaConectado()) return { status: 409, error: SIN_ARCA }

  const m = await leerMes(mes)
  if (!m.ambiente) return { status: 409, error: m.errorAmbiente }
  const ptoVta = ptoVtaDe(m.ambiente, marcaDePuntoDeVenta(marca, l), process.env)
  // El monto lo rearma el servidor: una venta que ya no está entre las facturables (o es de la otra línea) se informa.
  const disponibles = new Map(m.ventas.filter((v) => v.marca === marca && v.linea === l).map((v) => [v.ventaId, v]))
  const elegidas = pedidos.map((id) => disponibles.get(id)).filter(Boolean)
  const noDisponibles = pedidos.filter((id) => !disponibles.has(id))
  const suma = elegidas.reduce((a, v) => a + Math.round(v.monto * 100), 0) / 100
  if (suma > m.resumen.pendiente + 0.005) {
    return { status: 409, error: `El grupo suma $${suma} y lo pendiente del mes es $${m.resumen.pendiente}` }
  }

  // El documento de la FICHA de cada clienta (Darío, 9-dic-2026): con DNI/CUIT la factura queda a su nombre (y a su provincia);
  // sin dato sale sin identificar, como antes. Si no se puede LEER, ⛔ sale nada: no se factura a ciegas.
  const docs = await documentosDeVentas(marca, elegidas.map((v) => v.ventaId))
  if (docs.error) return { status: 409, error: `No se pudo leer el DNI de las clientas: ${docs.error}` }

  const hoy = hoyDia
  const { arca } = clienteArcaDelEntorno(m.sb)
  const r = await facturarLote({
    arca, repo: repoFacturas(m.sb), ambiente: m.ambiente, marca, ptoVta, tipo: CBTE.FACTURA_B,
    comprobantes: elegidas.map((v) => ({
      ventaId: v.ventaId, mes, tipo: CBTE.FACTURA_B, fecha: cierre ? cierre.fecha : hoy, total: v.monto,
      ...(cierre ? { servicio: cierre.servicio } : {}),
      receptor: receptorDeLaFicha(docs.porVenta.get(String(v.ventaId))),
    })),
    reglas: { umbralIdentificar: UMBRAL_IDENTIFICAR, hoy },
    lote: globalThis.crypto.randomUUID(), usuario,
  })
  // La factura de un PAGO A CUENTA (Darío 9-dic) guarda su único renglón en la fila: ⛔ hay venta de la que leer productos.
  // Ya tiene CAE ⇒ una falla acá se avisa, ⛔ frena (sin renglón el PDF lleva uno genérico, igual de válido).
  const sinRenglon = []
  for (const f of r.autorizadas.filter((x) => esPagoACuenta(x.venta_id))) {
    const total = Number(f.total)
    const { error } = await m.sb.from('facturas').update({ renglones: [{ descripcion: RENGLON_PAGO, cantidad: 1, unitario: total, importe: total }] }).eq('id', f.id)
    if (error) sinRenglon.push(`Factura ${f.numero}: salió con CAE, pero no se guardó su renglón (${error.message})`)
  }
  // La factura de una venta del ERP se ata a la venta: sin eso la ficha ⛔ la muestra. Ya tiene CAE ⇒ una falla acá se avisa, ⛔ frena.
  const propias = r.autorizadas.filter((f) => esDeVentaPropia(f.venta_id))
  const sinAtar = propias.length
    ? await conMotor(marca, 'Atar las facturas a sus ventas', async (db) => {
      const avisos = []
      for (const f of propias) {
        const aviso = await atarFactura(db, { venta: { id: f.venta_id }, facturaId: f.id, tipo: 'factura' })
        if (aviso) avisos.push(aviso)
      }
      return avisos
    })
    : []
  return {
    ambiente: m.ambiente, ptoVta, fecha: cierre ? cierre.fecha : hoy, servicio: !!cierre,
    sinAtar: [...(sinAtar.error ? [`Salieron con CAE, pero no quedaron atadas a sus ventas en Areben Gestión: ${sinAtar.error}`] : sinAtar), ...sinRenglon],
    autorizadas: r.autorizadas.map((f) => ({ ventaId: f.venta_id, numero: f.numero, cae: f.cae, total: f.total })),
    rechazadas: r.rechazadas.map((f) => ({ ventaId: f.venta_id, motivos: f.motivos })),
    noSalen: [...r.noSalen.map((c) => ({ ventaId: c.ventaId, motivos: c.motivos })), ...noDisponibles.map((id) => ({ ventaId: id, motivos: ['Ya no está entre las ventas para facturar'] }))],
  }
}

/**
 * El documento (DNI/CUIT) de la ficha de la clienta de cada venta: `{ porVenta: Map<ventaId, doc> }` o `{ error }`.
 * Venta de Areben Gestión (uuid): `venta.cliente_id → cliente.doc`. Venta del sistema anterior (número): su
 * `client_id` en la copia de GN → `cliente.gn_client_id` (la ficha migrada) → `cliente.doc`.
 */
async function documentosDeVentas(marca, ventaIds) {
  const ids = ventaIds.map(String)
  const propias = ids.filter((id) => esDeVentaPropia(id))
  const deGN = ids.filter((id) => /^\d+$/.test(id))
  try {
    const clienteGN = new Map()
    if (deGN.length) {
      const { url, key } = cfgDeMarca(marca)
      const b = createClient(url, key)
      for (let i = 0; i < deGN.length; i += 300) {
        const { data, error } = await b.from('ventas').select('id, client_id').in('id', deGN.slice(i, i + 300))
        // La copia de GN de Zattia ⛔ tiene `client_id` (sólo el nombre): sin ficha que cruzar, salen sin identificar (9-dic).
        if (error && /client_id/.test(error.message) && /does not exist/.test(error.message)) break
        if (error) throw new Error(`ventas (${marca}): ${error.message}`)
        for (const v of data) if (v.client_id != null) clienteGN.set(String(v.id), String(v.client_id))
      }
    }
    const leido = await conMotor(marca, 'El DNI de las clientas', async (db) => {
      const porVenta = new Map()
      if (propias.length) {
        const { rows } = await db.query('select v.id::text as id, c.doc from venta v join cliente c on c.id = v.cliente_id where v.id = any($1::uuid[])', [propias])
        for (const r of rows) porVenta.set(r.id, r.doc)
      }
      const gnIds = [...new Set(clienteGN.values())]
      if (gnIds.length) {
        const { rows } = await db.query('select gn_client_id::text as gn, doc from cliente where gn_client_id = any($1::bigint[]) and doc is not null', [gnIds])
        const docDe = new Map(rows.map((r) => [r.gn, r.doc]))
        for (const [venta, gn] of clienteGN) if (docDe.has(gn)) porVenta.set(venta, docDe.get(gn))
      }
      return { porVenta }
    })
    if (leido?.error) return { error: leido.error }
    return leido
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) }
  }
}

/**
 * La NOTA DE CRÉDITO de una factura del monitor: la anula ENTERA (una por venta, como GN hoy), con la
 * factura asociada para ARCA y el mismo receptor. Sale por el MISMO camino que las facturas (`facturarLote`:
 * candado, número reservado antes del CAE, una sola por venta). 🔴 Con CAE ⛔ se borra.
 * El mes del techo es el de HOY (la NC resta en el período en que se emite) — ❓ a confirmar con el contador.
 * 🔴 La factura de una VENTA PROPIA (`venta_id` = uuid del motor) ⛔ sale de acá: su NC va por la venta
 * (`notaDeCreditoDeVenta`, `desdeVenta`), que exige la venta ANULADA y ata la NC a la ficha. Caminado 16-oct: desde
 * Facturación la venta #236 quedó en pie con la factura anulada y la ficha ⛔ mostraba la NC.
 */
export async function notaDeCredito({ facturaId, usuario, desdeVenta = false, alCierre = false }, deps = {}) {
  if (!/^[0-9a-f-]{36}$/i.test(String(facturaId || ''))) return { status: 400, error: 'Factura inválida' }
  const { ambiente, error } = ambienteSeguro()
  if (!ambiente) return { status: 409, error }
  const sb = deps.sb || (deps.repo ? null : baseFacturacion())
  const f = deps.leerFactura ? await deps.leerFactura(facturaId) : await (async () => {
    const { data, error: e } = await sb.from('facturas')
      .select('id, ambiente, marca, venta_id, tipo, pto_vta, numero, fecha, total, doc_tipo, doc_nro, cond_iva, estado').eq('id', facturaId).maybeSingle()
    if (e) throw new Error(`facturas: ${e.message}`)
    return data
  })()
  if (!f || f.ambiente !== ambiente) return { status: 404, error: 'La factura no está en este modo de ARCA (prueba o real).' }
  if (f.estado !== 'autorizada') return { status: 409, error: 'Sólo una factura autorizada (con CAE) lleva nota de crédito.' }
  if (!desdeVenta && esDeVentaPropia(f.venta_id)) return { status: 409, error: NC_DESDE_LA_VENTA }
  // Una NOTA DE DÉBITO también se acredita (un error en la ND se corrige así): la NC la asocia a ELLA y sale por su importe.
  const tipo = { [CBTE.FACTURA_A]: CBTE.NC_A, [CBTE.FACTURA_B]: CBTE.NC_B, [CBTE.ND_A]: CBTE.NC_A, [CBTE.ND_B]: CBTE.NC_B }[f.tipo]
  if (!tipo) return { status: 409, error: 'Eso ya es una nota de crédito.' }
  // 🔴 Una NC PARCIAL (la de un cambio) ya acreditó parte: ésta sale por lo que le QUEDA a la factura (la entera
  // acreditaría dos veces lo devuelto). Acreditada del todo ⇒ ⛔ sale.
  const previas = deps.ncsDeFactura ? await deps.ncsDeFactura(f.id) : await ncsDeFactura(sb, f.id)
  if (previas.some((x) => String(x.venta_id) === String(f.venta_id))) return { status: 409, error: 'La venta ya tiene nota de crédito' }
  const queda = Math.round(Number(f.total) * 100 - previas.reduce((a, x) => a + Math.round(Number(x.total) * 100), 0)) / 100
  if (!(queda > 0)) return { status: 409, error: 'La factura ya está acreditada entera (por las notas de crédito de sus cambios).' }
  const arca = arcaDe(deps, sb)
  if (!arca) return { status: 409, error: SIN_ARCA }
  const hoy = deps.hoy || diaArgentino(Date.now())
  // «Con fecha de cierre» (Darío 9-dic): la NC de una factura hecha con la fecha de cierre de un mes que ya terminó sale con ESA
  // fecha, como servicios, y resta en ESE mes (lo facturado de más se corrige en el mismo mes). ARCA: hasta 10 días atrás.
  let cierre = null
  if (alCierre) {
    const mesF = String(f.fecha || '').slice(0, 7)
    cierre = fechaDeCierre(mesF, hoy)
    if (cierre.error) return { status: 409, error: cierre.error }
    if (String(f.fecha).slice(0, 10) !== cierre.fecha) return { status: 409, error: `Sólo la factura con fecha de cierre (${cierre.fecha}) lleva nota de crédito con esa fecha.` }
  }
  const r = await facturarLote({
    arca, repo: deps.repo || repoFacturas(sb), ambiente, marca: f.marca, ptoVta: Number(f.pto_vta), tipo,
    comprobantes: [{
      ventaId: f.venta_id, mes: cierre ? String(f.fecha).slice(0, 7) : hoy.slice(0, 7), tipo, fecha: cierre ? cierre.fecha : hoy, total: queda, asociadoId: f.id,
      ...(cierre ? { servicio: cierre.servicio } : {}),
      receptor: { docTipo: Number(f.doc_tipo), docNro: Number(f.doc_nro), condicionIva: Number(f.cond_iva) },
      asociado: { tipo: Number(f.tipo), ptoVta: Number(f.pto_vta), numero: Number(f.numero), fecha: f.fecha },
    }],
    reglas: { umbralIdentificar: UMBRAL_IDENTIFICAR, hoy },
    lote: globalThis.crypto.randomUUID(), usuario,
  })
  const [hecha] = r.autorizadas
  if (hecha) return { ambiente, autorizada: { id: hecha.id, numero: hecha.numero, cae: hecha.cae, total: hecha.total } }
  const motivos = [...r.rechazadas, ...r.noSalen].flatMap((x) => x.motivos || [])
  return { status: 409, error: motivos.join(' · ') || 'ARCA no autorizó la nota de crédito.' }
}

/**
 * La NOTA DE DÉBITO de una factura del monitor: SUMA un importe a una factura ya autorizada (un recargo, una diferencia de precio
 * que se cobra de más). Asocia la factura, de su MISMA clase (ND A a una A, ND B a una B), con el mismo receptor, y sale por el
 * MISMO camino que las facturas (`facturarLote`: candado, número reservado antes del CAE). A diferencia de la NC, una factura puede
 * llevar VARIAS (el lote ⛔ pregunta «¿ya tiene?») y sale por el `monto` que se pide (IVA incluido), ⛔ por la factura entera.
 * Suma en el techo del mes de HOY. Con CAE ⛔ se borra: un error se corrige con una nota de crédito.
 * 🔴 La factura de una VENTA PROPIA (uuid del motor) todavía ⛔ sale de acá: la ND tendría que atarse a la venta (`venta_factura`
 * tipo `nd`) y esa mano ⛔ está hecha.
 * @param {{ facturaId: string, monto: number|string, usuario: string|null }} p
 */
export async function notaDeDebito({ facturaId, monto, usuario }, deps = {}) {
  if (!/^[0-9a-f-]{36}$/i.test(String(facturaId || ''))) return { status: 400, error: 'Factura inválida' }
  const importe = Math.round(Number(monto) * 100) / 100
  if (!(importe > 0) || importe > 100_000_000) return { status: 400, error: 'Poné el importe de la nota de débito (IVA incluido, mayor a 0).' }
  const { ambiente, error } = ambienteSeguro()
  if (!ambiente) return { status: 409, error }
  const sb = deps.sb || (deps.repo ? null : baseFacturacion())
  const f = deps.leerFactura ? await deps.leerFactura(facturaId) : await (async () => {
    const { data, error: e } = await sb.from('facturas')
      .select('id, ambiente, marca, venta_id, tipo, pto_vta, numero, fecha, total, doc_tipo, doc_nro, cond_iva, estado').eq('id', facturaId).maybeSingle()
    if (e) throw new Error(`facturas: ${e.message}`)
    return data
  })()
  if (!f || f.ambiente !== ambiente) return { status: 404, error: 'La factura no está en este modo de ARCA (prueba o real).' }
  if (f.estado !== 'autorizada') return { status: 409, error: 'Sólo una factura autorizada (con CAE) lleva nota de débito.' }
  if (esDeVentaPropia(f.venta_id)) return { status: 409, error: 'La nota de débito de una venta de Areben Gestión todavía no se hace desde acá.' }
  const tipo = { [CBTE.FACTURA_A]: CBTE.ND_A, [CBTE.FACTURA_B]: CBTE.ND_B }[f.tipo]
  if (!tipo) return { status: 409, error: 'La nota de débito se suma a una factura, no a una nota de crédito ni a otra de débito.' }
  const arca = arcaDe(deps, sb)
  if (!arca) return { status: 409, error: SIN_ARCA }
  const hoy = diaArgentino(Date.now())
  const r = await facturarLote({
    arca, repo: deps.repo || repoFacturas(sb), ambiente, marca: f.marca, ptoVta: Number(f.pto_vta), tipo,
    comprobantes: [{
      ventaId: f.venta_id, mes: hoy.slice(0, 7), tipo, fecha: hoy, total: importe, asociadoId: f.id,
      receptor: { docTipo: Number(f.doc_tipo), docNro: Number(f.doc_nro), condicionIva: Number(f.cond_iva) },
      asociado: { tipo: Number(f.tipo), ptoVta: Number(f.pto_vta), numero: Number(f.numero), fecha: f.fecha },
    }],
    reglas: { umbralIdentificar: UMBRAL_IDENTIFICAR, hoy },
    lote: globalThis.crypto.randomUUID(), usuario,
  })
  const [hecha] = r.autorizadas
  if (hecha) return { ambiente, autorizada: { id: hecha.id, numero: hecha.numero, cae: hecha.cae, total: hecha.total } }
  const motivos = [...r.rechazadas, ...r.noSalen].flatMap((x) => x.motivos || [])
  return { status: 409, error: motivos.join(' · ') || 'ARCA no autorizó la nota de débito.' }
}

/**
 * Las facturas que el monitor emitió en el mes (autorizadas, del ambiente de hoy), con lo que el PDF
 * necesita: la fila tal como se le mandó a ARCA y el número de la venta en GN para el renglón.
 */
/** El descuento (o el redondeo hacia arriba, que GN guarda como descuento negativo) y el envío de una venta. */
export function ajustesDeVenta(v) {
  const r = []
  const d = Number(v.discount) || 0, s = Number(v.shipping_cost) || 0
  if (d > 0) r.push({ descripcion: 'Descuento', cantidad: 1, unitario: -d, importe: -d })
  if (d < 0) r.push({ descripcion: 'Redondeo', cantidad: 1, unitario: -d, importe: -d })
  if (s > 0) r.push({ descripcion: 'Envío', cantidad: 1, unitario: s, importe: s })
  return r
}

/**
 * El cliente de ARCA de este servidor, o null si ⛔ tiene el certificado (prod hoy): la puerta que pide un CAE contesta
 * 409 `SIN_ARCA` ANTES de reservar nada, ⛔ un 500 de adentro del cliente. Un oráculo o un test lo inyecta en `deps.arca`.
 */
export function arcaDe(deps, sb) {
  if (deps.arca) return deps.arca
  return arcaConectado() ? clienteArcaDelEntorno(sb).arca : null
}

/** La empresa de cada marca (tabla `marca` del motor): ⛔ cambia ⇒ una lectura por marca y por instancia. */
const empresas = new Map()
async function empresaDeMarca(sb, marca) {
  if (!empresas.has(marca)) {
    const m = await sb.from('marca').select('empresa_id').eq('id', marca).maybeSingle()
    if (m.error) throw new Error(`marca: ${m.error.message}`)
    if (!m.data) return null
    empresas.set(marca, m.data.empresa_id)
  }
  return empresas.get(marca)
}

/**
 * Nombre y talle de cada variante (`producto/talle`) del espejo, para los renglones de una venta, su ficha, su
 * factura y las Diferencias. 🔴 Paginado: el espejo tiene una fila por talle Y depósito ⇒ 300 productos pasan
 * las 1000 filas que devuelve Supabase de una, y cortaba CALLADO (87 de 92 sin nombre en BDI, medido 14-oct).
 * @param {any} b supabase de la marca @param {Iterable<any>} productos ids de producto (se repiten: se sacan)
 */
async function nombresDeVariantes(b, productos) {
  const ids = [...new Set(productos)]
  /** @type {Map<string, { nombre: string, talle: string }>} */
  const nombres = new Map()
  const tandas = []
  for (let i = 0; i < ids.length; i += 200) tandas.push(ids.slice(i, i + 200))
  const leidas = await Promise.all(tandas.map((t) => leerTodo(b, 'inventario', (x) => x.select('product_id, size_id, product_name, size_name, barcode').in('product_id', t).order('product_id').order('size_id'))))
  for (const r of leidas.flat()) nombres.set(`${r.product_id}/${r.size_id}`, { nombre: r.product_name, talle: r.size_name, codigo: r.barcode ?? null })
  return nombres
}

/** Número y renglones de las ventas PROPIAS facturadas (por su uuid), de `venta_ficha`. */
async function renglonesPropios(b, marca, ids, { numeros, detalles, lineas, facturado = new Map() }) {
  const fichas = await leerTodo(b, 'venta_ficha', (q) => q.select('id, marca, numero, tipo, origen, total, lineas, detalle').in('id', ids))
  const nombres = await nombresDeVariantes(b, fichas.flatMap((f) => (f.lineas || []).map((l) => l.product_id)))
  for (const f of fichas) {
    numeros.set(claveVenta(marca, f.id), String(f.detalle?.gn_number ?? f.numero))
    if (lineas && f.marca) lineas.set(claveVenta(marca, f.id), f.marca)
    // Un CAMBIO tiene DOS comprobantes con su clave (la NC de lo devuelto y la factura de lo nuevo): sus líneas ⛔ suman
    // ninguno de los dos ⇒ sin detalle, el PDF lleva un renglón por el total de cada uno.
    if (f.tipo === 'cambio') continue
    // El pedido facturado SIN el envío (Bruno 15-nov): la factura es por menos que la venta ⇒ sus renglones, sin el envío.
    const fac = facturado.get(String(f.id))
    const sinEnvio = !!envioDeVenta(f) && fac != null && Math.round(fac * 100) < Math.round(Number(f.total) * 100)
    detalles.set(claveVenta(marca, f.id), renglonesDeVenta(f, nombres, { sinEnvio }))
  }
}

/**
 * Los renglones guardados en la fila (facturas de mayoristas por parte y libres, `sql/migrate-facturas-mayorista.sql`). Antes de
 * esa migración la columna ⛔ existe: sin renglones (el PDF lleva uno por el total), ⛔ se rompe el mes.
 */
async function renglonesGuardados(sb, facturas, detalles) {
  if (!facturas.length) return
  const { data, error } = await sb.from('facturas').select('marca, venta_id, renglones').in('id', facturas.map((f) => f.id))
  if (error) { if (error.code === '42703') return; throw new Error(`facturas (renglones): ${error.message}`) }
  for (const f of data) if (Array.isArray(f.renglones)) detalles.set(claveVenta(f.marca, f.venta_id), f.renglones)
}

export async function facturasDelMes(mes) {
  const { ambiente, error } = ambienteSeguro()
  if (!ambiente) return { status: 409, error }
  const sb = baseFacturacion()
  const facturas = await leerTodo(sb, 'facturas', (q) => q
    .select('id, ambiente, marca, venta_id, tipo, pto_vta, numero, fecha, total, neto, iva, doc_tipo, doc_nro, cond_iva, estado, cae, cae_vence')
    .eq('ambiente', ambiente).eq('mes', mes).eq('estado', 'autorizada').order('creado_en'))
  const numeros = new Map(), detalles = new Map(), receptores = new Map(), lineas = new Map()
  for (const marca of MARCAS) {
    const todas = [...new Set(facturas.filter((f) => f.marca === marca).map((f) => f.venta_id))]
    if (!todas.length) continue
    const { url, key } = cfgDeMarca(marca)
    const b = createClient(url, key)
    // El receptor de las A (y sus NC): la razón social y el domicilio de la ficha de la clienta, por su CUIT.
    const cuits = [...new Set(facturas.filter((f) => f.marca === marca && Number(f.doc_tipo) === DOC.CUIT).map((f) => String(f.doc_nro)))]
    for (let i = 0; i < cuits.length; i += 200) {
      // La ficha es una por EMPRESA y documento (§11): sin la empresa, el PDF podría salir con la de otra.
      const empresa = await empresaDeMarca(b, marca)
      if (!empresa) break
      const { data, error: e } = await b.from('cliente').select('doc, nombre, razon_social, domicilio').eq('empresa_id', empresa).in('doc', cuits.slice(i, i + 200))
      if (e) throw new Error(`cliente (${marca}): ${e.message}`)
      for (const c of data) receptores.set(`${marca}/${c.doc}`, { nombre: c.razon_social || c.nombre, domicilio: c.domicilio })
    }
    // Las de una venta propia sin venta de GN (la factura a pedido de la Caja) van por el uuid del motor.
    const ids = todas.filter((id) => /^\d+$/.test(id))
    // Las de mayoristas por PARTE o LIBRES (`venta:parte:…`, `libre:…`) traen sus renglones en la fila (`renglonesGuardados`).
    const propias = todas.filter((id) => !/^\d+$/.test(id) && !id.includes(':'))
    const facturado = new Map(facturas.filter((f) => f.marca === marca && [CBTE.FACTURA_A, CBTE.FACTURA_B].includes(Number(f.tipo))).map((f) => [String(f.venta_id), Number(f.total)]))
    if (propias.length) await renglonesPropios(b, marca, propias, { numeros, detalles, lineas, facturado })
    // La línea de cada factura (30-oct): la de su venta. Las de GN por sus renglones; las propias, `venta_ficha.marca`.
    if (marca === 'zattia') for (const [id, l] of await lineasDeVentasGN(b, ids)) lineas.set(claveVenta(marca, id), l)
    for (let i = 0; i < ids.length; i += 300) {
      const tanda = ids.slice(i, i + 300)
      const { data, error: e } = await b.from('ventas').select('id, number, discount, shipping_cost').in('id', tanda)
      if (e) throw new Error(`ventas (${marca}): ${e.message}`)
      for (const v of data) numeros.set(claveVenta(marca, v.id), v.number != null ? String(v.number) : null)
      const d = await leerTodo(b, 'venta_detalles', (q) => q.select('sale_id, product_name, size, quantity, unit_price, total').in('sale_id', tanda).order('id'))
      for (const r of d) {
        const k = claveVenta(marca, r.sale_id)
        if (!detalles.has(k)) detalles.set(k, [])
        detalles.get(k).push({ descripcion: [r.product_name, r.size].filter(Boolean).join(' - '), cantidad: Number(r.quantity), unitario: Number(r.unit_price), importe: Number(r.total) })
      }
      // GN guarda las prendas SIN el descuento ni el envío de la venta: total = prendas − descuento + envío
      // (medido sep-2026: explica el 98% de las ventas). Van como renglones, igual que en la factura de GN.
      for (const v of data) {
        const k = claveVenta(marca, v.id)
        if (!detalles.has(k)) continue
        for (const extra of ajustesDeVenta(v)) detalles.get(k).push(extra)
      }
    }
  }
  await renglonesGuardados(sb, facturas.filter((f) => String(f.venta_id).includes(':')), detalles)
  return {
    ambiente,
    facturas: facturas.map((f) => ({
      ...f, linea: lineas.get(claveVenta(f.marca, f.venta_id)) ?? (f.marca === 'bdi' ? 'bdi' : 'zattia'), total: Number(f.total), neto: Number(f.neto), iva: Number(f.iva), numero: Number(f.numero), doc_nro: Number(f.doc_nro),
      venta_numero: numeros.get(claveVenta(f.marca, f.venta_id)) ?? null,
      renglones: detalles.get(claveVenta(f.marca, f.venta_id)) || [],
      receptor_nombre: receptores.get(`${f.marca}/${f.doc_nro}`)?.nombre ?? null,
      receptor_domicilio: receptores.get(`${f.marca}/${f.doc_nro}`)?.domicilio ?? null,
    })),
  }
}

/**
 * Stock e historial de una prenda (sólo lectura). Sin `producto`: busca en el espejo de GN
 * (`inventario`) por SKU, código de barras o nombre. Con `producto` y `talle`: lo que dice el libro
 * (`stock_movimiento`, cada fila) y lo que dice GN ahora, por depósito.
 */
export async function stockDePrenda({ marca, q, producto, talle }) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  const { url, key } = cfgDeMarca(marca)
  const b = createClient(url, key)
  if (!producto) {
    // Por PALABRAS y con tope de PRODUCTOS (`lib/erp/buscar-prenda.core.js`): la frase pegada y el tope de 60 talles escondían
    // «TEMPLADO 9D PREMIUM» (Bruno 16-nov). La base filtra grueso (SKU, código o la palabra más larga); el resto, el núcleo.
    const pedido = pedidoDeBusqueda(q)
    if (!pedido) return { status: 400, error: 'Escribí al menos 3 letras o números.' }
    const o = [`sku.ilike.${pedido.like}`, `barcode.eq.${pedido.codigo}`]
    if (pedido.palabra) o.push(`product_name.ilike.${pedido.palabra}`, `size_name.ilike.${pedido.palabra}`)
    const { data, error } = await b.from('inventario')
      .select('product_id, product_name, size_id, size_name, sku, barcode, store_name, available_quantity')
      .or(o.join(','))
      .order('product_name').order('size_name').limit(TOPE_FILAS)
    if (error) throw new Error(`inventario: ${error.message}`)
    return prendasEncontradas(data, pedido, marca)
  }
  if (!/^\d+$/.test(String(producto)) || !/^\d+$/.test(String(talle))) return { status: 400, error: 'Falta un dato del producto' }
  const [movs, gn] = await Promise.all([
    leerTodo(b, 'stock_movimiento', (x) => x.select('id, deposito, cantidad, tipo, origen, origen_ref, ocurrido_en, linea, detalle')
      .eq('product_id', producto).eq('size_id', talle).order('id')),
    b.from('inventario').select('product_name, size_name, sku, barcode, store_name, available_quantity').eq('product_id', producto).eq('size_id', talle),
  ])
  if (gn.error) throw new Error(`inventario: ${gn.error.message}`)
  const f = gn.data[0] || {}
  return {
    prenda: { producto: String(producto), talle: String(talle), nombre: f.product_name ?? null, talleNombre: f.size_name ?? null, sku: f.sku ?? null, barcode: f.barcode ?? null },
    ...stockDeVariante({ marca, movimientos: movs, gn: gn.data }),
  }
}

/**
 * ERP › Stock › ficha › «Movimientos» (Darío 18-nov): el historial de una prenda como tabla, con el número de la venta, el
 * cliente y el ajuste (`lib/erp/historial-prenda.core.js` arma los renglones). Sólo lectura, con la clave de la marca.
 *   GET ?recurso=erp&vista=historial-prenda&marca=bdi|zattia&producto=ID&talle=ID
 */
export async function historialDePrenda({ marca, producto, talle }) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (!/^\d+$/.test(String(producto)) || !/^\d+$/.test(String(talle))) return { status: 400, error: 'Falta un dato del producto' }
  const { url, key } = cfgDeMarca(marca)
  const b = createClient(url, key)
  const [movimientos, inv] = await Promise.all([
    leerTodo(b, 'stock_movimiento', (x) => x.select('id, deposito, cantidad, tipo, origen, origen_ref, ocurrido_en, hora_exacta, linea, sku, barcode, detalle')
      .eq('product_id', producto).eq('size_id', talle).order('id')),
    b.from('inventario').select('product_name, size_name, sku, barcode').eq('product_id', producto).eq('size_id', talle).limit(1),
  ])
  if (inv.error) throw new Error(`inventario: ${inv.error.message}`)
  const i0 = inv.data?.[0] || {}
  // Un producto nacido en Ingreso después del corte ⛔ está en la copia de GN: el código sale del movimiento.
  const conCodigo = [...movimientos].reverse().find((m) => m.sku || m.barcode) || {}
  const prenda = { nombre: i0.product_name ?? null, talleNombre: i0.size_name ?? null, sku: i0.sku ?? conCodigo.sku ?? null, barcode: i0.barcode ?? conCodigo.barcode ?? null }
  const uuid = /^[0-9a-f-]{36}$/i
  const primero = (r) => String(r ?? '').split(':')[0]
  const gnIds = [...new Set(movimientos.filter((m) => m.origen === 'gn').map((m) => primero(m.origen_ref)).filter((x) => /^\d+$/.test(x)))]
  const ventaIds = [...new Set(movimientos.filter((m) => m.origen === 'motor').map((m) => primero(m.origen_ref)).filter((x) => uuid.test(x)))]
  const cajas = [...new Set(movimientos.filter((m) => m.origen === 'caja' && m.detalle?.caja).map((m) => String(m.detalle.caja)))]
  const tns = [...new Set(movimientos.filter((m) => m.detalle?.tn?.tn_id != null).map((m) => `${m.linea === 'stunned' ? 'stunned' : marca}:${m.detalle.tn.tn_id}`))]
  const ajusteIds = [...new Set(movimientos.filter((m) => m.origen === 'ajuste').map((m) => primero(m.origen_ref)).filter((x) => uuid.test(x)))]
  const deA200 = async (ids, leer) => {
    const out = []
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await leer(ids.slice(i, i + 200))
      if (error) throw new Error(error.message)
      out.push(...(data || []))
    }
    return out
  }
  const COLS_VENTA = 'id, numero, origen, origen_ref, canal, usuario, cliente:cliente_id (nombre)'
  const [gn, porId, porCaja, porTn, ajustes] = await Promise.all([
    deA200(gnIds, (x) => b.from('ventas').select('id, number, client_name, channel').in('id', x)),
    deA200(ventaIds, (x) => b.from('venta').select(COLS_VENTA).in('id', x)),
    deA200(cajas, (x) => b.from('venta').select(COLS_VENTA).eq('origen', 'caja').in('origen_ref', x)),
    deA200(tns, (x) => b.from('venta').select(COLS_VENTA).eq('origen', 'tn').in('origen_ref', x)),
    deA200(ajusteIds, (x) => b.from('stock_ajuste').select('id, numero, motivo, detalle, creado_por').in('id', x)),
  ])
  const venta = (v) => ({ numero: v.numero, origen: v.origen, origen_ref: v.origen_ref, canal: v.canal, usuario: v.usuario ?? null, cliente: v.cliente?.nombre ?? null })
  const r = armarHistorial({
    movimientos,
    ventasGn: new Map(gn.map((g) => [String(g.id), { number: g.number, client_name: g.client_name ? String(g.client_name).trim() : null, channel: g.channel }])),
    ventas: new Map(porId.map((v) => [String(v.id), venta(v)])),
    ventasCaja: new Map(porCaja.map((v) => [String(v.origen_ref), venta(v)])),
    ventasTn: new Map(porTn.map((v) => [String(v.origen_ref).split(':')[1], venta(v)])),
    ajustes: new Map(ajustes.map((a) => [String(a.id), a])),
  })
  return { ...r, prenda }
}

/**
 * La conexión pg de la base de la marca (la del rol `motor`): para que ESCRIBA el motor (⛔ supabase-js: no tiene
 * transacciones) y para sumar el libro. Sin la variable ⛔ está conectado todavía: se dice, ⛔ se adivina.
 */
const PG_DE_MARCA = { bdi: 'DATABASE_URL_BDI', zattia: 'DATABASE_URL_ZATTIA' }

/**
 * Las ventas de la orden de Tienda Nube `numero` (Bruno 24-dic: el cambio se busca también por la orden). Las nuevas la llevan en
 * `detalle.tn`; las de la historia, en su copia (`ventas.tn_order`, por `gn_sale_id`).
 * @returns {Promise<{ ids: string[], viejas: string[] }>}
 */
async function ventasDeLaOrden(sb, numero) {
  const [nuevas, copias] = await Promise.all([
    sb.from('venta').select('id').eq('origen', 'tn').eq('detalle->tn->>numero', String(numero)).limit(20),
    sb.from('ventas').select('id').eq('tn_order', String(numero)).limit(20),
  ])
  if (nuevas.error) throw new Error(`venta por orden: ${nuevas.error.message}`)
  if (copias.error) throw new Error(`ventas por orden: ${copias.error.message}`)
  return { ids: nuevas.data.map((v) => String(v.id)), viejas: copias.data.map((v) => String(v.id)) }
}

/**
 * Ventas propias (las que escribe el motor, `motor/venta/`): busca por número, cliente o fecha. Lee
 * directo de la base (contrato de la venta, §2); ⛔ escribe. Stunned vive en la base de Zattia.
 * `conOrden`: un número busca además por la orden de Tienda Nube, y cada venta dice la suya (`ordenTn`). Lo pide sólo el cambio.
 */
export async function buscarVentas({ marca, q, desde, hasta, propias = false, conOrden = false }) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  const b = leerBusqueda({ q, desde, hasta })
  if (b.error) return { status: 400, error: b.error }
  const { url, key } = cfgDeMarca(marca)
  const sb = createClient(url, key)
  let consulta = sb.from('venta').select('id, numero, marca, tipo, estado, origen, canal, deposito, total, prueba, ocurrida_en, gn_sale_id, id_espejo, ordenTn:detalle->tn->>numero, cliente:cliente_id (nombre, doc)')
  // El CB que se retira en el local, con «CB-1001» o el número solo (que también puede ser el de una venta).
  const delCB = marca === 'zattia' && (b.cb ?? b.numero) != null ? await ventaDelCB(sb, b.cb ?? b.numero) : null
  if (b.cb != null && !delCB) return { ventas: [], cortado: false }
  if (b.cb != null) consulta = consulta.eq('id', delCB)
  const deOrden = conOrden && b.numero != null ? await ventasDeLaOrden(sb, b.numero) : { ids: [], viejas: [] }
  if (b.cb == null && b.numero != null) {
    const ids = [...(delCB ? [delCB] : []), ...deOrden.ids]
    consulta = consulta.or([`numero.eq.${b.numero}`, ...(ids.length ? [`id.in.(${ids})`] : []), ...(deOrden.viejas.length ? [`gn_sale_id.in.(${deOrden.viejas})`] : [])].join(','))
  }
  // Sin la historia de GN ANTES del tope de 100 (una clienta con muchas compras en GN taparía las del ERP).
  if (propias) consulta = consulta.neq('origen', 'gn')
  if (b.cliente) {
    const like = `%${b.cliente}%`
    const { data, error } = await sb.from('cliente').select('id').or(`nombre.ilike.${like},doc.ilike.${like},email.ilike.${like},whatsapp.ilike.${like}`).limit(200)
    if (error) throw new Error(`cliente: ${error.message}`)
    if (!data.length) return { ventas: [], cortado: false }
    consulta = consulta.in('cliente_id', data.map((c) => c.id))
  }
  const r = rangoDeDias(b.desde, b.hasta)
  if (r.desde) consulta = consulta.gte('ocurrida_en', r.desde)
  if (r.hasta) consulta = consulta.lt('ocurrida_en', r.hasta)
  const { data, error } = await consulta.order('ocurrida_en', { ascending: false }).limit(101)
  if (error) throw new Error(`venta: ${error.message}`)
  const fila = (v) => {
    const orden = v.ordenTn ?? (deOrden.viejas.includes(String(v.gn_sale_id)) ? b.numero : null)
    return { ...filaDeVenta(v), ...(conOrden && orden != null ? { ordenTn: String(orden) } : {}) }
  }
  return { ventas: await conRetiros(sb, marca, data.slice(0, 100).map(fila), { conMotor, nombres: nombresDeVariantes }), cortado: data.length > 100 }
}

/** La ficha de una venta propia (`venta_ficha`), con el nombre de cada prenda y sus cambios. */
export async function fichaDeVenta({ marca, id, deCaja = false }) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return { status: 400, error: 'Venta inválida' }
  const { url, key } = cfgDeMarca(marca)
  const sb = createClient(url, key)
  // Desde la Caja (Facturar en la última venta o en Ventas, 22-nov): `id` es el de `caja_venta` ⇒ la venta que anotó en Areben
  // Gestión (`origen_ref`). La real primero: antes del corte la Caja mandaba además una copia de prueba.
  if (deCaja) {
    const r = await sb.from('venta').select('id').eq('origen', 'caja').eq('origen_ref', String(id)).eq('tipo', 'venta').order('prueba').limit(1)
    if (r.error) throw new Error(`venta: ${r.error.message}`)
    if (!r.data?.length) return { status: 404, error: 'Esa venta todavía no está en Areben Gestión.' }
    id = r.data[0].id
  }
  const { data: f, error } = await sb.from('venta_ficha').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(`venta_ficha: ${error.message}`)
  if (!f) return { status: 404, error: 'La venta no existe.' }
  const columnas = 'id, numero, marca, tipo, estado, origen, canal, deposito, total, prueba, ocurrida_en'
  const [cambios, original, nombres, devolucion] = await Promise.all([
    sb.from('venta').select(columnas).eq('venta_original_id', id).order('ocurrida_en'),
    f.venta_original_id ? sb.from('venta').select(columnas).eq('id', f.venta_original_id).maybeSingle() : Promise.resolve({ data: null }),
    nombresDeVariantes(sb, (f.lineas || []).map((l) => l.product_id)),
    devolucionDeVenta(sb, f),
  ])
  for (const [t, r] of [['venta', cambios], ['venta', original]]) if (r.error) throw new Error(`${t}: ${r.error.message}`)
  // 🔑 Un cambio de VARIAS ventas (Bruno 7-dic) ⛔ se cuelga de ninguna: apunta a la LÍNEA (`linea_origen_id`). Se suman a los
  // cambios de esta venta los que devolvieron alguna de sus líneas (sólo de tipo cambio: la corrección de productos apunta desde
  // la MISMA venta).
  const idsLineas = (f.lineas || []).map((l) => l.id).filter(Boolean)
  const apuntan = idsLineas.length ? await sb.from('venta_linea').select('venta_id').in('linea_origen_id', idsLineas).lt('cantidad', 0).neq('venta_id', id) : { data: [] }
  if (apuntan.error) throw new Error(`venta_linea: ${apuntan.error.message}`)
  const ya = new Set((cambios.data || []).map((c) => c.id))
  const otros = [...new Set((apuntan.data || []).map((x) => x.venta_id))].filter((x) => !ya.has(x))
  if (otros.length) {
    const r = await sb.from('venta').select(columnas).in('id', otros).eq('tipo', 'cambio')
    if (r.error) throw new Error(`venta: ${r.error.message}`)
    cambios.data = [...(cambios.data || []), ...(r.data || [])].sort((a, b) => String(a.ocurrida_en).localeCompare(String(b.ocurrida_en)))
  }
  // Lo que ya volvió en cambios confirmados: cuánto se puede devolver todavía de cada línea (sólo las líneas de ESTA venta).
  const vivos = (cambios.data || []).filter((c) => c.estado === 'confirmada').map((c) => c.id)
  const devueltas = vivos.length ? await sb.from('venta_linea').select('linea_origen_id, cantidad').in('venta_id', vivos).lt('cantidad', 0) : { data: [] }
  if (devueltas.error) throw new Error(`venta_linea: ${devueltas.error.message}`)
  const deEsta = new Set(idsLineas)
  if (devueltas.data) devueltas.data = devueltas.data.filter((x) => deEsta.has(x.linea_origen_id))
  // Lo cambiado desde su copia del sistema anterior (`cambio_de.gn_venta`) también cuenta: esos cambios ⛔ apuntan a la línea.
  const cambiadas = cambiadasDe(devueltas.data)
  // Es para mostrar: si ⛔ se puede leer, la ficha abre igual y el freno está al registrar (`frenoDeLaCopia`).
  const deLaCopia = await cambiadoPorCopia(sb, f, cambiadas).catch((e) => { console.error('[cambiado desde la copia]', e?.message); return new Map() })
  for (const [id, n] of deLaCopia) cambiadas.set(id, (cambiadas.get(id) || 0) + n)
  // Los TOTALES de sus comprobantes (base de facturación): si las NC ya acreditan la factura entera, ⛔ se ofrece otra.
  const ids = (f.facturas || []).map((x) => x.factura_id).filter(Boolean)
  const montos = new Map()
  if (ids.length) {
    const { data, error: e } = await baseFacturacion().from('facturas').select('id, total').in('id', ids).neq('estado', 'rechazada')
    if (e) throw new Error(`facturas: ${e.message}`)
    for (const x of data) montos.set(x.id, Number(x.total))
  }
  // «GN la vendió sin crédito» (A, 20-oct): la mayorista en sombra que el ERP habría frenado. Aviso, ⛔ error.
  const sinCreditoGN = f.detalle?.cuenta_autoriza?.motivo === 'gn'
  // 🩱 Las bikinis de la venta (de TN o de la Caja): el cambio las necesita para saber qué renglones van juntos (regla del motor).
  const { conjuntosDe } = await import('../motor/venta/conjuntos.mjs')
  const conjuntos = conjuntosDe(f).map((c) => ({ variant_id: c.variant_id ?? null, nombre: c.nombre ?? null, cantidad: Number(c.cantidad) || 1, piezas: (c.piezas || []).map((pz) => ({ product_id: Number(pz.product_id), size_id: Number(pz.size_id), cantidad: Number(pz.cantidad) || 1 })) }))
  const ficha = armarFicha(f, { nombres, cambios: cambios.data || [], original: original.data, cambiadas, montos, devolucion })
  // 27-nov (#7588): el envío de TN, de GN y del mayorista vive en `detalle`; la ficha lo muestra aparte de los productos.
  const { envioDe } = await import('../lib/erp/ventas-producto.core.js')
  return { ...ficha, lineas: conImporteDelCambio(ficha.lineas, await renglonesDeLaCaja(sb, f)), sinCreditoGN, conjuntos, envio: envioDe(f.detalle) }
}

/**
 * 🔑 El cambio devuelve a la LISTA (Bruno 22-nov): la historia de GN que hizo la Caja trae el redondeo para arriba sumado al
 * renglón (`armarVentaGN`); el motor la devuelve a la lista que guardó la Caja (`aLaListaDeLaCaja`, `registrarCambio`). Estos
 * son esos renglones, con la MISMA búsqueda que el motor (`caja_venta.gn_sale_id`). null si la venta ⛔ es de esas.
 */
async function renglonesDeLaCaja(sb, v) {
  if (v?.origen !== 'gn' || v.gn_sale_id == null) return null
  const { data, error } = await sb.from('caja_venta').select('renglones').eq('gn_sale_id', String(v.gn_sale_id)).limit(1)
  if (error) throw new Error(`caja_venta: ${error.message}`)
  return data?.[0]?.renglones ?? null
}

/** Lo ya cambiado desde la copia de una venta en el sistema anterior, por línea. Sin cambios así (casi siempre) ⛔ abre el motor. */
export async function cambiadoPorCopia(sb, v, cambiadas) {
  if (v.prueba || v.tipo !== 'venta') return new Map()
  // `venta_ficha` ⛔ trae `id_espejo`.
  const enlace = await sb.from('venta').select('id_espejo, gn_sale_id').eq('id', v.id).maybeSingle()
  if (enlace.error) throw new Error(`venta: ${enlace.error.message}`)
  const copia = enlace.data?.gn_sale_id ?? enlace.data?.id_espejo
  if (copia == null) return new Map()
  const { data, error } = await sb.from('venta').select('id').eq('tipo', 'cambio').eq('estado', 'confirmada').eq('detalle->cambio_de->>gn_venta', String(copia)).limit(1)
  if (error) throw new Error(`venta: ${error.message}`)
  if (!data?.length) return new Map()
  const { yaCambiadoDeGN } = await import('../motor/venta/cambio-gn.mjs')
  const marca = v.marca === 'stunned' ? 'zattia' : v.marca
  const ya = await conMotor(marca, 'La venta', (db) => yaCambiadoDeGN(db, [v.marca], String(copia)))
  if (!(ya instanceof Map)) throw new Error('No se pudo leer lo ya cambiado de la venta.')
  return repartirCopia((v.lineas || []).filter((l) => l.cantidad > 0).map((l) => ({ ...l, cambiado: cambiadas.get(l.id) || 0 })), ya)
}

/** El mismo control al REGISTRAR, antes de cobrar: el motor cuenta por línea y ⛔ ve los cambios hechos desde la copia. null si se puede. */
export async function frenoDeLaCopia(db, devueltas, cambioRef) {
  const ids = devueltas.map((d) => d.linea_id)
  const ventas = (await db.query(`select distinct v.id, v.numero, v.marca, coalesce(v.gn_sale_id, v.id_espejo)::text as copia from venta v join venta_linea l on l.venta_id = v.id
    where l.id = any($1::uuid[]) and not v.prueba and coalesce(v.gn_sale_id, v.id_espejo) is not null
      and exists (select 1 from venta c where c.tipo = 'cambio' and c.estado = 'confirmada' and c.detalle->'cambio_de'->>'gn_venta' = coalesce(v.gn_sale_id, v.id_espejo)::text)`, [ids])).rows
  if (!ventas.length) return null
  const { yaCambiadoDeGN } = await import('../motor/venta/cambio-gn.mjs')
  for (const v of ventas) {
    const ya = await yaCambiadoDeGN(db, [v.marca], v.copia)
    const lineas = (await db.query(`select l.id, l.product_id, l.size_id, l.cantidad, coalesce((select -sum(d.cantidad) from venta_linea d join venta x on x.id = d.venta_id
        where d.linea_origen_id = l.id and d.cantidad < 0 and x.estado = 'confirmada' and x.tipo = 'cambio' and x.id::text <> $2 and coalesce(x.origen_ref, '') <> $2), 0)::int as cambiado
      from venta_linea l where l.venta_id = $1 and l.cantidad > 0 order by l.n`, [v.id, String(cambioRef ?? '')])).rows
    const copia = repartirCopia(lineas, ya)
    for (const l of lineas) {
      const pide = devueltas.filter((d) => d.linea_id === l.id).reduce((t, d) => t + Number(d.cantidad), 0)
      if (pide > 0 && copia.has(l.id) && pide > Number(l.cantidad) - Number(l.cambiado) - copia.get(l.id)) return `La venta #${v.numero} ya tiene ese producto cambiado.`
    }
  }
  return null
}

/** Cada línea de la ficha con `importeCambio`: lo que vale en un cambio (la ficha sigue mostrando lo que se cobró). */
export function conImporteDelCambio(lineas, renglones) {
  const aLista = aLaListaDeLaCaja(lineas.map((l) => ({ product_id: l.producto, size_id: l.talle, cantidad: l.cantidad, importe: l.importe })), renglones)
  return lineas.map((l, i) => ({ ...l, importeCambio: aLista[i].importe }))
}

/**
 * Lo que hace falta para REIMPRIMIR el ticket de una venta desde ERP › Ventas, idéntico al del POS (Bruno, 29-oct). Una venta
 * de la Caja devuelve su fila de `caja_venta` (`origen_ref` = su id): la pantalla la pasa por la MISMA `ticketDeVenta` del POS.
 * Cualquier otra (Tienda Nube, cargada a mano) se arma con la ficha. Un cambio devuelve de qué venta salió (`detalle.cambio_de`),
 * que es lo que el comprobante dice arriba.
 */
export async function ticketDeVentaErp({ marca, id }) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return { status: 400, error: 'Venta inválida' }
  const { url, key } = cfgDeMarca(marca)
  const sb = createClient(url, key)
  const { data: v, error } = await sb.from('venta').select('id, tipo, origen, origen_ref, detalle').eq('id', id).maybeSingle()
  if (error) throw new Error(`venta: ${error.message}`)
  if (!v) return { status: 404, error: 'La venta no existe.' }
  let cajaVenta = null
  if (v.origen === 'caja' && v.tipo === 'venta' && /^[0-9a-f-]{36}$/i.test(String(v.origen_ref || ''))) {
    const r = await sb.from('caja_venta').select('id, store, estado, renglones, pagos, subtotal, total, paga_con, email, ticket_mail, gn_number, erp_numero, destino, creada_en').eq('id', v.origen_ref).maybeSingle()
    if (r.error) throw new Error(`caja_venta: ${r.error.message}`)
    cajaVenta = r.data
  }
  return { cajaVenta, cambioDe: v.tipo === 'cambio' ? (v.detalle && v.detalle.cambio_de) || null : null }
}

/**
 * ✉️ Enviar o reenviar por mail el ticket desde la ficha de la venta (Bruno 24-dic, #ded54b58): el MISMO envío que Ventas de la Caja.
 * Sólo la venta de la Caja lo tiene: la de Tienda Nube recibe los mails de la tienda. `id`: el de la venta de Areben Gestión.
 */
export async function enviarTicketErp({ marca, id, email, reenvio }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return { status: 400, error: 'Venta inválida' }
  const { url, key } = deps.sb ? {} : cfgDeMarca(marca)
  const sb = deps.sb || createClient(url, key)
  const { data: v, error } = await sb.from('venta').select('id, tipo, origen, origen_ref, estado').eq('id', id).maybeSingle()
  if (error) throw new Error(`venta: ${error.message}`)
  if (!v) return { status: 404, error: 'La venta no existe.' }
  if (v.origen !== 'caja' || v.tipo !== 'venta' || v.estado === 'anulada') return { status: 409, error: 'Esta venta no tiene ticket por mail.' }
  const c = await sb.from('caja_venta').select(COLUMNAS_VENTA).eq('id', v.origen_ref).maybeSingle()
  if (c.error) throw new Error(`caja_venta: ${c.error.message}`)
  if (!c.data) return { status: 404, error: 'La venta no existe.' }
  const r = await enviarTicketA(c.data, { email, reenvio }, { sb, ...(deps.mailer || { url: process.env.MAILER_URL, key: process.env.MAILER_TICKET_KEY, fetch }) })
  return r.ok ? { email: r.email, ticket_mail: r.ticket_mail } : { status: r.status, error: r.error }
}

/** El estado del pedido de Mercado Libre de una venta `ml:<pack u orden>`, con la regla del motor (`estadoDeLogisticaML`). */
async function estadoDeVentaMl(sb, origenRef) {
  const clave = /^ml:(\d{1,18})$/.exec(String(origenRef || ''))?.[1]
  if (!clave) return null
  const { estadoDeLogisticaML } = await import('../motor/ml/envio.mjs')
  const { data: ordenes, error } = await sb.from('ml_orden').select('orden_id').eq('pack_id', clave)
  if (error) throw new Error(`ml_orden: ${error.message}`)
  const { data, error: e2 } = await sb.from('logistica_pedido').select('estado, eventos, actualizado_en').eq('negocio', 'bdi').eq('canal', 'mercadolibre')
    .in('external_id', [clave, ...(ordenes || []).map((o) => String(o.orden_id))])
  if (e2) throw new Error(`logistica_pedido: ${e2.message}`)
  return estadoDeLogisticaML(data)
}

/**
 * §17 Lo que la ficha lee para anular y desarmar: los pagos con el medio de su cuenta (qué fue plata), el estado del
 * pedido de TN (adónde iría la prenda), lo devuelto (`venta_devolucion`) y si la prenda ya volvió (`venta_vuelta`).
 * La regla (`vueltaDe`, `pagosDePlata`, `pinEn`) es la del motor. Sin la 028 en la base: `conDevolucion: false`.
 */
async function devolucionDeVenta(sb, f) {
  const { vueltaDe, pagosDePlata, pinEn } = await import('../motor/venta/devolucion.core.mjs')
  const [tienda, tnId] = f.origen === 'tn' ? String(f.origen_ref || '').split(':') : []
  const [pagos, orden, devs, volvio, pend] = await Promise.all([
    sb.from('venta_pago').select('monto, cuenta:cuenta_cobro_id (medio)').eq('venta_id', f.id),
    tienda && /^\d+$/.test(tnId || '') ? sb.from('tn_orden').select('estado').eq('tienda', tienda).eq('tn_id', tnId).maybeSingle() : Promise.resolve({ data: null }),
    sb.from('venta_devolucion').select('forma, medio, monto, usuario, ocurrida_en, cuenta:cuenta_cobro_id (nombre)').eq('venta_id', f.id).order('ocurrida_en'),
    sb.from('venta_vuelta').select('usuario, vuelta_en').eq('venta_id', f.id).maybeSingle(),
    // «Pendiente de devolución» (motor sql/104). Sin la tabla (otra base) ⛔ hay ninguna.
    sb.from('venta_devolucion_pendiente').select('monto, medio, usuario, creada_en, registrada_por, registrada_en').eq('venta_id', f.id).maybeSingle(),
  ])
  if (pagos.error) throw new Error(`venta_pago: ${pagos.error.message}`)
  // Mercado Libre: si salió o está empaquetado lo dice Logística (la regla del motor, la misma con la que anula).
  const estadoMl = f.origen === 'ml' ? await estadoDeVentaMl(sb, f.origen_ref) : null
  if (orden.error) throw new Error(`tn_orden: ${orden.error.message}`)
  const plata = pagosDePlata((pagos.data || []).map((p) => ({ monto: Number(p.monto), cuenta_medio: p.cuenta?.medio ?? null }))).reduce((a, p) => a + p.monto, 0)
  return devolucionDeFicha({
    plata, subtotal: Number(f.subtotal), total: Number(f.total), vueltaSiAnula: vueltaDe(orden.data?.estado ?? estadoMl), pin: pinEn(f.marca),
    devoluciones: devs.error ? [] : devs.data, volvio: volvio.error ? null : volvio.data, conDevolucion: !devs.error,
    pendiente: pend?.error ? null : pend?.data ?? null,
  })
}

/**
 * Las liquidaciones EN CURSO del monitor con sus productos aplicados (ERP › Precios), por el cliente del MONITOR: el rol del
 * motor ⛔ tiene permiso sobre `liquidaciones` (medido en prod, 20-oct).
 */
async function leerLiquidaciones(marca) {
  const { url, key } = cfgDeMarca(marca)
  const b = createClient(url, key)
  const liqs = await b.from('liquidaciones').select('id, store, nombre, datos').eq('estado', 'en_curso')
  if (liqs.error) throw new Error(`liquidaciones: ${liqs.error.message}`)
  if (!liqs.data?.length) return []
  const items = await b.from('liquidacion_items').select('liq_id, pid, datos').eq('estado', 'aplicado').in('liq_id', liqs.data.map((l) => l.id)).limit(5000)
  if (items.error) throw new Error(`liquidacion_items: ${items.error.message}`)
  const porId = new Map(liqs.data.map((l) => [l.id, l]))
  return items.data.map((i) => {
    const l = porId.get(i.liq_id)
    return { product_id: String(i.pid), store: l.store, nombre: l.nombre, hasta: l.datos?.hasta ?? null, precio: i.datos?.decision?.precioSale ?? null }
  })
}

/** Abre la conexión del motor de la marca, corre `fn(db, motor)` y la cierra. Sin la variable: 409, dicho. */
export async function conMotor(marca, que, fn) {
  const conexion = process.env[PG_DE_MARCA[marca]]
  if (!conexion) {
    console.error(`[erp] ${que}: falta ${PG_DE_MARCA[marca]} en este servidor`)
    return { status: 409, error: 'Todavía no disponible.' }
  }
  const [{ default: pg }, motor] = await Promise.all([import('pg'), import('../motor/venta/registrar.mjs')])
  const db = new pg.Client({ ...configPg(conexion), connectionTimeoutMillis: 5000, statement_timeout: 15000 })
  try {
    await db.connect()
    return await fn(db, motor)
  } finally {
    await db.end().catch(() => {})
  }
}

const errorDelMotor = (r) => ({ status: r.error.codigo === 'NO_ENCONTRADA' ? 404 : 409, error: textoDelMotor(r.error) })

/**
 * ¿La venta cargó una gift card a la que ya ⛔ le queda ese saldo? Devuelve qué decir, o null. Sólo mira las ventas con el producto
 * «Gift card»; si es una y ⛔ se puede leer la tarjeta, frena.
 */
async function giftYaUsada(db, marca, ventaId) {
  const v = (await db.query(`select v.origen_ref from venta v where v.id = $1 and v.origen = 'caja'
    and exists (select 1 from venta_linea l join producto p on p.id = l.product_id where l.venta_id = v.id and to_jsonb(p) ->> 'clase' = 'gift_card')`, [ventaId])).rows[0]
  if (!v) return null
  const { url, key } = cfgDeMarca(marca)
  const sb = createClient(url, key)
  const NO_SE_PUDO = 'No se pudo leer el saldo de la gift card: la venta NO se anuló. Probá de nuevo.'
  const fila = await sb.from('caja_venta').select('gift').eq('id', String(v.origen_ref)).maybeSingle()
  if (fila.error || !fila.data) return NO_SE_PUDO
  const cargadas = (fila.data.gift && fila.data.gift.ventas) || []
  const t = await sb.from('caja_gift_card').select('codigo, saldo').in('codigo', cargadas.map((x) => x.codigo))
  if (t.error) return NO_SE_PUDO
  const saldo = new Map((t.data || []).map((x) => [x.codigo, Number(x.saldo) || 0]))
  const mal = cargadas.find((x) => (saldo.get(x.codigo) ?? 0) < Number(x.monto))
  return mal ? `La gift card ····${String(mal.codigo).slice(-4)} ya se usó: le quedan $${(saldo.get(mal.codigo) ?? 0).toLocaleString('es-AR')}. No se puede anular su venta.` : null
}

/** Anula una venta propia con motivo (sólo admin: lo chequea el handler). La plata vuelve a los mismos pagos. */
export async function anularVentaPropia({ marca, body, usuario, enCaja = false }) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  const a = leerAnular(body)
  if (a.error) return { status: 400, error: a.error }
  return conMotor(marca, 'Anular', async (db, { anularVenta }) => {
    // 🎁 La venta de una gift card que ya se usó ⛔ se anula: se devolvería plata de un saldo gastado. Va ANTES del motor.
    const usada = await giftYaUsada(db, marca, a.ventaId)
    if (usada) return { status: 409, error: usada }
    // §17: la devolución SIEMPRE va (plata o saldo); el PIN (`DEVOLUCION_CON_PIN`) está apagado ⇒ ⛔ se manda `autoriza`.
    const r = await anularVenta(db, { venta_id: a.ventaId, motivo: a.motivo, usuario, devolucion: a.devolucion, ...(a.cliente ? { cliente: a.cliente } : {}) })
    if (!r.ok) return errorDelMotor(r)
    // Una venta de la CAJA (Stunned: `caja_venta.destino = 'erp'`) queda anulada también en su fila, para el cierre del turno.
    // ⛔ Frena: la anulación ya está hecha en el motor; si no se pudo anotar, se avisa.
    let cajaSinAnotar = null
    try {
      const o = (await db.query('select origen, origen_ref from venta where id = $1', [a.ventaId])).rows[0]
      if (o && o.origen === 'caja' && o.origen_ref) {
        const { url, key } = cfgDeMarca(marca)
        const n = await anotarAnuladaDelErp(createClient(url, key), String(o.origen_ref), { por: usuario, motivo: a.motivo, enCaja })
        if (n.error) cajaSinAnotar = n.error
      }
    } catch (e) { cajaSinAnotar = String((e && e.message) || e).slice(0, 200) }
    if (cajaSinAnotar) console.error(`[erp] anulada ${a.ventaId} sin anotar en caja_venta: ${cajaSinAnotar}`)
    return { ok: true, movimientos: r.movimientos, ncPendiente: r.nc_pendiente, vuelta: r.vuelta, devolucion: r.devolucion, saldo: r.saldo ?? null, ...(cajaSinAnotar ? { cajaSinAnotar } : {}) }
  })
}

/** §17 La prenda de una anulada «a desarmar» / «a recibir» VOLVIÓ (se escaneó el desarme): recién ahí el libro la suma. */
export async function confirmarVueltaPropia({ marca, body, usuario }) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  const ventaId = String(body?.ventaId ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(ventaId)) return { status: 400, error: 'Venta inválida' }
  return conMotor(marca, 'Confirmar el desarme', async (db, { confirmarVuelta }) => {
    const r = await confirmarVuelta(db, { venta_id: ventaId, usuario: usuario || 'monitor' })
    if (!r.ok) return errorDelMotor(r)
    return { ok: true, movimientos: r.movimientos, vuelta: r.vuelta }
  })
}

/**
 * «A recibir» (Bruno 12-dic, punto 6 del doc de Darío): lo escaneado vuelve a la ubicación elegida; lo demás «No volvió», con un gasto
 * de post-venta al costo de la venta y el motivo (motor `resolverVuelta`). Las del Día de arreglos (`EN_ARREGLO`) ⛔ se resuelven acá.
 */
export async function resolverVueltaPropia({ marca, body, usuario }) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  const ventaId = String(body?.ventaId ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(ventaId)) return { status: 400, error: 'Venta inválida' }
  const recibidas = body?.recibidas && typeof body.recibidas === 'object' && !Array.isArray(body.recibidas) ? body.recibidas : {}
  // Un producto sacado de un carrito de Mercado Libre (motor sql/130): se resuelve su corrección, ⛔ la venta (sigue en pie).
  if (body?.correccionId != null) {
    if (!/^[0-9a-f-]{36}$/i.test(String(body.correccionId))) return { status: 400, error: 'Producto inválido' }
    const { resolverCorreccionVuelta } = await import('../motor/venta/correccion-vuelta.mjs')
    return conMotor(marca, 'A recibir', async (db) => {
      const r = await resolverCorreccionVuelta(db, { correccion_id: String(body.correccionId), usuario: usuario || 'monitor', deposito: body?.deposito ? String(body.deposito) : undefined, recibidas, motivo: String(body?.motivo ?? '') })
      if (!r.ok) return errorDelMotor(r)
      return { ok: true, recibidas: r.recibidas, no_volvieron: r.no_volvieron, movimientos: r.movimientos, ajuste: r.ajuste }
    })
  }
  return conMotor(marca, 'A recibir', async (db, { resolverVuelta }) => {
    const [v] = (await db.query('select numero::text as numero from venta where id = $1', [ventaId])).rows
    if (v && enArreglo(marca, v.numero)) return { status: 409, error: `La venta ${v.numero} se arregla el Día de arreglos.` }
    const r = await resolverVuelta(db, { venta_id: ventaId, usuario: usuario || 'monitor', deposito: body?.deposito ? String(body.deposito) : undefined, recibidas, motivo: String(body?.motivo ?? '') })
    if (!r.ok) return errorDelMotor(r)
    return { ok: true, recibidas: r.recibidas, no_volvieron: r.no_volvieron, movimientos: r.movimientos, ajuste: r.ajuste }
  })
}

/**
 * El cambio en el local (`erp › Caja`): entra lo devuelto, sale lo nuevo, y la diferencia se cobra o
 * queda a favor. 🔑 Hasta el corte de GN es de PRUEBA (⛔ mueve el libro): el local sigue cambiando en GN.
 * Que ⛔ se devuelva más de lo vendido lo hace cumplir el motor (`DEVUELVE_DE_MAS`), y la diferencia la
 * vuelve a sumar él: si ⛔ coincide con el pago, 409.
 */
/**
 * El saldo a favor de una clienta, por documento (el del MISMO libro que la venta que se cambia: `prueba`, por defecto el de prueba): para
 * ofrecerlo como forma de pago en el cambio. Lee la vista `saldo_favor` del motor (contrato §6).
 * @param {{ marca: string, doc: any, prueba?: boolean, linea?: string | null }} x
 */
export async function saldoDeClienta({ marca: base, doc, prueba = true, linea = null }) {
  if (!MARCAS.includes(base)) return { status: 400, error: 'Marca inválida' }
  // El saldo es de la marca de la VENTA (lo guarda el cambio con ella): Stunned vive en la base de Zattia con marca `stunned`.
  if (linea != null && baseDeLinea(linea) !== base) return { status: 400, error: 'Línea inválida' }
  const marca = linea || base
  const d = String(doc ?? '').replace(/\D/g, '')
  if (!/^\d{7,11}$/.test(d)) return { status: 400, error: 'Documento inválido' }
  const { url, key } = cfgDeMarca(base)
  const sb = createClient(url, key)
  // La ficha es UNA por empresa y documento (§11): sin la empresa, dos empresas en la misma base harían
  // que `maybeSingle` falle con dos filas, o que el saldo saliera de la ficha de la otra.
  const empresa = await empresaDeMarca(sb, marca)
  if (!empresa) return { status: 409, error: `La marca ${marca} no está en Areben Gestión.` }
  const cl = await sb.from('cliente').select('id, nombre').eq('empresa_id', empresa).eq('doc', d).maybeSingle()
  if (cl.error) throw new Error(`cliente: ${cl.error.message}`)
  if (!cl.data) return { cliente: null, saldo: 0 }
  const s = await sb.from('saldo_favor').select('saldo').eq('cliente_id', cl.data.id).eq('marca', marca).eq('prueba', prueba).maybeSingle()
  if (s.error) throw new Error(`saldo_favor: ${s.error.message}`)
  return { cliente: { nombre: cl.data.nombre }, saldo: Number(s.data?.saldo || 0) }
}

const sinBikinis = (kits) => {
  console.error('[erp] cambio: conjuntos', kits.error || 'sin conexión')
  return { status: 503, error: 'No se pudieron leer las bikinis de Areben Gestión: el cambio NO se guardó. Probá de nuevo en un momento.' }
}

export async function cambiarVentaPropia({ marca, body, usuario }) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  const c = leerCambiar(body)
  if (c.error) return { status: 400, error: c.error }
  const cajaDe = marcaDeCaja(marca)
  if (!cajaDe) return { status: 400, error: 'El cambio en la Caja es de Zattia y BDI.' }
  // 🔑 El cambio SUELTO (venta de GN o sin ticket) es de la línea que ya cortó (`erp_corte`): Stunned desde el 28-oct, BDI y
  // Zattia desde su corte. Lo decide `marcaDelCambio` adentro, con la línea del PRODUCTO.
  // Sin ticket, el PIN de la encargada se verifica ACÁ (⛔ un `autoriza` armado en el navegador), antes de abrir el cambio.
  let autoriza = null
  if (c.modo === 'sin_ticket' || c.desestimar || c.bonificar || c.fueraDePlazo) {
    const a = await autorizarConPin({ marca, persona: c.pin.persona, pin: c.pin.pin }, { conMotor })
    if (!a.autoriza) return { status: a.status || 403, error: a.error || 'PIN incorrecto' }
    autoriza = a.autoriza
  }
  const { url, key } = cfgDeMarca(marca)
  const sb = createClient(url, key)
  // 🔑 El cambio es un COBRO (Bruno 7-dic): lo que se lleva se vende como una venta normal, con las promos del día de la Caja
  // (`nuevasDelCambio`, el MISMO núcleo que la pantalla); lo devuelto lo paga a su lista. Con las reglas de HOY.
  let reglas
  try {
    reglas = await reglasDeHoy(sb, marca, await reglasGuardadas(sb, marca, cajaDe))
    const { nuevas } = nuevasDelCambio({ items: c.items, reglas, hoy: fechaLocal(new Date()) })
    c.nuevas = nuevas.map((f, i) => ({ ...c.nuevas[i], ...f }))
  } catch (e) {
    return { status: 400, error: e.message }
  }
  return conMotor(marca, 'El cambio', async (db, { registrarCambio }) => {
    // La venta que se cambia manda la MARCA y el `prueba` del cambio (el motor ⛔ cambia una de prueba con uno real ni
    // al revés, ni entre marcas). Stunned vive en la base de Zattia con marca `stunned`: mandar la de la Caja daba OTRA_MARCA.
    // El suelto es de la línea de sus productos, permitido si esa línea cortó, y REAL (`prueba: false`): ⛔ una llave.
    let marcaVenta, prueba, devueltas, diferencia, original_gn = null, fechaGn = null
    if (c.modo === 'erp') {
      const [orig] = (await db.query('select prueba, marca, origen, gn_sale_id from venta where id = $1', [c.ventaId])).rows
      marcaVenta = orig ? orig.marca : marca
      prueba = orig ? orig.prueba === true : true
      // 🔴 Revisión 10-nov: la venta DE PRUEBA de una línea que ya cortó es la copia del paralelo de una venta de GN. Cambiarla
      // dejaba el cambio de prueba y ⛔ movía el stock, callado. Se cambia como venta de Gestión Nube (real).
      if (prueba && orig && lineaEnErp(await cortesDe(db), orig.marca)) {
        return { status: 409, error: 'Venta de prueba: buscala con su número del sistema anterior.' }
      }
      devueltas = c.devueltas.map((d) => ({ linea_id: d.linea_id, cantidad: d.cantidad }))
      // La diferencia con la MISMA cuenta que el motor: lo devuelto al precio que se pagó, y la historia de GN que hizo la Caja a
      // la lista que guardó la Caja (`aLaListaDeLaCaja`: sin esto la pantalla y el motor difieren en el redondeo ⇒ 409).
      const leidas = (await db.query('select id, product_id, size_id, cantidad, importe from venta_linea where venta_id = $1', [c.ventaId])).rows
        .map((l) => ({ id: l.id, product_id: l.product_id, size_id: l.size_id, cantidad: Number(l.cantidad), importe: Number(l.importe) }))
      const lineas = aLaListaDeLaCaja(leidas, await renglonesDeLaCaja(sb, orig))
      diferencia = diferenciaDeCambio({ lineas, devueltas: c.devueltas.map((d) => ({ lineaId: d.linea_id, cantidad: d.cantidad })), nuevas: c.nuevas })
    } else if (c.modo === 'varias') {
      // Varias ventas del ERP en un cambio (Bruno 7-dic): todas de UNA marca y reales; cada devuelta va con la línea de SU venta
      // (`linea_origen_id`) y el motor pone el precio pagado y controla lo ya cambiado línea por línea.
      const ids = [...new Set(c.devueltas.map((d) => d.linea_id))]
      const deLineas = (await db.query(`select l.id, l.venta_id, v.marca, v.prueba, v.estado, v.origen, v.gn_sale_id from venta_linea l join venta v on v.id = l.venta_id
        where l.id = any($1::uuid[])`, [ids])).rows
      if (deLineas.length !== ids.length) return { status: 400, error: 'Ese producto no es de una venta de Areben Gestión.' }
      if (new Set(deLineas.map((l) => l.marca)).size > 1) return { status: 400, error: 'Un cambio es de una sola marca: las ventas tienen que ser de la misma marca.' }
      if (deLineas.some((l) => l.prueba === true)) return { status: 409, error: 'Una venta de prueba se cambia sola, no junto con otras.' }
      // 🔑 Bruno 7-dic: la venta con su propia factura se cambia SOLA (su cambio lleva la NC contra esa factura); el resto, al lote.
      const ventasDev = [...new Set(deLineas.map((l) => l.venta_id))]
      const [fac] = (await db.query(`select v.numero from venta_factura f join venta v on v.id = f.venta_id where f.tipo = 'factura' and f.venta_id = any($1::uuid[]) limit 1`, [ventasDev])).rows
      if (fac) return { status: 409, error: `La venta #${fac.numero} tiene factura: se cambia sola.` }
      marcaVenta = deLineas[0].marca
      prueba = false
      devueltas = c.devueltas.map((d) => ({ linea_origen_id: d.linea_id, cantidad: d.cantidad }))
      // La diferencia con la MISMA cuenta que el motor: cada venta con su lista de la Caja (`aLaListaDeLaCaja`), como la de una venta.
      const ventaIds = [...new Set(deLineas.map((l) => l.venta_id))]
      const todas = (await db.query('select id, venta_id, product_id, size_id, cantidad, importe from venta_linea where venta_id = any($1::uuid[])', [ventaIds])).rows
      const lineas = []
      for (const vid of ventaIds) {
        const v = deLineas.find((l) => l.venta_id === vid)
        const leidas = todas.filter((l) => l.venta_id === vid).map((l) => ({ id: l.id, product_id: l.product_id, size_id: l.size_id, cantidad: Number(l.cantidad), importe: Number(l.importe) }))
        lineas.push(...aLaListaDeLaCaja(leidas, await renglonesDeLaCaja(sb, { origen: v.origen, gn_sale_id: v.gn_sale_id })))
      }
      diferencia = diferenciaDeCambio({ lineas, devueltas: c.devueltas.map((d) => ({ lineaId: d.linea_id, cantidad: d.cantidad })), nuevas: c.nuevas })
    } else {
      const cortes = await cortesDe(db)
      // La línea de lo que se lleva, del producto y del SKU de la variante en el espejo (⛔ el que manda la pantalla).
      const skusNuevas = await skusDeVariantes(sb, c.nuevas)
      const lineasNuevas = await lineasDePrendas(sb, marca, c.nuevas.map((n) => ({ product_id: n.product_id, sku: skusNuevas.get(`${n.product_id}:${n.size_id}`) ?? null })))
      let lineasDevueltas
      if (c.modo === 'gn') {
        const g = await ventaGnDeCambio({ sb, db, store: marca, gnVentaId: c.gnVentaId, lineas: lineasEnErp(cortes, marca) })
        if (g.status) return g
        const porPrenda = new Map(g.lineas.map((l) => [`${l.product_id}:${l.size_id}`, l]))
        devueltas = []
        lineasDevueltas = []
        for (const d of c.devueltas) {
          const l = porPrenda.get(`${d.product_id}:${d.size_id}`)
          if (!l) return { status: 400, error: `Ese producto no está en la venta ${g.venta.numero} del sistema anterior.` }
          devueltas.push({ product_id: d.product_id, size_id: d.size_id, sku: l.sku, cantidad: d.cantidad, precio: l.precio })
          lineasDevueltas.push(l.linea)
        }
        fechaGn = g.venta.fecha
        original_gn = { sale_id: g.venta.id, numero: g.venta.numero, fecha: g.venta.fecha, lineas: g.lineas.map((l) => ({ product_id: l.product_id, size_id: l.size_id, cantidad: l.cantidad })) }
      } else {
        const skus = await skusDeVariantes(sb, c.devueltas)
        devueltas = c.devueltas.map((d) => ({ ...d, sku: skus.get(`${d.product_id}:${d.size_id}`) ?? d.sku ?? null }))
        lineasDevueltas = await lineasDePrendas(sb, marca, c.devueltas.map((d) => ({ product_id: d.product_id, sku: skus.get(`${d.product_id}:${d.size_id}`) ?? null })))
      }
      // Un cambio es de UNA marca (Bruno, 26-oct) y esa marca ya cortó; lo que pasa es real.
      const m = marcaDelCambio({ cortes, devueltas: lineasDevueltas, nuevas: lineasNuevas })
      if (m.error) return { status: 400, error: m.error }
      marcaVenta = m.marca
      prueba = false
      diferencia = diferenciaDeCambioSuelto({ devueltas, nuevas: c.nuevas })
    }
    if (c.modo === 'erp' || c.modo === 'varias') {
      const yaCambiada = await frenoDeLaCopia(db, c.devueltas, c.id)
      if (yaCambiada) return { status: 409, error: yaCambiada }
    }
    // ⏳ Más de 30 días desde la venta: sólo con el PIN de la encargada (Bruno 24-dic). La falla tiene su propio plazo y el que se retira en
    // el local se pidió en término.
    let plazo = null
    if (c.modo !== 'sin_ticket' && !c.fallaId && !c.cambioId && !prueba) {
      const fechas = c.modo === 'gn' ? [fechaGn] : (await db.query('select distinct v.ocurrida_en as fecha from venta v join venta_linea l on l.venta_id = v.id where l.id = any($1::uuid[])', [c.devueltas.map((d) => d.linea_id)])).rows.map((x) => x.fecha)
      if (fechas.some((f) => ventaFueraDePlazo(f))) {
        if (!autoriza) return { status: 409, error: 'Pasaron más de 30 días: necesita el PIN de la encargada.' }
        plazo = { autoriza: autoriza.usuario }
      }
    }
    // 🩱 Lo que se lleva de una bikini (Bruno 21/22-nov): la bikini entera y a su precio, o la parte que vuelve sola en OTRO talle, a
    // lo que vale la parte. Lo que vuelve lo frena el motor (`CONJUNTO_INCOMPLETO`). Sin poder leer las bikinis, un cambio que se
    // lleva una ⛔ se registra.
    const conMarca = c.nuevas.some((n) => n.conjunto)
    const kits = await conjuntosDeCaja(marca).catch((e) => ({ error: e && e.message }))
    if (!kits.conjuntos && c.devueltas.some((d) => d.volvio != null)) return sinBikinis(kits)
    if (kits.conjuntos) {
      let delOriginal = null
      let vuelven = devueltas.map((d, i) => ({ ...d, volvio: c.devueltas[i].volvio }))
      let sueltas = null
      /** El producto de cada devuelta (para el talle que volvió). */
      let productos = vuelven.map((d) => Number(d.product_id))
      if (c.modo === 'erp' || c.modo === 'varias') {
        // Cada venta con SUS bikinis: las partes sueltas se suman venta por venta (en una de una venta, es una sola).
        const { conjuntosDe } = await import('../motor/venta/conjuntos.mjs')
        const lineasDev = (await db.query('select l.id, l.venta_id, l.product_id, l.size_id, v.detalle from venta_linea l join venta v on v.id = l.venta_id where l.id = any($1::uuid[])', [c.devueltas.map((d) => d.linea_id)])).rows
        const porLinea = new Map(lineasDev.map((l) => [l.id, l]))
        productos = c.devueltas.map((d) => Number(porLinea.get(d.linea_id)?.product_id))
        sueltas = []
        for (const vid of [...new Set(lineasDev.map((l) => l.venta_id))]) {
          delOriginal = conjuntosDe(lineasDev.find((l) => l.venta_id === vid))
          vuelven = c.devueltas.filter((d) => porLinea.get(d.linea_id)?.venta_id === vid).map((d) => ({ product_id: Number(porLinea.get(d.linea_id)?.product_id), size_id: Number(porLinea.get(d.linea_id)?.size_id), cantidad: d.cantidad, volvio: d.volvio }))
          sueltas.push(...piezasSueltas(delOriginal, vuelven, kits.conjuntos))
        }
      }
      // 🔑 El talle que volvió (Bruno 19-dic, «entra lo que dice el escaneado»): otro talle de la MISMA parte, de los que existen. El
      // motor lo escribe en la línea del cambio y en el stock; la plata y lo ya cambiado siguen por la línea del ticket.
      if (c.devueltas.some((d) => d.volvio != null)) {
        if (c.devueltas.some((d, i) => d.volvio != null && !tallesDeParte(kits.conjuntos, productos[i]).some((t) => t.size_id === d.volvio))) {
          return { status: 400, error: 'Ese talle no es de la parte de la bikini que devuelve.' }
        }
        const skus = await skusDeVariantes(sb, productos.filter(Boolean).map((product_id) => ({ product_id })))
        devueltas = devueltas.map((d, i) => { const size_id = c.devueltas[i].volvio; return size_id == null ? d : { ...d, volvio: { size_id, sku: skus.get(`${productos[i]}:${size_id}`) ?? null } } })
      }
      try {
        exigirConjuntos(c.nuevas, kits.conjuntos, { sueltas: sueltas ?? piezasSueltas(delOriginal, vuelven, kits.conjuntos) })
      } catch (e) {
        return { status: 400, error: e.message }
      }
    } else if (conMarca) {
      return sinBikinis(kits)
    }
    // Qué renglones de lo que se lleva forman cada bikini (como la venta de la Caja): el ticket y un próximo cambio los leen de ahí.
    const conjuntosNuevos = conMarca ? detalleDeConjuntos(c.nuevas) : []
    // El cobro con las reglas de HOY de la Caja: el descuento de la forma de pago lo pone el servidor.
    /** @type {{ pagos: any[], total: number, espera: number }} */
    let cobrado
    // 🎁 «Bonificar la diferencia» (Bruno 21-dic): la diferencia ENTERA se baja de lo que se lleva (`bonificarNuevas`) ⇒ el motor ve un
    // cambio sin diferencia y sin pagos. Va DESPUÉS de las bikinis (se exigen a su precio). Queda en `detalle.bonificacion` con el motivo.
    let bonificacion = null
    if (c.bonificar) {
      if (!(diferencia > 0)) return { status: 400, error: 'No hay diferencia para bonificar.' }
      try {
        c.nuevas = bonificarNuevas(c.nuevas, diferencia)
      } catch (e) {
        return { status: 400, error: e.message }
      }
      bonificacion = { monto: diferencia, motivo: c.bonificar.motivo, autoriza: autoriza ? autoriza.usuario : null }
      diferencia = 0
    }
    try {
      cobrado = cobroDelCambio({ diferencia, pagos: c.pagos, reglas, nuevas: c.nuevas, saldo: c.saldo })
    } catch (e) {
      return { status: 400, error: e.message }
    }
    if (c.total != null && Math.round(c.total * 100) !== Math.round(cobrado.total * 100)) {
      return { status: 409, error: 'El total cambió: recargá la venta.', total: cobrado.total }
    }
    // El CB que ⛔ se puede retirar se dice ANTES de que la clienta transfiera.
    const freno = c.cambioId || c.cancelaCambioId ? await frenoDelRetiro(db, { id: c.cambioId ?? c.cancelaCambioId, ventaId: c.ventaId, cambioRef: c.id, cancela: !c.cambioId }) : null
    if (freno) return { status: 409, error: freno }
    // 🔑 Con transferencia se ESPERA el pago, como en la Caja (Bruno, 14-oct): recién con el pago encontrado
    // en Mercado Pago (o confirmado a mano con el comprobante, sin cuenta conectada) se registra el cambio.
    let mp = null
    if (cobrado.espera > 0) {
      const t = await esperarTransferencia({ sb, db, marca, c, espera: cobrado.espera, usuario, reglas })
      if (t.status) return t
      if (!t.llego) return { ok: true, esperando: true, espera: cobrado.espera, total: cobrado.total, ...t.para }
      mp = t.mp
      // «Cambiar cuenta»: adónde fue la plata lo dice la CUENTA REAL del cobro de transferencia (el motor la toma como
      // excepción a la ruta: `fuera_de_ruta`, areben-motor #34).
      if (t.cuentaReal) {
        cobrado = { ...cobrado, pagos: cobrado.pagos.map((p) => (typeof p.cuenta === 'number' && medioDeCuenta(p.cuenta, reglas) === 'transferencia' ? { ...p, cuenta_real: t.cuentaReal, fuera_de_ruta: true } : p)) }
      }
    } else if (c.salida) {
      return { status: 409, error: 'El cambio no espera una transferencia.' }
    }
    // El saldo a favor paga con la cuenta «Saldo a favor» del motor (va por uuid: ⛔ tiene cuenta en GN).
    if (cobrado.pagos.some((p) => p.cuenta === 'saldo')) {
      const [cs] = (await db.query(`select id from cuenta_cobro where marca = $1 and medio = 'saldo'`, [marcaVenta])).rows
      if (!cs) {
        console.error('[erp] cambio: falta la cuenta «Saldo a favor» (base sin la 007)', marcaVenta)
        return { status: 409, error: 'Todavía no disponible.' }
      }
      cobrado = { ...cobrado, pagos: cobrado.pagos.map((p) => (p.cuenta === 'saldo' ? { ...p, cuenta: cs.id } : p)) }
    }
    // «ERP sin CG» (Bruno, 10-nov), como la venta: va al final, con la cuenta real de «Cambiar cuenta» ya puesta.
    cobrado = { ...cobrado, pagos: pagosSinCajaGerencia(cobrado.pagos, reglas) }
    const r = await registrarCambio(db, {
      origen: 'caja', origen_ref: c.id, marca: marcaVenta, usuario: usuario || 'erp', prueba, deposito: 'local',
      ...(c.modo === 'erp' ? { venta_original_id: c.ventaId } : {}),
      ...(c.fallaId ? { falla_id: c.fallaId } : {}),
      ...(c.cambioId ? { cambio_retiro_id: c.cambioId } : {}),
      ...(c.cancelaCambioId ? { cancela_retiro_id: c.cancelaCambioId } : {}),
      ...(original_gn ? { original_gn } : {}),
      // El PIN pedido sólo por el plazo ⛔ autoriza otra cosa en el motor (vender sin stock).
      ...(autoriza && (c.modo === 'sin_ticket' || c.desestimar || c.bonificar) ? { autoriza } : {}),
      ...(c.desestimar ? { devolucion: { forma: 'desestima' } } : {}),
      devueltas, nuevas: c.nuevas, pagos: cobrado.pagos,
      ...(c.cliente ? { cliente: c.cliente } : {}),
      ...(mp || conjuntosNuevos.length || bonificacion || plazo ? { detalle: { ...(plazo ? { fuera_de_plazo: plazo } : {}), ...(mp ? { mp } : {}), ...(conjuntosNuevos.length ? { conjuntos: conjuntosNuevos } : {}), ...(bonificacion ? { bonificacion } : {}) } } : {}),
    })
    if (!r.ok) return errorDelMotor(r)
    const alerta = mp && (mp.cruce === 'comprobante' || mp.cruce === 'otra_cuenta') && !r.ya_existia
      ? { mp, venta: { id: c.id, total: cobrado.total, espera_monto: cobrado.espera, erp_numero: Number(r.venta?.numero) || null, creada_en: mp.desde || new Date().toISOString(),
        renglones: c.nuevas.map((n) => ({ nombre: n.nombre ?? n.product_name ?? null, talle: n.talle ?? n.size_name ?? null, cantidad: n.cantidad })) } }
      : null
    return { ok: true, venta: r.venta, total: cobrado.total, aFavor: r.a_favor, desestimado: r.desestimado ?? 0, saldo: r.saldo ?? null, ncPendiente: r.nc_pendiente, yaExistia: !!r.ya_existia, ...(marca === 'zattia' ? { alDeposito: await alDepositoDe(db, { ventaId: r.venta.id, cambioId: c.cambioId ?? c.cancelaCambioId }) } : {}), alerta }
  }).then(async (out) => {
    if (!out || !out.alerta) return out
    const { alerta, ...resto } = out
    const mail = await mandarAlertaCambio({ sb, marca, usuario, ...alerta }).catch((e) => ({ error: e && e.message }))
    return { ...resto, mail }
  })
}

/**
 * El mail EN EL MOMENTO a Darío y Bruno cuando el cambio sale con «Comprobante verificado» o «Cambiar cuenta» (Bruno 10-dic, el
 * mismo de la venta: `mailAlerta`, por el Mailer = SES). El que ⛔ sale ⛔ frena el cambio: ya se registró; queda en la respuesta.
 */
async function mandarAlertaCambio({ sb, marca, usuario, mp, venta }) {
  const mailer = { url: process.env.MAILER_URL, key: process.env.MAILER_TICKET_KEY, fetch }
  let configurada = null
  try { configurada = (await cuentasDe(sb, marca)).enUso?.nombre ?? null } catch { /* el nombre es una ayuda */ }
  const m = mailAlerta({
    que: mp.cruce === 'otra_cuenta' ? 'cuenta' : 'comprobante', tipo: 'cambio', marca: marca.toUpperCase(), venta, configurada,
    titular: mp.titular ? { nombre: mp.titular } : null, banco: mp.banco ?? null, autoriza: mp.autoriza, por: usuario || null, nota: mp.nota ?? null,
    operacion: mp.operacion ?? null, pago: mp.pago_id ? { id: mp.pago_id, monto: mp.monto ?? venta.espera_monto, cuando: mp.pago_en } : null,
  })
  const para = String(process.env.MAIL_CAJA_A || 'brunoarevalo@arebensrl.com,darioarevalo@arebensrl.com').split(',').map((x) => x.trim()).filter(Boolean)
  const r = await pedirAvisoInterno(mailer, { para, ...m })
  return r.ok ? { enviado_en: new Date().toISOString(), a: r.enviados } : { error: r.configurado ? r.motivo : 'Falta la conexión con Mailer' }
}

/**
 * La línea de cada prenda del cambio, del PRODUCTO del espejo (`productos`: SKU y, en Zattia, el proveedor de respaldo) y el SKU de la
 * variante que pasa quien llama (`lineaDelRenglon`, la MISMA regla que la venta de la Caja). En BDI todo es BDI: ⛔ se consulta (su
 * espejo ⛔ tiene `proveedor`). TIRA si la base ⛔ contesta.
 * @param {any} sb @param {string} store @param {Array<{ product_id: number | string, sku?: string | null }>} prendas @returns {Promise<string[]>}
 */
async function lineasDePrendas(sb, store, prendas) {
  if (store !== 'zattia') return prendas.map((r) => lineaDelRenglon(store, r, null))
  const ids = [...new Set(prendas.map((r) => Number(r.product_id)).filter(Number.isInteger))]
  const { data, error } = ids.length ? await sb.from('productos').select('id, sku, proveedor').in('id', ids) : { data: [], error: null }
  if (error) throw new Error(`productos: ${error.message}`)
  const porId = new Map((data || []).map((p) => [Number(p.id), p]))
  return prendas.map((r) => lineaDelRenglon(store, r, porId.get(Number(r.product_id))))
}

/** Los SKU de unas variantes, del espejo `inventario` de la marca. Clave `producto:talle`. */
async function skusDeVariantes(sb, prendas) {
  const ids = [...new Set(prendas.map((p) => Number(p.product_id)))]
  if (!ids.length) return new Map()
  const { data, error } = await sb.from('inventario').select('product_id, size_id, sku').in('product_id', ids)
  if (error) throw new Error(`inventario: ${error.message}`)
  return new Map((data || []).filter((f) => f.sku).map((f) => [`${Number(f.product_id)}:${Number(f.size_id)}`, String(f.sku)]))
}

/**
 * La venta de GESTIÓN NUBE para cambiar en el ERP (Bruno, 27-oct: una línea cortada ⛔ vuelve a GN; lo vendido allá antes del corte
 * se cambia acá). Del espejo de la base (`ventas` + `venta_detalles`), por id o por número; sólo las prendas de las `lineas` que ya
 * cortaron (`lineasEnErp`), cada una con su `linea` (del PRODUCTO), su precio de LISTA por unidad (`listaEnGN`, Bruno 28-oct: el
 * cambio es a lista) y lo ya cambiado en el ERP. 🔑 El precio y la línea los pone ESTO, ⛔ la pantalla. Lo que pasa es real.
 * @param {{ sb: any, db: any, store: string, gnVentaId: string, lineas: string[] }} o
 */
export async function ventaGnDeCambio({ sb, db, store, gnVentaId, lineas: cortadas }) {
  if (!Array.isArray(cortadas)) throw new Error('ventaGnDeCambio: faltan las líneas que ya cortaron.')
  const n = String(gnVentaId).trim()
  if (!/^\d{1,12}$/.test(n)) return { status: 400, error: 'Número de venta inválido' }
  const cols = 'id, number, date_sale, total_price, client_name, sale_state'
  let { data: vs, error } = await sb.from('ventas').select(cols).eq('id', n).limit(1)
  if (!error && !(vs || []).length) ({ data: vs, error } = await sb.from('ventas').select(cols).eq('number', n).limit(1))
  if (error) throw new Error(`ventas: ${error.message}`)
  const v = (vs || [])[0]
  if (!v) return { status: 404, error: `No está la venta ${n} del sistema anterior.` }
  if (/anul|cancel/i.test(String(v.sale_state || ''))) return { status: 409, error: `La venta ${v.number ?? v.id} del sistema anterior está anulada.` }
  const { data: det, error: e2 } = await sb.from('venta_detalles').select('product_id, size_id, size, product_name, quantity, unit_price, total').eq('sale_id', v.id)
  if (e2) throw new Error(`venta_detalles: ${e2.message}`)
  const skus = await skusDeVariantes(sb, det || [])
  const nombre = new Map((det || []).map((d) => [`${Number(d.product_id)}:${Number(d.size_id)}`, { nombre: d.product_name || null, talle: d.size || null }]))
  // Por el talle VENDIDO (lo que volvió en otro talle cuenta en el del ticket): la MISMA cuenta que el motor.
  const { yaCambiadoDeGN } = await import('../motor/venta/cambio-gn.mjs')
  const ya = await yaCambiadoDeGN(db, cortadas, String(v.id))
  const conSku = listaEnGN(det || []).map((l) => { const k = `${l.product_id}:${l.size_id}`; return { ...l, sku: skus.get(k) ?? null, ...nombre.get(k), cambiado: ya.get(k) || 0 } })
  const deCadaUna = await lineasDePrendas(sb, store, conSku)
  const lineas = conSku.map((l, i) => ({ ...l, linea: deCadaUna[i] })).filter((l) => cortadas.includes(l.linea))
  if (!lineas.length) {
    const marcas = cortadas.map((l) => ETIQUETA_LINEA[l] || l).join(' ni de ') || 'marcas que ya cambien acá'
    return { status: 409, error: `La venta ${v.number ?? v.id} del sistema anterior no tiene productos de ${marcas}.` }
  }
  return { venta: { id: String(v.id), numero: v.number ?? String(v.id), fecha: v.date_sale ?? null, cliente: v.client_name ?? null, prueba: false }, lineas }
}

/**
 * La factura A PEDIDO de una venta propia (`erp › Caja`): una sola, con su CAE, por el MISMO `facturarLote` que
 * la masiva (candado, reserva del número, corte resuelto consultando a ARCA). La clave en `facturas` es la venta
 * de GN si la refleja una (`claveDeFactura`): así ninguna de las dos puertas factura dos veces la misma venta.
 * Con CAE, el motor la ata a la venta (`venta_factura`). Si esa fila ⛔ se pudo escribir, la próxima vez que se
 * pide la MISMA factura se ata y se devuelve (⛔ sale otra: el lote la ve facturada).
 * 🔴 Una venta de prueba ⛔ se factura en producción (`puedeFacturar`).
 */

/**
 * 🔑 El punto de venta sale de la marca de la VENTA, ⛔ de la base: Stunned (línea de Zattia) factura con su PV PROPIO
 * (`ARCA_PTOVTA_STUNNED`, el 9 «STUNNED - FACTURA ERP», Bruno 26-oct). Antes caía en el de Zattia.
 */
export const marcaDePuntoDeVenta = (marcaBase, marcaVenta) => (marcaVenta === 'stunned' ? 'stunned' : marcaBase)

export async function facturarVentaPropia({ marca, body, usuario }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  // `deps.pedida`: el receptor ya armado por quien llama (la hoja del pedido mayorista arma el de la FICHA del cliente):
  // sin `cliente` ⇒ ⛔ se guarda otra ficha (las de GN vienen sin documento y `guardarCliente` crearía una segunda).
  const p = deps.pedida || leerFacturar(body)
  if (p.error) return { status: 400, error: p.error }
  const { ambiente, error: errorAmbiente } = ambienteSeguro()
  if (!ambiente) return { status: 409, error: errorAmbiente }
  const b = deps.b || (() => { const { url, key } = cfgDeMarca(marca); return createClient(url, key) })()
  const sb = deps.sb || (deps.repo ? null : baseFacturacion())
  const repo = deps.repo || repoFacturas(sb)
  const buscar = deps.buscarFactura || ((clave) => facturaDeClave(sb, { ambiente, marca, clave }))
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conMotor(marca, 'La factura desde la Caja', fn)

  return correr(async (db) => {
    const [f] = (await db.query('select * from venta_ficha where id = $1', [p.ventaId])).rows
    const clave = f ? claveDeFactura(f) : null
    let ya = null
    // Reimprimir una venta pasada a otra empresa: la factura NUEVA (la última atada), ⛔ la de la clave de la venta.
    const ultima = body?.reimprimir && f ? ultimaFacturaAtada(f.facturas) : null
    if (ultima && (f.facturas || []).filter((x) => x.tipo === 'factura').length > 1) ya = await leerFacturaPorId(sb, ultima.factura_id, deps)
    if (!ya) for (const k of f ? clavesDeFactura(f) : []) if ((ya = await buscar(k))) break
    if (body?.reimprimir && !ya) return { status: 404, error: 'No se encontró la factura de esta venta en este modo de ARCA (prueba o real).' }
    if (ya && !body?.reimprimir) {
      const otra = distintaDeLaPedida(ya, p)
      if (otra) return { status: 409, error: otra }
    }
    // Con la factura ya hecha (`ya`), «ya tiene factura» ⛔ frena: se devuelve la misma (y se ata si faltaba).
    // Con partes (mayoristas), la entera ⛔ sale: la misma condición que el disparador `facturas_no_pasarse`.
    const partes = deps.tienePartes || ((k) => ventaConPartes(sb, { ambiente, marca, clave: k }))
    const conPartes = !ya && !!f && (await partes(clave))
    const frena = puedeFacturar(f, { ambiente, conPartes, facturada: !ya && (f?.facturas || []).some((x) => x.tipo === 'factura') })
    if (frena) return { status: f ? 409 : 404, error: frena }
    if (!ya && clave !== String(f.id)) {
      // La factura que GN ya le hizo (la cajera la facturó en el POS de GN) también cuenta.
      const gn = await b.from('ventas_factura_gn').select('venta_id').eq('venta_id', clave).limit(1)
      if (gn.error) throw new Error(`ventas_factura_gn: ${gn.error.message}`)
      if (gn.data.length) return { status: 409, error: 'Esa venta ya está facturada en el sistema anterior.' }
    }

    // 🔑 La clienta se guarda y la venta queda a su nombre ANTES de pedir el CAE (Bruno, 22-nov: «crear cliente, asociar la
    // factura al cliente y emitirle la factura, todo desde el POS»). Si la ficha ⛔ se guarda, ⛔ sale la factura: todavía no
    // hay nada que no se pueda deshacer. Sólo la primera vez: la que ya tiene factura se devuelve como está.
    const antes = !ya && !body?.reimprimir && !deps.receptorPdf && p.cliente ? await fichaDeLaClienta(db, { venta: f, pedida: p, usuario }) : null
    if (antes?.error) return { status: 409, error: antes.error }
    let factura = ya
    if (!factura) {
      const arca = arcaDe(deps, sb)
      if (!arca) return { status: 409, error: SIN_ARCA }
      const ptoVta = ptoVtaDe(ambiente, marcaDePuntoDeVenta(marca, f.marca), process.env)
      const hoy = diaArgentino(Date.now())
      const r = await facturarLote({
        arca, repo, ambiente, marca, ptoVta, tipo: p.tipo,
        comprobantes: [{ ventaId: clave, mes: mesDeVenta(f.ocurrida_en), tipo: p.tipo, fecha: hoy, total: totalAFacturar(f, { sinEnvio: !!deps.sinEnvio }), receptor: p.receptor }],
        reglas: { umbralIdentificar: UMBRAL_IDENTIFICAR, hoy },
        lote: globalThis.crypto.randomUUID(), usuario,
      })
      if (r.rechazadas.length) return { status: 409, error: `ARCA la rechazó: ${r.rechazadas[0].motivos.join(' · ')}` }
      if (r.noSalen.length) {
        // Facturada entre la lectura y el candado (la masiva u otra caja): se ata la que ya está.
        factura = await buscar(clave)
        if (!factura) return { status: 409, error: r.noSalen[0].motivos.join(' · ') }
      } else factura = r.autorizadas[0]
    }
    if (factura.estado !== 'autorizada') return { status: 409, error: 'La factura de esa venta todavía se está pidiendo: probá de nuevo en un minuto.' }
    const sinAtar = await atarFactura(db, { venta: f, facturaId: factura.id, tipo: 'factura' })
    const { receptor, sinFicha } = deps.receptorPdf
      ? { receptor: deps.receptorPdf, sinFicha: null }
      : antes
      ? { receptor: antes.receptor, sinFicha: antes.aviso }
      : p.cliente && p.tipo === CBTE.FACTURA_A
      ? await guardarFichaA(db, { venta: f, doc: p.receptor.docNro, condicionIva: p.receptor.condicionIva, ...p.cliente })
      : { receptor: await receptorDeFicha(db, { empresaId: f.empresa_id, factura }), sinFicha: null }
    const nombres = await nombresDeVariantes(b, (f.lineas || []).map((l) => l.product_id))
    // Los renglones salen de lo que se FACTURÓ (una ya hecha sin el envío se reimprime sin él).
    const sinEnvio = !!envioDeVenta(f) && Math.round(Number(factura.total) * 100) < Math.round(Number(f.total) * 100)
    return { ok: true, yaEstaba: !!ya, sinAtar, sinFicha, factura: filaParaPdf(factura, { numero: f.detalle?.gn_number ?? f.numero, renglones: renglonesDeVenta(f, nombres, { sinEnvio }), receptor }) }
  })
}

/**
 * La NOTA DE CRÉDITO de una venta propia ANULADA que tenía factura (el «falta la nota de crédito» del anular):
 * la de la factura entera, por `notaDeCredito`, y atada a la venta en el motor (`venta_factura` tipo `nc`).
 * Sólo anulada: a una venta que sigue en pie, una NC le deja la factura anulada y el lote ⛔ la deja refacturar.
 * Repetirla ⇒ el lote contesta «ya tiene nota de crédito» (⛔ sale otra).
 */
export async function notaDeCreditoDeVenta({ marca, body, usuario }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  const ventaId = String(body?.ventaId ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(ventaId)) return { status: 400, error: 'Venta inválida' }
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conMotor(marca, 'La nota de crédito', fn)
  return correr(async (db) => {
    const [f] = (await db.query('select id, estado, facturas from venta_ficha where id = $1', [ventaId])).rows
    if (!f) return { status: 404, error: 'La venta no existe.' }
    const frena = puedeHacerNC(f)
    if (frena) return { status: 409, error: frena }
    // La VIGENTE: con «Facturar a otra empresa» la venta tiene dos y la vieja ya está acreditada.
    const factura = ultimaFacturaAtada(f.facturas)
    const r = await notaDeCredito({ facturaId: factura.factura_id, usuario, desdeVenta: true }, deps)
    if (r.status) return r
    const sinAtar = await atarFactura(db, { venta: f, facturaId: r.autorizada.id, tipo: 'nc' })
    return { ok: true, ambiente: r.ambiente, autorizada: r.autorizada, sinAtar }
  })
}

/** Una fila de `facturas` por su id (⛔ rechazada), o null. */
async function leerFacturaPorId(sb, id, deps = {}) {
  if (deps.leerFacturaId) return deps.leerFacturaId(id)
  const { data, error } = await sb.from('facturas').select('*').eq('id', String(id)).neq('estado', 'rechazada').maybeSingle()
  if (error) throw new Error(`facturas: ${error.message}`)
  return data
}

/** Todas las filas de `facturas` de una venta: las atadas en el motor y las NC que las acreditan. */
async function facturasDeLaVenta(sb, f, deps = {}) {
  if (deps.facturasDeVenta) return deps.facturasDeVenta(f)
  const ids = (f.facturas || []).map((x) => String(x.factura_id)).filter(Boolean)
  if (!ids.length) return []
  const cols = 'id, ambiente, marca, venta_id, tipo, pto_vta, numero, fecha, total, doc_tipo, doc_nro, cond_iva, estado, cae, cae_vence, clase, renglones, cliente_id, asociado_id'
  const a = await sb.from('facturas').select(cols).in('id', ids)
  if (a.error) throw new Error(`facturas: ${a.error.message}`)
  const b = await sb.from('facturas').select(cols).in('asociado_id', ids).in('tipo', [CBTE.NC_A, CBTE.NC_B])
  if (b.error) throw new Error(`facturas (notas de crédito): ${b.error.message}`)
  const porId = new Map([...(a.data || []), ...(b.data || [])].map((x) => [String(x.id), x]))
  return [...porId.values()]
}

/**
 * «FACTURAR A OTRA EMPRESA» (Darío 21-dic, caso Juan Dotti: la factura A a Distrioeste la quería a Technostation; también la B a
 * consumidor final que después pide A). Dos comprobantes, en orden: la NC de la factura VIGENTE entera (`notaDeCredito`, atada a
 * la venta) y una factura NUEVA por el MISMO importe al receptor nuevo, con su propia clave (`claveDeRefactura`: la base deja una
 * factura por clave) y atada a la misma venta. 🔑 La venta, el stock y la cuenta corriente ⛔ se tocan.
 * - Todo lo que puede frenar se mira ANTES de la NC (venta, factura, ARCA conectada, la ficha del receptor nuevo).
 * - Si la NC sale y la factura nueva ⛔: la venta queda sin factura vigente y se dice. Volver a pedirlo hace SÓLO la factura
 *   (sin viva y con una acreditada entera, `puedeRefacturar` deja).
 * - La ficha: el receptor nuevo queda guardado (`guardarCliente`, una por CUIT: así el PDF lleva su razón social). Una venta CON
 *   cliente sigue a su nombre (⛔ se mueve la cuenta corriente); una SIN cliente queda a nombre del nuevo, como en la Caja.
 * `body.simular`: qué factura se acreditaría, ⛔ pide nada.
 */
export async function refacturarVenta({ marca, body, usuario }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  const simular = body?.simular === true
  const p = simular ? { ventaId: String(body?.ventaId ?? ''), tipo: null, receptor: { docTipo: null, docNro: null } } : leerFacturar(body)
  if (p.error) return { status: 400, error: p.error }
  if (!/^[0-9a-f-]{36}$/i.test(p.ventaId)) return { status: 400, error: 'Venta inválida' }
  const { ambiente, error: errorAmbiente } = ambienteSeguro()
  if (!ambiente) return { status: 409, error: errorAmbiente }
  const b = deps.b || (() => { const { url, key } = cfgDeMarca(marca); return createClient(url, key) })()
  const sb = deps.sb || (deps.repo ? null : baseFacturacion())
  const repo = deps.repo || repoFacturas(sb)
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conMotor(marca, 'Facturar a otra empresa', fn)

  return correr(async (db) => {
    const [f] = (await db.query('select * from venta_ficha where id = $1', [p.ventaId])).rows
    const filas = f ? (await facturasDeLaVenta(sb, f, deps)).filter((x) => x.ambiente === ambiente) : []
    const { vivas, acreditadas } = vivasYAcreditadas(filas)
    const frena = puedeRefacturar(f, { vivas, acreditadas, pedida: p })
    if (frena && !(simular && frena === 'La factura ya está a ese nombre.')) return { status: f ? 409 : 404, error: frena }
    const [viva] = vivas
    // El importe: el de la factura que se reemplaza (respeta «sin el envío»); sin viva, el de la última acreditada.
    const base = viva || [...acreditadas].sort((x, y) => String(x.fecha).localeCompare(String(y.fecha))).at(-1)
    const actual = base ? { tipo: Number(base.tipo), ptoVta: Number(base.pto_vta), numero: Number(base.numero), total: Number(base.total), docNro: Number(base.doc_nro), vigente: !!viva } : null
    if (simular) return { ok: true, simulado: true, actual }

    const arca = arcaDe(deps, sb)
    if (!arca) return { status: 409, error: SIN_ARCA }

    // La ficha del receptor nuevo ANTES de la NC: si ⛔ se guarda, ⛔ sale nada.
    let receptorPdf = null, avisoFicha = null, clienteId = f.cliente_id ?? null
    if (p.cliente) {
      if (f.cliente_id) {
        const { guardarCliente } = await import('../motor/venta/registrar.mjs')
        const esA = p.tipo === CBTE.FACTURA_A
        const datos = esA
          ? { nombre: p.cliente.razonSocial, razon_social: p.cliente.razonSocial, condicion_iva: p.receptor.condicionIva, domicilio: p.cliente.domicilio }
          : { nombre: p.cliente.nombre }
        const r = await guardarCliente(db, { empresa_id: f.empresa_id, doc: String(p.receptor.docNro), ...datos })
        if (!r.ok) return { status: 409, error: `No se pudo guardar la empresa nueva: ${r.error.mensaje}. No salió nada.` }
        receptorPdf = { nombre: r.cliente.razon_social || r.cliente.nombre, domicilio: r.cliente.domicilio || null }
      } else {
        const antes = await fichaDeLaClienta(db, { venta: f, pedida: p, usuario })
        if (antes.error) return { status: 409, error: antes.error.replace('La factura no salió.', 'No salió nada.') }
        receptorPdf = antes.receptor
        avisoFicha = antes.aviso
      }
    }

    const avisos = []
    let nc = null
    if (viva) {
      const r = await notaDeCredito({ facturaId: viva.id, usuario, desdeVenta: true }, { ...deps, sb, repo, arca })
      if (r.status) return { status: r.status, error: `No salió la nota de crédito: ${r.error}. No se hizo nada.` }
      nc = r.autorizada
      const sin = await atarFactura(db, { venta: f, facturaId: nc.id, tipo: 'nc' })
      if (sin) avisos.push(sin)
    }

    const hoy = diaArgentino(Date.now())
    const ventaId = claveDeRefactura(String(f.id))
    const sinEnvio = !!envioDeVenta(f) && Math.round(actual.total * 100) < Math.round(Number(f.total) * 100)
    const nombres = await nombresDeVariantes(b, (f.lineas || []).map((l) => l.product_id))
    const renglones = Array.isArray(base?.renglones) && base.renglones.length ? base.renglones : renglonesDeVenta(f, nombres, { sinEnvio })
    const extras = new Map([[ventaId, { clase: 'venta', renglones, cliente_id: clienteId }]])
    const ptoVta = ptoVtaDe(ambiente, marcaDePuntoDeVenta(marca, f.marca), process.env)
    const ncTexto = nc ? `Salió la nota de crédito ${String(nc.numero)}, pero la factura nueva no` : 'La factura nueva no salió'
    let r
    try {
      r = await facturarLote({
        arca, repo: repoConExtras(repo, extras), ambiente, marca, ptoVta, tipo: p.tipo,
        comprobantes: [{ ventaId, mes: hoy.slice(0, 7), tipo: p.tipo, fecha: hoy, total: actual.total, receptor: p.receptor }],
        reglas: { umbralIdentificar: UMBRAL_IDENTIFICAR, hoy },
        lote: globalThis.crypto.randomUUID(), usuario,
      })
    } catch (e) {
      return { status: 409, error: `${ncTexto}: ${e instanceof Error ? e.message : String(e)}. Volvé a tocar «Facturar a otra empresa» para hacer sólo la factura.`, nc }
    }
    const [hecha] = r.autorizadas
    if (!hecha) {
      const motivos = [...r.rechazadas, ...r.noSalen].flatMap((x) => x.motivos || []).join(' · ') || 'sin motivo'
      return { status: 409, error: `${ncTexto} (ARCA: ${motivos}). Volvé a tocar «Facturar a otra empresa» para hacer sólo la factura.`, nc }
    }
    const sin = await atarFactura(db, { venta: f, facturaId: hecha.id, tipo: 'factura' })
    if (sin) avisos.push(sin)
    if (avisoFicha) avisos.push(avisoFicha)
    const numero = f.detalle?.gn_number ?? f.numero
    const receptor = receptorPdf || await receptorDeFicha(db, { empresaId: f.empresa_id, factura: hecha })
    const ncFila = nc ? await leerFacturaPorId(sb, nc.id, deps) : null
    const receptorViejo = viva ? await receptorDeFicha(db, { empresaId: f.empresa_id, factura: viva }) : null
    return {
      ok: true,
      nc: ncFila ? filaParaPdf(ncFila, { numero, renglones, receptor: receptorViejo }) : null,
      factura: filaParaPdf(hecha, { numero, renglones, receptor }),
      avisos,
    }
  })
}

/**
 * La FICHA de la clienta de una factura A (contrato §11): CUIT, razón social, condición y domicilio quedan guardados
 * (`guardarCliente`, una por empresa y documento) ⇒ la próxima vez la Caja la encuentra por CUIT o nombre y ⛔ se tipea.
 * La factura ya tiene CAE: si la ficha ⛔ se guarda, se avisa y ⛔ se frena. Devuelve el receptor para el PDF.
 */
async function guardarFichaA(db, { venta, doc, condicionIva, razonSocial, domicilio }) {
  const receptor = { nombre: razonSocial, domicilio: domicilio || null }
  const { guardarCliente } = await import('../motor/venta/registrar.mjs')
  const r = await guardarCliente(db, { empresa_id: venta.empresa_id, doc: String(doc), nombre: razonSocial, razon_social: razonSocial, condicion_iva: condicionIva, domicilio })
  if (r.ok) return { receptor: { nombre: r.cliente.razon_social || r.cliente.nombre, domicilio: r.cliente.domicilio }, sinFicha: null }
  // ⛔ el documento ni el mensaje (puede traerlo) en el log: la venta alcanza para encontrarla (auditoría 20-oct).
  console.error(`[erp] ficha de la clienta de la venta ${venta.id} sin guardar: ${r.error.codigo}`)
  return { receptor, sinFicha: `La factura salió, pero la ficha de la clienta no se guardó: ${r.error.mensaje}` }
}

/**
 * La FICHA de la clienta que pidió la factura (contrato §11, `guardarCliente`, una por empresa y documento) y la venta A SU
 * NOMBRE (`editarVenta` del motor, `cliente_id`, con su historial). A: CUIT, razón social, condición y domicilio. B: el documento
 * y el nombre que cargó la cajera. Devuelve el receptor del PDF, o `error` si la ficha ⛔ se guardó (la factura ⛔ sale). Que la
 * venta ⛔ quede a su nombre (movió la cuenta de otra clienta) es un aviso: la factura sale igual.
 * @param {any} db @param {{ venta: any, pedida: any, usuario: string | null }} a
 */
async function fichaDeLaClienta(db, { venta, pedida, usuario }) {
  const { guardarCliente } = await import('../motor/venta/registrar.mjs')
  const esA = pedida.tipo === CBTE.FACTURA_A
  const datos = esA
    ? { nombre: pedida.cliente.razonSocial, razon_social: pedida.cliente.razonSocial, condicion_iva: pedida.receptor.condicionIva, domicilio: pedida.cliente.domicilio }
    : { nombre: pedida.cliente.nombre }
  const r = await guardarCliente(db, { empresa_id: venta.empresa_id, doc: String(pedida.receptor.docNro), ...datos })
  if (!r.ok) {
    // ⛔ el documento en el log (auditoría 20-oct): la venta alcanza para encontrarla.
    console.error(`[erp] ficha de la clienta de la venta ${venta.id} sin guardar: ${r.error.codigo}`)
    return { error: `No se pudo guardar la clienta: ${r.error.mensaje}. La factura no salió.` }
  }
  const receptor = { nombre: r.cliente.razon_social || r.cliente.nombre, domicilio: r.cliente.domicilio || null }
  if (String(venta.cliente_id ?? '') === String(r.cliente.id)) return { receptor, aviso: null }
  const { editarVenta } = await import('../motor/venta/ficha.mjs')
  const e = await editarVenta(db, { venta_id: venta.id, cambios: { cliente_id: r.cliente.id }, usuario: usuario || 'caja' })
  return { receptor, aviso: e.ok ? null : `La factura sale, pero la venta no quedó a nombre de la clienta: ${e.error.mensaje}` }
}

/** El receptor de una factura A ya hecha (reimprimir), de la ficha por su CUIT. null si ⛔ es A o ⛔ hay ficha. */
async function receptorDeFicha(db, { empresaId, factura }) {
  if (Number(factura.doc_tipo) !== DOC.CUIT || !empresaId) return null
  const [c] = (await db.query('select nombre, razon_social, domicilio from cliente where empresa_id = $1 and doc = $2', [empresaId, String(factura.doc_nro)])).rows
  return c ? { nombre: c.razon_social || c.nombre, domicilio: c.domicilio } : null
}

/**
 * Las fichas de clientas para la factura A (`erp › Caja`): por CUIT/DNI (prefijo) o por nombre.
 * Con `linea` (el ⌘K, Bruno 30-oct: «los clientes van en cada marca, sí o sí»), sólo las de esa línea (`sqlClienteDeLinea`).
 * Sin ella, las de la empresa: la factura A y Cargar venta ELIGEN una ficha, y sin verla se cargaría repetida.
 */
export async function clientasDeLaCaja({ marca, q, linea = '' }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  const l = linea ? lineaDelPedido(marca, linea) : null
  if (linea && !l) return SIN_LINEA
  const correr = deps.db ? (fn) => fn(deps.db, deps.motor) : (fn) => conMotor(marca, 'Buscar clientas', fn)
  return correr(async (db, { buscarClientes }) => {
    const [m] = (await db.query('select empresa_id from marca where id = $1', [marca])).rows
    if (!m) return { status: 409, error: 'La marca no está en Areben Gestión.' }
    const porLinea = !!l && marca !== 'bdi'
    const r = await buscarClientes(db, { empresa_id: m.empresa_id, texto: String(q ?? ''), limite: porLinea ? 50 : 8 })
    if (!r.ok) return errorDelMotor(r)
    let clientes = r.clientes
    if (porLinea && clientes.length) {
      const ids = new Set((await db.query(`with ${SQL_CTE_LINEA_GN} select id::text from cliente where id = any($1::uuid[])
        and (${sqlClienteDeLinea('cliente.id', 2)} or ${sqlClienteDeGn('cliente.nombre', l)})`,
        [clientes.map((c) => String(c.id)), l])).rows.map((x) => x.id))
      clientes = clientes.filter((c) => ids.has(String(c.id))).slice(0, 8)
    }
    return {
      clientas: clientes.map((c) => ({
        doc: c.doc, nombre: c.nombre, razonSocial: c.razon_social, domicilio: c.domicilio, condicion: opcionDeCondicion(c.condicion_iva),
      })),
    }
  })
}

/**
 * El PADRÓN de ARCA para la factura de la Caja (Bruno 7-dic: «la búsqueda por CUIT no funciona» = un CUIT que nunca se cargó
 * ⛔ traía nada; tiene que traer razón social, domicilio y condición de IVA, como GN). Es el MISMO padrón del panel
 * (`padronDelPanel`, habilitado 31-oct) sin el candado de la cuenta del panel: lo pide el permiso `facturar-venta`. Sólo LEE:
 * ⛔ guarda la ficha (la guarda la factura, con lo que la cajera confirme).
 * @param {{ cuit?: string }} p @param {{ arca?: any }} deps
 */
export async function padronDeLaCaja({ cuit = '' }, deps = {}) {
  const c = String(cuit).replace(/\D/g, '')
  if (!cuitValido(c)) return { status: 400, error: 'Ese CUIT no es válido: revisá los números.' }
  const { ambiente, error: errorAmbiente } = ambienteSeguro()
  if (!ambiente && !deps.arca) return { status: 409, error: errorAmbiente }
  const arca = arcaDe(deps, deps.arca ? null : baseFacturacion())
  if (!arca) return { status: 409, error: SIN_ARCA }
  try {
    const p = await arca.persona(c)
    return { cuit: c, razonSocial: p.razonSocial, condicion: opcionDeCondicion(p.condicionIva), domicilio: p.domicilioTexto, avisos: p.avisos || [] }
  } catch (e) {
    const m = String(e?.message || e)
    if (/^Padrón de ARCA: /.test(m)) return { status: 502, error: m.replace(/^Padrón de ARCA: /, 'ARCA dice: ') }
    console.error('[erp] padrón de la Caja:', m)
    return { status: 502, error: 'No se pudo: volvé a intentar.' }
  }
}

/**
 * Ata la factura (o la NC) a la venta en el motor: `vincularFactura` (`venta_factura` es INMUTABLE desde 009 ⇒ ⛔ insert
 * directo). Repetirla devuelve la misma fila. Si el motor ⛔ la ata (la venta se anuló entre medio, otro tipo…), el
 * comprobante YA tiene CAE: ⛔ se tira; se dice a pantalla y al log, y queda para atar a mano.
 * @returns {Promise<string|null>} null si quedó atada; si no, el aviso
 */
async function atarFactura(db, { venta, facturaId, tipo }) {
  const { vincularFactura } = await import('../motor/venta/registrar.mjs')
  const r = await vincularFactura(db, { venta_id: venta.id, factura_id: String(facturaId), tipo })
  if (r.ok) return null
  console.error(`[erp] ${tipo} ${facturaId} sin atar a la venta ${venta.id}: ${r.error.codigo} ${r.error.mensaje}`)
  return `Salió con CAE, pero no quedó atada a la venta en Areben Gestión: ${textoDelMotor(r.error)}`
}

/** Las NC (⛔ rechazadas) asociadas a una factura: lo que ya se le acreditó. */
async function ncsDeFactura(sb, facturaId) {
  const { data, error } = await sb.from('facturas').select('id, venta_id, total').eq('asociado_id', facturaId).in('tipo', [CBTE.NC_A, CBTE.NC_B]).neq('estado', 'rechazada')
  if (error) throw new Error(`facturas: ${error.message}`)
  return data
}

/** El comprobante (⛔ rechazado) de esa clave y esos tipos, o null. */
async function comprobanteDeClave(sb, { ambiente, marca, clave, tipos }) {
  const { data, error } = await sb.from('facturas').select('*').eq('ambiente', ambiente).eq('marca', marca).eq('venta_id', clave)
    .in('tipo', tipos).neq('estado', 'rechazada').order('creado_en').limit(1)
  if (error) throw new Error(`facturas: ${error.message}`)
  return data[0] || null
}

/**
 * Facturar un CAMBIO desde la Caja (Bruno, 14-oct): **NC por lo devuelto + factura por lo nuevo**, con la clase y el
 * receptor de la factura de la venta ORIGINAL (`armarFacturaDelCambio` dice cuánto). Las dos van por el MISMO lote
 * (candado, número reservado, una por clave) con la clave del CAMBIO ⇒ repetir devuelve las mismas y una que faltó
 * (se cortó a la mitad) sale sola. La NC queda asociada a la factura original y atada a la venta ORIGINAL (`nc`); la
 * factura nueva, al cambio. `simular` dice cuánto saldría, ⛔ pide nada.
 */
export async function facturarCambio({ marca, body, usuario }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  const ventaId = String(body?.ventaId ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(ventaId)) return { status: 400, error: 'Cambio inválido' }
  const { ambiente, error: errorAmbiente } = ambienteSeguro()
  if (!ambiente) return { status: 409, error: errorAmbiente }
  const b = deps.b || (() => { const { url, key } = cfgDeMarca(marca); return createClient(url, key) })()
  const sb = deps.sb || (deps.repo ? null : baseFacturacion())
  const repo = deps.repo || repoFacturas(sb)
  const buscar = deps.buscarComprobante || ((clave, tipos) => comprobanteDeClave(sb, { ambiente, marca, clave, tipos }))
  const leerFactura = deps.leerFactura || (async (id) => { const r = await sb.from('facturas').select('*').eq('id', id).maybeSingle(); if (r.error) throw new Error(`facturas: ${r.error.message}`); return r.data })
  const ncsDe = deps.ncsDeFactura || ((id) => ncsDeFactura(sb, id))
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conMotor(marca, 'Facturar el cambio', fn)

  return correr(async (db) => {
    const [cambio] = (await db.query('select * from venta_ficha where id = $1', [ventaId])).rows
    const [original] = cambio?.venta_original_id ? (await db.query('select * from venta_ficha where id = $1', [cambio.venta_original_id])).rows : []
    const atada = ultimaFacturaAtada(original?.facturas)
    const facturaOriginal = atada ? await leerFactura(atada.factura_id) : null
    const frena = puedeFacturarCambio(cambio, original, { ambiente, facturaOriginal })
    if (frena) return { status: cambio ? 409 : 404, error: frena }

    // 🔴 Dos cambios de la MISMA venta facturándose a la vez verían lo mismo acreditado y juntos podrían pasarse de la
    // factura: un candado por venta original (el del lote es por clave, o sea por cambio). La simulación ⛔ lo toma.
    const candado = `cambio-factura:${original.id}`
    if (!body?.simular && !(await db.query('select pg_try_advisory_lock(hashtext($1)) as ok', [candado])).rows[0].ok) {
      return { status: 409, error: 'Otro cambio de esta venta se está facturando: probá de nuevo en un minuto.' }
    }
    try {
      // Sin factura en la original: factura B a consumidor final por lo cobrado hoy (Bruno, 15-oct), ⛔ NC.
      const tipos = Number(facturaOriginal?.tipo) === CBTE.FACTURA_A ? { nc: CBTE.NC_A, factura: CBTE.FACTURA_A } : { nc: CBTE.NC_B, factura: CBTE.FACTURA_B }
      const [ncYa, facturaYa] = await Promise.all([buscar(cambio.id, [tipos.nc]), buscar(cambio.id, [tipos.factura])])
      const otras = facturaOriginal ? (await ncsDe(facturaOriginal.id)).filter((x) => String(x.venta_id) !== String(cambio.id)) : []
      const nombres = await nombresDeVariantes(b, (cambio.lineas || []).map((l) => l.product_id))
      const plan = armarFacturaDelCambio({ cambio, original, facturaOriginal, acreditado: otras.reduce((a, x) => a + Number(x.total), 0), nombres })
      if ('error' in plan) return { status: 409, error: plan.error }
      const numero = cambio.detalle?.gn_number ?? cambio.numero
      if (body?.simular) {
        return { ok: true, simulado: true, clase: tipos.factura === CBTE.FACTURA_A ? 'A' : 'B', nc: plan.nc?.total ?? 0, factura: plan.factura?.total ?? 0, ncYa: !!ncYa, facturaYa: !!facturaYa, sinFacturaOriginal: !facturaOriginal }
      }

      // El cliente de ARCA sólo si falta pedir algo: reimprimir lo que ya salió anda sin certificado.
      const falta = (plan.nc && !ncYa) || (plan.factura && !facturaYa)
      const arca = falta ? arcaDe(deps, sb) : null
      if (falta && !arca) return { status: 409, error: SIN_ARCA }
      const hoy = diaArgentino(Date.now())
      const receptor = facturaOriginal
        ? { docTipo: Number(facturaOriginal.doc_tipo), docNro: Number(facturaOriginal.doc_nro), condicionIva: Number(facturaOriginal.cond_iva) }
        : { docTipo: DOC.SIN_IDENTIFICAR, docNro: 0, condicionIva: COND_IVA.CONSUMIDOR_FINAL }
      const ptoVta = ptoVtaDe(ambiente, marcaDePuntoDeVenta(marca, cambio.marca), process.env)
      const reglas = { umbralIdentificar: UMBRAL_IDENTIFICAR, hoy }
      /** Uno de los dos comprobantes: el que ya está, o sale por el lote (con la clave del cambio). */
      const emitir = async (ya, tipo, comprobante) => {
        if (ya) return { fila: ya }
        const r = await facturarLote({ arca, repo, ambiente, marca, ptoVta, tipo, comprobantes: [{ ventaId: cambio.id, tipo, fecha: hoy, receptor, ...comprobante }], reglas, lote: globalThis.crypto.randomUUID(), usuario })
        if (r.autorizadas[0]) return { fila: r.autorizadas[0], nueva: true }
        if (r.noSalen.length) { const otra = await buscar(cambio.id, [tipo]); if (otra) return { fila: otra } }
        return { error: [...r.rechazadas, ...r.noSalen].flatMap((x) => x.motivos || []).join(' · ') || 'ARCA no la autorizó.' }
      }
      const avisos = []
      let nc = null, factura = null
      if (plan.nc) {
        const e = await emitir(ncYa, tipos.nc, {
          mes: hoy.slice(0, 7), total: plan.nc.total, asociadoId: facturaOriginal.id,
          asociado: { tipo: Number(facturaOriginal.tipo), ptoVta: Number(facturaOriginal.pto_vta), numero: Number(facturaOriginal.numero), fecha: facturaOriginal.fecha },
        })
        if (e.error) return { status: 409, error: `La nota de crédito no salió: ${e.error}` }
        if (e.fila.estado !== 'autorizada') return { status: 409, error: 'La nota de crédito del cambio todavía se está pidiendo: probá de nuevo en un minuto.' }
        nc = filaParaPdf(e.fila, { numero, renglones: plan.nc.renglones })
        const sin = await atarFactura(db, { venta: original, facturaId: e.fila.id, tipo: 'nc' })
        if (sin) avisos.push(sin)
      }
      if (plan.factura) {
        const e = await emitir(facturaYa, tipos.factura, { mes: mesDeVenta(cambio.ocurrida_en), total: plan.factura.total })
        if (e.error) return { status: 409, error: `${nc ? 'Salió la nota de crédito, pero la factura de lo nuevo no: ' : 'La factura de lo nuevo no salió: '}${e.error}` }
        if (e.fila.estado !== 'autorizada') return { status: 409, error: 'La factura del cambio todavía se está pidiendo: probá de nuevo en un minuto.' }
        factura = filaParaPdf(e.fila, { numero, renglones: plan.factura.renglones })
        const sin = await atarFactura(db, { venta: cambio, facturaId: e.fila.id, tipo: 'factura' })
        if (sin) avisos.push(sin)
      }
      const receptorPdf = facturaOriginal ? await receptorDeFicha(db, { empresaId: cambio.empresa_id, factura: facturaOriginal }) : null
      for (const x of [nc, factura]) if (x && receptorPdf) Object.assign(x, { receptor_nombre: receptorPdf.nombre, receptor_domicilio: receptorPdf.domicilio })
      return { ok: true, yaEstaban: !!(ncYa || !plan.nc) && !!(facturaYa || !plan.factura), nc, factura, avisos }
    } finally {
      if (!body?.simular) await db.query('select pg_advisory_unlock(hashtext($1))', [candado]).catch(() => {})
    }
  })
}

/** La factura (⛔ rechazada) que ya tiene esa clave en `facturas`, o null. */
/** ¿La venta ya tiene facturas POR PARTES vivas? (la misma condición que `facturas_no_pasarse`, sql/migrate-facturas-mayorista.sql) */
async function ventaConPartes(sb, { ambiente, marca, clave }) {
  const { data, error } = await sb.from('facturas').select('id').eq('ambiente', ambiente).eq('marca', marca).eq('venta_ref', clave)
    .eq('clase', 'parte').in('tipo', [CBTE.FACTURA_A, CBTE.FACTURA_B]).neq('estado', 'rechazada').limit(1)
  if (error) throw new Error(`facturas (partes): ${error.message}`)
  return data.length > 0
}

async function facturaDeClave(sb, { ambiente, marca, clave }) {
  const { data, error } = await sb.from('facturas').select('*').eq('ambiente', ambiente).eq('marca', marca).eq('venta_id', clave)
    .in('tipo', [CBTE.FACTURA_A, CBTE.FACTURA_B]).neq('estado', 'rechazada').order('creado_en').limit(1)
  if (error) throw new Error(`facturas: ${error.message}`)
  return data[0] || null
}

/** Una fila de `facturas` con la forma de `FacturaEmitida` (el PDF). */
export function filaParaPdf(f, { numero, renglones, receptor = null }) {
  return {
    id: f.id, ambiente: f.ambiente, marca: f.marca, venta_id: f.venta_id, tipo: Number(f.tipo), pto_vta: Number(f.pto_vta),
    numero: Number(f.numero), fecha: f.fecha, total: Number(f.total), neto: Number(f.neto), iva: Number(f.iva),
    doc_tipo: Number(f.doc_tipo), doc_nro: Number(f.doc_nro), cond_iva: Number(f.cond_iva), estado: f.estado, cae: f.cae, cae_vence: f.cae_vence,
    venta_numero: numero != null ? String(numero) : null, renglones,
    receptor_nombre: receptor?.nombre ?? null, receptor_domicilio: receptor?.domicilio ?? null,
  }
}

/** Cuánto atrás puede empezar la espera de un cambio (la pantalla manda cuándo empezó). */
const ESPERA_MAXIMA_MS = 6 * 3600_000

/**
 * ¿Llegó la transferencia del cambio? Con la MISMA lectura de Mercado Pago y el MISMO cruce que la Caja
 * (`cruzarTransferencia`). Los pagos ya tomados: los de la Caja (`caja_venta`, `caja_venta_mp`) y los de los
 * cambios del motor (`venta.detalle.mp`). Sin cuenta de MP conectada: lo confirma el admin con el comprobante.
 * 🔴 La Caja ⛔ ve los pagos que toma un cambio (es de prueba y la Caja vende a GN): al corte, un candado común.
 */
async function esperarTransferencia({ sb, db, marca, c, espera, usuario, reglas }) {
  const ahora = Date.now()
  const desde = new Date(c.desde && c.desde <= ahora && c.desde > ahora - ESPERA_MAXIMA_MS ? c.desde : ahora).toISOString()
  // BDI ⛔ tiene la tabla de las cuentas de MP (14-oct): es lo mismo que «sin cuenta conectada».
  const usos = await usosDe(sb, marca).catch((e) => {
    if (e && (e.code === 'PGRST205' || e.code === '42P01')) return []
    throw e
  })
  if (!usos.length) {
    if ((c.comprobante && c.comprobante.length >= 4) || c.salida?.tipo === 'sin_cuenta') {
      return { llego: true, mp: { cruce: 'admin', comprobante: c.comprobante || c.salida?.operacion || null, por: usuario || null, en: new Date(ahora).toISOString() } }
    }
    return { llego: false, para: { desde, cruce: { estado: 'sin_cuenta', motivo: 'Esta tienda todavía no tiene la cuenta de Mercado Pago conectada: mirá el comprobante en el teléfono de la clienta y confirmá con el número de operación.' } } }
  }
  const hace2d = new Date(Date.parse(desde) - 2 * 86400000).toISOString()
  const [porDia, unoSolo, sumados, deDiferencias, deCambios] = await Promise.all([
    Promise.all(diasDelCruce(Date.parse(desde), ahora).map((dia) => pagosDelDia(sb, usos, dia))),
    sb.from('caja_venta').select('mp_pago_id').eq('store', marca).not('mp_pago_id', 'is', null).gte('creada_en', hace2d),
    sb.from('caja_venta_mp').select('mp_pago_id').eq('store', marca).gte('creado_en', hace2d),
    // Los que cobraron la diferencia de un «Cambiar producto», de las dos marcas (Bruno 14-dic).
    pagosDeDiferencias({ sb, store: marca, desde: hace2d }),
    // El pago atado (`pago_id`) y los de «Varios pagos» (`pagos`).
    db.query(`select detalle->'mp'->>'pago_id' as id from venta where marca = $1 and estado = 'confirmada' and detalle->'mp'->>'pago_id' is not null and registrada_en >= $2
      union all select jsonb_array_elements_text(detalle->'mp'->'pagos') from venta where marca = $1 and estado = 'confirmada' and jsonb_typeof(detalle->'mp'->'pagos') = 'array' and registrada_en >= $2`, [marca, hace2d]),
  ])
  if (unoSolo.error) throw new Error(unoSolo.error.message)
  if (sumados.error && sumados.error.code !== '42P01') throw new Error(sumados.error.message)
  const vistos = new Set()
  const pagos = porDia.flatMap((x) => x.pagos).filter((p) => !vistos.has(p.id) && vistos.add(p.id))
  const reclamados = [...(unoSolo.data || []), ...(sumados.data || [])].map((r) => r.mp_pago_id).concat(deCambios.rows.map((r) => r.id), deDiferencias)
  if (c.salida) {
    const sal = await salidaDelCambio({ db, c, espera, desde, pagos, reclamados, usuario, reglas })
    if (sal) return sal
  }
  const d = cruzarTransferencia({ monto: espera, desde, pagos, reclamados, competidoras: 0, elegido: c.pago, antesManual: ANTES_MANUAL_MS })
  if (d.estado === 'llego') return { llego: true, mp: { pago_id: String(d.pago.id), cruce: d.por, pago_en: d.pago.cuando, diferencia: d.pago.diferencia || 0, por: usuario || null } }
  // Comprobante y Varios pagos miran más que los últimos (la cajera busca el de la clienta), como la venta.
  const recientes = pagosRecientes({ monto: espera, desde, pagos, reclamados, cuantos: c.todos ? RECIENTES_SUMAR : RECIENTES_CAJA })
  let cuentaMp = null
  try { cuentaMp = (await cuentasDe(sb, marca)).enUso?.nombre ?? null } catch { /* el nombre es una ayuda */ }
  return { llego: false, para: { desde, cruce: d, recientes, cuentaMp } }
}

/**
 * Las salidas de la ventana nueva en el CAMBIO (Bruno 10/13-dic, Tablero 2529), con las MISMAS reglas que la venta de la Caja
 * (`confirmar-comprobante`, `confirmar-otra-cuenta`, `confirmar-varios` en `api/_caja.js`): «Comprobante verificado» y «Cambiar
 * cuenta» a los 10 s desde que empezó la espera + PIN de la encargada (el PIN al final: un intento fallido ⛔ se gasta en un
 * cambio que igual ⛔ salía); «Varios pagos» suma pagos de Mercado Pago. Devuelve `{ llego, mp, cuentaReal? }`, `{ status, error }`
 * o null (⛔ hay salida: sigue el cruce de siempre).
 * 🔴 El cambio ⛔ queda en la Caja: el pago de un «Comprobante verificado» sin pago del monto ⛔ lo ata el cron (`api/_caja-atar.js`
 * lee `caja_venta`) ni sale el mail de la hora; lo avisa el mail EN EL MOMENTO.
 */
async function salidaDelCambio({ db, c, espera, desde, pagos, reclamados, usuario, reglas }) {
  const s = c.salida
  const sinPin = { por: usuario || null, desde }
  if (s.tipo === 'varios') {
    const r = sumarCobros({ monto: espera, desde, pagos, reclamados, elegidos: s.pagos, antesManual: ANTES_MANUAL_MS })
    if (r.estado !== 'llego') return { status: 409, error: r.motivo }
    return { llego: true, mp: { cruce: 'varios', pagos: r.pagos.map((p) => String(p.id)), suma: r.suma, diferencia: r.diferencia || 0, ...sinPin } }
  }
  if (!pasoLaEspera(desde)) return { status: 409, error: 'Esperá unos segundos.' }
  const yaEntro = pagoParaAtar({ monto: espera, desde, pagos, reclamados, elegido: s.tipo === 'comprobante' ? s.pago : null, antesManual: ANTES_MANUAL_MS })
  let cuentaReal = null, titular = null, pago = null
  if (s.tipo === 'cuenta') {
    // 🔴 Tanda del 769 (Bruno, 3-dic): si un pago del monto SÍ entró en Mercado Pago, ⛔ fue a otra cuenta: que lo elija.
    if (yaEntro.estado === 'atar' || yaEntro.estado === 'hay') return { status: 409, error: 'Una transferencia de este monto entró en Mercado Pago: elegila en la lista.' }
    titular = titularDe(s.titular, reglas)
    if (!titular) return { status: 400, error: 'Falta la cuenta.' }
    const cuentas = (await db.query('select id::text, titular, nombre, banco, activa from cuenta_real')).rows
    cuentaReal = cuentaRealDe(titular.id, cuentas)
    if (!cuentaReal) return { status: 409, error: `Todavía no disponible: falta la cuenta ${titular.nombre} en Areben Gestión.` }
  } else {
    if (yaEntro.estado === 'invalido') return { status: 409, error: yaEntro.motivo }
    if (yaEntro.estado === 'hay') return { status: 409, error: 'Entró más de una transferencia de este monto: elegí cuál es la de esta clienta.' }
    pago = yaEntro.estado === 'atar' ? yaEntro.pago : null
  }
  const { verificarPin } = await import('../motor/stock/pin.mjs')
  const v = await verificarPin(db, { usuario: s.encargada.persona.toLowerCase(), pin: s.encargada.pin })
  if (v.error) return { status: typeof v.error === 'string' ? 503 : 403, error: typeof v.error === 'string' ? 'No se pudo probar el PIN: el cambio NO se guardó. Probá de nuevo en un momento.' : v.error.mensaje }
  const comun = { autoriza: v.usuario, ...(s.nota ? { nota: s.nota } : {}), ...sinPin, en: new Date().toISOString() }
  if (s.tipo === 'cuenta') return { llego: true, cuentaReal, mp: { cruce: 'otra_cuenta', titular: titular.nombre, cuenta_real: cuentaReal, ...(s.banco ? { banco: s.banco } : {}), ...comun } }
  return { llego: true, mp: { cruce: 'comprobante', ...(s.operacion ? { operacion: s.operacion } : {}), ...(pago ? { pago_id: String(pago.id), pago_en: pago.cuando, monto: Number(pago.monto), diferencia: pago.diferencia || 0 } : {}), ...comun } }
}

/**
 * La conciliación de un día (pestaña `erp › Conciliación`, sólo lectura): `conciliacion_fila` y `conciliacion_dia` de la
 * tienda (motor sql/024; el último día calculado si ⛔ se pide), los días para elegir, y la cuenta del diff de GN de ese
 * día (`stock_libro_dia`). Sin la 024 contesta `sinTablas` (⛔ es un error: la pantalla lo dice).
 */
export async function conciliacionDelDia({ tienda, fecha: pedida }) {
  if (!TIENDAS_CONCILIACION.includes(tienda)) return { status: 400, error: 'Tienda inválida' }
  const f = leerFecha(pedida)
  if (f.error) return { status: 400, error: f.error }
  const { url, key } = cfgDeMarca(tienda)
  const b = createClient(url, key)
  const dias = await b.from('conciliacion_dia').select('fecha, resumen, calculado_en').eq('tienda', tienda).order('fecha', { ascending: false }).limit(30)
  if (dias.error) {
    if (VISTA_FALTA(dias.error, 'conciliacion_dia')) return { sinTablas: true, fecha: null, dias: [], calculadoEn: null, ...armarConciliacion({ tienda, filas: [], resumen: null, nombres: new Map() }) }
    throw new Error(`conciliacion_dia: ${dias.error.message}`)
  }
  const fecha = f.fecha ?? dias.data[0]?.fecha ?? null
  const dia = dias.data.find((d) => d.fecha === fecha) ?? null
  const [filas, gn] = await Promise.all([
    fecha ? leerTodo(b, 'conciliacion_fila', (x) => x.select('tipo, clave, clase, product_id, size_id, sku, numero, tn, libro, reservado, gn, dias, detalle').eq('fecha', fecha).eq('tienda', tienda).order('tipo').order('clave')) : [],
    fecha ? b.from('stock_libro_dia').select('resumen').eq('fecha', fecha).maybeSingle() : { data: null },
  ])
  if (gn.error) throw new Error(`stock_libro_dia: ${gn.error.message}`)
  const nombres = await nombresDeVariantes(b, filas.filter((r) => r.product_id != null).map((r) => Number(r.product_id)))
  return {
    sinTablas: false, fecha, dias: dias.data.map((d) => d.fecha), calculadoEn: dia?.calculado_en ?? null,
    ...armarConciliacion({ tienda, filas, resumen: dia?.resumen ?? null, nombres, diaGN: gn.data }),
  }
}

/**
 * Precio y costo de un PRODUCTO (pestaña `erp › Precios`, sólo lectura): lo vigente por lista y el costo como los tiene
 * el motor (sql/009), su historial, y al lado GN (el espejo `productos`) y Tienda Nube (`tn_variante` por los SKU del
 * producto, con cuándo se leyó: puede estar vieja). Se busca con la misma búsqueda de Stock.
 */
/** ¿El error de PostgREST es «esa vista/tabla ⛔ existe» (antes de su migración)? Otro error con el nombre ⛔ cuenta. */
const VISTA_FALTA = (e, nombre) => new RegExp(nombre).test(e.message || '') && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache|Could not find/i.test(e.message || ''))

/** @param {{ marca: string, producto: unknown, costos: boolean }} p `costos` OBLIGATORIO (`puedeErp(…, 'costos')`): sin él ⛔ viaja el costo. */
export async function precioDeProducto({ marca, producto, costos }) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  if (typeof costos !== 'boolean') throw new Error('precioDeProducto: falta decir si el perfil ve costos')
  if (!/^\d+$/.test(String(producto ?? ''))) return { status: 400, error: 'Producto inválido' }
  const { url, key } = cfgDeMarca(marca)
  const b = createClient(url, key)
  const inv = await b.from('inventario').select('product_name, sku, barcode').eq('product_id', producto)
  if (inv.error) throw new Error(`inventario: ${inv.error.message}`)
  const skus = [...new Set((inv.data || []).map((x) => x.sku).filter(Boolean))]
  const linea = lineaDelProducto(marca, skus)
  // Todo por (LÍNEA, producto): las vistas del motor son por marca, y en la base de Zattia conviven zattia y stunned.
  const [listas, vigentes, efectivos, costo, hPrecio, hCosto, gn, lecturas, cpv] = await Promise.all([
    b.from('lista_precio').select('id, nombre, sigue'),
    b.from('precio_vigente').select('lista, precio, fuente, vigente_desde, usuario, motivo').eq('marca', linea).eq('product_id', producto),
    b.from('precio_lista').select('lista, precio, fuente, de_lista').eq('marca', linea).eq('product_id', producto),
    // 🔴 Sin `costos` el costo ⛔ se lee (Bruno 30-oct): ni el vigente ni su historial.
    costos ? b.from('costo_vigente').select('costo, proveedor, fuente, vigente_desde, usuario, motivo').eq('marca', linea).eq('product_id', producto).limit(1) : { data: [] },
    b.from('producto_precio').select('lista, precio, fuente, vigente_desde, usuario, motivo').eq('marca', linea).eq('product_id', producto).order('vigente_desde', { ascending: false }).limit(40),
    costos ? b.from('producto_costo').select('costo, proveedor, fuente, vigente_desde, usuario, motivo').eq('marca', linea).eq('product_id', producto).order('vigente_desde', { ascending: false }).limit(40) : { data: [] },
    b.from('productos').select('retailer_price, wholesaler_price, unit_cost').eq('id', producto).maybeSingle(),
    b.from('tn_catalogo_lectura').select('tienda, leida_en'),
    // El proveedor del costo como FICHA (sql/013): el de la carga, o el que tiene ese texto de GN.
    b.from('costo_proveedor_vigente').select('proveedor_id').eq('marca', linea).eq('product_id', producto).limit(1),
  ])
  for (const [t, r] of [['lista_precio', listas], ['precio_vigente', vigentes], ['costo_vigente', costo], ['producto_precio', hPrecio], ['producto_costo', hCosto], ['productos', gn], ['tn_catalogo_lectura', lecturas]]) {
    if (r.error) throw new Error(`${t}: ${r.error.message}`)
  }
  // `precio_lista` llega con sql/011: sin ella, lo vigente de cada lista tal cual (⛔ es un error).
  if (efectivos.error && !/precio_lista/.test(efectivos.error.message)) throw new Error(`precio_lista: ${efectivos.error.message}`)
  // Sin 013 la vista ⛔ existe ⇒ sólo el texto. 🔴 Cualquier OTRO error (permiso, tiempo) se dice: ⛔ se cae callado al texto.
  if (cpv.error && !VISTA_FALTA(cpv.error, 'costo_proveedor_vigente')) throw new Error(`costo_proveedor_vigente: ${cpv.error.message}`)
  const proveedorId = cpv.error ? null : cpv.data[0]?.proveedor_id ?? null
  let proveedorFicha = null
  if (proveedorId != null) {
    const pf = await b.from('proveedor').select('id, nombre').eq('id', proveedorId).maybeSingle()
    if (pf.error) throw new Error(`proveedor: ${pf.error.message}`)
    proveedorFicha = pf.data ? { id: String(pf.data.id), nombre: pf.data.nombre } : null
  }
  // El proveedor DEL PRODUCTO (motor sql/013 + 021; Bruno, 18-oct: nace en Ingresos) y la OC que lo dio. Sin 013/021 la tabla
  // ⛔ existe ⇒ sin proveedor / sin OC; 🔴 cualquier OTRO error se dice.
  let proveedorProducto = null
  if (!cpv.error) {
    const px = await b.from('producto').select('proveedor_id').eq('id', producto).maybeSingle()
    if (px.error && !VISTA_FALTA(px.error, 'producto')) throw new Error(`producto: ${px.error.message}`)
    const pid = px.error ? null : px.data?.proveedor_id ?? null
    if (pid != null) {
      const [pf, oc] = await Promise.all([
        b.from('proveedor').select('id, nombre').eq('id', pid).maybeSingle(),
        b.from('producto_proveedor_oc').select('oc_label, oc_fecha').eq('product_id', producto).eq('proveedor_id', pid).maybeSingle(),
      ])
      if (pf.error) throw new Error(`proveedor: ${pf.error.message}`)
      if (oc.error && !VISTA_FALTA(oc.error, 'producto_proveedor_oc')) throw new Error(`producto_proveedor_oc: ${oc.error.message}`)
      const deOc = oc.error ? null : oc.data
      if (pf.data) proveedorProducto = { id: String(pf.data.id), nombre: pf.data.nombre, oc: deOc ? { label: deOc.oc_label ?? null, fecha: deOc.oc_fecha } : null }
    }
  }
  // TN por SKU (como lo guardó TN y en mayúsculas, sin espacios) y por código de barras: como cruza la copia del motor.
  const claves = [...new Set(skus.flatMap((s) => [s, s.trim().toUpperCase()]))]
  const barras = [...new Set((inv.data || []).map((x) => x.barcode).filter(Boolean))]
  const [porSku, porBarra] = await Promise.all([
    claves.length ? b.from('tn_variante').select('tienda, variant_id, sku, precio, precio_promocional, costo').in('sku', claves) : { data: [] },
    barras.length ? b.from('tn_variante').select('tienda, variant_id, sku, precio, precio_promocional, costo').in('barcode', barras) : { data: [] },
  ])
  for (const r of [porSku, porBarra]) if (r.error) throw new Error(`tn_variante: ${r.error.message}`)
  const tn = [...new Map([...porSku.data, ...porBarra.data].map((v) => [`${v.tienda}/${v.variant_id}`, v])).values()]
  const tienda = tn[0]?.tienda
  // La feria de Liquidación: la MISMA lectura que la Caja (`feriaDeCampanias`). Stunned ⛔ tiene feria (`lib/caja/precio.ts`).
  // 🔴 Si falla se dice en la ficha: ⛔ se muestra el precio de TN como si fuera el que cobra el local.
  let feria = null
  let sinFeria = null
  if (linea !== 'stunned') {
    try {
      const reglas = await reglasGuardadas(b, marca, marcaDeCaja(marca))
      feria = (await feriaDeCampanias(b, marca, reglas?.feriaCampanias)).feriaPrecios[Number(producto)] ?? null
    } catch (e) {
      sinFeria = 'No se pudo leer la Liquidación.'
      console.error(`[erp] liquidación de ${marca}: ${e instanceof Error ? e.message : e}`)
    }
  }
  const armado = armarPrecioDeProducto({
    listas: listas.data, vigentes: vigentes.data, efectivos: efectivos.error ? null : efectivos.data, costo: costo.data[0] ?? null,
    historialPrecio: hPrecio.data, historialCosto: hCosto.data, gn: gn.data, tn, proveedorFicha, proveedorProducto, feria,
  })
  if (sinFeria) armado.avisos.push(sinFeria)
  return {
    producto: String(producto), nombre: inv.data[0]?.product_name ?? null, skus: skus.length, linea,
    tnLeidaEn: (lecturas.data || []).find((x) => x.tienda === tienda)?.leida_en ?? null,
    ...(costos ? armado : sinCostos(armado)),
  }
}

/**
 * CARGAR un precio (de una lista) o el costo de un producto en el ERP (`cargarPrecio` / `cargarCosto` del motor, contrato
 * §13): una fila nueva `fuente = 'carga'` que manda sobre las copias de GN y TN. 🔴 Mientras GN vive, ⛔ cambia lo que
 * cobra la Caja ni lo que muestra TN: queda en el ERP. La marca del motor es la LÍNEA del producto (Stunned adentro de la
 * base de Zattia, por el SKU).
 */
export async function cargarPrecioCosto({ marca, body, usuario }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  const c = leerCarga(body, { hoy: diaArgentino(Date.now()) })
  if (c.error) return { status: 400, error: c.error }
  const b = deps.b || (() => { const { url, key } = cfgDeMarca(marca); return createClient(url, key) })()
  const inv = await b.from('inventario').select('sku').eq('product_id', c.producto)
  if (inv.error) throw new Error(`inventario: ${inv.error.message}`)
  if (!inv.data.length) return { status: 404, error: 'El producto no existe.' }
  const linea = lineaDelProducto(marca, inv.data.map((x) => x.sku))
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conMotor(marca, 'Cargar precios', fn)
  return correr(async (db) => {
    const { cargarPrecio, cargarCosto } = await import('../motor/venta/precio.mjs')
    const comun = { marca: linea, product_id: Number(c.producto), vigente_desde: c.desde, usuario: usuario || 'admin', motivo: c.motivo }
    const r = c.que === 'precio'
      ? await cargarPrecio(db, { ...comun, lista: c.lista, precio: c.monto })
      : await cargarCosto(db, { ...comun, costo: c.monto, proveedor: c.proveedor, proveedor_id: c.proveedorId })
    if (!r.ok) return { status: 409, error: r.error.mensaje }
    // Sin «desde» tiene que valer YA: si lo vigente ⛔ es lo recién cargado, se dice (⛔ «cargado» callado).
    const fila = r.precio ?? r.costo, v = r.vigente
    const esLaMisma = v && v.fuente === 'carga' && Number(v[c.que]) === Number(fila[c.que]) && Date.parse(v.vigente_desde) === Date.parse(fila.vigente_desde)
    const aviso = !c.desde && !esLaMisma ? 'Guardado, pero sigue valiendo el precio anterior: revisá el historial.' : null
    return { ok: true, futuro: !!c.desde, aviso }
  })
}

/**
 * SOLTAR el precio cargado de una lista (`soltarPrecio` del motor, sql/018): la lista vuelve a SEGUIR a la suya (el local →
 * lo que cobra Tienda Nube con la oferta). Una fila nueva `suelta`; la carga queda en el historial. Sin 018 en la base ⇒ 409.
 */
export async function soltarPrecioDeLista({ marca, body, usuario }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  const c = leerSoltar(body)
  if (c.error) return { status: 400, error: c.error }
  const b = deps.b || (() => { const { url, key } = cfgDeMarca(marca); return createClient(url, key) })()
  const inv = await b.from('inventario').select('sku').eq('product_id', c.producto)
  if (inv.error) throw new Error(`inventario: ${inv.error.message}`)
  if (!inv.data.length) return { status: 404, error: 'El producto no existe.' }
  const linea = lineaDelProducto(marca, inv.data.map((x) => x.sku))
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conMotor(marca, 'Cargar precios', fn)
  return correr(async (db) => {
    const { soltarPrecio } = await import('../motor/venta/precio.mjs')
    const r = await soltarPrecio(db, { marca: linea, product_id: Number(c.producto), lista: c.lista, usuario: usuario || 'admin', motivo: c.motivo })
    if (!r.ok) return { status: 409, error: r.error.codigo === 'NO_CARGADO' ? 'Ese precio ya está igualado.' : r.error.mensaje }
    return { ok: true, precio: r.vigente?.precio == null ? null : Number(r.vigente.precio), deLista: r.vigente?.de_lista ?? null }
  })
}

const SIN_PROVEEDORES = 'Escribí el proveedor.'
// La regla es del motor (tabla Y permiso del rol): sin el GRANT, 409 y texto (⛔ 500).
const tieneProveedores = async (db) => (await import('../motor/venta/proveedor.mjs')).hayProveedores(db)

/**
 * Los PROVEEDORES del ERP (`sql/013`, Bruno 15-oct: tabla propia cruzada con PRM) de la empresa de la marca, para elegir
 * en «Cargar costo». Sin 013 ⇒ 409 con aviso: la pantalla deja escribir el proveedor como texto, como antes.
 * 🔑 De UNA línea (Bruno, 30-oct: «los proveedores van en cada marca, sí o sí»): el proveedor es de la empresa, ⛔ tiene
 * línea; es de la línea si le hizo algún producto de ella (`producto.marca`), y `productos` cuenta sólo ésos.
 * El que todavía ⛔ tiene ninguno ⛔ es de ninguna (medido 30-oct: 6 de PRM, todos de fundas) ⇒ ⛔ va a la lista; sólo con
 * `elegir` («Cargar costo»): si no, a un proveedor nuevo ⛔ se le podría cargar su primer costo.
 * @param {{ marca: string, linea?: string, q?: string, elegir?: boolean }} x @param {{ db?: any }} [deps]
 */
export async function proveedoresDeMarca({ marca, linea = '', q, elegir = false }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  const l = lineaDelPedido(marca, linea)
  if (!l) return SIN_LINEA
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conMotor(marca, 'Los proveedores', fn)
  return correr(async (db) => {
    if (!(await tieneProveedores(db))) return { status: 409, error: SIN_PROVEEDORES }
    const { buscarProveedores } = await import('../motor/venta/proveedor.mjs')
    const r = await buscarProveedores(db, { marca, q: typeof q === 'string' ? q.slice(0, 80) : null, limite: 200 })
    if (!r.ok) return { status: 409, error: textoDelMotor(r.error) }
    let proveedores = r.proveedores
    if (marca !== 'bdi') {
      const deLinea = new Map((await db.query(`select proveedor_id::text as id, count(*) filter (where marca = $1)::int as n
        from producto where proveedor_id is not null group by 1`, [l])).rows.map((x) => [x.id, x.n]))
      proveedores = proveedores.filter((p) => (elegir && !p.productos) || deLinea.get(String(p.id)) > 0)
        .map((p) => ({ ...p, productos: deLinea.get(String(p.id)) ?? 0 }))
    }
    return { proveedores: proveedores.map((p) => ({ id: String(p.id), nombre: p.nombre, cuit: p.cuit ?? null, nombreGn: p.nombre_gn ?? null, productos: p.productos, activo: p.activo })) }
  })
}

/**
 * Alta a mano de un proveedor. Uno que ya existe (mismo nombre) ⛔ se repite: se devuelve ése, para elegirlo.
 * @param {{ marca: string, body: any, usuario?: string | null }} x @param {{ db?: any }} [deps]
 */
export async function altaDeProveedor({ marca, body, usuario }, deps = {}) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  const correr = deps.db ? (fn) => fn(deps.db) : (fn) => conMotor(marca, 'Los proveedores', fn)
  return correr(async (db) => {
    if (!(await tieneProveedores(db))) return { status: 409, error: SIN_PROVEEDORES }
    const { guardarProveedor } = await import('../motor/venta/proveedor.mjs')
    const r = await guardarProveedor(db, { marca, nombre: body?.nombre, cuit: body?.cuit, usuario: usuario || 'admin' })
    const p = r.proveedor
    if (!r.ok && r.error.codigo !== 'YA_EXISTE') return { status: r.error.codigo === 'ENTRADA_INVALIDA' ? 400 : 409, error: textoDelMotor(r.error) }
    return { ok: true, yaExistia: !r.ok, proveedor: { id: String(p.id), nombre: p.nombre, cuit: p.cuit ?? null } }
  })
}

/** Los pedidos de TN sin pagar de la base de la marca —abiertos, y cerrados = entregados sin cobrar— (Zattia trae también los de Stunned). */
export async function pedidosSinPagar({ marca }) {
  if (!MARCAS.includes(marca)) return { status: 400, error: 'Marca inválida' }
  const { url, key } = cfgDeMarca(marca)
  const b = createClient(url, key)
  const leerOrdenes = (cols) => leerTodo(b, 'tn_orden', (x) => x.select(cols)
    .in('status', STATUS_POR_COBRAR).not('payment_status', 'in', `(${NO_SIN_PAGAR.join(',')})`).order('creada_en'))
  // Con la sql/059 del motor la orden apunta la ficha del comprador (`cliente_id`); sin ella (otra base, antes de aplicarla), como antes.
  const COLS = 'tienda, tn_id, numero, creada_en, status, payment_status, medio, gateway, total, estado, envio_estado'
  // 🔑 Bruno 16-nov: «PARA DESARMAR» = después del corte, abierto, con el pago anulado o devuelto y PREPARADO. ⛔ es sin pagar
  // (el pago se anuló), pero la funda está en una bolsa: se lista con su marca para que alguien lo desarme o lo cancele.
  const { data: filasCorte } = await b.from('erp_corte').select('linea, instante')
  const cortes = Object.fromEntries((filasCorte || []).map((c) => [c.linea, new Date(c.instante).toISOString()]))
  const desdeCorte = Object.values(cortes).sort()[0] ?? null
  const leerParaDesarmar = (cols) => (desdeCorte ? leerTodo(b, 'tn_orden', (x) => x.select(cols).eq('status', 'open')
    .in('payment_status', [...DEVUELTA]).in('envio_estado', [...ARMADO]).gt('creada_en', desdeCorte).order('creada_en')) : Promise.resolve([]))
  const [porCobrar, paraDesarmar] = await Promise.all([
    leerOrdenes(`${COLS}, cliente_id`).catch(() => leerOrdenes(COLS)),
    leerParaDesarmar(`${COLS}, cliente_id`).catch(() => leerParaDesarmar(COLS)),
  ])
  // 🔴 Bruno 2-dic (#168 de Stunned): el pedido COBRADO desde Areben Gestión (`cobrar-pedido`) ya tiene su venta, pero en TN sigue
  // sin pagar ⇒ salía dos veces en Ventas (la venta y el pedido «Sin pagar»). Sale de la lista el que tiene venta ⛔ anulada.
  // ⛔ «Para desarmar» (pago anulado, ya preparado) SÍ tiene venta y se lista igual: el filtro es sólo para lo por cobrar.
  const conVenta = new Set()
  const refs = porCobrar.map((o) => `${o.tienda}:${o.tn_id}`)
  for (let i = 0; i < refs.length; i += 200) {
    const { data, error } = await b.from('venta').select('origen_ref, estado').eq('origen', 'tn').in('origen_ref', refs.slice(i, i + 200))
    if (error) break // sin poder leerlo, la lista sigue como antes (⛔ esconde pedidos a ciegas)
    for (const v of data || []) if (v.estado !== 'anulada') conVenta.add(v.origen_ref)
  }
  const ordenes = [...porCobrar.filter((o) => !conVenta.has(`${o.tienda}:${o.tn_id}`)), ...paraDesarmar]
  const t0 = Date.now(), tiempos = {}
  const marcar = (k) => { tiempos[k] = Date.now() - t0 }
  marcar('ped_ordenes')
  const ids = ordenes.map((o) => o.tn_id)
  // Las prendas, la hora de la lectura y lo cobrado en GN ⛔ dependen entre sí: van a la par (29-oct: eran 5 pasos en fila).
  const traerLineas = async () => {
    const out = []
    for (let i = 0; i < ids.length; i += 200) {
      out.push(...await leerTodo(b, 'tn_orden_linea', (x) => x.select('tienda, tn_id, nombre, sku, cantidad').in('tn_id', ids.slice(i, i + 200)).order('tn_id').order('linea_id')))
    }
    return out
  }
  // Bruno, 19-oct: el entregado sin cobrar que GN ya tiene cobrado sale de la lista (el espejo `ventas` / `ventas_cobros`).
  const entregados = ordenes.filter(esEntregadoSinCobrarTN)
  const traerCobradosGN = async () => {
    if (!entregados.length) return new Set()
    const ventasGN = await leerTodo(b, 'ventas', (x) => x.select('id, tn_order, date_sale').in('tn_order', entregados.map((o) => String(o.numero))))
    const cobros = ventasGN.length ? await leerTodo(b, 'ventas_cobros', (x) => x.select('venta_id, monto').in('venta_id', ventasGN.map((v) => v.id))) : []
    return cobradosEnGN({ entregados, ventasGN, cobros })
  }
  // El nombre del comprador, de su ficha (sql/059): TN en vivo sólo para lo que ⛔ tiene (Bruno 29-oct: el nombre ⛔ se sacrifica).
  const traerNombres = async () => {
    const ids = [...new Set(ordenes.map((o) => o.cliente_id).filter(Boolean))]
    const out = new Map()
    for (let i = 0; i < ids.length; i += 200) {
      for (const c of await leerTodo(b, 'cliente', (x) => x.select('id, nombre').in('id', ids.slice(i, i + 200)).order('id'))) out.set(c.id, c.nombre)
    }
    return out
  }
  const [lineas, lecturas, cobradosGN, fichas] = await Promise.all([
    traerLineas(),
    b.from('tn_lectura').select('tienda, leida_en').order('leida_en', { ascending: false }).limit(1),
    traerCobradosGN(),
    traerNombres(),
  ])
  const [lectura] = lecturas.data || []
  marcar('ped_base')
  const armado = armarPedidosSinPagar({ ordenes, lineas, ahora: Date.now(), cobradosGN, cortes })
  const deFicha = new Map(ordenes.filter((o) => o.cliente_id && fichas.get(o.cliente_id)).map((o) => [`${o.tienda}/${o.tn_id}`, fichas.get(o.cliente_id)]))
  const sinFicha = armado.pedidos.filter((p) => !deFicha.has(`${p.tienda}/${p.tnId}`))
  const nombres = await compradoresTn(sinFicha)
  marcar('ped_nombres_tn')
  for (const p of armado.pedidos) p.comprador = deFicha.get(`${p.tienda}/${p.tnId}`) ?? nombres.get(`${p.tienda}/${p.tnId}`) ?? null
  return { ...armado, leidaEn: lectura?.leida_en ?? null, tiempos: { ...tiempos, ped_cuantos: ordenes.length, ped_en_vivo: sinFicha.length } }
}

/**
 * El nombre del comprador de cada pedido, leído de TN EN VIVO por la puerta del ERP (`erp.arebensrl.com/api/tn-compradores`,
 * Bruno 19-oct). Desde la sql/059 del motor (29-oct) el comprador se guarda como ficha y esto queda sólo para lo que todavía
 * ⛔ la tiene. Sin `ERP_LLAVE_MONITOR`, o si la puerta ⛔ contesta en 6 s, la lista sale igual, sin esos nombres.
 * @returns {Promise<Map<string, string>>} `tienda/tnId` → nombre
 */
export async function compradoresTn(pedidos, { env = process.env, pedir = fetch } = {}) {
  const out = new Map()
  if (!env.ERP_LLAVE_MONITOR || !pedidos.length) return out
  const porTienda = {}
  for (const p of pedidos) (porTienda[p.tienda] ||= []).push(p.tnId)
  await Promise.all(Object.entries(porTienda).map(async ([tienda, ids]) => {
    for (let i = 0; i < ids.length; i += 60) {
      try {
        const r = await pedir(`https://erp.arebensrl.com/api/tn-compradores?tienda=${tienda}&ids=${ids.slice(i, i + 60).join(',')}`,
          { headers: { 'x-erp-llave': env.ERP_LLAVE_MONITOR }, signal: AbortSignal.timeout(6000) })
        if (!r.ok) { console.warn(`[erp] compradores ${tienda}: HTTP ${r.status}`); continue }
        for (const [id, nombre] of Object.entries((await r.json()).compradores || {})) if (nombre) out.set(`${tienda}/${id}`, nombre)
      } catch (e) { console.warn(`[erp] compradores ${tienda}: ${e.name}`) }
    }
  }))
  return out
}

export default async function handler(req, res) {
  const quien = await exigirUsuario(req, res)
  if (!quien) return
  // «Ver como»: el Admin recibe lo que recibiría ese rol, costos incluidos. A quien no es Admin no le cambia nada.
  const perfil = perfilVistoComo(quien, String(req.headers?.['x-erp-ver-como'] || ''))
  if (!['GET', 'POST'].includes(req.method)) {
    console.error('[erp] método no permitido:', req.method)
    return res.status(405).json({ error: 'No se pudo: volvé a intentar.' })
  }

  const body = req.body || {}
  // Permisos por rol (`puedeErp`, lib/permisos.core.js): cada vista y acción pide su permiso en SU marca;
  // sin marca (la facturación del mes, que trae las dos) lo pide en las dos. Mientras ninguna función
  // herede el área `erp` (la llave), sólo pasa el admin, como hasta el 19-oct.
  const permiso = permisoErpDe({ method: req.method, vista: req.query.vista, accion: body.accion })
  const base = baseDeLinea(body.marca || body.linea || req.query.marca || req.query.linea || req.query.tienda)
  // Los interruptores de Aprobaciones (anular / conteo / precio: prendido = sólo Admin) viven en la base de cada marca.
  // Al Admin ⛔ le cambian nada ⇒ no se lee la base; y los de un pedido que sólo es 'ver' tampoco los usan.
  const marcasDelPedido = base ? [base] : ['bdi', 'zattia']
  const aprobaciones = (esAdmin(perfil) || (permiso === 'ver' && req.query.vista !== 'permisos'))
    ? undefined
    : await interruptoresDeMarcas(marcasDelPedido, { conMotor })
  // Los roles guardados (Usuarios y roles, motor sql/049) pisan la tabla del código; mismo criterio: al Admin ⛔ le cambian nada.
  // La vista `permisos` arma el mapa de las dos marcas ⇒ lee las dos.
  const guardados = (esAdmin(perfil) || (permiso === 'ver' && req.query.vista !== 'permisos'))
    ? undefined
    : await rolesGuardadosDeMarcas(req.query.vista === 'permisos' ? ['bdi', 'zattia'] : marcasDelPedido, { conMotor })
  // 🔴 El MAPA de permisos (`vista=permisos` sin marca, como lo pide `usePuedeErp`) alcanza con UNA marca: trae la otra en `false`.
  // Con `every`, quien tiene el ERP en una sola (el local de Stunned) recibía 403, el menú se quedaba sin mapa y lo mostraba TODO (30-oct).
  const alcanza = req.query.vista === 'permisos' && !base ? 'some' : 'every'
  if (!marcasDelPedido[alcanza]((m) => puedeErp(perfil, m, permiso, aprobaciones, guardados))) {
    return res.status(403).json({ error: permiso === 'ver' ? 'No tenés acceso a Areben Gestión.' : 'Sin permiso.', permiso })
  }
  const invalida = entradaInvalida({ method: req.method, query: req.query, body })
  if (invalida) return res.status(invalida.status).json({ error: invalida.error, campo: invalida.campo })
  if (req.method === 'GET' && req.query.vista === 'permisos') return res.status(200).json({ permisos: permisosErp(perfil, aprobaciones, guardados) })
  const mes = String(req.query.mes || body.mes || diaArgentino(Date.now()).slice(0, 7))
  if (!/^\d{4}-\d{2}$/.test(mes)) return res.status(400).json({ error: 'Mes inválido' })

  try {
    if (req.method === 'GET' && req.query.vista === 'pedidos-tn') {
      const r = await pedidosSinPagar({ marca: String(req.query.marca || '') })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'GET' && req.query.vista === 'conciliacion') {
      const r = await conciliacionDelDia({ tienda: String(req.query.tienda || ''), fecha: req.query.fecha })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'GET' && req.query.vista === 'reglas') {
      const r = await reglasDeMarca({ marca: String(req.query.marca || '') }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (body.accion === 'guardar-regla' || body.accion === 'sembrar-reglas' || body.accion === 'simular-reglas' || body.accion === 'prender-caja-reglas') {
      const f = { 'guardar-regla': guardarReglaErp, 'sembrar-reglas': sembrarReglasErp, 'simular-reglas': simularReglasErp, 'prender-caja-reglas': prenderCajaErp }[body.accion]
      const r = await f({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error, campo: r.campo ?? null } : r)
    }

    if (req.method === 'GET' && req.query.vista === 'reglas-libro') {
      const r = await reglasDelLibro({ marca: String(req.query.marca || '') }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'GET' && req.query.vista === 'interruptores') {
      return res.status(200).json({ interruptores: await interruptoresDeMarcas(['bdi', 'zattia'], { conMotor }) })
    }

    if (req.method === 'GET' && req.query.vista === 'configuracion') {
      return res.status(200).json({ configuracion: await configuracionDeMarcas(['bdi', 'zattia'], { conMotor }) })
    }

    if (req.method === 'GET' && req.query.vista === 'roles') {
      return res.status(200).json(await vistaRoles({ conMotor }))
    }
    if (req.method === 'POST' && (body.accion === 'poner-roles' || body.accion === 'restablecer-roles')) {
      const r = body.accion === 'poner-roles'
        ? await ponerRolesErp({ body, usuario: perfil.name || perfil.user || null }, { conMotor })
        : await restablecerRolesErp({ body }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'GET' && req.query.vista === 'encargadas') {
      const r = await encargadasErp({ marca: String(req.query.marca || '') }, { conMotor, padron: () => padronParaEncargadas(req) })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (req.method === 'GET' && req.query.vista === 'pines') {
      const r = await pinesErp({ marca: String(req.query.marca || '') }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (req.method === 'POST' && (body.accion === 'poner-pin' || body.accion === 'quitar-pin' || body.accion === 'verificar-pin')) {
      const f = { 'poner-pin': ponerPinErp, 'quitar-pin': quitarPinErp, 'verificar-pin': verificarPinErp }[body.accion]
      const r = await f({ body, usuario: perfil.name || perfil.user || null }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error, codigo: r.codigo, hasta: r.hasta, quedan: r.quedan } : r)
    }

    if (req.method === 'GET' && (req.query.vista === 'tokens' || req.query.vista === 'token-actividad')) {
      const r = req.query.vista === 'tokens' ? await tokensErp({}, { conMotor }) : await actividadTokenErp({ id: req.query.id }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (req.method === 'POST' && (body.accion === 'token-crear' || body.accion === 'token-editar' || body.accion === 'token-regenerar' || body.accion === 'token-revocar' || body.accion === 'token-probar')) {
      const f = { 'token-crear': crearTokenErp, 'token-editar': editarTokenErp, 'token-regenerar': regenerarTokenErp, 'token-revocar': revocarTokenErp, 'token-probar': probarTokenErp }[body.accion]
      const r = await f({ body, usuario: perfil.name || perfil.user || null }, { conMotor })
      res.setHeader('Cache-Control', 'no-store')
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'POST' && body.accion === 'poner-interruptor') {
      const r = await ponerInterruptorErp({ body, usuario: perfil.name || perfil.user || null }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'GET' && req.query.vista === 'ajustes') {
      const nombres = (base, ids) => { const { url, key } = cfgDeMarca(base); return nombresDeVariantes(createClient(url, key), ids) }
      const r = await ajustesDeLinea({ linea: String(req.query.linea || '') }, { conMotor, conciliacionDelDia, nombresDeVariantes: nombres })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'POST' && body.accion === 'crear-ajuste') {
      const r = await crearAjusteErp({ body, usuario: perfil.name || perfil.user || null }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'POST' && body.accion === 'ajustar-local') {
      // Crear + aprobar, salvo la aprobación de conteos prendida (la misma llave que frena `aprobar-ajuste`).
      const aprobar = esAdmin(perfil) || !aprobacionesDeMarca(aprobaciones, baseDeLinea(body.linea)).conteo
      const r = await ajustarLocalErp({ body, aprobar }, { conMotor, autorizarConPin })
      return res.status(r.status || 200).json(r.status ? { error: r.error, ...(r.codigo ? { codigo: r.codigo, quedan: r.quedan } : {}) } : r)
    }

    if (req.method === 'POST' && body.accion === 'eliminar-ajuste') {
      const r = await eliminarAjusteErp({ body, usuario: perfil.name || perfil.user || null }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'POST' && (body.accion === 'aprobar-ajuste' || body.accion === 'descartar-ajuste')) {
      const r = await resolverAjusteErp({ body, usuario: perfil.name || perfil.user || null, aprobar: body.accion === 'aprobar-ajuste' }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'GET' && req.query.vista === 'transferencias-doc') {
      const r = await documentosDeLinea({ linea: String(req.query.marca || ''), estado: req.query.estado ? String(req.query.estado) : null }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'POST' && ACCIONES_TRANSFERENCIA.includes(body.accion)) {
      const r = await accionDeTransferencia({ body, usuario: perfil.name || perfil.user || null }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    // ¿La línea ya cortó (`erp_corte`)? Por acá, ⛔ por la configuración de la Caja: el que tiene Stock sin Caja recibiría 403.
    if (req.method === 'GET' && req.query.vista === 'corte') {
      return res.status(200).json({ en_erp: await transferenciaEnErp(String(req.query.marca)) })
    }

    if (req.method === 'GET' && req.query.vista === 'depositos') {
      const r = await depositosDeLinea({ linea: String(req.query.marca || '') }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'POST' && ACCIONES_DEPOSITO.includes(body.accion)) {
      const r = await accionDeDeposito({ body, usuario: perfil.name || perfil.user || null }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error, codigo: r.codigo, ...(r.quedan ? { quedan: r.quedan } : {}), ...(r.abiertas ? { abiertas: r.abiertas } : {}) } : r)
    }

    if (req.method === 'GET' && req.query.vista === 'salidas') {
      const r = await salidasDeLinea({ linea: String(req.query.marca || ''), estado: req.query.estado ? String(req.query.estado) : null, ref: req.query.ref ? String(req.query.ref) : null }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'POST' && ACCIONES_SALIDA.includes(body.accion)) {
      const r = await accionDeSalida({ body, usuario: perfil.name || perfil.user || null }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error, ...(r.faltan ? { faltan: r.faltan } : {}) } : r)
    }

    if (req.method === 'GET' && req.query.vista === 'producto-historial') {
      const r = await historialDeProducto({ marca: String(req.query.marca || ''), productId: req.query.productId }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'POST' && ACCIONES_CATALOGO.includes(body.accion)) {
      const r = await accionDeCatalogo({ body, usuario: perfil.name || perfil.user || null }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'GET' && req.query.vista === 'rutas') {
      const r = await rutasDeMarca({ marca: String(req.query.marca || '') }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'POST' && body.accion === 'reintentar-entregas') {
      const r = await reintentarEntregasErp({ marca: String(body.marca || ''), linea: String(body.linea || '') }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'GET' && (req.query.vista === 'vinculos' || req.query.vista === 'vinculos-buscar')) {
      const pedido = { marca: String(req.query.marca || ''), tienda: String(req.query.tienda || ''), q: String(req.query.q || '') }
      const r = req.query.vista === 'vinculos' ? await vinculosDeTienda(pedido, { conMotor }) : await buscarVariantesVinculo(pedido, { conMotor })
      res.setHeader('Cache-Control', 'no-store')
      return res.status(r.status || 200).json(r.status ? { error: r.error, codigo: r.codigo } : r)
    }
    if (req.method === 'GET' && (req.query.vista === 'ingresos-productos' || req.query.vista === 'ingresos-excepcional')) {
      const marcaI = String(req.query.marca || '')
      const r = await productosDeIngresos({ marca: marcaI, modo: req.query.vista === 'ingresos-excepcional' ? 'excepcional' : 'habitual', admin: puedeErp(perfil, marcaI, 'configurar', aprobaciones, guardados) }, { conMotor })
      res.setHeader('Cache-Control', 'no-store')
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (req.method === 'POST' && (body.accion === 'importar-ingresos' || body.accion === 'importar-ingresos-excepcional')) {
      const r = await importarDeIngresosErp({ body, usuario: perfil.name || perfil.user || null, modo: body.accion === 'importar-ingresos-excepcional' ? 'excepcional' : 'habitual', admin: puedeErp(perfil, String(body.marca || ''), 'configurar', aprobaciones, guardados) }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    // «Cambiar producto» de un pedido de Tienda Nube (Bruno 13-dic): `api/_erp-cambio-tn.js`.
    if (req.method === 'GET' && req.query.vista === 'cambio-tn') {
      const r = await datosCambioTN({ marca: String(req.query.marca || ''), tienda: String(req.query.tienda || ''), tn_id: String(req.query.tn_id || ''), venta_id: req.query.venta_id ? String(req.query.venta_id) : null }, { conMotor, pedidosParaStock })
      res.setHeader('Cache-Control', 'no-store')
      return res.status(r.status || 200).json(r.status ? { error: r.error, codigo: r.codigo } : r)
    }
    // «Producto no encontrado» de un pedido (Bruno 29-dic): `api/_erp-no-encontrado.js`.
    if (req.method === 'POST' && ACCIONES_NO_ENCONTRADO.includes(body.accion)) {
      const r = await accionNoEncontrado({ accion: body.accion, body, usuario: perfil.name || perfil.user || 'sin nombre' }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (req.method === 'POST' && body.accion === 'cotizar-cambio-tn') {
      const r = await cotizarCambioTN({ body }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error, codigo: r.codigo } : r)
    }
    if (req.method === 'POST' && body.accion === 'cambiar-tn') {
      const r = await aplicarCambioTN({ body, usuario: perfil.name || perfil.user || 'sin nombre' }, { conMotor, pedidosParaStock })
      return res.status(r.status === 200 ? 200 : r.status || 200).json(r.status && r.status !== 200 ? { error: r.error, codigo: r.codigo, parcial: r.parcial } : r)
    }
    // El cambio CON ENVÍO (Bruno 17-dic, Tablero 2557): `api/_erp-cambio-envio.js`. Abierto al equipo el 18-dic (`veCambioEnvio`).
    const pidePlataCambio = req.method === 'GET' ? req.query.vista === 'cambio-envio-pagos' : ACCIONES_CAMBIO_PLATA.includes(body.accion)
    if (pidePlataCambio) {
      const marca = String((req.method === 'GET' ? req.query.marca : body.marca) || '')
      if (!veCambioEnvio(perfil)) return res.status(403).json({ error: 'Todavía no disponible.' })
      if (!MARCAS_CAMBIO_ENVIO.includes(marca)) return res.status(400).json({ error: 'Todavía no disponible.' })
      const r = req.method === 'GET' ? await pagosDelCambio({ marca, ventaId: String(req.query.ventaId || ''), id: String(req.query.id || ''), monto: req.query.monto }, { conMotor })
        : await accionDelCambio({ accion: body.accion, body, usuario: perfil.name }, { conMotor })
      res.setHeader('Cache-Control', 'no-store')
      return res.status(r.status || 200).json(r.status ? { error: r.error, codigo: r.codigo } : r)
    }
    const pideCambioEnvio = req.method === 'GET' ? req.query.vista === 'cambio-envio' : body.accion === 'cambio-envio-crear' || body.accion === 'cambio-envio-cancelar'
    if (pideCambioEnvio) {
      const marca = String((req.method === 'GET' ? req.query.marca : body.marca) || '')
      if (!veCambioEnvio(perfil)) return res.status(403).json({ error: 'Todavía no disponible.' })
      if (!MARCAS_CAMBIO_ENVIO.includes(marca)) return res.status(400).json({ error: 'Todavía no disponible.' })
      if (body.accion === 'cambio-envio-crear' && body.camino === 'retira' && !veRetiro(perfil)) return res.status(403).json({ error: 'Todavía no disponible.' })
      const usuario = perfil.name
      const r = req.method === 'GET' ? await datosCambioEnvio({ marca, id: String(req.query.id || ''), falla: req.query.falla ? String(req.query.falla) : null }, { conMotor })
        : body.accion === 'cambio-envio-crear' ? await crearCambioEnvioErp({ body, usuario }, { conMotor }) : await cancelarCambioEnvioErp({ body, usuario }, { conMotor })
      res.setHeader('Cache-Control', 'no-store')
      return res.status(r.status || 200).json(r.status ? { error: r.error, codigo: r.codigo } : r)
    }
    // La FALLA de una clienta, con envío (Bruno 18/19/20-dic, Tablero 2557 parte 6): `api/_erp-falla-envio.js`. Abierta al equipo desde el 21-dic (`veFallaEnvio`).
    const pideFalla = req.method === 'GET' ? req.query.vista === 'falla-envio' : ACCIONES_FALLA.includes(body.accion)
    if (pideFalla) {
      const marca = String((req.method === 'GET' ? req.query.marca : body.marca) || '')
      if (!veFallaEnvio(perfil)) return res.status(403).json({ error: 'Todavía no disponible.' })
      if (!MARCAS_FALLA_ENVIO.includes(marca)) return res.status(400).json({ error: 'Todavía no disponible.' })
      const r = req.method === 'GET' ? await datosFallaEnvio({ marca, id: String(req.query.id || '') }, { conMotor })
        : await accionFalla({ accion: body.accion, body, usuario: perfil.name, admin: puedeErp(perfil, marca, 'revisar-falla', aprobaciones, guardados), numeros: esAdmin(perfil) }, { conMotor })
      res.setHeader('Cache-Control', 'no-store')
      return res.status(r.status || 200).json(r.status ? { error: r.error, codigo: r.codigo } : r)
    }
    // El REDESPACHO (Bruno 21-dic, punto 1010): `api/_erp-redespacho.js`. Lo demás (etiqueta, enviar, recibir, cancelar) va por las acciones del cambio.
    const pideRedespacho = req.method === 'GET' ? req.query.vista === 'redespacho' : body.accion === 'redespacho-crear' || body.accion === 'redespacho-reclamo'
    if (pideRedespacho) {
      const marca = String((req.method === 'GET' ? req.query.marca : body.marca) || '')
      if (!veRedespacho(perfil)) return res.status(403).json({ error: 'Todavía no disponible.' })
      if (!MARCAS_CAMBIO_ENVIO.includes(marca)) return res.status(400).json({ error: 'Todavía no disponible.' })
      const usuario = perfil.name || perfil.user || 'sin nombre'
      const r = req.method === 'GET' ? await datosRedespacho({ marca, id: String(req.query.id || '') }, { conMotor })
        : body.accion === 'redespacho-crear' ? await crearRedespachoErp({ body, usuario }, { conMotor }) : await reclamoRedespachoErp({ body, usuario }, { conMotor })
      res.setHeader('Cache-Control', 'no-store')
      return res.status(r.status || 200).json(r.status ? { error: r.error, codigo: r.codigo } : r)
    }
    // La DEVOLUCIÓN de una compra ya recibida (Bruno 21-dic): `api/_erp-devolucion.js`. Todo el equipo desde el 22-dic (`veDevolucion`); el permiso, paso por paso.
    const pideDevolucion = req.method === 'GET' ? req.query.vista === 'devolucion' : ACCIONES_DEVOLUCION.includes(body.accion)
    if (pideDevolucion) {
      const marca = String((req.method === 'GET' ? req.query.marca : body.marca) || '')
      if (!veDevolucion(perfil)) return res.status(403).json({ error: 'Todavía no disponible.' })
      if (!MARCAS_CAMBIO_ENVIO.includes(marca)) return res.status(400).json({ error: 'Todavía no disponible.' })
      const lineas = req.query.lineas ? String(req.query.lineas).split(',').map((x) => x.trim().toLowerCase()).filter(Boolean) : null
      const r = req.method === 'GET' ? await datosDevolucion({ marca, id: String(req.query.id || ''), lineas, numeros: esAdmin(perfil) }, { conMotor })
        : await accionDevolucion({ accion: body.accion, body, usuario: perfil.name || perfil.user || 'sin nombre', numeros: esAdmin(perfil),
          puede: (verbo) => puedeErp(perfil, marca, verbo, aprobaciones, guardados) }, { conMotor })
      res.setHeader('Cache-Control', 'no-store')
      return res.status(r.status || 200).json(r.status ? { error: r.error, codigo: r.codigo } : r)
    }
    // POSVENTA (Bruno 21-dic): las incidencias abiertas y los envíos que esperamos, con el Correo. `api/_erp-posventa.js`. El permiso ya lo pidió la puerta.
    // Nueva incidencia (maqueta v3): el código se le pregunta al Correo al tipearlo. Sólo lectura, ⛔ guarda nada.
    if (req.method === 'GET' && req.query.vista === 'posventa-correo') {
      res.setHeader('Cache-Control', 'no-store')
      return res.status(200).json({ lectura: await preguntarAlCorreo(String(req.query.codigo || '').slice(0, 60)) })
    }
    // Recibir escaneando (Bruno 23-dic): `api/_erp-posventa-recibir.js`, la misma puerta para la devolución, el cambio, el redespacho y la incidencia.
    if (req.method === 'GET' ? ['posventa-recibir', 'posventa-productos'].includes(String(req.query.vista)) : body.accion === 'posventa-recibir') {
      const marca = String((req.method === 'GET' ? req.query.marca : body.marca) || '')
      const r = req.method !== 'GET' ? await accionRecibir({ body, usuario: perfil.name || perfil.user || 'sin nombre', numeros: esAdmin(perfil), puede: (verbo) => puedeErp(perfil, marca, verbo, aprobaciones, guardados) }, { conMotor })
        : req.query.vista === 'posventa-productos' ? await productosDelPedido({ marca, linea: String(req.query.linea || ''), pedido: String(req.query.pedido || '') }, { conMotor })
          : await datosRecibir({ marca, origen: String(req.query.origen || ''), id: String(req.query.id || '') }, { conMotor })
      res.setHeader('Cache-Control', 'no-store')
      return res.status(r.status || 200).json(r.status ? { error: r.error, codigo: r.codigo } : r)
    }
    const pidePosventa = req.method === 'GET' ? req.query.vista === 'posventa' : ACCIONES_POSVENTA.includes(body.accion)
    if (pidePosventa) {
      const r = req.method === 'GET' && req.query.cerradas === '1' ? await datosPosventaCerradas({ marca: String(req.query.marca || '') }, { conMotor, conDevolucion: veDevolucion(perfil) })
        : req.method === 'GET'
        ? await datosPosventa({ marca: String(req.query.marca || ''), leer: req.query.leer === '1', prueba: req.query.prueba === '1' }, { conMotor, conDevolucion: veDevolucion(perfil) })
        : await accionPosventa({ accion: body.accion, body, usuario: perfil.name || perfil.user || 'sin nombre' }, { conMotor })
      res.setHeader('Cache-Control', 'no-store')
      return res.status(r.status || 200).json(r.status ? { error: r.error, codigo: r.codigo } : r)
    }
    // Los pagos para corregir un cobro a Transferencia (Bruno 23-dic).
    if (req.method === 'GET' && req.query.vista === 'correccion-pagos') {
      const r = await pagosDeCorreccion({ marca: String(req.query.marca || ''), id: String(req.query.id || ''), monto: req.query.monto }, { conMotor })
      res.setHeader('Cache-Control', 'no-store')
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    // Cobrar o devolver la diferencia de ese cambio (Bruno 14/16-dic, Tablero 2556): `api/_erp-diferencia.js`.
    if (req.method === 'GET' && (req.query.vista === 'diferencia-pagos' || req.query.vista === 'diferencia-posibles')) {
      const marca = String(req.query.marca || '')
      const r = req.query.vista === 'diferencia-pagos'
        ? await pagosDeLaDiferencia({ marca, id: String(req.query.id || ''), monto: req.query.monto }, { conMotor })
        : await ventasConPagoPosible({ marca }, { conMotor })
      res.setHeader('Cache-Control', 'no-store')
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (req.method === 'POST' && ACCIONES_DIFERENCIA.includes(body.accion)) {
      const r = await accionDeDiferencia({ accion: body.accion, body, usuario: perfil.name || perfil.user || 'sin nombre' }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error, codigo: r.codigo } : r)
    }
    if (req.method === 'POST' && body.accion === 'poner-vinculo') {
      const r = await ponerVinculoErp({ body, usuario: perfil.name || perfil.user || null }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error, codigo: r.codigo } : r)
    }

    if (req.method === 'GET' && req.query.vista === 'redondeo') {
      const r = await redondeoDeMarca({ marca: String(req.query.marca || '') }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'POST' && body.accion === 'poner-redondeo') {
      const r = await ponerRedondeoErp({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error, campo: r.campo ?? null } : r)
    }

    if (req.method === 'GET' && req.query.vista === 'estructura') {
      const r = await estructuraDeMarca({ marca: String(req.query.marca || '') }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'POST' && body.accion === 'poner-ruta') {
      const r = await ponerRutaErp({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error, campo: r.campo ?? null } : r)
    }

    if (req.method === 'GET' && req.query.vista === 'proveedores') {
      const r = await proveedoresDeMarca({ marca: String(req.query.marca || ''), linea: String(req.query.linea || ''), q: req.query.q, elegir: req.query.elegir === '1' })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (req.method === 'GET' && req.query.vista === 'precio') {
      const marca = String(req.query.marca || '')
      const r = await precioDeProducto({ marca, producto: req.query.producto, costos: puedeErp(perfil, marca, 'costos') })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'GET' && req.query.vista === 'stock') {
      const r = await stockDePrenda({ marca: String(req.query.marca || ''), q: req.query.q, producto: req.query.producto, talle: req.query.talle })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'GET' && req.query.vista === 'historial-prenda') {
      const r = await historialDePrenda({ marca: String(req.query.marca || ''), producto: req.query.producto, talle: req.query.talle })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'GET' && req.query.vista === 'movimientos') {
      const r = await listaDeMovimientos({ marca: String(req.query.marca || ''), desde: String(req.query.desde || ''), hasta: String(req.query.hasta || '') }, { conMotor })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'transferencias') {
      const r = await listaDeTransferencias({ marca: String(req.query.marca || '') }, { conMotor })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'comparacion') {
      const r = await comparacionConTiendas({ marca: String(req.query.marca || '') }, { conMotor, pedidosParaStock })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'cargar-venta') {
      // Las reglas con que cobra el POS HOY (`reglasDeHoy`, ⛔ la copia cruda de `caja_config`: la cuenta de la transferencia la pone ésa).
      const reglasDeCaja = async (linea) => {
        const { url, key } = cfgDeMarca(baseDeLinea(linea))
        const sb = createClient(url, key)
        return reglasDeHoy(sb, linea, await reglasGuardadas(sb, linea, marcaDeCaja(linea)))
      }
      const r = await datosParaCargar({ marca: String(req.query.marca || '') }, { conMotor, reglasDeCaja, cortes: cortesDeCaja })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'cheques') {
      const r = await carteraDeCheques({ marca: String(req.query.marca || ''), linea: String(req.query.linea || ''), prueba: req.query.prueba === '1' }, { conMotor })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'POST' && (body.accion === 'cheque-depositar' || body.accion === 'cheque-acreditar' || body.accion === 'cheque-rechazar')) {
      const r = await accionDeCheque({ accion: body.accion, marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || 'admin' }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (req.method === 'GET' && req.query.vista === 'cobros') {
      const r = await cobrosDelPeriodo({ marca: String(req.query.marca || ''), linea: String(req.query.linea || ''), desde: String(req.query.desde || ''), hasta: String(req.query.hasta || ''), prueba: req.query.prueba === '1' }, { conMotor })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'gastos') {
      const marca = String(req.query.marca || '')
      const linea = lineaDelPedido(marca, String(req.query.linea || ''))
      if (!linea && MARCAS.includes(marca)) return res.status(SIN_LINEA.status).json({ error: SIN_LINEA.error })
      const r = await gastosDelPeriodo({ marca, linea: linea ?? undefined, desde: String(req.query.desde || ''), hasta: String(req.query.hasta || ''), prueba: req.query.prueba === '1' }, { conMotor })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'POST' && body.accion === 'registrar-gasto') {
      const r = await registrarGastoErp({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (req.method === 'GET' && req.query.vista === 'empujes-stock') {
      const r = await empujesDeStock({ marca: String(req.query.marca || '') }, { conMotor })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'POST' && body.accion === 'resolver-paquete') {
      const r = await resolverPaqueteErp({ body, usuario: perfil.name || perfil.user || null }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (req.method === 'POST' && body.accion === 'mandar-stock') {
      const r = await mandarStock({ marca: String(body.marca || ''), usuario: perfil.name || perfil.user || null }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (req.method === 'GET' && req.query.vista === 'ventas-producto') {
      const marca = String(req.query.marca || '')
      const r = await ventasPorProducto({ marca, desde: String(req.query.desde || ''), hasta: String(req.query.hasta || ''), costos: puedeErp(perfil, marca, 'margen') }, { conMotor })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'productos-lista') {
      const marca = String(req.query.marca || '')
      const r = await listaDeProductos({ marca, costos: puedeErp(perfil, marca, 'costos') }, { conMotor, pedidosParaStock, leerLiquidaciones })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (req.method === 'GET' && req.query.vista === 'inicio-resultado') {
      const r = await resultadoDelMes({ marca: String(req.query.marca || ''), linea: String(req.query.linea || ''), mes: req.query.mes ? String(req.query.mes) : null }, { conMotor })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'clientes-lista') {
      const r = await listaDeClientes({ marca: String(req.query.marca || ''), linea: String(req.query.linea || '') }, { conMotor })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'cliente-ficha') {
      const r = await fichaDeCliente({ marca: String(req.query.marca || ''), linea: String(req.query.linea || ''), clave: String(req.query.clave || '') }, { conMotor })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'cuentas-corrientes') {
      const r = await cuentasDeLaMarca({ marca: String(req.query.marca || ''), linea: String(req.query.linea || ''), prueba: req.query.panel === '1' ? await libroDePruebaDelPanel() : req.query.prueba === '1' }, { conMotor })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'cuenta-panel') {
      const r = await cuentaDelPanel({ gnId: String(req.query.gnId || ''), tel: String(req.query.tel || ''), prueba: req.query.prueba === '1', usuario: [perfil.user, perfil.email] }, { conMotor })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'cuenta-cliente') {
      const r = await cuentaDeCliente({
        marca: String(req.query.marca || ''), clienteId: String(req.query.cliente || ''), linea: String(req.query.linea || ''),
        prueba: req.query.prueba === '1', desde: String(req.query.desde || ''), hasta: String(req.query.hasta || ''),
      }, { conMotor })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    // El MAYORISTA de Stunned (Ventas › Mayorista, Bruno 28-dic): `api/_erp-mayorista.js`. Vive en la base de Zattia: con otra marca se frena,
    // si no el permiso de BDI abriría los pedidos de Stunned.
    if (/^mayorista-/.test(String((req.method === 'GET' ? req.query.vista : body.accion) || ''))) {
      if (String((req.method === 'GET' ? req.query.marca : body.marca) || '') !== 'zattia') return res.status(400).json({ error: 'El mayorista es de Stunned.' })
      const usuario = perfil.name || perfil.user || null
      // La factura es la misma puerta que la del pedido de BDI, con la base de Zattia y sin la llave del panel de WhatsApp.
      const enZattia = { conMotor: (_marca, que, fn) => conMotor('zattia', que, fn), prendido: true, marca: 'zattia' }
      const esDeStunned = async (sql, id) => {
        if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return false
        const r = await conMotor('zattia', 'El pedido mayorista', async (pg) => (await pg.query(sql, [String(id)])).rows.length > 0)
        return r === true
      }
      let r
      if (req.method === 'GET' && req.query.vista === 'mayorista-catalogo') r = await catalogoMayorista({ conMotor })
      else if (req.method === 'GET' && req.query.vista === 'mayorista-pedidos') r = await pedidosMayorista({ conMotor })
      else if (req.method === 'GET' && req.query.vista === 'mayorista-pedido') r = await pedidoMayorista({ id: String(req.query.id || '') }, { conMotor })
      else if (req.method === 'GET' && req.query.vista === 'mayorista-clientes') r = await clientesMayorista({ q: String(req.query.q || '') }, { conMotor })
      else if (req.method === 'GET' && req.query.vista === 'mayorista-fiscal') {
        r = (await esDeStunned(`select 1 from pedido_mayorista where marca = 'stunned' and cliente_id = $1 limit 1`, req.query.cliente))
          ? await facturasDeClientePanel({ clienteId: String(req.query.cliente) }, enZattia) : { status: 404, error: 'No está ese cliente.' }
      } else if (body.accion === 'mayorista-facturar') {
        r = (await esDeStunned(`select 1 from pedido_mayorista where marca = 'stunned' and id = $1`, body.pedidoId))
          ? await facturarPedidoPanel({ body, usuario }, { ...enZattia, escribir: true }) : { status: 404, error: 'No está ese pedido.' }
      } else {
        r = await accionMayorista({ accion: body.accion, body, usuario }, { conMotor })
        // Lo que el Local tiene que mandar cambió: su tarea en la Agenda, en el momento (el reloj lo repite). ⛔ frena la respuesta si falla.
        if (r?.ok && ['mayorista-paso', 'mayorista-cambiar', 'mayorista-anular'].includes(body.accion)) await (await import('./_mayorista-local.js')).ponerAlDiaAlLocal({ conMotor })
      }
      res.setHeader('Cache-Control', 'no-store')
      return res.status(r.status || 200).json(r.status ? { error: r.error, codigo: r.codigo, falta: r.falta } : r)
    }
    // El pedido mayorista en el panel (plan «BDI directo al ERP» paso 3, `api/_erp-pedido.js`): leer detrás del panel,
    // escribir además detrás de VENTA_MAYORISTA_REAL (409 hasta el corte de BDI).
    if (req.method === 'GET' && req.query.vista === 'pedidos-panel') {
      const r = await pedidosDelPanel({ clienteId: String(req.query.cliente || ''), tel: String(req.query.tel || ''), usuario: [perfil.user, perfil.email] }, { conMotor })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'pedido-panel') {
      const r = await pedidoDelPanel({ pedidoId: String(req.query.id || ''), usuario: [perfil.user, perfil.email] }, { conMotor, precioManual: true })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(await conFacturacion(r))
    }
    if (req.method === 'GET' && req.query.vista === 'pedido-productos') {
      const r = await productosParaElPanel({ pedidoId: String(req.query.id || ''), q: String(req.query.q || ''), usuario: [perfil.user, perfil.email] }, { conMotor })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'estado-pedidos-panel') {
      const r = await estadoDePedidosDelPanel({ numeros: String(req.query.numeros || ''), usuario: [perfil.user, perfil.email] }, { conMotor })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'pedidos-abiertos-panel') {
      const r = await pedidosAbiertosDelPanel({ usuario: [perfil.user, perfil.email] }, { conMotor })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'pedidos-sin-cliente') {
      const r = await pedidosSinClienteDelPanel({ usuario: [perfil.user, perfil.email] }, { conMotor })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'preparados-sin-pagar') {
      const r = await preparadosSinPagarDelPanel({ usuario: [perfil.user, perfil.email] }, { conMotor })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    // 📅 Fechas de pago de un pedido (Darío 30-nov, `api/_pagos-agendados.js`): las de un pedido (la hoja) o lo que vence hoy (Agenda).
    if (req.method === 'GET' && req.query.vista === 'pagos-agendados') {
      try {
        const { leerAgenda, cobrosDelPanel } = await import('./_pagos-agendados.js')
        if (req.query.numero) return res.status(200).json({ nota: await leerAgenda(String(req.query.numero)) })
        const r = await cobrosDelPanel({ usuario: [perfil.user, perfil.email] }, { conMotor })
        return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
      } catch (e) {
        return res.status(502).json({ error: e?.message || 'No se pudieron leer las fechas de pago.' })
      }
    }
    if (req.method === 'POST' && body.accion === 'agendar-pagos') {
      try {
        const { guardarAgenda } = await import('./_pagos-agendados.js')
        const r = await guardarAgenda(body.numero, body.cuotas, perfil.name || perfil.user || null, body.base)
        return r.error ? res.status(400).json({ error: r.error }) : res.status(200).json(r)
      } catch (e) {
        return res.status(502).json({ error: e?.message || 'No se pudieron guardar las fechas de pago.' })
      }
    }
    if (req.method === 'POST' && ACCIONES_PEDIDO.includes(body.accion)) {
      const r = await accionDePedido({ accion: body.accion, body, usuario: perfil.user || perfil.email || perfil.name || null, quien: [perfil.user, perfil.email] }, { conMotor, puedeAnular: puedeAnularPedido(perfil, perfil.user || perfil.name), precioManual: true })
      if (!r.status && r.ficha) r.ficha = await conFacturacion(r.ficha)
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    // La facturación de mayoristas desde el panel (pedido de Darío §5): la factura LIBRE y las facturas de la ficha.
    if (req.method === 'GET' && req.query.vista === 'facturas-cliente-panel') {
      const r = await facturasDeClientePanel({ clienteId: String(req.query.cliente || ''), usuario: [perfil.user, perfil.email] }, { conMotor })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'POST' && body.accion === 'factura-libre-panel') {
      const r = await facturaLibrePanel({ body, usuario: perfil.user || perfil.email || perfil.name || null, quien: [perfil.user, perfil.email] }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error, falta: r.falta } : r)
    }
    if (req.method === 'POST' && body.accion === 'facturar-pedido-panel') {
      const r = await facturarPedidoPanel({ body, usuario: perfil.user || perfil.email || perfil.name || null, quien: [perfil.user, perfil.email] }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error, falta: r.falta } : r)
    }
    if (req.method === 'POST' && body.accion === 'parte-pedido-panel') {
      const r = await partePedidoPanel({ body, usuario: perfil.user || perfil.email || perfil.name || null, quien: [perfil.user, perfil.email] }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error, falta: r.falta } : r)
    }
    if (req.method === 'POST' && body.accion === 'factura-enviar-panel') {
      const r = await enviarFacturaPanel({ body, quien: [perfil.user, perfil.email] }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (req.method === 'GET' && req.query.vista === 'padron-panel') {
      const r = await padronDelPanel({ cuit: String(req.query.cuit || ''), usuario: [perfil.user, perfil.email] })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'bcra-panel') {
      const r = await bcraDelPanel({ clienteId: String(req.query.cliente || ''), cuit: String(req.query.cuit || ''), usuario: [perfil.user, perfil.email] }, { conMotor })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'clientes-panel') {
      const r = await clientesDelPanel({ q: String(req.query.q || ''), usuario: [perfil.user, perfil.email] }, { conMotor })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'POST' && body.accion === 'cliente-nuevo-panel') {
      const r = await clienteNuevoPanel({ body, usuario: perfil.user || perfil.email || perfil.name || null, quien: [perfil.user, perfil.email] }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error, existe: r.existe } : r)
    }
    if (req.method === 'POST' && (body.accion === 'anotar-whatsapp' || body.accion === 'sacar-whatsapp')) {
      const f = body.accion === 'anotar-whatsapp' ? anotarWhatsappPanel : sacarWhatsappPanel
      const r = await f({ body, usuario: perfil.user || perfil.email || perfil.name || null, quien: [perfil.user, perfil.email] }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (req.method === 'POST' && body.accion === 'poner-credito') {
      const r = await ponerCreditoCliente({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (req.method === 'POST' && body.accion === 'poner-contacto') {
      const r = await ponerContactoCliente({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (req.method === 'GET' && req.query.vista === 'stock-lista') {
      const r = await listaDeStock({ marca: String(req.query.marca || '') }, { conMotor, pedidosParaStock })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'ventas-lista') {
      const marca = String(req.query.marca || '')
      // Los pedidos sin pagar (~1,5 s) se leen A LA PAR de las ventas, ⛔ antes (29-oct: eran la mitad de la espera).
      const t0 = Date.now()
      let tPedidos = 0
      const p = (MARCAS.includes(marca) ? pedidosSinPagar({ marca }) : Promise.resolve({ pedidos: [] })).finally(() => { tPedidos = Date.now() - t0 })
      p.catch(() => {}) // si la lista corta antes (400), el rechazo ⛔ queda suelto; el await de adentro lo sigue tirando
      const r = await listaDeVentas({ marca, desde: String(req.query.desde || ''), hasta: String(req.query.hasta || ''), pedidos: p.then((x) => x.pedidos || []), tnLeidaEn: p.then((x) => x.leidaEn ?? null), linea: String(req.query.linea || '') }, { compradores: compradoresTn, conCambiosEnvio: veCambioEnvio(perfil) && MARCAS_CAMBIO_ENVIO.includes(marca) })
      // Dónde se va el tiempo (DevTools › Network › Timing): para cazar los picos de 8 s.
      const tp = await p.then((x) => x.tiempos || {}, () => ({}))
      res.setHeader('Server-Timing', [`pedidos;dur=${tPedidos}`, ...Object.entries(tp).map(([k, v]) => `${k};dur=${v}`), ...Object.entries(r.tiempos || {}).map(([k, v]) => `${k};dur=${v}`), `total;dur=${Date.now() - t0}`].join(', '))
      delete r.tiempos
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'venta-una') {
      // Posventa › el panel (Bruno 21-dic): la fila de UNA venta, armada igual que en la lista (`listaDeVentas` con `ids`), sin los pedidos
      // de TN ni el resto del día: el panel esperaba ~7-10 s la lista entera para abrir una ficha (medido 21-dic en producción).
      const marca = String(req.query.marca || ''), id = String(req.query.id || '')
      if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).json({ error: 'Venta inválida' })
      const r = await listaDeVentas({ marca, ids: [id] }, { compradores: compradoresTn, conCambiosEnvio: veCambioEnvio(perfil) && MARCAS_CAMBIO_ENVIO.includes(marca) })
      if (r.tiempos) res.setHeader('Server-Timing', Object.entries(r.tiempos).map(([k, v]) => `${k};dur=${v}`).join(', '))
      delete r.tiempos
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'ventas-anteriores') {
      const r = await ventasAnteriores({ marca: String(req.query.marca || ''), linea: String(req.query.linea || ''), antes: String(req.query.antes || ''), limite: Number(req.query.limite) || 300 })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'ventas-buscar') {
      const r = await buscarEnVentas({ marca: String(req.query.marca || ''), linea: String(req.query.linea || ''), q: String(req.query.q || ''), desde: String(req.query.desde || ''), hasta: String(req.query.hasta || '') })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'pedido-historial') {
      const r = await historialPedidoErp({ marca: String(req.query.marca || ''), id: String(req.query.id || '') })
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'venta-extra') {
      const marca = String(req.query.marca || ''), id = String(req.query.id || '')
      const conEnvio = veCambioEnvio(perfil) && MARCAS_CAMBIO_ENVIO.includes(marca) && /^[0-9a-f-]{36}$/i.test(id)
      const conFalla = veFallaEnvio(perfil) && MARCAS_FALLA_ENVIO.includes(marca) && /^[0-9a-f-]{36}$/i.test(id)
      const conDev = veDevolucion(perfil) && MARCAS_CAMBIO_ENVIO.includes(marca) && /^[0-9a-f-]{36}$/i.test(id)
      const [r, cierre, cambiosEnvio, fallasEnvio, devoluciones, noEncontrado] = await Promise.all([extraDeVenta({ marca, id }), cierreDeLaVenta({ marca, id }), conEnvio ? cambiosEnvioDe({ marca, id }, { conMotor }) : undefined,
        conFalla ? fallasEnvioDe({ marca, id, numeros: esAdmin(perfil) }, { conMotor }) : undefined, conDev ? devolucionesDe({ marca, id, numeros: esAdmin(perfil) }, { conMotor }) : undefined, noEncontradoDe({ marca, id }, { conMotor })])
      if (cierre && !r.status) r.cierre = cierre
      if (cambiosEnvio && !r.status) r.cambiosEnvio = cambiosEnvio
      if (fallasEnvio && !r.status) r.fallasEnvio = fallasEnvio
      if (devoluciones && !r.status) r.devoluciones = devoluciones
      if (noEncontrado && !r.status) r.noEncontrado = noEncontrado
      // El cobro de un cambio de la Caja (para «Editar» y «Cobros»): sólo si la venta es un cambio de la Caja.
      if (!r.status && r.cambioDeCaja) {
        const cc = await cobroCambioParaLaFicha({ marca, id }, { conMotor })
        if (cc) r.cobroCambio = cc
      }
      // Los descuentos de una venta de la Caja (para «Editar», etapa 3, motor sql/129): cómo están, o por qué ⛔ se corrigen.
      if (!r.status && r.ventaDeCaja) {
        const d = await descuentosParaLaFicha({ marca, id }, { conMotor })
        if (d) r.descuentos = d
      }
      return r.status ? res.status(r.status).json({ error: r.error }) : res.status(200).json(r)
    }
    if (req.method === 'GET' && req.query.vista === 'ventas') {
      const r = await buscarVentas({ marca: String(req.query.marca || ''), q: req.query.q, desde: req.query.desde, hasta: req.query.hasta, propias: req.query.propias === '1', conOrden: req.query.orden === '1' })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'GET' && req.query.vista === 'venta-gn-cambio') {
      const marca = String(req.query.marca || '')
      if (!MARCAS.includes(marca)) return res.status(400).json({ error: 'Marca inválida' })
      const { url, key } = cfgDeMarca(marca)
      // 🔑 Sólo las líneas de esta base que ya cortaron (`erp_corte`): las otras todavía cambian en Gestión Nube.
      const r = await conMotor(marca, 'El cambio', async (db) => {
        const lineas = lineasEnErp(await cortesDe(db), marca)
        if (!lineas.length) return { status: 400, error: `Los cambios de ${ETIQUETA_LINEA[marca] || marca} todavía no están disponibles.` }
        return ventaGnDeCambio({ sb: createClient(url, key), db, store: marca, gnVentaId: String(req.query.id || ''), lineas })
      })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'POST' && body.accion === 'ticket-enviar') {
      const r = await enviarTicketErp({ marca: String(body.marca || ''), id: body.id, email: body.email, reenvio: body.reenvio })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (req.method === 'GET' && req.query.vista === 'ticket') {
      const r = await ticketDeVentaErp({ marca: String(req.query.marca || ''), id: req.query.id })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'GET' && req.query.vista === 'cobros-venta') {
      const r = await cobrosDeVentaErp({ marca: String(req.query.marca || ''), id: String(req.query.id || '') })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'GET' && req.query.vista === 'venta') {
      const r = await fichaDeVenta({ marca: String(req.query.marca || ''), id: req.query.id, deCaja: req.query.caja === '1' })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'GET' && req.query.vista === 'padron-caja') {
      const r = await padronDeLaCaja({ cuit: String(req.query.cuit || '') })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (req.method === 'GET' && req.query.vista === 'clientas') {
      const r = await clientasDeLaCaja({ marca: String(req.query.marca || ''), q: req.query.q, linea: req.query.linea ? String(req.query.linea) : '' })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'GET' && req.query.vista === 'saldo') {
      const r = await saldoDeClienta({ marca: String(req.query.marca || ''), doc: req.query.doc, prueba: req.query.prueba !== '0', linea: req.query.linea ? String(req.query.linea) : null })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'GET' && req.query.vista === 'facturas') {
      const r = await facturasDelMes(mes)
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (req.method === 'GET') {
      const m = await leerMes(mes)
      const vista = await vistaDeFacturacion(mes, m.ventas, m.lineaDe, m.datosErp)
      return res.status(200).json({
        mes, ambiente: m.ambiente, errorAmbiente: m.errorAmbiente || null,
        estado: m.periodo?.estado || 'abierto', cerradoPor: m.periodo?.cerrado_por || null, cerradoEn: m.periodo?.cerrado_en || null,
        techoCalculado: m.calculado.total, sinClasificar: m.calculado.sinClasificar, porCuenta: m.calculado.porCuenta,
        ...m.resumen,
        ventas: vista.ventas,
        facturasGN: vista.facturasGN,
        porPedido: POR_PEDIDO,
        // ¿Se puede facturar este mes con la fecha de su último día, como servicios? (`fechaDeCierre`)
        cierre: (() => { const c = fechaDeCierre(mes, diaArgentino(Date.now())); return c.error ? null : { fecha: c.fecha, dias: c.dias } })(),
        puntosDeVenta: m.ambiente ? Object.fromEntries([...MARCAS, 'stunned'].map((x) => { try { return [x, ptoVtaDe(m.ambiente, x, process.env)] } catch { return [x, null] } })) : {},
      })
    }

    if (body.accion === 'cerrar') {
      const m = await leerMes(mes)
      if (m.periodo?.estado === 'cerrado') return res.status(409).json({ error: 'El mes ya está cerrado' })
      const { error } = await m.sb.from('facturacion_mes').upsert({
        mes, estado: 'cerrado', techo: m.calculado.total,
        desglose: { porCuenta: m.calculado.porCuenta, sinClasificar: m.calculado.sinClasificar },
        calculado_en: new Date().toISOString(), cerrado_por: perfil.name || perfil.user || null, cerrado_en: new Date().toISOString(),
      })
      if (error) throw new Error(`facturacion_mes: ${error.message}`)
      return res.status(200).json({ ok: true, techo: m.calculado.total })
    }

    if (body.accion === 'soltar-precio') {
      const r = await soltarPrecioDeLista({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (body.accion === 'cargar-precio' || body.accion === 'cargar-costo') {
      const r = await cargarPrecioCosto({ marca: String(body.marca || ''), body: { ...body, que: body.accion === 'cargar-precio' ? 'precio' : 'costo' }, usuario: perfil.name || perfil.user || null })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (body.accion === 'guardar-proveedor') {
      const r = await altaDeProveedor({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (body.accion === 'nota-credito') {
      const r = await notaDeCredito({ facturaId: body.facturaId, usuario: perfil.name || perfil.user || null, alCierre: body.alCierre === true })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (body.accion === 'nota-debito') {
      const r = await notaDeDebito({ facturaId: body.facturaId, monto: body.monto, usuario: perfil.name || perfil.user || null })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (body.accion === 'editar-venta' || body.accion === 'nota-venta' || body.accion === 'cobrar-venta' || body.accion === 'cobrar-cuenta' || body.accion === 'anular-pago-cuenta' || body.accion === 'corregir-saldo-inicial' || body.accion === 'precio-a-cuenta') {
      // 🔴 El CHEQUE lo cargan sólo los admin (Bruno, 10-nov): «Cobrar» es de quien cobra, pero con cheque pide `configurar`.
      if ((body.accion === 'cobrar-venta' || body.accion === 'cobrar-cuenta') && body.cheque != null && !puedeErp(perfil, String(body.marca || ''), 'configurar', aprobaciones, guardados)) {
        return res.status(403).json({ error: 'Los cheques los cargan sólo los admin.' })
      }
      const fn = { 'editar-venta': editarVentaErp, 'nota-venta': notaDeVentaErp, 'cobrar-venta': cobrarVentaErp, 'cobrar-cuenta': cobrarCuentaErp, 'anular-pago-cuenta': anularPagoCuentaErp, 'corregir-saldo-inicial': corregirSaldoInicialErp, 'precio-a-cuenta': precioACuentaErp }[body.accion]
      const r = await fn({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || 'admin' })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (body.accion === 'cobrar-pedido') {
      const r = await cobrarPedidoErp({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (body.accion === 'cargar-venta') {
      // «Corregir una venta pasada»: además de `nueva-venta`, `venta-pasada` (Bruno 10-nov: la corrige Administración).
      if (body.modo === 'corregir' && !puedeErp(perfil, String(body.marca || ''), 'venta-pasada', aprobaciones, guardados)) {
        return res.status(403).json({ error: 'Cargar una venta pasada es de Administración.' })
      }
      const r = await cargarVentaManual({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null, persona: perfil.user || perfil.name || null }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error, ...(r.codigo ? { codigo: r.codigo } : {}) } : r)
    }
    if (body.accion === 'anular') {
      const r = await cancelarConCaja({ marca: String(body.marca || ''), body, perfil }, (enCaja) => anularVentaPropia({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null, enCaja }))
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    // «Cancelar» con motivo (Bruno 14-dic): la anulación de arriba + el ajuste «Sin stock», la alerta y la devolución pendiente.
    if (body.accion === 'cancelar') {
      if (!MARCAS.includes(String(body.marca || ''))) return res.status(400).json({ error: 'Marca inválida' })
      const r = await cancelarConCaja({ marca: String(body.marca), body, perfil }, (enCaja) => cancelarVentaPropia({ marca: String(body.marca), body, usuario: perfil.name || perfil.user || null }, { conMotor, anular: (x) => anularVentaPropia({ ...x, enCaja }) }))
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (body.accion === 'registrar-devolucion') {
      if (!MARCAS.includes(String(body.marca || ''))) return res.status(400).json({ error: 'Marca inválida' })
      const r = await registrarDevolucionPropia({ marca: String(body.marca), body, usuario: perfil.name || perfil.user || null }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (body.accion === 'corregir-medio') {
      const r = await conAjusteDeCaja({ marca: String(body.marca || ''), ventaId: body.ventaId, perfil }, () => corregirMedioErp({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null, sinPin: puedeErp(perfil, String(body.marca || ''), 'corregir-monto', aprobaciones, guardados) }))
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (body.accion === 'corregir-medio-pago') {
      const r = await conectarPagoErp({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (body.accion === 'corregir-monto') {
      const r = await conAjusteDeCaja({ marca: String(body.marca || ''), ventaId: body.ventaId, perfil }, () => corregirMontoErp({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null }))
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (body.accion === 'corregir-cobro-cambio') {
      const marcaC = String(body.marca || '')
      const r = await conAjusteDeCaja({ marca: marcaC, ventaId: body.ventaId, perfil }, () => corregirCobroCambioErp({ marca: marcaC, body, usuario: perfil.name || perfil.user || null, sinPin: puedeErp(perfil, marcaC, 'corregir-monto', aprobaciones, guardados) }, { conMotor }))
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (body.accion === 'corregir-descuento') {
      const r = await corregirDescuentoErp({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null }, { conMotor })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (body.accion === 'corregir-precio') {
      const r = await corregirPrecioErp({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (body.accion === 'corregir-productos') {
      const r = await corregirProductosErp({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (body.accion === 'resolver-vuelta') {
      const r = await resolverVueltaPropia({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }
    if (body.accion === 'confirmar-vuelta') {
      const r = await confirmarVueltaPropia({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (body.accion === 'cambiar') {
      const r = await cambiarVentaPropia({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (body.accion === 'nota-credito-venta') {
      const r = await notaDeCreditoDeVenta({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (body.accion === 'facturar-cambio') {
      const r = await facturarCambio({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (body.accion === 'refacturar-venta') {
      const r = await refacturarVenta({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null })
      return res.status(r.status || 200).json(r.status ? { error: r.error, ...(r.nc ? { nc: r.nc } : {}) } : r)
    }

    if (body.accion === 'facturar-venta') {
      const r = await facturarVentaPropia({ marca: String(body.marca || ''), body, usuario: perfil.name || perfil.user || null })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    if (body.accion === 'facturar') {
      const r = await facturarVentas({ mes, marca: String(body.marca || ''), linea: String(body.linea || ''), ventaIds: body.ventaIds, usuario: perfil.name || perfil.user || null, alCierre: body.alCierre === true })
      return res.status(r.status || 200).json(r.status ? { error: r.error } : r)
    }

    console.error('[erp] acción desconocida:', body.accion)
    return res.status(400).json({ error: 'Todavía no disponible.' })
  } catch (e) {
    // El texto crudo (de Postgres o de Supabase) puede traer valores de la fila: sólo lo ve el admin.
    console.error('[erp] 500', req.query.vista || body.accion || 'facturacion', e)
    return res.status(500).json({ error: 'No se pudo: volvé a intentar.', ...(esAdmin(perfil) ? { detalle: e.message } : {}) })
  }
}

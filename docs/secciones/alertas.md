# Alertas — ficha de sección

Sección `alertas`, área `alertas` (grupo propio, abajo de Inicio, con contador). **La bandeja de administración**
(Bruno 28-nov y 30-nov-2026): lo que alguien tiene que mirar, **guardado** —no calculado al abrir—, con su historial.
La ven **sólo los admin** (Bruno y Darío): el área ⛔ la hereda ninguna función y `api/_alertas.js` vuelve a pedir `esAdmin`.

## Dónde vive

`components/alertas/Alertas.tsx` · `lib/alertas/core.core.js` (la regla, pura) + `cliente.ts` · `api/_alertas.js` por
`api/datos.js?recurso=alertas` · tabla **`alertas` en la base de BDI** con `store` (`sql/migrate-alertas.sql`, corrida
por Bruno el 30-nov) · el contador del menú en `Sidebar.tsx` · tests `alertas-core` y `alertas-handler`.

## Lo que decidió Bruno (no volver a preguntar)

- 28-nov: **tabla nueva** con `clave` estable por caso ⇒ si el problema vuelve, **se reabre la misma**. Palabras:
  **Abierta / Resuelta / Reabierta** · cómo se cerró **A mano / Se corrigió** · **No avisar** ⇒ queda **Sin aviso**.
  Sin siglas en pantalla.
- 30-nov: «dale si armemos la bandeja de alertas, y eso seria una alerta de administracion. mientras una revision este
  abierta, le aparece una etiqueta de producto no encontrado».

## No encontrado (la 1ª alerta)

- Se abre cuando un armado de la **reposición** (`sentido = llevar`) se **transfiere** con una prenda marcada
  «No encontrada» (`faltantes[vid] = 'no-estaba'`). Una por marca + producto + talle (`no-encontrado:<store>:<vid>`).
  «Para después» y «Rechazada» ⛔ abren.
- 🔑 **⛔ la crea la transferencia**: el armado tiene cuatro caminos de cierre que mueven stock y no se tocan por esto.
  Las alertas salen de **leer los armados transferidos** de las dos bases en cada lectura (la bandeja, el contador y
  la etiqueta), y `alertasDeArmados` es **idempotente**: cada armado cuenta una vez (`datos.armados`).
- 🔴 **Arranca el 1-dic** (`DESDE_NO_ENCONTRADO`): Bruno todavía no dijo si se abren para los de antes (medidos el
  30-nov: 6 siguen fallando). Abrirlos = correr esa fecha para atrás.
- Mientras está **Abierta o Reabierta**, Reposiciones le pone la etiqueta **«No encontrado»** al renglón
  (`vista=no-encontrados`, con el permiso de Reposición de esa marca: ⛔ es la bandeja).
- 🔑 **Se cierra sola con el ajuste de stock** (Bruno 30-nov): un ajuste **aplicado** de esa prenda en el Depósito, posterior a la última vez que no se encontró ⇒ «Resuelta · Se corrigió», con el N° de ajuste. ⛔ cierran canje ni consumible. Si al contar el libro coincide (no hay ajuste), se cierra **a mano** («Resuelta»). Lo hace `cierresPorAjuste` en cada lectura.
- 🆕 **17-dic: también la cierra el ajuste que la dejó en 0 en ese lugar, aunque sea anterior** (se ajustó con la preparación todavía abierta: AMBAR, DOJA 38 y AIXA quedaron abiertas para siempre). 🔴 Tiene que haber un **ajuste** (Bruno: «si el no encontrado viene de pedido, pide ajuste de stock»): un 0 que dejó un pedido, una venta o una transferencia ⛔ la cierra.

### La tarea en la Agenda (12-dic, Bruno)

«Los productos no encontrados tienen que generar una tarea en agenda de administracion para verificar si realmente no esta
el producto en stock, y si es asi, generar el ajuste del stock» (Tablero 2271 › CODIGO 997). Cada alerta viva tiene UNA
tarea en `agenda_items` (rol `administracion`, todas las marcas, arrastra), «Verificar stock: PRODUCTO · TALLE · Línea».
Es una **conciliación** en cada `sincronizar` (`lib/alertas/agenda-no-encontrado.core.js`, `datos.noEncontrado =
{ clave, desde }`): crea la que falta y **apaga** la de una alerta cerrada (ajuste en el Depósito o encontrada en una
preparación posterior). Si se reabre, nace otra. 🔴 **17-dic (Tablero 1134): ⛔ se tilda, se cierra CONTANDO** (abajo).
⛔ Una tarea apagada o tildada ⛔ se vuelve a crear para la misma vez.

🆕 **17-dic, se cierra contando** (Bruno: «dale si perfecto»; el 17-dic había 7 tildadas en 3 segundos sin contar). El renglón
no tiene círculo: pide cuántos hay en cada ubicación (`components/agenda/ContarStock.tsx`). **Coincide** ⇒ la alerta queda
Resuelta con quién contó y cuánto. **No coincide** ⇒ muestra Stock / Contado / Diferencia y «Ajustar stock» hace el ajuste
(motivo «conteo», `ref` `conteo:verificar:…`: un Admin lo puede eliminar) y cierra. `api/_verificar-stock.js` por el POST
`contar-stock` de la Agenda; la regla, `lib/alertas/verificar-stock.core.js`.
- ⛔ El stock del sistema viaja antes de contar (se copiaría). Si cambió entre que se mostró y se confirmó, se vuelve a mostrar.
- 🔑 La tarea ES el permiso: Administración ⛔ tiene `ajustar`, pero ajusta ESE producto en ESA ubicación.
- Con la aprobación de conteos prendida, el ajuste queda pendiente y la alerta sigue abierta.
- Los tildes puestos sin contar ⛔ valen mientras la tarea sigue activa (`tildesQueValen`); ⛔ se eliminan.

🆕 **13-dic: también la abre la Sesión de fotos** al cerrar la preparación de un lado con productos sin escanear
(`alertasDeSolicitudes`, leyendo `solicitudes.datos.noEncontrado`). `datos.lado`: lo del **Depósito** comparte la clave de
Reposición; lo del **Local** es `…:local`, ⛔ pone la etiqueta de Reposición y lo cierra un ajuste **en el Local**
(`depositoDeAlerta`). La tarea dice el lado: «Verificar stock: PRODUCTO · TALLE · Línea · Local».

## Pedido cancelado (11-dic, Bruno)

Un pedido de Tienda Nube cancelado DESPUÉS de empaquetarse que sigue con algo en el paquete hace **más de 1 día** (Bruno eligió 1).
Sale de la misma lista que ERP › Stock › «Pedidos cancelados» (motor `pedidosCanceladosEnPaquete`, leída por la conexión del motor
de cada base al abrir la bandeja y en el reloj de las 16 h; ⛔ en el contador del menú). Una por pedido
(`pedido-cancelado:<tienda>:<tn_id>`); **se cierra sola** («Se corrigió») cuando ya ⛔ está en la lista. Núcleo
`lib/alertas/pedidos-cancelados.core.js`. Se resuelve en el ERP (Desempaquetar / No encontrado), ⛔ en la bandeja.

## Cambio a recibir (18-dic, Bruno)

El producto de un cambio con envío que ⛔ volvió a los **20 días** (`DIAS_VUELTA`, del motor; desde `vuelta_desde`). Una por cambio
(`cambio-a-recibir:<store>:<id>`); se cierra sola cuando se recibió, se marcó «No volvió» o se canceló. ⛔ cierra el cambio: eso es de
Administración, en la ficha de la venta. Misma mecánica que «Venta a recibir» (`conciliar`, `lib/erp/a-recibir.core.js`).

## Venta sin registrar (22-dic, pedido de Darío del 21-dic)

La venta **paga de Mercado Libre que ⛔ entró** a Areben Gestión (el SKU ⛔ existe, el total ⛔ cierra): el stock ⛔ bajó. La lista sale del
motor (`ventasMLSinEntrar`, base de BDI). Bruno 22-dic: el aviso va «a los dos» ⇒ la bandeja y el mail de las 16 h, y una **tarea en la
Agenda de Administración** (`datos.ventaSinRegistrar`; se tilda, ⛔ se cuenta stock). Una por venta (`venta-ml-sin-registrar:bdi:<pack>`).
**Se cierra sola** cuando la venta entra (el motor vuelve a probar 14 días) y apaga su tarea; la cerrada **a mano** ⛔ se reabre.
Se mira en cada `sincronizar`. Núcleo `lib/alertas/venta-ml.core.js`.

## Un producto cancelado de un carrito de Mercado Libre (22-dic, Darío; Bruno: «dale si»)

El motor lo saca de la venta solo (mismo número). ⛔ Es una alerta propia:
- **Stock**: si ya salió o está empaquetado, espera en Stock › Pedidos cancelados › A recibir (`sacadosARecibir`, `api/_erp-stock.js`; se resuelve
  por `correccionId`). A los 7 días entra en «Venta a recibir», como las anuladas.
- **Plata**: queda «Pendiente de devolución» en la venta y nace una tarea en la Agenda de Administración (`tareasDePlataML`) para mirarla en
  Mercado Libre. La cierra «Registrar devolución» en la ficha.

## Oculto con stock y Publicado sin stock (9-dic, la 1ª tanda de Bruno del 28-nov)

- Salen de la **copia de la tienda en la base del ERP de cada marca** (`tn_producto`, `tn_variante`, que el motor relee cada
  pocos minutos), ⛔ de Tiendanube en vivo: así las puede leer el reloj, que no tiene usuario. Regla pura en
  `lib/alertas/catalogo.core.js` (`SQL_CATALOGO` + `alertasDeCatalogo`). Stock = el DE LA TIENDA (como «Mostrar con stock» y
  «Ocultar agotados»); una variante sin límite saca al producto.
- Una por producto: `<tipo>:<tienda>:<tn_id>`. Stunned va con `store = zattia` y `linea = stunned`.
- **Se cierran solas** («Resuelta · Se corrigió») cuando la tienda ya no lo muestra así, y **se reabren** si vuelve. 🔴 Sólo
  en una tienda leída bien y con copia fresca (fila `_leida`, `tn_catalogo_lectura` < 6 h): una base que no contesta ⛔ cierra.
- ⛔ avisan: `tn_ignorados` y las partes sueltas de bikini (`BKB-` / `BKC-`). Las **fundas de BF de BDI** (Bruno 28-nov:
  Sin aviso) ⛔ tienen lista guardada ⇒ la PRIMERA lectura de BDI deja las fundas (`F-`) ocultas con stock en **Sin aviso**.
- Se leen **al abrir la bandeja** y en el **reloj de las 16 h** (⛔ en el contador del menú, que se pide en cada página).
- ⛔ **Stock distinto** no entró: el ERP le manda el stock a la tienda solo, cada pocos minutos (9-dic: Zattia 2.638 de 2.672
  variantes iguales; el resto son 34 sin vínculo) ⇒ casi nunca tendría casos. Qué se mide en su lugar: con Bruno.

🔴 29-dic: la tabla guarda también filas `tipo = 'pedido-no-encontrado'` (las marcas de «Producto no encontrado» de la ficha de la venta, ver
`docs/secciones/erp.md`): ⛔ son alertas; nacen `sin_aviso` y la bandeja las saltea (`TIPO_MARCAS`). Un ajuste con `ref` `no-encontrado:…` es automático (nadie contó): ⛔ cierra
«No encontrado» ni «Alerta de stock».

## El mail de las 16 h

`GET ?recurso=alertas&tarea=mail` (reloj de Vercel `0 19 * * *`, `CRON_SECRET`; `&simulacro=1` lo arma sin mandar).
Relee el catálogo y manda por Mailer (SES) a `MAIL_ALERTAS_A` (por defecto Bruno y Darío): lo nuevo de las últimas 24 h y
cuántas siguen abiertas por tipo y marca. **Sale también sin novedades** (Bruno 28-nov). Armado: `lib/alertas/mail.core.js`.

## Pendiente

- Stock distinto (ver arriba) y lo que Bruno no termine de ver bien del boceto (`~/Documents/alertas-monitor/`).
- ✅ 1-dic: «Enviar a contar · BDI/Zattia (n)» arriba de las abiertas: arma un conteo enviado con esos productos (ver
  `docs/secciones/conteo-deposito.md`, «Conteos enviados»). Si al contar no hay diferencia, ⛔ hay ajuste: se cierra a mano.

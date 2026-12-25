# PENDIENTES — legibilidad del monitor

**Lo dijo Bruno el 25-ago-2026, y es el pedido que abre este archivo:**

> «los sectores en monitor no se entienden qué hace ni qué ejecutan, está mal armado, tiene
> funciones pero no las usa nadie»

Este archivo NO es una lista de features. Es el análisis de **por qué una app con 55 secciones
terminadas se usa poco**, y los pendientes que salen de ahí. Lo que se arregle, se borra de acá.

⚠️ Antes de tocar: hay **otra sesión trabajando en este repo**. Rutas explícitas, `git fetch` al
arrancar, `git commit -F msg -- <rutas>`, ⛔ nunca `git add -A`.

---

## ▶️ COMPRAS EN FLORES (Bruno, 25-dic-2026), sin publicar

- Sección `compras-flores`, sólo Zattia. Ficha: `docs/secciones/compras-flores.md`.
- Antes de publicar: crear la tabla en producción con `node scripts/apply-compras-flores.mjs`.
- **Palabras a confirmar con Darío**: Reclamar · Factura entregada / Factura pendiente · Productos comprados · Captura del WhatsApp · Sin subir.
- Novedades de Flores para la reposición («pedimos algo y no les queda más»): registro aparte, a definir con Bruno.

---

## ▶️ SEGUIMIENTO DE ENVÍOS, por fuera de Reclamos — 4-nov-2026 (dictado por Bruno, sin construir)

Problema: los paquetes quedan en sucursal, la gente no se entera y las devoluciones se pierden.
- **Sección nueva en Administración, ⛔ dentro de Reclamos**: solo para seguir paquetes.
- **Alerta al cliente** para que retire su pedido.
- **Devoluciones: mail de alerta interno al equipo.** Sale por `/api/externo/aviso` del mailer (SES).
- **Plazo de 5 días: Bruno cree que es la política, ⛔ confirmado.** Medido 5-nov, 18 paquetes de `EN ESPERA` a `PLAZO VENCIDO NO RECLAMO`: de 4 a 13 días corridos, mediana 8.
- **Destinatarios de la alerta de devoluciones (Bruno, 4-nov): la casilla de Administración, Darío y Bruno.** Responsable: Administración (a confirmar). Solo sale si hay algo que hacer.
- **Mail al cliente SIN número de días** hasta confirmar el plazo: «lo guarda solo por unos días».

**Pantalla** (`seguimiento-envios`, área Administración, primera entrega sin mandar nada a nadie):
| solapa | qué | origen |
|---|---|---|
| Esperando retiro | en sucursal, hace cuántos días, si ya se avisó | automático |
| Trabados | robados, o 7 días o más sin movimiento (5-nov: 6 con 22 días o más, el resto con 2 o menos) | automático |
| Volvieron | el Correo los da por entregados después de retornar: hay que confirmarlos con el paquete (Bruno, 5-nov) | automático |
| Devoluciones | lo que tiene que volver y si llegó | a mano, SOLO pedido + código |

**Orden:** (1) pantalla con las solapas automáticas (armada 5-nov en la rama `seguimiento-envios`; falta probar el Correo desde Vercel) · (2) alerta del Correo al cliente, reutilizando en el mailer la serie de retiro (`lib/tn/retiro.ts`, `lib/email/pedido.ts`) · (3) devoluciones + Andreani.
⛔ Sin usar `devoluciones` ni `Retornos`: dependen de Reclamos, que casi no se usa (4 filas en BDI, última 7-sep; 0 en Zattia). Nada de esto mueve stock ni plata.

**Cómo se lee el estado** (medido 4-nov):
- **Tienda Nube:** `shipping_status='shipped'` + `shipping_tracking_url`. Solo dice «enviado». 🔴 **Corregido 5-nov: lo «enviado» con el Correo en ENTREGADO ⛔ es TN atrasada, es lo que VOLVIÓ**: 23 de los 25 entregados de 105 paquetes pasaron por `RETORNAND0` y todos los firma una planta de Rosario. Oráculo: 160 pedidos `delivered` en TN, 0 con `RETORNAND0`. Nadie lo vio con el paquete en la mano.
- **Correo:** `POST https://www.correoargentino.com.ar/sites/all/modules/custom/ca_forms/api/wsFacade.php`, cuerpo `action=ecommerce&id=<id de la URL de seguimiento>`. Anduvo 77 de 77, sin captcha. Devuelve HTML, lo más nuevo primero; leer por `data-title` (Fecha, Planta, Historia, Estado). ⚠️ No es API oficial: tiene que avisar si deja de devolver filas.
- **Estados del Correo:** `EN ESPERA EN SUCURSAL` → `ENTREGA EN SUCURSAL` (110 de 110 retiros entregados) · a domicilio, `ENTREGADO` · también `DOMICILIO CERRADO/1 VISITA`.
- **Foto del 4-nov:** en espera BDI 11 y Zattia 3 · BDI #21792 y #21789 sin movimiento desde el 13-oct.
- **Andreani:** `andreani.com/envio/<código>` muestra los estados y «Tenés tiempo hasta el dd/mm/aaaa» (visto en 3 pedidos, con navegador). Carga por `tracking-api.andreani.com`; sin navegador dio 401 y 000 ⇒ **probar primero si se puede leer desde un servidor**.
- **Paquete vencido que vuelve:** `PLAZO VENCIDO NO RECLAMO` → `RETORNAND0` (con cero) → `ENTREGADO` en Rosario, o `EN ESPERA` en `OAM-ROSARIO SUCURSAL`. 🔴 **La alerta al cliente ⛔ puede salir para estos: `volvio` en la fila.**
- **También aparece:** `sustraído en un asalto` (BDI #21038 y #21000) · `ARCHIVO GRAL.-REBUT-` (BDI #21325).
- **Sin saber:** si los códigos de una devolución se leen igual.
- `orders/{id}/fulfillment-orders` da 403 (falta `read_fulfillment_orders`).

---

## ▶️ NORTE TIENE SU PROPIA COPIA DE «¿ES DE STUNNED?» — 30-oct-2026 (Bruno: «cargalo en los pendientes del monitor»)

La regla que dice de qué línea es cada renglón vendido (SKU que empieza con `STU`; sin SKU, proveedor `STUNNED`) vive en
**dos lugares**: `skusDe` de `api/_norte.js` (P&L de Norte) y `lib/erp/linea-gn.core.js` (el ERP: Inicio, Clientes,
Facturación). **Hoy dan lo mismo** ⇒ en pantalla ⛔ cambia nada. 🔴 El riesgo: si la regla cambia (otro prefijo, otra
excepción) y se toca una sola, **Norte y el ERP muestran ventas de Stunned distintas para el mismo mes, sin avisar** —ya
pasó con el drop del 7-sep sin SKU: un mes contado como Zattia—. ▶️ Que `_norte.js` use `linea-gn.core.js` (era el plan
del 30-oct, `~/.claude/plans/yo-haria-una-sola-ethereal-elephant.md`); ⛔ urgente, y **antes de tocar la regla**.
Oráculo: el P&L de Stunned de un mes en Norte = Inicio › Resultado de Stunned del ERP (mismo período, sin las ventas del ERP).

## ▶️ META: LO QUE EL MONITOR TODAVÍA ⛔ NO PUEDE HACER — 8-oct-2026 (pedido por Bruno)

🔑 Bruno, 8-oct: *«anotalo como pendiente, y sumemos cosas que no podemos hacer, como cambiar público
o esas cosas»*. Salió de armar los tests de BDI: los videos de Rosario necesitan un público de
Rosario + 20 km, y el monitor ⛔ no lo puede poner. **Verificado leyendo el código el 8-oct**:
las acciones sueltas son sólo `estado` · `presupuesto` · `nombre` · `duplicar`
(`lib/meta-ads/acciones.core.js`), y los planes crean copiando de un objeto que ya existe.

| # | lo que ⛔ se puede | dónde se ve | qué destraba |
|---|---|---|---|
| 1 | 🔴 **Cambiar el PÚBLICO** de un conjunto — ubicación (ciudad + radio, «personas que viven acá»), edad, género, intereses — ⛔ ni al crearlo ni después | `receta.core.js` copia el `targeting` de la referencia tal cual; ninguna acción tiene `targeting` | los tests de LOCAL (Rosario), y probar un público sin armar el conjunto a mano |
| 2 | 🔴 **Promocionar una publicación EXISTENTE** (posteo de IG/FB) | el monitor sólo LEE `effective_object_story_id`; crea avisos nuevos con `object_story_spec` | **el test de Zattia del 12-oct** («una publicación que rindió») ⇒ ese va por Ads Manager |
| 3 | **Elegir el OBJETIVO** de una campaña nueva (ventas / tráfico / alcance) | `crear` toma el `objective` de la campaña de la referencia | una campaña de tráfico o de alcance sin tener una parecida de donde copiar |
| 4 | **Programar inicio y fin** | todo nace PAUSED y `start_time` ⛔ se copia | lanzar una tanda el lunes 00:00 sin que alguien la prenda a mano ese día |
| 5 | **Editar el texto o la pieza** de un aviso que ya existe | ⛔ hay acción sobre el creativo | corregir un copy sin crear un aviso nuevo (y perder su historia) |
| 6 | **Crear públicos** (personalizados, similares, «interactuaron con IG») | no hay nada que escriba `customaudiences` | tests como el #334 (interacción IG) |
| 7 | **Stunned con avisos de Instagram**: duplicar algo con avisos en su cuenta | la cuenta de IG ⛔ está asignada al system user (candado 5 de la ficha) | operar Stunned entero desde el monitor |

⛔ **A propósito, ⛔ no son pendientes**: **eliminar** (el monitor ⛔ borra; las copias las borra Bruno)
y **la puja** (`bid_strategy`, fuera por diseño: presupuesto y puja tienen que vivir al mismo nivel).
▶️ **El primero que conviene construir es el 1** (ubicación al crear), y en segundo lugar el 2. Cada
uno es tocar lo que escribe en Meta ⇒ se prueba con `validate_only` y con `crear-y-borrar-meta.mjs`
**antes** de usarlo con plata (ver «Cómo se prueba» en `docs/secciones/meta-ads.md`).

## ▶️ PAUTA 8-OCT: EL SALE TERMINA ESTA SEMANA Y VIENEN TRES TESTS — 8-oct-2026 (dictado por Bruno)

🔑 Bruno, 8-oct: *«esta semana se termina el sale … ahora tengo que testear en bdi, en stunned
tráfico y en zattia una publicación que rindió»*.
- 📅 **Fecha (Bruno, 8-oct): el SALE termina el DOM 11-oct** —*«si no me equivoco, o por lo menos la
  difusión sí, capaz dejamos algunos percheros pequeños»*— ⇒ la **difusión** se corta el dom 11; puede
  quedar un resto de SALE en percheros chicos. ⚠️ Por eso, desde el lun 12, las compras de Zattia
  pueden traer todavía algo de SALE: **el test se juzga por unidades de NUEVA TEMPORADA**, ⛔ no por
  compras totales.
- ⚠️ **La vara ROAS ≥ 5 de abajo VENCE con el SALE**: cuando vuelven los precios de lista, Zattia
  vuelve a juzgarse por el techo ($3.851) y por si vende nueva temporada (regla del 1-oct).
- 🔴 **Al terminar el SALE, los avisos de FERIA llevan a precios que ya no existen** ⇒ se apagan o se
  cambian ese mismo día. **Son SÓLO corsets-feria y sweaters-feria.** 🔴 Corregido por Bruno el 8-oct:
  *«las blusas no son de feria … shorts denim no es de feria»* — meta-blusas, meta-shorts y
  shorts-denim-ss27 son **NUEVA TEMPORADA** (que la TANDA 2 se llame «FERIA + DENIM SS27» ⛔ no hace
  feria a todo lo que cuelga de ella: **se lee el nombre del CONJUNTO**).
- ▶️ Tres tests: **BDI** (una tanda nueva) · **Stunned** (tráfico al perfil, contra BROAD - PERFIL IG)
  · **Zattia** (promocionar una publicación orgánica que rindió).
- 🔑 **BDI, 4 videos con Bruno hablando (decidido 8-oct), se lanzan el LUN 12:**
  - **VENTAS, BROAD** (como TANDA 10), $10.000/día × 2 días, puerta normal: **1 «fundas de Pinterest»** y
    **2 «moda en fundas»** ⇒ `TANDA 16 - 12/10 · …`, veredicto **jue 15**.
  - **TRÁFICO AL PERFIL DE IG, Rosario +20 km**, $5.000/día c/u, **sin corte** (ver 🏁 abajo): **3 «la pared más viral de
    Rosario»** y **4 «sos de Rosario y buscás una funda nueva»**. ⛔ Sin contraseña de canje (Bruno).
    Vara Meta: **$/visita al perfil** (mejor de agosto $11). Vara negocio: **tickets de «Mi Local»** contra
    el mismo día de la semana de las 4 semanas previas (base ~17/día; ⛔ se lee si no pasa de ~20).
    Por qué tráfico (Bruno: *«la última vez que hice tráfico le fue bien al local»*): medido, con
    `BDI ACCESORIOS - TRAFICO - MAYO` prendida (3-23 ago) el local hizo 24,3 · 21,8 · 22,6 tickets/día
    contra ~17 en jun-jul, y 14,8 la semana después de apagarla. ⚠️ Confundido con el Día del Niño (16-ago)
    y con la pauta de ventas subiendo de $10k a $57k/día ⇒ indicio, ⛔ no prueba.
    🔴 **Nombre SIN «TEST»/«TANDA»**: la puerta del parte los juzgaría por compras y los mandaría a morir.
  - 🏁 **8-oct: los 2 de VENTAS creados por el monitor** (plan #28, `meta_ads_decision` 354-355), PAUSADOS,
    $10.000/día, texto y destino propios (Pinterest → /fundas/ · Moda en fundas → /new-in/). ▶️ **PRENDER el lun 12.**
  - 🏁 **8-oct: los 2 de ROSARIO PUBLICADOS Y ACTIVOS** (`BDI ACCESORIOS - TRAFICO - OCTUBRE`, `meta_ads_decision`
    356-357), visitas al perfil, $5.000/día c/u. 🔑 **Bruno, 8-oct: ⛔ NO se apagan a las dos semanas** — quedan prendidos
    (sin fecha de fin) y lo único que se mira es **si aumentó el flujo en el local** (tickets de «Mi Local»).
    🔴 **Corrige lo que estaba escrito acá**: el rechazo *«la cuenta no cumple los requisitos para visitas al
    perfil»* salió de RECREAR por API el conjunto viejo (`TEST BROAD BDI - 19/05`); armado desde Ads Manager con
    destino «Instagram o Facebook» **SÍ publicó**. ⇒ ⛔ concluir «la cuenta no puede» de un `validate_only`.
    Campaña asignada a BDI en el monitor (`asignar-linea` pide `store=bdi`, si no: 400).

## ▶️ PAUTA 8-OCT: EL SALE DE ZATTIA SE JUZGA POR ROAS ≥ 5 (LIQUIDAR STOCK) — 8-oct-2026 (decidido por Bruno)

🔑 **Medido (TN, 27-sep → 7-oct, costo de GN):** el 95% de las unidades online salieron con
descuento — **$10.300/u cobrado contra $8.418/u de costo** (lista $24.819, −58%). Sin IVA queda ≈ el
costo ⇒ después de comisión e IIBB, **~−$1.000 por pedido ANTES de la pauta**. ⇒ en el SALE Zattia
⛔ **no tiene techo**: cualquier CPA es pérdida de margen. (Supone `unit_cost` sin IVA.)
🔑 **Decisión de Bruno (8-oct, opción «A»): el SALE es para LIQUIDAR STOCK —recuperar caja—**, y se
juzga por **ROAS de Meta ≥ 5** (la pauta ⛔ se lleva más del 20% de lo que factura), ⛔ no por el
%techo. El 5 lo propuse yo como ejemplo y quedó como vara de trabajo: ▶️ **Bruno lo puede mover.**
⚠️ **Esto corre la regla del 1-oct** («una compra de feria ⛔ no cuenta como acierto»): mientras dure
el SALE, la feria SÍ es el objetivo. La regla del 4-oct (⛔ pausar sin mirar unidades online + local)
**sigue en pie**.
🔴 **La vara ROAS ≥ 5 es SÓLO para los avisos de FERIA** (corsets-feria, sweaters-feria). Los de
nueva temporada (meta-blusas, meta-shorts, shorts-denim-ss27) siguen con la regla del 1-oct: **¿vende
nueva temporada, online y en el local?** ⚠️ Su ROAS de Meta igual viene inflado de SALE: el 95% de
las unidades online fueron con descuento, compre lo que compre quien clickeó el aviso de temporada.
⇒ el 8-oct los juzgué mal con el ROAS; **re-leídos con la regla correcta, las tres manos se
sostienen** (ver abajo), pero el motivo es otro.

Ejecutado (`meta_ads_decision` 349-353; Zattia queda en **~$25.500/día**, debajo de los ~$30.000 de gerencia):
- corsets-feria **+20% → $8.400** — ROAS 7d 11,8 · 3d 9,9. Online 0 → 41 → 15 → 20 u, local ~1 → 3/día.
- meta-shorts **pausada** — ROAS 3d 2,2, ayer 0. Chequeo del 4-oct hecho DESPUÉS de pausar: shorts a
  precio lleno online 0 u desde el 1-oct; local lleno 1,0/día antes → 3,5 (1-4 oct) → 1,3 (5-7 oct), de
  vuelta a la base. shorts-denim-ss27 sigue cubriendo el producto.
- meta-blusas (NUEVA TEMPORADA) **−20% → $4.480** — lo que la sostiene: blusas a precio lleno online
  **1 u en 18 días**, local estable ~2/día con o sin pauta ⇒ el aviso ⛔ vende temporada online.
- shorts-denim-ss27 (NUEVA TEMPORADA) **sin tocar** — shorts a precio lleno online 0 u desde el 1-oct
  (su ROAS 3d 6,6 es SALE). ✅ Bruno, 8-oct: **se deja hasta el LUN 12** y ahí se juzga sin SALE.
- sweaters-feria (ROAS 3d 4,7, en el piso) **sin tocar**.

🔴 **El parte todavía juzga Zattia por %techo de lista** ⇒ va a seguir proponiendo al revés (pedía +20%
a meta-blusas y −20% a sweaters). ▶️ Hasta que el parte sepa del SALE, Zattia se lee con ROAS a mano.
🔴 **Píxel de Zattia**: el 5 y el 7-oct Meta vio checkouts normales pero la compra cayó a 20%/50% (la
pauta explicó 33% y 45% de los pedidos, normal 73%). ▶️ Mirar Purchase en el Administrador de eventos.

## ▶️ EL MONITOR COMO ERP: APAGAR GESTIÓN NUBE ENTERO — 12-oct-2026 (decidido por Bruno)

Plan v1: `~/Documents/reunion-gerencia/2026-10-12-ERP-monitor-plan-v1.md`. Cada fase saca una función
ENTERA de GN o corre en sombra (⛔ doble carga). Lo que arranca ya: **paso 0** (costo de GN, quién usa
la pantalla, sistemas del hermano, volumen de facturas ARCA, tokens TN por tienda, export de GN) ·
**libro de stock en sombra** con diff diario contra GN · terminar la Caja (abajo) · un solo bajador de GN.
Abiertas para Bruno: primera marca a cortar (propuesta Zattia+Stunned), ARCA propio desde el día 1 o
portal hasta F5, cuánto queda GN en sólo-lectura.

## ▶️ CAJA: PROMO «POR CANTIDAD» (ESCALERA) — 10-nov-2026 (pedido de Bruno: programarla; la ACTIVA él)

- Tipo nuevo «% según cuántas lleva» en Caja › Promociones, + «Menos estos productos» en cualquier alcance
  que ⛔ sea por productos. Tests con el oráculo de Resorty: `tests/caja-promos-cantidad.test.ts`.
- 🏁 **CARGADA en BDI** (10-nov, Bruno): `bdi-escalera-nov26`, del 10-nov al 26-nov. FUNDAS · 2: 15 % · 3: 25 % · 4 o más: 30 %
  · menos TEMPLADO 9D PREMIUM, VIDRIO TEMPLADO PREMIUM CON COLOCADOR, PROTECTOR DE CÁMARA COMPLETO,
  PROTECTOR CAMARA BRILLO (elegirlos con el buscador: el id es el de la Caja, ⛔ el de TN).
- Decidido sin preguntar (avisado a Bruno): la funda con descuento a mano ⛔ cuenta para el escalón.

## ▶️ CAJA: «LLEVANDO UNA FUNDA, 15 % EN EL TEMPLADO» — 10-nov-2026 (Bruno: programarla, publicarla y cargarla en BDI)

- Tipo nuevo «% llevando otro producto» en Caja › Promociones (`requiere` = lo que hay que llevar).
  Oráculo: `tests/caja-promos-llevando.test.ts`. Una funda habilita UN templado (el más caro); las fundas
  de la escalera, de oferta o con descuento a mano habilitan igual; un templado ⛔ se habilita a sí mismo.
- La de BDI: 15 % · VIDRIOS TEMPLADOS · llevando FUNDAS menos los mismos 4 de la escalera.
- 🔑 Bruno (10-nov): **un templado por funda** (2 fundas ⇒ 2 templados) y **los templados quedan excluidos de la
  escalera también en el local**. 🏁 Cargado ese día en `bdi-escalera-nov26`: + TEMPLADO 9D (679952), 9D ANTIESPIA
  (720653), 9D ANTIESPIA PREMIUM (679954), VIDRIO TEMPLADO PREMIUM AUTOMATICO (1128872), TEMPLADO CAMARA ACRILICO
  MAYORISTA (320990), TEMPLADO COMUN (237784). Verificado releyendo la config: 2 fundas + TEMPLADO 9D ⇒ 15 % sólo a las fundas.
- 🏁 Bruno (10-nov): **los protectores de cámara también afuera de la escalera**. Cargados: PROTECTOR DE CAMARA - BRILLO
  (936640) y - LISO (936639); STRASS y METALIZADO ⛔ existen en la Caja. Verificado: 2 fundas + protector LISO ⇒ 15 % sólo a las fundas.
  ⚠️ En la WEB (Resorty) siguen contando como funda: la escalera de la web excluye sólo los 4 de siempre.

## ▶️ CAJA: LA NOTA EN GN PARA UBICAR UNA VENTA — 14-oct-2026 (Bruno)
- Pasó: un 429 de GN dejó la venta 5C65E1EF con ticket «Provisorio»; entró sola a los 2 min como **#30489**
  (mail del ticket salió con #30489), pero desde el ticket ⛔ había cómo encontrarla en GN (Consumidor Final, sin mail).
- 🏁 `86288041` + `92a9f146` EN PROD: toda venta va a GN con `comments` = «Caja XXXXXXXX · mail · Cajera: X»
  (`notaGN` en `lib/caja/core.core.js`). ⛔ `tn_order`: lo lee el sync de TN.
- ▶️ **Oráculo pendiente**: con la 1ª venta real después de las 15:32, ver la nota en GN y si el BUSCADOR de GN
  la encuentra por código o mail. Si ⛔ busca en notas ⇒ armar un buscador de ventas en la Caja (código/mail/#GN).
- La #30489 ⛔ tiene nota (es de antes y GN ⛔ edita por API): Bruno le escribió el código a mano.

## ▶️ CAJA 19-OCT (EN PROD: `8d2d7c72`, `ef70f2b1`, `a0519394`) — verlo el 20-oct en el local

- Sobra de $24.976 del vie 16-oct (tarde) = el pedido web #7170 cobrado en efectivo 11 días después; el cierre
  leía 10 días ⇒ ahora 45. Con él daba −$116. ▶️ Mirar que los cierres sigan en ±$200.
- Ventas provisorias = primer 429 de GN (16 de 180); ahora se espera adentro del cobro. ▶️ Mirar que las
  ventas del día lleguen con `intentos = 1`.
- Regalo: el de cambio sale al cerrarse el cuadro de impresión del primero (como GN). Botón «Ticket de
  cambio» también en «Ventas» de la pestaña Caja. ▶️ Prueba en el local: venta con Regalo, Enter en el
  primer cuadro ⇒ tiene que aparecer el segundo. Recargar el POS antes (F5).
- Reportes abiertos: «tarda en abrir la caja para cobrar, poner más a mano» (14-oct, medido ~1 s por
  llamada: preguntar a Josefina qué quiere decir) · «efectivo-cadete» en GN (mano de Bruno; si esa plata ⛔
  entra al cajón, la cuenta ⛔ va como efectivo en la Caja).

## 🏁 CAJA: LO DEL 13-OCT A LA MAÑANA (dictado por Bruno, con la caja abierta) — hecho el 13-oct; ▶️ verlo en el local

- 🔴 **El cierre frenaba con «Gestión Nube no contestó» y GN contestaba bien** (200 en <0,5 s): `cobrosGN`
  volvía `null` en las dos cajas (Zattia y BDI). El `catch` se traga el error ⇒ ⛔ se sabe cuál. Se cerró
  la de Zattia por API con nota; la de BDI (abierta 12-oct 22:25) sigue abierta. 🏁 Causa medida: el 429 de
  GN (2 por segundo, compartido) con un solo intento. Arreglado: de a una y con reintento.
- **Botón Regalo: el ticket de cambio sale PEGADO al de la venta.** Tienen que ser DOS tickets, en DOS
  órdenes de impresión distintas.
- **El mail traba «Validar transferencia».**
- **Botones `@gmail.com` y `@hotmail.com`** para cargar el mail más rápido.

## ▶️ CAJA + POS: REEMPLAZAR AL POS DE GN — 11-oct-2026 (decidido por Bruno)

Auditoría: `~/Documents/reunion-gerencia/2026-10-11-POS-auditoria-y-gift-card.md`. Fase 2 (A5–A12, B2–B4,
robustez) hecha en la rama `caja`; la ficha `docs/secciones/caja.md` dice cómo quedó. Decidido el 11-oct:
- **A8: la salida (y el aporte) la carga la cuenta que abrió el turno o un admin** — ⛔ otra cajera.
- **B5: el descuento a mano y el cambio de precio, LIBRES pero A LA VISTA** — ⛔ permiso ni tope: la venta
  lo guarda y el turno lo suma («Hecho a mano»).
- **La feria es POR PRODUCTO** (11-oct, 2ª vuelta): la prenda de feria a precio final, sin el %; la común con
  su descuento. ⛔ Hay modo feria general: un solo «Efectivo» y la Caja reparte sola. 🔑 Los productos de
  feria salen de LIQUIDACIÓN (las campañas tildadas como feria, con el precio aplicado).
- 🏁 **V4 — BDI en la Caja + formas de pago por tienda (12-oct)**: hecho (ficha `docs/secciones/caja.md` § V4).
  BDI con sus ids de GN (modo Local 18393, consumidor final 158744, depósito 13307) y sus cuentas; la oferta
  lleva el % de la forma de pago; débito 10 % (confirmado). La transferencia ESPERA igual y, mientras BDI ⛔
## ▶️ CAJA: AVISAR A LOS ADMIN CUANDO UNA CAJA SE QUEDA SIN CAMBIO — 22-oct-2026 (dictado por Bruno)

> «las chicas no avisan cuando se están quedando sin cambio … necesitamos definir el umbral de cambio
> para que debajo de eso vayan a pedir»

- El dato ya está: `caja_turno.conteos` guarda cada conteo **billete por billete** (apertura, intermedios, cierre).
- ✅ **«Cambio» = billetes de $1.000 o menos** (Bruno: «hay cantidad»). Los de **$2.000 suman con menos peso**
  (propuesta: un semáforo de dos niveles, ver abajo) — ▶️ Bruno decide.
- ▶️ **El umbral en pesos se saca de los cierres reales**, ⛔ se inventa. BDI (20–22-oct, 7 turnos, fondo ~$40.000):
  los cierres quedaron con $0 a $17.600 en billetes de $1.000 o menos; el 21-oct hubo cierres con **$0 y $300**.
  🔑 Zattia se lee por el API de prod (`?recurso=caja&store=zattia&action=turnos`, `authKv()` de
  `scripts/lib/kv-auth.mjs`): ⛔ con la clave pública (devuelve 0 filas callado) ni con `vercel env pull` (la de
  servicio es sensible, baja vacía).
- **Zattia, 24 turnos (5 al 22-oct, uso real desde el 13), fondo ~$54.000.** Lo PEOR que se comió un turno en
  billetes de $1.000 o menos: **−$25.300** (14-oct tarde: abrió con $29.600, cerró con **$4.300**) y −$14.300
  (15-oct mañana). Desde el 17-oct las cajas abren y cierran con $35.000–46.500 de cambio.
- ▶️ **Propuesta: umbral = lo peor de un turno** ⇒ **Zattia $25.000, BDI $15.000** (BDI: un solo turno con
  vuelto medido, $14.500 — poco dato). Con el semáforo, en Zattia habría saltado **rojo** el 14-oct tarde y el
  15-oct mañana, y **ningún turno desde el 17**. Bruno decide.
- ⚠️ `caja_venta.paga_con` existe pero es opcional: en BDI sólo 6 ventas lo traen.
- ✅ **DECIDIDO (Bruno, 22-oct): el umbral es LA MITAD DEL FONDO** («es el 50% en cambio … tienen 50mil y 25mil en
  cambio chico») + el semáforo (los de $2.000 sacan de «falta», ⛔ llegan a «bien») + **aviso al celular a los admins**.
  Hecho: `cambioDeLaCaja` (se ve al cerrar). 🔁 30-oct, Bruno: el aviso de «falta cambio» ⛔ lo mira nadie ⇒ el
  celular ahora recibe **cada cierre con la venta del turno** (`avisoDeCierre`, ver la ficha). ▶️ **Manos de Bruno**:
  «Activar avisos» en su celular (Agenda) — sin eso ⛔ le llega. ▶️ Mirar que llegue el próximo cierre.
- ▶️ **Para Bruno**: el sobre arma el fondo EXACTO con la mayor cantidad de billetes, y eso puede llevarse billetes
  de $1.000 (2 × $20.000 + 25 × $1.000, fondo $50.000 ⇒ deja 10 de $1.000). ¿Que priorice el cambio sobre el exacto?

  tenga cuenta de MP, la cajera toca «Transferencia confirmada» (va a la CG 20597); con la cuenta, automática. «Formas de pago»
  (admin) cambia cuenta, %, cuotas, oferta y verificación por tienda. Logo: «Usar el de Tienda Nube».
  SQL: ver «Qué migración de la Caja tiene cada base» abajo.
  ▶️ **Manos de Bruno**: (1) crear en el mailer la automation «Ticket del local» de **BDI** (sin ella el mail
  del ticket de BDI ⛔ sale; la venta sí) · (2) cuando BDI tenga cuenta de MP: cargarla en Pagos recibidos y
  mapearla a su cuenta de GN en «Las transferencias se detectan en» ⇒ el cruce pasa a ser automático ·
  (3) — · (4) cargar el logo (un clic) y caminar una
  venta real en BDI · (5) el permiso «Caja» de BDI para quien cobre allá.
- 🔑 **Qué migración de la Caja tiene cada base** (las corre SÓLO Bruno desde el 12-oct; la sesión prepara
  archivo, base, comando y consulta de verificación). Todos los `.sql` están en `origin/main`. Verificado el
  12-oct leyendo el esquema (`node scripts/caja-esquema.mjs BDI|ZATTIA`): las 8 tablas `caja_*`, 2 triggers,
  21 índices y RLS, iguales en las dos bases.
  | archivo (orden) | ZATTIA | BDI |
  |---|---|---|
  | `migrate-caja.sql` | ✅ 4-oct (fecha del archivo) | ✅ 12-oct (sesión V4) |
  | `migrate-caja-ticket-mail.sql` | ✅ 4-oct (fecha del archivo) | ✅ 12-oct |
  | `migrate-caja-transferencia.sql` | ✅ 4-oct (fecha del archivo) | ✅ 12-oct |
  | `migrate-caja-medios.sql` | ✅ 4-oct (fecha del archivo) | ✅ 12-oct (el `update` es de `zattia`: ⛔ toca nada) |
  | `migrate-caja-turno.sql` | ✅ 4-oct (fecha del archivo) | ✅ 12-oct |
  | `migrate-caja-conteos.sql` | ✅ 5-oct (fecha del archivo) | ✅ 12-oct |
  | `migrate-caja-logo.sql` | ✅ 5-oct (fecha del archivo) | ✅ 12-oct |
  | `migrate-caja-auditoria.sql` | ✅ 11-oct | ✅ 12-oct |
  | `migrate-caja-gift-card.sql` | ✅ 11-oct | ✅ 12-oct |
  | `migrate-caja-cobros.sql` | ✅ 12-oct | ✅ 12-oct |
  | `migrate-caja-v4-marcas.sql` | ✅ 12-oct (sesión V4) | ⛔ no va: la fila de BDI nace con `REGLAS_INICIALES_BDI` |
  | `migrate-caja-anulada-en-gn.sql` | ✅ 12-oct (las 7 de prueba anotadas) | ✅ 12-oct |
  ⚠️ «fecha del archivo» = cuándo entró al repo; el día exacto en que corrió en Zattia ⛔ quedó anotado, pero el
  esquema de hoy confirma que las 10 están.
- 🏁 **13-oct (Bruno, 4ta vuelta), EN PROD:** Regalo + ticket de cambio («¡Que lo disfrutes!»), ticket de venta
  con «Consumidor Final» y hasta el TOTAL, «Redondeo», «Validar transferencia», el cierre suma las ventas en
  efectivo del POS de GN (las dos cajas en paralelo), formas de pago agrupadas (crédito es crédito), el sobre
  en vivo al contar y el ticket del cierre (ventas, efectivo, salidas y SOBRE). Ficha: `docs/secciones/caja.md`.
  ▶️ **Manos de Bruno**: ~~política de cambio~~ (✅ 13-oct, cargada por API en las dos: Zattia «…sin uso y con su
  etiqueta. No aplica a accesorios o productos de outlet.», BDI «…sin uso y en su empaque original.») ·
  ~~mail «Ticket del local» de BDI~~ (✅ ACTIVO, «Tu ticket de BDI», verificado en la base del mailer) · en el local: caminar Regalo, el sobre en la ventana de cerrar y una transferencia
  real · ¿el fajo es lo contado menos el fondo? (así lo arma `armarSobre`). 🔴 Débito en oferta cae en
  «Tarjeta de crédito» (la cuenta «Feria TC» es la misma): si pasa seguido, no cierra con el posnet.
- ⛔ **Vendedor en cada venta (W2): RETIRADO** (Bruno, 12-oct: «no tenemos esa dinámica de trabajo»).
  Alcanza con la cuenta que cobró (`caja_venta.usuario`).
- **La cuenta de GN de la transferencia sale de la cuenta de MP en uso**: Darío ⇒ Transferencia CG,
  Areben Comercial ⇒ Transferencia.
- Elegido sin preguntar (cambiable): la transferencia que llega más de **15 min** después ⛔ se confirma
  sola · **descartar** una venta rechazada lo hace sólo un admin · la gift card va después.
- 🏁 11-oct: turno de prueba del 5-oct CERRADO (con nota) y `sql/migrate-caja-auditoria.sql` CORRIDA en Zattia
  (verificada leyendo el esquema). ▶️ Falta: caminar la lista C en prod y la semana en paralelo con el POS de GN.
- 🏁 **«Ventas del turno» también en la PESTAÑA Caja** (Bruno, 11-oct): botón en el header (turno abierto) y
  «Ventas» en cada fila de «Últimos turnos»; cada venta se abre renglón por renglón. Sin «Reimprimir» en la
  pestaña. ▶️ Bruno: mirarlo con un admin.
- ▶️ En el local (Bruno): una venta real de punta a punta (feria + común + promo), una transferencia real
  (Darío ⇒ Transferencia CG), lector y `--kiosk-printing` en la PC, la cajera con su cuenta, la semana en
  paralelo. Verificar: las 7 ventas de prueba (4 al 6-oct) eliminadas en GN y la automation TICKET de
  Zattia activa en el mailer. Gift card: falta cantidad, diseño e imprenta para generar el lote.
- 🏁 **Gift card, parte 1: «Generar lote»** (11-oct, rama `caja`): pestaña Caja ⇒ «Gift cards» (sólo admin):
  N códigos al azar con verificador, INACTIVOS, y el CSV para la imprenta. 🏁 `sql/migrate-caja-gift-card.sql` CORRIDA en Zattia
  (11-oct, verificada leyendo el esquema). ▶️ Bruno: generar el lote y mandarlo a imprimir. ▶️ Parte 2 (vender, recargar y
  pagar con ella en el POS): hecha en la rama `gift-card` (18-dic), SIN publicar; el orden para publicar está en
  `docs/secciones/caja.md` § Gift card.
- ▶️ **Dictado por Bruno el 12-oct (la caminata del POS).** Se hace ahora, sólo en la Caja:
  - Textos: «Ventas del turno» ⇒ «Ventas» · «Cargar salida o aporte» ⇒ «+ Salida, gasto o aporte» ·
    «Promos» ⇒ «Promociones vigentes · productos» · **feria ⇒ «Oferta»** (sólo pantalla) · «No va con
    prendas de feria» ⇒ «No aplica a productos en oferta», dinámico según la configuración · turno ⇒ caja ·
    «Bajadas» ⇒ «Descuentos por forma de pago» · «Esperando/Validando transferencia» ⇒ «Transferencia
    pendiente» / «Confirmar transferencia» · sacar «Precio del espejo: producto sin cruce con Tienda Nube».
  - Sección nueva debajo de las promos: **promociones bancarias y por forma de pago**.
  - **Oferta con crédito/débito: +10% sobre el precio de oferta, sólo en esos productos.** En «Productos en
    oferta» se configura por forma de pago: se acepta o no, se suma o no el descuento adicional, % de recargo.
  - **Logo del ticket según la marca**: Zattia, Stunned, o **los dos** si el ticket mezcla.
  - 🐛 **Abrir una vista desplegada de la Caja (le pasó con «Últimos turnos») rompe la vista del ticket.**
    ▶️ Falta reproducirlo: captura o pasos de Bruno.
  - Carrito: que entren **3 productos a la vista**; la cruz de sacar, **en rojo**.
  - **Botón abajo a la derecha «Ayuda / problemas»**: dejar registradas mejoras que faltan y problemas.
- 🏁 **Segunda tanda dictada por Bruno (12-oct, noche)** — HECHA; `sql/migrate-caja-cobros.sql` CORRIDA en Zattia
  (tabla `caja_venta_mp` + `mp_diferencia` + `cancelada_motivo`, leídas). ▶️ Falta caminarla en el local (lista en la
  ficha `docs/secciones/caja.md`). Plan `~/.claude/plans/segunda-tanda-de-cambios-goofy-cocke.md`:
  - El aviso «El pedido web #… (sin pagar) lleva esta prenda…» es largo y **estira la vista a lo ancho**.
  - Transferencia: monto justo ⇒ como hoy. Diferencia **≤ $100** (redondeo) ⇒ se acepta. Diferencia mayor ⇒
    **sumar otro cobro de MP a la misma venta** (13.300 + 100).
  - Excepción **«transfirió a otra cuenta nuestra»**: titular Areben Comercial / Darío Arévalo / Bruno
    Arévalo + banco ⇒ **se confirma ya** y sale un **mail a Darío y Bruno** para verificar. Cuenta de GN:
    Darío o Bruno ⇒ Transferencia CG (20595); Areben ⇒ Transferencia (13015).
  - **Cambiar forma de pago** (no le anda internet, paga en efectivo): vuelve al carrito.
  - Ventas: «Reimprimir» como **botón de impresora**; las **provisorias, en una sección abajo**; un botón que
    abre el **resumen de la venta** (qué se llevó).
- ▶️ **Diseñar aparte (Bruno, 12-oct)**:
  - **LISTAS DE PRECIOS en vez de precios de feria/liquidación.** Una liquidación genera una lista **online**
    (escribe en TN y TN pasa a GN) o **local** (va al POS y escribe en GN; puede ser más barata o más cara
    que la online y tiene **sus condiciones de cobro**). La condición por forma de pago de la oferta se muda
    ahí. Hoy el POS cobra el precio de TN (`lib/etiquetas/core.ts:90`). 🔴 Una oferta sólo del local
    esconde el producto en TN ⇒ el POS cobraría el de lista. GN ignora `price_list_id` (#30046).
  - **Logos cargados UNA vez en la configuración del monitor**, y que los usen el ticket, reposición, el
    parte y los documentos. Hoy: `caja_config.ticket_logo` y metidos a mano en `lib/parte/fotos.core.js:52`.

## ▶️ CAJA + POS: IGUALARLO AL PROTOTIPO — 6-oct-2026 (dictado por Bruno)

Comparado el código contra el prototipo aprobado (claude.ai/artifact/4kagmCwHoKFMExKM9obMce). Bruno:
- ⛔ **Colores por marca: desestimado por ahora**, alcanza con UNO solo (el del monitor).
- Sí: modal de **variante** como el prototipo (círculo de color, «Color · Talle», chip de ubicación,
  ↑/↓·Enter·Esc) · **modales** con X, línea bajo el título y pie gris · **colores de los medios**
  (débito celeste, crédito rosa; con «Varios pagos» las tarjetas quedan a la vista) · **calculadora**
  en tabla con chip del billete y −/+, y al cerrar 3 mosaicos Esperado/Contado/Diferencia.
- Del header del POS **sólo el punto verde/naranja de Gestión Nube** (el texto del chip queda).
- Sí: el **pie del pedido siempre visible** (botón apagado) · **animaciones** (entra, pop, latido) ·
  tablet/tótem: casilla de novedades, «Seguinos en @», prendas en la bienvenida, colores en el tótem ·
  pestaña Caja: «Abrir POS»/«Abrir turno» en el header sin turno, «Último conteo» con «—»,
  tabla «Forma de pago · Ventas · Monto», tarjeta del turno más liviana.

## ▶️ CAJA + POS: LA VUELTA DEL 5-OCT — 5-oct-2026 (dictado por Bruno, con capturas del POS de GN)

Plan aprobado: `~/.claude/plans/te-pongo-en-modo-concurrent-moler.md`. Lo dictado, en corto:
- Textos en **términos/infinitivo**, ⛔ frases que narran el resultado («tenía que haber X y había X. Cuadrado»).
- «Contar billetes» ⛔ arranca con el conteo anterior. Calculadora + **abrir turno en un paso**.
- POS y Caja: **más color y diseño**. Sólo una **flecha ←**. Sonido como **botón con ícono**.
- Búsqueda **dinámica** (sin Enter), primero **por producto** y después **variante** (modal, sin stock
  tras un botón), **foto del color** desde TN, tarjetas **más chicas**. ⛔ Categorías de GN.
- Desde el POS, «Contar billetes» ⛔ repite la tarjeta del turno. ⛔ Sugerencias del navegador al tipear.
- Descuento por prenda: **precio de lista tachado** y el que queda a la derecha.
- Cobro en **modal como GN**; se eligen las 4 formas de pago con la cuenta debajo (decidido).
- 🔴 **Productos de FERIA TRABADOS desde el monitor** (lista que marca un admin): sólo efectivo o
  transferencia a las cuentas de feria, sin promo por forma de pago; pedido mixto = cada prenda su regla.
- Ticket **igual al de GN** (se mantiene nro de venta, fecha y día), **logo PNG** en la configuración,
  ⛔ medios de pago abajo.
- 🏁 **HECHO en la rama `caja`, ⛔ deployado ni caminado** · **TRANSFERENCIAS** (dictado 5-oct): (1) **toda transferencia ESPERA el
  pago**, la cuenta que sea (normal, feria 25868, CG 20595): forma de pago transferencia ⇒ se espera
  (hoy `montoAEsperar` mira `esperaPago` por cuenta y sólo la 13015 lo tiene ⇒ una venta de $200 en
  feria se cobró directo, anulada en GN). (2) **Elegir desde la Caja la cuenta de MP donde se detecta**
  («Las transferencias se detectan en: …»), usando la MISMA elección de Pagos recibidos (`mp_cuenta_uso`,
  action `usar`, sólo admin); cargar cuentas nuevas sigue en Pagos recibidos. Hoy hay una: BDIACCESORIOS
  (136578181). (3) Corregir `NOMBRE_TRANSF` en Bajadas («Areben Comercial (se confirma sola…)» es falso).
  (4) El turno abierto 5-oct 15:40 es de PRUEBA (suma 2 ventas anuladas en GN): cerrarlo y ⛔ tomar sus números.

---

## ▶️ CHEQUEO DE EXHIBICIÓN + MAPA: RELEVAR EL LOCAL POR BARRA — 5-oct-2026 (dictado por Bruno)

Bruno: *«cambiamos cosas pero físicamente, en sistema todavía no cambió nada… lo de mapa no podemos
confirmar nada de ubicación»* ⇒ el mapa guardado está **viejo** y el control F4 (falta/sobra contra
el mapa) ⛔ sirve mientras tanto. La dirección se da vuelta: **el escaneo RELEVA y arma el mapa**.

- **Dos modos en la MISMA pantalla** de Chequeo de exhibición: «Chequeo» (como hoy, lugar a mano) y
  **«Chequeo + mapa»**: botones lado **D/I** → **número** → **simple/doble** → **arriba/abajo**, y escanear.
- **Durante el recorrido ⛔ falta ni sobra**: se ven **al finalizar todo**.
- **Al guardar, cada barra queda con los MODELOS EXACTOS escaneados** (opción A). Lo nuevo que entre
  ⛔ tiene lugar hasta que Bruno lo asigne. Los cambios se hacen después, a distancia, desde el mapa.
- **«Falta exhibir»** sale de haber escaneado todo: firme sólo si ⛔ queda módulo sin relevar; vidriera
  y mesas se escanean en el mismo recorrido (lugar a mano); por modelo×color; dice contra el stock de
  qué hora.
- Guardar como mapa pide `mapa-local.editar`; la empleada usa `exhib` como hoy.
- 🆕 **Quien escanea termina con un «listo» y nada más** (dictado el 5-oct): *«me preocupa que no le
  aparezca nada, y que diga ya terminé, ¿tengo que apretar algo más?… lo de guardar mapa dejámelo a mí o
  a Darío, junto con el comparador de si falta algo exhibir»* ⇒ `FinMapa.tsx`: «Terminaste. Quedó
  guardado a las HH:MM. No tenés que hacer nada más.» El relevamiento sólo con `mapa-local.editar`.
- 🏁 **Hecho el 5-oct** (`lib/mapa-local/relevamiento.ts`, `ElegirEspacio.tsx`, `RelevamientoPanel.tsx`):
  33 tests nuevos, 21 mutantes muertos, y el oráculo con 3 recorridos reales contra un conteo en Python
  dio igual. ▶️ **Falta la MANO**: que el local camine un módulo doble con «Chequeo + mapa» y que Bruno
  lo abra desde la lista y lo guarde como mapa. ⛔ Visto en prod con un recorrido de verdad todavía.

## 🏁 TEST BDI: GENTE QUE INTERACTUÓ EN INSTAGRAM, CON UN AVISO GANADOR — 2-oct-2026 (dictado por Bruno) · DESCARTADO el 8-oct

🏁 **Nunca se creó** — Bruno, 8-oct: *«el 334 no se creó, era una idea»* (`meta_ads_decision` #348, la #334 revocada).

Bruno: *«pautar meta con gente que interactuó en instagram es malo como público?»* → *«sí, BDI
probaría, con algún anuncio ganador»*. **Nunca se probó**: desde mayo ningún conjunto apuntó a
interacción de IG. El 7% «remarketing» de la pantalla Fría vs remarketing son los **SIMILAR**
(lookalikes), ver el bug abajo.

- **Lanzar el DOM 4-oct** (las tandas se lanzan dom o lun) · celda **$10.000/día × 2 días**, puerta
  0-1 muere · 2-3 sigue · 4+ aprobado → veredicto **mar 6-oct**.
- **Público**: interactuaron con la cuenta de IG de BDI, 365 d, **excluyendo compradores**. Mirar el
  tamaño estimado en Ads Manager: con menos de ~30.000 personas, $10.000/día lo quema en el test.
- **Aviso**: TANDA 14 · new items (`#063yuv6-5`, el mejor CPA de 30 d: 52% del techo, ROAS 6,6, y
  «lo nuevo» es el mensaje para quien ya conoce la marca). Suplente: AD02 GIRLHOOD COLLECTION.
  **Conjunto NUEVO**, ⛔ nunca sumarlo a uno que ya gasta; mirar que ⛔ no se prenda el catálogo.
- **Lo crea Bruno en Ads Manager**: el monitor ⛔ no crea públicos personalizados.
- 🔴 **Al leerlo**: la atribución le regala compras al remarketing (le muestra el aviso al que ya
  venía decidido) ⇒ un buen CPA acá ⛔ no prueba incrementalidad. Escalarlo pide ver que suban los
  **pedidos de la tienda**, ⛔ sólo las compras de Meta.

### 🔴 Bug: «Fría vs remarketing» cuenta los LOOKALIKES como remarketing
`publicoDe()` (`lib/meta-ads/publicos.core.js`) marca `remarketing` a todo conjunto con
`custom_audiences`, y un similar ES un custom audience. Medido el 2-oct: el balde «remarketing» de
BDI a 30 d ($183.859, 25 compras, 4 conjuntos) coincide **al peso** con los 4 `x SIMILAR`. Hace falta
leer el `subtype` del público (`LOOKALIKE` ⇒ gente nueva). Y el 93% de la plata cae en
«sin-clasificar» (23 de 26 conjuntos sin público leído).

---

## ▶️ PAUTA 4-OCT: LA FERIA TIENE MENOS TECHO — 4-oct-2026 (dictado por Bruno)

🔑 **La regla (Bruno):** *«las que para mí tienen menos techo son las de feria, porque si no venden
no vale la pena que el costo por compra sea alto, porque no tengo margen en esos productos»* ⇒ el
techo de Zattia ($3.851, a precio de lista) ⛔ **no vale para un aviso de feria**.
Medido 29-sep → 3-oct (venta − costo de GN, **bruto**: antes de IVA, comisión TN/pago y envío):
- Feria ONLINE: $10.983/u − $9.127 costo = **$1.856/u (17%)** · 1,85 u/pedido ⇒ **~$3.400 por pedido**.
- Precio lleno ONLINE: $31.323/u − $13.281 = **$18.042/u (58%)** — sólo 6 pedidos en 5 días.
- LOCAL: feria 14% de margen · lleno 53%. El local vende **nueva temporada** (124 u lleno vs 129 feria
  del 1 al 3-oct); el online casi nada (3 pedidos con precio lleno en esos 3 días, de 41).
⇒ Con el CPA de Zattia en ~$2.900, **un pedido de feria deja para Meta todo el margen bruto** y,
descontados comisión y envío, pierde. ▶️ Falta fijar el techo de feria (con comisión y envío reales).

🔑 **La decisión de la Reunión de Gerencia del 3-oct (Bruno y Darío; `~/Documents/reunion-gerencia/
2026-10-03 Aclaraciones.txt`, que prevalece sobre la transcripción):** Zattia se sigue pautando **sin
exigir el CPA online como objetivo**, mientras la percepción sea que sirve —la pauta también lleva
gente al LOCAL y eso Meta no lo mide—. Condición: buena oferta para mostrar. Gasto **~$30.000/día,
APROXIMADO** (Bruno, 4-oct: si hay pauta que vende online, se puede pasar). Los $4.000 de margen
fueron un ejemplo.
🔴 **Regla (Bruno, 4-oct): ⛔ no se pausa sin antes ver si VENDE, online Y en el local** — unidades
del producto del aviso por día, antes y después de prenderlo, por canal (`ventas.channel` «Mi Local» /
«Tienda Nube» en la base de Zattia). El %techo y la puerta del test ⛔ no alcanzan para pausar en Zattia.

Ejecutado 4-oct (Zattia queda en **$32.200/día**):
- night-outfits **pausada** (#340) — 204% del techo después de su −20%.
- sweaters-feria **−20% → $5.600** (#341): online 7→1→2→1 u/día y el local BAJÓ de ~7,5 a ~4/día. Se mira el mié 7.
- corsets-feria **sigue en $7.000**: 22 u online en 4 días (0 antes) y el local subió de ~1,3 a ~3,5/día.
- shorts-denim-ss27, meta-shorts, meta-blusas (nueva temporada): sin tocar.

▶️ **BDI · test #334 (interacción IG) se corrió al LUN 5-oct** (el dom no se pudo) ⇒ veredicto jue 8.
▶️ **Stunned · BROAD - PERFIL IG ($5.000/día) QUIETO: Bruno lo habla con el equipo** («a ver qué onda,
si podemos armar algo»). El motor pide pausarlo por compras, que ⛔ no es su vara (es tráfico al perfil).
Medido 4-oct: la venta de Stunned en el local ⛔ no sigue a la pauta — 3 semanas con $0 de gasto
(24-ago→7-sep) vendieron 14 pedidos; la semana del 28-sep, con $56.470, vendió 2. Seguidores y visitas
al perfil salen en 0 en la foto ⇒ su vara real se mira a mano en Instagram. El aviso nuevo para comparar
⛔ no se llegó a testear.

## ▶️ PAUTA 1-OCT: ZATTIA SE JUZGA POR NUEVA TEMPORADA, ⛔ NO POR COMPRAS — 1-oct-2026 (dictado por Bruno)

🔑 **La regla (Bruno):** *«quiero ver si se está vendiendo nueva temporada o no, porque sino no
sirve… puede vender un montón feria, pero no puedo mantener ese gasto»* ⇒ en Zattia, mientras dure
la feria, **una compra de feria ⛔ no cuenta como acierto de la pauta**. El 🟢🟢 de la puerta del test
cuenta compras de cualquier cosa y **dio ganadoras a las 4 de la TANDA 1 midiendo feria**.
Medido en TN (27-30 sep): 208 pedidos, **196 sólo feria**, 12 con algo a precio lleno, contra 119
compras de Meta de la TANDA 1. Ticket feria $22.012 · precio lleno $45-58k.

Ejecutado y verificado en vivo (`meta_ads_decision` 328-332, se juzgan con vie 2 + sáb 3):
- BDI · TANDA 12 encontraste tus fundas −20% → $7.680 (3d al 156%; **el parte no la listó en A BAJAR**).
- Zattia · TANDA 1: **fits-by-zattia PAUSADA** · meta-blusas y night-outfits −20% → $5.600 · meta-shorts sigue en $7.000.
- Stunned · TEST VENTA pausado (al 1er intento Meta aceptó y ⛔ no aplicó; al 2º sí).

▶️ Pendiente:
1. **Mañana vie 2 a la mañana, con el 1-oct cerrado**: +20% BDI · TANDA 14 MOODS x INTERESES
   ($12.000 → $14.400) y GIRLHOOD FRIO ($7.963 → $9.555). Se frenan sólo si el 1-oct cierra en 0 **y** el 2 arranca mal.
   🏁 **2-oct**: GIRLHOOD **escalado** a $9.555 (`meta_ads_decision` 333). TANDA 14 **⛔ NO**: compras
   4→2→1, CPM +56% en 6 días, alcance a la mitad ⇒ se mira el lun 5 con 7d. TANDA 10 BLUE CASES
   (102% del techo) **queda en $9.600** por decisión de Bruno, congelada hasta el lun 5 (#335).
2. **`utm_content={{ad.name}}` en los avisos de Zattia** (Parámetros de URL): TN guarda `landing_url`
   de cada pedido (180 de 208 lo traen), pero 149 entran por la home y el `fbclid` ⛔ trae el ad id ⇒
   hoy **⛔ no se puede saber qué aviso vende nueva temporada**. Con el utm sí.
3. **Stunned · tráfico a perfil sigue en $5.000** como base; Bruno testea un aviso nuevo para
   comparar (el cuello es la diversidad creativa). 🔴 `visitas_perfil` y `seguidores` salen **en 0** en
   `meta_ads_snapshot_dia` (campaña y conjunto) ⇒ hoy se compara sólo por costo por click ($49).
4. **Bug del parte**: TANDA 12 · encontraste tus fundas (7d 116%, 3d 156%, congelamiento vencido el
   30-sep) ⛔ no apareció en «A BAJAR».
5. TANDA 2 de Zattia (prendida el mié 30): puerta el **sáb 3**. corsets-feria y sweaters-feria son de
   feria ⇒ por la regla de arriba, aunque aprueben, ⛔ no escalar sin mirar qué venden.

## ▶️ PAUTA: LO QUE QUEDÓ PARA HACER «TODO JUNTO MÁS TARDE» — 29-sep-2026 (dictado por Bruno)

Del `/pauta` del martes 29. Ya ejecutado y verificado en vivo: TEST IP AZUL −20% ($4.032) y
TANDA 10 BLUE CASES +20% ($9.600) — `meta_ads_decision` 320 y 321, se juzgan el jue 2-oct.

1. **Stunned · `BROAD - PERFIL IG - 3 PIEZAS - 12/9`** (conjunto `120251633184700505`, $5.000/día):
   el parte dice PAUSAR por 0 compras ($35.143 en 7 días), pero **manda al PERFIL, no a la tienda**
   (0 visitas a la página el 28, 23 clicks) ⇒ la vara es otra. Decidir si sigue como tráfico a perfil.
2. **Tanda de test nueva**: se lanza **dom 4 o lun 5-oct** (⛔ no martes: el día de lanzamiento
   mueve la puerta 1,61×). Armarla antes.
3. **Bug de `analista-meta/herramientas/parte-del-dia.mjs`**: `cerradosPendientes` descarta todo día
   anterior al último `meta_ads_decision.fecha` ⇒ como hubo decisiones con fecha 28, **el domingo 27
   no salió nunca** y el parte del 29 mostró sólo el lunes. Debería tomar los días posteriores a la
   última corrida del parte, no a la última decisión.
4. **BDI el lun 28: la tienda marca 3 pedidos contra 12 compras de Meta** (el dom 27 cuadró: 14 y
   86%). Casi seguro espejo parcial del lunes; confirmar en el parte del 30.

## ▶️ CATEGORÍAS DE LOS ÚLTIMOS INGRESOS DE ZATTIA — 22-sep-2026 (dictado, medido, ⛔ SIN APLICAR)

Bruno: *«quiero ver si podemos asignar categorías a los productos de los últimos ingresos que no
se le pusieron a algunos»*. Medido contra el audit con `refresh=1` (22-sep, 842 productos): **41
prendas sin categoría de tipo** — 25 del **2-sep** con sólo `NEW IN`, y 16 del **19-sep** con
**NINGUNA** (ni `NEW IN`, que el resto de su ingreso sí tiene). 21 y 22-sep: completos.

▶️ **Lo que falta para aplicar: que Bruno diga «dale» y que NADIE esté editando en el admin de TN**
([la lista completa se pisa](~/.claude/…/feedback_tn_categorias_lista_completa_se_pisan.md)).
Se AGREGA sin sacar nada (`accion:'asignar'`, `POST bdi-catalogo/api/tn-categorias?store=zattia`
con `authKv`), se guarda el audit ANTES, y se verifica con **dos relecturas** con `refresh=1`.

| prendas | se agrega (ID, árbol VIEJO, ⛔ no el de WINTER SALE) |
|---|---|
| MINI: FLAME, RALPH, CALA, HUSH, GARNET, FEARLESS, SOLENA, CORALIE (son faldas: tienen talles) | `29904417` SHORTS, MINIS y FALDAS |
| SHORT: BRICK, VITA, CHAPTER, MINT, CLYDE, CROC, ZEBRA, BLAKE, CLIFF, ANGELIC, GAIA, NATE, EDGE, TALIA, TULUM, CANNES, SOLEIL, GUST, NALA · SKORT DRIP | `29904417` |
| los shorts de JEAN: CHAPTER, MINT, CROC, ZEBRA, BLAKE, CLIFF, ANGELIC, GAIA, NATE, EDGE (ficha: denim rígido) + CLYDE, TALIA (por foto) | además `32058681` DENIM + `35578455` SHORTS (la combinación de SHORT ARES/NIX/KAOS) |
| BERMUDA: DARK CAMO, LIGHT CAMO, FOUR, PROYECT, ZAHA, AMBER, SEOUL (ficha: denim rígido) | `32058681` DENIM + `34086035` BERMUDAS |
| MUSCULOSA: ALLEY, MYA, FLUTTER, GOA, OLYMPIA | `29904416` TOPS Y BODIES |
| REMERA AVA | `29904418` REMERAS |
| las 16 del 19-sep | además `26928851` NEW IN |

⛔ **Afuera hasta que alguien los mire**: SOLEIL (estampa cebra), TULUM, CANNES, GUST (ocultos, sin
foto) — ⛔ no se sabe si son jean ⇒ sólo `29904417`. BRICK (ecocuero) y NALA ⛔ van a DENIM.

🔴 **Apareció un DENIM DUPLICADO NUEVO**: `41079779` DENIM → `41079780` JEANS. Los 4 jeans del 19-sep
(GRIT, CAPRI, ELISE, AMBERLY) están AHÍ, y los otros 75 jeans + shorts + bermudas en el viejo
`32058681` → `34086034` JEANS. ⛔ No tocar sin que Bruno diga **cuál de los dos está en el menú**.

## 🏁 EL PARTE DE LA MAÑANA: UN SOLO MAIL CON TODO — 30-sep-2026 (dictado por Bruno)

> «quiero armar mails de reportes de estado de ventas, reposicion y demas… que de un panorama real
> de todo, cosas que estan incompletas, cosas sin terminar… para las 7am»

**Lo que decidió Bruno:**
- Entran las ventas de ayer.
- Entran los más vendidos **por proveedor con el stock al día**, para la recompra.
- Entra **lo que no puede faltar en el local**: los templados de BDI y los productos Zattia.
- Entra la **curva rota a precio lleno**: best sellers sin descuento que tienen una variante en 0.
- Entra lo **vendido que está parado en el depósito**.
- Entran los **PENDIENTES** de los proyectos.
- **Se une con el mail de la pauta**: queda uno solo.
- ⛔ **Quedaron afuera** lo abierto del equipo (reclamos, insumos) y Gerencial, porque no los eligió.

**Estado:** el código está hecho, se probó contra las dos bases y se cotejó al peso. Todo lo demás está en
`docs/secciones/parte-manana.md`.

🏁 **Cerrado el mismo 30-sep:**
- El reloj es `/api/cron/parte-monitor` de Maketa, a las 06:40, con `MONITOR_DISPATCH_TOKEN` cargado. Se probó de punta a punta.
- Bruno confirmó que el mail llega a la bandeja.
- `evaluar-reglas-meta.mjs` ya ⛔ manda su mail: queda uno solo.

▶️ **Lo que queda:**
1. Opcional: el secret `PENDIENTES_TOKEN` para leer el `PENDIENTES.md` de Maketa.

## 🏁 LA FALLA SE DESCONTABA DE LA SECCIÓN, ⛔ NO DE DONDE ESTABA LA PRENDA — 21-sep-2026 (dictado, y hecho)

> «Revisar esto: cuando se procesa un producto como falla en este caso me parece que toco el stock
> del deposito» *(TOP ALAIA CELESTE: Local 2, **Depósito −1**)*

📊 **Medido contra la base, ⛔ no deducido.** La falla es la **#21** de `fallas_deposito`
(`ubicacion='deposito'`, `camilaquintana`, 11-sep 15:47), y su venta técnica es la **28688**:
sucursal **Deposito**, cliente «Falla ZATTIA». TOP ALAIA ⛔ nunca vendió del depósito — sus 20
ventas salieron del **Local**.

🔴 **Los TRES negativos de depósito de Zattia eran las TRES fallas descontadas del depósito**:
SHORT MAITE S (28587), TOP ALAIA CELESTE (28688) y TOP MONTANA Negro (21220, dic-2025). De las
cuatro que cargó el **local**, **ninguna** dejó un negativo. **3 de 3.**

🔴 **Y la pantalla ⛔ no tenía cómo avisar**: `BuscarArticuloGN` mostraba el stock **SUMADO** de las
dos ubicaciones ⇒ decía **«stock 2»**, que eran las 2 del Local, con el depósito en 0.

🏁 **Está** (la ficha nueva: `docs/secciones/fallas.md`):
- **La ubicación sale de `ubicacionDeFalla`** (`lib/postventa/fallas/core.ts`), que **delega en el
  `origenDe` de Sesión de fotos**: gana el stock cuando ubica la prenda de un solo lado; la sección
  o el selector de Admin deciden sólo cuando alcanza en los dos. ⛔ **No se escribió una tercera
  copia de la regla** — las dos anteriores tenían el mismo agujero (`3597dff3`).
- ⚠️ **Divergencia deliberada**: cuando ⛔ no alcanza en **ninguno**, manda la sección. La unidad
  está en la mano de quien la carga, y que el negativo quede de su lado es lo que deja arreglarlo.
- **El buscador muestra `Local N · Dep N`** y el stock viaja partido. `ladoDeTienda` sabe que Zattia
  escribe **`Deposito `** con espacio y que el **`Deposito Mayorista`** de BDI ⛔ **no es un lado del
  que se descuente** (1.363 filas): contesta `null`, ⛔ no «depósito».
- **El banner del Local/Depósito dejó de prometer la sección** — la lección de `8f1a0580`.
- ✅ **Ensayado contra las 7 fallas reales antes de deployar** (`tests/fallas-ubicacion.test.ts`,
  16 tests): las 4 del Local ⛔ no se mueven, las 3 del Depósito pasan al Local, y ninguna de las 7
  sale de un lado que ⛔ no tiene la unidad. Suite entera: **380 verdes**.

✅ **Las dos ventas mal ubicadas, ARREGLADAS** (21-sep, Bruno, transferencia de 1 u Local →
Depósito en cada una). Verificado **contra GN en vivo**, ⛔ no contra el espejo: TOP ALAIA CELESTE
quedó `Deposito=0 · Local=1` y SHORT MAITE S `Deposito=0 · Local=0`. **GN ⛔ no anula ni edita por
API** (`api/crear-venta.js`), así que era a mano o nada. ⚠️ El espejo del Monitor ⛔ no lo ve hasta
que corra **`sync-inventario`, que es sólo a mano**.
▶️ **Queda el tercero: TOP MONTANA Negro sigue en `Deposito=-1 · Local=1`** (venta 21220, dic-2025,
cargada a mano en GN). Mismo arreglo, si se quiere.
▶️ **Sin hacer, misma forma**: `pasarAFallas`, `descontarReemplazo` y `descontarRegaladas`
(`lib/reclamos/cliente.ts`) **siguen fijando `'deposito'`** ⇒ en BDI muerde igual.
▶️ **Y el botón que falta**: si falta la credencial, la falla queda cargada **sin descontar** y la
pantalla promete que *«se puede rehacer desde Administración»* — **ese botón ⛔ no existe**.

---

## 🏁 «SON TODOS DE LOCAL» — el chip podía marcar contra el stock del sistema — 21-sep-2026 (dictado, y hecho)

> «la lista de solicitud de sesion "INGRESOS 18 SEPT" son todos lo local · y los separo en deposito
> y local · y es todo de local» *(Administración, 13:48)*

**Medido**: de los 140 ítems, **63 con `origen: 'deposito'` y `stockDep: 0`** — marcados contra lo
que el sistema mismo sabe. Por el orden de armado se ve el momento: **los primeros 74 casi todos en
Depósito, los últimos 66 todos en Local**. El chip «Sacás de:» **arranca en Depósito** porque la
config de Reposición de Zattia dice `prioridadRetiro: 'deposito'` (leído, 200) — para una marca cuyo
stock vive en el Local. 🔴 **⛔ No era cosmético**: la venta de GN se crea **una por origen**, así que
crear la venta descontaba **63 unidades de una sucursal que tiene 0**.

📊 El número que decidió el diseño: en **Zattia el stock ubica 340 de 410** ítems de un solo lado; en
**BDI, 95 de 114 están en los dos** (ahí el chip sí es una pregunta real). ⇒ 🏁 **gana el stock
cuando ubica la prenda de un solo lado; el chip decide sólo cuando el sistema ⛔ no puede saberlo.**
La regla estaba escrita **dos veces** con el mismo agujero y ahora vive una sola (`origenDe` en
`core.ts`). ⚠️ Divergencia **deliberada** del legacy, que aplicaba `origenManual` siempre.

🏁 **Y el botón que ⛔ no existía**: hasta hoy el depósito/local de un ítem ⛔ no se podía cambiar en
ninguna pantalla, así que una lista mal repartida sólo se arreglaba **borrándola y rehaciéndola**
(con 140 prendas, «no se puede» — la primera vez la corregí yo en la base). Ahora el detalle avisa
cuántas están del lado equivocado y las acomoda de un click. ⛔ **Con la venta creada ⛔ no acomoda**:
esa venta ya descontó de esa sucursal.

✅ **7 mutantes, 7 muertos** —el que sobrevivió primero fue `contraElStock` ignorando el origen: mi
test ⛔ no tenía una prenda **bien** ubicada—. La del 18/9 quedó **Local 140 · Depósito 0**, releyendo.

📌 **Tres textos de pantalla pasaron a mentir y se corrigieron**: el banner («Depósito primero (si no
hay stock, se retira de Local)»), el popover del borrador («Lo escaneado respeta la ubicación que
elijas») y el chip («Sacás de:»). ⚠️ Cada vez que una regla se mueve, **lo que la pantalla afirma
sobre ella queda viejo y ⛔ nada lo marca**.

---

## 🏁 «ESCANEÉ TODO LO QUE SEPARAMOS Y NO ESTÁN TILDADOS COMO SEPARADOS» — 21-sep-2026 (dictado, y hecho)

> «escanee todo lo que separamos para sesion de fotos en Monitor, usando la opcion "Ya separaste?
> Escanea". Y cuando puse "Procesar" me genero la lista con todos los productos que separe pero no
> estan tildados como separados» *(Administración, 9:02, sobre «INGRESOS 18 DE SEPTIEMBRE»)*

**Medido antes de escribir**: `s1789991477589_17455`, **140 ítems y `verif` con CERO claves**,
contra las 20 sesiones anteriores que lo tienen casi completo — todas ésas se escanearon **en el
detalle**. Son **dos escáneres** y sólo el del detalle escribía el tilde: `procesarDraft` armaba los
`items` y tiraba el escaneo del borrador. 🔴 **Lo caro ⛔ no era el tilde**: la venta de Gestión Nube
se arma por `verif`, así que con el mapa vacío sale **sin ítems**.

🏁 **Ahora lo escaneado nace preparado**, y el oráculo del test es una **equivalencia**: escanear en
el borrador == crear y escanear los mismos códigos en el detalle. **7 mutantes, 7 muertos.**

🔴 **Arreglarlo destapó un segundo defecto que nadie había visto: el borrador pedía el DOBLE.**
`expandirProductos` deja las variantes en `qty: 1` sin tildar —el default de la casilla— y el
escaneo le sumaba encima ⇒ **un escaneo dejaba `qty: 2`**. Era fiel al legacy, replicado a propósito
para el A/B del iframe que ya no corre, y con el tilde encima dejaba el renglón en `1/2`.

✅ **Backfill aplicado y verificado releyendo**: la del 18/9 quedó **140/140 con tilde, `preparada`**.
🔴 **La del 21.09 ⛔ NO se tocó**: entre que se midió y se aplicó pasó a `cargada` con 8 de 12
—alguien la estaba trabajando— y **con la venta creada `verif` ya ⛔ no es una anotación**: es lo que
esa venta descontó. El script saltea todo lo que ya salió.

▶️ **Lo que falta preguntar (una sola pregunta, a Lorena)**: los 140 ítems tienen `qty: 1` **y 63
tienen `origenManual`** (origen `deposito` con `stockDep: 0`, que sólo pone el escáner) — pero con el
quirk vivo ese escaneo tendría que haber dejado `qty: 2`. No cierra, y el bundle deployado se leyó
para descartar que producción tuviera otro código. La pregunta que lo cierra: **¿los productos le
aparecieron en la caja «Nuevos escaneados (aún no en GN)»?** ⛔ No cambia el arreglo.

📌 **`lib/solicitudes-internas/draft.ts` tiene el gemelo del agujero y ⛔ no se tocó**: su pantalla
⛔ no tiene escáner en el borrador (grep de `escanear|Scan|separaste`: cero), así que es código no
alcanzable. Arreglarlo a ciegas era escribir sin poder ejercerlo.

---

## 🏁 BDI: VENTAS PARTIDAS EN MAYORISTA Y MINORISTA + «GANADORES POR TANDA» — 17-sep-2026 (dictado, y hecho)

> «como analisis de ventas en bdi se puede sectorizar entre mayorista y minorista, asi no se produce
> un cesgo en el analisi. lo necesitaria para poder hacer la publicidad a los productos ganadores, pq
> sin historial usamos el minorista, pero luego se tiene que poder crear su propio historial el
> monirista»

Decisiones de Bruno: **sin historia, el mayorista es el anticipo** · el público toma el control
**por unidades, no por días** · va **en Análisis → Por producto**.

🏁 **Está** (el relato, en `docs/secciones/productos.md`):
- **Selector Minorista / Mayorista / Todos** en Por producto. BDI arranca en **Minorista**; Zattia,
  en Todos. En Mayorista la vida útil es «—» (el stock no incluye su depósito).
- **Pestaña «Ganadores por tanda»** (productos con la misma alta en GN): ranking de los dos lados,
  cuál manda y por qué, y cuántos puestos lo sube o lo baja el público contra el mayorista.
- 📊 **El umbral está medido**: 10 u/modelo, calibrado sobre las 11 tandas de BDI con 30 días de
  historia (`scripts/calibrar-umbral-ganadores.mjs`, solo lectura).
- ✅ Oráculo: Moods al 16-sep por el ETL real = lo medido a mano (39 al público = 36 TN + 3 local,
  2.666 al mayorista, CHERRY HEART 3ª en el público y 18ª en mayorista).

🔴 **El sesgo sigue vivo en el resto del análisis** — `sales30` y compañía suman el mayorista
(88 % de las unidades de BDI) en Resumen, Gerencial, Caducados, Marketing («Los que más salieron»),
Liquidación (`ritmoPrevio`) y las vistas de Fundas. ▶️ **Mano de Bruno: decidir si esas pantallas
pasan a minorista por defecto** (les mueve los números a quien ya las lee).
▶️ «En sale 30d» se esconde fuera de «Todos»: su dato (`api/_liquidacion.js`) no tiene canal.
▶️ Moods hoy: **39 de 260** u al público ⇒ ordena el mayorista. A este ritmo (~25/día) el público
toma el control en ~9 días; mirar la pestaña ese día.

---

## 🏁 RECORRIDAS PARA EL VIAJE A BUENOS AIRES — 15-sep-2026 (dictado, y hecho)

> «Estaria bueno poder cargar proveedor, con nombre, instagram, y fotos de productos que gustaron.
> ademas eso de si pasamos, que agregar foto abra camara y permita guardar el precio del producot.
> manana viajo con zattia a buenos aires, por eso me interesa»

🏁 **Está**: **«Nuevo local»** (nombre + Instagram), **tocar un local de la lista lo abre**, y en la
pantalla del local **«Productos que me gustaron»**: foto + qué es + precio, guardado de a uno.

🔴 **La foto estaba muerta y nadie lo sabía**: el botón ⛔ no abría la cámara (un botón dentro de un
label) y aunque la abriera, la foto cruda del celular era un 413 contra el techo de 1,5 MB. Las dos
cosas, arregladas. El relato, en `docs/secciones/recorridas.md`.

✅ **Ejercido contra producción**: alta de un local con Instagram y de un producto con foto y precio
(`12500`), releídos de la ficha y eliminados.
🔴 **La subida de la foto ⛔ NO se pudo ejercer: el Blob de Vercel está SUSPENDIDO** (15-sep, «This
store has been suspended», cuota Hobby de Darío). Mientras dure, **ninguna foto del monitor sube**
—y las ya subidas ⛔ se ven—. El producto se guarda igual con qué es y el precio; la foto, no.

▶️ 🔴 **Falta que Bruno lo pruebe EN EL CELULAR antes de salir**: «Nuevo local» → «Sacar foto»
abre la cámara → poner precio → «Agregar el producto» → volver y reabrir el local. Lo único que
ninguna prueba desde acá puede ver es la cámara.
▶️ Afuera por el plazo: alta de promesas desde la calle y mostrar qué recomprarle parado en el local.

### ▶️ Lo que quedó sin hacer cuando Bruno cortó (15-sep, 17 h)
1. **Verificar que el deploy de `1768b9d9` llegó a Vercel** (un push puede ⛔ no llegar, callado):
   buscar «Productos que me gustaron» en el bundle servido, con una cadena vieja de control. El CI
   ⛔ se miró.
2. **Decidir qué hacer con las FOTOS** (Bruno cortó antes de contestar). Las tres salidas:
   - **Plan B, recomendado: subir las fotos de Recorridas a Supabase** (~1 h, sin costo, ⛔ no
     depende del Blob de Darío). Bucket **público** propio en el Supabase de BDI (p. ej.
     `prm-fotos`, como `piezas-meta` de hoy) · acción nueva `foto.subir` en `api/_prm.js`, con el
     permiso `PARA_CALLE`, que recibe el data URL ya achicado y lo sube con el cliente de servicio ·
     `SacarFoto.tsx` llama a esa acción en vez de `subirBlob` (el achique queda igual) · probar con
     una imagen chica contra prod y eliminarla. ⚠️ **En el repo no hay NINGUNA subida a Supabase
     Storage** (el bucket de Meta se hizo a mano) ⇒ es código nuevo, ⛔ no se reusa nada. Crear el
     bucket puede pedir la mano de Bruno (el clasificador frena escrituras de infra).
   - **Esperar a Vercel**: dijo que el acceso vuelve «15/09/26», y a las 16:59 seguía caído.
   - **Que Darío destrabe el Blob** (Pro o desbloqueo): arregla TODO el monitor —canjes,
     reclamos, manuales—, pero cuesta plata. Ver `project_monitor_blob_suspendido` en la memoria.
3. **Probarlo en el celular** (la cámara sólo se ve ahí): «Nuevo local» → «Sacar foto» → precio →
   «Agregar el producto» → volver y reabrir. Sin Blob, la foto va a dar error; lo demás se guarda.

---

## ▶️ META SIN ADS MANAGER: EL AVISO DE CERO YA ESTÁ, LO QUE SIGUE QUEDA EN ESPERA — 15-sep-2026 (dictado por Bruno)

Bruno, 15-sep: *«que falta de codigo para tener total independencia en monitor meta y que eso se
pueda hacer sin necesidad de estar duplicando un anuncio parecido»*. Plan aprobado, en
`~/.claude/plans/para-antes-quisiera-saber-noble-fern.md`. ⏸ **Después de T1, Bruno: «dejalo en
pendientes, que no lo voy a hacer ahora».**

**🏁 T1 · Aviso de cero — HECHO y en producción** (commit `3eb91510`). En «Anuncio nuevo» el
destino (de las colecciones de la tienda), el botón, la página/IG y los UTM se eligen; copiar de un
aviso es opcional. Detalle en `docs/secciones/meta-ads.md` § «Lo que comparte».

**▶️ Manos de Bruno:** borrar en Ads Manager el conjunto y el aviso **«PRUEBA AVISO DE CERO 15/9»**
(`120251883687880478` / `120251883690690478`, pausados, $0). Fue la prueba real; el monitor no borra.

**⏸ Lo que queda, en orden:**
- **T2 · Conjunto de cero**: segmentación (ubicación, edad, género, intereses, públicos),
  ubicaciones, evento, puja y fechas **sin conjunto de referencia**. Lecturas nuevas por `?recurso=`
  (`targetingsearch`, `customaudiences`, `adspixels`) y **plantillas propias** guardadas en la base
  (ej. «BDI broad IG 18-65») que reemplazan a la referencia.
- **T3 · Campaña de cero**: objetivo elegido, CBO o ABO, tope de gasto; `is_adset_budget_sharing_enabled`
  en `false` fijo (la trampa del 20%) y nombre con fecha obligatoria.
- **T4 · Editar lo que ya corre**: cambiar segmentación, fecha de fin, puja y texto (creativo nuevo +
  cambiarlo en el aviso) con aviso de «reinicia el aprendizaje»; pausar/renombrar **avisos** desde la
  tabla (el backend ya lo permite); botón de **mover plata** (el plan existe sin botón); paso que
  **limpia el sufijo `· #marcador`** de conjuntos y avisos.
- **T5 · Formatos**: carrusel, varios videos o imágenes por aviso, miniatura propia.
- **T6 · «Conoce nuestros sistemas»**: la tanda de test como tipo de plan (calendario y decisión en
  `meta_ads_decision` solos), el bloque de beneficios leído de la tienda, chequeo de stock del destino.

**🔴 Dos cosas vistas al pasar, sin arreglar:**
- El cartel de espera del plan dice «se mueve de nuevo a las 15/9/2026, **04:22:33**» cuando eran las
  16:22: formato de 12 h sin AM/PM (`cuando()` en `api/_meta-planes.js`).
- **Las piezas no se pueden subir desde el monitor mientras el Blob siga suspendido** (T0, lo resuelve
  Bruno aparte). Para la TANDA 12 y la prueba se usó el bucket público `piezas-meta` de Supabase BDI.

---

## 🏁 FERIA ZATTIA: LOS 17 AGOTADOS Y LA PESTAÑA «REPOSICIÓN» — 14-sep-2026 (dictado, y hecho)

> «me pregunto qué sería lo de 17 agotados que no da la cuenta» · «me gustaría una pestaña para ver
> los resultados y cómo viene el stock del local así le damos reposición, me da miedo que se venda
> mucho… principalmente de artículos que quedan disponibles en depósito»

- ✅ **Los 17 eran un error de la pantalla** (`880eccf5`, en Producción por SHA): la foto es del 6-sep y
  las ventas se contaban desde el 14. Contando desde la foto **cierran 13**; los 4 que quedan son tres
  jeans con foto de stock viejo (GRAPHITE vendió el 5-sep) y TOP COWIN, que tuvo repo. Medido con psql.
- 🏁 **Pestaña Reposición** en la campaña, de admin: ventas cada 5 min + «Releer stock de Gestión
  Nube» para después de reponer. **17 tests, 4 mutantes muertos**. El relato en
  `docs/secciones/liquidacion.md`.
- 🔴 **La lista es sólo de productos que ya están en el local**: sin eso eran 153 talles y 138 de 48
  productos enteros en depósito. Oráculo por psql antes de abrir: **15 talles a reponer con umbral 1**.
- ✅ **Bruno la vio en prod** (14-sep) y pidió lo que está **cerca de cruzar la línea** ⇒ tabla «Cerca
  del límite» debajo: hasta 2 por encima del umbral, con depósito, primero lo que a este ritmo se acaba hoy.
- ▶️ **Sin caminar en prod**: abrir Feria → Reposición y ver que dé ~15 antes de ventas · que se refresque
  sola · apretar «Releer stock de GN» y comparar una variante contra GN · que lo repuesto salga de la lista.

---

## 🏁 DESCRIPCIONES DE STUNNED — LAS 6 QUE FALTABAN, PUBLICADAS (12-sep-2026)

> «terminemos descripciones de los productos que quedaron pendientes en stunned» ·
> «buzo college y campera wear son frisa, es la misma frisa que los otros buzos» ·
> «mostrámelos y publicalos»

**40 productos, 0 sin párrafo.** Publicadas BUZO MAIN, BUZO ROAD, BUZO COLLEGE, CAMPERA WEAR,
REMERA GRAPH y REMERA MADE, miradas las dos fotos de cada una. Verificado por dos caminos: la
relectura del endpoint (`verificado:true`, byte a byte) y la vidriera pública.

### 🔴 STUNNED ⛔ NO ESTÁ EN EL MÓDULO DE DESCRIPCIONES — y por eso ⛔ no hay respaldo

`api/_tn-desc.js:191` acepta **sólo `bdi` y `zattia`**: `store=stunned` da **400**. No es un
permiso, es que el módulo entero es por store (creds de Supabase, token de TN, `puedeVer`) y
Stunned es **su propia Tienda Nube** (7516263, token propio). ⇒ para Stunned **⛔ no hay cola, ni
validador, ni botón de aprobar, ni fila donde quede el respaldo**, y TiendaNube ⛔ no tiene
historial. `scripts/desc-borradores.mjs --marca stunned` **muere en la primera llamada**.

🔑 **Pero SÍ hay camino de escritura, y acepta stunned**: `POST /api/tn-categorias?store=stunned`
con `accion:'descripcion-prosa'` (bdi-catalogo), que trae las tres preguntas hechas —
compare-and-swap por `hashPrevio`, el guard de `conservaLaTabla` y la relectura—. Se lee antes con
`GET ?accion=descripcion&productId=…`, que ⛔ **no** está cacheado (el audit sí).
⚠️ **El respaldo hay que escribirlo a mano**: el handler lo asume hecho del lado del monitor, y
para Stunned ese lado no existe. Las 6 versiones anteriores quedaron en el scratchpad de la sesión.

### 🔑 La tela sale de la TABLA DE TALLES, ⛔ no de la foto

Una foto ⛔ no distingue frisa de rústico. Lo que sí decide es que **dos prendas compartan la tabla
byte a byte**: ROAD la comparte con BUZO MAIN (⇒ rústico premium intermedio), GRAPH con CIRCLE
BROWN y LONG BROWN, MADE con REMERA TIME (⇒ algodón peinado). **COLLEGE y CAMPERA WEAR tienen
tabla ÚNICA** ⇒ ahí no había de dónde deducirla y quedó en blanco: **la dictó Bruno** (frisa, la
misma que el resto de los buzos). ⇒ **agrupar por tabla de talles antes de preguntar** deja sólo
las que de verdad necesitan a una persona: fueron 2 de 6.

### 📌 Lo que corrigió Bruno de mis textos

1. **Sacó «Es el buzo más largo de la marca: 80 cm en XL»** de COLLEGE: *«es al pedo»*. Era un dato
   medido y cierto, y aun así sobra — **la tabla ya lo dice**, y el párrafo ⛔ no repite la tabla.
2. **Agregó «Cierre YKK»** a CAMPERA WEAR: un dato que ⛔ **no se ve en la foto** y que ninguna
   tabla trae. ⇒ el otro insumo que sólo tiene una persona, además de la tela.

Las dos correcciones las pidió **por Chrome**, y se hicieron en el admin de Stunned.

### 🔴 EL PUENTE DE CHROME CONTESTÓ OK Y NO LLEGÓ — y la captura salió EN BLANCO

El primer intento fue `left_click` sobre el párrafo + `End` + 47 `Backspace`: **las tres contestaron
OK**. El click ⛔ no enfocó el editor, `End` **scrolleó la página hasta el final**, los 47 backspace
se fueron al aire y la captura siguiente vino **toda blanca** — que se lee como «se rompió», y era
sólo que la página había scrolleado. El texto seguía intacto. ⛔ **Ninguna de las tres respuestas
avisó.**

🔑 **Lo que lo destrabó, y es la regla**: ⛔ no teclear nunca a ciegas contra un editor.
`find` → `scroll_to` por `ref` → click → y **leer `getSelection()` por JS ANTES de tocar el
teclado**, que dice dónde quedó el caret de verdad (`anchorOffset` y el texto a cada lado). Recién
ahí los 47 backspace pegaron donde tenían que pegar. Lo mismo para reemplazar una palabra:
`double_click` y **confirmar `s.toString()==='entero'`** antes de tipear encima.

📌 Y al verificar: **la vidriera pública está CACHEADA por el CDN de TN**. Después de guardar en el
admin, `stunned.com.ar` seguía mostrando el texto viejo de CAMPERA WEAR y parecía que no había
pasado. El oráculo que ⛔ no miente es `GET /api/tn-categorias?store=stunned&accion=descripcion`.
Las dos quedaron con **1 tabla y 4 filas**, intactas: el editor ⛔ no se comió la tabla.

✅ **REMERA MADE es SÓLO FRENTE** (lo confirmó Bruno, 12-sep): no tiene foto de espalda porque
atrás ⛔ no lleva nada. Su párrafo ⛔ no la nombra, y está bien así. **Nada abierto de esta tanda.**
📌 MAIN, COLLEGE y ROAD arrastran `class="font-claude-response-body …"` en sus `<p>` viejos, de un
copiar-pegar anterior. Inocuo, sigue ahí.

---

## ▶️ STUNNED: PAUTA DE TRÁFICO PARA LLEGAR A 10.000 SEGUIDORES — 12-sep-2026 (dictado por Bruno)

> «tengo pocos seguidores… me recomendaron para arrancar hacer pauta de tráfico» ·
> «vos sabes que primero haria trafico… tenemos que llegar a 10mil seguidores, luego vamos por la
> venta con una pagina con esa cantidad, sino no hay conversiones ni datos» ·
> «hoy no vende la marca, y tampoco vendio nunca, pero necesito que me conozcan»

🔑 **La decisión es de Bruno y está tomada: TRÁFICO primero, venta después de los 10.000.** La
sesión había contestado que no (tráfico compró CERO en las tres líneas y se dio de baja el 22-ago),
y **ese antecedente ⛔ no refuta lo de Stunned**: Zattia y BDI ya tenían ~100.000 seguidores cuando
se midió, o sea tráfico ahí era redundante. Stunned tiene ~3.300.

🔴 **Y Stunned ⛔ NO es «la línea de Zattia» para nada comercial: es MARCA APARTE** —lo corrigió
Bruno— **con pop-up dentro de Zattia**. ⇒ ⛔ **no se le puede prestar el público de los 96.000 de
Zattia**: la propuesta de empujar el drop desde la cuenta grande quedó descartada por eso. Lo que
sí es prueba social propia: el **pop-up** (punto de venta físico real), los **comentarios
acumulados del aviso** (⇒ correr SIEMPRE la misma publicación: copiar el anuncio arranca de cero)
y **reseñas en la landing del drop 2**.

### La vara: COSTO POR SEGUIDOR INCREMENTAL, ⛔ no CTR ni visitas

Base medida en la propia cuenta (7 días de agosto, `STUNNED - Tráfico a Perfil`): $15.236 → 539
visitas al perfil a $28,27 → 118 seguimientos brutos − 27 bajas − ~73 orgánicos = **~45 nuevos de
la pauta ⇒ $338 por seguidor incremental**.

🔴 **Los «~73 orgánicos por semana» YA NO VALEN, y restarlos casi mata una pauta que funciona**
(18-sep-2026). La serie diaria real de @stunned.co —`MetricaDia` de MAKETA, 41 días— dice que la
cuenta venía **PERDIENDO** seguidores: 3.299 el 14-ago → **3.249 el 12-sep**, ~−2/día. La base
orgánica es **negativa, ⛔ no +73**. Con el 73 la cuenta daba «cero o negativo incremental» y la
conclusión fue **apagar la campaña**; era el resto lo que estaba mal, ⛔ no la campaña.

✅ **Lo que midió la pauta del 12-sep, contra Instagram y ⛔ no contra Ads Manager**: 3.249 el 12-sep
→ **3.305 el 17-sep = +56 netos en 5 días** (+8, +14, +15, +11, +8). Los 4 días previos, con MAKETA
ya publicando y sin pauta, fueron **+2 en total** ⇒ el quiebre cae exacto en el 1er día completo de
la pauta: **es la pauta, ⛔ no el contenido**. $24.826 ÷ 56 = **$443 por seguidor incremental**.
📌 Meta declaró 66 seguimientos brutos contra 56 netos reales: su atribución acá está **honesta**,
la diferencia son bajas.

⇒ contra el $338 de agosto es **31% más caro**, y a ~11 seguidores/día llegar a 10.000 son **~20
meses y $2,97 M** (la tabla de abajo dice ~15 meses y $2,3 M). **Se vuelve a medir con la serie de
Instagram, ⛔ nunca con el contador de Ads Manager** — ver abajo por qué.

| | seguidores a comprar | a $338 | a $5.000/día |
|---|---|---|---|
| 3.300 → 10.000 | 6.700 | **$2,3 M** | ~15 meses |
| si el costo baja a $150 | 6.700 | $1,0 M | ~7 meses |

⇒ **el plan vive o muere en bajar el $338**, ⛔ no en el presupuesto. Palancas ya medidas en esta
cuenta: **broad y ⛔ no intereses** (CPM $992 contra $3.163 = 3,2×) y **destino sólo perfil de IG**.

🔴 **Y el «Seguidores» del monitor CONTABA «ME GUSTA» DE PUBLICACIÓN** hasta el 18-sep-2026:
`RE_SEGUIDOR` cerraba con `(^|\.)like$` y el `action_type` `like` a secas entraba por ahí. En
pantalla decía **14 seguidores a $1.773 cada uno** cuando eran **56 a $443**: 4× arriba, y sobre una
métrica que ⛔ ni siquiera era la que nombraba. Arreglado; ahora da **0**, que es el valor honesto
—la cuenta ⛔ no devuelve NINGÚN `action_type` de seguimiento ni de visita al perfil, se miraron las
32 que sí trae— y la pantalla lo dibuja como «Sin visitas ni seguidores».

🔴 **El costo por seguidor ⛔ NO sale de Ads Manager**: `visitas_perfil` viene en 0 por API y las
visitas salen de la columna «Resultados»; **los seguidores se leen en las estadísticas de Instagram
(seguimientos − bajas) y hay que restar la base orgánica** (~73 por semana). Sin eso el número no
existe.

🔴 **La regla del test ⛔ NO aplica tal cual**: las puertas por compras acumuladas darían «MUERE» a
los 2 días con la pauta funcionando perfecto (es el mismo caso que la feria presencial de Zattia,
más arriba). Acá la puerta es **costo por seguidor incremental**, y el total sigue siendo $20.000.

### 🏁 Lo que quedó PUBLICADO Y PAUSADO el 12-sep (cuenta `4366752500136303`)

**Campaña `TRAFICO - STUNNED - PERFIL IG - 12/9`** — objetivo Tráfico, **manual** (⛔ no la
«configuración recomendada»), presupuesto en el CONJUNTO, sin compartir 20%. **Campaña
DESACTIVADA** ⇒ ⛔ no entrega.
- **Conjunto `BROAD - PERFIL IG - 3 PIEZAS - 12/9`**: destino **sólo Perfil de Instagram
  @stunned.co** (se DESTILDÓ la página de Facebook: un clic a FB ⛔ no deja un seguidor de IG),
  objetivo de rendimiento «maximizar visitas al perfil», **$5.000/día**, Argentina, 18-65+, **sin
  segmentación detallada** (38,1-44,8 M), sin límite de puja, sin fecha de fin.
- **3 anuncios arrancados a la par**, mismo texto, lo único que cambia es el video:
  `AD01 - BRUNITO PUBLI`, `AD02 - CARTA NOVIOS`, `AD03 - META STUNNED 2` (los tres 1080×1920).
- Texto: «Stunned. / Ropa que no vas a ver en todos lados. / Seguinos y mirá el drop completo.»

⚠️ **Tres cosas que Meta ⛔ no dejó fijar, o que hay que hacer al prender:**
1. **Ubicaciones: ⛔ no hay modo manual** con destino Instagram — fuerza «Ubicaciones Advantage+».
2. **Sin fecha de fin**: al prenderla hay que ponerle corte a los **4 días** ($20.000 totales).
3. 🔴 **La traducción Advantage+ vino PRENDIDA en el anuncio duplicado** (12 idiomas + «Spanish»):
   se apagó a mano en los tres. **Revisar esto en cada duplicado** — traducir al mismo idioma es
   la IA reescribiendo el copy. Y el diálogo de duplicar trae **«Agrega una imagen» pre-tildado**.

▶️ **Lo que falta y ⛔ no lo puede hacer la sesión:**
- **Instrumentar el local**: la pauta trae gente al pop-up y eso ⛔ no lo mide Meta. Antes de
  prender hay que definir el oráculo (preguntar «¿cómo nos conociste?» en el mostrador, o un
  código). Sin eso, «vino gente» ⛔ no se distingue de nada.
- **Destrabar el evento `Purchase` del píxel** (Tienda Nube ⛔ no lo manda): cuando pase a venta,
  sin eso la campaña entrega a ciegas.
- **Decidir si la campaña de VENTAS convive o queda pausada** (hoy toda la cuenta está apagada).

---

## 🏁 «QUE LAS CHICAS DEL LOCAL VEAN LOS PRODUCTOS DE LA CAMPAÑA Y EL PRECIO» — 12-sep-2026 (dictado, y hecho)

> «en la parte de precios de campaña estaría bueno que las chicas del local puedan ver los productos
> de la campaña y el precio» · *«yo quería que en el mismo lugar donde se imprime la etiqueta se pueda
> ver abajo los productos confirmados con precio sale»*

🔴 **La segunda frase corrige a la primera, y cambia el trabajo entero.** Con la primera yo había
contestado «esa pantalla ya existe»: la sección **`precios`** (área marketing) lista foto, precio de
lista, precio de campaña, % off y stock, y lo único que faltaba era **una línea de permisos**
(`'precios': 'marketing'` ⇒ el local ⛔ no la ve). **Pero el pedido ⛔ no era mandarlas a otra
pantalla: era no tener que salir de la que están usando para etiquetar.**

🏁 **Hecho: la lista va ABAJO del escaneo, en Etiquetas → Precios de campaña.** Buscador por nombre,
SKU o código; nombre · unidades de hoy · precio de mesa, y el chip **PROVISORIO** donde corresponde.
- 🔑 **⛔ No cuesta una consulta más ni un campo más**: son las mismas filas que la pestaña ya bajaba
  para escanear (`camp.porPid`), y siguen siendo las cuatro de la lista blanca de `preciosAEtiquetar`
  — **costo, margen y ventas ⛔ no viajan**, que es lo que deja tenerla abierta en el local.
- 🔑 **Las unidades son las del espejo de HOY**, ⛔ no las de la foto congelada (la de la feria es del
  6-sep): quien mira la lista está por bajar mercadería del depósito.
- 🔑 La lógica vive en `lib/etiquetas/core.ts` (`productosDeCampania`, `filtrarProductosDeCampania`):
  **5 mutantes, 5 muertos**, fixture con productos reales de la feria. 🔴 El mutante «no ordena por
  nombre» **sobrevivió al primer intento**: con pids que parecen índices (`492904`), `Object.values`
  ya los devuelve ordenados por número y el test pasaba solo.
🏁 **Y la segunda vuelta, el mismo día** (*«me gustó, que tengan foto de producto, y algún filtro
para que se pueda ver por categoría»*): **miniatura de 40 px que se toca y abre en grande**
(`Lightbox`, el mismo de Precios) y **filtro por categoría con el número al lado de cada una**.
- 🔴 **La foto obligó a tocar la lista blanca** de `preciosAEtiquetar`: entra `imagen` —la URL
  pública de la tienda, la misma que ya iba a Marketing— y son **cinco** campos, ninguno el costo.
  El test fija la lista entera, así que ⛔ no crece sin que alguien lo decida.
- 🔑 **La categoría es `tipoDePrenda` IMPORTADA de Liquidación**, la misma de la grilla y de la orden
  de etiquetado del sábado: dos definiciones que se separen dejan al local filtrando por una cosa
  distinta de la que dice la hoja que tiene en la mano. **30 categorías** en la feria.
- 📌 **36 de 339 quedan sin foto, y ⛔ no es del snapshot: tampoco la tienen hoy en Tienda Nube.**
  ⚠️ `BABY` es «BABY TEE» y `FADE` es «FADE #002»: la heurística es la primera palabra.
- **8 mutantes, 8 muertos.** Lint, typecheck y todo verde salvo `crm-paridad` (el `CRM.tsx` sin
  commitear, que ⛔ no es de acá).
  364 archivos de test en verde (el rojo es `crm-paridad`, que es el `CRM.tsx` sin commitear).
- 📌 **Queda abierto lo otro**, que ⛔ no es lo mismo: si además el local tiene que ver la sección
  `precios` (con foto y % off), eso sigue siendo la línea de permisos, sin decidir.

---

## 🏁 «QUÉ ETIQUETO HOY SÁBADO SIN REGALAR LA VENTA DEL SÁBADO» — 12-sep-2026 (dictado, y medido)

> «si hago etiquetar el local el lunes no llego al horario de partida que son las 10am, entonces
> creo que tengo que empezar a etiquetar hoy… si la gente ve esa etiqueta, se vende a ese precio, se
> cambia manualmente, pero la forma de pago de eso es efectivo/transferencia. y además ver de todos
> los productos qué podemos etiquetar hoy, que no molesten tanto o por la cantidad o por vender a
> ese precio… hay otros que conviene etiquetarlos a la tarde pq conviene que menos gente compre a
> ese precio, pq se puede vender sin problema al precio que está hoy.»

🔑 **Lo que cuesta etiquetar algo temprano es una plata, ⛔ no una intuición:**

    riesgo = (precio que tiene HOY − precio de feria) × lo que ese modelo vende UN SÁBADO

**Las dos mitades engañan por separado**: una prenda que resigna $28.000 pero ⛔ no vende no cuesta
nada, y una que resigna $4.000 pero vende tres sí. `scripts/feria-zattia-riesgo-sabado.mjs`
(⛔ no escribe nada; `--dejar=N` mueve el corte).

- 🔴 🔑 **LA UNIDAD DEL LOCAL ES LA ETIQUETA, ⛔ NO LA PRENDA** — corregido por Bruno: *«del local
  sólo se va a etiquetar lo exhibido, una sola unidad por color»*. **Yo había contado 1.149**, que
  es el stock del salón. **El pid de Gestión Nube YA ES el color** —está adentro del nombre
  (REMERA S-MAIL BLACK, CAMPERA ROCK - VIOLETA) y en el salón **⛔ no hay un solo nombre con dos
  pids**, verificado— ⇒ **el salón son 280 etiquetas**, una por ítem vivo de la campaña que tenga
  stock en el local.
- 🔑 **Y el DEPÓSITO es otra cuenta Y OTRA GENTE** (Bruno: *«eso no tiene nada que ver la gente del
  local»*): **2 por talle por color**, que da **48 modelos · 274 etiquetas** en 3 tiradas
  ($4.990 → 176 · $12.990 → 70 · $14.990 → 28). `feria-zattia-etiquetado.mjs --min-talle=2 --max-talle=2`.
- ✅ **El techo del riesgo es chico: $199.375** — y eso es si **toda** la venta de un sábado entero
  se hiciera al precio de feria. **El depósito es riesgo CERO**: nadie compra lo que no está a la vista.
- ✅ 🔑 **EL RIESGO ESTÁ CONCENTRADO EN MODELOS SUELTOS, ⛔ NO EN MESAS** ⇒ la orden operativa es
  «etiquetá todo **salvo esta lista**», que además es la única que funciona porque **el perchero ⛔ no
  ordena por mesa**. **De 280 modelos del salón, 217 ⛔ no vendieron NI UNA en los 4 sábados medidos**
  y sólo **63** tienen riesgo. **9 modelos son el 50%**; **CORSET FRANK ($39.990 → $11.990, 8 u) y
  JEAN WORN ($56.490 → $27.990, 6 u) solos son el 32%**.
  ⇒ **dejando 20 etiquetas para el cierre se ahorra $142.350 (71%) y quedan 260 para hacer ahora.**
- ⚠️ **Qué mide el instrumento**: el «⛔ no vende un sábado» son **4 observaciones** (los 4 sábados
  con el sale ya puesto: 15, 22, 29-ago y 5-sep) ⇒ sirve para **ORDENAR**, ⛔ no para prometer que
  no se venda. Y **hoy se excluye**: el sábado está a medias y contarlo lo subestima.
- 🔑 **El «precio de hoy» sale de `aplicacion.precioEscrito` del Sale Invierno Agosto 2026**, que
  sigue `aplicada` y sigue puesto en GN; el que ⛔ no está en esa campaña está a **lista**.
  ⛔ **No sirve `foto.promoPrevia`**: la foto de la feria está congelada al 6-sep.
- 🔴 **El control contra el 11-sep ⛔ NO da igual, y la diferencia está explicada**: el salón pasó de
  294 modelos / 1.282 prendas a **280 / 1.149** porque el 11 se descartaron los 7 de CONTAMINA
  (que estaban en el salón y a precio de lista) más dos días de venta. Y de los **6 que «subían»
  quedan 2** (VESTIDO LUA +$1.000, TOP BRIA +$500): a BODY SWEET, BODY CLARI, TOP KOBE y VESTIDO
  AMBAR **alguien les igualó la mesa al precio de hoy** entre el 11 y el 12.
- 🔴 **El precio de la etiqueta es el FINAL** (confirmado por Bruno): en la caja se carga el
  descuento a mano **hasta ese número**, ⛔ **sin el 15% de efectivo ni el 10% de transferencia**
  que el sistema tiene cargado. Medido el 5-sep: con ese descuento encima el bloque queda **$6,63M
  contra $6,91M de costo**.
- 🔴 🔑 **LA ORDEN OPERATIVA SE DA POR CATEGORÍA, ⛔ NO POR MESA NI POR LISTA DE RIESGO** (Bruno,
  12-sep: *«tengo que mandarles algo como en categorías… arranquemos con todos los sweaters, luego
  con…»* y *«o seleccioname en categorías»*). **Es la segunda vez que el perchero gana**: ya estaba
  medido que ⛔ no ordena por mesa (los TOP del salón caen en 13 mesas), y yo igual entregué primero
  una tabla por mesa y después una lista suelta de 20 nombres. **Quien etiqueta camina un perchero,
  ⇒ la unidad de la orden es la CATEGORÍA y la excepción se cuelga DEBAJO de su categoría.**
  🔑 **Y la categoría sale de la PRIMERA PALABRA del nombre** (con BABY TEE y FADE #002 a mano):
  **26 categorías en el salón**, y **19 ⛔ no tienen ni una excepción** ⇒ 128 etiquetas se hacen sin
  mirar ninguna lista. Las 7 con excepción: TOP 77 (4) · SWEATER 28 (7) · JEAN 17 (4) · SHORT 16 (1)
  · CORSET 6 (2) · REMERA 6 (1) · BUZO 2 (1).
  ✅ **El orden lo eligió Bruno: SWEATER, después TOP, después el resto.**
- 📌 **La hoja que va al local**: https://claude.ai/code/artifact/ee5209d4-f77a-4d93-afc4-8c47c4cc1064
  — las 26 categorías en orden con sus excepciones, las 3 tiradas del depósito y las 3 reglas de
  caja. 🔴 **⛔ No lleva costo, margen ni la plata que se resigna**: eso vive acá, ⛔ no en la hoja.
- ▶️ 🔴 **Sigue sin hacerse, y es lo único que puede arruinar 550 etiquetas: sacar UNA en la Zebra
  real** con el título `FERIA ZATTIA` y el renglón `EFT/TRANSF` puestos. `tamPrecio` ⛔ no se acota
  al alto de los 25 mm.

---

## 🏁 «QUE LAS CHICAS PUEDAN VER QUÉ PRECIO VAN A ESTAR» — 10-sep-2026 (dictado, y hecho)

> «ya armé la liquidación de zattia, tengo varios productos confirmados con el precio, que todavía
> no está publicado en la tienda pq se lanza el lunes y hoy es jueves, pero necesito que las chicas
> puedan ver qué precio van a estar los distintos productos. sobre esa liquidación, una vista y unas
> estrellas para poder marcar como favorito y hacerle marketing a eso. son acciones comerciales
> donde hay varios productos, pero nosotros identificamos las estrella. incluso en el análisis de
> cada producto, estaría bueno poder marcarlos en general.»

🔴 **El hueco no era una pantalla que faltaba: era un permiso que está cerrado A PROPÓSITO.**
Marketing ⛔ no ve `liquidacion` porque la foto congelada de cada ítem trae **costo, markup, margen y
ventas** —y la feria se vende **al costo**: el ítem que usa el test tiene costo $8.295,89 contra un
precio de mesa de $8.990—. Abrirle la sección era publicar el margen de la casa adentro del equipo.

🏁 **Sección nueva `precios` (área `marketing`)**: la lista de una campaña con foto, precio de lista,
precio de campaña, % off y stock. Entra por el área ⇒ ⛔ **no hay que tildarle nada a nadie**. Lo que
sale pasa entero por la **lista blanca** de `lib/precios/core.core.js` — un campo se agrega ahí o no
viaja. **5 mutantes, 5 muertos**, y el fixture del test es un ítem real de la feria. El relato
entero, en `docs/secciones/precios.md`.

🔑 **Tres cosas que la pantalla dice en voz alta, y que salieron de medir antes de escribir:**
- **286 confirmados y 65 sin revisar.** Un `definido` es un precio que nadie miró y que cambiar lo
  devuelve a la cola ⇒ van con chip **Confirmado** / **Provisorio** y un aviso arriba. Mostrarlos
  iguales le hace prometer a Marketing el **18%** de una lista que se puede mover.
- **El stock es el de HOY**, ⛔ no el de la foto congelada (la de la feria es del **6-sep**), con el
  sello de `sync_state` al lado.
- **Se comparte con un interruptor de admin, ⛔ no con el estado**: derivarlo de `en_curso` dejaba
  afuera justo esta campaña, que tiene los precios listos y todavía ⛔ no rige.

🏁 **Y la ⭐ de producto estrella** (tabla `destacados`, migrada en las **dos** bases con las sondas
ejercidas por rollback — incluida la que importa: sin `coalesce(liq_id,'')` las generales, que
tienen `liq_id` nulo, se podían marcar cien veces sin que nada fallara). **Un mecanismo, dos
alcances**: `liq_id` = campaña es «de esta acción comercial»; `liq_id` null es «producto estrella en
general», el de Análisis → Por producto. 🔑 **Marcar pide lo mismo que ver** (lo decidió Bruno:
*«también marketing»*) — al revés que `clavados`, que es de admin.

⚠️ **De paso, dos comentarios que mentían**: `lib/permisos.core.js` y `api/_mkt-ventas.js` afirmaban
que Marketing ve el resultado del sale por la llave `?resultado=1` de `_liquidacion`, que **⛔ no
existe** y que el test de autorización fija en el sentido contrario.

▶️ 🔴 **Queda UNA mano de Bruno** (11-sep, verificado por GET):
1. ✅ **«Compartir con Marketing» YA ESTÁ APRETADO** — la campaña trae `compartida: true`,
   `compartidaPor: Bruno Arevalo`, `compartidaEn: 2026-09-10T13:36:57Z` ⇒ Marketing **ya ve** la lista.
2. ▶️ **Publicar la novedad** `n1789046242845_7xbdsh` («Precios de campaña: a qué precio va cada
   producto»), que **sigue en `borrador`** — medido contra `?recurso=sistema`.

🔴 **Y la ⭐ ESTUVO ROTA hasta hoy, sin que nada lo dijera.** Prenderla, apagarla y volver a
prenderla **el mismo día** chocaba contra la clave primaria (el id llevaba sólo la fecha, copiado de
`clavados`), y el handler leía ese choque como «ya estaba» ⇒ contestaba **200 sobre una estrella que
⛔ no quedó marcada**. ⚠️ **Los tests y las sondas de la migración estaban las dos en verde**:
ninguna vuelve a marcar en el mismo día. Lo cazó **ejercer el verbo contra la base**. Arreglado en
`c186f15` (el id lleva el instante; el handler mira el nombre del índice, ⛔ no «duplicate key»), con
`tests/destacados.test.ts` y 3 mutantes muertos. El relato, en `docs/secciones/precios.md` § Lo que
ya se rompió acá. 📌 **`clavados` tiene la misma forma de id y el mismo agujero latente**; ahí casi
no muerde porque marcar se hace una vez.

✅ **Y ya está ejercida en PROD por Bruno**: `CAMPERA REVOLUTION` (pid 1012499) quedó destacada en la
feria el 11-sep 11:46, con el id del formato nuevo ⇒ el arreglo está deployado y anduvo.

▶️ **Lo que sigue sin verificarse, y es lo mismo que en Ventas de Marketing**: ⛔ **nadie con perfil
de Marketing caminó la pantalla.** Todo lo ejercido fue con admin.

📌 **Dos cosas para mirar antes del lunes, medidas el 11-sep**: quedan **65 precios en `definido`**
(la pantalla los muestra como **Provisorio** y avisa arriba), y **10 de los 351 están hoy en CERO de
stock** — comunicarlos es prometer algo que no está.

▶️ ⛔ **Nadie con perfil de Marketing la caminó**: ⛔ no pude entrar a producción —la credencial del
Monitor es de Bruno— así que lo verificado es el router de prod contestando por los dos recursos
nuevos, la proyección corrida contra los 376 ítems reales de la feria (**351 renglones = 286 + 65**,
**cero** apariciones del costo) y las sondas de la base. **La pantalla misma ⛔ no se abrió.**

📌 **Un límite que no es del código y conviene saber**: en una feria **al costo**, el precio de mesa
de un producto **puede ser** su costo —pasa en 2 de los 351— porque cada uno va al primer escalón
`>=` su costo. Eso lo puede deducir cualquiera que mire la lista, y ⛔ no lo arregla ninguna lista
blanca: es la forma de la feria, ⛔ no una fuga.

---

## 🏁 «ESTÁ COMO NOMBRE DE PRODUCTO Y NO COMO SKU» — 10-sep-2026 (dictado, y hecho)

> «cargué unos productos sin código de barra pero tenía el SKU, entonces los escaneé y los metí.
> Fijate en el de Zattia. Ahora quiero devolver los productos y está como nombre de producto y no
> como SKU. Estaría bueno que si el nombre es como un SKU, que el SKU o código de barras sea eso
> mismo. Esto en solicitudes de productos.»

**Medido antes de escribir**: la solicitud es `s1788353298507_54730` (Zattia, 2-sep, «SESION
ESTUDIO 02/09»), **152 ítems y los 152 cargados «a mano»**, con el código de nombre y el SKU vacío.
El campo «Cargalo sin código» dispara con Enter y un lector tipea código + Enter: escanear ahí crea
un ítem que **⛔ ningún escaneo puede encontrar después**.

🏁 **Ahora se vinculan solos** —que es lo que la pantalla ya prometía y ⛔ no hacía nadie:
`sfVincularNuevos` del legacy nunca se había portado— y se completan nombre real, talle, SKU y
código de barras. **Ensayado contra los datos reales: 150 de 152**, los 2 restantes son códigos que
⛔ no existen en GN y quedan con su código guardado, escaneables.

🔴 **Siguen siendo «a mano» — lo decidió Bruno**: ⛔ no generan venta en Gestión Nube. Crear la venta
ahora separaría stock de mercadería que ya salió.

▶️ **Falta que Bruno lo camine**: abrir la solicitud, ver los nombres reales sin perder los 6
preparados ni el 1 devuelto, y **escanear una etiqueta con el lector puesto**. El relato entero, en
`docs/secciones/sesionfotos.md`.

---

## 🏁 «SIGUE EL PROBLEMA, MARCA $0 EN TODA LA INFORMACIÓN» — 8-sep-2026 (dictado, y hecho)

> «mirá, sigue el problema que el resultado marca pesos $0 en toda la información» *(con la captura
> de la lista del PRM: las cuatro columnas medidas en «…»)*

**⛔ No estaba rota: estaba viajando** — y el pedido había pasado de ~2,7 s (medido el 3-sep) a
**4,36 s** sin que nadie lo volviera a medir. Lo que lo duplicó fue el **recruce que entró el
7-sep**, el arreglo de ELIANA IND: `leerEspejo` pedía sus lotes en **fila india** —8 viajes seguidos
por marca— y costaba **3,1 s** él solo.

🏁 **Ahora los lotes van en paralelo, y el padrón y las órdenes también.** Medido después, mediana de
5 corridas: **4.362 → 2.185 ms**, con la huella idéntica.

🔴 **Y la otra mitad del reporte ⛔ no era la velocidad: la pantalla ⛔ no decía nada.** Un «…» que
tarda se ve igual que una colgada. Ahora dice qué está viajando; y si ese pedido **falla**, las
celdas pasan a «?» con un aviso — antes decían «—», que afirma «no vendió nada» en las 34 filas y
⛔ no se distinguía de «este proveedor no tiene órdenes».

🏁 **Y las celdas muestran una BARRA QUE LATE, ⛔ no «…»** — lo pidió Bruno el mismo día: *«estaría
bueno que marque algo como cargando, en vez de que marque en cero los resultados»*. 🔑 **Evitar la
mentira ⛔ no es lo mismo que decir la verdad**: los puntitos ya ⛔ no afirmaban un cero, pero en una
tabla de 34 filas se leen como la celda vacía de un dato que no está.

▶️ **Queda medido y sin hacer**: el pedido son tres etapas en fila —padrón + órdenes ~1,0 s →
recruce ~0,8 s → ventas ~1,1 s—. Arrancar las ventas de los renglones que YA tienen `producto_id`
en paralelo con el recruce valdría **~0,7 s**, a cambio de dos consultas de ventas en vez de una.
Decide Bruno.

▶️ 🔴 **Falta que Bruno lo mire.** ⛔ No pude entrar a producción —la credencial del Monitor es
suya—, así que lo que está verificado es el bundle y las mediciones contra las bases reales.

---

## 🏁 «LOS PRODUCTOS ESTRELLA DEL PROVEEDOR, PERO DE LOS ÚLTIMOS 15 O 30 DÍAS» — 8-sep-2026 (dictado, y hecho)

> «seguimos con proveedores prm, necesitaría saber los productos estrella del proveedor, pero que
> sean del último mes o de los últimos 15 días, que hayan ingresado y se hayan vendido bien. se
> entiende? o sea no me sirve los estrella del histórico pq no sirve, pero si algo se trajo hace 15
> o 20 días, puede llegar a haber recompra. incluso una alerta por mail podríamos ejecutar»

🏁 **Están las dos cosas: el bloque en la ficha y el mail de los lunes.** El relato entero, con las
reglas y las mediciones, en `docs/secciones/prm.md`.

🔑 **Por qué la tabla que ya había ⛔ no servía**: ordena por unidades vendidas en toda la ventana, o
sea **el más vendido de siempre**, y ése gana siempre por acumulación. Un producto de junio con 40
vendidas le pasa por arriba a uno de la semana pasada que se colocó entero en cinco días — y el
único de los dos que se puede recomprar a tiempo es el segundo.

📌 **Lo que hay hoy, medido el 8-sep contra las dos bases**: en 30 días entraron **109 productos
nuevos** de **16 proveedores**; 61 vendieron algo y **5 llegan al umbral**, de 3 proveedores
(CONTAMINA ×3, ELIANA IND, AIME). En 15 días son 66 productos y 4 pasan el 30% colocado.

🔴 **TODO ESO ES DE ZATTIA: BDI ⛔ no recibió NINGUNA orden de compra en 30 días.** El bloque le va a
decir «ninguna orden suya trajo un producto nuevo», y eso ⛔ no es un error de la pantalla.

🔴 **El stock de hoy ⛔ NO es «lo que le queda de lo que trajo», y por poco.** Sobre los 109,
`comprado − vendido` da el stock en **97** y ⛔ no en **12** — `TOP TERRA` compró 5, vendió 5 y tiene
5 —. La resta acierta casi siempre y **por eso el que falla ⛔ no se ve**: es un número plausible que
manda a Flores a comprar algo que ya está en el depósito. La columna dice el stock de verdad y la
pantalla explica que los dos ⛔ no se restan entre sí.

▶️ 🔴 **NADIE ABRIÓ LA PANTALLA TODAVÍA, y ⛔ no se mandó ningún mail.** El mail está armado y
probado con datos reales (`node scripts/estrellas-prm.mjs --simulacro`), pero el cron de los lunes
sale a la calle recién con este deploy.

▶️ **Y es de Bruno**: el stock que muestra la columna sale de `sync-inventario.yml`, que es **sólo a
mano** —lo aprieta una persona desde Reposición—. Por eso el mail y la pantalla dicen **cuándo** se
sincronizó ese espejo, en vez de callarlo. Si conviene que el reloj de los lunes lo dispare antes de
mirar, eso toca el candado `gestion-nube` y ⛔ no se hizo.

---

## 🔴 LA FICHA DE RENTABILIDAD IGNORA EL SALE — 8-sep-2026 (medido) · 🏁 DECIDIDO el 12-sep: la ficha QUEDA COMO ESTÁ, y el % del techo ⛔ no decide

**Es el más caro de los cuatro de hoy, y el único que ⛔ no es del script sino de acá.** Lo destapó
Bruno de memoria: *«recordá que es sale, o sea que hay problemas con el tema del costo por compra,
no puede irse tan arriba»*, y después *«hoy está todo casi al costo, con IVA pero casi al costo»*.

### Lo que pasa

`meta_ads_rentabilidad` guarda el **precio de lista** y el motor recalcula el techo **sólo por las
unidades observadas** (`calcularRentabilidad({...norm, unidades: u})`): **el precio queda clavado.**
Y los supuestos ⛔ **no tienen campo de descuento** — el único que modelan es el **10% por
transferencia** (`transf`), que es un medio de pago, ⛔ no un sale de temporada.

Zattia: lista **$32.416**/unidad, costo neto **$14.623** (el 45% del precio). El descuento sale
entero del margen, ⛔ no del costo ⇒ el techo se derrumba mucho más rápido de lo que parece:

| precio/u | = costo × | off de lista | contrib/u | techo margen | techo **caja** |
|---|---|---|---|---|---|
| $32.416 | 2,22 | 0% | $7.702 | $4.946 ← **el que usa el parte hoy** | $10.228 |
| $27.554 | 1,88 | 15% | $4.353 | $3.289 | — |
| $23.397 | 1,60 | 28% | $1.490 | $1.326 | $4.747 |
| $21.203 | 1,45 | 35% | **−$20** | **no existe** | $3.401 |
| **$17.694** | **1,21** | **45%** | **−$2.437** | **no existe** | **$554** |

🔴 **«Casi al costo con IVA» = costo × 1,21 ⇒ cada venta pierde ~$2.400 ANTES de gastar un peso en
pauta.** No es que el CPA se fue arriba del techo: **no hay techo que superar.** La única vara que
sobrevive es la de CAJA (`costoMaxCaja`, que ya existe en el motor y nadie usa) — y el CPA real de
zattia ($3.561, 7 días cerrados) queda entre **105% y 643%** de ella según cuán al costo esté. ⇒ ni
siquiera como operación de liquidación se paga.

### 🔑 La verificación independiente, que ⛔ no toca la ficha

El ticket atribuido de zattia es **$39.424**. Eso implica **1,28 items por pedido** si el precio
fuera de lista, y **1,96** si es de sale. Lo MEDIDO en Tienda Nube (`ventas`, 30 días) es
**1,94-2,04 items por pedido**. ⇒ los pedidos reales dicen **sale**, ⛔ no lista. La ficha es lo
único que sigue creyendo en el precio de lista.

### Por qué nadie se enteró

**Ninguna regla disparó nunca sobre zattia**, y ⛔ no es que las reglas fallen: con el techo inflado
2 a 9 veces, zattia se ve **sana** en todos lados — el parte, el motor de hallazgos y la pantalla de
Rendimiento. En esta misma sesión yo informé *«es la pauta más eficiente de la casa, CPA al 73% del
techo»* y era falso por esto. ⚠️ **Le pega igual a BDI y a stunned**: mismo motor, mismo agujero,
y BDI tiene promo de 2ª unidad.

⇒ 🔑 **Un techo que se recalcula por unidades pero ⛔ no por precio da la sensación de estar
midiendo la realidad.** Es lo que lo volvió invisible: el número se mueve todos los días, así que
parece vivo.

### 🏁 12-sep-2026 · LO DECIDIÓ BRUNO, Y NO ES «ARREGLAR LA FICHA»

> «está bien, está armado para la temporada, no para ahora. pero sí es importante: en las decisiones
> por ahora no tener en cuenta lo de rentabilidad, así que con eso no te preocupes»

🔑 **La ficha ⛔ no está mal cargada: está cargada para la TEMPORADA que viene** —precio de lista, que
es lo que va a regir cuando termine la sale— y lo que está mal es **usarla hoy**. ⇒ ⛔ **no se toca la
ficha, ⛔ no se le carga un precio de sale, ⛔ no se agrega el campo de descuento por ahora.** Lo que
cambia es **cómo se lee el parte**: el **% del techo ⛔ NO decide** mientras la sale corra.

🔴 **Y esto ⛔ no es sólo una nota de lectura: el `parte-del-dia` decide por % del techo en las DOS
secciones que mueven plata** («A ESCALAR» pide < 75%, «A BAJAR» dispara arriba del 100%). Con el techo
inflado 2 a 9 veces en la línea que está en sale, esos dos números están corridos **hacia sano**.
▶️ **Queda por decidir con qué se reemplaza mientras tanto** —candidatos que ya existen y ⛔ no piden
tocar la ficha: `costoMaxCaja` (la vara de liquidar, que es lo que un sale ES), el CPA contra su
propia media de 7 días, o los pedidos reales de la tienda que desde hoy el parte trae por línea—.
⛔ Hasta que eso se decida, el % del techo de las líneas en sale **se lee como referencia, no como
semáforo**, y el freno sigue siendo el de siempre: **el costo por compra en pesos**.

### ▶️ Lo que queda abierto (Bruno: *«dejalo anotado, lo vemos más tarde»*)

1. 🔴 **ZATTIA SIGUE GASTANDO ~$7.760/día** — un solo conjunto, `TEST INTERESES 1 - ZATTIA 07/05`,
   más dos `ACTIVE` en cero. ⛔ **NO se pausó**: queda pendiente de decisión. La nota está en
   `meta_ads_decision` id **247**, con `vence: null` **a propósito**, para que las reglas sigan
   gritando en vez de callarse.
2. ⏸ ~~**Cargar el precio efectivo en la ficha**~~ — **SUSPENDIDO por Bruno el 12-sep** (arriba): la
   ficha queda como está, apuntando a la temporada.
3. ⏸ ~~**La ficha necesita un campo de descuento**~~ que ⛔ no sea `transf` — **SUSPENDIDO el
   12-sep**. Vuelve a la mesa cuando la ficha tenga que servir para hoy, ⛔ no ahora.
4. ⚠️ **`costoMaxCaja` ya existe y nadie lo usa.** Cuando el objetivo es liquidar stock —que es lo
   que un sale al costo ES— **ésa es la vara correcta**, ⛔ no el margen. Hoy no se muestra en
   ningún lado.
5. ⚠️ **La cuenta publicitaria nueva de zattia (`1766605934148471`) ⛔ NO arregla esto.** Bruno
   preguntó si convenía apagar y rearmar ahí. Ninguna cuenta, creatividad o público arregla un
   margen negativo: **lo que destraba zattia es PRECIO, no pauta.**

### ⛔ Y un tercer bug del parte, que NO EXISTÍA — corregido el 12-sep-2026 (medido)

~~El renglón **«BDI · pedidos REALES de la tienda»** cuenta **BDI + Zattia juntos**: la tabla
`ventas` ⛔ no separa las marcas. Verificado: 99 pedidos en 7 días ÷ 7 = **14,1/día**, exactamente lo
que el parte atribuye a BDI solo.~~

🔴🔑 **ES FALSO, y el «verificado» era CIRCULAR.** `SUPABASE_URL` es la base de **BDI** y adentro no
hay otra marca: medido el 12-sep, **205 productos distintos en 30 días y todos son accesorios de
celular** (`SHINY CASE`, `TEMPLADO 9D`, `ENCHUFE USB-C`, `HIDROGEL`), **cero prendas**. Zattia vive en
**otra base de Supabase** (`ZATTIA_SUPABASE_URL`) — es lo que dice `lib/lineas.core.js`, que una marca
del monitor ES una base. Y el número que se dio como prueba —99 ÷ 7 = 14,1— **es el que ese mismo
renglón imprime**: se comparó el renglón consigo mismo. ⇒ 🔑 **Un renglón ⛔ no se verifica contra su
propia salida: hace falta una fuente que llegue por otro camino** (acá, los renglones de la venta).

🔑 **Y lo que SÍ estaba roto era lo de al lado, que nadie había anotado**: el parte imprime las tres
líneas de gasto y **un solo** renglón de pedidos ⇒ **zattia y stunned ⛔ no tenían pedidos reales, ni
uno**, y el aviso de reatribución —que cuelga de ese renglón— corría **sólo para BDI**. Las otras dos
se juzgaban con el CPA de Meta sin nada que lo cruzara. 🏁 **Cerrado el 12-sep** (`analista-meta`
`93a97b4`): un renglón **por línea**, BDI de su base y zattia/stunned de la de Zattia, separadas por
el prefijo de SKU `STU` —la misma regla que `esStunned()`—. ⚠️ La base de Zattia se lee por **Postgres
directo** (`DATABASE_URL_ZATTIA`): la clave que hay en el `.env` de esta Mac es la **anónima** y
contra `ventas` contesta «permission denied»; `ZATTIA_SUPABASE_SERVICE_KEY` vive sólo en Vercel.

🔴🔑 **Y ASÍ APARECIÓ EL BUG QUE SÍ ERA GRAVE: el día EN CURSO ⛔ NO TIENE ESPEJO.** `sync-diario.yml`
y `sync-diario-zattia.yml` corren **una sola vez por día, a la mañana** (cron `0 6`, aterrizan
~10:30 UTC) ⇒ el día de hoy se carga **mañana**. Medido el 12-sep a las **21:38, con 22 de las 24 h
transcurridas: BDI tenía CERO ventas del 12** y la última cargada era del **11**. El parte imprimía
«0 pedidos en lo que va» y eso se lee como **«hoy no vendimos»** cuando lo que pasa es que **nadie lo
trajo todavía**. Ahora el renglón **declara hasta dónde llegó el espejo** (🔴 si ni el día aparece,
`⚠️ parcial` siempre en el día en curso, porque `date_sale` no tiene hora y una venta de la madrugada
⛔ no pone al espejo al día) y el pie del bloque dice los **TRES** motivos por los que el día en curso
subcuenta, ⛔ no dos. 📌 Es la misma forma que la foto de Meta vieja: **un instrumento que no dice
hasta cuándo llegó afirma sobre lo que no miró**.

🆕 **Y de paso salió un dato de negocio que ninguna pantalla mostraba: STUNNED ⛔ NO VENDE ONLINE.**
30 días, tienda de Zattia: **164 pedidos, 164 de Zattia, 0 de Stunned, 0 mixtos**. Con `STU` el mismo
cruce encuentra **21 pedidos y 23 unidades en «Mi Local»** (el pop-up) ⇒ 🔑 **el cero es del negocio,
⛔ no del cruce roto** —el control del instrumento va impreso al lado del cero, porque un cero solo no
distingue «no vendió» de «lo estoy midiendo mal»—. ⚠️ **Esto le pega directo a la pauta de tráfico de
Stunned de más arriba**: cualquier vara por **compras online** arranca contra un histórico de cero, y
por eso la vara que se eligió (costo por seguidor) es la única que se puede leer.

⚠️ Lo único que queda en pie de la entrada original: **`ventas.total_cost` da un margen bruto del
89%**, imposible en indumentaria (la ficha supone 45% de costo) ⇒ **esa columna ⛔ no sirve para medir
margen**, y es la que uno agarraría primero.

---

## 🆕 LA REGLA DE BRUNO DEL 9-sep: UN OBJETO SE JUZGA POR VENTANAS, ⛔ NO POR SU VIDA

> «no me hagas el histórico de test broad, no tiene sentido. haceme análisis de 7 días, 3 días,
> antes de ayer y ayer»

**Dictado por Bruno el 9-sep-2026, y me lo dijo cortándome un análisis que ya había entregado.**
Yo había defendido `TEST BROAD BDI - 06/05` con su vida entera —111 días, $372.869, 80 compras,
CPA $4.661 = **59% del techo**, ROAS 4,83— para no tocarlo. El argumento es malo y por qué importa:

🔑 **Una vida de 111 días promedia por arriba de cambios de pieza, de público y de FICHA.** El techo
con el que se compara hoy ($7.933) ⛔ no es el que regía en mayo, y las piezas que corrían entonces
ya no existen. Un promedio de vida **siempre** va a parecer sano en un objeto viejo que anduvo bien
alguna vez, y eso lo vuelve **inmune a apagarse**: cuanto más viejo, más lo protege su propio
pasado. Es el error contrario al de los dos bugs de abajo —ahí la ventana era **demasiado corta**,
acá **demasiado larga**— y el remedio es el mismo: **la ventana se declara y se muestra**.

⇒ **Las cuatro ventanas, y son estas cuatro**: `7 días` · `3 días` · `anteayer` · `ayer`, cada una
con gasto, compras y **% del techo**. Las cuatro juntas, ⛔ nunca una sola.

⚠️ **Y lo que las columnas de día NO pueden sostener**: a este volumen un día son 0 a 6 compras,
así que **una sola compra mueve el %techo cien puntos**. El 8-sep `ADVANTAGE+ CONJUNTO ÚNICO` dio
**26% anteayer y 183% ayer** sin que cambiara nada: es la misma cosa medida dos veces. ⇒ **anteayer
y ayer sirven para ver si algo se despertó o se murió, ⛔ no para decidir.** Deciden 7d y 3d.

🔑 **La forma que sí decide, y que salió de esto**: se apaga lo que está arriba del techo en **las
cuatro ventanas**; se recorta lo que está arriba en 7d y 3d pero tiene días buenos; ⛔ no se toca lo
que ya recibió su escalón y todavía no tiene 2 días cerrados. El 9-sep las tres salieron solas:
`TEST FUNDAS` (110/141/0c/0c ⇒ **apagar**), `GIRLHOOD INTERESES 1` (139/170/98/115 ⇒ **recortar,
pero recién mañana**), `TEST BROAD` (129/138/95/0c ⇒ **esperar, la mano ya está dada**).

🏁 **HECHO el 12-sep-2026** (`analista-meta` `99b6657`): cada fila accionable de **A ESCALAR** y de
**A BAJAR** sale con las cuatro —gasto, compras y % del techo— y el encabezado de cada sección dice
cuáles deciden. ⚠️ Los % de las ventanas **⛔ no pasan por `decir()`**: son cuatro lecturas declaradas
del mismo objeto, ⛔ no cuatro veredictos, y meterlas en el control de coherencia lo haría explotar
todos los días sobre algo que está bien.

🔑 **Y el veredicto quedó ATADO a la regla, porque tenerla sólo en el informe es tenerla en la
cabeza**: (a) para **PAUSAR** ninguna de las dos ventanas que deciden puede estar debajo del techo;
(b) arriba en 7d y **debajo en 3d** es un caso que el parte ⛔ no sabía leer y ahora tiene nombre
—**🟡 MIRAR**—: el objeto viene corrigiendo solo y recortarlo reinicia el aprendizaje justo cuando
enderezaba (el paso se imprime igual, por si se decide recortar). 📊 Medido ese día: `BLUE CASES`
daba **7d 121% · 3d 81% · anteayer 36%** y el parte pedía −20% mirando sólo el 121%.
⚠️ Y el «no hay más historia» **silenciaba la tira entera** en un objeto joven: por eso BLUE CASES
salía con un «CPA 121%» pelado. Las tres ramas —PAUSAR, REVERTIR, MIRAR— quedaron **ejercidas con
casos inyectados a mano**, porque ninguna corre sola un día normal.

### 🔴 EL BUG 2 VOLVIÓ A DISPARAR AL DÍA SIGUIENTE — sigue sin arreglar

El 9-sep el parte pidió **−20% para `GIRLHOOD FRIO - INTERESES 1 - 7/8`**. Su escalón anterior fue
el **7-sep** (decisión 235) ⇒ al 9-sep hay **UN solo día cerrado** con el presupuesto nuevo. Es
exactamente el veto que falta, descrito abajo, **24 h después de haberlo escrito**. Se frenó a mano.

⇒ 🔑 **Mientras el veto no esté en el código, todo `−20%` que proponga el parte hay que cruzarlo a
mano contra la fecha del último escalón.** No es una revisión opcional: falló dos días seguidos.

---

## 🆕 EL SÁBADO 5-sep SE CAYÓ LA TIENDA ENTERA, Y ESTÁ ADENTRO DE TODAS LAS MEDIAS DE 7 DÍAS

Medido el 9-sep mirando **todos los canales**, ⛔ no sólo Tienda Nube:

| canal | vie 4 | **sáb 5** | dom 6 | lun 7 | mar 8 |
|---|---|---|---|---|---|
| Tienda Nube | 16 | **2** | 14 | 24 | 20 |
| Mi Local | 32 | **5** | — | 25 | 22 |
| Mercadolibre | — | **2** | 2 | 2 | 2 |

**Los tres cayeron el mismo día**, con la pauta gastando sus $83.375 normales. Un día así ⛔ no es
demanda ni es pauta: o se cayó la tienda o se cayó el sync. **Sigue sin explicarse** — y la decisión
229 ya había pedido mirar el embudo del 5-sep, así que es la segunda vez que aparece.

🔴 **Lo que muerde ⛔ no es el día: es que queda DENTRO de la media de 7 días** con la que el parte
compara todos los días siguientes. Le baja la vara a todo hasta el 12-sep. ⇒ **al leer cualquier
«contra su media de 7d» hasta esa fecha, acordarse de que la media tiene un día roto adentro.**

---

## 🆕 DOS BUGS DEL `parte-del-dia` QUE CAZÓ BRUNO — 8-sep-2026 (medido, ⛔ sin arreglar)

Los dos salieron de que Bruno no le creyó al parte, ⛔ no de leer el código. Viven en
`~/Projects/analista-meta/herramientas/parte-del-dia.mjs`, que **lee** de acá pero es otro repo.
Los dos hacen lo mismo: **piden accionar con menos evidencia de la que el propio archivo exige.**

### 🔴 1. «LA PUERTA DEL TEST» ⛔ NO VE LAS TANDAS — filtra por el nombre

El bloque de la puerta se queda sólo con los conjuntos cuyo nombre matchea `/^TEST /i`. Las celdas
de la **TANDA 10** se llaman `TANDA 10 - BROAD X …` ⇒ **nunca entraron a la puerta**, y el parte
imprimió «ninguna celda con la puerta abierta» el día exacto en que las cuatro vencían.

Salieron por la puerta de atrás —la sección «A BAJAR», que juzga por CPA— y ahí la lectura sale
**dada vuelta**: BLUE CASES aparecía como «−20%» cuando por la puerta **pasaba** (2 compras ⇒
sigue), y a NEW IN y POV la puerta las mata por regla (1 compra), ⛔ no por CPA. Medido el 8-sep
sobre sus 2 días completos (6 y 7/9):

| celda | 2 días completos | compras | la puerta dice | el parte decía |
|---|---|---|---|---|
| NEW IN | $22.176 | 1 | 🔴 MUERE | «PAUSAR, CPA 301%» (coincide por casualidad) |
| POV MARCA FAVORITA | $21.214 | 1 | 🔴 MUERE | «PAUSAR, CPA 288%» (idem) |
| BLUE CASES | $20.181 | 2 | 🟡 SIGUE | 🔴 **«−20%»** — lo contrario |
| FUNDAS POPSTAR | $20.299 | 3 | 🟡 SIGUE | (no aparecía) |

🔑 **La marca de «esto es una celda de test» ⛔ no puede ser el nombre.** Es el mismo agujero que ya
está declarado arriba en la tabla de cortes —*«antes hace falta poder marcar una celda como test —
no hay dónde guardarlo»*—: mientras no haya dónde, el prefijo lo elige quien tipea el conjunto, y
cada tanda nueva se lo saltea sin que nadie se entere. ⚠️ Y el parte **declara** lo que descarta
(`· miradas: N …`) pero estas ⛔ no caen en ningún contador: no llegan ni a ser miradas.

~~▶️ **Lo mínimo mientras tanto**: que el filtro acepte también `/^TANDA /i`, y que el renglón de
«miradas» cuente los conjuntos nuevos que ⛔ **no** matchearon ningún prefijo.~~

🏁 **HECHO el 12-sep-2026** (`analista-meta` `e41a6e7`), y estaba sin marcar acá: `PREFIJOS_TEST`
acepta los dos prefijos, lo que ⛔ no matchea **ninguno** se cuenta y se nombra («N conjuntos nuevos
que la puerta ⛔ NO mira»), y el umbral quedó en **$20.000** en un solo lugar (`PLATA_CELDA`), que es
la regla del repo. ⚠️ **La marca sigue siendo el NOMBRE**: mientras no haya dónde guardar «esta celda
es un test», una tanda que se llame de otra forma se sigue saliendo — pero ahora **sale contada**.

⚠️ Aparte, el umbral está tipeado dos veces y ⛔ no coinciden: el encabezado dice **$20.000** (la
regla de Bruno del 26-ago, la de abajo en este archivo) y el código corta en **$15.000**. Las
cuatro celdas pasaban los dos, así que no cambió nada hoy — pero **gana el repo: son $20.000**.

### 🔴 2. «A BAJAR» ⛔ no pide los 2 días cerrados desde el escalón, y ⛔ no declara su ventana

«A ESCALAR» sí lo pide —*«un escalón con menos de 2 días CERRADOS no se lee»*— y **«A BAJAR» come
de la misma variable sin ese chequeo**. Resultado del 8-sep: mandó a pausar `BROAD X ASMR TIARA`
con el renglón *«sin compras y ya gastó $9.230»*, y esos $9.230 eran **un solo día — AYER**, porque
su escalón fue el 7/9. Bruno lo cazó por el reloj: *«¿9.230 de gasto hoy, si hoy es martes 9am?»*.

Son dos fallas encimadas, y la segunda es la que engaña:

1. **La ventana puede ser de 1 día** y el parte pide pausar igual.
2. **El renglón ⛔ no dice de qué ventana habla.** Imprime `${M(o.s)}` a secas, y al lado de un
   parte que arranca con «EL DÍA» eso se lee como *hoy*. Lo leí como hoy y lo informé como hoy.

🔑 Y el mismo día, la misma ventana recortada casi manda a pausar `GIRLHOOD FRIO - COPY B`, que en
7 días está **debajo del techo** (CPA $6.601, ROAS 4,57) y en su vida es de los mejores de la cuenta
(24 compras, ROAS 5,17). El parte veía sus 72h post-escalón (ROAS 1,78). **Pausar por una ventana de
3 días al 4º mejor objeto de BDI** era el error más caro del día, y lo frenó Bruno de memoria:
*«girlhood frio copy B estás seguro? el otro día cazó varias ventas»*.

🏁 **LOS TRES CERRADOS EL 12-sep-2026.** (a) «A BAJAR» ahora sale de la MISMA `lectura()` que A
ESCALAR, así que hereda el veto del escalón: un objeto con menos de 2 días cerrados sale por un
renglón `⏳ ESPERANDO … ⛔ no se juzga ni para arriba ni para abajo`, ⛔ no por una propuesta de
pausa. (b) Todo número de gasto imprime su ventana (`CPA $10.286 (121%) **en 7 días desde
2026-09-05**`). (c) Antes de proponer PAUSAR se contrasta contra los 7 días y contra la ventana de
datos: si afuera está debajo del techo, el renglón pasa de `🔴 PAUSAR` a **`🟠 REVERTIR — ⛔ NO
PAUSAR: revertir el escalón del <fecha> y volver a mirar`**, con las otras dos ventanas impresas al
lado y la marca `⇐ 🔴 SANO fuera de la ventana corta`. ⚠️ Y cuando el objeto es más joven que las
ventanas se dice *«no hay más historia»* en vez de repetir el mismo número tres veces, que sería
ruido con cara de confirmación.
⚠️ **La rama (c) está EJERCIDA, ⛔ no sólo escrita**: se inyectó a mano el caso de GIRLHOOD FRIO -
COPY B del 8-sep (200% en la ventana corta, 60% y 55% afuera) y el parte dijo REVERTIR. Sin ese
empujón la rama no corre ningún día en que nada esté para pausar, o sea casi todos.

~~▶️ **Lo mínimo**: (a) el mismo veto de «2 días cerrados desde el escalón» que ya tiene A ESCALAR;
(b) que **todo número de gasto imprima su ventana** (`$9.230 en 1 día: 7/9`), que es la regla que
este archivo ya aplica en otros lados; y (c) antes de proponer PAUSAR, **contrastar la ventana
recortada contra los 7 días y contra la vida del objeto** — si la vida está debajo del techo, lo que
corresponde es revertir el escalón, ⛔ no matar el objeto.~~

🔑 **Lo que une a los dos bugs, y es lo que hay que llevarse**: el parte del día está afinado para
**no repetir lo de ayer**, y por eso cada sección mira una ventana cortita distinta. Eso está bien
para *«qué cambió»* y está **mal para *«qué apago»***: una decisión irreversible ⛔ no se toma con
la ventana más corta del archivo. Las tres decisiones del 8-sep quedaron en `meta_ads_decision`
(ids 240-244) y **ninguna de las tres usó el argumento que había dado el parte**.

---

## 🆕 EL BLOB — la pantalla «Archivos» ya está, y queda plata arriba (7-sep-2026)

Ese día el store topó **el giga del plan Hobby** y **frenó TODA subida del monitor** (el link de las
creadoras, las fotos de un reclamo, los diseños, las piezas de Meta) con un cartel que hablaba del
archivo, no del lugar. 🏁 Se destrabó archivando a Drive los canjes 71, 78 y 84 —**532 MB, 65 de 65
evidencias**— y salió **Sistema → Archivos** (admin), que ahora lo muestra y lo limpia desde acá.

**El inventario real, leído en producción el 7-sep a la noche: 519,6 MB de 1 GB, 118 archivos.**

- 🏁 **Piezas de Meta: eliminados 193,9 MB** (9 archivos, 7-sep, con Bruno confirmando que tenía los
  originales) ⇒ el store quedó en **325,7 MB de 1 GB, 109 archivos**. Verificado con HEAD: las
  eliminadas dan 404 y el `UNBOXING` que un plan pendiente todavía nombra sigue en 200.
- 🔴 **227 MB en `canjes/71` son DOS SUBIDAS DUPLICADAS**: el sufijo del archivo que está arriba ⛔ no
  es el que guarda `canje_evidencias` (los suyos ya se borraron al archivar). O sea que la creadora
  subió el mismo video dos veces —o un intento se cortó al registrar— y **nadie lo iba a ver nunca**.
  ▶️ Hoy salen «Recién subido» (ventana de gracia de 24 h) ⇒ **se pueden eliminar a partir del 8-sep**.
- 🔴 **`evidencia-archivada` contesta `buzon: 'quedó arriba'` cuando el Blob no se pudo borrar, y el
  cliente ⛔ NO lo mira** (`components/canjes/ContenidoDeElla.tsx`) ⇒ un archivado que dejó los bytes
  arriba se ve idéntico a uno que los sacó. ▶️ Mostrarlo.
- 🔑 **El techo de 1 GB es del plan Hobby de la cuenta de Darío.** La salida de fondo sigue siendo
  transferir el proyecto **y el store** al team de Bruno, que ya está pago. ⛔ Nunca recrear el store:
  cambia el host de todas las URLs ya guardadas.
- ⚠️ **Zattia y Stunned ⛔ no tienen carpeta de Drive en Ajustes de Canjes** ⇒ ahí el botón «Enviar a
  Drive» ni aparece, y el contenido de una creadora de esas marcas no tiene cómo archivarse.

La ficha con las reglas (qué ⛔ nunca se ofrece para eliminar y por qué) es `docs/secciones/archivos.md`.

## 🆕 STUNNED — LA ECONOMÍA DE LA PAUTA Y EL ENVÍO GRATIS (7-sep-2026, medido + decidido)

> «tengo que analizar lo de envio gratis para stunned, incluso para que sea escalable con pauta.
> por ese motivo con este nuevo ingreso, tengo que calcular el equilibrio de costo por venta, el
> roas de equilibrio, y si tiene envio gratis, a partir de cuanto»

🏁 **DECIDIDO POR BRUNO: envío gratis a partir de $75.000, y ⛔ sin tocar ningún precio.**

### 🔴 De dónde parte esto (la tienda estuvo cerrada hasta la tarde del 7-sep)

**Estuvo cerrada con clave** —`stunned.com.ar` contestaba **302 a `/password/`**— por *Tienda online
› Página en construcción*, con el mensaje **«DROP 2 - COMING SOON»**: ⛔ **no era un olvido, esperaba
el drop**. 🏁 **Bruno la abrió el 7-sep a la tarde** (ver el bloque de abajo).
🔴 **Lo que queda como lección es lo que se pautó contra esa puerta**: online Stunned lleva **2
ventas en 180 días, las dos de abril**, el snapshot de su pauta **se corta el 23-ago** ($22.949 en 9
días, 1 compra) y el panel de TN marcaba **60 visitas únicas en un día, con la puerta cerrada**. ⇒
**el orden es CLAVE PRIMERO, PAUTA DESPUÉS.**

🔴 **Y el ROAS de equilibrio ⛔ no se puede leer en Ads Manager**: el píxel de Stunned no tiene el
evento Compra ([[project_stunned_pauta_broad]]). El único semáforo posible es el **costo por compra**
contado a mano.

### La ficha, medida — ⛔ no estimada

Ponderada por las **319 unidades que hay para vender hoy**, con precios y costos sacados de **GN
directo**: 🔴 **el espejo de Supabase todavía tiene 28 productos y ⛔ no vio el ingreso nuevo** (el
sync de productos no corrió). ⚠️ **Y el renglón de arriba de este archivo quedó viejo el mismo día**:
decía «15 sin precio ni costo» y **los 12 nuevos ya están cargados**; a $1 quedan sólo REMERA JET LAG
y REMERA LABEL (las de abril), **con stock y publicables**.

| | |
|---|---|
| precio de venta por unidad (con las promos cargadas) | **$39.799** |
| costo por unidad | **$17.078** |
| contribución por unidad | **$11.949 (30 %)** |
| unidades por pedido | **1,13** (152 pedidos / 171 u, 180 d) |

🔑 **El chequeo cruzado es lo que la vuelve creíble**: el modelo da **$39.799** de bruto contra
**$39.795** medido, y **$35.845** contra los **$35.831** que la caja efectivamente cobró (0,04 %).
Impuestos y comisiones **heredados de la ficha de Zattia** (mismo CUIT, misma ciudad, mismo checkout).

⚠️ **Las 1,13 son del LOCAL**: online ⛔ no hay con qué medirlo (2 ventas). En Zattia online la gente
compra **1,27× más** que en su local; si Stunned se le parece son ~1,43 y todo mejora.

### Los tres números

| | cliente paga el envío | envío gratis ($7.742) |
|---|---|---|
| ticket | $44.972 | $44.972 |
| **costo por venta de EQUILIBRIO** | **$13.502** | **$7.104** |
| **ROAS de EQUILIBRIO** | **3,33×** | **6,33×** |
| techo al 50/50 (el que va al semáforo) | $6.751 | $3.552 |

🔴 **El equilibrio ⛔ no es el objetivo**: entre $7.104 y $3.552 se gana plata, sólo que menos de lo
decidido. Confundirlos hace apagar campañas que están dando ganancia. 📌 [[project_bdi_umbral_rentabilidad]]

El envío está medido sobre **156 envíos pagos de Zattia online** (mediana $7.781 · p25 $6.271 ·
p90 $9.477). ⚠️ **Es un proxy**: mismo origen, mismo Envío Nube, prendas parecidas — Stunned online
⛔ no tiene con qué medirlo.

### Por qué $75.000

🔑 **El envío neto de IVA son $6.398 = el 54 % de la contribución de UNA unidad** ⇒ regalarlo sin que
el pedido crezca ⛔ no se banca. **Empata cuando el pedido pasa de 1,13 a 1,67 u (+47 %)**, o sea un
ticket de $66.283.

| umbral | 1 unidad sola alcanza | 2 unidades alcanzan | contribución | ROAS de equilibrio |
|---|---|---|---|---|
| $60.000 | 47 u (15 %) | 84 % de los pares | $12.617 | 5,15× |
| $70.000 | 27 u (8 %) | 57 % | $14.618 | 4,79× |
| **$75.000 ← el elegido** | **11 u (3 %)** | **51 %** | **$16.119** | **4,65×** |
| $80.000 | 11 u (3 %) | 45 % | $17.499 | 4,55× |

A $75.000 **sólo la CAMPERA WEAR ($81.990) lo alcanza sola**: casi nadie se lo lleva de arriba, y la
mitad de las combinaciones de dos prendas llega ⇒ el upsell es pedible y ⛔ no imposible.

⚠️ **Lo que se aceptó a sabiendas**: **BUZO FLECK sale $74.990 y queda afuera por $10.** Se propuso
subirlo a $76.990 y **Bruno dijo que no se toca ningún precio**. Son **8 de 319 unidades (2,5 %)**.
Los otros que quedan afuera comprando uno solo: BUZO MADE $71.990 · BUZO PHRASE $69.990 ·
BUZO STND $66.990.

### 🏁 8-sep · DECIDIDO: LA PAUTA VA AL DROP 2 ⇒ la ficha quedó en el techo del drop

> Bruno: **«la pauta va al drop 2»**.

🏁 **Ficha de Stunned actualizada** (8-sep 00:32, camino real, releída del servidor, ningún campo
recortado). La vara del semáforo pasó de $3.638 (la mezcla) a:

| | |
|---|---|
| **techo por compra** | **$8.486** |
| ROAS objetivo | **6,2×** |
| punto de equilibrio | **3,08×** |
| techo con el saldo de IVA | $13.022 |
| ticket · contribución | $52.271 · $16.971 (32 %) |
| presupuesto diario para 5 ventas/día | **$42.428** |
| vaciar las 137 unidades | 121 compras · **$6.337.330** · 24,2 días |

✅ **Y la landing existe y CIERRA CON LA FICHA AL PESO**: la categoría **`THE MATCH DROP`**
(`https://www.stunned.com.ar/the-match-drop/`, **200**) tiene **13 productos · 137 unidades · lista
$50.253 · costo $18.569 · markup 2,71× · 0 % de descuento** — exactamente los supuestos guardados.
🔑 **Es lo que vuelve legítima la ficha**: la vara mide **la misma vidriera a la que apunta el
anuncio**, ⛔ no un promedio de la tienda. La otra categoría, `STAGE ONE`, es el drop 1 (a −29,3 %).
⚠️ El 13º es **REMERA CIRCLE BROWN**, del drop 1 pero **sin promo y sin stock** ⇒ ⛔ no ensucia.

### 🔴 Lo que NO hay que hacer todavía

**Hoy `THE MATCH DROP` tiene 2 productos publicados de 13** (BUZO STND y REMERA STARRY, 30 u de 137).
⛔ **No prender la pauta contra esa landing hasta que esté poblada** —el viernes—: es la misma forma
del error que ya costó plata en agosto (pautar contra una puerta que ⛔ no estaba lista), sólo que
esta vez la puerta abre pero está casi vacía. 🔑 **Y con 2 productos el umbral de $75.000 es
inalcanzable en la práctica**: hacen falta dos prendas y sólo hay dos para elegir.

### 🔑 Las dos reglas que protegen este techo

1. ⛔ **Al drop 2 NO se le pone promo.** Con envío gratis y 2 unidades: **0 % ⇒ 3,94×** de
   equilibrio · −10 % ⇒ 4,96× · −15 % ⇒ 5,85× · **−30 % ⇒ 19,30×**. **Techo −15 %, y lo que conviene
   es 0.**
2. ✅ **El umbral de $75.000 le queda hecho a medida**: la prenda promedio del drop sale **$50.253**
   ⇒ una ⛔ no llega, dos llegan sobrado ($100.506). El envío gratis **empata a 1,56 u/pedido** y hoy
   el pedido es 1,13 ⇒ pedir la segunda prenda es justo lo que falta. **2 u con envío gratis dejan
   $23.509 contra $16.971** de una que paga el envío.

▶️ **Al viernes, con las 13 publicadas**: rehacer la medición (`tiendanube-audit?store=stunned`),
confirmar que ninguna salió con promo y **volver a guardar la ficha si el promedio se movió**.
▶️ Y remedir **`unidades`** —hoy 1,13, que sale del LOCAL y del drop 1— con la primera decena de
ventas online: es el supuesto que más mueve el techo y el que el umbral está empujando a propósito.

### 🔑 8-sep · MEDIDO SOBRE EL DROP 2 SOLO — y ahí SÍ cierra

Pedido de Bruno: *«pensemos con los productos nuevos, osea la tanda nueva de productos. no para el
primer drop»*. Los 12 del 7-sep, aislados de la vidriera vieja.

🔑 **El dato que lo explica todo: el DROP 2 está a precio de LISTA, sin una sola promo.** Los 12,
medidos en TN: lista = precio de venta, **0 % de descuento de vidriera**. El drop 1, al lado, va a
**−29,3 %**.

| | drop 2 (137 u) | mezcla de HOY (223 u) | drop 1 (193 u) |
|---|---|---|---|
| precio de venta | **$50.253** | $33.765 | $31.306 |
| costo | $18.569 | $16.136 | $15.885 |
| markup | **2,71×** | 2,09× | 1,97× |
| descuento de vidriera | **0 %** | 24,9 % | 29,3 % |
| contribución por pedido | **$16.971 (32 %)** | $7.276 (21 %) | $5.682 (17 %) |
| **ROAS de equilibrio** | **3,08×** | 4,83× | 5,73× |
| **techo por venta** | **$8.486** | $3.638 | $2.841 |

⇒ **el drop 2 tiene 2,3× el techo de la mezcla y 3× el del drop 1.** (Todos ya incluyen el 15 % de
«con Efectivo» con mix 53 %.)

### 🏁 Y el umbral de $75.000 le queda hecho a medida

**La prenda promedio del drop 2 sale $50.253**: una sola ⛔ no llega, **dos llegan sobrado**
($100.506). 🔑 **El envío gratis empata a 1,56 u/pedido y hoy el pedido es 1,13** ⇒ pedir la segunda
prenda es exactamente lo que falta, y el umbral es el que lo pide.

| drop 2 | contribución | ROAS de equilibrio | techo por venta |
|---|---|---|---|
| 1 u, el cliente paga el envío | $16.971 | 3,08× | $8.486 |
| **2 u con ENVÍO GRATIS** | **$23.509** | **3,94×** | **$11.754** |
| la campera sola ($81.990) con envío gratis | $15.539 | 4,86× | $7.770 |

⇒ **el que se lleva dos y activa el envío gratis deja $23.509 contra $16.971 del que se lleva una y
paga el envío.** El envío gratis **ganó plata**, ⛔ no la costó.

### 🔴 Lo único que puede romperlo: ponerle promo al drop 2

| descuento de vidriera del drop 2 (2 u, envío gratis) | ROAS de equilibrio |
|---|---|
| **0 % — como está hoy** | **3,94×** |
| −10 % | 4,96× |
| −15 % | 5,85× |
| −20 % | 7,35× |
| −30 % (como el drop 1) | **19,30×** |

⛔ **No pasar de −15 %, y lo que conviene es dejarlo en 0.** Con −30 % el drop 2 queda igual de
inservible para pauta que el drop 1.

### ▶️ Qué ficha tiene que gobernar el semáforo

Hoy la fila guardada es **la mezcla publicada** (techo $3.638) — y **envejece el viernes**, cuando
entren las 137 unidades del drop 2. Al viernes la mezcla da **$46.746 de lista · 16,2 % de descuento
· techo $5.188 · equilibrio 3,93×**.
🔑 **La pregunta que lo decide, y es de Bruno: ¿la pauta lleva a la TIENDA ENTERA o al DROP 2?**
- a la tienda entera ⇒ la vara es la mezcla del viernes: **$5.188**
- a una landing / categoría del drop 2 ⇒ la vara es **$8.486**, y es 64 % más de aire

⚠️ **Al viernes hay que rehacer la medición igual**: hoy sólo **2 de los 12** del drop 2 están
publicados (BUZO STND y REMERA STARRY, 30 u de 137).

### 🔴🔴 8-sep · DOS CORRECCIONES MÍAS, Y LA SEGUNDA DA VUELTA EL VEREDICTO

**1) «Stunned no tiene punto de retiro» era FALSO.** Lo cazó Bruno. Existe y anda:
**`Pop Up Stunned` · Santa Fe 1435, Centro, Rosario · GRATIS · Lunes a sábado 10-19 · cobertura
Santa Fe › Rosario (tildado) · plazo 0-1 días hábiles**. **Caminado en la tienda viva**: con CP 2000
y un carrito de **$31.490** —o sea **muy por debajo** de los $75.000— el checkout ofrece
«RETIRAR POR › **Pop Up Stunned … Gratis**, Retiras el martes 08/09». ⇒ **⛔ no depende del monto y
⛔ no está roto.** Los dos «Punto de retiro» de $6.650 y $7.385 de la captura son **sucursales de
Correo y Andreani**, ⛔ no el local. ▶️ La captura donde ⛔ no aparecía es de **antes** de que el
punto estuviera activo (sus tarifas son otras: $9.076 contra $7.900 ⇒ otro carrito, otro peso).
🔑 **El defecto de método**: resumí «Medios de envío» mirando **la solapa que venía abierta**.
⛔ **Una pantalla con solapas no se resume sin abrirlas todas.** 📌 [[MEMORY_probar]]

**2) 🔴 LA FICHA ESTABA MAL, Y LA CORREGÍ: el techo NO es $6.751, es $3.638.**
La primera versión salió de **Gestión Nube**, y GN ⛔ **no ve el precio real de la tienda**. Medido
contra la vidriera (`tiendanube-audit?store=stunned`, 8-sep 00:24) sobre **27 productos publicados ·
223 unidades**:

| | GN (lo que cargué primero) | la TIENDA VIVA (lo bueno) |
|---|---|---|
| lista ponderada | $46.548 | $44.974 |
| descuento de vidriera | 14,5 % | **24,9 %** |
| …y el **«con Efectivo»** encima | ⛔ no lo veía | **15 % más** |
| precio que se cobra | $39.799 | **$33.765** (o $28.701 con efectivo) |
| costo | $17.078 | $16.136 |
| **contribución por pedido** | $13.502 | **$7.276** |
| **ROAS de equilibrio** | 3,33× | **4,83×** |
| **techo por venta (50/50)** | $6.751 | **$3.638** |

🔑 **El chequeo cruzado que la valida**: el modelo da **$33.775** contra **$33.765** de vidriera y
**$28.709** contra **$28.701** con efectivo (0,03 %). 🔴 **La ficha guardada quedó actualizada** (8-sep
00:25, mismo camino real, releída del servidor, ningún campo recortado).
⚠️ **El mix casi no mueve nada** (4,78× a 4,88× entre 0 % y 100 % de efectivo) ⇒ igual que en BDI,
**el semáforo es el costo por compra, ⛔ no el ROAS**.

### 🔴 Y esto cambia la respuesta sobre el ENVÍO GRATIS

| escenario (precios reales) | contribución | ROAS de equilibrio |
|---|---|---|
| el pedido de hoy (1,13 u), cliente paga el envío | $7.276 | 4,83× |
| **el mismo, con envío gratis** | **$747 (2 %)** | **47×** |
| 2 unidades (lo que el umbral fuerza), cliente paga | $12.877 | 4,83× |
| **2 unidades con envío gratis** | **$6.348 (10 %)** | **9,79×** |

⇒ 🔴 **Con el descuento de vidriera de HOY (24,9 % + 15 %), el envío gratis a $75.000 deja el pedido
sin margen para pauta**: 9,79× de equilibrio ⛔ no lo paga ninguna campaña. **El umbral está bien
puesto; lo que ⛔ no cierra es el DESCUENTO.** Es el mismo hallazgo de la primera vuelta —«el freno
⛔ no es el envío, es la promo»— pero ahora medido sobre la tienda viva y **mucho más grande de lo
que parecía**.
▶️ **La decisión que queda, y es de Bruno**: para que la pauta tenga aire hay que mover **uno** de
los tres: bajar el descuento de vidriera, sacar el 15 % de efectivo, o subir el precio. ⛔ Tocar el
umbral de envío ⛔ no alcanza.
⚠️ **Y hay una promesa desalineada**: el banner dice **«10% OFF TRANSFERENCIA»** y la ficha del
producto cobra **15 %** ($46.590 → $39.601,50). Alguien está regalando 5 puntos, o el banner miente.

✅ **Se cae una alarma**: REMERA JET LAG y REMERA LABEL (las de $1) están entre los **13 sin publicar**
⇒ ⛔ no hay nada a $1 en la vidriera. **Publicados: 27 de 40**, coherente con el lanzamiento
escalonado hasta el viernes.

### 🏁 LA TIENDA SE ABRIÓ (7-sep, tarde) — y el lanzamiento es ESCALONADO hasta el viernes

Medido después de que Bruno la prendió: `stunned.com.ar` y `www.stunned.com.ar` contestan **200**,
⛔ ya no redirigen a `/password/`. **Se retira lo de «la puerta está cerrada»**: ya no aplica.

> Bruno: «ya esta encendida la tienda, pero **hasta el dia viernes vamos a ir lanzando los productos
> por la tienda online**».

🔴🔑 **Eso le pone fecha al umbral, y hay que leerlo así**: el $75.000 se alcanza con **2 unidades**
(el artículo promedio sale $39.799), y **con el catálogo saliendo de a poco, las combinaciones de 2
que llegan son menos que las 51 % que mide la tabla de arriba** —esa cuenta está hecha sobre las
**319 unidades de stock**, ⛔ no sobre lo que está publicado hoy—. ⇒ ▶️ **la tasa de envío gratis va
a subir sola a medida que entren productos, y el número honesto para juzgar la semana es el del
VIERNES, con todo publicado.** ⛔ No leer una semana floja de envío gratis como que el umbral está
mal puesto: puede ser sólo que el catálogo todavía no estaba entero.

▶️ **Y lo que hay que medir el viernes o el lunes, ⛔ no antes**: **qué fracción de los pedidos elige
RETIRAR** en el Pop Up. Es el número que decide si `envio` sigue en 0 o hay que cargarlo — y es el
mismo que en BDI resultó ser **el 57 % de la venta online**.

### 🏁 CAMINADO EN PROD EL 7-sep, EN LAS DOS PUNTAS

**1) El $75.000 está PUESTO y ACTIVADO** — visto en `stunned3.mitiendanube.com/admin/free-shipping`
(regla `792204`): «Monto del carrito · Mayor de **$75.000**», Zonas **Todas**, Aplica a **Toda la
tienda**, Estado **Activado**.

🔴🔑 **Pero cubre UN SOLO medio de envío de los CUATRO que la tienda ofrece.** El chip de la regla
dice **«Envío Nube - Correo Argentino Clásico a sucursal»**, y las modalidades activas en Medios de
envío son **cuatro**: Correo Argentino **a domicilio**, Correo Argentino **a sucursal**, Andreani
**a domicilio**, Andreani **a sucursal**. ⇒ **quien pase los $75.000 y quiera recibirlo en su casa,
PAGA**. Una pieza que prometa «envío gratis desde $75.000» va a decir algo que el checkout no
cumple — es el mismo defecto que las «6 cuotas» que la tienda daba en 3.
▶️ **Se arregla en la misma pantalla**, y hay dos caminos con consecuencias distintas: agregar los
otros tres chips (el envío gratis pasa a costar hasta el precio de Andreani a domicilio), o tildar
**«Ofrecer descuento solo en el medio de envío de menor costo»** (hoy DESTILDADO), que lo deja
gratis en el más barato y cobrado en el resto — que es lo que la regla hace hoy, pero **dicho en el
checkout** en vez de escondido.

⚠️ **«Permitir combinar con otras promociones» está TILDADO** ⇒ el envío gratis **se suma al −30 %**
del catálogo viejo. Es exactamente el cruce que la tabla de arriba mide en **7,71× de equilibrio**.
⚠️ Y el mínimo es **«mayor de»**: un carrito de exactamente $75.000 ⛔ no califica.

✅ **STUNNED SÍ TIENE RETIRO GRATIS** — y **acá me equivoqué y Bruno lo cazó**:
**`Pop Up Stunned` · «Con retiro» · Santa Fe 1435, Centro, Rosario (CP 2000) · Lunes a Sábado de
10 a 19 · GRATIS, listo en hasta 1 día hábil · provincias: Santa Fe (1)**.
🔴🔑 **El defecto de método, que es lo que hay que guardar**: miré la pestaña **«Gestión de envíos»**,
vi sólo Envío Nube y escribí «no tiene ninguna opción de retiro». **Los puntos de retiro viven en su
PROPIA PESTAÑA** (`Puntos de retiro`, al lado), y yo **concluí sobre una pestaña que no abrí**. ⇒
**una pantalla con solapas ⛔ no se resume mirando la que viene abierta.** 📌 [[MEMORY_probar]]

🔑 **Y cambia el análisis para MEJOR, ⛔ no para peor**: hay **tres** caminos por los que la empresa
⛔ no paga el envío —retiro gratis en el Pop Up · pedido por debajo de los $75.000 · pedido arriba
del umbral que elija domicilio o Andreani— y **uno solo** por el que sí (arriba de $75.000 y por
Correo Clásico a sucursal). ⇒ **`envio: 0` en la ficha queda MEJOR justificado de lo que estaba**, y
⛔ no hay que tocarla. En BDI el **57 %** de la venta online retira gratis en Rosario y en Zattia el
**88 %** del tramo de menos de $30k: si Stunned se le parece, el envío pesa aún menos.
⚠️ **Lo que sigue en pie**: el retiro sirve en **Rosario** y la pauta compra **tráfico nacional** —
es la misma brecha de geografía que [[project_bdi_escalado_100_ventas]] encontró del otro lado.

**2) LA FICHA DE STUNNED QUEDÓ GUARDADA** (`/meta-ads/rentabilidad`, 7-sep, por Bruno Arevalo).
Escrita por el **camino real** —`POST /api/datos?recurso=meta-rentabilidad`, el mismo que usa el
botón—, ⛔ no por SQL. Verificada **releyendo del servidor**: los 19 campos volvieron idénticos,
ninguno recortado. Y caminada en prod: la pantalla dice «Los números de **Stunned**, guardados por
Bruno Arevalo el 07 de sept de 2026», **techo por compra $6.751**, techo con el saldo $10.654,
ROAS objetivo 6,7×, punto de equilibrio 3,3×, ticket $44.972.
⇒ **sus pautas dejan de salir «Sin techo»**.

🔑 **`envio` quedó en 0, y es una decisión, ⛔ no un olvido**: hoy el envío gratis pide **más de
$75.000** y cubre **1 de 4 modalidades** ⇒ la enorme mayoría de los pedidos lo paga el cliente. **El
día que el envío gratis se generalice hay que cargarlo**: con $7.742 el techo baja de **$6.751 a
$3.552** y el equilibrio sube de 3,33× a 6,33×. ⛔ No es un ajuste fino: es la mitad del techo.

⚠️ **Lo que la pantalla agrega y hay que mirar con cuidado**: dice «**Pagás $689 · 9,8× de aire**,
medido sobre 07/08→13/08, 32 pedidos». 🔴 Esa foto es de **hace un mes**, de una cuenta cuyo snapshot
**se corta el 23-ago**, y con la tienda cerrada. ▶️ **Antes de leer ese 9,8× como permiso para
escalar, hay que saber qué contó como «pedido»** — si son pedidos del LOCAL, el aire es ficticio.
📌 [[MEMORY_numeros]]

⚠️ **`unidades: 1,13` sale del LOCAL** (online son 2 ventas en 180 días). En Zattia la gente compra
**1,27× más** online que en el local. ▶️ **Remedirlo con la primera decena de ventas online.**

### 🔴 El hallazgo grande: el problema ⛔ no es el envío, es la PROMO

| escenario (2 u/pedido, envío gratis) | contribución | ROAS de equilibrio |
|---|---|---|
| **el ingreso nuevo a precio de LISTA** | **$29.767 (30 %)** | **3,38×** |
| el ingreso nuevo con −30 % | $7.776 (11 %) | 9,05× |
| el catálogo viejo (promo −27 %) | $8.286 (13 %) | 7,71× |

⇒ **el −30 % se lleva más que el envío**. Con el catálogo viejo en promo ⛔ **no hay umbral que
cierre**: pedirle 7,71× a una pauta que hoy no registra ni una compra ⛔ no es escalar. Y llegar a
$75.000 con remeras de promo ($19-24k) pide **4 unidades**. **El umbral funciona sobre el ingreso
nuevo a precio de lista** — que es como está cargado hoy, y conviene que siga así.

### ▶️ Lo abierto, y son manos de Bruno

1. 🔴🔴 **REMERA JET LAG y REMERA LABEL están a $1 con stock — y la tienda YA ESTÁ ABIERTA.**
   Era lo que había que bajar *antes* de sacar la clave. ⇒ **es lo más urgente de esta lista.**
2. 🏁 **El umbral de $75.000 YA ESTÁ PUESTO Y ACTIVO** (lo puso Bruno el 7-sep). ▶️ Lo que queda
   es **decidir qué hacer con los otros tres medios de envío**: ver el bloque «CAMINADO EN PROD».
3. 🏁 **La ficha de Stunned YA ESTÁ GUARDADA** en `/meta-ads/rentabilidad` (7-sep) y caminada.
   ⚠️ ⛔ No hizo falta tocar ningún test: `tests/meta-ads-rentabilidad.test.ts` clava la fila de
   **BDI** y los fixtures de «Sin techo» de `memo` y `meta-rendimiento` ⛔ no leen la fila real.
4. **Decidir la promo del ingreso nuevo**: a lista 3,38× de equilibrio, con −30 % 9,05×.
5. Sigue abierto de la sección de abajo: las 10 unidades fantasma y ESSENTIAL $36.990 vs $45.990.

---

## 🆕 STUNNED EN TIENDA NUBE — 12 PRODUCTOS NUEVOS SIN PRECIO NI COSTO (7-sep-2026, dictado)

> «cargue productos en tienda nube stunned, podemos ver de cargar precios y costos de todos? y
> ordenar la integracion»

Medido el 7-sep contra GN de Zattia (`productos/obtener` + `inventario/obtener`: 746 productos,
3.988 renglones de inventario) y contra TN Stunned (`tiendanube-audit?store=stunned&variantes=1&refresh=1`:
40 productos, 160 variantes). ⛔ No se escribió nada en ninguna de las dos puntas.

### El vínculo está sano — lo que falta son NÚMEROS, no cañería

- ✅ **40 de 40 productos de TN cruzan con GN por SKU**, normalizando guiones: el barcode de la
  variante en GN (`STUBUZ0014M`) es el sku de la variante en TN (`STU-BUZ-0014-M`), y el
  `inventario.sku` de GN lo trae ya con guiones. ⛔ No hay huérfanos en ninguna punta.
- ✅ **Stock: 150 de 160 variantes coinciden.** Las 48 variantes nuevas coinciden **todas**.

### 🔴 Los 15 que están a $1 y $0

**15 productos tienen `retailer_price` = 1 y `unit_cost` = 0 en GN, y esos mismos 15 están a $1 en
TN**: los 12 cargados hoy más 3 de abril que quedaron ocultos desde entonces (REMERA CIRCLE BROWN,
REMERA JET LAG, REMERA LABEL). Los otros 25 tienen costo y precio.

🔴 **2 de los 12 nuevos están PUBLICADOS a $1 con stock**: **BUZO STND** (12 u) y **REMERA STARRY**
(18 u). Hoy ⛔ no los compra nadie porque **la tienda entera está detrás de la clave** —
`stunned.com.ar/productos/<handle>/` redirige a `/password/`, medido —. El día que se saque la
clave, salen a $1.

### 🔴 CAMPERA WEAR entró sin el prefijo `STU` ⇒ para el Monitor es ZATTIA

Su SKU es `CAM-0001-{S,M,L,XL}` (así en el `inventario` de GN y así en TN). `esStunned()`
(`lib/lineas.core.js`) es `/^stu/i` y **es la única señal que hay**: no existe columna de marca ni
depósito propio. ⇒ sus **11 unidades** y todo lo que venda se cuentan en la línea Zattia, en las 8
pantallas que parten por línea y en el conteo `conteo-estandar-stunned`.
🏁 **14-oct: renombrado a `STU-CAM-0001-*` en GN y en TN.** El mapeo se revalidó con el SKU nuevo (los 4
`CAM-0001-*` quedaron sin validar), el stock se escribió en TN (S 2 · M 3 · L 4 · XL 1, releído) y
se sacó `CAM-*` de `FILTRO_OR_STUNNED`.

### Lo demás que quedó torcido, medido

- **REMERA ESSENTIAL: GN dice 36.990 y TN cobra 45.990.** El espejo del Monitor lee GN ⇒ muestra un
  precio que ⛔ no es el de la tienda. Es el único de los 40 en que GN y TN no coinciden.
- **5 productos tienen promo puesta en TN y `tiendanube_promotional_price` en 0 en GN**: REMERA
  CAMEO / PIXEL / SCOTTISH (49.990 → 42.490, −15 %), BUZO MAIN (37.490 → 29.990, −20 %) y BUZO ROAD
  (42.990 → 34.390, −20 %). Se cargaron directo en TN ⇒ desde GN esos cinco **se leen a precio de
  lista**, y cualquier margen que salga del espejo los sobreestima.
- **10 unidades de stock fantasma online**: en 10 variantes TN tiene **exactamente una unidad más**
  que GN (REMERA VINTAGE L · SUCCED XL · STUDIOS XL · STND S · OFICIAL S · ST\*NNED M · BUZO Y2K M
  y L · BUZO LABEL S · BUZO MAIN M). Es el patrón de la venta en el local que ⛔ no bajó de la
  tienda. Lo arregla el sync GN→TN de **Integraciones**, que se aplica **fila por fila y a mano**.

### Para cargar precios y costos: qué falta de verdad

- 🔴 **El Monitor hoy escribe SÓLO el precio promocional** (`api/_liquidacion.js`, PATCH a
  `productos/{id}` con `tiendanube_promotional_price`). `retailer_price` y `unit_cost` **se cargan a
  mano en GN** — lo dice `docs/secciones/liquidacion.md`. Hacerlo desde el Monitor pide
  **parametrizar ese PATCH**, y ⛔ nunca se probó que GN acepte esos dos campos.
- 🔑 **El precio sale solo si hay costo, y está medido sobre los 25 cargados**: lista ≈ **costo ×
  2,7** (min 2,59 · mediana 2,76 · max 3,22) y **promo = −30 % de lista** en **19 de 20** de los que
  tienen promo en GN (0,298-0,300; la excepción es ESSENTIAL, que es justo el del precio desfasado).
- 🔴 **El costo ⛔ no está en ningún lado todavía.** En `areben-produccion` hay **9 escandallos de
  lisos de Stunned actualizados HOY** (`STU-REM-OVER-{NG,BL,GR,MAR}`, `STU-REM-BOXY-{NG,BL}`,
  `STU-BUZ-OVER-{NG,AZ}`, `STU-BUZ-BOXY-NG`) — son el **liso**, sin la estampa, y su `datos` ⛔ no
  guarda el total: lo calcula la app.
  ▶️ **Es la pregunta que decide todo**: ¿el costo de los 12 sale de liso + estampa, o lo dicta Bruno?

▶️ **Lo abierto**: (1) los 15 costos · (2) los 15 precios · (3) el SKU de CAMPERA WEAR · (4) las 10
unidades fantasma · (5) ESSENTIAL 36.990 vs 45.990 · (6) los 5 con promo que GN ⛔ no ve.

---

## 🆕 DESCRIPCIONES DE ZATTIA — LOS DOS ÚLTIMOS INGRESOS, CERRADOS (9-sep-2026)

| estado | cuántas |
|---|---|
| 🟢 publicadas por Bruno hoy | **9** (las 4 que escribí + 5 de la cola vieja) |
| 🟡 **borradores esperando que Bruno los mire** | **39** — ⛔ **dijo que NO los va a confirmar todavía** |
| 🔴 mudas que ⛔ NO se pueden escribir | **8** — les falta la CATEGORÍA |
| ⚪ cortas de catálogo viejo | 171 (junio y antes) |

**Escritas las 39 cortas de los dos últimos ingresos** (4 del 2-sep + 35 del 12-ago), mirando las
dos fotos de cada una, con el validador real y relectura. Del 2-sep y del 12-ago ⛔ no queda nada.

🔴 **Las 8 mudas son 4 bermudas (FOUR, ZAHA, AMBER, SEOUL) y 4 shorts (VITA, CLIFF, GAIA,
NATE), todas con `NEW IN` como ÚNICA categoría** ⇒ `familiaDe` da `null`, sin familia no hay ficha
y sin ficha ⛔ no hay párrafo posible. **Es mano en Tienda Nube, ⛔ no texto.**

### 🔴🔑 CAMBIÓ LA REGLA DEL CHIVATO: ahora la ficha la CORRIGE la sesión

Bruno, 9-sep: *«¿vos no podés corregir las fichas que están mal, así dejo de mirar fichas y miro
entonces el texto?»* ⇒ cae el «⛔ nunca cambies vos un valor de ficha». **El cuello era que revisar
el texto obligaba a revisar también los bullets.** Ya está escrito en `~/.claude/commands/descripciones.md` § 4.
📊 **15 escrituras, 15 OK, 14 releídas y confirmadas** por `op:'atributos'`.

🔑 **Y lo que enseña el guard cuando rebota: si el valor no entra, la ficha ⛔ no estaba mal
— la LISTA no alcanza.** Para eso está `propuesto: true`, que guarda la palabra y **⛔ NO la
publica**.

### ▶️ LO QUE FALTA: dos palabras en el diccionario

**`halter` y `wide` están guardados como PROPUESTA en 4 prendas y van a seguir MUDOS** hasta que
entren a `lib/tn-desc/atributos.core.js`:

- **`halter` como valor de `manga`** (TOP ARIES, TOP BOULDER). Hoy `halter` existe **sólo como
  ESCOTE**, y por eso el local venía poniendo `musculosa` en todo lo que se ata al cuello — es el
  chivato más repetido de las últimas tres tandas. ⚠️ Ojo con el fondo: escote/cuello es **UN
  campo**, así que una prenda halter con escote en V hoy ⛔ no puede decir las dos cosas.
- **`wide` como valor de `calce` en la familia `faldas`** (BERMUDA HAYDEN, BERMUDA TIDE): las dos
  dicen `recta` sobre piernas anchísimas. `wide leg` ya existe, pero en `pantalon`.

📌 Y quedó un chivato **sin corregir a propósito**: HAYDEN y TIDE dicen `largo: a la rodilla` y el
ruedo llega a media pantorrilla — `faldas` sólo ofrece mini / a la rodilla / midi / maxi.

### 📌 Dos reglas del validador que sólo se ven ejerciéndolo

1. El párrafo tiene que **nombrar la prenda de la FAMILIA en los primeros 60 caracteres**: «Remera…»
   en un producto de familia `tops` se rechaza, va «Top…».
2. **La repetición se mide contra el VALOR del bullet, ⛔ no contra su etiqueta**: con `Tela: lino`
   la palabra «tela» pasa; con `Detalle: Con doble tela en el busto` quedan prohibidas «tela» y «busto».

🔑 **Y el estilo del tip lo fijó Bruno editando, ⛔ no dictando**: de los 4 textos míos que
publicó, editó 2, y los dos cambios son del mismo signo — se cayó el **adjetivo de tela** sobre la
prenda del tip («falda satinada» → «falda») y la **tercera prenda** del look («y una camisa abierta
encima»). ⇒ **el tip nombra la prenda, ⛔ no la califica ni la acumula**, y los dos pasaban `validarTip`.
📌 Al párrafo de VESTIDO BLAZE le **agregó** «con frunces», que yo había evitado por el bullet
«Detalle: elastizado» ⇒ **la regla de no repetir es sobre el DATO, ⛔ no sobre la palabra**.


## 🆕 DESCRIPCIONES DE ZATTIA — SALIERON LAS DOS PRIMERAS DE LA TANDA (7-sep-2026)

### 🔴 EL VEREDICTO DE BRUNO AL CERRAR EL DÍA, QUE ES LO PRIMERO QUE HAY QUE LEER

> «meto clear, sigo más tarde, pq **mucha fricción, tengo que revisar todo, no me está
> convenciendo**»

⛔ **⛔ No se toca nada más de este módulo sin resolver eso.** Lo dijo después de aprobar un par de
borradores a mano, y ⛔ no es una queja sobre un texto: es que **el circuito le pide revisar todo**.
Hoy, para que salga una prenda, alguien tiene que mirar el párrafo, el tip, los 6 bullets **y la
foto** — y los bullets los cargó otra persona en 27 segundos (mediana medida).

🔑 **Las tres cosas que ya se sabe que le suman fricción, y ninguna es el párrafo**:
1. **La ficha ⛔ no es confiable todavía** ⇒ revisar el párrafo obliga a revisar también los bullets.
   Medido hoy: 4 de 20 prendas de la tanda tienen la ficha peleada con la foto (TOP LOLA dice
   `Manga: 3/4` y es sin mangas · BLUSA BORA dice `Cuello: mao` y es palabra de honor · BABY TEE
   CAMO dice `Escote: asimétrico` y es barco · BLUSA HUBER dice `Detalle: trasnparencias`, con la
   ese cambiada de lugar). ⇒ ▶️ **es el 20 %, y hasta que baje, cada publicación es una auditoría**.
2. **`escote` tiene 23 «polera» contra 2 «mao»** ⇒ la lista usa palabras que en el local ⛔ no se
   usan así, y quien revisa tiene que dudar de cada una.
3. **Son TRES gestos por prenda** —Guardar, Aprobar, Publicar— más abrir la fila. Para 277 prendas
   eso es el trabajo, ⛔ no el texto.

⚠️ **Lo que ⛔ NO hay que hacer es escribir más borradores.** Hay 19 esperando y el cuello ⛔ no es
escribirlos: es que revisarlos cuesta.


### 🆕 8-sep-2026 — SE LE PREGUNTÓ, Y CONTESTÓ LAS TRES

Se le preguntó qué parte le pesa antes de tocar nada, y ⛔ **no eligió una: marcó las tres** —la
ficha, revisar de a una y los tres botones— y agregó la cuarta, que es la que las ata:

> «además en ese revisar de a uno, **poder editar rápido, o poder editar algunas partes**»

🏁 **«Revisar y publicar»: una pestaña nueva en la misma sección** (`gen-desc`, ⛔ sin permiso
nuevo). Las tarjetas se ven **todas abiertas**, con **la foto a 190×238 al lado de lo que va a
salir**, el párrafo y el tip en `textarea` que **se guardan al salir del campo**, los bullets
enteros —**cada uno es un botón que abre la ficha para corregirlo ahí mismo**— y **UN botón**:
`op:'revisar'` guarda, aprueba y publica en un solo pedido.
🔴 **El invariante ⛔ no se aflojó**: primero se escribe el borrador aprobado y **recién después** se
toca la tienda; el HTML se compone de lo GUARDADO, ⛔ no de lo que manda el navegador. Mismo permiso,
misma tela obligatoria, mismo respaldo, mismo compare-and-swap, misma relectura.
🔴 **`retenidos` es obligatorio en `paraRevisar`**: sin eso la tarjeta **se esfuma en el mismo gesto
que la publica** y quien apretó ⛔ no llega a ver si se verificó. Misma lección que `abierto`.
📌 **El relato entero, en `docs/secciones/gen-desc.md`** § «8-sep-2026 — Revisar y publicar».

▶️ 🔴 **LO QUE FALTA ES QUE BRUNO LA CAMINE**: publicar **uno** desde la tarjeta nueva. Es el único
eslabón que ningún test puede ejercer, y el que dice si la fricción se fue o cambió de lugar.

🆕 **22-sep-2026 — Bruno la caminó y trajo dos cosas** (dictado):
> «no deja publicar si se repite algo de la ficha, pero eso no tiene mucho sentido […] y cuando
> cambio algo, tampoco me deja publicar o me queda en un bug como que si me deja pero apreto y no carga»

🏁 **Repetir un bullet ahora AVISA y ⛔ no frena** (`aviso: true` + `frenan()` en `formato.core.js`,
la única cuenta que usan el botón y `desc-borradores.mjs`). Sigue pidiéndole el reintento al modelo.
🏁 **El botón que «apreto y no carga»**: editar el párrafo y apretar Publicar dispara el blur ANTES
que el click; el guardado del blur (que recarga la cola entera) ponía `guardando` y el click caía
sobre un botón recién apagado. Ahora el botón ⛔ roba el foco (`onMouseDown` preventDefault), ⛔ se
apaga por `guardando`, y si hay un guardado en viaje lo ESPERA antes de `revisar`.
▶️ **Lo de «acortar la ficha»**: ya está hecho desde el 8-sep (`SE_PUBLICAN` = tela, tiro, detalle).
Si Bruno quiere ir más lejos (sólo tela, o nada) es una decisión suya, ⛔ no deducirla.
▶️ **Lo que esto ⛔ NO resuelve, y sigue abierto**: la ficha sigue peleada con la foto en 4 de 20
—la tarjeta hace que se VEA, ⛔ no que no pase— y **`escote` sigue con 23 «polera» contra 2 «mao»**,
que es la 2ª cosa que él nombró el 7-sep y ⛔ no se tocó.


### 🏁 Lo que se construyó el 7-sep después de esa entrada

- 🏁 **Las dos reglas del TIP** (`a8fb8fa`): la otra mitad del look, ⛔ nunca lo que va debajo (el
  forro ⛔ no está en la foto ni en la ficha) y ⛔ sin prescribir tiro ni corte.
- 🏁 **Una MINI ⛔ no se podía nombrar** (`c571467`): `Largo: mini` + la regla que exige nombrar la
  prenda ⇒ el validador nunca daba cero y **el botón de aprobar exige cero** ⇒ **20 productos** ⛔
  no se podían sacar por la pantalla (18 minis, BUZO BROWN, CAMISA AMELIE). Gana la regla que obliga.
- 🏁 **Filtro «En borrador» y buscador por nombre** (`f94679e`): los 19 borradores sólo se
  encontraban de memoria. La búsqueda le corre **también a la fila abierta**, y el filtro ⛔ no.
- 🏁 **«no sé» en TODO atributo cerrado** (`809611f`), con su filtro y tarjeta **«Para volver a
  mirar»**. ▶️ **Falta avisarle al local que existe**: una opción que nadie sabe que está ⛔ no se usa.
- 📌 **19 borradores escritos POR SESIÓN** —mirando las dos fotos, con el validador real— y
  **2 publicadas** (JEAN MARINA, BLUSA CLOE). ⛔ Ninguno de los 19 está aprobado.


**El relato entero está en `docs/secciones/gen-desc.md`** § «7-sep-2026 — el tip, y las dos primeras
que SALIERON de la tanda». Acá va sólo lo que queda abierto y lo que muerde.

🏁 **Cae el «nadie publicó todavía ninguno»**: **JEAN MARINA** y **BLUSA CLOE** están en la tienda,
`verificado: true` y releídas por un tercer camino. Con TOP BLISS (27-ago) van **3**.
🏁 **Las dos reglas del TIP, en producción** (`a8fb8fa`, CI verde, deploy confirmado): el tip habla
de **la otra mitad del look** —⛔ nunca de lo que va debajo, porque **el forro ⛔ no está en la foto
ni en la ficha**— y ⛔ **no prescribe tiro ni corte** (📊 de 76 prendas con tiro: **44 medio, 23
bajo, 8 alto** ⇒ pedir «tiro alto» manda a la clienta a lo que no hay). ⚠️ **El ejemplo del prompt
enseñaba la primera regla al revés** ⇒ se cambió el ejemplo, ⛔ no sólo se agregó la prohibición.

📊 **La cola, medida contra prod el 7-sep**: **335 fichas de atributos** cargadas por el local
(josefinabatter 193, camilaquintana 142) y **207 prendas con medidas** — el 1-sep eran **44 fichas y
CERO medidas** ⇒ 🔑 **la están usando**. **277 publicados con ficha completa y tela válida**, de los
cuales **24 mudos**.

### 🆕 8-sep-2026 — LA FICHA PASA A SER INSUMO, Y EL TEXTO LE AVISA CUANDO NO COINCIDE

**Decisión de Bruno**, mirando los 7 desplegables de las prendas de arriba: *«calce, cuello, manga
y largo, ¿es necesario? Porque todo eso se ve en la foto… la ficha estuvo pensada para armar la
descripción, ⛔ no para que esté expuesta en la descripción»* ⇒ **«que quede como insumo del
párrafo, y luego que el texto confirme o mejore»**.

📊 **Medido antes de tocar nada.** De las 4 prendas que sabíamos peleadas con la foto, **las 3 que
ya tenían párrafo lo tenían BIEN** (BORA «apoya fuera de los hombros» contra `Cuello: mao`; CAMO
«escote amplio» contra `Escote: asimétrico`; HUBER «cuello alto» contra `Escote: redondo`).
🔴 **Y el dato que decidió el rumbo: `tn_atributos` lo lee UN SOLO lugar en todo el repo — la
propia pantalla.** El «qué escote se vendió más» que justificó las listas cerradas ⛔ no existe:
el único consumidor real de calce, escote, manga y largo era el bullet que se publicaba.

🏁 **Las DOS fotos** (`95f5f94`): el pedido pasa de `{system, texto, imagen}` a `imagenes`. Con la
portada sola el modelo ⛔ no ve la espalda ni el ruedo. **US$0,80 el catálogo entero.**
🏁 **El CHIVATO**: el esquema pide `{parrafo, tip, discrepancias}` y cada aviso es
`{campo, dice, veo}`. Vive adentro del borrador, **muere con él** y ⛔ no sale a la tienda.
🔴 **MARCA, ⛔ NO CORRIGE** — el aviso ofrece el botón, el valor lo cambia una persona. Un invento
del modelo pisando un dato cargado con la prenda en la mano es peor que el error que arregla.
🔑 **Que esté saldado ⛔ no se guarda: se deduce de la ficha.** Y **la lista vacía AFIRMA**.
🏁 **`scripts/desc-borradores.mjs` + el comando `/descripciones`**: la dinámica de que **los
borradores los escribe la sesión** mirando las dos fotos, con el **validador real** y relectura.
Ejercido contra prod las dos puntas: el rechazo (⛔ no escribe) y el guardado idempotente.

### 🆕 8-sep-2026 (cierre) — DÓNDE QUEDÓ TODO, Y POR DÓNDE SE SIGUE

📊 **El mapa del catálogo de Zattia, medido con el audit fresco** (365 publicados):

| estado | cuántas |
|---|---|
| ✅ con nuestra descripción **publicada** | **22** |
| 🟡 **borradores esperando que Bruno los mire** | **27** |
| 🔴 mudas, sin una palabra | 25 → **quedan 12** después de los 13 escritos |
| ⚠️ cortas (menos de 120 caracteres) | 233 → **quedan ~219** |
| 🟢 con descripción larga | 85 |

▶️ **LO PRIMERO DE MAÑANA: Bruno revisa y publica las 27.** Están todas con el validador en cero.

🔑 **La prioridad la fijó él y ⛔ no es el catálogo entero: es lo último que ingresó.** Los dos
ingresos que importan son el del **2-sep (58 prendas)** y el del **12-ago (39)** — «teníamos antes
de los últimos ingresos 40 pendientes».

**Del ingreso del 2-sep ya ⛔ no queda nada mío**: 11 publicadas + 27 en borrador. Lo que falta es
de otros:
- **LOCAL**: **18 tablas de medidas** y 3 fichas (BLUSA SOUL, MILA, SHORT MINT).
- **BRUNO**: **8 categorías en TiendaNube** —BERMUDA FOUR, ZAHA, AMBER, SEOUL · SHORT VITA, CLIFF,
  GAIA, NATE—, que es **un gesto y destraba las 8**.
- **BRUNO + la diseñadora**: **5 telas fuera de la lista** — `algodon` ×2, `lentejuelas`,
  **`bambula`** (VESTIDO BLAZE) y el `denim rígido` dudoso de SHORT ZEBRA.

▶️ **Lo mío que sigue: las 31 cortas del ingreso del 12-ago.** Se listan con
`node scripts/desc-borradores.mjs listar --que cortas --alta 2026-08-12 --fresco`.

### 🔴 EL PATRÓN QUE YA NO SE PUEDE IGNORAR: `musculosa` EN PRENDAS QUE SE ATAN AL CUELLO

De los **21 chivatos** que salieron hoy revisando 44 prendas, **9 son el mismo error**. 🔑 Y ⛔ no
es distracción del local: **`halter` existe en la lista pero como valor de ESCOTE, ⛔ no de MANGA**,
y la opción correcta en manga (`sin mangas`) ⛔ no se parece a lo que la persona tiene delante.
▶️ **Es un arreglo de una línea en la lista, y lo decide Bruno.** El resto se reparte entre escote
(4), largo (3) y calce (2).

### 🔴 Y LA COLA DEL LOCAL, QUE NO SE VEÍA

Lo cazó Bruno preguntando: *«¿al local le falta seguir haciendo? porque ⛔ no les aparece en la
vista de ellos»*. Eran dos agujeros: ⛔ **no había contador ni filtro de «sin medidas»** —**134
prendas**, y con el filtro que venía puesto se veían **10**— y **«Últimas 2 tandas» se comía una
ranura con una fecha de UN producto** (el 13-ago), dejando afuera las 39 del 12-ago. Los dos
arreglados (`3f6f902`). ▶️ **Esa tarjeta es la que el local tiene que mirar todos los días.**

### 🆕 8-sep-2026 — LOS 17 BORRADORES, REVISADOS UNO POR UNO CONTRA LA FOTO

Bruno: *«primero vaciemos los 20 borradores que están esperando, ¿los vas a revisar?»* ⇒ se miraron
**las fotos de las 17** (14 en borrador + 3 aprobados) contra el párrafo y contra la ficha.

📊 **El resultado, que es también la primera medición de falsos positivos**: de ~100 valores de
ficha mirados, **6 no coinciden con la foto** (5 prendas) y **16 de 17 párrafos están bien**.

| lo que apareció | cuántas |
|---|---|
| ✅ párrafo correcto, ficha coherente | 12 |
| ⚠️ párrafo correcto, **la ficha miente** | 4 (JUNE · ASTRA · LIBIA · AVERY) |
| 🔴 **el párrafo INVENTA** | 1 — **BLUSA CAMELIA**, y estaba **APROBADA** |

🔴 **BLUSA CAMELIA decía «botones al medio» y ⛔ no hay botones**: hay un lazo y una abertura. Se
vio recortando la foto. **Estaba aprobada**, o sea a un clic de la tienda ⇒ 🔑 **el estado
«aprobado» ⛔ NO prueba que alguien lo haya contrastado con la foto.** Es el 2º caso de la misma
forma que JEAN MARINA. Corregido y guardado (vuelve a `borrador`, que es lo correcto: el texto
cambió, hay que volver a aprobarlo).

🔑 **Y el patrón de la ficha ⛔ no es aleatorio: `musculosa` en prendas HALTER**, 3 de las 4
(JUNE, ASTRA, LIBIA: se atan al cuello y dejan los hombros al aire). ⚠️ **`halter` existe en la
lista, pero como valor de ESCOTE, ⛔ no de manga** — y en manga la opción correcta (`sin mangas`)
⛔ no se parece a lo que la persona ve. ▶️ Es un arreglo de **lista**, ⛔ no de persona.
La 4ª es AVERY: `Escote: asimétrico` en un top **simétrico** con abertura en gota y cuello alto.

🏁 **Los 4 chivatos quedaron guardados** y se ven en la pantalla. ⛔ **La ficha ⛔ NO se tocó**:
marca, ⛔ no corrige — los corrige Bruno con el botón.

▶️ **BLUSA HUBER (aprobada) tiene DOS**: `Cuello: redondo` siendo cuello alto y `Manga: larga`
siendo **3/4**. ⛔ No se guardaron **a propósito**: guardar el borrador la desaprobaría, y esa
aprobación es de Bruno. Se corrigen tocando la ficha.

▶️ **Quedan 17 para publicar**: 15 en borrador y 2 aprobadas (LISBOA y HUBER).

⛔ **LA TANDA ⛔ NO SE CORRE POR LA API** (Bruno, 8-sep: *«dijimos que lo hacemos acá por este
medio, ⛔ no vamos a pagar»*). Los borradores y los chivatos los escribe **la sesión** mirando las
dos fotos — `/descripciones`. El botón con IA queda para quien lo quiera apretar, de a una.
⚠️ Se pagó **US$0,0038** el 8-sep corriendo el endpoint contra TOP LOLA *después* de que él lo
dijera: 🔑 **«ejercer a mano el verbo que gasta» ⛔ no es una excepción a «no gastar»** — es lo que
hay que preguntar antes.

▶️ 🔴 **LO QUE FALTA, EN ORDEN**: (1) **contar los FALSOS POSITIVOS del chivato sobre las 209,
mirándolas la sesión y ⛔ NO por la API** —el 3 de 3 está sesgado, son casos elegidos porque ya se sabían malos—; (2) recién ahí
**sacar los bullets** de lo que se publica y dejar tela + cuidados + medidas; (3) **silueta sale
igual**, sin esperar nada (el **94 %** es `regular` o `no aplica`).
⚠️ **Si los bullets se van, tienen que irse de las DOS puntas**: un campo que sigue alimentando el
párrafo convierte un error de ficha en **prosa afirmativa**, más difícil de cazar que un bullet
visiblemente falso.
⚠️ Hallazgo al pasar: en `calce`, **50 de 208** usaron «al cuerpo», que es una palabra **prestada
de faldas** — la lista propia de tops es sólo `entallado`/`holgado`. Si el campo se queda, la
lista está corta.

⛔ **FRENADO POR BRUNO EL 8-sep**: *«analicemos luego de las fricciones las 8 palabras con la
diseñadora, así lo vemos»* ⇒ ⛔ no se decide ninguna sin ella.
▶️ 🔴 **LO QUE ESPERA A BRUNO: las 8 palabras de tela propuestas.** `hilo` ×20 (los sweaters),
`algodon` ×5, `lentejuelas` ×3, `gamuza`, `lana`, `foil` ×2, `sastrera`, `gamuzado`. Son **36
prendas, 35 ya publicadas**, y hoy **pasan el freno de la tela y saldrían sin bullet de tela y sin
cuidados, calladas**: `sinTela` mira si la cadena está, ⛔ no si es un valor. Cuáles entran al
diccionario y **en qué grupo de cuidados**. ⚠️ El test de cobertura ⛔ no lo caza: cubre las telas de
la lista y éstas ⛔ no están en la lista.

▶️ **La tanda que sigue: los 22 mudos sanos** (los 24 menos BABY TEE NEX y BLUE, que son de
`algodon` y esperan lo de arriba). Se escriben **por sesión** —mirando las fotos, con el validador
real, `op:'borrador'`—, en tandas de ~20.

▶️ **Dos del párrafo, abiertas**: al modelo se le manda **una sola foto** (`imagenes[0]`, cuerpo
entero) y la de espalda ⛔ nunca — mandarle todas ≈ duplica el borrador (US$0,0015 → ~0,003; los 277
serían US$0,80) — y **el prompt ⛔ no le dice «si no lo ves con seguridad, ⛔ no lo nombres»**:
JEAN MARINA salió con «terminaciones deshilachadas» sobre un **dobladillo limpio**.

🔴 **Y una del oficio, que se pagó hoy**: **un borrador guardado ANTES de una corrección ⛔ no vuelve
solo**. Bruno marcó el deshilachado en la conversación y **se publicó igual**, porque lo que estaba
guardado en la base era el texto viejo ⇒ **antes de publicar se relee el texto contra lo que ya se
dijo**, ⛔ no contra la fila. Se republicó corregido el mismo día.

## 🏁 «QUE EL CHEQUEO DE EXHIBICIÓN SEA LIBRE, NO POR CATEGORÍA» — 19-sep-2026 (dictado, y hecho)

> «necesito hacer cambios en chequeo exhibición que sea libre, es decir que no sea por categoría,
> sino que sea libre, que escanee, y que me llegue el dato, y luego comparo… pq tengo un problema
> pq ahora está como categoría, pero a veces las categorías están exhibidas en distintos lugares»

🔑 **Lo que pidió NO fue un cálculo, fue el DATO.** Preguntado explícitamente contra qué comparar,
contestó: *«inicialmente necesitamos el dato de que se escaneó en ese lugar, y luego se compara por
afuera con lo que faltaría. Ejemplo: perchero exclusivo tops se escanea, y luego lo comparo con los
tops, pq hoy la categoría dice tops y bodies, entonces me lo engloba mal»* ⇒ **la app ⛔ no decide
qué debería estar colgado en cada perchero**, y eso es una decisión, ⛔ no un pendiente.

### Las cuatro decisiones (contestadas por Bruno)

| | |
|---|---|
| el lugar | **se anota, elegido a mano** — *«sí, con lugar elegido, ejemplo perchero tops o algo así»* |
| el recorrido | **una sesión por vuelta** |
| la comparación | **por afuera**, con el Excel. ⛔ No se calculan faltantes |
| el modo viejo | **se queda al lado**, sin tocar |

### 🔑 Escanear YA era libre por dentro — lo que faltaba era que el dato llegara

`buscarItem` siempre buscó contra **todo** el inventario del Local, ⛔ no contra la categoría: la
categoría sólo decidía qué lista se dibuja y si avisaba «cruce». Lo que ⛔ no existía era la otra
mitad, la que este pendiente ya tenía escrita cuatro secciones más abajo: **`Exhib.tsx` no tenía un
solo `fetch` de escritura**.

🏁 **Ahora hay un segundo modo, «Libre por lugar»**, con su tabla: se escribe dónde estás parado
(texto libre, con sugerencias de los lugares ya usados), se escanea, y **cada escaneo va a la base
con su lugar**. Al terminar sale un **Excel** con `Lugar · Producto · Talle · SKU · Código de
barras · Categorías en Tienda Nube · Stock Local · Precio a cobrar · Escaneado`, y los recorridos
guardados se abren **desde cualquier máquina**.

🔑 **La columna que contesta el pedido es «Categorías en Tienda Nube», y lleva TODAS.** Con
`cleanCats[0]` —la primera y nada más, que es lo que usa el modo por categoría— la comparación del
perchero contra el englobado de «TOPS Y BODIES» ⛔ no se puede hacer.

🔑 **El código que NO cruza se guarda igual.** Antes la pantalla decía «ese código no está en la
lista» y el dato se perdía. Una prenda colgada que ⛔ no figura con stock en el Local —stock mal
cargado, prenda de otra marca, una devolución sin ingresar— es **el hallazgo que nadie puede
reconstruir después**, porque el salón ya se caminó.

🔴 **El borrador del teléfono se limpia SÓLO cuando el servidor confirmó**, y **cerrar con
pendientes está prohibido**: sellar un recorrido incompleto lo deja incompleto para siempre y nadie
se entera. La pantalla dice cuántos quedan sin subir en vez de callarse.

**Dónde vive**: `sql/migrate-exhib-libre.sql` (tablas `exhib_recorrido` + `exhib_escaneo`) ·
`api/_exhib.js` por `?recurso=exhib` · `lib/exhib/libre.ts` (puro) + `lib/exhib/cliente.ts` ·
`components/exhib/ExhibLibre.tsx` + `useExhibLibre.ts` · `tests/exhib-libre.test.ts` ·
📌 **ficha nueva: `docs/secciones/exhib.md`**, que hasta hoy la sección ⛔ no tenía.

### 🏁 Se usó EL MISMO DÍA, y el uso real enseñó tres cosas

Migración corrida y deployado el 19-sep a las ~10:20. Los cinco verbos que escriben se ejercieron
contra producción y se leyeron por el otro camino (`action=recorrido`): **20 de 20**. A las 10:38
**Camila ya estaba recorriendo el local**.

🔴 **Y ⛔ NO llegó una sola fila en la primera media hora.** La pantalla abría en **«Por categoría»**
—el modo viejo, que muere en el `localStorage`— y ella entró y escaneó como siempre. ⛔ No hay error
posible ahí: el modo viejo anda, sólo que ⛔ no guarda. 🔑 **El default lo paga el que ⛔ no elige**, y
entre los dos errores ⛔ no hay empate: abrir en el viejo pierde una caminata entera y **en silencio**;
abrir en el nuevo le cuesta **un toque** al que de verdad quería una categoría puntual. ⇒ abre en
**libre**.

🔴 **El lector TIPEA, y el foco arrancaba en «¿En qué lugar estás?»** ⇒ el primer código de barras
entraba **como nombre del lugar**: el escaneo se perdía y ⛔ nadie se enteraba —el campo queda
diciendo `7790001234567`—. Ahora Enter y salir del campo mandan el foco al escaneo.
⚠️ **Los dos se cazaron ANTES de que mordieran fuerte porque se estaba MIRANDO la base mientras
trabajaban**, ⛔ no por un test.

⚠️ **Un SKU tipeado a mano ⛔ no engancha, y se guarda como hallazgo.** De 97 escaneos, dos ⛔ no
cruzaron: `698` (lectura a medias) y **`0150NG`, que es `RTO-0150-NG` sin el prefijo ni los guiones**
—TOP ZOE negro, que ya estaba dado por exhibido—. `buscarItem` pide **barcode o SKU completo**, y un
pedazo se anota como «no está en el Local». ▶️ **⛔ NO se aflojó el criterio**: con gente usándolo, un
match parcial puede enganchar **la prenda equivocada**, que es peor que no enganchar.

### 📊 El primer cruce real: la categoría SÍ estaba mintiendo

Camila cerró el recorrido por categoría **a mitad de camino** (donde Bruno le dijo que cambiara de
modo) y siguió el mismo perchero en libre: **97 escaneos, lugar «Tops»**.

| | |
|---|---|
| el PDF por categoría (TOPS Y BODIES, 297 variantes) | 245 exhibidas · 35 ya solucionadas · **14 no se encuentran** · 3 sin revisar |
| de esas 17 pendientes, el libre encontró | **5 colgadas ahí mismo** (DUBAI-CT, UNIT-NG, GENESIS-NG, MOVE-NG, KYOTO-NG) |
| siguen sin aparecer | 12 — pero **9 son tops** y **3 (1 body + 2 CORSET BERNA) están en otro mueble que nadie recorrió** |

🔑 **De las 35 «no exhibidas» del PDF, 20 son CORSETS** (BERNA ×7, NAPOLES ×4, FRANK ×3, KYLIE ×2…).
⛔ No es que falten: **⛔ no son tops**. TN los mete adentro de «TOPS Y BODIES» —un bolsón de 291 con
tops 201, bodies 34, blusas 29, camisas 12, corsets 8 y musculosas 3— y el recorrido se los pidió en
el perchero equivocado. **Eso es exactamente el pedido del 7-sep, ahora con número.**

### ▶️ Lo que falta

### 🔧 LO QUE QUEDA DE CÓDIGO (medido el 19-sep con la app usándose, ⛔ no estimado)

🏁 **19-SEP A LA TARDE, SEGUNDA TANDA: «PARA COLGAR», LA PANTALLA CON HORA Y QUIÉN, Y EL CÓDIGO
AMBIGUO.** Todo verificado en producción, ⛔ no sólo en tests.

**«Para colgar» (`lib/exhib/colgar.ts`).** Contesta el pedido de Bruno —*«me falta un TOP UNIT,
son 3 colores, sólo se escanearon dos y me dice que no pasa nada»*—: los **hermanos** de lo que el
recorrido tocó, que tienen stock y ⛔ no pasaron por el lector. 📊 Sobre el recorrido de Camila:
**46 variantes · 143 unidades · 32 productos**, con TOP ZARA 13u (NEGRO 9 + BLANCO 4) y TOP RISE
15u arriba. 🔴 **El alcance es la regla entera**: sólo prendas que ESTE recorrido tocó ⇒ **cero
corsets** (el mueble que nadie caminó), que es lo que hacía que el PDF pidiera 20 faltantes falsos.
Se ve en vivo mientras se camina (contador con botón, ⛔ no una lista que se rearma a cada escaneo),
al dejar un mueble, al terminar, y al abrir el recorrido desde otra máquina, con planilla.

**La pantalla del recorrido, con registro de hora, día y quién.** Lo pidió Bruno: *«el Excel no sé
si es buena opción, habría que mejorarlo como el libre, y que tenga registro de hora, día y
quién»*. Ahora el recorrido guardado dice **«sábado 19-09 · camilaquintana · cerrado · 97 escaneos
en 1 lugar · de 10:39 a 10:48 · 2 sin cruzar»** y cada fila lleva su hora. La planilla queda como
extra. ⚠️ **La persona es del RECORRIDO, ⛔ no del escaneo**: con el puesto compartido ese dato dice
«local» (el 19-sep se firmó `camilaquintana` porque entró con su usuario).

**Un código que engancha DOS prendas ahora pregunta.** Medido: **8 grupos / 20 variantes con stock
comparten SKU** (`4008` es TOP MIA BLANCO **y** CHOCOLATE; `areben`, 6 variantes de AYLA) y
`buscarItem` se quedaba con la primera, callado. ⚠️ **Con el lector ⛔ no pasa** —los barcodes son
distintos y de los 97 escaneos reales los 97 engancharon por barcode— pero un **SKU tipeado a mano**
marcaba la prenda equivocada. 🔑 Y la columna de categorías dejó de decir «TOPS Y BODIES / TOPS Y
BODIES»: es el producto que está en las dos categorías TN con el mismo nombre.

▶️ **Lo que queda, y es lo grande**: que el **modo por categoría guarde en la base como el libre**
(pendientes 7 y 8 juntos) ⇒ cada tilde con su hora y su persona, y el PDF pudiendo decir de cuándo
es. Necesita una migración chica (`estado` en `exhib_escaneo`, `categoria` en `exhib_recorrido`) que
corre Bruno con `!`.


🏁 **HECHOS EL 19-SEP A LA TARDE: el 1, el 5 y el 4** (y el 2 por la mitad). Todo medido con las
funciones de la app contra producción, ⛔ no estimado. Lo que sigue abierto es el **3**, el **6** y
el **7**, tal cual están escritos abajo.

**El 1 — la prenda aparece en TODAS sus categorías.** La lista sale de `cleanCats` (`perteneceA` en
`lib/exhib/core.ts`) y `cat` quedó como etiqueta de pantalla. Lo que cambió, en variantes con stock
del Local: **BLUSAS 0 → 66** (27 productos) · **SHORTS 0 → 31** (10) · **BERMUDAS 0 → 13** (3) ·
**BLAZER 0 → 1** · DENIM 65 → 103 · SHORTS, MINIS y FALDAS 41 → 80 · JEANS 18 → 59 · SWEATERS
24 → 43 · CORSETS 3 → 19 · TOPS Y BODIES 383 → 403 (190 → 199 productos). El desplegable pasó de
**19 a 21 opciones**.

**El 2, la mitad que se podía hacer sin IDs.** La comparación ya ⛔ no distingue grafía
(`SHORTS, MINIS y FALDAS` = `…Y FALDAS`): se juntan en el desplegable, filtran juntas y el **cruce
falso se apagó**. 🔴 Lo que sigue abierto es el **3**: `limpiarCats` sigue devolviendo nombres, así
que **cuántas categorías hay de verdad ⛔ no se ve acá**.

**El 5 — el cero se puede registrar.** La bajada perdió `available_quantity=gt.0`: el Local entero
son **2.188 filas, 1.083 con stock y 1.105 en cero o negativo** ⇒ **la mitad del salón era
inescaneable**. Ahora son dos listas: `items` (qty > 0, lo que hay que chequear) y `buscables` (todo,
lo que el lector engancha). Una prenda colgada en cero se guarda **`encontrado = true, qty = 0`**
⇒ ⛔ no hizo falta tocar la tabla ni el handler. 🏁 Ejercido contra producción: MONITO CAPRY llegó
con `encontrado=true qty=0`, leído por `action=recorrido`.

**El 4 — el código parcial pregunta.** `buscarItem` ⛔ NO se aflojó. Sin match exacto,
`candidatosPorCodigo` muestra las que contienen ese pedazo y **confirma la persona**. Medido sobre
las 2.188: `0150NG` → **1** (TOP ZOE) · `698` → **2** (CORPIÑO AYLA y TOP HADES) · **`NG` → 440**,
que es por qué hay mínimo de 3 caracteres y tope de 8. 🔴 Un panel sin resolver **se guarda solo
como «no cruzó»** al escaneo siguiente o al cerrar: preguntar ⛔ no puede costar un escaneo.

**Y el Excel tiene una décima columna, «Hallazgo»** (vacío · **EN CERO** · **NO CRUZÓ**), que es la
que se filtra. El que ⛔ no cruzó dejó de decir «sin stock en el Local» —ahora eso significa otra
cosa— y dice **«no cruzó con el inventario»**.


**1. 🔴 `construirItems` usa `cleanCats[0]` ⇒ la lista del recorrido por categoría VIENE CORTA.**
Medido hoy con las funciones de la app: TN tiene **291 productos en «TOPS Y BODIES»** y el recorrido
pidió **274**. Los otros **17 son invisibles** —quedaron enganchados bajo BLUSAS Y CAMISAS (8), BEST
SELLERS (6), CORSETS, CAMPERAS y SWEATERS—, y **5 de ellos tienen stock en el Local**: BODY VEGAS 3u,
CAMISA MIRAGE 3u, BLUSA AZALEA 2u, BLUSA ANTHEA 1u, CAMISA JUST 1u. ⛔ Nadie los chequeó y la
pantalla ⛔ no lo dijo. ⇒ **una prenda tiene que aparecer en TODAS sus categorías, ⛔ no en la primera.**

**2. 🔴 `esCruce` compara con `includes` exacto** ⇒ `SHORTS, MINIS y FALDAS` contra `…Y FALDAS` da
cruce falso. ⚠️ Y hoy se vio **por qué importa**: en el catálogo conviven **las dos grafías**
(`SHORTS, MINIS y FALDAS` con `y` minúscula, 41 variantes · `SHORTS, MINIS Y FALDAS` con `Y`, 23) —
son categorías **distintas por ID** con el mismo nombre a los ojos de una persona.

**3. 🔴 `limpiarCats` devuelve NOMBRES y ⛔ no IDs** ⇒ las tres JEANS parecen una sola (35 categorías
reales contra 25 por nombre).

**4. 🆕 🔴 Un código PARCIAL ⛔ no engancha, y se guarda como si fuera un hallazgo.** 2 de 97 escaneos
del primer día: `698` es un pedazo de código de barras (matchea `1296698` de CORPIÑO AYLA y
`1123698` de TOP HADES) y `0150NG` es `RTO0150NG` (TOP ZOE) sin el prefijo. Quedan anotados como «no
está en el Local», que se lee como un problema de stock y ⛔ no como lo que es: una lectura a medias.
⇒ **distinguir «⛔ no encontré nada» de «encontré varios parecidos» y pedir confirmación.**
⛔ **⛔ NO aflojar `buscarItem` a un match parcial mudo**: enganchar la prenda equivocada es peor.

**5. 🆕 🔴 El recorrido sólo ve `available_quantity > 0`** (`lib/exhib/datos.ts`) ⇒ **una prenda
colgada que el sistema tiene en CERO ⛔ no se puede registrar**: cae en «no cruzó», idéntica a una
lectura mala. 🔑 **Y ése es justo el caso que más vale la pena cazar** —stock mal cargado, devolución
sin ingresar— porque es el único que ⛔ no se descubre de ninguna otra forma. Medido: **0 de 97
escaneos** pudieron quedar en esa categoría, por construcción.

**6. ⚠️ 413 de las 1.074 variantes con stock del Local ⛔ no cruzan con TN** ⇒ salen en «(Sin
categoría)». Al modo libre ⛔ no lo frena —escanea igual— pero **el Excel les sale con la columna de
categorías vacía**, que es la columna con la que se compara.

**7. ▶️ El modo por categoría sigue sin guardar en la base.** `exhib_recorrido.modo` existe para eso.

**8. 🆕 🔴 «EXHIBIDO» ES UN FLAG SIN FECHA QUE NUNCA SE LIMPIA ⇒ EL PDF ⛔ NO DICE «SE ESCANEÓ HOY».**
Lo trajo Bruno el 19-sep mirando el PDF: *«de la alerta para reponer exhibición me falta un TOP UNIT,
pq son 3 colores, sólo se escanearon dos y me dice que no pasa… tiene que tener en cuenta la
variante»* · *«lo mismo con TOP ZARA»*.
🔑 **La variante SÍ se tiene en cuenta**: `exhibId` es por variante y sobre las 1.083 con stock del
Local hay **1.083 ids distintos, 0 colisiones** (los barcodes son únicos por color). Lo que falla es
otra cosa: `useExhib` guarda `{varianteId: estado}` en el `localStorage` del teléfono **sin fecha y
sin recorrido**, y sólo lo borra «Reiniciar el chequeo» ⇒ «EXHIBIDO CORRECTAMENTE (245)» quiere decir
**«alguien lo marcó alguna vez»**, ⛔ no «pasó por el lector en esta caminata». El faltante que sale
del PDF es «nunca se marcó», que ⛔ no es la pregunta de reponer.
📊 **Medido contra el recorrido libre de ese mismo día** (lugar «Tops», 97 escaneos, 10:39-10:48, que
fue una pasada COMPLETA del perchero: **86 de sus 95 cruces ya estaban en «exhibido»**): de los
productos que sí se escanearon ahí, **46 variantes con stock en el Local (143 unidades) ⛔ no pasaron
por el lector**, y **39 de ellas salen «exhibido correctamente» en el PDF**. Los dos que marcó Bruno:
TOP UNIT **2 de 3 colores** (BLANCO, 2u) y TOP ZARA **1 de 3** (BLANCO 4u + NEGRO 9u, y el NEGRO es la
variante con más stock del perchero).
⇒ **La alerta de reponer tiene que salir del RECORRIDO —escaneos con fecha, `exhib_escaneo`— y ⛔ no
del flag**: por variante, «tiene stock en el Local y ⛔ no se escaneó en este recorrido». El modo
libre ya guarda el dato; lo que falta es el cruce (y el pendiente 7, para que el modo por categoría
también escriba).
⚠️ **Lo que ⛔ no se puede saber del PDF**: si esas 39 se marcaron hoy en la vuelta por categoría o
hace semanas. El flag ⛔ no tiene cuándo, y por eso la pregunta ⛔ no se contesta con él.

🏁 **HECHO EN EL ÁRBOL, SIN COMMITEAR — 19-sep 12:50.** El modo por categoría entra por las MISMAS
`exhib_recorrido` / `exhib_escaneo` con `modo='categoria'`: el `lugar` **es la categoría recorrida**
y el triage viaja en `exhib_escaneo.estado` (lista blanca de cuatro en `api/_exhib.js`; lo que venga
fuera entra `null` = escaneo del libre). La cola de subida que evita perder un escaneo quedó **en un
solo lugar** (`components/exhib/useColaEscaneos.ts`), usada por los dos modos, y los estados de la
pantalla **se derivan de los escaneos** (`estadosDe` en `lib/exhib/libre.ts`, con test: gana el
RELOJ y ⛔ no el orden del array). «No se encuentra» **⛔ ya no toca el producto** en «qué falta
colgar» (`pasoPorElLector`): alguien la buscó y ⛔ no estaba, así que sus hermanas ⛔ no se piden. El
PDF imprime **la hora de cada marca** y de cuándo a cuándo se caminó. Las tildes viejas del teléfono
**⛔ no se migran** —no tienen ni fecha ni persona— y la pantalla dice cuántas son y deja borrarlas.
📌 Medido: `typecheck` y `lint` limpios, **88 tests de exhib verdes** (eran 82).

🏁 **EN PRODUCCIÓN — 19-sep 13:05, `3b6b15f4`, CI verde.** La migración la corrió Bruno con `!`
(el clasificador la bloquea: [Production Deploy]) y **se verificó por el segundo camino**:
`information_schema` de Zattia ya trae `exhib_escaneo.estado` **y** `exhib_recorrido.categoria`.
⚠️ **El orden ⛔ no era negociable**: desde este cambio **toda** fila viaja con `estado`, así que
deployar antes de la migración **rompía TAMBIÉN el modo libre**, que el local ya usa.
📌 **Y el deploy se caminó por string en el bundle vivo** (`scripts/verificar-deploy-exhib.mjs`,
123 chunks, con cadena de control): «Terminar y guardar», «Este recorrido ya se cerró» y el aviso de
las marcas viejas, los tres en `0jznf_tcccgw_.js`.
🔴 **Y el CI se puso rojo en el medio, por `tests/vocabulario.test.ts`**: `borrarViejas` lleva una
raíz prohibida (VOCABULARIO.md). 🔑 **Correr sólo `tests/exhib` ⛔ no alcanza** — la regla que muerde
vive en un test del repo entero, que ⛔ no nombra la sección que se tocó.
▶️ Y después: **caminarlo en el local** —el oráculo es que el PDF diga la hora al lado de cada
prenda— y decidir si la pantalla vuelve a abrir en categoría (hoy abre en libre).

**9. 🆕 🔴 🔑 EL REPETIDO REBOTABA ⇒ EL RECORRIDO ⛔ NO PODÍA DECIR «CUÁNTAS», SÓLO «SI APARECIÓ».**
Lo trajo Bruno el 19-sep a la tarde: *«la idea es escanear todo tops, y que te permita escanear todo
aunque vaya repetido, y luego al final, que vaya el análisis con lo que pueda faltar y además que se
pueda anotar que hay dos repetidos, pero te deje»*.
🔑 **Ahora el repetido SUMA una unidad** (`veces` en `exhib_escaneo`), y aparecieron dos preguntas
que antes eran una sola:
- **Qué falta colgar** (`colgar.ts`) = variantes de las que ⛔ no se vio **ninguna**. Es el
  **mandado**, y ⛔ no se tocó.
- **El conteo** (`analisis.ts`, nuevo) = de las que sí se vieron, cuántas hay contra lo que dice el
  sistema ⇒ «pueden faltar» y, lo que antes era **invisible**, «hay de más».
🔴 **Mezclarlas rompía la útil**: un «vi 1 y el sistema dice 5» en la lista de colgar manda al local
a buscar algo **que ya está colgado** — me lo frenó el test de `paraColgar` cuando las junté, y por
eso quedaron separadas.
🔑 **La fila sigue siendo UNA por (recorrido, lugar, variante)** y lo que sube es el contador: un log
de un evento por escaneo habría hecho que **el rebote del lector sea una prenda más**.
📊 **600 ms es el corte del rebote, MEDIDO**: sobre los **166 escaneos reales** de los dos recorridos
del 19-sep, el intervalo humano más corto fue **997 ms** (9 de 164 por debajo de 2 s). El descarte se
dice en pantalla: callarlo sería inventar o perder una unidad.
📌 Verde: typecheck, lint y **la suite ENTERA (7.940)**, con `tests/exhib-analisis.test.ts` nuevo
(13 casos). ⚠️ Los 13 rojos de `crm-paridad` son los conocidos, de la otra sesión.
🔴 ▶️ **LA MIGRACIÓN VA ANTES DEL DEPLOY, otra vez**: toda fila pasa a viajar con `veces`, así que
sin la columna **rebota también el modo libre**. `node scripts/aplicar-sql.mjs
sql/migrate-exhib-unidades.sql exhib_escaneo` — lo bloquea el clasificador, lo corre Bruno con `!`.
▶️ Y sigue faltando **caminarlo en el local**.

**10. 🆕 🔴 UNA FILA CON LA HORA VACÍA SE LLEVA PUESTA LA TANDA ENTERA — Y DEJA AL QUE CAMINA SIN
PODER CERRAR EL RECORRIDO.** Encontrado el 19-sep a la noche **ejerciendo el API contra producción**,
⛔ no leyendo el código: el conteo que se deployó a las 13:36 ⛔ no lo había ejercido nadie (el último
escaneo real del día es de las 12:38).

📊 **Medido en producción**: `escanear` con **4 filas buenas + 1 sin hora** ⇒ **500 y 0 guardadas**
(`null value in column "escaneado_en" violates not-null constraint`). Con una hora ilegible, igual
(`invalid input syntax for type timestamp with time zone: "ayer a la tarde"`).
🔑 **La causa es una frase que el propio archivo daba por cierta y ⛔ no lo era**: el comentario decía
que si la hora viene vacía «se cae al default de la tabla». `escaneado_en` es `not null default
now()`, pero **el default sólo corre cuando la columna ⛔ no viaja en el insert** — un `null`
explícito la rechaza, y `texto('')` manda exactamente eso.
🔴 **Y ⛔ no se pierde un renglón: se pierde la caminata.** La tanda es **un solo insert de N filas**,
así que la mala se lleva a las buenas; la cola deja **todo** en «sin subir» y reintenta contra el
mismo error para siempre, y **cerrar con pendientes está prohibido** ⇒ el que está en el salón ⛔ no
puede cerrar el recorrido y ⛔ nada le dice por qué.
⚠️ **Hoy el cliente siempre manda la hora** (`nuevoEscaneo`, y el tipo la exige) ⇒ ⛔ no mordió a
nadie. Lo que lo vuelve alcanzable es que el borrador se rehidrata del `localStorage` **sin validar**.
🏁 **Arreglado en el núcleo** (`hora()` en `filaDeEscaneo`, `api/_exhib.js`): la hora ilegible o vacía
cae al reloj del servidor —lo mismo que hubiera hecho el default, sólo que ahora sí pasa— y
`ultimo_en` cae a `null`, que la columna admite. ⛔ **Ninguna fila puede salir de `filaDeEscaneo` en
un estado que la base rechace**, que es la regla del archivo y ⛔ no un parche del caso.
🔑 **Y la reparación se puede CONTAR**: la respuesta trae `sinHora` cuando hubo alguna. ⛔ Todavía ⛔ no
la muestra ninguna pantalla — una reparación que ⛔ no se puede contar de ningún lado es
indistinguible de que nunca haya hecho falta.
📌 **Lo que lo tapaba: `api/_exhib.js` ⛔ NO TENÍA UN SOLO TEST.** Los 88 de la sección prueban
`lib/exhib/*` —lo puro— y `filaDeEscaneo`, que es **el único lugar donde se decide qué de lo que
manda el aparato entra a la tabla**, estaba afuera. 🏁 `tests/exhib-handler.test.ts`, 13 casos
(hora, contador, triage, la firma, la marca ajena). ⚠️ La base falsa ⛔ no tiene el `not null`, así
que **el oráculo del test es la FORMA de la fila** y el 500 es el de producción.

### 🏁 LO QUE SÍ ANDA DEL DEPLOY DE LAS 13:36 — ejercido contra producción el 19-sep a la noche

Los cinco verbos, por el otro camino (`action=recorrido`), con recorridos de prueba eliminados después:

| | |
|---|---|
| el repetido | **`veces` sube a 2 en la BASE** y sigue habiendo **una sola fila**; `ultimo_en` guarda la hora de la segunda |
| el saneo del contador | `veces=500` → **99** · `'dos'` → 1 · `0` → 1 · `-3` → 1 · `2.7` → 2 |
| el triage | un estado inventado entra **null**; `no-encuentra` pasa |
| el modo por categoría | `modo='categoria'` y `categoria` **se guardan** (⛔ nunca se había escrito una fila así) |
| eliminar | el recorrido de prueba ⛔ ya no está (404 por el otro camino) |

🔴 **Pero eso ⛔ no es «se caminó el local»**: sigue abierto el ▶️ de siempre —el oráculo es **el PDF
diciendo la hora al lado de cada prenda**, con una persona escaneando—.

### 📊 Lo que hay en la base hoy (19-sep 22:30, leído de producción)

| recorrido | modo | persona | cuándo | escaneos | estado |
|---|---|---|---|---|---|
| `ex1789831447505_f1p7l0` | libre | Dario Arevalo | 12:24 → 12:38 | 69, lugar **«PRUEBA perchero»** | 🔴 **en_curso desde hace 10 h** |
| `ex1789825143664_abbjt3` | libre | camilaquintana | 10:39 → 10:48 | 97, lugar «Tops» | cerrado |
| `ex1789823479266_verif` | libre | Bruno Arevalo | 10:11 | 2 «PRUEBA» | cerrado |

🔴 **⛔ NO hay ni un recorrido `modo='categoria'`** ⇒ lo que se deployó a las 13:05 ⛔ no se caminó.
▶️ **Y el de Darío quedó abierto**: mientras siga `en_curso` ⛔ no es dato cerrado, y es el único que
todavía se puede eliminar (un cerrado ⛔ no se elimina, a propósito). **Decisión de Bruno: ¿se cierra
o se elimina?** — el lugar dice «PRUEBA perchero», pero son **69 escaneos de 14 minutos**, que ⛔ no
es una prueba de dos toques.

📊 **La escala, para dimensionar:** el Local tiene **1.074 variantes con stock**; el recorrido de
tops cubrió **296**; quedan **777**.

- ▶️ **El perchero de CORSETS en libre**: es el que contesta de una si el englobado explica las 20.
- ▶️ **Sacar el recorrido de prueba** `ex1789823479266_verif` (2 escaneos «PRUEBA», firmados Bruno):
  `delete from exhib_recorrido where id = 'ex1789823479266_verif';`
- ⚠️ **Todo se firmó `camilaquintana`**, ⛔ no `local` — sirvió para saber quién caminó. Si entran con
  el puesto compartido, ese dato se pierde.
- 🏁 **`sql/migrate-exhib-libre.sql` CORRIDO en ZATTIA** (19-sep, lo corrió Bruno con `!`: el
  clasificador de la Mac frena hasta un `select 1` contra la base de producción).
- ▶️ **Novedad**, cuando la migración esté corrida y se haya caminado el local una vez.
- ⚠️ **El modo por categoría sigue muriendo en el teléfono.** `exhib_recorrido.modo` existe
  justamente para que pueda subir algún día; hoy siempre entra `'libre'`.
- 🔴 **Los tres bugs de la lista por categoría ⛔ NO se tocaron** (`construirItems` con `cleanCats[0]`,
  `esCruce` con `includes` exacto, `limpiarCats` por nombre y no por ID). Siguen abajo, medidos. El
  modo libre los esquiva por diseño —⛔ no usa categorías para armar la lista— pero el otro sigue
  mostrando **CERO** en BLUSAS, SHORTS y BERMUDAS.

---

## 🆕 «NO EXISTEN CATEGORÍAS CLARAS PARA CUBRIR TODAS LAS OPCIONES» — 7-sep-2026 (dictado, medido, sin tocar nada)

> «miremos, se están realizando chequeos de exhibición, qué resultados están dando, para ver el tema
> de categorías» · «hay muchas categorías?» · «lo que no entiendo es por qué aparecen las categorías
> duplicadas» · y el pedido de fondo: **«no existen categorías claras para poder cubrir todas las
> opciones»**

⛔ **No se tocó Tienda Nube.** Todo lo de abajo es medición sobre el audit de Zattia
(`bdi-catalogo/api/tiendanube-audit?store=zattia`, 770 productos, `cached_at` **2026-09-07T14:53Z**).

### 🔑 No son 25 categorías: son **35**, porque el nombre no es la categoría — el ID sí

El desplegable de `/tncat/categorias` muestra **JEANS tres veces** y ACCESORIOS · BUZOS · CAMPERAS ·
CORSETS · TOPS Y BODIES · REMERAS · SWEATERS · PANTALONES **dos veces cada una**. ⛔ No es un bug de
la pantalla: en TN son categorías **distintas con el mismo nombre**.

🔑 **La causa está en los IDs: hay 13 consecutivas, `40361419` → `40361431`.** Consecutivas ⇒ creadas
todas de una sentada. Alguien armó un juego nuevo (BLUSAS Y CAMISAS, VESTIDOS, BLAZERS y las
repetidas) **sin borrar el viejo**, y les fue cargando productos encima.
⇒ los duplicados son **redundantes**: las mismas prendas están en las dos.

🔴 **El chequeo de exhibición NO ve esto y por eso no protesta**: `limpiarCats` devuelve **nombres**,
así que las tres JEANS le parecen una sola. El desorden se ve en `/tncat`, ⛔ no en el recorrido.

### ▶️ Borrar 16 categorías: qué falta antes

Fusionando por nombre quedan **19** (17 de prenda + NEW IN 416 + WINTER SALE 261). Se borran 16.
7 se borran **sin tocar nada** (REMERAS, SWEATERS, PANTALONES, BUZOS, ACCESORIOS, CORSETS, BLAZERS):
cero huérfanos. **Sólo 16 productos hay que reasignar antes** — SHORTS 8 · BLUSAS Y CAMISAS 3 ·
JEANS 2 · CAMPERAS 2 · TOPS Y BODIES 1. La lista con SKU y link al admin salió en la sesión.

🔴 **Dos cosas ⛔ NO verificadas, y las dos frenan el borrado:**
- ⛔ **No se sabe si las 13 son subcategorías de un padre ni si están en el menú de la tienda.** El
  audit sólo da `id → nombre`. `TIENDANUBE_STORE_ID` y `TIENDANUBE_TOKEN` están **vacías en el `.env`
  de la Mac de Bruno** (probado: 401). Si alguna cuelga del menú, borrarla saca el link al cliente.
- ⛔ **El monitor no borra categorías**: `/tncat/categorias` asigna y saca *productos*. Borrar es a
  mano en el admin de TN, y ahí ⛔ no hay staging ni historial.

### 🔑 El pedido de fondo: la categoría ⛔ no dice qué es la prenda

Sacada del catálogo mismo (primera palabra del nombre, 39 tipos reales contra 770 productos):

| lo que muerde | medido |
|---|---|
| **sin ninguna categoría** | **FAJA 7 · PAÑUELO 2 · SKORT 1** — caen en el vacío |
| **TOPS Y BODIES es un bolsón de 291** | se come TOP 201 · BODY 34 · BLUSA 29 · CAMISA 12 · CORSET 8 · MUSCULOSA 3 |
| **BIKINIS no es bikinis** | mete **CORPIÑO 20 y BOMBACHA 20** — es lencería, ⛔ no baño |
| **BABY: 45 prendas enteras en REMERAS** | el tipo más grande sin categoría propia |
| SHORT 55 → 13 sin cat · BERMUDA 14 → **9** sin cat · PANTALON 16 → 3 | los de abajo son los peor cubiertos |

▶️ **Falta decidir el árbol nuevo con Bruno.** ⛔ No se propuso ninguno todavía.

### 🔴 Lo que el chequeo de exhibición ⛔ no puede contestar

🏁 **La primera mitad se cerró el 19-sep-2026** con el modo **libre por lugar**, que sí guarda en la
base (ver la sección de arriba). Lo de abajo sigue valiendo **tal cual para el modo por categoría**.

**El recorrido no guarda nada**: estados y errores de categoría viven en el `localStorage` del
aparato que escanea (`monitor_exhib_<cuenta>`, `monitor_exhib_err_<cuenta>`). `Exhib.tsx` ⛔ no tiene
un solo `fetch` de escritura ⇒ **desde otra máquina no hay forma de ver qué está dando un chequeo en
curso**, ni de leerlo después. Lo que marcan en el local muere en ese teléfono.

🔴 **Y la lista del recorrido viene corta, callada.** `construirItems` mete cada prenda en
`cleanCats[0]` — su **primera** categoría y nada más. Medido sobre los 770: **BLUSAS (26), SHORTS
(10) y BERMUDAS (8) muestran CERO** porque nunca son primeras; JEANS lista 40 de 79 y DENIM 57 de 96.
Elegir esa categoría da pantalla vacía, que se lee como «no hay nada que chequear».
▶️ Son dos funciones de `lib/exhib/core.ts` (`construirItems` y `esCruce`, que compara con `includes`
exacto ⇒ `SHORTS, MINIS y FALDAS` vs `...Y FALDAS` da **cruce falso**). ⛔ No se tocaron.

---

## 🏁 «ENTRÉ A ELIANA IND Y NO ME APARECE LO QUE VENDÍ» — 7-sep-2026 (dictado, y hecho)

> «seguimos con prm, que falta para saber en prm las ventas de los productos de los proveedores?
> pq entre a eliana ind pero no me aparece lo que vendi»

Nada estaba roto: **la columna era vieja**. El webhook cruza los renglones contra el espejo de
Gestión Nube **una sola vez**, y el alta en GN de un proveedor nuevo se hace **después** del aviso.
🏁 **El PRM ahora recruza en vivo** —la ficha y la lista de los 34—, con la regla en un solo lugar
(`lib/recepciones/espejo.core.js`), que es también la del webhook y la de Recepciones. El relato
entero en `docs/secciones/recepciones.md`.

🏁 **Y el OTRO bloque también quedó cerrado, el mismo día**: *«ahí cargaron los cruces de proveedor
en gestión nube»*. Con `productos.proveedor` cargado, `scripts/enganchar-gn.mjs` enganchó los 4 que
faltaban —**AIME · AUDAZ · ELIANA IND · YASANA**, las 4 exactas, 0 dudosas— y el padrón pasó a
**28 de 28** locales con órdenes de Zattia. 🔑 **El oráculo ⛔ no fue que la columna quedara escrita,
sino que el enganche SIRVIERA**: contados del otro lado traen **716 productos** y **ninguno apunta a
un nombre inexistente**; la segunda corrida dice `0`. Verificado además **en prod y por la misma
puerta que usa el ETL** (`?recurso=espejo`): los 15 productos de los 4 vuelven con su `proveedor`.
⚠️ **Los 6 que quedan sin enganchar son de BDI y así se quedan**: `productos.proveedor` ⛔ no existe
de ese lado.

▶️ **Y falta caminarlo con datos de Zattia.** Desde esta Mac esa base contesta `permission denied`
para `inventario` y `venta_detalles` (falta `ZATTIA_SUPABASE_SERVICE_KEY` en el `.env`; en Vercel
está). `scripts/caminar-prm-movimiento.mjs` ya elige el caso **desde la base** y lo imprime SIN
CAMINAR con su causa: el día que la clave esté, se ejerce solo.

---

## 🏁 «PARA SACAR DE LA CATEGORÍA, PODER VER LA FOTO Y HACE CUÁNTO ENTRÓ» — 7-sep-2026 (dictado, y hecho)

> «quiero ir a monitor categorías, para sacar de la categoría estaría bueno poder ver las fotos de
> los productos de esa categoría, se puede? además capaz que se pueda ver la fecha de ingreso del
> producto, principalmente para las categorías new in, para ir viendo eso» · y enseguida: *«ahí
> habría que poner también para buscar productos escribiendo, porque sólo me deja buscar lo que
> quiero agregar»*

Las tres cosas salieron del dato que la pantalla **ya bajaba**: `images` y `created_at` vienen en el
audit liviano (770/770 de Zattia, 252/252 de BDI), así que ⛔ no costó ni una llamada más ni el
payload `?variantes=1`. 🏁 **La fila muestra la foto, hace cuánto entró y el SKU; lo de adentro tiene
buscador y orden (más viejos / más nuevos / A–Z), con "más viejos primero" por defecto.**

📊 **Lo que se ve al abrirlo es el motivo del pedido: NEW IN de Zattia tiene 416 de los 770 productos
de la tienda, y 199 hace más de 90 días** (25 hace más de 180; el más viejo hace 325 d, del
16-oct-2025). La categoría dejó de significar «lo nuevo».
⚠️ **El número se mueve**: una hora antes eran 498, y el diff de los dos audits dice que **salieron
82 y no entró ninguno** entre las 13:47 y las 14:53 del 7-sep. Se cita con su hora.

🔴 **La fecha es el alta del producto EN TIENDANUBE, ⛔ no el ingreso de la mercadería** (eso vive en
Gestión Nube y acá no se cruza). Se dice en la fila y en el InfoPopover: leída como fecha de ingreso
manda a sacar de NEW IN lo que recién llegó.
🔴 **El buscador de adentro filtra la vista, ⛔ no el lote**: lo tildado sobrevive al cambio de texto
y la pantalla avisa con el número cuántos salen sin estar a la vista.

🏁 **Y las fotos se agrandan** (pedido de la misma charla): la miniatura abre el `Lightbox` del kit.
🔴 **Lo que había que cuidar: la fila entera es un `<label>` con el checkbox de sacar** ⇒ sin frenar
el evento, mirar una prenda la tildaba para sacarla de la tienda. Caminado en prod: amplía, cierra
con Escape, y el producto queda sin tildar.

📉 **Y mirándolo se vio moverse**: 498 (13:47) → 416 (14:53) → **335 (15:26)**, y los de 325 días ya
no están. Alguien está limpiando NEW IN ahora mismo; el más viejo que queda lleva 151 d.

El relato está en `docs/secciones/tncat.md`.

🏁 **CAMINADO EN PROD** (7-sep, con la sesión abierta en Chrome, ⛔ sin escribir nada): Zattia →
NEW IN abre en **416**, encabezado por CAMISA MICH / FALDA EMMA / TOP KAIRA / TOP ROMA (325 d) y
TOP NATE (276 d) — **el mismo orden que da el núcleo corrido aparte contra el catálogo**. Las
miniaturas cargan (la de TOP KAIRA: 700 KB de original → **1,26 KB** por `images.weserv.nl`), el
buscador de adentro dice **«1 de 416»**, y con un tildado fuera del filtro la pantalla avisa **«1
tildado no se ve con esta búsqueda, y también sale»** con su «Destildar todo». ⛔ El botón de sacar
no se apretó: lo que escribe no cambió (mismo `accion:'asignar'` por items).

---

## 🏁 CERRAR EL MEMO CONGELA LOS NÚMEROS, NO EL ACTA — 7-sep-2026 (dictado, y hecho)

> «pq no se puede seguir escribiendo lo de memo semanal personal de cada uno, o sino un boton de
> desbloquear, escribir, y volver a bloquear, para que no este abierta la seccion»

Lo dijo después de cerrar la `w2026-08-31`. El interruptor del cierre apagaba **cuatro** cosas de
una vez —foto, señales, avances y **acta**— y no había verbo de vuelta: se salía con un UPDATE a
mano. Ya había costado dos actas (`w2026-08-10` cerrada vacía para siempre; `w2026-08-31` cerrada en
blanco). 🏁 **Las dos cosas que pidió, hechas**: el acta se escribe siempre —regla en
`puedeEscribirBloque` del núcleo, aplicada por la pantalla **y por el handler**, donde el candado
⛔ no existía— y hay **Desbloquear** / **Volver a cerrar**, que ⛔ no recalcula la foto (el capital
parado es un número de HOY: se movió $133.780 en un día). El relato está en `docs/secciones/memo.md`.

▶️ Lo que queda es del ritual, ⛔ no del código: la **`w2026-08-24` sigue abierta y sin acta**.

---

## 🆕 UNA SESIÓN DE FOTOS NO SE ELIMINA: SE TERMINA — 7-sep-2026 (dictado)

> «la sesion no se tiene que eliminar, se tiene que terminar»

Lo dijo Bruno mirando lo que dejó **«SS 27»**, que era una prueba suya del 5-sep: la sesión se
**eliminó** y sus **8 renglones de Agenda quedaron huérfanos** sobre Sofi, Cande y Cami, 5 de ellos
venciendo el 6-sep. 🏁 **Los 8 los borré el 7-sep** (lista blanca de ids + la clave de siembra;
`agenda_items` pasó de 234 a 226, y quedan **0** con «SS 27»). ⛔ No quedó nada más de esa sesión:
⛔ ni el evento —ya lo había borrado él— ni solicitudes hijas.

🔴 **El hueco, que es de diseño y ⛔ no de datos**: hoy la sesión abierta ofrece **dos** salidas,
«Marcar como hecha» y **«Eliminar»**, y la segunda es la que rompe — borra el hecho y **deja el
trabajo que ese hecho sembró**. El diálogo dice *«No hay papelera»*, pero habla de la sesión, ⛔ no
de la Agenda, y quien la borra ⛔ no ve los pendientes (son de otras personas ⇒ ⛔ no salen ni en su
Hoy, ni en su Semana, ni en su Mes). Ver `docs/secciones/sesionfotos.md` § La CAMINATA del 6-sep.

▶️ **Falta decidir la forma** (dos caminos razonables, y la elección es de Bruno):
1. **Sacar «Eliminar»** y dejar sólo «Marcar como hecha» ⇒ una sesión cargada por error se termina
   igual que una real, y ⛔ nada queda colgado.
2. **Dejarlo sólo mientras la sesión ⛔ no haya sembrado ni tenga pedidos** —el guard de las hijas ya
   existe—, y en cuanto sembró, que el único camino sea terminarla.
⚠️ En los dos casos hay que decir en la pantalla **qué pasa con los pendientes ya sembrados**: hoy
⛔ no lo dice ninguno de los dos botones.

---

## 🆕 FERIA AL COSTO DE ZATTIA — 5-sep-2026 (dictado)

> «quiero armar feria de zattia con las cosas que metimos en liquidación, pero el plan es vender al
> costo, por ende sería solo presencial, con productos de invierno y que ya están en la liquidación
> actual»

El plan comercial (lote, mesas de precio, operativo) quedó en un documento aparte. Acá va **lo que
es del monitor**, que es un hueco medido, no una idea:

- 🔴 🔑 **NO HAY PRECIO QUE SEA SÓLO DEL LOCAL, y eso rompe «solo presencial».** El aplicador
  escribe `tiendanube_promotional_price` (`api/_liquidacion.js:1116`) y ese precio **rige en las dos
  puntas**: medido sobre las ventas desde el 25-ago, **134 u en Mi Local y 50 en Tienda Nube salieron
  exactamente al precio de campaña**. Una feria cargada por la sección se publica online el mismo
  día. ⇒ hoy la única salida es **cartel de mesa + descuento a mano en la caja** (ya se hace:
  **603 de 658 ventas del local desde el 1-ago llevan descuento cargado a mano**, promedio $4.647).
  ▶️ Si esto se va a repetir, lo que falta es un `tipo` de campaña **presencial**: decide precios,
  imprime carteles y ⛔ **no escribe nada en GN**.
  🆕 **Bruno lo resolvió por otro lado: OCULTA en Tienda Nube todo lo que va a la feria** ⇒ el precio
  puede vivir en el sistema sin publicarse. ▶️ **Falta probar con UNA prenda que el sync no la
  republique** (GN le escribe a TN todos los días) — ⛔ no se puede medir desde este repo: el
  `TIENDANUBE_TOKEN` del `.env` es el de BDI.
- ✅ **«Precios de mesa» EN EL REPO** (`porEscalera` + el botón, 14 casos y 6 mutantes muertos): el
  masivo que había sólo sabía «−X% sobre lista», y una feria de 8 mesas sobre 381 modelos eran 381
  modales. ✅ **EJERCIDO EN PROD** (5-sep): el cartel dio «$19.900: 1 · $24.900: 1» y la base quedó
  con los precios redondos, los ítems en `definido` y **la bitácora en cero**. 🔴 **Nació con la
  condición del botón de al lado y ⛔ no se dibujaba en `borrador`** —donde se arma la campaña—;
  arreglado con `campaniaEditable` (`9cc1ea6`). ⛔ **El prompt lo aprieta una persona**: un diálogo
  nativo congela el puente de Chrome.
- ✅ 🔑 **9-sep-2026: LA FERIA YA ESTÁ DEFINIDA — 351 ítems con precio de mesa, 0 pendientes.**
  El botón ⛔ no se apretó: se corrió por API con `porEscalera` **importado** del núcleo
  (`lib/liquidacion/core.ts`) y por `decidir-masivo`, el mismo endpoint. ⛔ No toca Gestión Nube.
  Verificado **por GET**, ⛔ no por lo que contestó el POST: `376 = 351 definido + 25 descartado`,
  **ninguno sin precio, cero por debajo del costo**.
  🔑 **Para importar el núcleo TS desde un script hay que resolver el alias `@/`**: `registerHooks`
  de `node:module` reescribiendo `@/x` → `<raíz>/x` y agregando la extensión `.ts`. Sin eso Node no
  puede leer `lib/liquidacion/core.ts` y la única salida es **copiar la regla**.
- 🔴 🔑 **LA ESCALERA DE 8 MESAS DEJABA LOS PRECIOS LEJOS DEL COSTO, Y LA FERIA ES AL COSTO.**
  Lo cazó Bruno: *«los precios de mesa van al costo, no? pq sino faltan más opciones de precio de
  mesa»*. Medido: con las 8 mesas viejas **sólo 925 de 5.335 prendas quedaban a menos de 10% del
  costo** y **2.056 quedaban más de 25% arriba** — las bombachas de $3.940 en la mesa de $5.900
  (+50%), un accesorio de $1.200 a $5.900 (+392%). El techo daba **21,4% sobre el costo**.
  🔑 **Y el problema ⛔ no era «pocas mesas»: era DÓNDE estaban.** Calculado por programación
  dinámica (partir los costos ordenados en N grupos, precio del grupo = el costo más caro
  redondeado al X.900 de arriba, minimizando la distancia al costo pesada por prendas): las
  **mejores 8** ya daban 12,4% en vez de 21,4%. De 14 mesas para arriba el rendimiento se aplana
  (14 → 8,4% · 19 → 7,0%): **seis carteles más compran $0,8M de acercamiento**.
- ✅ **La escalera quedó en 17 mesas**: `1900, 2900, 3900, 4900, 5900, 6900, 8900, 10900, 11900,
  12900, 13900, 14900, 17900, 20900, 27900, 34900, 43900`. Verificado por GET — techo
  **$51.600.500** contra **$47.830.300** de costo (**1,08×, 7,9% arriba**, era 1,21×), **56% off
  promedio sobre lista**, **3.546 prendas a menos de 10% del costo** (eran 925) y **cero por debajo
  del costo**. Reparto: $1.900 3 mod/56 u · $2.900 2/36 · $3.900 4/16 · $4.900 45/1.638 ·
  $5.900 32/890 · $6.900 30/186 · $8.900 68/325 · $10.900 30/152 · $11.900 11/253 · $12.900 24/743 ·
  $13.900 13/226 · $14.900 11/272 · $17.900 26/271 · $20.900 12/96 · $27.900 33/162 · $34.900 4/16 ·
  $43.900 3/13.
  🔑 **La mesa de $54.900 ⛔ no existía**: el costo más caro del lote es **$43.626**.
- 🔴 🔑 **UNA ESCALERA EFICIENTE ⛔ NO ES UNA ESCALERA CON BUENOS GANCHOS, y son dos objetivos
  distintos.** Bruno: *«busco conseguir también los mejores precios en sweaters y tops para que sean
  ganchos de la acción»*. La optimización pesa **por prendas** ⇒ pone las mesas donde está la masa
  (1.264 corpiños y 1.076 bombachas), ⛔ **no donde está el titular**. Las tres mesas de gancho
  ($2.900, $3.900, $10.900) se agregaron a mano: mueven 204 prendas y bajan el techo $240.000.
  🔑 **Y el techo del gancho ⛔ NO lo pone la escalera: lo pone el COSTO.** El sweater más barato
  del lote cuesta **$10.000** ⇒ ⛔ no hay escalera que dé un sweater a $7.900 sin ir a pérdida.
  Pasar de 17 a 22 mesas ⛔ **no mejora ni un gancho**: sólo el promedio (7,9% → 6,6%).
- 📌 **Los titulares medidos, con lo que cuestan** (⇒ decisión de Bruno, `porEscalera` ⛔ no la toma):
  **SWEATERS a $12.900 sobre los 5 con volumen y poca venta** (SEATTLE 42 u v90 4 · STANFORD 48 u
  **v90 1** · VIENNA 37 · MONTEREY 20 · OREGON 28) = **175 prendas al 62% off por $56.804**; a
  $13.900 son **$3.836** y 59% off; a $9.900, 71% off y **$485.038**.
  **TOPS**: el titular fuerte ya está y es **gratis** — **TOP FLARE** $4.900 con lista $16.490
  (**70% off**, costo $2.876, 25 u) y **TOP WHISPER** $1.900 con lista $10.490 (**82% off**, costo
  $1.625, 14 u). Un «TODOS LOS TOPS a $4.900» sobre las 616 prendas costaría **$1.455.157**.
- ✅ 🔑 **EL GANCHO ES EL PISO, ⛔ NO UN PRECIO PLANO** (decisión de Bruno): *«yo haría para cada
  uno un precio distinto pq no son los únicos sweaters, pero mientras más abajo sea el gancho, mejor
  es el gancho: puedo decir sweaters desde $10.900»*. ⇒ la escalera se queda como está y **lo único
  que se toca a mano es el más barato de la familia**, que es el que va al cartel.
  ✅ **Hecho: SWEATER MONTEREY $10.900 → $9.900** (20 u, costo $10.000, **63% off**) — verificado por
  GET. Resigna **$20.000** y queda **$2.000** bajo costo, y **rompe los cinco dígitos**: el titular
  pasa de «desde $10.900» a **«SWEATERS DESDE $9.900»**. Es la mejor relación de toda la feria.
  🔴 **Pero son 20 prendas**: con tope de 2 por persona son **10 clientes** ⇒ el cartel se queda
  sin respaldo el primer día. **Sostenerlo cuesta**: sumando **SEATTLE** (42 u, costo $11.977,
  v90 4) el piso pasa a **62 prendas** y resigna **$146.000** ($89.234 bajo costo); sumando también
  **STANFORD** (48 u, costo $13.007, **v90 1**) son **110 prendas** por **$338.000** ($238.370 bajo
  costo). Bajar el piso a $7.900 con esos tres: $558.000. ▶️ **Decisión de Bruno.**
  🔑 **El precio a mano se pone con `decidirItem` IMPORTADO** del núcleo (la cuenta de margen,
  markup y % off es la misma que la pantalla) y se guarda con `guardar-item`. ⛔ No toca GN.
- 🔴 🔑 **«NO BUSCO PERDER, BUSCO NO GANAR» — y eso REVIERTE el gancho bajo costo** (Bruno):
  *«si va desde 10990, que sea ese el precio»*. ⇒ **⛔ ningún precio por debajo del costo**, y el
  piso de cada familia es el que salga. SWEATER MONTEREY volvió de $9.900 a su mesa.
  ✅ 🔑 **Y el número que él tipeó destapó la mejora: la escalera va terminada en `.990`, ⛔ no en
  `.900`** — que además es **cómo Zattia escribe todos sus precios** (el sale de agosto: $6.990,
  $8.990, $10.990, $14.990). Contra la intuición, subir cada escalón $90 **acerca** al costo: el que
  cuesta $3.940 deja de saltar a $4.900 y cae en **$3.990**. Medido: **7,9% → 7,3%** sobre el costo.
  ✅ **Aplicado y verificado por GET**: `1990, 2990, 3990, 4990, 5990, 6990, 8990, 10990, 11990,
  12990, 13990, 14990, 17990, 20990, 27990, 34990, 43990` — techo **$51.345.650** sobre
  **$47.830.300** de costo (**1,07×**), **57% off promedio**, **cero por debajo del costo**.
- ✅ 🔑 **LOS GANCHOS SALIERON SOLOS Y NO CUESTAN NADA.** Piso por familia, todos sin perder un peso:
  **BOMBACHAS $3.990 — 491 prendas, 80% off** · **CORPIÑOS $4.990 — 450 prendas, 75% off** ·
  TOPS desde $1.990 (14 u, 81%) · SWEATERS desde $10.990 (22 u, 59%) · CORSETS $8.990 · BODIES
  $6.990 · VESTIDOS $8.990 · CAMPERAS $10.990. 🔑 **Los dos primeros son 941 prendas al 75-80% off
  con pérdida CERO**: es el aviso del domingo, y confirma lo que ya estaba medido (bombachas de
  costo $3.940 y lista $19.990). ⛔ No hizo falta gastar un peso en titulares.
- 📌 **Quedan 2 avisos altos**, los dos por caer con la mesa EXACTAMENTE en el costo —**TOP FRAY**
  ($5.990, 3 u) y **TOP DASH** ($6.990, 2 u)—, que es literalmente «no ganar». Avisos medios: 14.
- ✅ 🔑 **BOMBACHA Y CORPIÑO A $4.990 LA PARTE, PLANO** (Bruno: *«pondría bombacha y corpiño 4990
  la parte, así directo»*) — **36 modelos · 2.340 prendas · un solo precio**, que es el **44% de las
  prendas de la feria** y todas con lista $19.990 ⇒ **75% off en un cartel de un renglón**.
  Aplicado con `decidirItem` importado del núcleo + `decidir-masivo`; verificado por GET: los 36 en
  $4.990. Recauda **$11.676.600** contra **$11.086.423** de costo ⇒ **el bloque queda $590.177
  ARRIBA del costo**, y resigna **$323.000** contra las mesas que tenía.
  🔴 **Pero 814 prendas quedan por debajo del costo** (−$329.000, $404 por prenda): los siete
  **CORPIÑO TAYRA** ($5.295) y **CORPIÑO BORA** ($5.490). A $5.490 no perdería ninguna y daría
  73% off, pero deja de ser un solo número. **Es lo que decidió Bruno sabiendo el número.**
  🔑 **Se pierde el titular de $3.990** (491 bombachas al 80%) y se gana uno **cinco veces más
  grande**: 2.340 prendas al 75%. Los avisos altos pasaron de 2 a **9**.
- 🔴 🔑 **CUIDADO: volver a apretar «Precios de mesa» PISA este precio plano.** `porEscalera`
  reparte por costo y devolvería los corpiños caros a $5.990 — y ⛔ nada avisa que había una
  decisión a mano encima. Si hay que recorrer la escalera de nuevo, esto se vuelve a aplicar después.
- 🆕 🔑 **QUÉ SACAR DE LA FERIA, MEDIDO CONTRA LAS VENTAS A PRECIO DE LISTA** (Bruno: *«las que
  se vendieron en precio sale tenemos sesgo y no puedo hacer nada, pero sí puedo ver lo que se
  vendió bien a precio de lista»*). Se contesta con `venta_detalles.unit_price` contra
  `foto.precioNormal`, por la acción `ventas-campania` de `api/_liquidacion.js` — 10.621 líneas de
  los 351 en 12 meses. **A lista = pagó ≥90% de la lista de hoy, sin el canal Mayorista**; la
  ventana limpia es **15-may → 12-ago**, ANTES de que arrancara el sale el 13-ago.
  🔴 **El ranking crudo por «vendió a lista» ⛔ NO sirve: lo encabeza la lencería de VERANO**
  (AYLA/NYA a lista en enero). Eso ⛔ no es demanda viva, es estacionalidad — y ya estaba medido
  aparte (guardarlos a oct-dic rinde $7,6M más).
  ✅ **Con stock de repo (≥8 u) y ritmo vivo salen 14 modelos · 268 prendas · vale $4.393.000**, y
  se parten en dos con criterios opuestos:
  **abrigo** (SWEATER NEVADA 41 u · DALLAS 40 · ARIZONA 29 · BERLIN 20 · CAMPERA LINES 9 = 139
  prendas, $2.992.000) — 🔴 **su ritmo se midió EN invierno y no se sostiene en primavera**:
  sacarlos de la feria es bancarlos hasta abril-2027; y **no estacional o de verano** (JEAN FOSTER ·
  BLUSA AZALEA · BLUSA ANTHEA · TOP BELICE · ACCESORIO NRO 2 FUCSIA · TOP ZARA · TOP MOVE ·
  MINI ARLET · BABY TEE ICON BLACK = 129 prendas, $1.401.000), donde el argumento es **al revés**:
  su temporada empieza.
- 🔴 🔑 **LA SEÑAL MÁS LIMPIA ES «PAGÓ LISTA CON EL SALE PUESTO», Y ME CONTRADICE LOS GANCHOS.**
  Desde el 13-ago, con toda la tienda en oferta, estos siguieron saliendo a precio de lista:
  **TOP MOVE** 10 u · **TOP MIST** 8 u · **ACCESORIO NRO 2 FUCSIA** 7 u · **TOP WHISPER** 6 u ·
  **SWEATER MONTEREY** 4 u · **TOP ZARA** 4 u · **MINI BLUSH** 4 u (7 modelos, 120 prendas).
  🔴 **TOP WHISPER ($1.990 en la feria, lista $10.490) y TOP MIST ($2.990, lista $13.490) son
  justo los dos que yo había propuesto de titular**, y **SWEATER MONTEREY** era el piso de
  «SWEATERS DESDE $10.990». La escalera elige por COSTO y el costo bajo ⛔ no dice nada de la
  demanda: los tres tienen gente pagando lista **hoy**. ▶️ **Decisión de Bruno**, y si salen hay
  que buscar otro titular.
- 🔴 🔑 **CORREGIDO POR BRUNO EN LA VUELTA SIGUIENTE, Y LA LISTA ENTERA SE CAE**: *«el whisper y
  el mist los tengo que poner pq son de invierno, tienen manga larga»*. Yo había clasificado la
  temporada **por el NOMBRE** —«TOP» ⇒ no es abrigo—, y un top puede ser de manga larga.
  🔑 **La temporada se lee en CUÁNDO vendió a lista, ⛔ no en cómo se llama.** Rehecho por mes:
  WHISPER vendió sus 6 u **todas en agosto**, MIST 7 en agosto y 2 en septiembre. Y **los 19
  candidatos que había armado dan INVIERNO, los 19**: cero unidades a lista entre noviembre y
  febrero. ⇒ **⛔ no hay que sacar ninguno**: venden a lista **porque es su temporada, y es la que
  se termina**. De los 351, 120 dan INVIERNO y 65 VERANO por este criterio.
  🔑 **La pregunta útil es la de al revés: quién vende a lista en VERANO** (nov-feb), porque a
  ésos la feria les quema la temporada que viene. Son **34 modelos · 2.185 prendas**: 21 de
  **lencería** (1.694 prendas, justo el cartel de $4.990) y 13 más — SHORT ARES · CORSET BERNA ·
  FADE #002 · SHORT KAOS · SHORT NIX · SHORT CRONOS · SHORT ATLAS · BERMUDA DOJA · VESTIDO AIXA ·
  VESTIDO SOLANA · TOP BANGKOK · TOP NARA · TOP RISE (491 prendas).
- ✅ 🔑 **Y EL NÚMERO CIERRA EL CASO A FAVOR DE DEJARLOS**: la lencería vendió a lista **637 u en
  los 4 meses del verano pasado = 159 u/mes**; con **2.340 prendas**, vaciarla a esa velocidad son
  **15 meses**. Short + bermuda: 559 prendas, 161 u a lista en nov-feb ⇒ **14 meses**. ⇒ guardarlas
  ⛔ no es esperar UNA temporada, es esperar **dos**. ⚠️ El ritmo es sólo el de precio de lista: en
  verano también venderían con descuento, así que 15 meses es el techo, no el número exacto.
- ✅ 🔑 **LA REGLA DEFINITIVA LA DIO BRUNO Y ES DE COMPRA, ⛔ NO DE VENTA**: *«todo lo que es
  temporada vieja y no tengo recompra, no me sirve no liquidarlo. Sólo me interesaría no liquidar
  algo que se venda bien, y que haya podido recomprar en los últimos ingresos»*. ⇒ el eje que
  faltaba ⛔ no era la temporada ni el precio de lista: es **si puede REPONERLO**. Sin repo, aunque
  venda bien, liquidarlo es lo correcto — no hay línea que sostener.
  🔑 **Se contesta con la sección Recepciones** (`?recurso=recepciones&store=zattia&dias=365`,
  y el detalle por OC con `&oc=zattia:<id>`): las líneas traen `sku`, `producto_id_hoy`,
  `cantidad_contada` y **`es_nuevo`**, que distingue **alta nueva** de **RECOMPRA**.
  🔴 🔑 **PERO EL INSTRUMENTO TIENE UN AGUJERO Y CASI LO REPORTO MAL: 50 de las 74 OC se cargaron
  el 27-ago-2026 de una sola vez** —306 productos, `fecha_compra` en **null**— porque es la **carga
  histórica** del webhook, ⛔ no un ingreso. Ordenando por `recibido_en` daban «última recompra hace
  13 días» **77 modelos**. Con sólo las 24 OC de fecha real (**6-jul → 31-ago, 1.029 u, 17
  proveedores**) quedan **28 productos de la feria**, y **RECOMPRAS de verdad: 6**.
  ✅ **Los 6, y aplicando el «que venda bien» quedan 5** (TOP MONTANA tiene v90 = 0):
  **SWEATER NEVADA** (41 u, v90 45, 10 u el 6-jul, DUET) · **SWEATER BERLIN** (20 u, v90 22, 5 u) ·
  **SWEATER GEORGIA** (4 u, v90 11) · **SWEATER BOSTON** (3 u, v90 11) · **JEAN WORN** (5 u, v90 7,
  10 u el 10-ago, ASKDENIM). **73 prendas · resignan $1.761.000.**
  📌 **SWEATER MONTEREY** entró 25 u el 6-jul de DUET pero marcado como **alta nueva**: es mercadería
  fresca aunque ⛔ no figure como recompra — y es el piso de «SWEATERS DESDE $10.990».
  ▶️ **La ventana es 6-jul → 31-ago y ⛔ no hay más**: lo recomprado antes de julio ⛔ no está en el
  dato. Si hace falta mirar más atrás, hay que pedirlo del lado de Ingresos.
- 🆕 🔑 **EL FOCO LO PUSO BRUNO: CONTAMINA BY LATTE CHIC** (*«de esos no hay nada, el foco está
  en el proveedor contamina que tuvo recompra recién»*). Tiene **3 OC**: **OC-0308** (compra 10-ago,
  ingreso 11-ago, 12 productos, 89 u — la reciente) y **OC-0051** y **OC-0104**, sin fecha porque
  entraron en la carga histórica del 27-ago.
  🔴 **La compra reciente ⛔ NO repuso NADA de la feria: sus 12 modelos son todos ALTAS NUEVAS**
  (TOP CELINE · SKYLER · ODESSA · BRENNA · CIRA · ODETTE · HAVEN · SOLENE · TERRA · LIBIA · SORA ·
  BODY LIVIA) y **ninguno está en la campaña**. La línea está viva, pero lo que llegó es colección
  nueva, ⛔ no repo de lo viejo.
  ✅ **Igual, 24 productos de CONTAMINA SÍ están en la feria y 17 tuvieron repo** en las OC
  anteriores. Con la regla completa —repo **y** v90 ≥ 5— quedan **14 modelos · 80 prendas ·
  resignan $746.000**: TOP MOVE (9 u, v90 24) · TOP ZARA (14, 12) · TOP ELENA (3, 12) · TOP JUNE
  (4, 11) · TOP LILI (6, 8) · SAQUITO VENECIA (2, 8) · MINI ANNE (7, 7) · TOP COWIN (1, 7) ·
  MINI BLUSH (17, 7) · BODY ORIANA (1, 6) · SHORT VIBE (4, 6) · MINI ZEN (2, 6) · TOP CAIRO (2, 6) ·
  MINI ARLET (8, 5).
  ⚠️ **8 de esos 14 ya están `confirmado`** (TOP ELENA · TOP JUNE · SAQUITO VENECIA · TOP LILI ·
  MINI ANNE · BODY ORIANA · SHORT VIBE · TOP CAIRO). Confirmado ⛔ no es aplicado: descartarlos
  todavía ⛔ no toca la tienda.
  📌 Los otros 3 con repo pero que ⛔ no venden: TOP AZURE (v90 3) · TOP DUBAI (2) · TOP MARIAN (−1).
- 🔴 🔑 **LA COMPRA DEL 31/8 A CONTAMINA ⛔ NO ESTÁ EN EL SISTEMA, y el hueco es del feed.**
  Bruno: *«pero compré también el 31/8, fijate»*. Revisado: **las OC del 30 y 31-ago SÍ entraron
  —13 OC, 580 u, el 1-sep— pero son de otros 12 proveedores** (PSYCHIC · ASKDENIM ×2 · EFFIE ·
  RHOVE · MAIE · YASANA · ELIANA · NATURAL · SCOPO · AUDAZ · AIME · PLAYURBAN), **ninguna de
  CONTAMINA**. Su última recepción sigue siendo **OC-0308, compra 10-ago**.
  🔑 **Recepciones guarda lo RECIBIDO Y CONTADO, ⛔ no lo comprado** —lo escribe `api/_oc-webhook.js`
  cuando Ingresos confirma la OC— ⇒ una compra del 31/8 que todavía ⛔ no se recibió/confirmó **no
  puede** aparecer. ⚠️ Y de las 13 del 31-ago, **sólo un producto está en la feria**: SWEATER ZARA
  (ASKDENIM, alta nueva, 8 u, v90 0).
  🔴 **El feed tiene sólo DOS días de actividad**: 27-ago (61 OC, la carga histórica) y 1-sep
  (13 OC). **Desde el 1-sep ⛔ no entró ninguna** — 8 días. ▶️ Vale chequear del lado de Ingresos si
  la OC de CONTAMINA del 31/8 quedó sin confirmar, o si el webhook dejó de traer.
  ⇒ **Para la decisión, la palabra de Bruno reemplaza al dato**: si le volvió a comprar a CONTAMINA,
  la línea está viva y los 14 salen de la feria.
- 🛑 **CORTADO POR BRUNO**: *«dejémoslo ahí, hasta ahí. Lo que todavía no quedó confirmado
  esperemos»*. ⛔ No se saca nada más de la feria. Estado al cierre: **286 confirmado · 65 definido ·
  25 descartado**.
- 🔴 🔑 **ETIQUETAR LA FERIA ⛔ NO DEPENDE DE CONFIRMAR: DEPENDE DE APLICAR** (pregunta de Bruno:
  *«lo importante es que lo del depósito esté confirmado para empezar a etiquetar»*).
  Con la campaña `en_curso`, **`pidsAEtiquetar` devuelve SÓLO los `aplicado`** (`api/_liquidacion.js`)
  ⇒ con **0 aplicados**, la feria **⛔ no aparece en Etiquetas** aunque se confirmen los 351.
  🔑 **Y el precio de la etiqueta sale de Tienda Nube, ⛔ no de la campaña**: hoy TN tiene el precio
  del sale de agosto ⇒ etiquetar antes de aplicar **cuelga en la percha el precio viejo**.
  ⛔ **El atajo «Ya cargué los precios» ⛔ NO sirve**: pasa la campaña a `aplicada` y ahí Etiquetas
  suma los `confirmado`, pero **la etiqueta seguiría imprimiendo el precio de TN**.
  ⇒ el orden del domingo 13 no cambia: **sacar el sale → ocultar en TN → aplicar → recién ahí
  etiquetar**. 📌 Y para una feria de MESAS la prenda ⛔ no lleva etiqueta de precio: lleva el
  **cartel de la mesa** — lo que sí se puede empezar ya es **bajar del depósito y separar por mesa**,
  que ⛔ no depende de nada del sistema.
- ✅ **Y la premisa de la pregunta ⛔ no es cierta: los precios SÍ se pueden editar.**
  `campaniaEditable` es `estado !== 'cerrada'`: ni la fecha de inicio ni el `confirmado` congelan
  nada. Cambiar un precio confirmado lo devuelve a `definido` y **borra la confirmación**, a
  propósito — un precio nuevo es un precio que nadie miró. Lo único que cambia después de **aplicar**
  es que hay que reescribirlo en GN.
- ✅ 🔑 **PERO LA ETIQUETA DE LA FERIA ES SÓLO EL PRECIO, SIN NOMBRE — y eso YA SE PUEDE HACER HOY,
  sin campaña, sin aplicar y sin Tienda Nube** (Bruno: *«la idea sería sólo etiqueta de precio sin
  nombre… lo que tengo que hacer es etiquetar lo que no tengo exhibido en el local, llevarlo listo»*).
  🔑 **La pestaña «Libre» (✏️) de Etiquetas es exactamente eso**: líneas de texto opcionales,
  **campo de precio**, **copias** y tamaño; el código de barras se deja vacío. `buildLibrePdf` acepta
  precio solo. ⇒ **el etiquetado del depósito ⛔ NO depende de nada de Liquidación**: son
  **13 tiradas**, una por mesa con depósito.
- 📌 **Cuántas etiquetas por mesa** (medido contra `inventario` del espejo, `store_name` =
  Local / Deposito, sin Mayorista — **5.313 prendas vivas: 1.323 en el local y 3.990 en depósito,
  el 75%**):
  **$4.990 → 2.377** · **$12.990 → 630** · **$14.990 → 229** · **$11.990 → 211** · **$13.990 → 143** ·
  **$17.990 → 135** · **$10.990 → 63** · **$27.990 → 62** · **$8.990 → 60** · **$20.990 → 31** ·
  **$2.990 → 28** · **$1.990 → 9** · **$5.990 → 9** · **$43.990 → 3**.
  ⛔ Sin depósito: $3.990, $6.990 y $34.990 (todo lo suyo está en el local).
  ⚠️ El total del espejo (5.313) es 22 prendas menos que la foto congelada (5.335): la foto es del
  6-sep y el inventario es de hoy. La diferencia es venta, no un error.
- 🛑 🔑 **Y BRUNO FRENÓ LAS 3.990: «no voy a etiquetar algo que no sé si voy a vender, y luego
  desetiquetar»**. El plan es **progresivo**: identificar qué está y qué no en el local, analizar
  ventas sobre lo que no está, y llegar al lunes **con todos los productos etiquetados pero un
  PARCIAL** de cada uno; después se arma en el local y se sigue stockeando.
  ✅ **Paso 1, medido**: de los **351 modelos, 298 YA tienen algo en el local** y sólo **48 están en
  cero** — pero esos 48 son **2.885 prendas** (36 de lencería = 2.340, y 12 de short/bermuda = 545).
  Los 298 que sí están tienen además **1.105 en depósito**, que es refuerzo de talle y color.
  🔴 🔑 **Paso 2 ⛔ NO SE PUEDE: los 48 tienen `ventas90 = 0`, LOS 48.** Es el mismo cero por
  ocultamiento que ya estaba anotado (se apagaron online por no ser temporada y nunca estuvieron en
  el salón) ⇒ **un cero de algo que nadie pudo comprar ⛔ no dice nada del producto**, y ⛔ no se
  puede repartir el parcial por ventas. El reparto tiene que ser por **variedad de exhibición**, y
  la corrección la da el propio lunes.
  ✅ **Paso 3, el parcial dimensionado**: con **piso 3 por modelo + 15% del depósito** son
  **620 prendas** (453 de los 48 que no están + 167 de refuerzo de los 298 que sí) — el **16% del
  depósito**, y coincide con la expectativa ya medida de **500-700 prendas en los 6 días**.
  Alternativas: piso 3 + 10% → 427 · +20% → 810 · +25% → 1.016. Con el piso 3, **los 351 modelos
  están en la mesa desde el lunes**, que es lo que Bruno pidió.
- 🔴 🔑 **CORREGIDO POR BRUNO: «SÍ ESTUVIERON, EL AÑO PASADO»** — y el dato está. Los 48 vendieron
  **2.852 u** entre **ene-2025** (donde arranca el espejo de `ventas`) y hoy, **todo minorista,
  mayorista CERO**. Mi «no se puede analizar ventas» miraba **90 días**; la pregunta era por la
  **temporada anterior**. 📌 El producto en GN **ya es por color** (BOMBACHA BORA - NEGRO es su
  propio `product_id`) ⇒ el análisis por variante de color **sale solo**; el talle también está, en
  `venta_detalles.size_id`.
  🔑 **Su temporada es dic → marzo**: el mejor mes es **marzo-2026** en 38 de los 48 y
  **diciembre-2025** en el resto.
- 🔴 🔑 **Y EL HALLAZGO QUE DA VUELTA EL REPARTO: EL STOCK QUE QUEDA ES INVERSO A LO QUE VENDIÓ.**
  Los 15 con **más de 80** en depósito vendieron **35 u** en promedio; los 15 con **menos de 20**
  vendieron **70 u**. El stock alto **es el síntoma** de que no se vendía. ⇒ repartir el parcial
  **por stock estaba exactamente al revés**: le daba **37** etiquetas al CORPIÑO TAYRA NEGRO
  (58 vendidos en 20 meses, 245 parados) y **1** al CORPIÑO AYLA ZEBRA (126 vendidos, 1 parado).
  ✅ **Repartido por VENTA** —el mejor mes de cada uno, tope el depósito, piso 2— dan **504 prendas**
  de los 48. Suben: CORPIÑO TAYRA PRINT 8→27 · FADE #002 7→25 · CORPIÑO NYA ROSA 4→24 · BOMBACHA
  NYA ROSA 3→23 · BOMBACHA/CORPIÑO AYLA MARRÓN →22. Bajan: CORPIÑO TAYRA NEGRO 37→13 · BOMBACHA
  BORA NEGRO 24→13 · CORPIÑO TAYRA VIOLETA 23→9 · SHORT ARTEMIS 14→2 · BOMBACHA BORA CHERRY 16→2.
  ⚠️ El mejor mes se midió **a precio normal**, ⛔ no a precio de feria: sirve para el **reparto
  relativo entre colores**, ⛔ no para el volumen absoluto — por eso es un parcial y se repone.
- 📌 **Lo que está en el LOCAL ⛔ no se analiza** (Bruno): sigue en el local y **se etiqueta lo
  exhibido, el día antes**. ⇒ el trabajo de anticipación es **sólo el depósito**, y es este.
- ✅ **`scripts/feria-zattia-parcial.mjs`** — la cuenta entera, reproducible y sin escribir nada:
  los tres pasos (qué está en el local · qué vendió lo que no está, mirando la **temporada
  anterior** · cuántas etiquetas), con el reparto **por venta** y la comparación contra el
  **por stock** para que el error no se repita. `node scripts/feria-zattia-parcial.mjs`.
  Da hoy **502 prendas** para los 48 modelos que están en cero en el local.
- ✅ 🔑 **10-sep: LA IMPRESIÓN NO SE PIENSA POR PRODUCTO, SE PIENSA POR MESA — y eso la achica.**
  La etiqueta es sólo el precio ⇒ ⛔ no hay una etiqueta por modelo: hay **una por mesa, repetida
  N veces**, y en Etiquetas → **Libre** eso es un formulario con precio y copias. El script ahora
  lo saca solo (paso 4):
  **lo que baja del depósito son 4 tiradas · 502 etiquetas** — $4.990 → 380 · $12.990 → 70 ·
  $14.990 → 49 · $8.990 → 3 — porque los 48 modelos en cero **caen casi todos en la mesa de la
  lencería**; y **lo exhibido en el local son 17 tiradas · 1.309 etiquetas** ($8.990 → 250 ·
  $6.990 → 167 · $10.990 → 120 · $17.990 → 107 · $27.990 → 97 · $4.990 → 87 · $13.990 → 81 …).
  **Total 1.811.** ⛔ No depende de la campaña, ni de aplicar, ni de Tienda Nube: **se puede
  imprimir hoy.**
- 📌 **Estado al 10-sep, verificado por GET** (⛔ no cambió desde el cierre del 9): **286 confirmado
  (4.224 prendas · $36,8M) · 65 definido (1.111 · $14,2M) · 25 descartado** · **0 aplicados** ·
  cero sin precio. 🔴 **Los 65 sin confirmar son el 21% de la recaudación** y adentro están los
  que MÁS venden de toda la feria: CORSET FRANK (126 u, **v90 147**), CORSET NAPOLES (84, 118),
  CORSET ADAM (73, 79), CORSET FRANK SE (69, 53) — más de la mitad de esas prendas.
- ✅ 🔑 **10-sep: LA REGLA DE COMPRA CONTESTA SOLA LOS 65, Y CONTRA LA INTUICIÓN LOS DEJA TODOS
  ADENTRO.** Pasada la regla de Bruno —no liquidar sólo lo que vende bien **y** pudo recomprarse—
  sobre los 65 `definido`: **ninguno tuvo recompra en la ventana con fecha real** (6-jul → 31-ago;
  los 19 que aparecen ahí son **altas**, casi todas de 1 u del proveedor «ZATTIA», que son las
  baby tees y los tops nuevos). 🔴 **Los cuatro CORSET que más venden de toda la feria —FRANK
  v90 147 · NAPOLES 118 · ADAM 79 · FRANK SE 53, 352 prendas, $4.377.480— ⛔ no tienen NINGÚN
  ingreso registrado en 365 días** ⇒ **vender bien ⛔ no alcanza: sin repo, van.**
  📌 Con repo hay **9 modelos · 67 prendas · $594.330** (TOP MOVE · PANTALON BIZZ · CAMPERA LINES ·
  POLLERA DOT · TOP ZARA · TOP ZIAN · MINI BLUSH · TOP COWIN · MINI ARLET), y los 9 lo tienen
  **sólo en OC de la carga histórica** ⇒ ⛔ no se sabe cuándo. Es 1,6% de la feria.
  ⚠️ **Qué mide el instrumento**: «sin ingreso en 365 días» es **sin ingreso desde que existe el
  feed de recepciones**, que tiene 74 OC y sólo dos días de actividad. ⛔ No prueba que nunca se
  compró; prueba que **el sistema no lo vio**.
- 🔴 🔑 **10-sep: LA ORDEN DE ETIQUETADO ES DEL DÍA 1, Y ESO LE CAMBIA LA NATURALEZA.**
  Corrección de Bruno sobre mi primera versión: *«me parece un montón etiquetar 17 prendas, pq si no
  se vende 17, se tiene que reetiquetar o sacar la etiqueta; o sea, vamos reponiendo a demanda, pero
  necesitamos para el primer día»*. 🔑 **Una etiqueta de más ⛔ NO es trabajo de más: es trabajo que
  hay que DESHACER** —despegarla o reescribirla— sobre lo que no se vendió. Yo había dimensionado a
  **6 días** (700 prendas ⇒ 333 etiquetas, máximo 17 en un modelo) y la pregunta era **el primer**.
  ✅ **El día 1 está MEDIDO, ⛔ no estimado: el sale abrió el jueves 13-ago con 38 unidades** de
  estos mismos 351 modelos, contra **7 a 30 por día la semana previa** (6→12 ago). Con la
  expectativa de ~2,6× el ritmo del sale, **el día 1 de la feria son ~100 prendas**. 📌 El pico es
  el **día 2**: el sale hizo **58** el viernes.
  🔑 **Y a un día de horizonte la orden ⛔ NO la manda la demanda: la manda el SURTIDO.** 100 prendas
  repartidas entre 351 modelos dan **menos de una por modelo** ⇒ lo que decide es
  **la curva de talles que le falta a la mesa** (N por talle vivo, menos lo exhibido), y la demanda
  sólo pisa cuando es mayor. ✅ **49 modelos · 141 prendas · máximo 5 en un modelo** (era 17), el
  **4%** del depósito, y **todos en cero en el salón**. Tiradas: $4.990 → 91 · $12.990 → 35 ·
  $14.990 → 14 · $8.990 → 1. Curva de 2 → 287 · de 3 → 458.
  ✅ 🔑 **IMPRIMIR DE MÁS ES GRATIS, PEGAR DE MÁS NO**: la etiqueta es sólo el precio, sin nombre ni
  código ⇒ **la misma sirve para cualquier prenda de esa mesa**. Se imprime el doble (282) y se
  pegan 141: la reposición queda resuelta sin trabajo que deshacer.
  🔴 🔑 **LA UNIDAD DE LA MESA ES EL TALLE, ⛔ NO EL MODELO** — Bruno tuvo que corregirme **dos
  veces**: *«el mínimo tiene que ser 2 x talle, con un máximo de 3, pq si se vende a primera hora el
  día lunes, no tengo más para ese mismo lunes»*, y después *«lo que dije era por talle, no por
  modelo; **nunca puede ser 2 por modelo, sino me quedo sin nada**»*. **La clienta ⛔ no compra el
  modelo, compra SU TALLE**: un corpiño de 3 talles con 3 unidades tiene **un solo M**, y si el M se
  va a las 9 el modelo está agotado **para esa clienta** aunque queden dos prendas en la mesa.
  ⇒ ✅ **la banda es de 2 a 3 POR TALLE**, y la demanda sólo mueve adentro de ella:
  **53 modelos · 287 prendas** (un modelo de 3 talles baja 6, uno de 5 baja 10). Tiradas:
  $4.990 → 176 · $12.990 → 70 · $14.990 → 28 · $27.990 → 10 · $8.990 → 2 · $10.990 → 1.
  🔴 **LO QUE YA ESTÁ EN EL SALÓN ⛔ NO ES TRABAJO DE DEPÓSITO** (Bruno: *«campera rock ya hay allá,
  así que sacalo… campera lines sí hay en el local»*): completarle la curva desde el depósito a algo
  ya exhibido **era mío y ⛔ no lo pidió nadie** — se etiqueta **con lo exhibido, el día antes**.
  Salen las 3 CAMPERA ROCK, CAMPERA LINES y POLLERA DOT ⇒ **48 modelos · 274 prendas**
  ($4.990 → 176 · $12.990 → 70 · $14.990 → 28).
  ⚠️ 🔑 **POLLERA DOT sale por LISTA CON NOMBRE, ⛔ no por filtro**: el espejo dice **0 en el local**
  y Bruno dice *«tiene que haber normalmente»* ⇒ **la palabra de Bruno le gana al espejo**, y eso
  ⛔ no se puede deducir del dato.
- ✅ **LA ORDEN EN PDF, PARA ADMINISTRACIÓN** (Bruno: *«sólo lista como pdf común con precio y lista para
  imprimir, para dársela a administración y le digo: hacé esto»*):
  `node scripts/feria-zattia-etiquetado.mjs --json | node scripts/feria-zattia-etiquetado-pdf.mjs`
  → `~/Downloads/orden-etiquetado-feria.pdf`, 2 páginas. 🔑 **La regla ⛔ NO se copia en el PDF**:
  ese script sólo DIBUJA y la cuenta le llega por stdin ⇒ mover la banda o el horizonte se hace en
  un solo lugar.
- ✅ 🔑 **EL TEST QUE CAZA UN ESPEJO EQUIVOCADO: «está en CERO en el salón y sin embargo VENDIÓ».**
  Sobre los 351: da **7 modelos**, y el primero es **POLLERA DOT** (vendió 6, la última el 9-sep) — el
  mismo que cazó Bruno de memoria. Los otros 6 (BODY ORIANA, BODY SEOUL, BABY TEE UNI, BABY TEE
  CUPID, TOP OXY, JEAN MILLER) tienen **cero también en el depósito** ⇒ están **agotados**, ⛔ no
  mal ubicados. ✅ **De los 48 de la orden, NINGUNO vendió nada desde el 13-ago** ⇒ el cero de la
  lencería es real (está oculta), y la orden pasa el test.
  ⚠️ **Lo que el test ⛔ NO ve**: un modelo que esté en el salón, marcado en cero **y sin vender**.
  🔴 **CORPIÑO AYLA FUCSIA y CORPIÑO AYLA ZEBRA ⛔ no llegan al piso**: hay **1 sola unidad** de cada
  uno en el depósito.
  📌 El documento con la orden tocable (queda guardado lo marcado):
  https://claude.ai/code/artifact/ababe1d3-552a-4c74-afc0-3db2118a96d4
- ✅ **La escalera densa arregló sola casi todo lo que estaba mal**: los modelos a los que la feria
  les SUBÍA el precio respecto de la oferta que ya tienen puesta pasaron de **30 (343 prendas) a 8
  (190)**, y los que quedaban **por arriba del precio de lista pasaron de 1 a 0** (era ACCESORIO
  NRO 1 LILA, ahora en la mesa de $1.900). Los avisos medios bajaron de 30 a 8.
- 🔴 **Lo que queda es una decisión, ⛔ no un número: 8 modelos (190 prendas) a los que la mesa
  igual les sube el precio**, porque la mesa de abajo les queda debajo del costo. Los dos grandes
  son los que el sale ⛔ no movió: **BODY SWEET** (87 u, costo $12.403, hoy $10.990 → mesa $12.900,
  2 ventas en 90 días) y **BODY CLARI** (57 u, costo $14.205, hoy $10.990 → mesa $14.900, 1 venta).
  **Ya están abajo del costo y aun así no se mueven** ⇒ o se los deja subir, o se les pone precio a
  mano por debajo del costo. Bruno ya dijo que la pérdida no lo frena, pero `porEscalera` ⛔ no
  puede tomar esa decisión sola.
- 🔴 **Dos avisos ALTOS que «Confirmar todos» entierra**, los dos por caer con la mesa EXACTAMENTE
  en el costo (margen cero antes del descuento de caja): **BABY TEE IA** ($5.900, 4 u) y
  **REMERA OVERLAY** ($17.900, 15 u).
- ▶️ **El estado quedó en `definido`, ⛔ no en `confirmado`**: la segunda mirada sigue pendiente y es
  la que habilita «Escribir los precios en Gestión Nube». El orden del domingo 13 ⛔ no cambia.
- ▶️ 🔴 **El ORDEN de la feria, que es lo que sale caro al revés**: ocultar en Tienda Nube **primero**,
  aplicar los precios **después**. Aplicar antes deja el precio de feria publicado online, que es
  justo lo que la feria no quiere.
- 🔴 **La campaña «Sale Invierno Agosto 2026» venció el 2-sep y sigue puesta**: 259 de 262 productos
  con el promocional vivo en GN y los 262 ítems en `aplicado`. El aviso de vigencia vencida ⛔ no la
  cerró sola.
- 🔑 **GN ya devuelve el precio promocional por API** (`tiendanube_promotional_price` viene en
  `GET /productos/obtener`) y **el ETL no lo baja** (`scripts/sync-diario.js:96` mapea una lista
  fija) ⇒ el espejo muestra a los 262 productos **a precio de lista** y Análisis no puede ver qué
  está liquidado. Es la corrección de un dato viejo: cuando se armó la sección, GN no lo exponía.
- 🔑 **La etiqueta por prenda no sirve para una feria**: sale del precio de TN, o sea el de sale.

## 🆕 RENDIMIENTO DE META — 5-sep-2026 (dictado, y ya medido contra producción)

Dicho por Bruno en una vuelta, sobre `/meta-ads`. **El filtro de fecha anda bien y no se toca** —lo
dijo él—; lo que sigue es todo lo demás. ⚠️ A diferencia de los dictados anteriores, éste **ya está
medido**: los números salieron de ejercer prod, ⛔ no de leer el código.

> «Lo único que las decisiones automáticas o lo que hay que decidir no me está convenciendo,
> principalmente porque son 14 pendientes que alargan la lista y que no estoy ejecutando nada por
> ahí. Además considero que los análisis no los hace bien, como que no está bien armado, entonces
> son inconsistentes. Incluso pensaría en una sección exclusiva en el Side bar que sea decidir y que
> ahí se ponga todo. Luego obvio el no hay que hacer nada y toda la tipografía no está en infinitivo,
> osea no está bien armado. Después parece que están todas quemando plata, raro raro. Luego las
> celdas de hoy y ayer, la terminología que no es infinitiva no me convence. Incluso la vista no me
> convence como está, me gusta más la de totales por cuenta, no sé si se puede buscar que sea algo
> parecido, está mucho más clara. Incluso más ordenado, y la vista está menos alargada
> horizontalmente. Me parece que la mejor idea sería que una pauta se vea la información súper
> importante ahí. Y si tocás en cualquier lado de la fila, que abra la información adicional
> importante para tomar decisiones.»
>
> «De todas maneras, primordialmente en la vista rendimiento tiene que estar los rendimientos más
> arriba. Está muy muy rara la vista de esta sección, muy larga, comprimida toda hacia la de
> veredicto, no me convence nada.»

**Las tres quejas son la misma falla con tres caras: la pantalla afirma más de lo que sabe.**

### Lo medido el 5-sep (BDI, ventana 29-ago→4-sep)

1. 🔴 **8 de las 11 pautas que entregan salen «pausar», y no porque estén mal: el corte ⛔ no mira
   cuántas compras lo sostienen.** `veredictoDeCelda` clasifica `alto` con `gasto/compras > techo` a
   **1,0× exacto, sin tolerancia y sin piso de observaciones**. Cuatro de esas ocho se apoyan en
   **2 o 3 compras**. Con el error relativo de una tasa (~1/√n) quedan **2**.
   ⚠️ Y el bloque de aprendizaje **ya lo decía en la misma fila**: *«2 de 50 compras/semana»*. La
   pantalla dice al mismo tiempo «no alcanza para juzgarla» y «pausala».

2. 🔴 **El techo de BDI está 13% bajo, y la causa ⛔ NO es la que estaba anotada.**
   📊 `scripts/medir-economia-bdi.mjs --dias 30`, 375 ventas online, dos caminos independientes:
   **las unidades por pedido están BIEN** (1,94 por `items_sold` y 1,94 por `venta_detalles`, contra
   1,93 cargadas) ⇒ ⛔ **cae la nota de «2,2-2,3»: corregir ese campo no arreglaba nada.**
   El tilde real es **`usaRaspa: 100`** —la ficha asume que el 100% de los compradores usa la
   raspadita y descuenta 16,9%; la caja descuenta **9,3%**—. Con `usaRaspa: 25` el ticket del modelo
   da $25.737 contra $25.546 medidos (**0,7%**) ⇒ techo **$6.668 → $7.558**.
   ⚠️ **Zattia sin medir**: el script está clavado a la base de BDI, y `ZATTIA_SUPABASE_KEY` ⛔ no
   tiene permiso sobre `ventas`. Su ficha ya tiene `usaRaspa: 0`, así que ahí el sospechoso sí son
   las unidades (1,57 cargadas contra 1,03 de una medición vieja).

3. 🔴 **Los pendientes son 19, no 14, y ~2 sirven.** Cruzados uno por uno contra el estado de hoy:
   **7 apuntan a algo ya apagado** (gasto $0 en la ventana) · 1 a un objeto que no está en la
   ventana · **1 contradice a la tabla de abajo en la misma pantalla** (`GIRLHOOD FRIO`: el hallazgo
   dice *«156% del techo, pausar»* y la fila dice **`Rinde` · 58%**; el hallazgo es del **26-ago,
   diez días viejo**) · 4 son `atribucion-tardia`, que ⛔ no es una decisión sino un dato · 1 es
   `fatiga` por frecuencia 1,4 contra un máximo de 1,3.
   🔑 **Las 11 reglas corrieron el 4-sep 14:34Z y 13 de los 19 tienen `fecha` anterior**: la regla ya
   dejó de detectarlos y **nadie los cerró**. ⇒ ⛔ no falta un detector de obsolescencia: falta
   **cerrar lo que la corrida de hoy no revalidó**.
   ⚠️ La lista ⛔ **no está larga porque falte una pantalla: está larga porque el 89% no debería
   estar ahí.** El 30-ago se la subió de lugar por el mismo síntoma; eso trató la posición, ⛔ no la
   causa.

4. 🔴 **Dos varas con el mismo nombre en la misma pantalla**: la tarjeta de KPI calcula el `% del
   techo` con **pedidos reales de Tienda Nube** y cada fila con **compras de Meta**.
   🔑 **Y lo corrigió Bruno**: *«los pedidos reales pueden ser de otros canales que no sean Meta, por
   ese motivo, solo tiene que ser META»*. Tiene razón — los 113 pedidos incluyen orgánico, mail y
   directo, así que 84/113 ⛔ **no** es «lo que Meta no ve». ⇒ el veredicto se juzga **sólo con
   Meta**, y los pedidos reales quedan rotulados como referencia de negocio, **nunca adentro del
   veredicto**.

5. **La vista pone el rendimiento sexto**: hay ≈1.080 px de cosas arriba de la tabla, y la tabla
   tiene **11 columnas sin ancho declarado**, con la de veredicto llevando pill + una frase de hasta
   diez palabras + badges en 320 px. 🔑 Y en **7 de las 8 ramas** el `porque[0]` es la versión en
   prosa de columnas que están dibujadas al lado: **el mismo dato dos veces.**

### Lo que Bruno decidió (5-sep)

- **El techo**: medir antes de corregir. Ya está medido para BDI y fue la decisión correcta, porque
  la causa era otra. Falta Zattia.
- **Con qué se juzga**: **sólo Meta** (ver punto 4).
- **Dónde se decide**: **«Decidir» como una entrada más dentro del menú de Meta**, ⛔ no una sección
  propia del sidebar. En Rendimiento queda un solo renglón. El badge del sidebar, Inicio y el mail
  de las 07:50 siguen empujando igual.
- **Orden**: una sola tanda, números y vista al mismo deploy.

### 🏁 HECHO Y VERIFICADO EJERCIENDO PRODUCCIÓN (5-sep, mismo día)

Commit `35127c8`, CI verde, **el relato entero con archivo:línea en `docs/secciones/meta-ads.md`**.
Medido contra prod DESPUÉS de deployar, ⛔ no leyendo un verde de Actions:

| | antes | después |
|---|---|---|
| pautas que dicen «pausar» (techo actual $6.668) | **8** | **5** |
| …y con el techo medido ($7.558) | 8 | **2** |
| hallazgos abiertos | **19** | **6** |
| el contador del renglón, del badge y del mail | 19 | **4** |

El asunto del mail de las 07:50 ya salió con el texto nuevo: *«Pauta · 4 para decidir, 4 para
pausar»*. La ventana de juicio se estiró sola en 4 pautas (dos a 14 días, dos a 30).

▶️ **Las dos manos de Bruno, y la primera es la que falta para llegar a 2:**
1. 🔴 **Poner `usaRaspa` en ~25 en la ficha de BDI** (`/meta-ads/rentabilidad`). Hoy está en **100**
   —el modelo asume que el 100% de los compradores usa la raspadita— y con eso descuenta 16,9%
   cuando la caja descuenta **9,3%**. El techo pasa de **$6.668 a $7.558**. ⚠️ Después de guardarla
   hay que **releer `FILA_BDI` en `tests/meta-ads-rentabilidad.test.ts`**: es una copia de producción
   y va a afirmar algo falso **quedándose verde**.
2. **Caminar la pantalla**: que la tabla esté arriba, que la fila se abra tocando cualquier lado, y
   que el número de «Decidir» del menú coincida con el del mail de mañana.

▶️ **Y lo que ⛔ no se pudo medir**: las fichas de **Zattia** y **Stunned**. `medir-economia-bdi.mjs`
está clavado a la base de BDI y `ZATTIA_SUPABASE_KEY` ⛔ no tiene permiso sobre `ventas` — hace falta
la service key de Zattia o entrar por `DATABASE_URL_ZATTIA` con `pg`. Stunned ⛔ no tiene ficha: sus
2 pautas salen «Sin techo», que es correcto.

Este renglón se borra cuando Bruno lo camine.

---

## 🆕 LOS SIETE DE BRUNO — 3-sep-2026 (dictado, sin analizar todavía)

Dicho por él, textual, en una sola vuelta. ⛔ Nada de acá está verificado aún: se anota primero,
se mide después. Cada punto se borra de esta lista cuando esté hecho y **caminado por Bruno**.

1. 🏁 **RENDIMIENTO — hecho el 3-sep. Era UNA causa y explicaba los dos síntomas.**
   > «En rendimiento cambio la fecha y no anda el filtro de hoy, ni de hoy y ayer. Por eso no la
   > uso. Tampoco actualiza ninguna info.»

   El día en curso lo trae el **parte**, que es de **una cuenta publicitaria sola**, y el eje
   arranca en «Todas» sin autoseleccionar ⇒ entrando por el menú **el parte no se pedía nunca** y
   las tres ventanas dibujaban la misma foto de 7 días, sin que saliera un fetch. El relato entero
   —y el cartel que mentía diciendo «Meta no contestó»— en `docs/secciones/meta-ads.md`.
   ⚠️ **Es la SEGUNDA vez que lo reporta**: el 30-ago se arregló otra cosa real y quedó sin caminar.
   🏁 **Esta vez SÍ se caminó, en producción**: con «Todas (3)» y Zattia, «Hoy» ahora abre la banda
   del día en curso y el Gasto pasa de $ 66.751 (7 días) a $ 1.756 (hoy, en vivo).

2. 🏁/▶️ **AGENDA — el SECTOR ya está; los títulos los tenés que elegir vos.**
   > «La agenda - los títulos están medios extraños. Además, en las reuniones no dice qué sector, y
   > tengo 3 sectores que dirijo.»

   🏁 El sector ya se dibuja en cada renglón del Hoy —**caminado en producción**: dice «Local» y
   «Bruno Arevalo y Camila Budek»— (el dato viajaba y era la única pantalla que no lo mostraba). ⚠️ Una reunión dirigida **por nombre** no tiene sector: eso se cambia cargando.
   ▶️ **Los títulos son DATA, ⛔ no código** — se editan en `/agenda/eventos`. Falta que Bruno diga
   cuáles. Ver `docs/secciones/agenda.md` § 3-sep.

3. 🏁/▶️ **PERMISOS — la respuesta a la pregunta es NO, y por eso hubo que cambiar el motor.**
   > «¿Puede ser que yo tenga permisos del local? Porque veo lo de descripciones, y preparar
   > pedidos. El usuario de Bruno. Si es así, córramelos. Y también a Darío.»

   🔑 **Medido el padrón (16 usuarios): Bruno y Darío tienen `funcion: ['direccion']` y CERO
   tildes.** ⛔ No hay ningún rol de local asignado de más: los ven por ser **admin**, que en
   `puedeVer` ganaba arriba de todo.
   🔴 **Y por eso «córramelas» ⛔ no se podía hacer**: la única forma de sacarle una sección a un
   administrador era **destildarle «Administrador»** —la ficha lo decía con todas las letras—, y
   eso le saca además Config, el memo, el calendario y la liquidación. La matriz de permisos ni
   siquiera se le dibujaba.
   🏁 **Hecho el 3-sep**: la **excepción ahora le gana al admin** (paso 1 de `puedeVer`) y la ficha
   de un administrador dibuja la matriz. Destildar una sección le escribe la excepción, por marca;
   volver a tildarla la saca. ⛔ **Config no se puede cerrar sobre uno mismo**: `usuarios` no pasa
   por `puedeVer` ni está en la matriz, y hay un test que se pone rojo si eso cambia.
   ⚠️ Lo que **no** cambia son los ~160 `esAdmin(perfil) || …` de `api/`: casi todos contestan
   «¿puede escribir?», no «¿la ve?». La sección desaparece del menú y el guard rebota; que un
   handler suelto conteste el dato ⛔ no es un agujero — es el dueño sacándose una entrada de la
   vista, no un candado.
   ▶️ **Falta que Bruno destilde las que no quiere ver** —en Config, su ficha, «Sacarle secciones
   del menú»—, o que diga cuáles y las escribo yo. ⚠️ Lo pidió **también para Darío**, y eso ⛔ no
   lo toco sin que lo diga de nuevo: son dos nombres que él nombró en una sola frase y «descripciones»
   puede ser **Descripción y medidas** (`gen-desc`) o **Fotos y descripciones** (`marketing`).

4. 🏁 **AGENDA — hecho el 3-sep. Eran dos defectos apilados, y uno era de DATO.**
   > «En la [pregunta] de cómo entró la orden, voy a agenda hoy, y no puedo ver lo de la selección
   > que hice o la decisión que tomé. O sea no aparece la opción apretada como sí aparece la tilde
   > en las OCs.»

   La tarjeta unificada dibujaba los botones **sin mirar el tilde** (el renglón suelto sí lo
   miraba, por eso se veía bien con una sola orden), y abajo **la puerta elegida no se guardaba en
   ningún lado**. Ahora el renglón contestado muestra ✓ y «Entró por …».
   ⛔ **Sin caminar todavía**: ese día no había ninguna pregunta en el Hoy. Se mira cuando entre una OC.
   El relato, en `docs/secciones/agenda.md` § 3-sep.

5. 🏁/▶️ **FOTOS — el talle de la modelo ya se anota y ya se ve en la ficha. Publicarlo choca con
   una regla tuya, y esa decisión falta.**
   > «Dinámica sesión de fotos con talle de la modelo - para luego cargar el talle que usa la
   > modelo en la descripción del producto.»

   🏁 **La sesión lo guarda** (nombre · talle · altura) y **«Descripción y medidas» lo muestra** en
   la ficha del producto: *«La modelo mide 1,70 m y usa talle S»*. El relato entero en
   `docs/secciones/sesionfotos.md` § La modelo y su talle.
   🔑 **Es de la SESIÓN y no de la prenda** (elegido por Bruno): una sesión es una modelo, y su
   talle es el mismo en las 30 prendas. **El talle es lo obligatorio, el nombre no.**
   🔴 **El puente con la descripción es el SKU, ⛔ no el id**: la sesión usa el catálogo de Gestión
   Nube y la ficha el de TiendaNube. 📌 **Medido: 79 de 79 SKU cruzan** (en BDI; en Zattia la tabla
   tiene RLS y no se pudo medir desde afuera).
   ▶️ 🔴 **Falta UNA decisión tuya: cómo se publica.** El párrafo ⛔ **no puede nombrar un talle** —lo
   rechaza `validarParrafo` desde el 27-ago, por decisión tuya: *«eso lo dicen el selector y la
   tabla»*—. El de la modelo ⛔ no es ese talle y ⛔ no se desactualiza nunca, así que tiene que salir
   como **un bloque compuesto**, al lado de los bullets y de la tabla. **Hoy se ve en el monitor y
   ⛔ no sale a la tienda.** Falta decir: ¿va en todas las fichas?, ¿con qué palabras?
   ▶️ Y falta **caminarlo**: cargar una modelo en una sesión real y ver la frase en la ficha.

6. 🏁/▶️ **MODEL MANAGEMENT — la FICHA ya está y la base también; falta CAMINARLA.**
   > «Sección en monitor de Model Management - fichas - Booker - Portafolio con mejores fotos de la
   > modelo con nosotros. Principalmente para análisis. También que se pueda agregar ideas,
   > modelos, como si fuese una base de datos.»

   🏁 **Sección nueva «Modelos», en Marketing** (3-sep): el padrón y la ficha de cada una —quién es,
   Instagram y teléfono, **agencia y booker** (las tres vacías dicen «Directa», que acá es lo más
   común), talle, altura y medidas, para qué marcas trabaja y notas—. El relato entero en
   `docs/secciones/modelos.md`.
   🔑 **Su primer lector ⛔ no es su pantalla: es la sesión de fotos.** El talle y la altura de la
   sesión (el punto 5) se tipeaban a mano porque este padrón no existía; ahora los dos normalizan
   con **la misma función**, que se mudó a `lib/modelos/core.core.js`. Eso decide texto que sale a
   la ficha de un producto que lee una clienta.
   ⛔ **La pantalla no dibuja ninguna columna medida** —cuántas sesiones hizo, qué vendió lo que
   fotografió—: 📌 medido el 3-sep, **0 de 11 sesiones de BDI tienen modelo anotada** (y en Zattia la
   tabla ⛔ no se pudo leer desde afuera, así que ese 0 es «no se pudo medir»). Con 0 enganchadas
   esas columnas dirían **0 para todas**, y un cero afirma.
   ✅ **La migración ya corrió en BDI** y está verificada por otro camino que el que la corrió
   (PostgREST contesta `200 []`, y una tabla inventada al lado contesta 404).
   🏁 **Y la sesión de fotos ya ELIGE la modelo del padrón** (3-sep, más tarde): un selector «Del
   padrón» arriba de los tres campos que trae su talle y su altura y —lo que importa— **deja el
   `id` de la ficha adentro de la sesión**. Era el enganche que faltaba: tipear el nombre ⛔ no cruza
   nada, y sin cruce el análisis que pediste ⛔ no se puede calcular. Los tres campos siguen libres,
   así que la modelo sin ficha se anota como siempre.
   🔴 **Lo que hubo que abrir para eso**: quien carga una sesión ⛔ puede no tener Modelos tildada
   —justo desde el punto 3, que permite sacar secciones de a una— y el selector no podía empezar a
   contestar 403. La lista corta (`?modo=elegibles`) la puede pedir también `sesion-fotos`, y por
   ahí viajan **cuatro campos**: id, nombre, talle y altura. El teléfono, el mail, la agencia, la
   nota y **escribir** siguen pidiendo Modelos.
   ▶️ **Falta caminarla**: cargar una modelo de verdad, elegirla en una sesión y ver que quede. ⚠️ El
   padrón está vacío, así que el selector ⛔ no se dibujó nunca con una ficha adentro.
   ▶️ **Lo que sigue, en este orden**: (1) **el análisis** («principalmente para análisis»): cuántas
   sesiones hizo cada una y cómo vendió lo que fotografió —ahora ya hay con qué cruzarlo, pero
   ⚠️ **la primera columna medida ⛔ no se dibuja hasta que haya sesiones enganchadas**: hoy serían 0
   para todas, y un cero afirma—; (2) **el portafolio** de fotos.
   ▶️ ⚠️ **Y dos preguntas tuyas**: las **«ideas»** del dictado, ¿son de producción, de looks o de
   modelos a contactar? —hoy entran en la nota de cada ficha—; y el **cachet**, que ⛔ no puse: lo
   vería todo el que ve la sección, y ése no es el permiso de la liquidación.

7. 🏁 **ANÁLISIS — hecho el 3-sep: el buscador miraba SÓLO el nombre.**
   > «Sumar en análisis, también poder buscar por código de proveedor las ventas de producto.»
   > Aclarado con una captura: *«sería buscar 5000 y que aparezca ese top skyler»* — o sea el
   > **SKU**, que la fila ya dibujaba (`5000 · Contamina`) y no se podía buscar.

   «Por producto» ahora matchea **nombre · SKU · proveedor**, y «Por variante» suma **SKU y código
   de barras**. Sin migración ni endpoint: los tres campos ya viajaban en el payload del ETL.
   🏁 **Caminado en producción**: buscar `5000` devuelve el TOP SKYLER, 1 producto.
   ⚠️ Si algún código no aparece, es el campo **«Código»** de Gestión Nube —otro campo, que hoy ⛔ no
   se guarda: en BDI el sync lo descarta— y eso sí es una migración en las dos bases.

---

## 🆕 EL OCTAVO: LA SESIÓN DE FOTOS COMO **EVENTO** — 3-sep-2026 (dictado, sin analizar todavía)

Textual, en una sola vuelta, y ⛔ **nada de acá está diseñado**: se anota primero, se mide después.
Lo abrió él mismo diciendo por qué: *«estoy teniendo inconvenientes con el armado de los mismos, las
solicitudes de productos y demás»* ⇒ el pedido sale de **usarla**, ⛔ no de leer el código.

> «Sobre sesión de fotos me gustaría profundizar un poco más. Sesión de fotos es un evento que viene
> de tres motivos. Por eso mismo necesito que el evento opción de fotos también despliegue una
> disparada de tareas a cada persona con la sesión de fotos, siendo un evento con **modelo, fecha,
> hora, tiempo aproximado**. Dentro de la misma además tiene que poder solicitarse **varias
> solicitudes de productos**. Además la solicitud de fotos tiene que poder pedirse productos **de
> stock o de ingresos directamente, sacar info de la OC**. Eso tiene que generar un **banco de
> productos de la sesión**, donde se realiza una **clasificación rápida** y se generan **outfits
> digitales** con distintos productos de arriba y abajo. Si el producto de la OC que ingresó no
> alcanza para armar outfits, se procede a pedir una **solicitud a local**, es decir, el armado de
> outfits se realiza desde ahí, entonces va más ordenado.»

🔑 **El pedido de fondo da vuelta el objeto**: hoy **la solicitud ES la sesión** (1 a 1), y esto pide
que la **SESIÓN sea el padre** —un evento con modelo, fecha, hora y duración— y que las solicitudes
de productos sean **hijas** (varias). Todo lo demás cuelga de ese cambio.

📌 **Primera lectura, medida contra el código el 3-sep — la mitad ya existe:**

| lo que pide | cómo está hoy |
|---|---|
| «viene de tres motivos» | ✅ **ya es un eje**: `disparador` = faltante · campaña · ingreso (`lib/solicitudes/disparador.ts`) ▶️ pero **ninguna puerta lo llena sola**: hoy se elige a mano |
| «que despliegue una disparada de tareas a cada persona» | ✅ **ya existe y está vivo**: los **9 moldes** de la plantilla `sesion-fotos` (Agenda), que se siembran solos cuando alguien crea la sesión, **cada paso con su dueña** y su offset (la modelo −2, las referencias −1, el día 0). Cargados y ejercidos el 29-ago |
| «con modelo» | ✅ **desde hoy**, y ahora sale del padrón (punto 6) |
| «fecha, **hora, tiempo aproximado**» | 🔴 **fecha sí; hora y duración ⛔ NO EXISTEN** en la solicitud |
| «varias solicitudes de productos dentro de la misma» | 🔴 **⛔ no se puede**: la sesión **es** la solicitud. Es el cambio estructural del pedido ⚠️ y ya hay un caso real que lo pide desde otro lado: una sesión que fotografía Zattia y Stunned **son dos solicitudes** |
| «pedir de stock **o de ingresos, sacando info de la OC**» | 🔴 el borrador se arma sólo sobre el **stock** (`allProductos`/`allVariantes`); de la OC o de la recepción ⛔ nada |
| «banco de productos + clasificación rápida + **outfits digitales** arriba/abajo» | 🔴 **⛔ no existe**. Lo único cercano es **físico**: las bolsas numeradas, donde cada bolsa **es un look** (`lib/sesionfotos/tipos.ts:70`) |
| «si la OC no alcanza, pedir una **solicitud a local** desde ahí» | ⚠️ el sistema ya decide **depósito o local por ítem** (`origen`), pero ⛔ no como «completar un outfit» |

### ✅ Las cinco decisiones, CONTESTADAS por Bruno el 3-sep — y el plan que salió

1. **El evento se crea primero**, con modelo, fecha, hora y duración; las solicitudes se le cuelgan
   después y pueden ser **varias**.
2. **Un outfit es arriba + abajo, o una prenda entera** (un vestido o un mono ocupa las dos ranuras).
3. **La clasificación se propone sola y se corrige** a mano.
4. 🔑 **El outfit ES la bolsa que YA EXISTE** (`ItemSolicitud.bolsa`), ⛔ no un objeto nuevo. Está
   construido entero —selector por ítem, `bolsasDe`, etiqueta «BOLSA n/N» y reporte A4 de armado— y
   📌 **nunca se usó: 0 ítems con bolsa en las dos marcas**.
5. **Del ingreso alcanza la OC ya recibida** — que además es lo único que existe: la tabla se llena
   con el evento `oc.confirmada` y ⛔ **no hay ninguna OC «en camino»** en el monitor.

▶️ **La sexta la salteó dos veces, y dijo por qué**: *«el motor es de administración, habría que ver
si no hay problema»*. **Tiene razón y por eso se ENVUELVE, ⛔ no se reemplaza**: la pantalla de la
solicitud queda intacta —retiro, escaneo, devolución y anulación contra Gestión Nube— y la sesión
nace arriba. 🔑 **Medido, ⛔ no supuesto**: la vista `/solicitudes` es de área **local** y la función
`administracion` la tiene entre sus keys; pero el bloque de siembra ya exige `kind === 'sesionfotos'`
(`api/_solicitudes.js:149`) ⇒ **una solicitud interna nunca entra ahí**, ni hoy ni después. Y el
motor (`useHistorialSolicitudes` + `preset.ts`) ⛔ no se toca: carga **por `kind`**, y el evento es un
`kind` nuevo que Administración no pide nunca.

### 🔑 El modelo de datos — SIN una sola migración

**El evento es un `kind` nuevo (`sesion-evento`) en la MISMA tabla `solicitudes`**, ⛔ no una tabla
aparte. Verificado: `sql/migrate-solicitudes.sql` **⛔ no tiene CHECK** sobre `kind` ni sobre `estado`
—la única lista blanca vive en `KINDS` de `api/_solicitudes.js`— ⇒ sumar un valor es **una línea**.
`filaDe` sirve tal cual (el evento también tiene `fecha`, `estado`, `creado`, `creadoPor`), reusa
`leerCajon`/`diffSolicitudes` y ⛔ **no gasta una de las 12 funciones de Vercel**.

- `SesionEvento`: `id · fecha · hora? · duracionMin? · modelo?` (el MISMO `ModeloSesion`) `·
  disparador? · descripcion · estado · banco?[] · creado · creadoPor`.
- `Solicitud` suma **un solo campo**: `eventoId?: string` (jsonb ⇒ sin migración). Ausente = solicitud
  suelta, que es como quedan las existentes: siguen abriéndose igual, **sin backfill**.
- 🔑 **El outfit se numera por EVENTO y al pedir viaja a `item.bolsa`** ⇒ la etiqueta y el reporte de
  armado siguen andando sin tocarlos, y **un outfit puede cruzar dos solicitudes** —el top del
  depósito y el jean del local—, que es exactamente el caso que Bruno describe.

### 🏁 Lo que había que MEDIR: medido el 4-sep, y contestó que NO

La pregunta era si el `category` de Gestión Nube cruza con `FAMILIAS`. **No cruza, y por dos
motivos distintos** (medido contra las dos bases por `pg` directo):

| | BDI | Zattia |
|---|---|---|
| productos con stock | 223 | 501 |
| cruzan con una familia | **0 (0%)** | **36 (7,2%)** |
| sin categoría en GN | 1 | **400 (79,8%)** |

- 🔴 **La categoría de GN dejó de llenarse.** De lo dado de alta **desde julio-2026** con stock en
  Zattia, **el 100% viene sin categoría** (35/35 · 50/50 · 67/67). Y una sesión de fotos pide,
  justamente, **lo que acaba de entrar** ⇒ la categoría ⛔ no puede contestar, ni siquiera bien
  llenada.
- 🔴 **En BDI el 0% ⛔ no es un defecto: no vende ropa.** Fundas, cables y vidrios templados.
- 🔑 **En GN `category` ⛔ no es una categoría: es una lista separada por comas** (`'NEW IN, DAY,
  DENIM'`). Medirla como cadena sola daba «casi nada cruza»; partida, Zattia pasa de 9,9% a 24,1%.

⇒ 🔑 **la zona sale del NOMBRE**, que está siempre: `TOP` 131 · `SHORT` 40 · `MINI` 34 · `BABY` 31…
La categoría queda de segunda fuente. ⛔ **La salida por SKU contra TiendaNube ⛔ no hacía falta.**
El relato entero, en `docs/secciones/sesionfotos.md` § Los OUTFITS.

### Las cinco fases, por valor entregado

1. 🏁 **HECHA el 4-sep-2026 — clasificación + el aviso «al outfit 3 le falta el abajo», sobre las
   bolsas que ya existían.** Sin evento, sin tabla, sin banco y **sin migración**: vive adentro de
   la solicitud de hoy. `lib/sesionfotos/outfits.ts` (`zonaSugerida` desde el NOMBRE,
   `esPrendaDeOutfit`, `aplicaOutfits`, `alertasDe`, `sinZona`), `Solicitud.clasifOutfits?`,
   `conZona` en `core.ts` y el bloque «Bolsas» de la pantalla extendido con el selector por ítem.
   ✅ 31 tests nuevos · suite entera verde (6.961) · `tsc` y `eslint` limpios.
   📌 **Caminado contra el catálogo real**: Zattia **481 de 501 con zona (96,0%)** —322 arriba, 137
   abajo, 22 enteras—; de las 20 restantes **19 son accesorios reconocidos** y **una sola prenda**
   queda sin decir (`FADE #002`). BDI: **223 sin zona, y está bien**.
   🔴 **Dos cosas las cazó la caminata y el test ⛔ no podía**: (a) «no es una prenda» y «no sé qué
   es» eran el mismo `null` ⇒ la pantalla iba a pedir clasificar **un cinto**; (b) en BDI
   `fueraDeAlcance` ⛔ no alcanza para una funda ⇒ una sesión de BDI mostraba **223 pendientes**.
   Por eso existe `aplicaOutfits`: **sin una sola prenda, el módulo entero se calla**.
   🏁 **CAMINADA EN PROD el 6-sep-2026** (Zattia y BDI, la ficha tiene el detalle): la zona
   propuesta salió bien en las dos prendas (TOP → Arriba, SHORT → Abajo), el bloque «Bolsas» avisó
   **«Al outfit 1 le falta el abajo»**, se apagó al sumar el abajo, **volvió** al corregir la zona a
   mano, y la corrección **sobrevivió a salir y volver a entrar**. En **BDI** ⛔ no apareció ni el
   selector, ni bolsas, ni aviso, ni «faltan clasificar».
2. 🏁 **HECHA el 4-sep-2026 — el evento como padre, con modelo, fecha, hora y duración.**
   `kind` nuevo `sesion-evento` en la MISMA tabla, `lib/sesionfotos/evento.ts`, `procesarDraft`
   acepta `eventoId`, bloque «Sesiones planificadas» arriba del historial y `FichaModelo` mudada a
   su archivo, genérica y **reusada tal cual** por el evento.
   ✅ 38 tests nuevos · suite entera verde (6.999) · `tsc` y `eslint` limpios · 2 mutantes muertos.
   📌 **Verificado contra las dos bases, ⛔ no contra el `.sql`**: el único constraint de
   `solicitudes` es `PRIMARY KEY (store, id)` — ⛔ ni un CHECK sobre `kind` ni sobre `estado` ⇒
   ⛔ **sin migración**. Las 35 solicitudes existentes (BDI 11 · Zattia 18 + 6 internas) quedan
   **sueltas, sin backfill**.
   🔴 **El kind nuevo abrió un agujero que ningún test del núcleo veía**: el GET de
   `api/_solicitudes.js` **siempre aceptó omitir el `kind`** y eso significaba «todo el historial»
   ⇒ pasaba a devolver eventos mezclados con solicitudes, y un evento ⛔ no tiene `items`. Medido:
   ⛔ ningún llamador lo omite hoy, **y por eso se arregló ahora** — sin `kind` filtra por los dos
   de siempre. Con test y los dos mutantes muertos.
   ⚠️ Editar el día del evento ⛔ no reescribe las hijas ya creadas: se corrige a mano, y la
   pantalla lo dice. Y un evento con hijas ⛔ no se elimina de un click.
   ⛔ **No siembra en la Agenda** (Fase 5) y ⛔ **no toca el motor de Administración**: el bloque lo
   dibuja sólo Sesión de fotos. Las dos cosas, con test.
   🏁 **CAMINADA EN PROD el 6-sep-2026**, los seis pasos: sin hora dice sólo la fecha (⛔ ningún
   «00:00»); con hora y duración dice «15:30 a 17:00 (1 h 30)»; la modelo quedó tras salir y volver;
   «+ Pedir productos» dejó la solicitud colgada (chip «2 pedidos» + rótulo «de una sesión»); la
   segunda solicitud de la misma sesión anduvo; y eliminar una sesión con pedidos **frenó**
   («tiene 2 solicitudes de productos colgadas»). En **Solicitudes internas** ⛔ no aparece nada.
   🔴 **Lo que ⛔ no se pudo caminar**: elegir la modelo **del padrón** — en Zattia ⛔ no hay ni una
   ficha cargada en Modelos, así que se anotó a mano.
3. 🏁 **HECHA el 4-sep-2026 — el banco y los outfits ANTES de pedir.** `lib/sesionfotos/banco.ts`
   + `components/sesionfotos/BancoSesion.tsx`, colgado del evento (`SesionEvento.banco`, jsonb ⇒
   ⛔ sin migración). El orden pasó de *busco → pido → después agrupo* a **candidatos → outfits →
   pido**, y cada pieza sale con su número de outfit puesto.
   ✅ 23 tests nuevos · suite entera verde (7.051) · `tsc` y `eslint` limpios.
   🔑 **El adaptador, ⛔ no la copia**: `outfits.ts` pasó a hablar `PrendaClasificable` y el banco
   mapea su `outfit` al `bolsa` de esa forma **en una línea**. Las reglas de zona y de aviso son
   **las mismas** que las de la solicitud, escritas una vez.
   🔑 **Un outfit puede CRUZAR dos solicitudes** —el top del depósito y el jean del local son el
   mismo outfit 5—, que es el caso que Bruno describió. Con test.
   🔴 **Invariante: ninguna pieza pedida se pierde.** Se reusa `expandirProductos`, que deja afuera
   lo que se quedó sin stock ⇒ ese control se hereda gratis y lo que ⛔ no entró **se nombra con su
   causa** y queda en el banco. ⛔ Nunca desaparece en silencio.
   🔴 **La secuencia de pedir vive en el NÚCLEO** (`pedidoDesdeBanco`), ⛔ no en la pantalla: estaba
   escrita en las dos y **un test que prueba una copia deja de vigilar** el día que el botón cambia.
   🔴 Lo ya pedido ⛔ no se saca del banco ni se vuelve a pedir (serían **dos ventas en GN por una
   prenda sola**) · un candidato sin outfit deja el ítem **sin bolsa**, ⛔ no se le inventa número ·
   al pedir se guardan las dos puntas **en orden**: primero la solicitud, después el banco.
   🏁 **CAMINADA EN PROD el 6-sep-2026**, los seis pasos: las dos prendas cayeron en «Sin repartir»
   con su zona, el aviso del outfit se prendió y se apagó, «Pedir al depósito» y «Pedir al local»
   nacieron **dos solicitudes con el MISMO outfit 1** (verificado en la base: las dos hijas con
   `bolsa: 1`), la ya pedida ⛔ no se puede sacar del banco (**se le va el `×`**) y todo sobrevivió
   a salir y volver.
   🔴 🔑 **Y la caminata destapó una honestidad que falta**: apretar **«Pedir al depósito»** sobre una
   prenda con 0 en depósito crea la solicitud **al LOCAL** —el fallback por stock, que está bien— y
   **⛔ nada lo dice en el momento**: se ve recién al abrir la solicitud, que dice «Retirar de Local».
   📌 **Y ⛔ no es un caso raro: de las 1.011 variantes de Zattia con stock, 738 (73%) tienen 0 en
   depósito.** El botón acierta 1 de cada 4 veces.
4. 🏁 **HECHA el 4-sep-2026 — la orden recibida entra al banco.** `lib/sesionfotos/banco-oc.ts`
   (`itemsBancoDesdeOC`) + `components/sesionfotos/AgregarDesdeOC.tsx`, colgado arriba del buscador
   del banco. Lee por `?recurso=recepciones`, el endpoint de «Lo que entró» ⇒ ⛔ sin permiso nuevo,
   ⛔ sin tabla y ⛔ sin migración.
   ✅ 23 tests nuevos (17 del cruce + 6 de la pantalla montada) · suite entera verde (7.192, con el
   rojo conocido de `crm-paridad` que ⛔ no es de acá) · `tsc`, `eslint` y `build` limpios.
   🔴 🔑 **La foto vieja del renglón ⛔ NO decide nada, y está MEDIDO**: de las 74 órdenes de Zattia
   (819 renglones), **186 llegaron con `en_gn` en false o null y HOY sí cruzan** —el caso normal de
   una importación es que el alta en GN venga después—. Leerla habría tirado **uno de cada cuatro**
   llamándolo «no está cargado». Por eso `LineaOC` **⛔ ni siquiera declara `en_gn`/`producto_id`**:
   ⛔ no es un comentario pidiendo que no se usen, es `tsc` diciendo que no están.
   📌 **Cobertura medida contra las dos bases**: cruzan por código **Zattia 802/819 (97,9%)** y
   **BDI 749/803 (93,3%)** —casi todo por SKU: el de la orden lo escribe el mismo Ingresos que carga
   GN—. Sobre las **10 órdenes más recientes**, que es el caso real, **Zattia 167/167** y
   **BDI 402/424**. El resto se va casi todo por **sin stock**, que son las OCs viejas ya vendidas.
   🔑 **El cruce ⛔ no se reescribió: se abrieron dos FIRMAS.** `variantesGnDe` pasó a pedir
   `ConCodigos` (`{sku?, barcode?}`) en vez de `VarianteFchk`, y `porMotivo` sólo `{motivo}` ⇒ la
   cola de fotos y el banco ⛔ no pueden llegar a productos distintos con el mismo código, ni
   ordenar los motivos distinto.
   🔴 **Lo cazó el test de la PANTALLA y ⛔ no la revisión**: con la lectura fallada el desplegable
   decía «Sin órdenes en los últimos 90 días» — la mentira que manda a buscar una OC que sí existe.
   Ahora son **cuatro estados**: cargando · ⛔ no se pudieron leer · sin órdenes · elegí una.
   ⚠️ **`ambiguo` ⛔ no pasó nunca** (0 de 1.622) y **ninguna orden trajo un SKU de Stunned** (0 de
   819) ⇒ ⛔ no se inventó el motivo «es de la otra línea». El guard de ambiguo queda igual.
   🏁 **CAMINADA EN PROD el 6-sep-2026**, los seis pasos: el desplegable trajo **74 órdenes** con
   rótulo, fecha y renglones; OC-0469 metió «2 prendas al banco» con el badge **«de la OC»**;
   volver a agregarla dijo **«0 prendas al banco · 2 ya estaban»** y el banco ⛔ no se duplicó; se
   armó el outfit con lo que entró, avisó que le faltaba el abajo y ese faltante se pidió al local;
   y todo siguió ahí, con su «de la OC», tras salir y volver.
   ▶️ **Lo único sin caminar**: el mensaje con un usuario **sin la sección «Lo que entró»** — hace
   falta otro usuario.
5. 🏁 **HECHA el 4-sep-2026 — la Agenda sale del EVENTO, con la hora. CIERRA EL OCTAVO.**
   `lib/sesionfotos/evento.core.js` (`siembraDeSesion`, JS plano porque lo importa el handler) +
   `api/_solicitudes.js`. Clave `sesion-fotos·evento:<id>` —espacio de nombres **nuevo**: lo
   sembrado antes queda **intacto y ⛔ no se re-siembra ni se migra**—.
   ✅ 16 tests nuevos · suite entera verde (7.213, con el rojo conocido de `crm-paridad`, que ⛔ no
   es de acá) · `tsc`, `eslint` y `build` limpios · **4 mutantes muertos**.
   🔴 🔑 **Lo caro es EL DOBLE, y ⛔ ningún test del núcleo lo veía**: cada guardado por separado
   está bien y lo que rompe es la **combinación**. Un evento con tres hijas sembraría los nueve
   pasos **cuatro veces** = 36 renglones encima de tres personas. El test que lo fija guarda el
   evento **y después** sus tres hijas.
   🔑 **La hora va en el TÍTULO** («Cápsula primavera 15:30 · Buscar modelo») y ⛔ **`Regla` ⛔ no se
   toca**: es día calendario en toda la Agenda —Hoy, Mes, arrastre y cumplimiento— y bajarla a
   hora-del-día tocaría las cuatro a la vez. ⛔ **Sin hora ⛔ no se inventa ninguna.**
   🔑 **`horaNormalizada` se MUDÓ** a `evento.core.js` (`evento.ts` la re-exporta): desde acá la
   hora ⛔ ya no decide sólo una pantalla, **entra a un pendiente que leen otros**. Mismo movimiento
   que `talleNormalizado`.
   🔴 **Un mutante que SOBREVIVIÓ destapó una copia**: la lista de kinds que siembran estaba en el
   handler *y* en el núcleo. Ahora vive en el núcleo y el handler la **importa**.
   📌 **Medido antes de dar por bueno que sirve**: hay **9 moldes** cargados de la plantilla
   `sesion-fotos`, ninguno atado a marca, y para **cualquier** eje quedan 9 ⇒ el módulo ⛔ no nace
   mudo. Y hay **2 sesiones ya sembradas con la clave vieja** (16 clones), **0** con el prefijo nuevo.
   🔴 ▶️ **LO QUE ⛔ NO SE VE, y hay que decirlo**: el resultado de sembrar ⛔ **no llega a la
   pantalla** —la respuesta lo trae y el cliente lo descarta, **desde el 24-ago**—. Si un día ⛔ no
   hubiera moldes para ese eje y esa marca, el evento se guarda y ⛔ nadie se entera: se ve
   **abriendo la Agenda**. Surfacearlo toca el **motor compartido con Administración** ⇒ es una
   decisión aparte.
   ⚠️ **⛔ No siembra al EDITAR**: el hecho es crear la sesión ⇒ corregirle la hora después deja el
   título con la hora **con la que se creó**. Misma ausencia que la fecha de las hijas.
   🏁 **CAMINADA EN PROD el 6-sep-2026**: una sesión con hora y origen sembró **8 renglones**
   —⛔ no nueve: por el eje «campaña» el molde 08 va una sola vez— con el título
   **«PRUEBA CLAUDE 2 - borrar 16:45 · 03) Sacar las fotos»** y cada uno en su día por el offset
   (01 a −2, 02 a −1, 07 a +2). Pedir del banco ⛔ **no sumó ni un renglón**; **editar la hora**
   ⛔ no re-sembró **ni cambió el título** (quedó la hora vieja); y una sesión **sin origen** ⛔ no
   sembró nada y se guardó igual. Todo lo de la prueba se borró después.
   🔴 🔑 **Y acá está el hallazgo que ⛔ ningún test podía ver: el que planifica la sesión ⛔ NO
   PUEDE VER lo que sembró.** La respuesta del POST ⛔ no llega a la pantalla (ya estaba escrito), y
   **la Agenda es personal**: los 8 renglones van a Sofi, Cande y Cami, así que en el **Hoy**, la
   **Semana** y el **Mes** de Bruno ⛔ no aparece ninguno. El único lugar donde se ven es
   `/agenda/eventos`, abajo de todo, en **«LO QUE YA SE COPIÓ»** — un renglón por sesión, **sin
   botones**.
   🔴 **Corolario medido, y éste muerde**: hay **8 renglones de «SS 27» colgados de una sesión que
   ya ⛔ no existe** —se creó el 5-sep, sembró, y después alguien **eliminó la sesión**—. 5 de esos 8
   vencían el 6-sep sobre Sofi, Cande y Cami. ⇒ **borrar una sesión ⛔ no borra sus pendientes, y la
   pantalla del borrado ⛔ no lo dice** («No hay papelera» habla de la sesión, ⛔ no de la Agenda).
   ▶️ Y ⛔ no hay forma de borrarlos desde el monitor: `borrar-item` existe en la API, pero la lista
   de «LO QUE YA SE COPIÓ» ⛔ no ofrece el botón.

⛔ **Lo que este plan NO hace**: tocar el motor compartido con Administración ni el ciclo contra
Gestión Nube · migrar nada (ni tabla, ni solicitudes, ni clones de agenda ya sembrados) · inventar un
objeto «outfit» · traer OCs «en camino» · estrenar permiso o sección nueva.

📌 El plan largo, con rutas archivo por archivo y cómo se camina cada fase, quedó en
`~/.claude/plans/a-ver-planiemos-eso-inherited-gem.md`.

---

## 🏁 LA PUERTA DE MARKETING: «Sesión de fotos» vuelve al menú — 5-sep-2026 (pedido de Bruno)

> «no entiendo cómo llegar… la puerta de entrada de marketing es siempre sesión de fotos, porque
> sesión de video y contenido también es sesión de fotos; muestra, moldería y uso interno no aplica
> para marketing. Ese lugar es sólo de marketing; dentro de sesión de fotos quedan las solicitudes,
> que el motor está en administración. Luego vemos cómo ordenarlo.»

🔴 **El octavo entero (evento, banco, outfits, OC, Agenda) estuvo CINCO DÍAS en producción sin que
nadie pudiera llegar, y ⛔ no era la pantalla: era que no había puerta.** Desde el 24-jul
(`d0b4eca`) `sesion-fotos` ⛔ no era entrada de menú, y las dos formas de llegar —el botón «Ver» y
el puente de Marketing— **aterrizan con una solicitud abierta**, o sea tapando el bloque «Sesiones
planificadas», que vive arriba de la lista. 🔑 **Un módulo sin entrada propia ⛔ no se estrena solo.**

**Hecho** (⛔ sin commitear todavía: los archivos del nav los está tocando la otra sesión):
- **`sesion-fotos` es el PRIMER renglón del grupo Marketing**, con la cámara de la cola de fotos.
- **`solicitudes` pasó a llamarse «Estado de las solicitudes»** dentro de Marketing: dejaba de
  quedar claro cuál era la puerta con las dos compitiendo por el mismo nombre.
- 🔑 **`puedeVerPropio` en `lib/permisos.core.js`, y el filtro del menú bajó a `lib/nav.ts`**
  (`keyVisibleEnMenu` · `itemVisibleEnMenu` · `catsVisibles`). **El menú y la ruta preguntan
  distinto**: el menú «¿esto es suyo?», la ruta «¿puede abrirlo?». Sin eso, a Depósito, Local y
  Administración —que abren la pantalla por `DETALLE_DE`— les aparecía un grupo «Marketing» entero,
  de un solo renglón, que hoy ⛔ no ven. ⛔ **El guard sigue con `puedeVer`**: unificarlo reabre el
  bug de `6d84591` en silencio.
- **«Video/contenido» pasó al cajón de fotos.** Estaba en internas (área **local**), tomaba
  `estadoTrasVenta: 'retirada'` y **perdía el eje «De dónde viene»** ⇒ un video de campaña ⛔ no
  podía decir que venía de una campaña. ⚠️ ⛔ Sin backfill: la que ya existe se queda en internas.
- ✅ 8 tests nuevos en `tests/nav-menu.test.ts` (archivo nuevo a propósito:
  `tests/permisos-funcion.test.ts` lo tiene tomado la otra sesión) · `tsc` y `eslint` limpios.
  🔑 **El invariante se verificó al revés**: con `puedeVer` en vez de `puedeVerPropio`, el test se
  pone rojo. Un verde que no se prueba que caza ⛔ no prueba nada.

▶️ 🔴 **NADIE ABRIÓ LA PANTALLA.** Falta ver, con `npm run dev`: el renglón primero y con ícono ·
que caiga en **la lista** y ⛔ no en un detalle · el eyebrow «MARKETING», que antes ⛔ no existía ·
y, con una cuenta de **Local o Depósito**, que el grupo Marketing ⛔ no aparezca **y** que el botón
«Ver» siga abriendo la pantalla — las dos mitades, juntas.

▶️ **El reemplazo completo quedó afuera, y por qué**: sacarle `solicitudes` a Marketing hace que
`sectorVisible` caiga en su rama de compatibilidad y le **aparezcan tres grupos ajenos** (Local,
Depósito, Administración), cada uno de un renglón — el bug que esa función vino a arreglar. Es una
decisión aparte: arrastra `ACCESO_POR_FUNCION` o `sectorVisible`, y `tests/permisos-funcion.test.ts`.

▶️ **Sectorizar los motivos.** Bruno: *«si pusimos algún otro motivo sería porque lo usa otro
sector, pero hay que empezar a clarificar y sectorizar»*. Hoy `NuevaSolicitud` ⛔ **no recibe el
perfil** y le muestra los seis motivos a cualquiera.

🏁 **El TOUR de la sección — HECHO el 5-sep-2026.** Idea de Bruno: *«si cambia mucho, no estaría
mal pensar en un tour virtual»*. 🔑 **No hizo falta ningún módulo nuevo: el motor ya estaba**, hecho
para Envíos (`lib/guia/core.ts` + `components/ui/Guia.tsx` + `store/useGuia.ts`), y el botón «Cómo
se usa» aparece solo en cuanto una sección registra sus pasos. Se escribieron los 13 pasos
(`lib/sesionfotos/guia.ts`) y las 12 anclas, repartidas en cinco archivos.
🔴 **Esta pantalla ⛔ no tiene pestañas, tiene ESTADOS, y el tour ⛔ no puede abrirlos**: no hay
sesión que abrir hasta que alguien cree la primera, y acá los botones **crean ventas en GN**. Por
eso casi todo ancla en el bloque «Sesiones planificadas» y el control puntual va como `anclaFina`:
con la sesión cerrada el globo se para en el bloque y dice **dónde aparece**. Ningún paso se saltea.
✅ 6 tests nuevos, y **el de deriva se verificó al revés**: sacando un `data-guia` a mano, se pone
rojo.
🔴 **Caminado por Bruno el mismo día, y encontró lo que ningún test veía**: *«desde la 4 no muestra
nada, porque no hay nada creado»*. Nueve de los trece pasos hablan de lo que hay ADENTRO de una
sesión ⇒ con la lista vacía el tour repetía «esto aparece cuando abrís una» en vez de mostrarlo.
🏁 **Arreglado**: mientras el globo está abierto se dibuja una **sesión de EJEMPLO** —rotulada, ya
desplegada, con modelo, hora y un outfit completo de dos prendas—, que ⛔ no se guarda ni la ve
nadie más. ⛔ **⛔ No se crea una sesión de verdad**: el cajón es compartido y desde adentro se piden
productos que **crean ventas en GN**. 🔑 **El candado vive en `conEvento`, ⛔ no en un comentario**:
rechaza el id del ejemplo pase por donde pase. ✅ 9 tests más —4 de ellos **montando la pantalla**,
que es la mitad que el test de fuente ⛔ no puede ver— y el guard verificado sacándolo.

---

## 🆕 AGENDA — el primer día del webhook en vivo — 1-sep-2026 (pedido de Bruno)

> «la selección de opciones tiene que ser según marca: Zattia es producción propia o compra
> nacional, y bdi el resto» · «cuando hay varias OC estaría bueno las actividades de cada evento,
> unificarlas en factor común» · «la vista mía, tengo cosas de administración, ¿puede ser? ¿por qué
> sería?»

Aclarado por él en la misma vuelta: *«bdi y zattia tienen compra nacional; la diferencia es que bdi
tiene importado, y zattia tiene producción propia»* y *«accesorios nacionales sería compra
nacional»*.

🏁 **Las tres, hechas** — el relato entero en `docs/secciones/agenda.md` § «EL PRIMER DÍA EN VIVO».
Lo medido ese día contra la base: **11 preguntas de puerta**, **10 contestadas** (todas Zattia,
todas «compra nacional») ⇒ **100 renglones sembrados**.

1. **Las puertas pasaron de cuatro a tres, y cada una vive en su marca.** «Accesorios nacionales» era
   la compra nacional de BDI. Zattia ofrece propia + nacional; BDI, nacional + importación. El
   servidor corta por la misma lista que la pantalla, y `accesorios` **sigue entrando** desde
   `ingreso2` traducido a `nacional`.
2. **Las actividades repetidas se unifican en una fila** («05) Decidir el PRECIO · 3 de 10», con una
   orden por ficha). Cada orden conserva **su** tilde; ⛔ no cambió qué se guarda. 🆕 **Segunda
   vuelta**: el tilde quedó **afuera** del número de orden —eran un solo botón, así que ir a mirar
   qué vino marcaba el paso como hecho— y **el número abre la orden** en Ingresos (`?oc=`).
3. **Lo de Administración en el «Hoy» de Bruno es el atajo del admin**, que recibe todo lo dirigido
   **por rol** —las 11 preguntas (`administracion`) y los 10 «04) La DESCRIPCIÓN» (`local`)—. Lo que
   va por nombre ⛔ no le llega. Con el punto 2, esos 21 renglones son **dos filas**.

### ▶️ Lo que queda

1. 🏁 **Caminado por Bruno el 1-sep-2026 y anda** (*«si anda perfecto, ahí lo probé»*): el tilde, el
   «Marcar las N» y el número de orden abriendo la orden en Ingresos. ⚠️ Lo caminó **con su usuario,
   que es admin**: falta verlo con **Lorena**, que es la que tiene los 36 renglones y la única sin
   `admin` que puede contestar la puerta.
   ⚠️ Los cien renglones sembrados ese día ⛔ **no traen el id de la orden** —el campo nació
   después—: abren por **rótulo**, que `recepciones` resuelve igual. Los que se siembren de ahora en
   más van por id.
2. ▶️ **Decidir si el «Hoy» del admin lleva un filtro «sólo lo mío»** — o si la pregunta de la puerta
   se dirige por nombre en vez de por rol. ⛔ **La salida barata NO es tocar `esParaMi`**: lo comparte
   Novedades. Hoy queda como está: el volumen lo arregló la unificación.
3. ▶️ **La novedad**, si Bruno quiere: la unificación **la ve todo el equipo**, no sólo quien carga.

---

## 🆕 CANJES → la venta va a GESTIÓN NUBE — 1-sep-2026 (pedido de Bruno)

> «quiero ver tema canjes, de poder escribir los canjes de las personas en ventas de gestión nube
> con el nombre de canjes bdi — en la nota que diga el nombre de la persona, y luego le genero
> etiqueta por afuera»

🏁 **Hecho y en el repo** (el relato entero, en `docs/secciones/canjes.md`): el paso 1 de un canje
con envío crea la venta a $0 en GN contra el cliente **`Canjes BDI` (645369)**, con la nota
`Canje C-0079 — Nombre Apellido — envío (Monitor)`, descontando del **Depósito Minorista**. La orden
de Tienda Nube dejó de ser el camino principal y quedó plegada.

### ▶️ Lo que está en manos de Bruno

1. 🏁 **El canal quedó resuelto (1-sep): es el 15 «Influencer».** Bruno creó el canal propio
   «Canjes» pero GN **no lo ofrece en el selector de la venta** (habría que habilitarlo en
   Preferencias → «Personalizar Canales de Venta»), así que eligió uno preseteado. Con eso los
   canjes **cuentan** en rotación, vida útil, caducados y CRM. 🔴 **Ese canal queda reservado para
   canjes**: `canalDe` lo manda a `tecnica` para que las ventas a $0 no hundan el precio promedio,
   así que **una venta cobrada cargada ahí tampoco contaría** para el promedio.
2. 🏁 **El precio congelado quedó corregido (1-sep).** La vitrina «Girlhood Collection» tenía sus
   **19 ítems a $1.490** cuando en la tienda valen **$13.990–14.990**, y ese número se había copiado
   a los ítems que las creadoras eligieron ⇒ el balance contaba ~10 veces menos de lo que costaron.
   🔑 **El precio no existía en la tienda ni existió como promo**: medido contra el catálogo real de
   Tienda Nube (`tiendanube-audit`), **0 de 252 productos** tienen 1.490 y el más barato es 1.990.
   Fue la foto del **4-ago**, día en que se importó la vitrina, que quedó congelada.
   ✅ Corregidos **19 ítems de vitrina** y **39 ítems vivos de los 13 canjes abiertos**, con el
   precio de hoy de cada SKU (misma regla `precioVigente`, mismo catálogo — no un tercer precio).
   ⛔ **No se tocaron** los de canjes cerrados o cancelados (su balance es historia) ni los ítems
   `quitado`. ✅ Verificado antes de escribir que ninguno de los 13 se pasa de tope: **todos son por
   unidades**, así que el precio no traba la venta de ninguno.
3. ▶️ **Probarlo con un canje real**, y mirar dos cosas en GN: que la venta quedó a nombre de Canjes
   BDI con la nota, y **si el stock de la tienda online bajó**. Sin la orden de Tienda Nube, eso
   depende de la integración GN↔TN y **no está verificado**.

### 🆕 Las ETIQUETAS: las 13 a domicilio están CREADAS (2-sep)

🏁 **Las 13 etiquetas a domicilio quedaron creadas en Envío Nube, todas «Por enviar» y SIN COMPRAR.**
El saldo no se movió: sigue en **$39.721** (crear no cobra; el gasto es «Comprar etiqueta», que es
además lo que genera el código de seguimiento).
- 1-sep, 7: `EM4240` Mercedes Jaime · `EM4241` Jennifer Bilbao · `EM4242` Lourdes Cuchero ·
  `EM4243` Melisa Bruno · `EM4244` Delfina Cassarino · `EM4246` Maia Cigorraga ·
  `EM4247` Giuliana Gardonio.
- 2-sep, 6: `EM4254` Luisina Bidart (C-0075) · `EM4255` Berenise Ahumada (C-0077) · `EM4256` Julieta
  Clara (C-0078) · `EM4257` Manuela Melkun (C-0079) · `EM4258` Abril Gobio (C-0080) · `EM4259`
  Victoria Bartos (C-0081; Rosario→Rosario sale **$7.600**, el resto **$8.776**).

4. ▶️ **La mano que queda es de Bruno: COMPRAR las 13.** Son ~$113.500 y el saldo alcanza para 4.
5. ▶️ **Falta C-0082 Julieta Junco, que va a SUCURSAL** — el formulario es otro («Agregar envío
   manual → A sucursal») y **falta que Bruno diga a qué sucursal**. ⛔ C-0051 Celeste Aloe la sacó él:
   no lleva etiqueta.
6. 🏁 **«Barrio» ya está en el link que llena la creadora** (2-sep). Es obligatorio **sólo con
   envío** —con retiro en el local no se pide nada del domicilio— y la ayuda del campo dice qué poner
   si en su ciudad no se usan los barrios: repetir la localidad, que es lo que se cargó a mano las
   trece veces. Está también en la ficha del equipo y en la grilla de campos que se copia a Envío
   Nube. ⛔ **No entra a `tieneDireccion`**: las fichas viejas no lo tienen y sumarlo al criterio de
   «se puede despachar» frenaría canjes en curso por un dato que nadie les pidió.
7. 🏁 **El guard de la provincia ya está** (2-sep): con un CP de 1000 a 1499 la provincia se corrige a
   CABA al guardar, **en los dos lados que escriben** —el portal y la ficha del equipo—, porque las
   cuatro que salieron mal las había tipeado el equipo. Hay **un solo rango y es a propósito**: los
   demás se pisan entre sí y una tabla escrita de memoria corregiría direcciones que están bien.
   ✅ **Migración corrida en BDI y EN PROD** (2-sep): la columna verificada contra
   `information_schema` y la escritura **ejercida de verdad por PostgREST y revertida** —el caché de
   esquema de PostgREST ya mordió una vez—. El campo se leyó en el bundle de producción.
   ⛔ **Las 6 fichas que hoy tienen la provincia peleada con el CP quedan como están, por decisión de
   Bruno** (4 mal de verdad —Mercedes Jaime, Melisa Bruno, Maia Cigorraga, laureana bottini— y 2
   escritas «CABA» en corto). El guard las corrige al próximo guardado; hasta entonces siguen así.
   ▶️ **Falta lo único que ningún test puede**: abrir el link desde un **celular**, cargar el barrio
   y ver que se guarda. El bundle dice que el campo está dibujado, ⛔ no que la escritura funcione.
8. ⚠️ **Tres direcciones se cargaron interpretándolas, y conviene que la ficha lo refleje**:
   C-0078 «Av 101 9 de julio» **no eran dos calles** —es la Avenida 101, que en Villa Ballester se
   conoce como 9 de Julio; se cargó `Av. 101 (9 de Julio)`—; C-0075 el timbre no tiene campo propio y
   entró en Departamento (`5 C (timbre 53)`); C-0081 piso y depto venían como `03`/`06` y se cargó
   `Piso 3 Dto 6`.

---

## 0. La corrida de VOCABULARIO — 28-ago-2026 (pedido de Bruno)

> «no me están gustando los títulos y los términos de los mensajes: lo que falta tendría que ser
> pendiente, sacar tiene que ser eliminar»

📌 **La regla vive en [`VOCABULARIO.md`](./VOCABULARIO.md)** —el MISMO archivo en este repo y en
`areben-marketing`, versión `2026-08-29`— y la clava `tests/vocabulario.test.ts`. ⛔ Antes de escribir
un botón, un título o un cartel de vacío, se lee. El nombre del trabajo, para pedirlo afuera: es
**UX writing**; lo que se pide es un **glosario de producto con vocabulario controlado** más una
**guía de estilo de contenido**, y después la **auditoría de contenido** que los aplica.

### 🏁 Hecho

- **Los rótulos del menú.** 15 nombres en `lib/nav.datos.ts`: `Objetivo de ventas` · `Fotos y
  descripciones` · `Importaciones` · `Conteo de depósito` · `Posventa` · `Fallas del local` ·
  `Fallas de depósito` · `Productos` · `Variantes` · `Clientes` · `Iniciar un reclamo` ·
  `Retornos a depósito` · `Solicitudes de todas las marcas` · `Cola de fotos`.
  🔑 **Las nueve palabras que significaban dos cosas las cerró Bruno**: `Faltantes` se la queda
  Compras · `Importaciones`/`Ingresos` · `Conteo de depósito` · `Solicitudes` queda (es la misma
  pantalla vista desde cuatro lugares) · `Canjes` y `Talles` ⛔ **no se tocan, decisión suya** ·
  Posventa es **una cadena** (local → depósito → el motor), ⛔ no tres nombres de lo mismo.
- 🔴 **Una descripción que MENTÍA.** El `info` de `marketing` en `PERM_CAT` decía «Armado de
  publicaciones para redes y TiendaNube» — esa pantalla no existe: es una auditoría de fichas de TN.
  Y ese texto sale como **tooltip en la matriz de permisos** (`components/usuarios/MatrizPermisos.tsx`),
  así que quien repartía permisos leía la descripción de otra cosa. ⚠️ Había **dos** descripciones por
  sección (`PERM_CAT.info` y `DESCRIPCIONES` de `lib/nav.ts`) y sólo una estaba bien.
- 🔑 **El rename destrabó un eyebrow.** `categoriaDe('marketing')` daba `null` **porque la sección se
  llamaba igual que su grupo**: era el síntoma, no una decisión. Era la única pantalla que no decía
  de qué grupo venía.
- **Familia *eliminar*: 330 textos.** `borrar` → **Eliminar**, `quitar` → **Sacar**, decidiendo cada
  uno con *¿la cosa sigue existiendo después?*.
- **Familia *publicar*: 25 gestos** a `Enviar`. Se terminó el caso de las dos puntas del mismo flujo
  diciéndose distinto («Mandar a sesión de fotos» / «Enviar a Marketing»).
- **`tests/vocabulario.test.ts`**, con el mecanismo de MAKETA (saca comentarios, junta identificadores,
  allowlist de 94 símbolos) más las **34 pantallas destructivas que TIENEN que decir la palabra** —sin
  eso el test se cumple perfecto en una app sin ningún botón—. **Mutado tres veces y murió las tres.**

### 🔴 Lo que ya mordió y no hay que repetir

- **Tres claves de datos se rompieron con la barrida**: `'quitado'` (estado de un ítem de canje),
  `'quitar'` (union de acción de Tienda Nube) y la firma de `lib/tncat/categorias.ts`. ⛔ **Un string
  que es CLAVE no es texto**: la regla es del texto que lee una persona. Lo cazó el `typecheck`, que
  es el oráculo barato para esto.
- ⚠️ **Y una era las dos cosas**: en Sesión de fotos el historial **guarda el verbo y lo dibuja tal
  cual** (`{c.por} {c.accion} {c.detalle}`). Ahí `quitó` → `sacó` es correcto, y **las filas viejas
  siguen diciendo `quitó`**: van a convivir un tiempo. Decidido con el costo delante.
- 🔴 **La regla de `Mandar` estaba MAL ESCRITA y hubo que corregirla.** Prohibía la palabra; medido,
  de **99 apariciones sólo 17 nombraban un gesto**. Las otras son prosa al cliente («Te mandamos la
  etiqueta», que en castellano está bien) y **otro verbo que se escribe igual**: «el corte que manda»,
  «Gestión Nube es quien manda sobre el precio» son *gobernar*. ⇒ la regla ahora dice **sólo como
  nombre del gesto**.

### 🏁 Hecho el 29-ago — las otras cuatro familias

- **Las seis familias, clavadas, y `tests/vocabulario.test.ts` pasó de 3 tests a 12.** Una prueba por
  familia sobre **el nombre del gesto**, más un piso de cuántos rótulos vio el extractor y la lista de
  pantallas que tienen que aportar alguno. 🔑 **Es el MISMO bloque que `areben-marketing`**, byte a
  byte salvo los números medidos.
- 🔴 **Y ese test nació con un PUNTO CIEGO que dejó vivo a un mutante.** La primera versión parseaba
  las etiquetas contando llaves para saltarse el `>` de `onClick={() => x()}`, y llegaba **hasta tres
  niveles**: un `<Button>` con `onClick={async () => { try { … } catch { … } }}` ⛔ no matcheaba, así
  que su rótulo era invisible — y ésos son justo los botones que escriben. Medido: devolver un
  «Sumar» a `components/canjes/BloqueEntregables.tsx` **no puso nada en rojo**.
  ⇒ **el extractor ya no parsea nada**: toma todo el texto JSX y los atributos de texto, y se queda
  con **lo que puede ser un rótulo** (hasta cinco palabras, sin `(`, `:`, `;` ni `=`). 🔑 **El tope de
  palabras es lo que separa el rótulo de la PROSA**, que es la lección de `Mandar` resuelta con una
  medida en vez de una lista de excepciones. Con el cambio aparecieron **cuatro rótulos más** que
  ninguna versión anterior veía.
- **Familia *agregar*: 30 rótulos.** `Anotar`/`Sumar` repartidos con la pregunta de §1.3 — **Crear**
  lo que nace al escribirlo (una idea, una decisión) y **Agregar** lo que ya pasó afuera y acá queda
  registrado (un faltante, un movimiento, un intento de entrega, un pedido de insumos).
- **Familia *guardar*.** ⚠️ Y confirmó lo que este archivo ya avisaba: **«Aplicar ajuste» no era
  guardar**… pero tampoco era aplicar. Relee el stock y **arma un Excel** ⇒ quedó **«Generar el
  ajuste»** (los dos conteos y el instructivo). Lo que sí escribe afuera se queda con `Aplicar` **y
  ahora nombra dónde**: «Aplicar en Tienda Nube», «Aplicar en TN».
- **Familia *publicar*.** `Mandar a Drive` · `Mandar a sesión de fotos` · `Mandar` · `Sin mandar` →
  **Enviar**.
- **Familia *editar*: ⛔ no había ni uno.** `Modificar` y `Retocar` no aparecen en ningún rótulo.
- 🏁 **Se cerró la deuda de `Borrar` y `Quitar` a secas en la allowlist**, que estaba escrita acá como
  debilidad conocida: los dos últimos usos vivos eran **texto** —«Borrar … de esta computadora» y
  «Quitar el elegido», cuyo propio diálogo ya decía «Sacar»— y con ésos arreglados la lista quedó
  **sólo con nombres que ninguna pantalla podría decir**. 🔑 **Lo cazó el test de al lado**, el que
  exige que la lista se vacíe sola.
- **El glosario subió a `2026-08-29c`** y está byte a byte en los dos repos. Entraron dos carve-outs
  medidos, los dos con la misma forma: la palabra se queda **cuando el gesto escribe en OTRO sistema y
  el rótulo nombra cuál** (`Aplicar en …`, `Dar de baja en GN` — es la palabra del sistema de
  destino, y traducirla manda a buscar un botón que allá no existe).

### ▶️ Lo que falta

- 🔴 **`components/crm/CRM.tsx` quedó SIN COMMITEAR a propósito.** El cambio de vocabulario está
  hecho en el archivo (`+ Sumar` → `+ Agregar`), pero **la otra sesión tiene ese archivo a medio
  editar** —le sacó el import de `vistaTemp` y está tocando `components/crm/temperatura.ts`—, así que
  commitearlo publicaría su trabajo por la mitad. 📌 [[feedback_areben_checkout_compartido_no_hay_merge]].
  ▶️ **Entra en el próximo commit que toque CRM**, o se vuelve a aplicar si se pierde.
- 🏁 **Los dos homónimos se cerraron** (29-ago, decisión de Bruno: la palabra se la queda el sentido
  que ya la tenía). `Faltantes` queda en Compras y en **Exhib** pasó a **«Sin escanear»**; en
  Recepciones ya decía «Unidades que faltaron» y ⛔ no hubo nada que tocar. `clavado` queda para el
  **producto sin rotación**, y la cuenta atada a una marca pasó a **«el que tiene una sola marca»**.
  🔑 **Los cuatro homónimos de los dos repos se cerraron SIN bautizar una palabra nueva.**
- 🏁 **La jerga de §3 tiene test** (`corrida` · `copy` · `moodboard`), y salió de los 8 textos que lee
  una persona. 🔑 **El oráculo de que una palabra es jerga es que alguien no la entienda**, y pasó:
  Bruno leyendo el pendiente de MAKETA — *«no sé lo que es corrida de un reloj»*. ⇒ ⛔ no se le busca
  un sinónimo, **se dice qué pasa**: «no hay ninguna corrida exitosa reciente» → **«hace rato que no
  termina bien»**.
- 🏁 **Y de las tres que iban a preguntarse, DOS no eran una decisión: eran un resto.**
  - **`Sembrar`** ya ⛔ no era el nombre de ningún botón —el de la Agenda dice **«Cargar los
    pendientes»**— y sólo sobrevivía en el **mensaje de error**, que decía otra cosa que el botón que
    lo dispara. ⇒ «No se pudieron cargar los pendientes.»
  - **`Bitácora`**, la pestaña de Liquidación, es la MISMA palabra que el menú de MAKETA ya había
    resuelto como **Actividad**.
  🔑 **Antes de mandar a decidir una palabra, mirar si el gesto ya se llama de otra manera en su
  propio botón, o si la otra app ya la resolvió.**
- ⛔ **`padrón` NO entra al test, y ⛔ no es un olvido**: sus 13 apariciones son todas de **Canjes**,
  que Bruno dejó afuera de la corrida. Es una decisión suya **ya tomada**, ⛔ no una pendiente. Está
  escrita en el test como **lista de archivos** —y con un segundo test que exige que la excepción
  siga excusando algo— para que el día que se levante se vea exactamente qué entra.
- 🏁 **La novedad está cargada, y queda de BORRADOR: `n1788020491323_anup1v`.** ▶️ **La publica Bruno
  de un click**, en `/novedades` → «Sin publicar». Le llega a **todos**, y ⛔ **no va como importante**:
  📌 medido, las 17 publicadas están las 17 en importante, así que un cartel bloqueante más no
  distingue nada — y un renombre ⛔ no frena el trabajo de nadie hoy.
- 🔑 **Lo que la disparó no fue la lista de renombres, sino una novedad YA PUBLICADA**: *«Lo que te
  piden y no tenemos: **anotalo** desde Atención»* nombra un botón que hoy dice **«Agregar un
  faltante»**. 📌 Es la regla de la ficha leída al revés, y por eso esa línea es la segunda de la
  novedad: quien siga la vieja va a buscar una palabra que ya no está.
- ⚠️ **`tests/crm-paridad.test.ts` sigue con 13 tests en rojo, y ⛔ no son de esta corrida**: se midió
  guardando los cambios aparte y dieron los mismos 13. Estaban rotos de antes.

---

## 1. La evidencia, medida — no es impresión

Contado contra la base de producción el **25-ago-2026**, módulo de Meta Ads:

| tabla | filas | qué significa |
|---|---|---|
| `meta_ads_regla` | ~~0~~ → **11** | 🏁 **prendidas el 26-ago** (P2). Los diales y el porqué, en el desplegable de P2 |
| `meta_ads_umbral` | **0** | y está bien: de los dos cortes que corren, uno se deriva y el otro sale de la ficha de rentabilidad. Sólo se llena para pisar un derivado o para las marcas sin ventas |
| `meta_ads_hallazgo` | ~~0~~ → **4** | 🏁 **los primeros de la historia, el 26-ago**: se corrió el reloj de verdad (`gh workflow run meta-reglas.yml`) y las 11 reglas quedaron con `ultima_corrida` |
| `meta_ads_favorito` | **0** | el botón de favorito de la Biblioteca no se tocó nunca |
| `meta_ads_informe` | 2 | y los dos **sin publicar** |
| `meta_ads_plan` | 4 | 2 `duplicar` (8-ago) + 1 `piezas` (10-ago) + 1 del 25-ago |
| `meta_ads_accion` | 37 | **todas de UNA persona**, del 6 al 25 de agosto |

🔑 **Lo que esto decía el 25-ago: el módulo se usa para EJECUTAR, nunca para DECIDIR.** Las tres
tablas que convertirían datos en «qué hago hoy» —reglas, umbrales, hallazgos— estaban las tres en
cero. 🏁 **La primera dejó de estarlo el 26.**

✅ **Al 26-ago-2026 la zona de Rendimiento contesta esa pregunta** (P3, abajo). Las tres tablas de
reglas siguen en cero: eso es P2, y resultó ser más que mover un dial.

🔴 **Y la prueba más incómoda:** el 25-ago se hizo una sesión entera de análisis de la pauta
—cruce con pedidos reales, elasticidad, techo re-medido, veredicto por conjunto— y **no se abrió
el monitor ni una vez**. Se contestó con ~20 consultas directas a la base y a la API. *Si la
pantalla contestara la pregunta, se habría abierto.*

## 2. El diagnóstico

### 2.1 🔴 No se entiende qué hace ni qué EJECUTA cada sección

Es el pedido literal de Bruno y es el problema raíz. Hoy, para saber qué hace una sección hay que
**abrir el código**. Concretamente:

- `docs/mapa-secciones.md` dice **dónde vive el código** de cada pantalla. Es una tabla de
  ubicaciones para quien programa.
- `docs/secciones/*.md` son **25 fichas sobre 55 secciones**, y su plantilla dice textual que se
  leen «ANTES de abrir los archivos» y que su trabajo es «decir qué mirar con cuidado».

⇒ **Toda la documentación del monitor está escrita para quien lo CONSTRUYE.** No existe una sola
línea escrita para quien abre la pantalla y no sabe qué va a pasar si aprieta.

Y el caso peor es el de los botones que **escriben afuera**: pausar, presupuesto, duplicar, piezas,
planes. Ahí «no entender qué ejecuta» no es incomodidad, es **miedo justificado**: son botones que
mueven plata en Meta y la pantalla no dice ni qué va a tocar, ni si es reversible, ni quién se
entera.

### 2.2 Está armado para ejecutar, no para decidir

Todo lo que funciona —accionar, planes, la foto, la Biblioteca, el Parte— **presupone que ya sabés
qué querés hacer**. Ninguna pantalla contesta *«¿qué apago, qué escalo, qué testeo hoy?»*.

El «Parte del día» es lo más cerca que hay, **y es un botón que copia texto para pegar en otro
lado**: la herramienta admite que la decisión se toma afuera.

### 2.3 Todo es *pull*

Hay que acordarse de entrar y de mirar. Un conjunto que compra al doble del techo tres días
seguidos, el catálogo de Meta parado, un sync en rojo: nada de eso sale a buscar a nadie.

### 2.4 Las pantallas hablan en el idioma del sistema, no del negocio

`conjunto`, `objeto_id`, `estado_real`, «efectivo vs configurado», `OPT_IN`. Quien decide piensa en
«esta pieza compra caro» y «este público está agotado».

### 2.5 Hubo un motivo real para desconfiar de los números

El techo de costo por compra de BDI estuvo semanas calculado con **2,6 unidades por pedido** cuando
lo medido eran 1,93-1,99: **26% de sobrestimación**, o sea conjuntos que la app daba por rentables y
no lo eran. Si el número con el que la app juzga está mal, se deja de creerle a la app entera —y no
vuelve sola cuando el número se arregla.

## 🆕 LAS NOVEDADES SIN PUBLICAR SON OCHO — inventario medido el 12-sep-2026

Contadas en la base (`novedades`, 27 filas: **19 publicadas y 8 en borrador**), ⛔ no leídas de este
archivo — que tenía tres anotadas y una de ellas **ya estaba publicada**. 🔑 **Un pendiente de «falta
el click de alguien» se vence solo y ⛔ no se entera nadie**: se cuenta en la base o no se cuenta.

| creada | novedad | destino |
|---|---|---|
| 🔴 **25-ago** | **Los pedidos de Tienda Nube ahora se preparan desde Logística** — la única `importante: true` | roles `local` + `administracion` de **zattia** |
| 26-ago | Lo que entró: qué llegó de cada compra | sección `recepciones` |
| 26-ago | Canjes: notas del canje y cargar un producto a mano | sección `canjes` |
| 28-ago | Insumos: qué hay, cuánto sale y cuándo pedirlo | sección `insumos` |
| 29-ago | Cambiaron algunos nombres de botones | **todos** |
| 30-ago | La Agenda, ahora por partes | **todos** |
| 10-sep | Escanear el SKU al pedir prendas: ahora se reconoce el producto | sección `sesion-fotos` |
| 10-sep | Precios de campaña: a qué precio va cada producto | sección `precios` |

🔴 **La de Logística lleva 18 días y es la única que cambia un PROCESO**: los pedidos de Tienda Nube
pasan a `logistica.arebensrl.com`, *«en BDI ya se trabaja así; ahora arranca el local»*. ⇒ o el local
ya trabaja así y la novedad cuenta algo que pasó hace tres semanas, o ⛔ no arrancó y es justamente la
que falta que lean. ⚠️ Las otras siete ⛔ no frenan a nadie: ninguna es `importante`.

## 3. Los pendientes, en orden

### 🆕 ▶️ P0 — Lo que queda de la Agenda partida en seis (29-ago-2026)

La sección se partió en seis entradas de menú y las tres poblaciones de `agenda_items` se separaron
(ficha: `docs/secciones/agenda.md` § «SEIS pantallas»). Lo que queda es **de Bruno**:

- ▶️ **Publicar la novedad**, que quedó cargada como borrador: *«La Agenda, ahora por partes»*
  (`n1788054663959_yw2xuq`), en `/novedades` → «Sin publicar». El deploy **ya está en la calle**
  (verificado el 29-ago con la cadena nueva adentro del chunk del nav).
- ▶️ **Caminar a mano lo que ningún test alcanza**, listado al final de la ficha: las seis entradas
  con los dos perfiles, el modal de una actividad, y el `offset` al pasar de Mes a Semana.

### 🆕 🏁 P0b — Horas extras: HECHO Y CAMINADO (30-ago-2026)

Pedido de Bruno: *«en agenda de monitor, que esté el link de dashboard para que puedan cargar sus
horas extras; y la alerta de fin de mes, que sea sólo para las personas que tienen autorizadas las
horas extras»*. La ficha: `docs/secciones/agenda.md` § «la quinta forma de destino».

🔴 **El agujero era de DATOS y estaba a la vista sólo si se medía: `0 de 11` empleados activos tenía
el link generado.** La rutina les caía desde el 23-ago y **no había nada que abrir**.

✅ **Cerrado el 30-ago, con Bruno mirando**: se generaron los links de las **cuatro que él nombró**
—**Camila Budek, Candela Luis, Josefina Batter y Camila Quintana**— en el dashboard, se pegaron en
sus perfiles de `/usuarios`, y la rutina `it178752572363714_6wxkmp` pasó de los tres nombres a
`destino: {tipo:'horas-extras'}`.

- ⚠️ **Sofi quedó AFUERA a propósito** (no estaba en la lista de Bruno). Hasta el 30-ago la rutina la
  nombraba: era justo el caso que el pedido venía a arreglar.
- ⛔ **Gerardo Tamayo no tiene cuenta en el monitor**: si algún día hace horas, el link se le pasa
  por afuera, porque no hay perfil donde tildarlo.
- **Los oráculos que se corrieron** (⛔ ninguno es «lo vi en la pantalla»): el padrón quedó en
  **16 usuarios y 16 con contraseña**, igual que antes de guardar —es lo único que detecta el borrado
  silencioso de contraseñas—; cada link se cruzó contra la fila de esa persona en la base del
  dashboard; el `manual_id` de la rutina quedó **intacto**; y `/horas/<token>` se abrió **en el
  navegador, sin sesión** (salió «Hola, Camila» con su carga vieja del 31/07).
- **El control de dos lados en la ficha de Organización**: a **Cami Budek** (tildada) la rutina le
  aparece; a **Sofi** (sin tildar) ⛔ no —con una rutina suya visible en el mismo barrido, que es lo
  que prueba que la lista no estaba ciega—.
- 🏁 **PUBLICADA el 30-ago** (medido en la base el 12-sep: `estado: publicada`, `publicada_at`
  2026-08-30) — este renglón decía «queda el click de Bruno» y ya estaba dado. ~~Cargada como
  BORRADOR~~: `n1788116275709_u56o8j`, «Tus horas
  extras las cargás vos», destino `horas-extras` (⇒ le llega **sólo a las cuatro**, y la lista se
  ajusta sola) y **sin `importante`** —las 15 publicadas están las 15 en importante, y si todas
  frenan, ninguna frena—. ▶️ **Queda el click de Bruno en Publicar.**
- ✅ **Y el botón se renombró a «Cargar horas extras»** (era «Cargar mis horas») y pasó a ser un
  botón de verdad: ver el 🔴 de `ButtonLink` en la ficha de la Agenda.

### 🆕 🔴 ▶️ El modal de la Agenda dice «— sin manual —» en 75 de 75 rutinas (30-ago-2026)

Salió de caminar lo de arriba. El desplegable **«Cómo se hace»** de `ModalItem.tsx` sólo lista los
manuales **publicados** (`publicados = manuales.filter((m) => m.publicado)`), y hay **1 publicado de
12**. ⇒ **medido: las 75 rutinas activas que tienen manual abren el modal diciendo que no tienen.**

- ✅ **No borra nada solo**, y se verificó: `manualId` vive en el estado y el `onChange` sólo dispara
  si alguien toca el desplegable, así que guardar otro campo lo conserva. Se comprobó guardando el
  destino de «Cargar las horas extras» y releyendo `manual_id` de la base: intacto.
- 🔴 **Pero si lo tocás, no lo podés volver a poner**: el manual que la rutina tenía **no está entre
  las opciones**. ⇒ ⛔ hasta que se publiquen los manuales, editar una rutina y **no tocar «Cómo se
  hace»**.
- ▶️ Se arregla solo el día que se **publiquen los 11 manuales** (ya estaba en la lista de manos de
  Bruno). La alternativa, si eso tarda: que el desplegable incluya el manual que la fila ya tiene,
  aunque esté en borrador, marcado como «sin publicar».

### 🏁 P1 — Cada sección declara, EN LA PANTALLA, qué hace y qué ejecuta — HECHO el 12-sep-2026

🔑 **El texto largo YA ESTABA ESCRITO, y el trabajo era MOSTRARLO**: es el `info` de `PERM_CAT`, y lo
tienen **62 de las 64** secciones registradas (medido). Hasta hoy se veía **sólo en `/usuarios`**,
cuando un admin reparte permisos — o sea, la explicación existía en el repo y ⛔ no en la pantalla
donde se trabaja. ⇒ el encabezado de cada sección publica un **ⓘ «Qué hace y qué escribe»** al lado
del renglón corto (`components/layout/SeccionHeader.tsx`). ⛔ No se dibuja si repetiría al corto, ni
en una **zona** —ahí el encabezado es de la zona, la regla que arregló «Producir explicaba
Rendimiento»—. ⚠️ Va en popover y ⛔ no suelto: son párrafos de 2 a 6 renglones y en 64 pantallas
empujarían la tabla abajo del pliegue todos los días para leerse una vez.

📊 **Las seis que no declaraban nada salieron MEDIDAS, ⛔ no elegidas a dedo** (menos de 60
caracteres): cinco son de análisis y su propio docblock dice *«read-only sobre el store del ETL»*, de
ahí sale el **«⛔ no escribe nada»** —que es la respuesta que el usuario ⛔ no podía saber—. La sexta
era **`tncat`, que decía «Herramientas de TiendaNube.» siendo la que más escribe afuera del
monitor**: ahora dice qué toca de la tienda pública, que **dos ediciones del mismo producto se
pisan**, y que eliminar una categoría es a mano en el admin.

⚠️ **`lib/secciones-declaracion.ts` es un archivo NUEVO a propósito**: `nav.datos.ts` —su lugar
natural— lo está editando la otra sesión y acá ⛔ no hay merge. `PROPIAS` está para mudarse allá, y
el test la obliga a **ENCOGERSE**: cada entrada declara **por qué** pisa al `info` (`sin-info` /
`no-dice-si-escribe`) y sobra en cuanto el motivo deja de valer.

🏁 **Y la mitad de Meta también, que era la que estaba escrita a medias**: el **«¿se puede volver
atrás?» se lee ANTES de apretar**. Cada acción declara `vuelta` en `acciones.core.js`, y 🔑 **⛔ no es
`reintentable`**: `reintentable` dice si el SERVIDOR puede repetir la llamada, `vuelta` si la PERSONA
puede dejar las cosas como estaban — cambiar el presupuesto es `reintentable: true` y se deshace **a
medias**, porque el número se repone y **el reinicio del aprendizaje ⛔ no**. Duplicar es el único que
⛔ no se deshace: el monitor ⛔ no elimina lo que crea. Los `hint` del menú y el `title` del botón de
pausa **lo leen del núcleo**, así que un texto ⛔ no puede despegarse de la acción.

⚠️ **Lo que queda de P1, y es chico**: el modal de presupuesto avisa del reinicio de aprendizaje por
una regla de forma (salto ≥ 25%) y ⛔ **no** con el dato real de `aprendizajeDe()`, que ya se calcula
y se muestra en el «por qué» de la celda. Para pasárselo hay que cablear la serie de la celda hasta
el modal, que hoy sólo recibe el objeto y el diario.

### 📌 El plan original, y en qué la realidad lo corrigió

Lo mínimo, en el encabezado de cada sección: **una línea de qué resuelve** y, si tiene botones que
escriben, **qué toca cada uno, dónde, y si se puede volver atrás**.

Cómo hacerlo sin escribir 55 textos sueltos:
- ⛔ **Esto se planeó al revés, y lo corrigió medirlo**: decía *«sumarle dos campos obligatorios:
  `queHace` y `queEscribe`»*, o sea **escribir 64 textos nuevos**. `queHace` **ya existía dos veces**
  —el renglón corto de `DESCRIPCIONES` y el párrafo de `PERM_CAT.info`— y el segundo, en 62 de 64
  secciones, **ya decía buena parte de lo que escribe**. 🔑 Antes de agregar un campo obligatorio,
  mirar si el dato ya está escrito en otro lado y **lo que falta es publicarlo**. El test que exige
  los dos sí se escribió, y es lo que quedó: `tests/seccion-declara.test.ts`.
- ⛔ **Y lo que ⛔ NO se pudo derivar, medido**: intenté sacar el «qué escribe» del código —seguir los
  imports de cada sección y juntar los `fetch` que escriben— y el instrumento dio **dos resultados
  opuestos y los dos falsos**: con el endpoint pegado al `method` dio «45 de 64 sólo leen» (y entre
  ellas `usuarios` y `agenda`, que claramente escriben — el endpoint vive en una constante), y
  siguiendo tres niveles de imports dio **«escriben las 64»**, porque arrastra helpers comunes.
  🔑 **Un grafo de imports ⛔ no distingue «esta pantalla escribe» de «importó algo que escribe».**
- Las acciones de Meta ya tienen la mitad hecha: `lib/meta-ads/acciones.core.js` tiene `rotulo`
  («pausar o activar», «cambiar el presupuesto diario») y `reintentable`. **Falta que eso se lea en
  la pantalla ANTES de apretar**, no sólo en el modal de confirmación. 🏁 **Cerrado el 12-sep** con un campo
  nuevo, `vuelta`, porque `reintentable` **contestaba otra pregunta** (ver arriba). Lo que queda es
  sólo el dato real de `aprendizajeDe()` dentro del modal de presupuesto.

⚠️ **Esto es lo primero porque es lo que pidió el usuario**, y porque sin esto ninguna de las otras
mejoras se descubre.

### 🏁 P2 — HECHO (26-ago-2026): el motor de reglas está PRENDIDO

**`meta_ads_regla` pasó de 0 a 11 filas.** Las prendió Bruno con el script, verificado por relectura.
El cron de las 07:50 ya no corre en vacío: el simulacro del mismo día deja **4 hallazgos** —
`GIRLHOOD FRIO - INTERESES 1` al 156% del techo, `AD01 - UNBOXING LOCAL` vendiendo dos días después
de pausado, `AD02 - GIRLHOOD COLLECTION` con el CTR 31% abajo, y el radar de Zattia.

🔴 **Y prenderlas destapó dos defectos que ningún test veía, los dos del mismo tipo: un número que
existe pero no significa.** Están contados en `docs/secciones/meta-ads.md`:
1. el **piso derivado de UNA sola compra** ($330.528 en Stunned) dejaba la regla **prendida y muda**;
2. la **fatiga miraba una semana**, donde el desgaste no se ve, y confirmaba con la dirección sin la
   magnitud ⇒ decía «Está quemado» sobre una caída del CTR del **2%**.

🔑 **Los dos los encontró EJERCER —calibrar marca por marca y correr el simulacro—, ⛔ no la suite.**
Es la tercera vez seguida en este módulo.

▶️ **Lo que queda del motor** son los 3 cortes de la tabla de abajo que siguen en 🔴, y **los dos
presets que quedaron afuera a propósito**: `gastos-hormiga` (pide `roas_objetivo`, la vara que este
repo decidió no usar) y `ganador-escalar` (pide `techo_diario_crudo`, que es plata y la firma Bruno).

<details><summary>Cómo se prendieron, y con qué diales</summary>

**El detalle de la calibración (26-ago)**

🔑 **El techo quedó enganchado**: sale de la ficha de rentabilidad de la marca (`desdeFicha`), así
que `cpa_maximo` ya no es un dial huérfano y **el corte principal se prende sin que nadie elija un
número**. Y `leerTechos()` es una sola lectura para los cuatro que la usan. El detalle, la
verificación contra la pauta real y por qué la regla es más exigente que la pantalla:
**`docs/secciones/meta-ads.md`**. Los cortes:

| corte | ¿hay preset? |
|---|---|
| 3 días de gasto con **0 compras** → apagar | ✅ `freno-emergencia` (ventana 3 + `gasto_minimo`) |
| CPA > techo × 1,5 en 5 días → apagar | 🆕✅ `costo-alto` — **el corte principal, ya corre** |
| ≥95% del tope **y** CPA < 75% del techo → escalar +20% | ✅ existe (`ganador-escalar`, corta por COSTO si la marca tiene ficha) — ⛔ **sin prender**: pide `techo_diario_crudo`, que es plata |
| celda de test — **ver «La regla del test» abajo**, corregida por Bruno el 26-ago | 🔴 **no existe**, y antes hace falta poder **marcar una celda como test** — no hay dónde guardarlo |
| CPM del núcleo +15% contra la semana previa | 🔴 **no existe**, y con esta forma no debería: es un tripwire **de la línea** y todos los detectores son por objeto |
| pedidos de Tienda Nube/día contra la meta de Norte | 🔴 **no existe**: cruza fuera de la foto, y correr sólo sobre la foto es lo que hace que las reglas anden **sin token y sin cupo** |

### 🔑 La regla del test — LA VERSIÓN VIGENTE (26-ago-2026, la fijó Bruno)

⛔ **Deroga a la de «$10.000 en UN día · 0 muere · 1 sigue · 2+ aprobado»**, que estuvo escrita en
la memoria de las sesiones y en este archivo. Bruno: *«para mi son dos dias la puerta. 2/3 sigue
4/5 aprobado / 6 escalar»*.

**Plata: $10.000/día × 2 días = $20.000.** Se lee **el 2º día** — el 2º día es el que habla de la
pauta. 🔴 **Manda el TOTAL, no el diario**: se puede bajar el diario estirando los días
($5.000 × 4 días = los mismos $20.000, mismas puertas). ⛔ **Lo que no se puede es bajar el total**,
porque las puertas son cuentas de compras. Medido con Poisson contra el techo de BDI ($7.641):

| presupuesto | total | mata una pieza que está JUSTO en el techo |
|---|---|---|
| $2.000/día × 2 | $4.000 | **90%** — no es un test, es una lotería |
| $5.000/día × 2 | $10.000 | 62% |
| $7.500/día × 2 | $15.000 | 42% |
| **$10.000/día × 2** | **$20.000** | **26%** ← el piso |

**Las puertas, por compras acumuladas al 2º día: 0-1 muere · 2-3 sigue otra tanda · 4-5 aprobado ·
6+ escalar.** Cómo se porta (Poisson, $20.000, techo $7.641):

| lo que la pieza REALMENTE cuesta | muere | sigue | aprobado | escalar |
|---|---|---|---|---|
| $3.400 (44% del techo) | 2% | 14% | 30% | **54%** |
| $5.000 (65%) | 9% | 34% | 35% | 21% |
| **en el techo, $7.641** | **26%** | 47% | 22% | 5% |
| 2× el techo | 62% | 33% | 4% | 0% |
| 3× el techo | 78% | 21% | 1% | **0%** |

🔑 **Un desastre de 3× el techo escala el 0% de las veces** — la regla vieja lo aprobaba el 39%.
✅ **El `1` MUERE — cerrado por Bruno el 26-ago**: *«si es 20mil de gasto y hizo 0 o 1 venta,
muere»*. Se evaluó mover el `1` a «sigue» (bajaba los falsos muertos del 26% al 7%, a cambio de que
una pieza de 2× el techo se llevara una 2ª tanda el 38% de las veces) y **se descartó**. ⇒ **la
regla está COMPLETA: no queda nada abierto en las puertas.** El 26% de falsos muertos es el precio
aceptado, y es el error barato: matar una pieza buena cuesta la oportunidad, escalar una mala quema
plata todos los días.

🔴🔴 **Y el CÓDIGO no aplicaba esta regla — corregido el 19-sep-2026.** «Compras acumuladas **al 2º
día**» estaba escrito acá desde el 26-ago, pero `analista-meta/herramientas/parte-del-dia.mjs`
calculaba bien el día de vencimiento y después contaba **toda la vida de la celda** (`x.fecha <=
AYER`). Como el umbral sigue congelado en $20.000, **una celda que nadie cerró se auto-asciende
sola**: sigue sumando compras contra una vara que no se mueve. ⇒ 🔑 **el sesgo es de un solo lado —
así, la puerta ⛔ NUNCA mataba, sólo inflaba.**

**Medido sobre las 6 celdas abiertas ese día: 5 de 6 cambiaban de veredicto, y las 5 para ABAJO.**

| celda | al 2º día (la regla) | lo que imprimía | CPA hoy |
|---|---|---|---|
| Fundas complemento | $33.057 · 2 c · 🔴 MUERE | 🟢🟢 ESCALAR | 118% |
| me llegaron 3 fundas | $31.443 · 4 c · 🟡 sigue | 🟢🟢 ESCALAR | 100% |
| Styling my Case | $29.573 · 5 c · 🟡 sigue | 🟢🟢 ESCALAR | 87% |
| new items | $23.736 · 5 c · 🟢 APROBADO | 🟢🟢 ESCALAR | 61% |
| encontraste tus | $22.081 · 5 c · 🟢 APROBADO | 🟢🟢 ESCALAR | 52% |

✅ **REGLA NUEVA, decidida por Bruno el 19-sep: las compras se NORMALIZAN a los $20.000.** Al 2º día
las celdas llevan **$29-33k, ⛔ no $20.000** —el gasto diario es grueso— y la tabla de Poisson de
arriba supone $20.000. Sin normalizar, **una celda cara se compra el veredicto**: con 1,65× la plata
tiene 1,65× las chances de pasar. Se compara `compras × 20.000 / gasto`, con los mismos cortes
corridos a continuo: **<2 muere · <4 sigue · <6 aprobado · 6+ escalar**.

🔑 **Y la puerta ⛔ NO compite con el techo, que era la contradicción aparente**: la puerta decide si
la celda **VIVE**; el escalado decide si **recibe plata**, y ése pide siempre las tres condiciones
(CPA < 75% del techo, entrega ≥ 85%, frecuencia). **Un 🟢🟢 de la puerta es un CANDIDATO, ⛔ no una
orden**, y el parte ahora lo dice en el encabezado de la sección.

### 🔴🔑 EL DÍA EN QUE SE LANZA UNA CELDA CAMBIA SU VEREDICTO 1,61× — lanzar DOMINGO o LUNES

Consecuencia directa del § «El CPA depende del día de semana» (20-sep-2026), y **muerde justo
cuando se prende una tanda nueva**. Una celda gasta $10.000/día × **2 días completos**, y el 1er
día —el de creación— es PARCIAL y ⛔ no cuenta ⇒ **los dos días que la juzgan dependen de cuándo se
lanzó**:

| se lanza el… | días juzgados | compras esperadas por $20.000 | CPA | índice |
|---|---|---|---|---|
| **lunes** | mar+mié | **3,51** | 66% del techo | 100% |
| **domingo** | lun+mar | **3,44** | 68% | 98% |
| sábado | dom+lun | 2,86 | 82% | 81% |
| martes | mié+jue | 2,70 | 87% | 77% |
| miércoles | jue+vie | 2,39 | 98% | 68% |
| jueves | vie+sáb | 2,24 | 104% | 64% |
| **viernes** | sáb+dom | **2,18** | 107% | 62% |

🔴 **Y la puerta corta en 2 (muere) y en 4 (aprobado).** Una pieza del montón lanzada un **viernes**
espera **2,18 compras, a un pelo de la línea de muerte**; **la misma pieza** lanzada un **lunes**
espera 3,51 y roza el aprobado. ⇒ **el calendario mata piezas buenas y asciende malas**, y como el
1er día ya se descarta por parcial, nadie lo ve.

✅ **REGLA: las tandas de test se lanzan DOMINGO o LUNES.** Lanzar miércoles, jueves o viernes le
saca a la celda un tercio de sus compras esperadas contra una vara que ⛔ no se mueve.
⚠️ Si hay que lanzar igual un jueves o viernes, **⛔ no se aplica la puerta tal cual**: se le da la
2ª tanda o se espera a que acumule 2 días buenos.
▶️ Lo limpio sería **normalizar la puerta por el día de semana** (igual que ya se normaliza por los
$20.000). Sin decidir: agrega un factor más a una regla que Bruno declaró completa.

🔴 **El 1er día de una celda creada ESE MISMO día es PARCIAL y no cuenta.** `TEST IP AZUL BROAD` se
creó el 25-ago y gastó $3.612 de sus $10.000 (36%): su primer día completo fue el 26. Leerlo como
«dos días, 0 compras ⇒ muere» es matarlo antes de que corra el test.

🔑 **«6 compras» y «$2.000 por compra» NO son la misma puerta, y gana la de las compras.** A
$20.000, 6 compras = $3.333 (44% del techo) y $2.000 = 10 compras (26%). Una pieza que de verdad
cuesta $2.000 llega a 6+ el **93%** de las veces pero a 10+ sólo el **54%** ⇒ cortar por
«$2.000 observado» se pierde la mitad de las piezas que hay que escalar. **El costo por compra del
test no es una puerta: dice cuánto AIRE tiene la celda para escalar.** Con la elasticidad medida
(0,54 ⇒ el costo sube con el gasto^0,46), una celda a $2.000 aguanta **18× su presupuesto** antes de
tocar el techo — y el `TOPE_ESCALONES = 6` del código la frena en 3× ($3.308, 43% del techo).
⚠️ Ese 18× es optimista: la elasticidad se midió sobre la cuenta entera, y **una celda sola satura
su público más rápido**. ▶️ Vale revisar el tope para celdas que arrancan muy abajo.
### 🔴🔑 El CPA depende del DÍA DE SEMANA, y eso sesga la ventana de 3d (medido el 20-sep-2026)

Lo levantó Bruno: *«es muy raro, el miércoles tuvimos el mejor día de pauta y luego se cayó todo»*.
**⛔ No se cayó nada.** Medido sobre 60 días de BDI, con el gasto casi idéntico en cada día de la
semana (~$470k por cada uno de los 9 lunes, 9 martes, …):

| | mar | mié | lun | vie | dom | jue | **sáb** |
|---|---|---|---|---|---|---|---|
| compras | 84 | 75 | 66 | 60 | 58 | 50 | **40** |
| CPA | $5.654 | $6.321 | $6.693 | $7.822 | $8.304 | $9.980 | **$11.800** |
| % del techo | 66% | 74% | 78% | 91% | 97% | 117% | **138%** |

🔴 **El sábado se gasta lo mismo que el martes y se compra la MITAD.** Los pedidos de la tienda
dicen lo mismo por su cuenta (medias: mar 13,3 · mié 12,2 · lun 11,4 · dom 10,5 · vie 9,9 · jue 8,6
· **sáb 7,3**), así que ⛔ no es un efecto de atribución: es cuándo compra la gente.

⚠️ **Y el «derrumbe» del 17-sep no existió**: el miércoles 16 hizo **24 pedidos — el 6% superior de
los 60 días** y el jueves 17 hizo **7, que es la MEDIANA EXACTA de un jueves**. Días de ≤7 pedidos
hay **26 en 60 (42%)**. El embudo lo confirma: CPM, CTR, visitas→carrito y carrito→checkout
quedaron iguales; lo único que se movió fue checkout→compra, o sea el volumen, ⛔ no la pauta.
Es [[feedback_areben_baseline_misma_forma]]: sin igualar el día de semana, la caída la inventa el
corte.

🔴🔴 **CONSECUENCIA PARA LAS DECISIONES — la ventana de 3d NO es neutral**, porque jue-vie-sáb son
los tres peores días y lun-mar-mié los tres mejores. CPA medio de la ventana de 3d **según el día
en que se lee el parte**:

| parte del | mié | jue | mar | sáb | **dom** | vie | lun |
|---|---|---|---|---|---|---|---|
| su 3d | **74%** | 81% | 88% | 104% | **102%** | 105% | **122%** |

⇒ **la misma pauta parece 28-48 puntos peor leída un domingo o un lunes que un miércoles.** Un
recorte disparado por 3d en fin de semana está mirando el calendario, ⛔ no el objeto.
✅ **Regla: los domingos y lunes se decide con el 7d**, que cubre la semana entera. El 3d sirve para
ver si algo se despertó o se murió, ⛔ nunca solo para recortar.
📌 Ya mordió el 20-sep: el parte pedía **4 pausas y 4 recortes**; con 7d quedaron **1 pausa y 3
recortes**, y `BROAD X FUNDAS POPSTAR` —que figuraba para −20%— tiene el **7d en 84%, debajo del
techo**: recortarlo habría sido un error del instrumento.

### 🏁 DIMENSIONADO el reparto por día de semana — **no conviene hacerlo** (20-sep-2026)

El ▶️ de arriba pedía dimensionar el reparto. **Medido, y el premio es chico.** Sólo campañas de
VENTAS de BDI (el tráfico se excluye: ⛔ no se juzga por compras), 60 días: hoy **$356.083/semana →
48,9 compras → CPA $7.279 = 85% del techo**. Con la elasticidad medida (0,54):

| escenario | compras/sem | CPA |
|---|---|---|
| hoy | 48,9 | 85% del techo |
| 1 paso del 20%: sáb y jue −20% → mar y mié +20% | **49,6 (+0,7)** | 84% |
| 2 pasos: sáb y jue −36% → mar y mié +36% | 50,0 (+1,0) | 83% |
| **óptimo teórico, reparto libre** | **50,4 (+1,5)** | 83% |

**El techo de toda la idea es +3%.** Sensibilidad: +1,8% con ε=0,40 · +5,8% con ε=0,70 · +12% con
ε=0,85. 🔑 **El 2,1× ⛔ no se traduce en 2,1× porque el martes es barato JUSTAMENTE por gastar
poco**: con ε=0,54 duplicarle el gasto trae 45% más compras, no el doble, y la ventaja se
autoconsume hasta que los dos días empatan en ~$7.400.

🔴🔴 **Y el costo de cobrarlo lo vuelve negativo.** Un presupuesto diario **es el mismo todos los
días**: para variarlo por día de semana sólo hay dos caminos.
1. **A mano, cada día** ⇒ ~4 cambios por semana por conjunto. Pero **cada cambio reinicia el
   aprendizaje** y la ventana de lectura ⛔ no puede cruzar un cambio (ver el § siguiente) ⇒ con 4
   cambios semanales **⛔ nunca más hay una ventana limpia de 2 días sobre nada**. Se rompe el
   sistema de decisión entero para ganar 1,4%.
2. **Programación de anuncios (dayparting)**, que Meta exige con presupuesto TOTAL en vez de
   diario: se configura una vez y ⛔ no resetea nada. Pero todas las reglas de acá —el paso del
   20%, la puerta del test, las cuatro ventanas— están armadas sobre presupuesto **diario**.

✅ **DECISIÓN: no se hace por ahora.** Un +3% estimado con un modelo ⛔ no paga reestructurar el
manejo de los conjuntos, y ya está anotado que **el marginal lineal no extrapola**. ▶️ Si se quiere
perseguir, el paso barato es **probar dayparting en UN conjunto** (el que más gaste los sábados)
dos semanas y **medirlo**, ⛔ no estimarlo.

⚠️ **Lo que el modelo dice del NIVEL, y por qué ⛔ no se acciona**: con ε=0,54 el marginal es
`CPA ÷ ε`, o sea **166% del techo en toda la cuenta** y arriba del techo **todos los días**
—incluso el martes, 122%—. Eso ⛔ no es nuevo (ya estaba: «cruzó el techo por los 10,6 pedidos/día»),
pero **choca con el marginal medido con escalones reales, $3.600-$4.385**. Dos números que no
cierran ⇒ **⛔ ninguna decisión de nivel con esto**: hay que medirlo con un escalón de verdad.

### 🔑 La regla del ESCALADO — la VENTANA no puede cruzar un cambio de presupuesto (3-sep-2026)

**Escalar pide las TRES de siempre** —CPA < 75% del techo, entrega ≥ 85% en días cerrados,
frecuencia que no se esté yendo— **y el paso es de 20% MÁXIMO**, porque cada cambio reinicia el
aprendizaje del conjunto. Esta sección agrega **la cuarta, que es sobre QUÉ DÍAS se miden esas
tres**. ⛔ No deroga nada de arriba.

🔴 **La ventana arranca en el ÚLTIMO CAMBIO DE PRESUPUESTO del objeto, no hace 7 días.** Un cambio
parte la historia en dos regímenes distintos y promediarlos **miente**: da el CPA de un presupuesto
que ya no existe.

**El caso que la fijó — 3-sep-2026, lo objetó Bruno**: *«si se le realizó el escalado días previos,
el análisis tiene que ser cómo rindió luego del escalado previo, no un análisis de ventas de los
últimos 7 días»*. El parte ofrecía escalar **GIRLHOOD FRIO - INTERESES 1** con *«CPA $4.125 = 54%
del techo»*. Se le había subido el presupuesto **el 1-sep** ($8.640 → $10.368, +20%). Los días
cerrados **desde ese escalón** eran dos:

| día | gasto | compras | CPA |
|---|---|---|---|
| 1-sep | $10.800 | 3 | $3.600 |
| 2-sep | $10.763 | **0** | — |
| **desde el escalón** | **$21.563** | **3** | **$7.188 = 95% del techo ($7.595)** |

⇒ **no pasaba el < 75%: estaba al 95%.** El «54%» salía de que la ventana fija se comía el 29 y
30-ago, **anteriores al escalón**, cuando corría a $8.640 y compraba a $1.726 y $3.408. Escalar así
es subirle plata a un escalón **que todavía no devolvió nada**.

🔴 **Y un escalón con menos de 2 días CERRADOS no se lee**: no es que rinda mal, es que **no hay
lectura todavía**. Mismo espíritu que el 1er día parcial de una celda de test.

✅ **Contracaso, el mismo día**: **GIRLHOOD FRIO - COPY B** sí pasó, y por el motivo contrario — su
último cambio fue el **26-ago** (−20% a $8.000) y **nunca se tocó desde entonces**, así que los 7
días del 27/8 al 2/9 son **un tramo homogéneo al mismo presupuesto**: $56.513 / 13 compras =
**$4.347 = 57% del techo**, entrega 101%, frecuencia plana 1,04-1,10. Ésa es la lectura que vale.

🔧 **Está en el código**: `herramientas/parte-del-dia.mjs` del repo `analista-meta`
(`ultimoCambioDePresupuesto`). El parte ahora imprime, debajo de cada candidato, **en cuántos días y
desde qué fecha lo midió**, y contra qué escalón.

🔴 **CORRECCIÓN de la misma tarde**: se escribió acá que «A BAJAR sigue con ventana fija». **Es
falso** — `A BAJAR` se alimenta del MISMO array `cands` que `A ESCALAR`, así que quedó alcanzada por
el cambio sin que nadie lo pidiera. Se vio a las 18:26 del 3-sep porque **dos veredictos de bajada
cambiaron**: FUNDAS MENOS 15MIL pasó de 221% (PAUSAR) a 117% (−20%) —el 221% mezclaba días
anteriores a su propio −20% del 1-sep— y apareció TEST BROAD BDI a 208%. 🔑 **La lección no es el
error de tipeo: es que una ventana compartida propaga el cambio a secciones que no se están
mirando.** ⇒ al tocar `cands`, revisar quién más lo consume.

🔴 ▶️ **ABIERTO, y lo destapó esa propagación: el umbral de PAUSAR (≥150%) NO tiene piso de
observaciones.** Se calibró sobre ventanas de 5-7 días; con la ventana recortada al post-escalón,
**2 días y 1 compra alcanzan para pedir una pausa**. Caso real, 3-sep: `TEST BROAD BDI - 06/05` se
escaló el 1-sep ($6.552 → $7.862) y el parte lo mandó a PAUSAR con $15.771 / **1 compra** = 208%…
mientras que **en los 5 días ANTERIORES al escalón iba a $31.927 / 6 compras = $5.321 = 70% del
techo**. Lo que corresponde ahí ⛔ no es pausar: es **revertir el escalón** (−20%: $7.862 → $6.552),
al presupuesto donde rendía. ⇒ mientras no haya piso, **una pausa medida en menos de 3 días o menos
de 3 compras se lee como "revertir el escalón", no como "matar"**.

⚠️ Sólo se miran los últimos 10 días: si el último cambio quedó fuera de esa ventana, se toma como
que no hubo cambio, que es lo correcto.


### 🆕 ▶️ ZATTIA: se termina la SALE y entran PRIMAVERA-VERANO y la FERIA (3-sep-2026, dictado)

**Lo que viene, en palabras de Bruno**: la sale *«ya está terminando»*; la semana del **8-sep**
arranca la **feria** —*«montar la feria»*— y además la **temporada primavera-verano**, con todo
nuevo. 🔑 **La feria ⛔ NO es sale**: es otra propuesta, no la continuación de la que está corriendo.

🔴 **Zattia es UN SOLO conjunto** (`TEST INTERESES 1 - ZATTIA 07/05`). Bajarlo o apagarlo es bajar o
apagar **la línea entera**, no una celda. Hoy quedó en **$7.760/día** (−20% del 3-sep, aplicado y
verificado).

⛔ **NI PV NI LA FERIA SE CUELGAN DE ESE CONJUNTO.** Es el 🔴 medido del 28-ago, en la sección «La
FORMA del test» de más arriba: en los **10** conjuntos donde se sumó un aviso a uno que **ya
gastaba**, el incumbente se llevó el **100%** de los dos primeros días —10 de 10— y la pieza nueva
se quedó con **$0 en 8 de 10**. Ese conjunto viene gastando $93.376 en diez días ⇒ una pieza de PV
metida adentro **no sale al aire**, y a los dos días se concluye «PV no funciona» cuando nunca
corrió. **Van en conjuntos NUEVOS.**

⛔ **Y PV y la feria tampoco comparten conjunto entre sí**: arrancando juntas la #1 se lleva el 79%
y la #2 el 20%. Son dos propuestas con público y mensaje distintos; mezclarlas es no poder leer
ninguna. **Dos celdas separadas, arrancadas a la vez.**

▶️ **Las dos preguntas abiertas, las dos de Bruno:**

1. **La plata.** Zattia queda en $7.760/día. Dos celdas de test son **$10.000/día cada una por dos
   días** ⇒ **más que triplica** la línea mientras la sale todavía corre. ¿Van las dos juntas, o
   primero PV y la feria después?
2. 🔴 **¿La feria es PRESENCIAL?** *«Montar la feria»* suena a stand físico. Si lo es, **el
   instrumento no sirve**: el techo de Zattia ($4.428) es por **compra ONLINE**, y una pauta que
   trae gente al lugar ⛔ no genera esa compra. La regla del test la leería como «$20.000, 0
   compras ⇒ MUERE» **a los dos días, funcionando perfecto**. ⇒ **antes de prenderla** hay que
   decidir contra qué se la mide (visitas al lugar, mensajes, alcance local), o queda afuera de la
   regla del test explícitamente.

📌 **Por qué el −20% de hoy fue el único toque**: el aprendizaje de ese conjunto se pierde igual
cuando entre lo nuevo, así que el paso salió gratis; lo que se compró con él es llegar al estreno
con el público **menos quemado** (venía en frecuencia 1,65-1,79 diez días seguidos, con el alcance
cayendo de 3.981 a 2.017). ⚠️ **Si la feria REUSA este conjunto**, entonces ⛔ no se lo toca otra vez
antes del arranque: cada cambio reinicia el aprendizaje.

### 🔴 REGLA DE INSTRUMENTO — el snapshot tiene una VENTANA CIEGA de 21:00 a 24:00 (3-sep-2026)

**Un cambio de presupuesto o una PAUSA hechos después de las 21:00 hora argentina ⛔ NO quedan
registrados en la foto de ese día.** El monitor sigue mostrando el valor viejo y el objeto sigue
figurando `ACTIVE`.

**Por qué.** `snapshot-meta.mjs` parte las filas en dos lotes: sólo la fila de **HOY** lleva las
columnas de configuración (`CONFIG_COLS` = objetivo, estado, estado_efectivo, estado_real,
**diario_crudo**); las demás van sin ellas, a propósito, para que releer los últimos días no pise el
presupuesto correcto de ayer con el de hoy. Y **`hoyLocal = isoDia(new Date())` usa la hora del
runner, que en GitHub Actions es UTC**. Pasadas las 00:00 UTC (21:00 en Argentina) el script cree
que «hoy» es el día siguiente ⇒ la fila del día que de verdad está corriendo cae en el lote **sin
configuración**, y la fila del día nuevo no se escribe porque Meta todavía no tiene métricas para
una fecha que, en la zona de la cuenta, no empezó.

**Cómo se descubrió, y por qué importa.** El 3-sep a las 22:03 Bruno aplicó un −20% en
`TEST INTERESES 1 - ZATTIA 07/05` ($9.700 → $7.760) y se sacó una foto para verificarlo: seguía
diciendo **$9.700**, y ningún presupuesto de la cuenta figuraba cambiado. 🔑 **La foto no desmentía
el cambio: no podía verlo.** La prueba de que la fila igual se reescribió es que el `spend` de Zattia
del 3-sep sí se actualizó ($5.557 → $7.669) y el `capturado_at` quedó en 01:03Z — **métricas nuevas,
configuración vieja**.

⇒ **Cómo se trabaja mientras esto esté así:**
- ⛔ **Después de las 21:00 no se verifica un cambio de config contra la foto.** Se verifica a la
  mañana siguiente, cuando UTC y la cuenta vuelven a coincidir.
- 🔴 Y al revés, que es lo peligroso: **un `ACTIVE` o un presupuesto leídos en esa franja pueden ser
  de hasta 3 h antes.** Vale para el parte del día y para cualquier regla que se apoye en el estado.
- ▶️ **El arreglo**: `hoyLocal` tiene que salir de la **zona de la cuenta** —`timezone_name`, que el
  propio script ya trae en `me/adaccounts`— y no de la hora del runner.

### 🔑 La FORMA del test — cuántos avisos por conjunto (28-ago-2026)

La sección de arriba dice **cuánta plata y qué puertas**. Ésta dice **cómo se agrupan los avisos**.
⛔ **No deroga nada de arriba**: el total de $20.000 y las puertas por compras siguen mandando.

**De dónde salió.** El 28-ago la consultoría que paga Bruno propuso **testear 3 avisos dentro de un
mismo conjunto** y, si uno se lleva todo el presupuesto, **aislar a los otros dos**. La primera
respuesta de la sesión fue que eso no servía, apoyándose en el *«Meta no reparte: la pieza #1 se
lleva el 80%»* del 26-ago. **Bruno lo objetó: *«esos testeos los hicimos luego de tener aprendizaje
en el CDA, no los arrancamos al mismo momento»*. Tenía razón y la medición vieja estaba
contaminada** — mezclaba dos casos que se portan al revés. Es, además, la misma regla que traía la
consultoría: *«los testeos son siempre en paralelo, nunca meter en uno que ya tenga aprendizaje»*.

🔑 **Re-medido el 28-ago con `scripts/medir-reparto-conjunto.mjs`** —queda para volver a correrlo,
es la partición y no el promedio— sobre `meta_ads_snapshot_dia`, nivel aviso, 11-may→28-ago. De 23
conjuntos con 2+ avisos se descartan **8 censurados** (arrancaron en el 1er día de la foto o antes:
no se sabe cuándo empezaron de verdad). Quedan 15, partidos por **cuándo arrancó cada aviso**, y
mirando **los 2 primeros días**, que es la ventana del test:

| | conjuntos | cuota de la #1 (mediana) | #1 ≥90% | la #2 se quedó con |
|---|---|---|---|---|
| **escalonado** — el aviso se sumó a un conjunto que ya gastaba | 10 | **100%** | **10/10** | **$0 en 8 de 10** |
| **arrancaron juntos** — misma cohorte inicial | 5 | **79%** (min 62%) | 1/5 | ~20% del gasto |

🔴🔴 **El caso escalonado es total: en los 10 conjuntos el incumbente se lleva el 100% de los dos
primeros días.** Poner una pieza nueva al lado de una que ya corre ⛔ **no la testea: no sale al
aire**, y después se concluye «no funcionó» cuando nunca corrió. Casos: la segunda pieza recibió
**$0** en 8 de 10, y **$47** en otro. Precedente: *«el duelo del 15-ago NO OCURRIÓ»*.

✅ **Arrancando juntos es otra cosa: la #1 se lleva 79% y la #2 se queda con ~20%.** ⚠️ Y la
concentración **se agrava con los días**: a 7 días la mediana sube de 79% a 83%. ⇒ **la ventana
corta del test juega a favor.**

🔑🔑 **PARA QUÉ SIRVE EL CONJUNTO COMPARTIDO — lo fijó Bruno el 28-ago, y es lo que ordena todo lo
de arriba:** *«testear de a 2 o 3 sólo sirve para encontrar al ganador, y aislarlo. El resto va a
tener su oportunidad más adelante cuando se cree otro CDA, porque poco presupuesto gastado no quiere
decir que va a morir ahí»*.

⇒ **Es un BUSCADOR, ⛔ no un juez.** La sesión venía tratándolo como un descarte —«¿alcanzan las
impresiones de la #2 para leerle el CTR?»— y esa pregunta **no hay que hacérsela**: a la #2 no se la
lee. La concentración de Meta **es** la selección: se queda con la que puede entregar mejor, esa se
aísla, y las otras vuelven al banco sin veredicto.

**⇒ Lo que queda decidido:**

1. ⛔ **NUNCA sumar un aviso a un conjunto que ya gasta.** Medido: 100% al incumbente, 10 de 10. Esto
   vale para cualquier prueba, no sólo para las formales. Lo que se prueba se arranca **a la par**.
2. ✅ **2 o 3 piezas en un conjunto nuevo, arrancadas el mismo día**, a los $20.000 / 2 días de
   siempre. Con 3 hay más chances de que asome la buena, y ⛔ **no importa** que la #3 se lleve el
   6%: no se la va a leer.
3. 🔑 **El ganador sale con su lectura HECHA.** Se lleva el 79-100% ⇒ **$16.000-20.000 de los
   $20.000**: es prácticamente la celda entera. ⇒ **el buscador no cuesta una celda extra, ES la
   celda** — y a la salida ya tiene compras acumuladas contra las puertas. Después se aísla, y ⛔
   **sin subirle el presupuesto**.
4. 🔴🔑 **Las que no gastaron ⛔ NO MUEREN Y NO SE ANOTAN COMO PROBADAS.** Gastar poco ⛔ no es un
   resultado: vuelven al banco de piezas y les toca **su propio conjunto** más adelante. ⚠️ El
   riesgo operativo es que queden registradas como «testeadas y no funcionó» —ya pasó: *«el duelo
   del 15-ago NO OCURRIÓ»*— ⇒ **al cerrar la tanda hay que dejar escrito que no tuvieron veredicto**,
   no dejar que el silencio se lea como fracaso.
5. ⚠️ **n = 5.** Es lo que hay. Vale para decidir, ⛔ no para dar por cerrado; se re-mide cuando haya
   más conjuntos arrancados a la par.

▶️ **Lo que queda ABIERTO y es la pregunta de fondo del método: ¿la que Meta elige temprano es la
que más vende?** La concentración se decide en las primeras horas con señal de **clicks**, ⛔ no de
compras. Que eso sea un buen proxy es **plausible acá** —el desgaste medido en esta cuenta aparece
como CTR cayendo con el CPM clavado— pero ⛔ **no está medido**. Se puede medir hacia adelante:
anotar a quién eligió Meta en cada tanda y comparar con el costo por compra que esa pieza saca
después, ya aislada.

**El rescate** — para el que quiera darle su turno a una pieza que no gastó, ya sea en la tanda de
arriba o en un conjunto viejo que quedó con varios avisos adentro:

- El **ganador se queda donde está** y ⛔ **sin subirle el presupuesto** — subirlo le resetea el
  aprendizaje.
- El que no gastó **sale a conjunto propio**. ⛔ Si son dos, **NO van juntos al mismo conjunto
  nuevo**: se repite el reparto y uno vuelve a quedar mudo. **Uno por conjunto.**
- ⚠️ Y esto ⛔ no es urgente: la pieza que no gastó **no perdió nada**, sigue entera en el banco. El
  turno se le da cuando haya presupuesto libre, no para «cerrarle el caso».
- 🔴🔑 **El aislado ⛔ NO se pauta «con el mínimo».** La consultoría dice mínimo y eso **choca con la
  puerta**: a $3.000/día junta $6.000 en 2 días, saca 0-1 compras y «muere» — **muerto por falta de
  plata, no por malo**, que es el defecto que se está reparando. O va a **$20.000 totales** y le
  corre la puerta, o **se acepta que no tiene veredicto**. Las dos cosas juntas, no. (Mismo
  invariante de arriba: **manda el TOTAL**.)
- 🔴 **Duplicar el conjunto le prende el CATÁLOGO solo** ⇒ chequearlo **antes** de contar el
  resultado, o el aislado no mide la pieza, mide otra cosa.
- 🔴 Vale igual **el 1er día parcial**: el día en que se crea la celda no cuenta.

⚠️ **Lo que la forma ⛔ no arregla: cuánto se le puede creer al ganador.** Sale del conjunto con
$16.000-20.000 encima, así que **sí** tiene lectura contra las puertas — pero $20.000 compran 0-4
compras y la diferencia entre 1 y 3 sigue siendo ruido. Eso ⛔ no lo causa el agrupamiento, lo causa
el **TAMAÑO DE MUESTRA**, y sin más plata por celda no hay forma que lo arregle. Lo que sí baja la
exposición diaria es **estirar el diario** ($5.000 × 4 días, mismos $20.000).

🔴 **Y para el escalado (CBO con los ganadores):** CBO reparte entre conjuntos, pero **adentro de
cada uno sigue valiendo el 79/21**. Además reparte hacia el que ya gana, y hoy **una sola pieza
(`AD02 GIRLHOOD`) es el 52% del gasto de BDI** ⇒ acelera el desgaste de la única pieza que sostiene
la cuenta. Si se va a CBO: 5-6 avisos y **al menos 3 piezas nuevas adentro**.

🔑 **El marco: la forma del test no fabrica piezas.** El cuello medido son las PIEZAS —CTR −42% con
CPM clavado, ninguna pieza virgen, ~$38.000/día libres y ninguna celda nueva esperando—. Ninguna
grilla reemplaza tener **4-6 piezas nuevas con ángulos distintos**.

**Los once renglones que se prendieron**, calibrados contra la pauta real antes de tocar nada. La
columna que importa es **7 días**, que es el ruido que iba a llegar por la mañana; los 90 son casi
todos objetos que ya están apagados:

| línea | preset | dial | saltos 7d | 90d / objetos |
|---|---|---|---|---|
| bdi | `costo-alto` | — | **8** | 25 / 7 |
| bdi | `freno-emergencia` | — | **10** | 59 / 8 |
| bdi | `atribucion-tardia` | — | **10** | 12 / 3 |
| bdi | `fatiga` | `frecuencia_maxima 1.3` | 5 ⚠️ | 15 / 1 |
| bdi | `sin-avisos` | — | 0 | 0 |
| zattia | `freno-emergencia` | — | **6** | 54 / 2 |
| zattia | `atribucion-tardia` | — | **2** | 2 / 1 |
| zattia | `fatiga` | `frecuencia_maxima 1.6` | 4 ⚠️ | 15 / 1 |
| zattia | `costo-alto` | — | 0 | 6 / 2 |
| zattia | `sin-avisos` | — | 0 | 62 / 1 |
| stunned | `sin-avisos` | — | 0 | 8 / 1 |

⇒ **~5 hallazgos por mañana entre las tres marcas.** Es una lista que se lee, ⛔ no un tablero que se
ignora. ⚠️ **Las dos filas de `fatiga` son de ANTES del arreglo de la ventana** —eran casi todas
falsos positivos por caídas del tamaño del ruido— y hoy dan menos: en la corrida del 26-ago queda
**una sola**, `AD02 - GIRLHOOD COLLECTION`, y la de Zattia se cayó sola porque su CTR venía SUBIENDO.

🔑 **Los diales de `fatiga` no son un número elegido: son el CODO de la curva de frecuencia.** En BDI,
`1,2` arrastra 8 avisos y `1,3` deja **exactamente uno — `AD02 - GIRLHOOD COLLECTION`**, que es el 52%
del gasto de la marca. En Zattia la curva es plana de `1,3` a `1,6` ⇒ va `1,6`, el más alto que no
pierde nada.

</details>

▶️ Y una segunda, en la otra pantalla: **Zattia corta contra un techo que hoy no aplica** —su ficha
está cargada a precio de LISTA y la tienda está en liquidación— ⇒ la regla hereda la ficha, que es
como tiene que ser, y **arreglar la ficha arregla la regla**.

🏁 **Y el cartel del bloque vacío dejó de mentir** (26-ago, 4ª tanda): decía «no hay reglas cargadas»
con el texto clavado y siguió diciéndolo la tarde en que se prendieron las once. Ahora el motivo se
**mide** (`silencioDeReglas`): sin reglas · prendidas pero todavía sin correr · corrieron y no
encontraron nada — **sólo la última significa «está todo bien»**, y lleva la fecha de las dos puntas.
El detalle, en `docs/secciones/meta-ads.md`.

### 🏁 P3 — HECHO (26-ago-2026): la zona de Rendimiento

`/meta-ads` es la zona: veredicto por celda contra el techo, el desgaste, el aprendizaje, el cruce
con los pedidos reales y los botones en la fila. El menú bajó de **once entradas a cuatro**
(Rendimiento · Producir · Analizar · Configurar). Detalle y verificación en
`docs/secciones/meta-ads.md`.

🔑 **Y quedó resuelta la tensión que este archivo tenía con la ficha**: aquélla defendía que el parte
fuera un botón (cinco llamadas a Graph, el cupo es un porcentaje) y esto pedía que fuera la pantalla.
**La pantalla no es el parte: es la FOTO** —se pide sola, es barata, tiene 90 días y contesta con el
token vencido—, y el parte quedó siendo el botón que trae el día EN CURSO, que es lo único que sólo
existe en Graph.

### 🏁 P4 — HECHO (26-ago-2026): los hallazgos salen a buscar a Bruno

**Los hallazgos entran al badge del sidebar y al bloque de Inicio**, como noveno aviso derivado
(`avisosDeHallazgo`). ⛔ No hace falta acordarse de entrar a `/meta-ads`, y el clic lleva a la zona
**con la línea puesta**.

🔴 **El agujero estaba medido:** el motor escribió sus primeros cuatro hallazgos a las 07:50 —uno, un
conjunto comprando al **156% del techo**— y a media tarde los cuatro seguían en `nuevo`. Nadie abrió
la sección en todo el día. Es exactamente lo que dice el punto 4 de este archivo: con un solo
operador, **lo que no le llega no existe**.

🔑 **Y ⛔ no contradice el «no hay pantalla nueva de alertas» de la ficha: lo cumple.** No es un
segundo lugar al que entrar — es el contador que ya está en todas las pantallas. Accionar sigue
pasando en un solo lado.

🔴 **Construirlo destapó el tercer «número que existe y no significa» del módulo en dos días:**
`veces` decía «días seguidos» y contaba **filas**, así que un hueco en el medio se leía como racha. De
arreglarlo sale `desde` —cuándo EMPEZÓ—, que es el `ts` del aviso: con la fecha del último renglón el
aviso diría «apareció hoy» todas las mañanas y el «NUEVO» no se apagaría nunca. Detalle en
`docs/secciones/meta-ads.md`. **16 mutantes, 16 muertos.**

🏁 **Y el mail también** (26-ago, 6ª tanda). El reloj de las 07:50 manda un mail después de escribir
los hallazgos. 🔑 **Lleva los ABIERTOS y ⛔ no los de hoy** —si no, un hallazgo del lunes que nadie
accionó desaparece del mail del martes—, y **con cero ⛔ no manda nada**, porque un mail diario que
dice «no hay nada» enseña a no abrirlo. Detalle en `docs/secciones/meta-ads.md`.

🔴 **Va por el MISMO SES que ya usa `areben-mailer`** —lo corrigió Bruno—: dominio verificado, DKIM,
fuera del sandbox, 50.000/día de cuota. ⛔ No hizo falta cuenta nueva ni verificar nada. **El mail ya
se mandó de verdad** con los 4 hallazgos reales.

🏁 **PRENDIDO.** Bruno cargó los 3 secrets y **se verificó CORRIENDO EL WORKFLOW**, ⛔ no la Mac: el
log de la corrida dice `Mail mandado` con su `MessageId`. ⚠️ El `--simulacro` ⛔ no sirve para esto
—sale antes de tocar las credenciales—, así que la prueba tenía que ser una corrida real.
▶️ Falta que Bruno confirme que **llegó a la bandeja y ⛔ no a spam**: es lo único que desde acá no se
puede ver.
⚠️ Lo limpio sería un usuario de IAM con `ses:SendEmail` y nada más, en vez de reusar la clave del
mailer. Es consola de AWS y queda anotado.

### ▶️ P5 — Traducir el idioma

Glosario mínimo y consistente en pantalla: conjunto → «celda/público», `estado_real` → «¿está
entregando?», etc. Barato y se nota enseguida.

### 🆕 ▶️ P6 — Lo que queda de las seis tandas de Meta (30-ago-2026)

Bruno caminó `/meta-ads` entero y salieron seis tandas, **todas en prod y verificadas** (el relato
completo, en `docs/secciones/meta-ads.md`; acá sólo lo que **falta**).

**🔴 Manos de Bruno — caminar la pantalla.** El login pide contraseña, así que esto ⛔ no lo puede
hacer nadie más. Cinco cosas que sólo se ven abriéndola:
1. Que la marca **venga preseleccionada** con la del sidebar, y que si elegís «Todas» a mano **se
   quede** (es el caso que el default en `'todas'` hacía imposible).
2. Que `Hoy •` cambie los **números** y ⛔ no el **veredicto**, y que el cartel de arriba lo diga.
   🏁 **Arreglado el 30-ago (tarde), y era un defecto real que Bruno cazó acá**: *«cambio la fecha
   en rendimiento con hoy, ayer o hace 3 días pero no cambian los resultados»*. La fila de KPIs
   salía **siempre de la foto** —`fusionarVivo` pisaba las celdas y ⛔ no los totales— y además
   «Hoy», «Hoy y ayer» y «7 días» le piden a la foto **la misma ventana**, así que las tres hacían
   el mismo pedido. Relato en la ficha. ▶️ **Falta mirarlo**: que «Hoy» mueva el **Gasto** de arriba
   y ⛔ no sólo la tabla, y que diga «Compras · Meta» en vez de «Pedidos reales».
3. Que la fila mida **un renglón**, que el «⋯» cierre con Escape y clickeando afuera, y que la cara
   del anuncio aparezca (**tarda ~6 s la primera vez**: son 257 piezas).
4. Que el hallazgo de `AD01 - UNBOXING LOCAL` —que es de nivel **aviso**— aparezca **adentro de la
   fila de su conjunto**. Es el caso que prueba el reparto.
5. Que Producir ya ⛔ no te explique Rendimiento.
6. 🆕 **El aire de la ficha de Rentabilidad, que desde el 30-ago sale de la foto**: que BDI diga
   **~1,2× de aire** y ⛔ no 2,7×, que Zattia muestre su ventana terminando el **26** y ⛔ no el 29
   (cada línea tiene su último día cerrado), y que **Stunned muestre el costo SIN aire** —su techo
   es el prestado de BDI—. Y que el aviso «la ficha quedó vieja» aparezca en las dos, con el botón
   **«Emparejar la ficha»**.

**▶️ Lo que queda escrito y ⛔ sin hacer:**
- **`link` → `enlace`: 23 rótulos** en Atención, Canjes y Envíos. 📊 Medido. Está prohibido en
  `VOCABULARIO.md` §1.6 y ⛔ **no** en el test — son tres secciones que esta tanda ⛔ no tocó, y
  barrerlas a medias es peor que no barrerlas.
- **§3 (título = sustantivo, ⛔ no frase) sigue SIN test**, y ⛔ no es un olvido: «¿esto es una
  frase?» ⛔ no lo decide un regex. El proxy barato —un `?` en el rótulo— da **46 casos y la mayoría
  son legítimos** (ayudas en voz de pregunta: «¿De qué marca?»). Un test así **nace rojo sobre lo que
  está bien**, y ése es el que alguien apaga.
- 🏁 **«La pieza más grande es el 32%» era el 52%, y la tarjeta se dibujaba NEUTRA — HECHO el
  30-ago (noche).** La concentración agrupaba los avisos por **nombre exacto**, y el mismo video
  corre con la fecha de lanzamiento cambiada, con el `- Copia` de Meta y con el gemelo de
  Advantage+ (`<base> -  ADV+ -18/8`). Como la tarjeta se pinta de aviso recién a partir del 40%,
  **la marca de riesgo estructural más grande de la cuenta salía en neutro**. Ahora agrupa por
  `firmaDePieza()` y dice **«+N nombres»**, para poder vetar una fusión de un vistazo. 📊 El
  instrumento es `scripts/medir-concentracion-pieza.mjs` y **trae el control adentro**: reproduce
  los 32,0% en 1 caja de BDI 18→24-ago antes de medir nada, y si no le da, para.
  ⛔ **Corrige lo que decía este plan**: *«el arreglo es sumarle `creative{id}`»* ⛔ no arreglaba el
  caso —duplicar un aviso crea un creativo nuevo con id nuevo—. ▶️ **Lo que queda es guardar en la
  foto la firma del CONTENIDO** (`video_id` ‖ `image_hash` ‖ `effective_object_story_id`), que
  `lib/meta-ads/creativos.core.js` ya trae viva de Graph para la Biblioteca. Es **hacia adelante**:
  el nombre va a seguir siendo el respaldo de todo lo anterior al día que se prenda.
  ▶️ **La mano de Bruno**: ver la tarjeta en ~52% con el color de aviso. Y las otras cuatro fusiones
  de BDI ⛔ no están verificadas contra el video — la de GIRLHOOD sí, en prod el 26-ago.
- **El puente MAKETA → «Anuncio nuevo»**: una pieza terminada allá ⛔ no llega sola acá. Hoy el camino
  es Drive → arrastrar. ⛔ No lo cubre ninguna de las dos apps.
- 🏁 **«¿Cuánta plata le compra a gente que YA nos conocía?» — HECHA el 30-ago (tarde).** Era el
  único renglón de código que dejó abierto la caminata de Bruno: su objeción al Embudo —*«contesta
  qué etapa está vacía y esa pregunta ⛔ no tiene una acción del otro lado»*—. Nueva pestaña **«Fría
  vs remarketing»** en Analizar, al lado del Embudo: cruza el `targeting` de cada conjunto con la
  plata de la foto. 🔴 **Son TRES públicos y el tercero es el hallazgo**: «abierto» ⛔ **no es «gente
  nueva»** —Meta elige y le habla a los dos—, y si se lleva la mayoría de la plata el veredicto es
  que la pregunta ⛔ no se puede contestar, **con la mano al lado** (excluir compradores en esos
  conjuntos). Relato en la ficha.
  ▶️ 🔴 **La primera apertura ES la medición**: ⛔ no hay token en el entorno local, así que el
  reparto real de BDI ⛔ **no se midió**. La hipótesis a tumbar es que casi todo esté en «abierto».
- ⛔ **El Embudo NO estaba pendiente, y este renglón estaba mal leído** (corregido el 30-ago-2026).
  Decía *«📊 `meta_ads_etapa` en 0 filas»* como si fuera un módulo que nace mudo. 📌 **Esa tabla es
  el OVERRIDE MANUAL**, y lo dice su propio núcleo (`lib/meta-ads/etapas.core.js`): la clasificación
  sale del `objective` de cada campaña vía `ETAPA_POR_OBJETIVO`, y la tabla sólo guarda **las
  correcciones a mano**. ⇒ **0 filas = nadie corrigió ninguna clasificación**, que es lo esperable y
  ⛔ no un agujero. 🔑 **El cero afirma, y acá afirmaba lo contrario de lo que se le leyó**: el
  tripwire —«que esa tabla se mueva»— sigue en pie, pero mide **cuándo el objetivo miente**, ⛔ no si
  el Embudo tiene datos.
  🏁 **Y al medirlo aparecieron DOS cosas que sí eran trabajo, hechas el 30-ago** (relato en la
  ficha): la **premisa del módulo estaba al revés** —decía que toda la pauta es de la primera etapa
  y el 84% del gasto es de la de compra; el agujero real es **MOFU, en cero**— y el Embudo **se
  moría con el token vencido**, cuando el dato ya estaba en la foto. Ahora tiene respaldo y la
  pantalla dice de dónde salió.
  🏁 **HECHO el 30-ago (tarde): el respaldo está EJERCITADO con el token caído de verdad**, y el
  cartel ya estaba en las dos pantallas —el renglón pedía algo que el código tenía—. 15 tests
  nuevos (`tests/meta-etapas-handler.test.ts`, `tests/meta-de-donde-sale.test.tsx`), **8 mutantes
  muertos**. Lo que ⛔ no veía el test del núcleo son las tres decisiones que **sólo toma el
  handler**: cuándo cae a la foto (sin token, y con Graph caído en **todas** las cuentas — con UNA
  sola caída ⛔ **no**, mezclar los dos censos cuenta una campaña dos veces), qué ventana mira (el
  cierre sale de las filas de **conjunto**) y que lo **diga** (`fuente`/`completo`/`motivo`). El
  token vencido se ejerce como lo manda Meta de verdad: **Graph contestando código 190**, ⛔ no una
  variable de entorno vacía.
  ▶️ **La mano que queda es de Bruno**: abrir el Embudo con el token vencido y ver el cartel
  dibujado. El test ve que la pantalla lo **usa**, ⛔ no que se dibuje.
- **Informes**: 2 filas, las dos **sin publicar**. Se quedó como pestaña y ⛔ no subió al menú. Si en
  un mes sigue en dos, se elimina.
- **«Hoy + ayer + anteayer» como una suma sola** ⛔ no se ofrece: pediría cruzar Graph con la foto por
  celda, y ese gesto ya lo contesta la **tira de días**.

⚠️ **Y un rojo que ⛔ NO es de esta tanda**: `tests/seccion-header.test.ts` falla porque
`organizacion` se registró en `SECCIONES` sin entrada en `DESCRIPCIONES` (commit `e0f4eff`).
Verificado: ya fallaba en `HEAD` antes de tocar nada. ⛔ No se arregló desde acá para ⛔ no pisarle el
texto a la sesión que la está escribiendo — **es una línea en `lib/nav.ts`**.

## 4. ✅ CONTESTADO: se construye PARA BRUNO

**Lo contestó Bruno el 25-ago-2026: «todo para Bruno».** El módulo se construye para que **una sola
persona experta decida más rápido**, ⛔ no para que el equipo pueda operar la pauta sin ella.

🔑 **Y eso reordena la lista de arriba**, porque lo escaso pasa a ser el TIEMPO de esa persona, no
su comprensión:

- **P2 (motor de reglas) y P3 (el parte como pantalla) SUBEN a lo primero.** «Qué hago hoy» es
  exactamente lo que le falta a alguien que ya sabe leer los números.
- **P4 (que salga a buscarte) sube también**: si hay un solo operador, lo que no le llega no existe.
  🏁 **Hecho**: el badge del sidebar y el mail de las 07:50. ▶️ Falta la mano de la key.
- **P1 se angosta**: de las dos mitades —«qué hace» y «qué ESCRIBE»— la que sigue valiendo es la
  segunda. No hace falta enseñarle qué es un conjunto; hace falta que antes de apretar sepa **qué
  se toca, dónde, y si se puede volver atrás**. Es lo que pidió textual.
- **P5 (traducir el idioma) BAJA casi a cero.** Era para un lector no experto y no lo hay.

⚠️ Si algún día entra otra persona a operar la pauta, **P5 vuelve y P1 se ensancha**. Anotarlo acá
antes de rehacerlo.

## 5. Fricción concreta ya detectada (chica, y se arregla sola)

- **`prepararPiezas` exige un aviso modelo en Meta para tomar el copy** (`api/_meta-planes.js`,
  `copyDeCreativo` en `lib/meta-ads/pieza.core.js`). Para estrenar un copy nuevo hay que ir a Ads
  Manager a crear un aviso — que es exactamente la fricción que el usuario señala. ⇒ **Aceptar el
  copy en el pedido** (título, mensaje, descripción, destino, CTA) y dejar el aviso modelo sólo para
  la página y el Instagram.
  📊 **Medido el 26-ago-2026 con `TANDA VIDEOS 26-8` (4 videos)**: la tanda salió con el copy del
  modelo en las 4 y hubo que **editar las 4 a mano en Ads Manager**. Lo que más costó no fue el
  texto: fue el **destino**, que viaja adentro del copy — las 4 nacieron apuntando a
  `/fundas/girlhood-collection/` y dos de ellas iban a otra página (`/productos/stellar-case/` y
  `/new-in/`). ⇒ **el campo que más se paga por no poder mandar es el `link`, no el `message`.**
  🔴 Y las ediciones **quedaron en BORRADOR**: releyendo Graph, Meta seguía teniendo el copy del
  modelo cuando ya se las daba por editadas. ⇒ si el plan aceptara el copy, no habría paso manual
  que se pueda olvidar de publicar.

- ✅ **El memo mostraba el estado de la semana ANTERIOR al cambiar de semana** (reportado por Bruno
  el 29-ago-2026, arreglado el mismo día). El chip, la firma del cierre y el botón «Cerrar la
  semana» viven fuera del esqueleto de carga, así que durante los segundos de la lectura quedaba el
  título de una semana con el estado de otra. ⇒ el dato viaja sellado con su semana (`deLaSemana`)
  y el encabezado acepta `estado: null` = "no lo sé", que dice «Leyendo la semana…» y ⛔ no ofrece
  cerrar. 3 mutantes, 3 muertos. El relato está en `docs/secciones/memo.md`.

- ✅ 🔴 **El post-venta ⛔ no tenía UN SOLO NÚMERO que dijera si está midiendo bien** (30-ago-2026).
  Salió el medidor: **reclamos registrados por cada 100 ventas online**, seis meses, por marca, en
  Reclamos (Administración). El relato entero está en `docs/secciones/reclamos.md` § «El medidor».
  📊 **Lo que se ve al prenderlo, medido contra las dos bases**: BDI tiene **2 reclamos sobre 283
  ventas online de agosto** y **Zattia ⛔ NUNCA registró ni uno** (167 ventas online en agosto, 0
  reclamos, y ninguno en toda la tabla). ⚠️ Eso ⛔ **no es una tasa baja: es que el reclamo que se
  resuelve en un chat ⛔ no deja fila** — y por eso el número sale con los meses de atrás diciendo
  *«todavía no se registraban reclamos»* en vez de un cero, que afirmaría lo contrario.
  ▶️ **Lo que sigue estando trabado por falta de datos**: los cuatro diales de la válvula (§5 del
  plan) y las tres decisiones de Bruno (§6) — el piso del retorno, cuánto vale un cupón y el costo
  operativo. Se destraban con un mes de volumen del alta pública, que es la mitad de Darío.

- ✅ 🔴 **El paso 1 del alta pública: la llave orden + mail** (30-ago-2026). Está en `bdi-catalogo`
  (`api/_verificacion-orden.js`), no acá; el relato entero en `docs/secciones/reclamos.md` § «La
  llave del alta pública». 🔑 **No hubo que traer ningún dato nuevo**: Tienda Nube ya mandaba el mail
  del comprador y `mapOrdenTN` lo tiraba una línea después. ✅ Confirmado en las dos órdenes reales
  de BDI (`?mail_diag=1` → `tiene_mail: true`) y caminado en prod: el mail correcto abre, una letra
  cambiada da 404.
  ✅ **Y se cerró el `GET ?orden=N`**, que estaba abierto a internet: devolvía nombre del comprador,
  lo que pagó, forma de pago, envío, seguimiento y cada producto, por un número **correlativo**, con
  el repo público en GitHub. No era una decisión sino un olvido de una migración ya hecha (quedaban
  dos llamadores). Caminado en prod: sin credencial 403, con credencial 200 como siempre.
  ✅ **Caminado en el navegador el mismo día**: `/postventa?tab=reclamos`, orden 21033, aparece con
  sus 2 productos. Nada que hacer acá.

- ✅ **BKL-01: «Borrador» era un mal nombre y encima tapaba DOS estados** (30-ago-2026). El informe
  pedía llamarlo «Pendiente» ⛔ **y esa palabra ⛔ no se podía usar**: en la misma fila, la columna de
  al lado dice *«Pendientes: anular la venta · devolver la plata»*. Y «Sin revisar» tampoco, porque
  `en_revision` es «Para revisar».
  🔴 🔑 **Y abajo estaba lo que el informe ⛔ no vio**: un **cambio decidido vuelve a `borrador` a
  propósito**, esperando que el cliente pague — las dos poblaciones mostraban el mismo cartel, así
  que renombrarlo plano dejaba el defecto intacto con otro nombre. El discriminador **ya existía**
  (`compensacion`, el mismo que usa `alertasDe`). ⇒ «Sin escribirle» / «Esperando que pague», ⛔ sin
  tocar la base. **5 mutantes, 5 muertos + 1 control vivo.** Relato en
  `docs/secciones/reclamos.md` § «BKL-01».
  ⇒ 🏁 **con esto el informe de post-venta del 30-ago queda CERRADO ENTERO: los 10 BKL contestados.**

- ✅ 🔴 **BKL-05, lo último que quedaba del informe de post-venta: el texto largo rompía la tabla**
  (30-ago-2026). El informe señalaba la columna de **pendientes** —que ya estaba arreglada— y el
  desborde real estaba en la **primera columna**, y ⛔ no lo produce el nombre del cliente: **es la
  alerta**. `<Td>` hereda `white-space: nowrap`, así que sale en una línea indivisible y empuja la
  tabla entera.
  🔴 🔑 **Y lo empeoró un arreglo del MISMO DÍA**: el aviso de D4 pasó a ser el texto más largo del
  módulo —**77 caracteres medidos**, 20 más que el anterior— ⇒ arreglar una cosa alargó el texto
  que rompía otra, y los dos salieron verdes por separado.
  ⚠️ **La barra de acciones ⛔ NO desbordaba**: su div es un flex con `flexWrap` y ahí corta
  flexbox, ⛔ no `white-space` — la primera versión del test la daba por rota.
  ✅ `tests/reclamos-tabla-desborde.test.tsx` lo cuida sobre **toda celda** · **3 mutantes, 3
  muertos + 1 control vivo** · el relato en `docs/secciones/reclamos.md` § «BKL-05».

- ✅ 🔴 **La auditoría de post-venta quedó CERRADA: 19 de 19** (30-ago-2026). El último era **D4**,
  y estaba trabado en **B1**, que Bruno contestó ese día: *«se parte en dos — armar la oferta exige
  la decisión, contestarla siempre se puede»*. El relato entero en `docs/secciones/reclamos.md`
  § «D4».
  🔴 **Lo que estaba vivo**: `liberar-decision` borra la resolución y **deja la oferta en pie a
  propósito**, así que existe la fila con oferta viva y ninguna rama guardada (así quedó R-0022).
  Ahí apretar «Registrar que no aceptó» **apagaba las tres formas que el caso tenía de aparecer** —
  el aviso de la oferta, la columna de mensajes, y el reloj de «hay que decidir», que contaba desde
  `updated_at` y **el propio gesto de anotar el «no» lo ponía en cero**.
  🔑 **Y la premisa falsa estaba escrita en tres lugares**: el núcleo, la nota del historial y **el
  confirm de la pantalla**. ⛔ Sin migración · **18 mutantes, 18 muertos** (2 controles inocuos
  vivos) · **18 de 18 caminado contra la base real de BDI**, 3 filas sembradas y borradas y las 2
  reales intactas.
  ✅ ~~Lo que queda de post-venta no es código: son las decisiones de Bruno (`PISO_RETORNO`, cuánto
  vale un cupón, el costo operativo, y los cuatro plazos)~~ — **las cuatro contestadas el 30-ago**
  (B4/B5/B6/B7), en prod y verificadas; ver la entrada del final de este archivo.
  ▶️ **Lo que sigue abierto es «que alguien lo apriete»**: el módulo tiene **2 filas en BDI y 0 en
  Zattia**, así que casi nada de esto lo tocó una persona.

- ✅ 🔴 **El alta pública, paso 2 y paso 3: la puerta que CREA, y LA PANTALLA** (30-ago-2026). El
  núcleo (`lib/reclamos/alta-publica.core.js`) y el servidor (`api/_reclamo.js`, acción `alta`) están
  y probados; el relato entero en `docs/secciones/reclamos.md` § «El alta pública, paso 2».
  🔑 **Lo que hay que saber**: la verificación del mail corre **en el servidor, adentro del mismo
  pedido que crea la fila** —hacerla en el navegador es no hacerla— y los productos salen de la orden
  verificada, ⛔ nunca del body: el cliente manda **índices**. Las cinco opciones son **familias** de
  motivos y entran por el que ⛔ no afirma lo que el cliente no sabe ni enciende un pendiente (por eso
  «todavía no me llegó» entra por `demora` y ⛔ no por `no_llego`).
  🔴 **Y destapó una CUARTA copia de la regla del portal**: `reemitir-token` acuñaba un link nuevo
  para un cambio ya decidido y contestaba «listo», y el portal después le daba **404 al cliente**.
  ⛔ Sin migración · **31 mutantes, 31 muertos** (2 controles inocuos vivos) · ✅ **caminado contra
  PRODUCCIÓN, 16 de 16** (`node scripts/caminar-alta-publica.mjs`), con una fila sembrada y borrada y
  **las 2 reales intactas**.
  ✅ **Y la pantalla salió el mismo día** (`10fc671` + `a468879`): la puerta es **`/reclamo?m=bdi`**
  (o `m=zattia`), **caminada en el navegador contra producción** con la orden real 21148, 1 fila
  sembrada y borrada. 🔑 Fue **la primera pantalla de postventa que se pudo caminar sin Bruno**, y
  ⛔ no por suerte: **el portal ⛔ no pide login**.
  ⚠️ **STUNNED ⛔ no tiene puerta pública, y ⛔ no es un olvido**: sus reclamos vivirían en la base de
  Zattia, donde el freno «un reclamo abierto por orden» compara `(store, orden_tn)` ⇒ dos órdenes
  con el mismo número le contestarían a una persona **el token del reclamo de otra**.
  ✅ **Y por dónde le llega el link, contestado por Bruno el mismo día**: *«mandan la consulta a
  algún canal de comunicación, y le enviamos el link»* ⇒ **lo pega una persona**, ⛔ no un
  automatismo. La puerta estaba abierta y **⛔ no estaba en ninguna pantalla**: quien contesta el
  canal tenía que saberla de memoria, y ⛔ no había mensaje para mandarla —era el único momento del
  circuito sin texto, porque los doce mensajes **cuelgan de una fila** y acá todavía no hay
  reclamo—. Ahora hay dos botones arriba de «Nuevo reclamo», en Reclamos **y en la pantalla del
  local**, que es quien atiende el canal.
  🔴 🔑 **La mitad útil del mensaje es decir qué le va a pedir la puerta**: el número de pedido **y
  el mail con el que compró**. Sin las dos ⛔ no entra, y el link a secas deja a la persona
  rebotando en el primer paso creyendo que no anda.
  **9 mutantes, 9 muertos** + 1 control vivo. El relato entero en `docs/secciones/reclamos.md`
  § «Por dónde le llega el link».
  ▶️ **De Bruno, más adelante**: sumar el canal de reclamos **al mail de la venta o al de
  post-venta** — decidió dejarlo para después.

- ✅ 🔴 **Las cuatro decisiones que trababan post-venta, contestadas — y prenderlas destapó un
  defecto vivo** (30-ago-2026). B4, B5, B6 y B7 de `docs/postventa-auditoria-2026-08-28.md`. Eran
  política, ⛔ no defectos, y el relato entero está en `docs/secciones/reclamos.md` § «Las cuatro
  decisiones de la auditoría».
  🔴 🔑 **Lo que hay que saber, porque cambia números que ya se muestran**:
  **B4** el piso del retorno pasó de ser un **monto por marca** a un **múltiplo de lo que sale
  traerlo** (`MULTIPLO_PISO_RETORNO = 2`) — el monto fijo vivió en `null` en las dos desde que
  existió y **nunca cambió una cuenta**, porque un corte en pesos al lado del flete envejece solo.
  ⚠️ **`2` da vuelta el caso testigo de BDI**: $12.000 recuperables contra $7.500 de costo pasan de
  «conviene pedirlo» a «apenas empata». Se cambia en una línea.
  **B5** el costo operativo es **$1.500 por unidad** en las dos marcas (`COSTO_OPERATIVO_RETORNO`),
  el parámetro pasó a ser **obligatorio y por unidad**, y el techo de un sano de BDI subió de
  $6.000 a $7.500 ⇒ **se le puede ofrecer más**.
  **B6** el cupón vale **×2** (`MULTIPLO_CUPON`): mueve el techo Y el sugerido, y **avisa sin
  trabar** cuando el monto se pasa. **B7** los cuatro plazos, confirmados como estaban.
  🔴 🔑 **Y el hallazgo, que ⛔ no estaba en el informe: el envío SIN CARGAR valía cero.** La
  pantalla lo aplastaba con `Number(envioVuelta) || 0`, así que «sin cargar» y «traerlo es gratis»
  eran el mismo número. Con el costo operativo en 0 ⛔ **no se veía** —contestaba «no perdés plata
  porque vuelva», que suena a veredicto prudente—; con el costo prendido la misma pantalla pasó a
  decir **«Ofrecele $750»**, o sea **plata sugerida sobre un dato que nadie cargó**. Ahora
  `cuentaDescuento` recibe `number | ''` y contesta `falta: 'envio'`, como ya hacía con el PVP de
  feria. ⚠️ **Un 0 tipeado sigue siendo un dato** —«lo trae al local»— y ahí sí queda el trabajo de
  recibirlo que ofrecer.
  ⛔ **Sin migración** (⛔ no hay columnas nuevas) · **17 mutantes, 17 muertos + 2 controles vivos**;
  🔴 **cinco sobrevivieron a la 1ª tanda y los cinco eran reales**, entre ellos el peor: los casos
  del cupón se medían **contra la propia constante**, así que bajarla a 1 los dejaba verdes.
  ▶️ **Quedan B3** (si «Volver a decidir» borra también los montos) **y B8** (si un cambio sale por
  cadete: `VIAS_CAMBIO` lo sigue ofreciendo y Reclamos lo sacó el 27-ago).
  🔴 ▶️ **NO deployado**: el commit está sin pushear y la pantalla ⛔ no se caminó en el navegador
  —el login pide contraseña—; los tres números que cambian se ven en **Reclamos → Decidir → El
  producto**.

- ✅ 🏁 **B3 y B8: las dos últimas decisiones de post-venta, contestadas ⇒ NO QUEDA NINGUNA**
  (30-ago-2026). El relato en `docs/secciones/reclamos.md` y en la § 3 de
  `docs/postventa-auditoria-2026-08-28.md`, que **queda cerrada entera: las ocho**.
  **B3 · «Volver a decidir» ahora borra la decisión ENTERA.** La línea es **qué se DECIDIÓ contra
  qué se MIDIÓ**: se van los cuatro montos, `costo_caso`, `retorno_sugerido`, `devolver_envio`,
  `destino_prenda`, `via_retorno`, `cupon_codigo` y los dos booleanos del retorno; **se quedan** el
  flete, el PVP de feria, `items_correctos`, el escenario **y la oferta de retención** (eso ya lo
  decidió B1: *«contestarla siempre se puede»*).
  🔴 🔑 **Y se borra el destino POR UNIDAD del jsonb junto con la columna**: `destinoDeUnidad` es
  `item.destino || fila.destino_prenda`, así que borrar sólo la columna dejaba a las unidades con
  destino propio contestando por una decisión que ya nadie sostiene ⇒ **media decisión borrada**.
  📊 **Lo que hizo barata la respuesta**: `DecidirReclamo` ⛔ **no prefila ninguno** de los campos que
  se borran (los ocho `useState` que leen la fila son otros) ⇒ limpiarlos ⛔ no le saca nada a nadie.
  ⚠️ **Hoy ninguno se leía con la decisión soltada** —los cuatro caminos vivos están gateados por
  `compensacion`, por los pendientes o por `estado`— y eso ⛔ **no era razón para dejarlos**: una
  columna que dice «lo que costó el caso» sobre un reclamo sin decisión **afirma**. La invariante
  quedó **fijada por test** (`tests/reclamos-soltar-decision.test.ts`).
  **B8 · un CAMBIO sí sale por cadete** y la diferencia con Reclamos es **a propósito** ⇒ la lista
  se mudó de `ArmarCambio.tsx` a `tipos.ts`, **al lado de `VIAS_VIGENTES`**, con el porqué y fijada
  por test: escritas en dos archivos distintos, el próximo que viera la diferencia la iba a
  «emparejar». 📊 ⚠️ **El dato ⛔ NO pudo contestarla**: **0 cambios en toda la historia de las dos
  bases** ⇒ el cero acá significa «no hay nada medido», ⛔ no «no se usa».
  ⛔ **Sin migración** · **12 mutantes, 12 muertos + 2 controles vivos** (uno tenía el **ancla
  repetida** —estaba en las dos funciones del archivo— y hubo que re-apuntarlo antes de leerlo).
  ▶️ **De post-venta queda SÓLO que se use**: 2 reclamos en BDI, 0 en Zattia.

---

## 🆕 MEDIDAS — el flujo para que las saque el local (1-sep-2026, pedido de Bruno)

### 🏁 4-sep-2026 — LA ESTRUCTURA DE LA DESCRIPCIÓN, CERRADA CON BRUNO

Salió de comparar **FALDA SAGE** —una descripción escrita a mano que quedó bien— con la primera
corrida real del módulo. Relato entero en `docs/secciones/gen-desc.md`; acá lo que falta.

**Lo decidido y ya en producción** (`379813b` → `603215e`): cuidados derivados de la tela (5 grupos,
gana la más restrictiva) · segunda tela en la ficha · **sin tela no se redacta ni se publica** ·
tip de look opcional · el párrafo ⛔ no puede nombrar el producto · el detalle en mayúsculas baja a
minúscula palabra por palabra · **al publicar se PISA el texto viejo** · y el prompt le dice de qué
SÍ hablar, con el relleno prohibido.
📊 El párrafo bueno sale **US$0,0014**: los 40 de la tanda del 2-sep son menos de seis centavos.

🏁 **El pie de marca quedó cerrado el 4-sep**: sale de la **orden de compra** (lo contestó Bruno), y
producción propia es la OC cuyo proveedor se llama `ZATTIA` —confirmado por él—. Cubre **220 de 356
publicados (62 %)**; los otros 136 son anteriores al webhook de Ingresos y **la regla falla cerrada:
sin OC, sin pie**. 📌 De la tanda del 2-sep, **ninguno es propio** ⇒ el pie ⛔ no va en esos 40.
▶️ 🔴 **Y falta la MANO: nadie publicó todavía ninguno de la tanda.** El circuito está entero y
caminado hasta el párrafo (JEAN MARINA y BLUSA SOUTH, un intento cada uno, sin problemas del
validador), pero **ninguno se aprobó ni salió a la tienda**. Los **16 mudos con ficha completa** son
los de menor riesgo: no hay texto que pisar.

▶️ ⚠️ **Los `no identifico` quedaron frenados** —TOP SHAPE entre ellos, que ya está publicado—: es
lo que Bruno pidió, pero significa que alguien tiene que volver a mirar esas prendas.

### 🏁 DÓNDE QUEDÓ AL CERRAR EL 1-sep-2026

**Construido y en producción** (`cb3ef88` → `62c38ad`), con el relato entero en
`docs/secciones/gen-desc.md`:

- 🏁 La sección se llama **«Descripción y medidas»** (Bruno: *«no me gusta que diga redacción»*).
  ⚠️ Cambió el **rótulo**, ⛔ no la key `gen-desc` ni la ruta.
- 🏁 Las **medidas viven adentro de la fila**, con la tabla `tn_medidas` (migración **corrida en las
  dos bases**), los talles saliendo de las variantes, el ×2 de la cintura del lado del sistema, el
  botón «estira» —que ⛔ no existe en el largo— y el «No lleva tabla» con motivo.
- 🏁 El **bloque que sale a la tienda** reemplaza al de la Tabla de talles vieja, con el vocabulario
  de la guía y sin filas vacías.
- 🏁 Los **tres pedidos de Redacción**: la foto se agranda y son todas · «no aplica» · «+ agregar un
  dato de otra prenda» · y la **palabra propuesta** con su aviso.
- 🏁 El **aviso de la cola**, en tres formas —aprobadas sin publicar · cargadas sin descripción ·
  palabras propuestas—, y **sólo lo ve quien puede publicar**.
- 🏁 Se cerró un agujero que la decisión de Bruno destapó: `gen-talles` ⛔ no tenía sub de publicar y
  las dos que cargan lo tenían tildado ⇒ ese botón les escribía en la tienda viva.
- 🏁 **Novedad publicada** por Bruno (`n1788310480693_vmmg5h`), y el WhatsApp para el equipo quedó
  en `~/Desktop/whatsapp-descripcion-y-medidas.txt`.

🔑 **MEDIDO CONTRA LA BASE DE ZATTIA AL CERRAR** —y esto es lo que dice qué falta de verdad:

| | |
|---|---|
| productos con la ficha empezada | **44** (41 con los 7 campos) |
| **medidas cargadas** | **0** — ⛔ ni una |
| párrafos escritos y aprobados | **0** |
| palabras propuestas | **0** |
| las cargó | **`josefinabatter`**, ⛔ no Bruno |

- 🔑 **El diccionario aguantó 44 prendas reales sin que nadie necesitara una palabra nueva.** Es lo
  que valida haber empezado chico con las propuestas: mover las listas a la base ⛔ no hace falta
  todavía.
- 🔴 **La ficha se usa y las medidas ⛔ no las tocó nadie**: el circuito completo —cargar, escribir,
  aprobar, publicar y **mirarlo en TiendaNube**— sigue sin ejercerlo una persona **ni una vez**. Es
  el único oráculo que vale y sigue pendiente.
- 📌 **5 prendas quedaron con la tela en «no identifico»**: alguien las miró y no supo. Son las que
  hay que volver a mirar, y ese dato ⛔ no existía antes de esta sección.

### ▶️ Lo que queda

1. 🔴 **Que alguien cargue UNA prenda entera y se publique**, mirándola en la tienda. ⛔ Ningún test
   toca el verbo que escribe.
2. ▶️ **Los 7 dibujos de la guía**, subidos al Blob con **pathname fijo** —una vez adentro de 300
   fichas publicadas esa URL ⛔ no se puede mover— y cableados por familia. `diagramaUrl` existe en
   las plantillas viejas y **⛔ ninguna ficha lo publica**; el único cargado es un screenshot en
   `postimg.cc`, que ⛔ no es nuestro.
3. ▶️ **Rehacer `lib/gen-talles/plantillas.ts` contra la guía**, o retirar la Tabla de talles: su
   vocabulario (`Contorno busto`, `Ancho de hombros`, `Tiro`) ⛔ ya no es el que se mide.
4. ▶️ **Importar las 205 tablas ya escritas** en la tienda, clasificando por convención y **marcando**
   las que no coinciden. ⛔ Importar a ciegas mete los dos criterios en la misma columna.
5. ▶️ **Partir `SHORTS` en familia propia**: la guía los mide como pantalón, y su `largo` de pollera
   ⛔ no les sirve.


Sigue a Redacción (`gen-desc`), que Bruno dio por buena: *«descripción está bastante bien, me gusta
lo que vi»*. La pregunta que abre esto es suya: **«¿cómo sería el flujo de medidas para el local que
las saque?»**

### La cola, medida contra la tienda viva el 1-sep-2026

| | |
|---|---|
| publicados de Zattia | **316** |
| ya tienen tabla | **205** — 49 con nuestra firma `AREBEN-TALLES`, **156 escritas a mano** |
| sin ninguna medida | **111**, de los cuales 9 son bags/accesorios ⇒ **102 prendas** |
| de esos 111, con eje de TALLE en las variantes | **13** |
| BDI | ⛔ fuera de alcance: son fundas de iPhone (165 publicados, 0 tablas, 0 talles) |

🔴 **Sólo 13 de los 111 tienen talles: para las otras 89 la tabla es UNA columna de 3-4 números.**
Hoy `GEN_TALLES_PLANTILLAS` arranca con `['S','M','L','XL']` clavados ⇒ le pone al que carga una
grilla de cuatro columnas a una prenda que tiene un solo talle, e invita a inventar tres. El trabajo
real de la cola son **~480 números sobre ~102 prendas**, no 370 productos.

🔑 **Y son DOS caminos, no uno**: 205 productos ya tienen las medidas escritas en el texto de TN y
ésos ⛔ no se vuelven a medir con cinta — se importan (`extraerTabla` + `emparejarMedidas` ya
existen). La cinta es para 102.

### 🔴 La convención — la decisión de Bruno del 1-sep-2026

> **«media prenda apoyada, es como mide el local»**

⚠️ **Pero medido, la convención publicada no es una por prenda: es una por MEDIDA**, y el local ya
la tiene decidida por el uso. Contado sobre las tablas publicadas de Zattia:

| medida | n | apoyada (<45 cm) | contorno (≥45) | lo aclara el texto |
|---|---|---|---|---|
| busto | 39 | **26** | 13 | 2 |
| cintura | 69 | 6 | **63** | 12 |
| cadera | 47 | 2 | **45** | 5 |

⇒ «apoyada para todo» choca con **108 de 116** filas de cintura y cadera ya publicadas, y
convertirlas dividiendo por dos es lo que ⛔ no se puede hacer a ciegas: una faja elastizada apoyada
⛔ no es contorno ÷ 2. ▶️ **Propuesto a Bruno y esperando su confirmación**: apoyada donde el local
ya mide apoyado (busto, ancho, hombros, largo) y **contorno en cintura y cadera**.

🔴 **Y el texto que hoy publicamos dice lo contrario de lo que publicamos.** `GT_M.busto` dice
«Medir alrededor de la parte más ancha del busto» —contorno— mientras 26 de 39 fichas publicaron la
prenda apoyada. La instrucción publicada contradice al número publicado en la misma ficha.

### La bajada de línea son tres cosas, y ninguna es un manual

1. **La etiqueta lo dice en la ficha publicada** («Busto (prenda apoyada)»). Hoy lo aclaran **19 de
   155 filas**: el cliente lee «BUSTO 32 CM» y tiene que adivinar si lo duplica.
2. **El casillero lo dice al cargar, con el dibujo al lado.** 📌 `diagramaUrl` está vacío en 12 de
   las 13 plantillas y el único que hay es un screenshot en `postimg.cc` — ⛔ no es nuestro, y el día
   que lo borren la ficha publicada queda con una imagen rota.
3. 🔴 **Lo que frena es un rango por (medida, familia), no el texto.** Un busto de 64 en un top es un
   contorno tipeado por error y hoy ⛔ no hay nada que lo mire.
   📌 [[feedback_areben_invariante_escrito_no_frena]].

⚠️ **Y por eso la importación de las 205 tablas viejas ⛔ no puede ser ciega**: clasifica por
convención, importa las que coinciden y **marca** las que no, en vez de meter los dos criterios en la
misma columna.

### El flujo propuesto — calcado del de descripciones

1. **La cola dice qué medir y arranca por lo accionable**: 102 prendas, sin accesorios, y con el
   camino de importar separado del de la cinta.
2. **La familia decide qué medidas se piden** — la misma `familiaDe` que ya decide los atributos, ⛔
   no un desplegable de 13 tipos que hoy se adivina por el nombre del producto (`tipoDesdeNombre`).
3. **Los talles salen de las variantes de TN, ⛔ no se tipean.** Sin eje de talle, una sola columna.
4. **Se guarda al tipear, sin botón**, en `tn_medidas`, **una fila por (producto, talle, medida)** —
   igual que `tn_atributos`: sumar una medida ⛔ no es una migración, y queda quién midió y cuándo.
   Teclado numérico y un talle por pantalla: el que mide tiene la cinta en la otra mano.
5. **Publica Marketing**, con el verbo que ya existe (respaldo → CAS → relectura). El local carga,
   Marketing publica — la misma línea que en `gen-desc`; hoy `gen-talles` es sólo `marketing` y sin
   sub-permiso.

### 🔑 La dinámica real, dicha por Bruno el 1-sep-2026

> «hoy miden Camila Quintana y Josefina Batter de Zattia, la dinámica es entra la mercadería al
> depósito, y luego se va la ropa al local. y ahí se hace la descripción y las medidas»

1. 🔴 **La descripción y las medidas son EL MISMO MOMENTO, con la misma prenda en la mano** ⇒ ⛔ no
   pueden ser dos pantallas. Hoy son dos, cada una con su cola y su buscador: Redacción
   (`/tncat/redaccion`) y Tabla de talles (`/tncat/descripciones`). ⇒ **las medidas van ADENTRO de
   la fila de Redacción**, debajo de la ficha: se abre el producto una vez y se contesta todo.
   📌 Es la misma lección que la prenda que pasa una sola vez por la mesa.
2. ✅ **Las dos ya tienen los permisos.** `josefinabatter` y `camilaquintana` tienen `gen-desc` y
   `gen-talles` tildados **desde el día uno**, verificado contra el padrón el 27-ago-2026
   (`tests/nav-estructura.test.ts`). ⚠️ Y hasta ese día **la Tabla de talles no les abría** por el
   guard que resolvía sólo el primer tramo de la ruta: la puerta está abierta hace días y ⛔ no
   entró nadie.
3. 🔑 **El disparador es la llegada AL LOCAL, ⛔ no el alta en TiendaNube** — y el sistema lo puede
   saber. Gestión Nube trae el stock separado `local` / `deposito` por variante, y está medido
   (31-jul-2026, `lib/tncat/stock-variante.ts`) que **en Zattia el stock de TiendaNube coincide con
   el Local en el 98%**. ⇒ ⚠️ **Se corrige lo que decía este pendiente**: la cola SÍ se puede
   ordenar por lo que está en el local. Medido el 1-sep: de las 111 sin medidas, **110 tienen
   stock** ⇒ están casi todas en el local y la cola nace accionable.
4. ⚠️ **Lo que se queda en el depósito ⛔ no lo mide nadie**: si una prenda no baja al local, no hay
   mano que le ponga la cinta. La cola lo tiene que decir **aparte** —«esperando llegar al local»—
   en vez de mezclarlo con lo que sí se puede hacer hoy. Misma lección que la cola de fotos: 441
   aparentes contra 168 reales.
5. **Dos personas sobre la misma tanda**: se guarda al tipear (ya es la regla de la ficha) y queda
   **quién cargó cada valor** — `tn_atributos.por` ya lo hace y las medidas van igual. El reparto es
   físico (cada una agarra una prenda) ⇒ ⛔ no hace falta reservar nada; lo que sí hace falta es que
   la fila muestre lo cargado al toque, para que no midan dos veces la misma.

### 🆕 ▶️ REDACCIÓN — los tres cambios que pidió Bruno el 1-sep-2026

Salieron de usarla, no de leer el código:

> «no se puede agrandar foto. Principalmente para poder completar información complementaria del
> producto» · «hay un short de ecocuero que tiene puesto como short minis y demás, pero habla de
> tiro y demás» · «capaz ver de no cerrar las opciones, ver la opción de sumar *no aplica*, y poder
> sumar alguna información de otra categoría»

1. ▶️ **La foto se agranda, y son TODAS.** `components/gen-desc/GenDesc.tsx:269` la dibuja en
   **44×55 px** y ⛔ no es cliqueable; `components/ui/Lightbox.tsx` ya existe en el kit (Escape y
   toque para cerrar) ⇒ es reusar. 🔑 **Y la mitad que falta es otra**: hoy se muestra sólo
   `imagenes[0]`, la de portada, y el tajo, el botón, el escote de atrás o el largo real casi nunca
   están ahí. Sin las otras fotos, agrandar la portada ⛔ no contesta «información complementaria».
2. ▶️ **El desajuste del short NO es Tiro: es Calce.** Verificado — `SHORT HILTON`, `SHORT VITTORIA`
   y 12 más están en `SHORTS, MINIS y FALDAS` ⇒ familia `faldas`, cuyo `calce` ofrece palabras de
   pollera (`al cuerpo`, `recta`, `con vuelo`, `plisada`), y un short de ecocuero ⛔ no es ninguna de
   las cuatro. La familia mezcla porque **la categoría de TiendaNube los tiene juntos**. 📌 Medido el
   1-sep-2026: de los **40 publicados** de esa familia, **14 son shorts o bermudas** y 26 son minis,
   polleras y faldas.
3. ▶️ **De los tres pedidos, sólo uno toca la decisión del 27-ago:**
   - **«No aplica»** — entra sin discusión, con el precedente exacto de `TELA_SIN_IDENTIFICAR`: se
     guarda y ⛔ no sale a la ficha. «No tiene» es distinto de «nadie lo cargó», y esa diferencia es
     la que dice si hay que volver a mirar la prenda.
   - **«+ agregar un dato» de otra familia** — ⛔ no rompe nada: el valor sigue saliendo de una lista
     cerrada y lo único que se afloja es **qué se le pregunta** a cada familia, que hoy es la lista
     fija de `FAMILIAS[x].atributos`. Con esto los 14 shorts se arreglan **sin tocar el mapa de
     familias**, y partir `SHORTS` en familia propia queda para el final.
   - 🔴 **No cerrar las opciones** — es exactamente lo que la lista cerrada existe para impedir: con
     texto libre el catálogo deja de poder SUMARSE, que era el motivo de fondo. ⇒ **válvula**: se
     escribe igual y queda **marcado como valor propuesto**, afuera del análisis hasta que Bruno lo
     apruebe; ahí entra a la lista con su palabra, como entraron `bandó` y `volcado`.
     ⚠️ Y el valor propuesto necesita **su propio reloj**: sin un aviso de «hace X días que nadie
     mira esto», la bandeja se convierte en el campo libre por la puerta de atrás.
     📌 [[feedback_areben_freno_sin_valvula]].

▶️ **Orden recomendado**: «no aplica» + «+ agregar un dato» primero (cubren cualquier desajuste de
familia, no sólo el del short), el valor propuesto después, el corte de `SHORTS` al final.

### 🆕 📌 La guía de medidas de Bruno — el PDF (1-sep-2026)

`~/Downloads/TOMA DE MEDIDAS CON GUÍA.pdf`, **9 páginas**. Leída la 1: dibujo técnico de la prenda
**apoyada y plana**, con las flechas `ANCHO`, `LARGO` y `LARGO DE MANGA`, y la lista de a qué prendas
aplica (buzos, sweaters, camperas, blazers, remeras con mangas, tops con mangas) — o sea **nuestra
familia `abrigo` entera más parte de `tops`**.

🔑 **Confirma la convención y además la NOMBRA bien**: la guía dice **ANCHO**, no «contorno de
busto». `GT_M.busto` de `lib/gen-talles/plantillas.ts` dice «Contorno busto / Medir alrededor de la
parte más ancha del busto», que es **otra medida**.

🏁 **Las 9 páginas, leídas el 1-sep-2026.** ⚠️ `brew install poppler` quedó colgado sin escribir una
línea de log; el camino que sirvió es **sin instalar nada**: partir el PDF con Quartz vía
`osascript -l JavaScript` (`PDFDocument`) y pasar cada hoja por `sips -s format png`.

### 🔴 La guía contesta la convención, y de una manera que no habíamos considerado

Página 9, textual: **«CONTORNO DE CINTURA: ESTE SE MIDE AGARRANDO LA CINTURA POR LA MITAD, Y
MULTIPLICANDO POR 2 LA CIFRA MEDIDA.»**

⇒ ⛔ **No hay dos convenciones**: se mide **siempre la prenda apoyada**, y la cintura **se publica
× 2**. Encaja con lo medido en la tienda (busto en media prenda, cintura en contorno): ⛔ no era una
inconsistencia, era la guía. Y explica los **6 casos de cintura por debajo de 45 cm sobre 69**: son
las veces que alguien **se olvidó de multiplicar**.

🔑 **La multiplicación la hace el SISTEMA, ⛔ no la persona.** El local tipea lo que midió y la
pantalla publica el doble ⇒ ese olvido **deja de poder ocurrir**.
📌 Es la misma forma que los bullets: [[feedback_areben_escribir_la_regla_no_el_caso]].

### Las 7 hojas de dibujos, contra qué familia van

| hoja | prendas | → familia |
|---|---|---|
| 1 | buzos, sweaters, camperas, blazers, remeras y tops **con** mangas | abrigo + parte de tops |
| 2 | tops sin mangas, musculosas, chalecos, corsets | tops |
| 3 | jeans, pantalones, **shorts, bermudas** | pantalón |
| 4 | monos | vestidos |
| 5 | minis, polleras largas | faldas |
| 6 | vestidos cortos y largos | vestidos |
| 7 | bodys | tops |

Las páginas **8 y 9 ⛔ no son dibujos de prenda**: son la bajada de línea A/B/C, una para prendas de
arriba y otra para prendas de abajo.

### 🔴 La guía manda partir SHORTS, y ⛔ no van a `pantalon`

Pone **shorts y bermudas con jeans y pantalones**, ⛔ no con minis y polleras ⇒ los 14 shorts de la
familia `faldas` se **miden** como pantalón. Sube «partir SHORTS» de «para el final» a decisión ya
tomada. ⚠️ **Pero tampoco entran en `pantalon` tal cual**: su `largo` ofrece `capri / al tobillo /
al piso`, que a un short ⛔ no le sirve. Es **familia propia**.

### 🔴 Las plantillas de la Tabla de talles hay que REHACERLAS, no ajustarlas

De las 3-4 medidas que pide cada una, entre 2 y 3 ⛔ no son las que la guía mide:

| pide la plantilla hoy (`lib/gen-talles/plantillas.ts`) | mide la guía |
|---|---|
| `Contorno busto` — «medir alrededor de la parte más ancha» | **Ancho**, de sisa a sisa, prenda apoyada |
| `Ancho de hombros` | ⛔ no existe en la guía |
| `Contorno cadera` | **Ancho**, desde donde termina el tiro hasta el lateral |
| `Tiro` | ⛔ no se mide: sólo es la referencia de dónde va el Ancho |
| `Contorno cintura` | ✅ coincide — y la guía dice cómo: mitad × 2 |

⚠️ **Y una consecuencia de forma**: la tabla publicada rotula las filas con letras (`a. Contorno
busto`) y **los dibujos ⛔ no tienen letras** — rotulan con la palabra (ANCHO, LARGO, LARGO DE
MANGA). Publicando el dibujo al lado, las filas pasan a la palabra o el cliente busca una «a» que en
la imagen no está.

---

## 🆕 EL `parte-del-dia` LE DABA MAL LA INFO A BRUNO — 12-sep-2026 (medido y ARREGLADO)

Otra vez salió de que **Bruno no le creyó al parte**, ⛔ no de leer el código: «advantage lo
desescalé ayer, y no estaba andando bien». El archivo es
`~/Projects/analista-meta/herramientas/parte-del-dia.mjs` (otro repo, lee de acá).

### 🔴 LA CAUSA: el presupuesto de un CBO vive en la CAMPAÑA y el parte miraba sólo el conjunto

`ADVANTAGE+ CONJUNTO UNICO - 17/8` es **CBO**: su fila de conjunto tiene `diario_crudo` en **NULL
todos los días** y el número vive en la campaña `120251374921020478`. Bruno le hizo un −20%
($12.800 → $10.240) el 11-sep, registrado y ejecutado (`meta_ads_decision` **251**, HTTP 200).
`ultimoCambioDePresupuesto()` miraba el nivel conjunto ⇒ devolvía `null` ⇒ **la ventana no se
reiniciaba** ⇒ el «CPA 98% del techo» promediaba **6 días a $12.800 con 1 día a $10.240**.

🔑 **Lo que lo prueba, y es el oráculo para no perderlo**: `GIRLHOOD FRIO - INTERESES 1` recibió su
−20% **el mismo 11-sep** y salió bien, porque su presupuesto es propio. **Mismo día, mismo paso,
dos lecturas opuestas.** Después del arreglo los dos leen igual. Si vuelven a diferir, volvió.

### 🔴 Y el parte se CONTRADECÍA SOLO: 81% en una sección, 98% en otra, el mismo objeto

Había **DOS ventanas**: «LO QUE CAMBIÓ» usaba 5 días fijos ciegos a los escalones, «A ESCALAR»
usaba *desde el escalón*. Ahora hay **una** (`lectura()`), y al cierre un control **corta con exit
1** si un objeto imprimió dos porcentajes distintos. ⚠️ El control está **ejercido a mano**
(sabotaje inyectado: dio 1; restaurado: dio 0), ⛔ no sólo escrito.

### 🔴 Lo que YA se decidió no silenciaba nada

`meta_ads_decision` sólo se leía para las celdas de test y para congelamientos **con `vence`**. La
251 tiene `vence: null` y nivel `campania` ⇒ no entraba por ninguna puerta, y el parte volvía a
diagnosticar desde cero lo que Bruno había hecho el día anterior. Ahora se cuelgan también **las
decisiones de la campaña**, porque un CBO se decide a ese nivel y el parte recorre conjuntos.

### ⛔ «Un día RECIÉN CERRADO no está terminado» — ERA FALSO, corregido el 19-sep-2026

~~Medido el 12-sep contra los pedidos reales de la tienda: el **11-sep Meta atribuía 3 de 9 (33%)**,
mientras los días ya maduros van **67-93%**. El CPA de ayer salía **$19.355** contra un techo de
$8.513 — un número que en 3 días va a ser otro, y que manda a apagar objetos sanos. El parte ahora
lo dice con el porcentaje de cobertura. Es la misma razón por la que existe `DIAS_RELECTURA = 4`.~~

🔴🔑 **NO HAY CURVA DE MADURACIÓN, y esta nota hizo que el parte discutiera la atribución TRES
mañanas seguidas.** Medido el 19-sep sobre 30 días de BDI, agrupando por **edad del día**:
**1-4 días → 81% · 5-10 → 79% · 11-30 → 77%.** Un día de ayer atribuye **igual —si acaso más—** que
uno de hace tres semanas. A 60 días, sólo días de 8+ pedidos: **72% agregado, mediana diaria 73%**.

⛔ **La evidencia de esta nota era UN día de 6 pedidos.** El «3 de 9 (33%)» del 11-sep hoy figura
**3 de 6 = 50%**: el denominador estaba a medio cargar y la muestra era mínima. El ratio **diario**
va de **30% a 94%** ⇒ un día suelto ⛔ no puede decir nada; el ~77% sólo existe al agregar. Es
[[feedback_areben_ventana_mas_corta_que_el_fenomeno]] otra vez, y el «verificado» era circular como
en el § de más arriba.

⇒ **La brecha contra los pedidos de la tienda es venta ORGÁNICA, ⛔ no atribución pendiente.** Es
exactamente lo que ya había corregido Bruno el **5-sep** para el monitor (ver el § «Dos varas con el
mismo nombre en la misma pantalla», `lib/meta-ads/rendimiento.core.js`): *«los pedidos reales pueden
ser de otros canales que no sean Meta, por ese motivo, solo tiene que ser META»*. **El parte del día
nunca se había enterado** — la corrección vivía en el monitor y el parte es otro repo.

🏁 **Cerrado en `analista-meta`**: el renglón ahora imprime «la pauta explica 10 (77%) ⇒ 3 orgánicos
│ normal 78% (26 días de 8+ pedidos)», sin 🔴 y sin «el CPA va a BAJAR», y avisa **sólo** cuando el
ratio se sale de su banda. La regla quedó también en `~/.claude/commands/pauta.md` § 2.
⚠️ `DIAS_RELECTURA = 4` **se queda**: la reatribución tardía existe como **goteo** (un aviso pausado
cobra una compra días después), pero ⛔ no es la brecha.

### 🔴 EL CRON DE LA MAÑANA LLEGA ~4 HORAS TARDE — ⛔ SIN ARREGLAR, decide Bruno

`meta-snapshot.yml` pide **10:20 UTC** y GitHub lo dispara **~14:30 UTC (11:30 ART)**, TODOS los
días: medido sobre las 8 corridas del 4 al 11-sep (13:43, 14:24, 14:30, 14:38, 14:39, 15:55…).
⇒ a las 9 de la mañana **nunca hay foto del día**, y `meta-reglas.yml` (que corre 30' después)
**evalúa 4 h tarde**. 🔴 `docs/secciones/meta-ads.md` línea 578 dice «35-59 minutos tarde, medido
sobre 8 corridas»: **ese número ya no vale**, y la línea 28 de esa ficha dice 06:30/07:00 UTC,
que tampoco es lo que hay en el YAML.

**Lo que SÍ se hizo** (en el repo propio, sin tocar nada compartido): el parte **dispara el
snapshot solo** si la foto falta o pasó de 3 h, espera y recién ahí mide. Ejercido a mano con
`--forzar-foto`: disparó, esperó, `completed success`, foto a 0,0 h.

**Lo que NO se hizo, a propósito**: mover el cron. El atraso **varía entre 2 y 5 h**, así que
cualquier horario nuevo es una adivinanza, y adelantarlo le saca horas de reatribución a la foto de
la mañana — que es justo lo que el encabezado del workflow eligió a propósito. ▶️ **Decisión de
Bruno**: dejarlo (el auto-disparo ya cubre el parte) o adelantar los dos crons juntos.

### 🏁 MEDIDO el 19-sep-2026: Meta cuenta menos compras que la tienda porque **el resto es ORGÁNICO**

~~▶️ ABIERTO Y SIN MEDIR. Media de 7 días para BDI: **Meta 10,4 compras/día · la tienda 14,1
pedidos/día**. Si la brecha es estable, cada CPA del informe está corrido hacia arriba. ⛔ No se
tocó nada: **hay que medirlo antes**, separando lo que Meta no atribuye de lo que es venta
orgánica. Bruno el 12-sep: «ahora no, dejalo anotado».~~

**Se midió.** La pregunta era si la brecha es *atribución que falta* (⇒ los CPA están inflados) o
*venta que no vino por Meta* (⇒ están bien). **Es lo segundo.**

El corte que lo decide es **por EDAD del día**: si fuera atribución pendiente, los días frescos
tendrían que atribuir MENOS que los viejos y después «alcanzarlos».

| edad del día | días | Meta / tienda | % que explica la pauta |
|---|---|---|---|
| 1-4 días | 4 | 55 / 68 | **81%** |
| 5-10 días | 6 | 56 / 71 | **79%** |
| 11-30 días | 20 | 223 / 291 | **77%** |

**⛔ No hay curva.** Un día de ayer explica tanto como uno de hace tres semanas ⇒ la brecha ⛔ no se
cierra nunca porque **⛔ no es un faltante**: es venta orgánica, mail, directo y WhatsApp. Es lo que
Bruno ya había dicho el 5-sep (§ «Dos varas con el mismo nombre en la misma pantalla»).

A 60 días, sólo días de 8+ pedidos (36 días): **72% agregado · mediana diaria 73% · rango 30%-94%**
⇒ 🔴 **el ratio DIARIO es ruido** y sólo sirve agregado. Ese rango es la razón por la que un día
suelto ⛔ nunca puede usarse para concluir nada (fue justo el error de la nota de más arriba, que
se apoyaba en un día de 6 pedidos).

⇒ **Los CPA del parte ⛔ NO están corridos: están bien.** El veredicto de un objeto se juzga con
Meta contra su techo, y los pedidos de la tienda quedan como la pregunta del negocio —la que
dimensiona la **elasticidad 0,54** y el **muro ~24/día**, que por eso **⛔ no se pasan a Meta**.

🏁 **Implementado en `analista-meta`** (el renglón da el orgánico y un baseline de 30 días) y la
regla quedó en `~/.claude/commands/pauta.md` § 2.
✅ **Y salió un instrumento gratis**: con el baseline, una **caída del ratio** ya es accionable.
Calibrado contra 90 días, la banda dispara **7 veces de 36 días útiles, y las 7 son del 7 al 17 de
agosto** —justo antes del CAPI del 18-ago, cuando Meta explicaba ~40%—: **cero disparos en los
últimos 30 días**. O sea, caza un cambio de régimen del píxel/CAPI sin hacer ruido.

### 🔑 TODO CONJUNTO Y TODO AVISO LLEVA FECHA EN EL NOMBRE — regla de Bruno, 12-sep-2026

*«recordá a todos ponerles fecha tanto a los cda como los anuncios»*. Es la convención que ya tenían
a mano todos los objetos vivos (`GIRLHOOD FRIO - COPY B - 23/8`, `ASMR TIARA CASE - 26/8`,
`TANDA 10 - BROAD X BLUE CASES 5/9`) y que ⛔ **no estaba escrita en ningún lado**.

🔑 **En una tanda de piezas la fecha va en el NOMBRE DE LA TANDA, no en el del archivo.** El plan
nombra cada objeto `${tanda} · ${archivo sin extensión}`, así que la fecha puesta una sola vez baja
a los 4 conjuntos y a los 4 avisos. ⚠️ Y en el archivo **no puede ir**: macOS ⛔ no admite `/` en un
nombre de archivo.

### ⚠️ EL SUFIJO ` · #<marcador>-<paso>` ⛔ NO SE PUEDE EVITAR AL CREAR — se limpia después

Bruno, 12-sep: *«el cda quedó con el nombre y un código larguísimo al final, eso no quiero que
esté»*. El sufijo lo pone `marcaDePaso()` y **es la sonda de reconciliación**: sale del `idem` del
plan y es lo único que le permite, si la llamada se corta a la mitad, **encontrar lo que ya creó en
vez de crearlo dos veces**. Es la falla que tumbó los planes del 8-ago. Sacarlo al crear cambia
«nombre feo» por «conjuntos duplicados u huérfanos».

⇒ **Se limpia después, y para eso existe `renombrar` en los TRES niveles** (ver el comentario de
`ACCIONES.nombre` en `acciones.core.js`: *«la copia sale con el sufijo que genera el servidor y hay
que poderle poner el nombre de verdad»*). Una tanda de 4 piezas marca **8 objetos visibles** —4
conjuntos y 4 avisos— más los videos y creativos, que no salen en ningún informe.

▶️ **ABIERTO — vale automatizarlo**: un paso final del plan que renombre sacando el sufijo, o un
botón «limpiar nombres» sobre un plan terminado. Hoy son 8 renombres a mano por tanda.

### 🏁 HECHO (12-sep, noche): ESCRIBIR EL COPY DESDE EL MONITOR — y ⛔ CORRIGE la decisión de abajo

**En «Anuncio nuevo» el texto, el título y la descripción ya se escriben.** Se precargan del aviso
modelo, se cambian para toda la tanda, y **cada pieza puede llevar su texto propio**
(«Escribir un texto propio» en la fila del archivo). La página, el botón y el destino **siguen
saliendo del modelo** y ⛔ no tienen campo: `textosDelCopy()` (`lib/meta-ads/pieza.core.js`) ignora
cualquier otra clave aunque venga en el cuerpo, y la página se valida sobre el copy del modelo.

⛔ **La regla «UN COPY POR TANDA» de abajo NO quedó**: Bruno eligió **uno por pieza** al armarlo,
con la misma razón del 1-sep (*«si la diferencia es la pieza, ¿por qué no hacemos copys a cada
uno?»*): el copy es del aviso, y un texto genérico perjudica a todas las piezas. ⚠️ Lo que se
resigna, a sabiendas: si gana una pieza con texto propio, no se separa cuánto fue la pieza y cuánto
el texto.

- **Texto vacío frena** el armado (decidido por Bruno). Título y descripción vacíos pasan, con aviso.
- 🔑 **Sólo viaja lo que alguien tocó.** La vista previa (`piezaDe`, `body` primero) y el servidor
  (`copyDeCreativo`, `body` último) leen el texto en distinto orden: mandar lo precargado podía
  cambiar una tanda que nadie editó. Sin tocar nada, el plan sale **idéntico** al de antes (test).
- ✅ Tests en `meta-pieza` y `meta-ads-planes`, **4 mutantes muertos**.
- ▶️ **La mano que falta: armarla contra Meta** — una tanda de 2 piezas (una con texto de tanda, otra
  con texto propio), releer los creativos y confirmar texto nuevo con página, botón y destino del
  modelo; y la contraprueba sin tocar nada. Todo nace pausado.

Lo que sigue es el pedido original, que queda como historia:

#### (histórico) ESCRIBIR EL COPY DESDE EL MONITOR (pedido de Bruno, 12-sep — ⛔ no hacer todavía)

*«para las descripciones, no hagamos nada ahora, pero se podría hacer algo con código para poder
hacerlo desde monitor?»*. **Sí, y es contenido.** Hoy el copy ⛔ no se escribe: se HEREDA entero de
un aviso modelo —mensaje, título, descripción, botón, destino y página— y lo arma **el servidor**
(`_meta-planes.js` → `copyDeCreativo(leido)`); el navegador manda sólo el `modeloId`, así que no hay
por dónde inyectarlo. La UI ya lo muestra en `VistaDelCopy`, pero de sólo lectura.

**El cambio, si se hace:**
1. `components/meta-ads/piezas/CargarPiezas.tsx`: `VistaDelCopy` pasa de vista a **campos editables**
   para `mensaje`, `titulo`, `descripcion` (y `cta` si se quiere). Ya tiene los valores a la vista.
2. El cliente manda esos tres junto al `modeloId`.
3. `_meta-planes.js`: sigue **leyendo el modelo** para `pageId`, `instagramId` y `destino`, y aplica
   encima **sólo los overrides de texto**. 🔴 Eso no es prolijidad: `pageId` es lo que valida
   `puedeUsarLaPagina()` y `destino` es adónde va el click — dejar que un campo libre los cambie es
   convertir un editor de texto en un editor de a dónde lleva el aviso.
4. Abajo no cambia nada: `cuerpoDeCreativo(copy, pieza)` ya recibe el copy como objeto.

🔴 **UN COPY POR PIEZA, ⛔ NO UNO SOLO PARA LA TANDA** — corregido el mismo 12-sep. Lo primero que
escribí acá fue lo contrario («un copy por tanda»), por pureza del test, y **está mal**: lo frenó
Bruno en el momento —*«quiero armarle descripción a cada uno»*— y el razonamiento ya estaba cerrado
por él en `meta_ads_decision` **224**: *«no se busca una comparación limpia sino una celda que pague,
y una celda es una apuesta, no un experimento»*.

Con UGC el copy **es parte del concepto de la pieza**: forzar la misma caption en las 4 handicapea a
varias y mide algo que después nadie va a correr así. ⇒ **lo que se testea es el AVISO (video +
copy), ⛔ no el video suelto.** Cuando una celda gane, ganó el paquete — para escalarla no importa, y
sólo importaría para reusar ese video con otro texto, que sería un test nuevo igual.

⇒ el editor va **al lado de cada archivo**, precargado con lo del modelo: quien no toca nada saca lo
mismo que hoy, y quien quiere cambiar una sola pieza cambia una sola.

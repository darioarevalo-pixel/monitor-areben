# A quién le debemos / Cobranza — ficha de sección

Sección `acreedores`. Aparece **dos veces en el menú**: en Dirección como *«A quién le debemos»* y
en Clientes como *«Cobranza»* — es la misma pantalla, y la repetición es a propósito (la usa el que
paga y el que cobra).

Resuelve un arreglo que antes se hacía hablando y no quedaba en ningún lado: a un cliente mayorista
que nos debe plata se le pide que **transfiera directo** a la cuenta de un acreedor nuestro (el
contador, el abogado) o a una **cuenta nuestra para algo puntual** (la cuota del crédito). Con una
transferencia se cancelan las dos deudas. Lo que faltaba registrar es el rato del medio: quién
prometió, cuánto, a qué cuenta, y si ya pasó.


> 🔴 **31-oct-2026 · `components/panel/Pagos.tsx` tiene un TERCER segmento ESCONDIDO, «Cuentas»** (la cuenta corriente de
> BDI en el ERP): aparece sólo con `PANEL_CUENTA_CORRIENTE` prendido para quien mira, y se abre a todos el día que BDI pasa
> al ERP. ⛔ se saca al tocar el control de segmentos: ver `docs/secciones/crm.md` § Lo ESCONDIDO del panel.

## Dónde vive

- Pantalla: `components/acreedores/` — `Acreedores.tsx` (los del dashboard) ·
  `CuentasManuales.tsx` (las de acá) · `Compromisos.tsx` (el circuito, común a las dos) ·
  `CuentaLinea.tsx` (el alias con copiar) · tres hooks (`useAcreedores`, `useCompromisos`,
  `useCuentas`), **uno por fuente y a propósito**.
- **También vive en el panel de WhatsApp**: `components/panel/Pagos.tsx` (la pestaña) y
  `NuevoCompromiso.tsx` (el formulario con el cliente adelante). ⛔ Es donde de verdad se usa.
- Reglas: `lib/compromisos/` (`core.ts`, `plata.core.js`, `destino.ts`, `cliente.ts`) ·
  `lib/cuentas/` (`core.core.js`, `base.js`, `cliente.ts`) · `lib/acreedores/puente.core.js`.
- Handlers, todos por `api/datos.js`: `_acreedores.js` (lee el dashboard) · `_compromisos.js`
  (anota y confirma) · `_cuentas.js` (las cuentas manuales).
- Tablas, en la base de **BDI**: `compromisos_pago`, `cuentas_manuales`,
  `cuentas_manuales_objetivos` (`sql/migrate-compromisos-pago.sql`,
  `migrate-compromisos-telefono.sql`, `migrate-cuentas-manuales.sql`).
- Tests: `compromisos-handler` · `compromisos-core` · `compromisos-plata` · `cuentas-core` ·
  `acreedores-handler` · `panel-pagos-pantalla`.

## ⛔ Lo que comparte con otras secciones

- **El otro repo.** `areben-dashboard` expone dos puertas: `GET /api/puente/acreedores` (el saldo,
  calculado allá) y `POST /api/puente/pagos` (escribe el pago en el ledger). La llave es
  `PUENTE_SECRET` / `DASHBOARD_PUENTE_SECRET`, el mismo valor en los dos lados.
- **El panel de WhatsApp** (`docs/secciones/crm.md`): la pestaña Pagos monta este circuito entero.

## Reglas que el código no dice

- 🔴 **Hay DOS clases de destino y sólo una toca el dashboard.** Un *acreedor* sale del dashboard
  (son sus gastos con proveedor asignado) y confirmar **escribe un pago real en su ledger**. Una
  *cuenta manual* se abre acá y confirmar **no sale del Monitor**. Lo que las unifica es
  `lib/compromisos/destino.ts`: la diferencia se traduce una vez, en la frontera.
- 🔑 **Por qué existen las cuentas manuales** (Bruno, 21-sep-2026, con la cuota del crédito
  encima): la cuota de un préstamo no es un gasto con proveedor, así que no aparece nunca en la
  lista de acreedores; y aunque apareciera, el pago confirmado no sabría imputarse contra la cuota.
  Se planteó conectarlo y lo frenó: *«prefiero que no tenga vinculación con el dashboard… sino
  vincularla con una cuota de un crédito lo haría larguísimo»*. ⛔ El precio, aceptado y dicho: **el
  pago de la cuota se sigue cargando en el dashboard a mano**. Esto registra quién puso qué.
- 🔑 **Una cuenta manual se prende con un monto y se apaga sola al llegar a él.** ⛔ No es un ciclo
  mensual — se diseñó con meses (cerrar septiembre, abrir octubre, arrastrar lo que faltó) y Bruno
  lo corrigió: *«capaz que este mes se paga por transferencia y el mes que viene no»*. Una cuenta
  que se renovara sola pediría plata para algo que ya nadie está juntando. Dormida es el estado
  **normal**, y por eso desaparece de las listas de "a quién pedirle" en vez de figurar en cero.
- 🔑 **Los dos números que no son el mismo.** *Falta juntar* (o *se le debe*) es la deuda; *se le
  puede pedir* descuenta lo ya comprometido y sin entrar. El segundo es el que decide: pedir contra
  el primero compromete dos veces la misma plata. Es `sePuedeComprometer` y vive en `.js` porque
  **el servidor la aplica de nuevo** antes de guardar (desde el 7-sep-2026).
- 🔴 **El único candado real del circuito es un índice**: `idx_objetivo_abierto_por_cuenta` (una
  sola vuelta abierta por cuenta). El control de "no pedir de más" ⛔ **no** lo es: dos `crear`
  simultáneos pasan los dos, porque el techo de un acreedor vive en otra base y un CHECK no lo ve.
- ⚠️ **El dashboard no sabe que hay plata comprometida.** Si alguien paga ese gasto desde allá, se
  enteran al confirmar, con la plata ya movida (queda saldo a favor, no se pierde). Por eso la
  pantalla muestra siempre *saldo del dashboard − lo comprometido acá*.
- 🏁 **"A nombre de quién vino la transferencia" SE SACÓ (21-sep-2026), y lo sacó el mismo que lo
  había pedido el 3-sep.** Medido antes de tocar nada: **0 de 9 confirmaciones** lo llenaron en 18
  días de uso real (12 compromisos; 0 cobros parciales, de paso). El motivo de Darío, que es el que
  vale porque es el que confirma: *«no me interesa quién la manda, sino qué cliente mandó, porque
  luego puedo conocer bien el comprobante cuando entro al chat; y si completo quién envió
  efectivamente, se me hace un quilombo de carga»*. El nombre del extracto no contesta nada que el
  chat no conteste mejor.
  ⚠️ **La columna `titular_real` sigue en la base, vacía**: 0 filas, nada que migrar, y volver
  atrás es dibujarla de nuevo. ⛔ El handler **ya no la acepta del cuerpo** —ni al crear ni al
  confirmar— y `confirmarCompromiso` **no tiene el parámetro**: si algún día vuelve, tiene que
  volver por los dos formularios a la vez y no por uno solo, que es la forma que ya fabricó los dos
  bugs de plata. Al ledger viaja `titular: null` y la nota queda *«Transferencia de <el cliente>»*.
- 🔑 **Lo que SÍ sigue siendo dos datos: el id del cliente y su nombre.** Los dos viajan al ledger,
  porque el dashboard no resuelve ids de Gestión Nube: sin el nombre al lado, cuando el acreedor
  dice que no le llegó, de quién era la deuda no se puede leer.
- 🔑 **La llave del cliente que todavía no está en Gestión Nube es el TELÉFONO**, no el nombre. Con
  eso el panel ofrece reengancharlo solo cuando aparece en el ERP (acción `vincular`). ⛔ Un
  compromiso ya confirmado no se vincula: su pagador ya viajó al dashboard.
- ⚠️ **Entrar de menos abre un compromiso nuevo por el resto** (`abrirElResto`, la misma función
  para los dos caminos). En una cuenta manual, ⛔ si la vuelta ya se completó no se abre: no habría
  contra qué anotarlo.
- ⚠️ **Entrar de más en una cuenta manual se acepta y se avisa.** La plata ya se movió; rebotar no
  la devuelve. No hay saldo a favor en el modelo, así que lo único honesto es decir cuánto sobra.
- ⚠️ **Permisos**: ver la sección alcanza para leer; `acreedores.prometer` para anotar y para
  administrar las cuentas manuales; `acreedores.confirmar` para mover plata. ⛔ No se creó una key
  nueva para las cuentas manuales a propósito: una key nace apagada para todos y hay que tildarla
  usuario por usuario.

## Lo que ya se rompió acá

- 🔴 **El monto ×100** (7-sep-2026, `e944ccd`): el casillero se llenaba con `String(monto)` y se
  leía con el convenio de miles. Nunca llegó a producción. ⛔ **Hacia un input de plata va
  `paraEditar(n)`, nunca `String(n)`** — el porqué entero está en `lib/compromisos/plata.core.js`.
- 🔴 **La fecha proponía MAÑANA** después de las 21 (UTC en vez de local), y el cierre de mes imputa
  por esa fecha. ⛔ El día de hoy se pide con `hoyISO()`.
- 🔑 **Los dos bugs de plata salieron de lo mismo: dos formularios de confirmar que hacen lo mismo,
  y uno arreglado y el otro no.** Siguen siendo dos (el de la sección y el del panel).
- **El rename `prometer` → `comprometer`** (4-sep-2026) se llevó puesta la key del permiso: no
  rompió nada visible, sólo que todos los que lo tenían tildado lo perdieron.
- **Un 200 sin JSON dejaba el compromiso trabado para siempre** (chocaba contra el CHECK y el
  reintento fallaba igual). Por eso `confirmar` corta con 502 si la respuesta no se entiende.

## Pendiente

- ▶️ **Un solo formulario de confirmar** para el panel y la sección. Es la máquina que fabricó los
  dos bugs de plata. ⚠️ **Siguen siendo dos, pero el 21-sep quedaron más cerca**: sacar "a nombre
  de quién vino" los dejó pidiendo exactamente lo mismo —monto y día— y el parámetro ya no existe
  en `confirmarCompromiso`, así que no se pueden volver a separar por ahí.
- ▶️ **El grafo de estados en un solo lugar**: hoy en tres copias (`core.ts`, el handler, el CHECK
  del SQL), y la que tiene tests es la que no usa nadie (`puedeIr`/`porQueNo`).
- ⚠️ El `GET` de compromisos corta en **500 filas sin filtrar por estado**: los abiertos más viejos
  desaparecen solos (es el corte de 1.000 filas de siempre). 📊 Medido el 21-sep-2026: **12
  compromisos en 18 días**, o sea que el corte está a años de distancia — ⛔ no es motivo para
  frenar nada hoy. Lo que lo va a volver urgente es querer el historial completo de un cliente
  (ver el bloque del 21-sep, a la tarde).
- ▶️ **El panel no puede cargar la fecha comprometida, y es el candidato más claro.** 📊 Medido el
  22-sep-2026: **15 compromisos, 0 con fecha**, y **14 de los 15 se anotaron desde el panel** — el
  único formulario que sí la tiene es el de la sección, que nadie usa para anotar. ⛔ Con eso queda
  apagada maquinaria que YA está escrita y andando: la chapa roja de *«vencida hace N días»*, el
  orden por urgencia (`porUrgencia`) y la línea de *«para dentro de N días»*. ⚠️ No es una feature
  nueva: es un casillero que falta. El gesto que corresponde es el de los **plazos de la solapa
  Cliente** (mañana · 3 · 7 · 15 · 30 + calendario), que es la pregunta real de la charla —
  *«¿para cuándo me lo transferís?»*.
  Y `cliente_store` queda siempre en `'bdi'`.
- 🔴 **En el otro repo**: `POST /api/puente/pagos` **acepta cualquier monto sin compararlo con la
  deuda**. Es la red que hubiera atajado el ×100 antes del ledger.

## ✅ 21-sep-2026 — pasada de diseño de la pestaña Pagos

Sólo **cómo se ve y cómo se lee**: ni una regla de negocio cambió. Lo que hay que saber:

- 🔑 **La pestaña tiene UN margen lateral** (`MARGEN`, en `Pagos.tsx`). Había tres —tarjetas a 20 px,
  títulos a 12, avisos a 18— y en una columna de 350 px eso es lo que más se notaba. ⛔ Lo que se
  agregue acá arranca en esa línea, no en una propia.
- 🔑 **Filas a todo el ancho, como la solapa "Hoy"**, en vez de tarjetas flotantes. Las dos listas de
  trabajo del mismo panel se dibujaban con convenciones opuestas, y el borde lateral se comía el
  12 % del ancho para no separar de nada.
- 🔑 **La franja de color de la izquierda es la única diferencia visible entre las dos listas**:
  índigo = "te toca a vos" (mirar el banco), gris = "le toca al cliente". Antes las separaba sólo un
  título de 12 px, y separarlas es el sentido de la pestaña.
- 🔑 **El selector de vista está arriba y es `sticky`**, y es un control partido y no dos chips: se
  veía igual que los filtros de "Hoy" (🔥 🟡 ⚪ 🧊), que filtran en vez de cambiar de pantalla.
  ⛔ El nombre "A quién le debemos" **se queda** aunque con el chat adelante la pregunta sea "¿a
  dónde le digo que transfiera?": lo bautizó el menú de Dirección y VOCABULARIO §3 no deja que la
  pantalla lo llame de otra manera. ⚠️ Comparte el `top: 0` con el cartel de aviso del panel, que
  tiene más z-index y le pasa por encima los segundos que dura.
- **El total va ANTES del formulario**. Estaba en el medio, después del bloque de anotar. El
  formulario sigue siendo lo primero que se puede tocar.
- **Toda la plata pasa por `Monto`**, con `tabular-nums` y tres tamaños (`total` una sola vez por
  pantalla). Sin cifras de ancho fijo, en una lista de seis las comas caen en lugares distintos.
- **Los casilleros son los del kit** (`mo-input`), no bordes pintados a mano: foco, hover y alto
  salen de un solo lugar. Los avisos son `Notice` y los vacíos `EmptyState`, por lo mismo.
- 🔑 **`components/panel/DatosDeCuenta.tsx` es nuevo, y es el alias + banco + titular + CBU + los dos
  botones de copiar** que estaban escritos **tres veces** (las dos listas de `VistaAcreedores` y el
  formulario). Igual que `TarjetaDestino`, que era la misma tarjeta dos veces. Es la misma máquina
  que fabricó los dos bugs de plata.
- **El techo sólo se dice cuando no es el número grande**: sin nada comprometido, "faltan juntar
  $380.000" abajo de "$380.000 se le puede pedir" es la misma cifra dos veces.
- ⚠️ **Los `aria-label` de los dos íconos ahora nombran la fila** (`Ya entró lo de «Fulana»`),
  VOCABULARIO §3.3: diez "Ya entró" apilados son diez botones idénticos para quien no ve la
  pantalla. El `title` sigue llevando la frase sola. Los dos tests que lo fijaban se actualizaron.

## ✅ 21-sep-2026 (tarde) — las cerradas sirven para volver al chat

Salió de una pregunta de Darío mirando la pestaña: *«¿no estaría bueno filtrar en las cerradas, para
tener el dato de quién transfirió a qué compromiso?»*.

- 🔑 **El nombre del cliente manda la fila y SE TOCA**: abre su chat, igual que en las listas de
  arriba. Era texto muerto — veías el nombre y tenías que ir a buscar la conversación a mano. Y es
  todo lo que hace falta, porque **el comprobante vive en el chat**: lo que la fila tiene que dar es
  a quién abrirle y qué buscar adentro.
- **El día en que entró** (`confirmado_en`, con `elDia`) y **de cuánto era** cuando entró de menos.
  Son las dos cosas que distinguen un comprobante de otro en la misma conversación.
  ⚠️ La fecha se parte a mano: un `YYYY-MM-DD` pasado a `Date` se lee como UTC y en Argentina
  muestra el día anterior. Es el mismo defecto que este circuito ya pagó dos veces.
- **Un botón de "sólo las de este cliente"**, cuando hay chat abierto. ⚠️ Cruza por **las dos
  llaves**: el id de Gestión Nube, o el teléfono cuando el compromiso se anotó antes de que el
  cliente existiera. Con una sola, al mayorista nuevo no lo encuentra nunca.
- ⚠️ **Filtra lo que llegó, no todo lo que existe, y la pantalla lo dice.** El `GET` trae las
  últimas 500 con abiertas y cerradas en la misma bolsa. 📊 Al ritmo real —12 compromisos en 18
  días— eso está a años, así que ⛔ no es motivo para frenar nada; pero el día que se quiera el
  historial completo de un cliente, lo que hay que hacer es pedir las cerradas **por su propia
  consulta**, y de paso se destraba que las abiertas viejas se caigan del corte.

▶️ **Lo que quedó afuera**: `Chapa` y `Bloque` siguen duplicados entre `Pagos.tsx`,
`PanelWhatsApp.tsx` y `AgendaDelDia.tsx` — se emparejaron las medidas (11 px / 600), pero juntarlos
de verdad es mudarlos a un archivo común y eso toca las tres solapas.

## ✅ 25-sep-2026 — una fila por destino, no una tarjeta

Lo pidió Bruno antes de cargar ~30 cuentas manuales: *«la veo demasiado plana, si tengo que cargar
30 cuentas me queda enorme todo»*. Cada destino era una tarjeta de ~230 px con todo a la vista
aunque estuviera vacío. Sólo cambió cómo se ve: ni una regla ni una llamada al servidor.

- 🔑 **`FilaDestino.tsx` es la fila de las dos mitades** (acreedores y cuentas manuales): nombre,
  el número, **el alias con copiar** y cómo vienen los compromisos. Todo lo demás —CBU, el circuito,
  lo anterior, editar/archivar— va en el detalle, **uno abierto por vez**.
- 🔑 **Las cuentas se usan una vez por mes** (Bruno), así que casi todas están quietas: van
  **plegadas abajo**, y el **«Empezar a juntar» está en la fila misma** — es el gesto de todos los
  meses. ⚠️ Por eso su `Modal` vive FUERA de la fila: se abre con la fila cerrada.
- Los acreedores **al día** también van plegados; los que tienen saldo, de mayor a menor. El cheque
  en la calle se avisa ya en la fila (*«pedir como mucho…»*), no sólo adentro.
- El buscador aparece desde 8 cuentas y **despliega las quietas que coinciden**.
- ⛔ **La fila es una grilla de columnas fijas** (`.mo-fila-plegable` en `kit.css`), no flex: con
  flex, el botón de una fila corría las columnas de esa fila y la lista quedaba desalineada. En el
  teléfono (< 900 px) el nombre pasa a su propio renglón.

## ✅ 25-sep-2026 — palabras definidas y tres estados (Darío)

Darío, leyendo la pantalla nueva: *«muchos términos son mucho texto y poco palabras definidas»*.
Cada estado era una frase; ahora es un nombre, **igual en la sección y en el panel**:

- Compromiso: **Pedido → Acreditado**, o **Cancelado**. Botones **Confirmar** / **Cancelar** /
  **Nuevo compromiso**.
- 🔑 **"Dice que transfirió" (`transferido`) salió de la pantalla.** Darío: el riesgo de que un aviso
  sea falso es bajísimo y no justifica un paso. Del panel ya había salido el 4-sep, así que la
  lista "Falta confirmar" estaba siempre vacía: `colaDeCobranza` ahora devuelve **una sola lista,
  `pedidos`**. ⚠️ El estado sigue en la base, en el CHECK y en el grafo del handler — **no se migró
  nada**; un `transferido` viejo se muestra como Pedido y se confirma igual.
- Cuentas manuales = **Cuentas a pagar** (nombre de Darío). Estados **Activa** / **En pausa** /
  Archivada; botones **Activar**, **Editar monto**, **Marcar pagada**, **Pausar**. Historial:
  **Pagada** / **Pausada**.
- Acreedores: **Con saldo** / **Al día**; «Saldo $X» y «disponible $X» cuando hay cheque en la calle.
- ⛔ **Sólo cambió el texto visible** (y los errores del servidor que se ven en pantalla). Las keys
  de permisos (`acreedores.prometer`, `.confirmar`), los valores del CHECK y las columnas quedaron
  igual: es la lección del rename `prometer` → `comprometer` del 4-sep.

## ✅ 28-sep-2026 — adelantos de sueldo: el empleado como TERCER destino

Pedido por Darío: a Candela Luis se le mandaban transferencias de mayoristas a cuenta del sueldo
de septiembre (que se liquida el 1 de octubre) y no quedaba **ni cuánto, ni qué día, ni qué cliente**.

- 🔑 **`origen = 'empleado'`** en `compromisos_pago`, con `mes_sueldo` (AAAA-MM) y
  `fecha_acreditado` (`sql/migrate-adelantos-empleados.sql`, base de BDI). `acreedor_id` = el id del
  empleado en el dashboard. Mismo circuito: Pedido → Acreditado / Cancelado.
- ⛔ **Sin techo**: el sueldo no está liquidado, no hay contra qué controlar. Se controla que el
  empleado esté ACTIVO en el dashboard; nombre y CBU se congelan desde allá.
- 🔴 **Confirmar NO escribe en el dashboard.** Decisión de Darío: *"liquidamos el 1, y si pasamos pagos
  antes se haría un quilombo de pagos"*. Sólo le avisa (`POST /api/puente/adelantos`) por si la nómina
  de ese mes ya existía.
- 🔑 **La dirección es al revés que la de los acreedores**: al LIQUIDAR, el dashboard le pregunta al
  Monitor (`?recurso=adelantos-puente`, sin sesión, con el sobre `x-puente-auth`) y cuelga los
  adelantos como **pagos parciales de NOMINA** con la fecha real (`areben-dashboard/lib/adelantos.ts`).
  Lo hacen las cuatro entradas: liquidar de a uno, la masiva, editar y borrar.
- 🔑 **Lo aplicado NO se guarda acá**: se cuenta allá, de `pagos.adelanto_id` (mig 090 del dashboard).
  Por eso: borrar la liquidación devuelve el adelanto a pendiente solo; **lo adelantado de más pasa al
  mes siguiente** (también al editar un sueldo para abajo); un mes cerrado bloquea y avisa.
- **Un adelanto confirmado se puede cancelar** mientras no haya entrado en un sueldo (pide
  `acreedores.confirmar` y le pregunta al dashboard; si no contesta, no se cancela).
- 🔑 **El mes de sueldo NO se pregunta** (Darío, 28-sep, el mismo día): sale de la **fecha real de la
  transferencia** al confirmar (`mes_sueldo = fecha.slice(0,7)`). Al crear se anota el mes de hoy en
  Argentina sólo porque la columna no puede ir vacía. Precio aceptado: adelantar el sueldo del mes
  que viene cae en el actual (lo que sobre pasa solo al siguiente).
- Pantalla: el panel ofrece los empleados abajo de las cuentas (*«O un adelanto de sueldo»*), con su
  alias para copiar; **«A quién le debemos» arranca con la ficha por empleado**
  (`components/panel/AdelantosEmpleados.tsx`). ⏭️ La sección (`components/acreedores/`) todavía no
  la muestra.
- ⚠️ Los 11 empleados tienen el CBU **vacío**: hasta que se cargue en RR.HH. → Empleados, el panel
  avisa que no hay datos que pasar.
- Tests: `tests/adelantos.test.ts` + el bloque final de `compromisos-handler`; en el dashboard
  `__tests__/calc-adelantos.test.ts`.

## Cómo se prueba

```bash
npx vitest run tests/compromisos-handler.test.ts tests/cuentas-core.test.ts --reporter=dot
```

A mano, y esto es lo que no se ve en los tests:

- **Los previews de Vercel no sirven para probar esto**: Chrome está logueado como Bruno, que no
  tiene acceso al proyecto, y el login con Google no vuelve a un preview. Se entra con usuario y
  contraseña, o se prueba en producción cuando la prueba no mueve plata: **anotar y cancelar no le
  hablan al dashboard**, confirmar sí (salvo en una cuenta manual, que nunca).
- **La migración de las cuentas manuales se corre a mano** en el SQL Editor de Supabase, en la base
  de **BDI** (`srqzzffmiiescffabtlc`) — ⛔ la del Monitor, **no** la del dashboard.
- Para ver el circuito entero sin tocar el ledger: crear una cuenta manual, cargarle un monto
  chico, anotar dos compromisos y confirmarlos. Al llegar al monto la cuenta tiene que quedar
  dormida sola.

## ✅ 30-nov-2026 — confirmar también le baja la deuda al CLIENTE en el ERP

Pedido por Darío: el cliente le transfiere al tercero (adelanto de Candela, acreedor, cuenta manual) y se confirmaba acá, pero
en el ERP el cliente seguía debiendo hasta cargar el pago otra vez a mano (caso Tomás Scozzina, 30-nov).

- 🔑 Los DOS formularios de confirmar (panel y sección) llaman a `cobrarCompromisoEnErp` (`lib/compromisos/al-erp.ts`)
  DESPUÉS de `confirmarCompromiso`: cobra a la cuenta del cliente con «Transferencia Mayorista», **sin cuenta real** (la
  plata ⛔ entró a una cuenta nuestra) y con **la clave = id del compromiso** ⇒ reintentar ⛔ cobra dos veces.
- Si el ERP falla o no encuentra al cliente, el compromiso queda confirmado igual y el aviso dice «Falta cargar el pago del
  cliente con «$ Cargar pago»». ⛔ Se tira error: la plata ya se movió.
- ⚠️ Los confirmados ANTES del 30-nov no se cargan solos.
- 29-dic (Darío): en ERP › Cobros esos pagos se LEEN «Cuentas de terceros» (`esDeTerceros`, `lib/erp/cobros.core.js`). Es sólo el
  nombre: ⛔ hay cuenta nueva ni saldo, y la facturación sigue yendo por «Transferencia Mayorista» (no facturable).

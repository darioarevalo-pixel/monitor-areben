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

## Pendiente

- El mail de las 16 h y la 1ª tanda de la otra sesión (Oculto con stock, Stock distinto, Publicado sin stock):
  `~/Documents/alertas-monitor/mensaje-sesion-alertas-2.md`. Entran como tipos nuevos de esta misma tabla.
- ✅ 1-dic: «Enviar a contar · BDI/Zattia (n)» arriba de las abiertas: arma un conteo enviado con esos productos (ver
  `docs/secciones/conteo-deposito.md`, «Conteos enviados»). Si al contar no hay diferencia, ⛔ hay ajuste: se cierra a mano.

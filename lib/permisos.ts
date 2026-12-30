/**
 * Permisos — la cara tipada.
 *
 * ⚠️ **La lógica no vive acá: vive en `lib/permisos.core.js`**, en JS plano, porque los handlers de
 * `api/*.js` no pueden importar TypeScript y necesitan exactamente estos mismos chequeos. Antes
 * cada handler se copiaba el pedazo que precisaba y las copias se despegaron — el bug que dejó a
 * todo el mundo sin ver el padrón de Canjes salió de ahí. El detalle está en el docblock del core.
 *
 * Este archivo aporta los **tipos** y las funciones que sólo usa la app (`FUNCIONES`, `userRole`,
 * `marcaInicial`). La API pública no cambió: los ~32 archivos que importan de acá siguen igual.
 */

import type { Marca } from './nav.datos'
import {
  ACCESO_POR_FUNCION as ACCESO_POR_FUNCION_JS,
  DETALLE_DE as DETALLE_DE_JS,
  esAdmin as esAdminJs,
  veVentasHistoricas as veVentasHistoricasJs,
  estaExcluido as estaExcluidoJs,
  KEYS_PARA_TODOS as KEYS_PARA_TODOS_JS,
  marcaDePermisos as marcaDePermisosJs,
  marcaExcluir as marcaExcluirJs,
  marcasConAcceso as marcasConAccesoJs,
  puedeContar as puedeContarJs,
  SECCIONES_CONTEO as SECCIONES_CONTEO_JS,
  SECCIONES_POSTVENTA as SECCIONES_POSTVENTA_JS,
  puedeSub as puedeSubJs,
  puedeVer as puedeVerJs,
  puedeVerAlguna as puedeVerAlgunaJs,
  puedeVerPropio as puedeVerPropioJs,
  SECCIONES_ANALISIS_VENTAS as SECCIONES_ANALISIS_VENTAS_JS,
  seccionesDeFuncion as seccionesDeFuncionJs,
  SECCION_AREA as SECCION_AREA_JS,
  tieneFuncion as tieneFuncionJs,
  soloParaPreparar as soloParaPrepararJs,
  pideDelLocal as pideDelLocalJs,
} from './permisos.core.js'
export { APROBACIONES_ERP, ERP_PERMISOS, ERP_ROLES, PERMISOS_EDITABLES, perfilVistoComo, permisoErpDe, permisosErp, puedeErp } from './permisos.core.js'

/**
 * Función del usuario dentro del sistema (rol de flujo de trabajo, distinto de los
 * permisos granulares y de `admin`). Gobierna qué parte de una Solicitud ve cada uno
 * (p.ej. Local ve lo de retirar en local; Depósito lo de preparar). Un usuario puede
 * tener VARIAS. `administracion` es un rol de oficina/coordinación, NO es la gerencia
 * (esa es `direccion`).
 */
export type Funcion = 'direccion' | 'marketing' | 'local' | 'deposito' | 'administracion' | 'mayorista' | 'consulta'

/** Catálogo de funciones con su rótulo y ayuda (fuente única para la UI de usuarios). */
export const FUNCIONES: { key: Funcion; label: string; info: string }[] = [
  { key: 'direccion', label: 'Dirección', info: 'Gerencia: ve todo. Su Inicio NO arranca con las solicitudes de fotos para armar.' },
  { key: 'marketing', label: 'Marketing', info: 'Crea las solicitudes y ve la solicitud COMPLETA (todos los productos y su estado).' },
  { key: 'local', label: 'Local', info: 'Ve solo lo que tiene que RETIRAR en local (ítems de origen local).' },
  { key: 'deposito', label: 'Depósito', info: 'PREPARA los productos de depósito (ítems de origen depósito).' },
  { key: 'administracion', label: 'Administración', info: 'Rol de oficina/coordinación. Distinto de Dirección.' },
  { key: 'mayorista', label: 'Mayorista', info: 'Areben Gestión: ventas mayoristas, sus clientes y su cuenta corriente.' },
  { key: 'consulta', label: 'Consulta', info: 'Areben Gestión: ve todo, no toca nada y no ve costos.' },
]

/** Qué ve cada función, por ÁREA del menú. Ver el core para el porqué. */
export const ACCESO_POR_FUNCION: Record<Funcion, { areas: string[]; keys?: string[] }> =
  ACCESO_POR_FUNCION_JS

/** A qué área pertenece cada sección. Espejo de `PermCat.area`, amarrado por test. */
export const SECCION_AREA: Record<string, string> = SECCION_AREA_JS

/**
 * Las secciones que son el DETALLE de otra: quien entra a la madre, entra al detalle. Es lo que
 * separa `puedeVer` de `puedeVerPropio`, y por eso los tests la recorren en vez de copiarla.
 */
export const DETALLE_DE: Record<string, string> = DETALLE_DE_JS

/**
 * Las secciones que ve todo el equipo sin permiso. **Es la puerta abierta de verdad** — no
 * `KEYS_SIN_PERMISO` de `lib/nav.ts`, que sólo dice qué rutas existen. El porqué, en el core.
 */
export const KEYS_PARA_TODOS: Set<string> = KEYS_PARA_TODOS_JS

/** Perfil tal como lo devuelve el KV (bdi-catalogo/api/usuarios). */
export type Perfil = {
  name: string
  admin: boolean
  /** Si tiene cuenta fija, no puede cambiar de marca. */
  cuenta: Marca | null
  acceso: Partial<Record<Marca, Record<string, boolean>>>
  /** Funciones/roles de flujo de trabajo (opcional; ausente = sin función asignada). */
  funcion?: Funcion[]
  /**
   * Mail de Workspace, la clave que une esta persona con su cuenta en producción y en el
   * dashboard. Null en las cuentas que son un puesto y no una persona (Depósito, Local,
   * bdilocal): esas no pueden tener casilla y entran con contraseña.
   */
  email?: string | null
  /**
   * Cómo le decimos, para que el Monitor la reciba por su nombre. Opcional a propósito: sin
   * apodo se cae al `name`, que es el usuario de login (`bdilocal`, `deposito`) y por eso no
   * alcanza solo. Se lee SIEMPRE por `comoLeLlamamos()` (`lib/inicio/core.ts`), nunca a mano.
   */
  apodo?: string | null
  /** Cumpleaños como `MM-DD`, sin año: para saludar, no para saber la edad. */
  cumple?: string | null
  /**
   * ¿Hace horas extras? Es el interruptor, y no hay otro: decide a quién le llega la rutina
   * mensual «Cargar las horas extras» (destino `{tipo:'horas-extras'}`, ver
   * `lib/novedades/destino.core.js`) y quién ve el acceso al formulario de carga.
   *
   * 🔑 **Antes esto era una lista de tres nombres escrita a mano adentro de la rutina.** Una lista
   * y un tilde serían dos verdades sobre lo mismo, y la que nadie mire miente: por eso el destino
   * se DERIVA de acá, igual que `{tipo:'seccion'}` se deriva de los permisos.
   */
  horasExtras?: boolean
  /**
   * Su link personal de carga en el dashboard (`https://dashboard.arebensrl.com/horas/<token>`).
   *
   * ⚠️ **Se pega a mano, una vez por persona**: el dashboard es otro proyecto Supabase y los
   * empleados no tienen usuario allá, así que el token (`empleados.token_horas`) no se puede
   * traer solo. Se genera y se copia en RR.HH. → Horas extras → pestaña «Links».
   *
   * 🔴 **Puede estar vacío con `horasExtras` en true**, y eso NO se arregla solo: la rutina le
   * llega igual (que es lo correcto: la que falta es la mano del admin, no su obligación) y la
   * pantalla dice que le falta el link en vez de dibujar un botón muerto.
   */
  horasLink?: string | null
}

/**
 * El cumpleaños de alguien del equipo, como llega con el login.
 *
 * 🔑 **Es a propósito lo más chico que se puede mandar**: apodo y día, nada más. Saber quién cumple
 * exige el padrón, que es admin-only (`action:'config'`), así que la alternativa era abrirlo o
 * inventar un endpoint — y en Hobby quedan tres funciones. `bdi-catalogo/api/usuarios.js` lo
 * devuelve al lado del perfil (`cumplesDe`), sin mails, sin permisos y sin año de nacimiento: con
 * esta lista en la mano no se puede deducir nada más que a quién saludar.
 */
export type Cumple = {
  apodo: string
  /** `MM-DD` */
  cumple: string
}

/** Las secciones que trae puesta una función (expandiendo sus áreas). */
export function seccionesDeFuncion(f: Funcion): string[] {
  return seccionesDeFuncionJs(f)
}

/** La función por la que este perfil llega a `key` (para explicarlo en Config), o null. */
export function funcionQueDa(perfil: Perfil | null, key: string): Funcion | null {
  return (perfil?.funcion ?? []).find((f) => seccionesDeFuncion(f).includes(key)) ?? null
}

/** Marca una sección como excluida para este perfil (`'-reposicion'`). */
export const marcaExcluir: (key: string) => string = marcaExcluirJs

export function estaExcluido(perfil: Perfil | null, marca: Marca, key: string): boolean {
  return estaExcluidoJs(perfil, marca, key)
}

export function esAdmin(perfil: Perfil | null): boolean {
  return esAdminJs(perfil)
}

/** ¿El perfil tiene la función `f`? (los admins NO la tienen implícita: es un rol de flujo). */
export function tieneFuncion(perfil: Perfil | null, f: Funcion): boolean {
  return tieneFuncionJs(perfil, f)
}

/** Reposición: ¿ve sólo «Para preparar»? (Depósito y Local por la función, Bruno 12-dic-2026). */
export function soloParaPreparar(perfil: Perfil | null, marca: Marca): boolean {
  return soloParaPrepararJs(perfil, marca)
}

/** Reposición › «Pedir»: sólo el Local (Bruno 30-dic-2026). */
export function pideDelLocal(perfil: Perfil | null, marca: Marca): boolean {
  return pideDelLocalJs(perfil, marca)
}

/** ¿Este perfil ve `key` en `marca`? Precedencia y matices, en el core. */
export function puedeVer(perfil: Perfil | null, marca: Marca, key: string): boolean {
  return puedeVerJs(perfil, marca, key)
}

/**
 * Lo mismo, pero sin heredar de la madre (`DETALLE_DE`). Es la pregunta del **menú**: «¿esto es
 * suyo?», no «¿puede abrirlo?». El guard de la ruta sigue con `puedeVer`. Detalle en el core.
 */
export function puedeVerPropio(perfil: Perfil | null, marca: Marca, key: string): boolean {
  return puedeVerPropioJs(perfil, marca, key)
}

/** Permiso granular de sub-acción (`canjes.aprobar`). Los subs NO se heredan de la función. */
export function puedeSub(perfil: Perfil | null, marca: Marca, key: string, sub: string): boolean {
  return puedeSubJs(perfil, marca, key, sub)
}

/** En qué marcas este perfil ve la sección `key`. La cuenta fija acota. */
export function marcasConAcceso(perfil: Perfil | null, key: string, marcas: readonly Marca[]): Marca[] {
  return marcasConAccesoJs(perfil, key, [...marcas]) as Marca[]
}

/**
 * ¿Atiende el mostrador de los canjes que se retiran en el local? Cuelga de `cupones` en BDI, no de
 * un sub propio: un sub habría que tildarlo usuario por usuario. Ver el docblock del core.
 */
/** De qué marca del monitor cuelgan los permisos de una `store`. Stunned NO es una marca. */
export const marcaDePermisos: (store: string) => Marca | null = marcaDePermisosJs

/** Las cuatro pantallas de conteo físico, que comparten los endpoints de stock vivo. */
export const SECCIONES_CONTEO: readonly string[] = SECCIONES_CONTEO_JS
/** Las tres de Post-venta: cargar una falla pide alguna (`api/_fallas.js`). La Falla del POS (25-nov) se muestra con la misma. */
export const SECCIONES_POSTVENTA: readonly string[] = SECCIONES_POSTVENTA_JS

/**
 * Las tres pantallas de Análisis que muestran ventas: la llave de la marca de «vendido en sale»
 * (`?vendido=1` de `api/_liquidacion.js`).
 */
export const SECCIONES_ANALISIS_VENTAS: readonly string[] = SECCIONES_ANALISIS_VENTAS_JS

/** ¿Puede ver **alguna** de esas secciones en la marca? La forma en que los handlers abren una
    puerta compartida por varias pantallas, sin copiar el chequeo adentro de cada rama. */
export function puedeVerAlguna(perfil: Perfil | null, store: string, keys: readonly string[]): boolean {
  return puedeVerAlgunaJs(perfil, store, [...keys])
}

/** ¿Puede contar en esta `store`? La llave de `_inventario-vivo.js` y `_conteos-deposito.js`. */
export function puedeContar(perfil: Perfil | null, store: string): boolean {
  return puedeContarJs(perfil, store)
}

/**
 * ¿Le corresponde la historia COMPLETA de ventas, o los últimos 35 días? La implementación —y el
 * porqué de que cuelgue del permiso y no del flag de admin— vive en `lib/permisos.core.js`.
 *
 * Reemplazó a `userRole()`, que era el port de `_userRole()` del legacy (index.html:9324) y cuyo
 * único llamador era justamente esto: decidir cuánta venta baja el ETL.
 */
export function veVentasHistoricas(perfil: Perfil | null, store: string): boolean {
  return veVentasHistoricasJs(perfil, store)
}

/** Si el perfil tiene cuenta fija, el switch de marca no se muestra (renderUserInfo, index.html:9542). */
export function puedeCambiarMarca(perfil: Perfil | null): boolean {
  return !perfil?.cuenta
}

export function marcaInicial(perfil: Perfil | null, guardada?: Marca | null): Marca {
  return perfil?.cuenta ?? guardada ?? 'bdi'
}

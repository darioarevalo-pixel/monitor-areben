'use client'

/**
 * ALERTAS — la bandeja de administración (Bruno 28-nov y 30-nov-2026). La ven sólo los admin, y el servidor lo vuelve a
 * pedir. Cada alerta queda GUARDADA: Abierta → Resuelta, y si el problema vuelve, Reabierta (la misma).
 *
 * La 1ª: **No encontrado** — el armado de la reposición marcó «No encontrada» una prenda que el sistema dice que está en
 * el Depósito ⇒ hay que revisar el stock de ese artículo. Mientras está abierta, Reposiciones le pone la etiqueta.
 * 🆕 9-dic: **Oculto con stock** y **Publicado sin stock** (la tienda), con el link al producto en el admin de la tienda.
 * La regla: `lib/alertas/core.core.js` y `catalogo.core.js`. La ficha: `docs/secciones/alertas.md`.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Badge, Button, EmptyState, Esqueleto, Notice, SectionCard, Tabs, color, font, space, useToast } from '@/components/ui'
import { actuarSobreAlerta, leerAlertas, type AccionAlerta, type Alerta, type TipoAlerta } from '@/lib/alertas/cliente'
import { adminBaseUrl } from '@/lib/tienda'
import { ETIQUETA_LINEA, type Linea } from '@/lib/lineas'
import { enviarConteo, leerConteoPedidos, type ConteoPedido } from '@/lib/conteo-pedidos/cliente'
import { pidsEnviados, productosDeAlertas, sinEnviar } from '@/lib/conteo-pedidos/core.core.js'

type Pestana = 'abiertas' | 'resueltas' | 'sin_aviso'
type FiltroMarca = 'todas' | 'zattia' | 'bdi'
type FiltroTipo = 'todos' | TipoAlerta

const TIPO: Record<TipoAlerta, { nombre: string; tono: 'danger' | 'warning' | 'brand' }> = {
  'no-encontrado': { nombre: 'No encontrado', tono: 'danger' },
  'oculto-con-stock': { nombre: 'Oculto con stock', tono: 'warning' },
  'publicado-sin-stock': { nombre: 'Publicado sin stock', tono: 'brand' },
  // Bruno 11-dic: el pedido cancelado que sigue empaquetado más de 1 día (ERP › Stock › «Pedidos cancelados»).
  'pedido-cancelado': { nombre: 'Pedido cancelado', tono: 'warning' },
  // Bruno 12-dic: la venta anulada que espera el producto más de 7 días (Stock › Pedidos cancelados › A recibir).
  'venta-a-recibir': { nombre: 'Venta a recibir', tono: 'warning' },
  // Bruno 18-dic: el producto de un cambio con envío que no volvió a los 20 días (la ficha de la venta: Recibir o No volvió).
  'cambio-a-recibir': { nombre: 'Cambio a recibir', tono: 'warning' },
  // Bruno 13-dic: el cambio de productos de un pedido de TN con «Sin stock», si todavía quedan unidades en alguna ubicación.
  'alerta-stock': { nombre: 'Alerta de stock', tono: 'danger' },
  // Darío 21-dic: la venta paga de Mercado Libre que no entró (el stock no bajó).
  'venta-ml-sin-registrar': { nombre: 'Venta sin registrar', tono: 'danger' },
}

const fecha = (iso?: string | null) => {
  if (!iso) return '—'
  const [a, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${a.slice(2)}`
}
const nombreLinea = (l: string | null) => (l ? ETIQUETA_LINEA[l as Linea] ?? l : '')

export function Alertas() {
  const toast = useToast()
  const [alertas, setAlertas] = useState<Alerta[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pestana, setPestana] = useState<Pestana>('abiertas')
  const [marca, setMarca] = useState<FiltroMarca>('todas')
  const [tipo, setTipo] = useState<FiltroTipo>('todos')
  const [trabajando, setTrabajando] = useState<string | null>(null)
  // Los conteos enviados que siguen pendientes, por marca: lo que ya se mandó no se vuelve a mandar (Darío 1-dic).
  const [enviados, setEnviados] = useState<Record<'bdi' | 'zattia', ConteoPedido[]>>({ bdi: [], zattia: [] })

  const recargar = useCallback(() => leerAlertas()
    .then((a) => { setAlertas(a); setError(null) })
    .catch((e) => setError(e instanceof Error ? e.message : 'No se pudieron leer las alertas.')), [])
  const recargarEnviados = useCallback(() => Promise.all((['bdi', 'zattia'] as const).map((s) => leerConteoPedidos(s).catch(() => [] as ConteoPedido[])))
    .then(([bdi, zattia]) => setEnviados({ bdi, zattia })), [])
  useEffect(() => { void recargar(); void recargarEnviados() }, [recargar, recargarEnviados])
  const yaEnviados = useMemo(() => new Set([...pidsEnviados(enviados.bdi), ...pidsEnviados(enviados.zattia)].map(String)), [enviados])

  const deMarca = useMemo(() => (alertas ?? []).filter((a) => (marca === 'todas' || a.store === marca) && (tipo === 'todos' || a.tipo === tipo)), [alertas, marca, tipo])
  const por = useMemo(() => ({
    abiertas: deMarca.filter((a) => a.estado === 'abierta' || a.estado === 'reabierta'),
    resueltas: deMarca.filter((a) => a.estado === 'resuelta'),
    sin_aviso: deMarca.filter((a) => a.estado === 'sin_aviso'),
  }), [deMarca])

  const actuar = async (a: Alerta, accion: AccionAlerta) => {
    setTrabajando(a.id)
    try {
      const nueva = await actuarSobreAlerta(a.id, accion)
      setAlertas((xs) => (xs ?? []).map((x) => (x.id === nueva.id ? nueva : x)))
    } catch (e) {
      toast.error((e as Error).message)
      void recargar()
    } finally {
      setTrabajando(null)
    }
  }

  // Enviar a contar los no encontrados (Darío 1-dic): les aparece en el Conteo de depósito de esa marca, con sólo esos productos.
  const enviarAContar = async (store: 'bdi' | 'zattia') => {
    const productos = sinEnviar(productosDeAlertas(alertas ?? [], store), enviados[store]) as { pid: string; name: string }[]
    if (!productos.length) return
    setTrabajando(`contar:${store}`)
    try {
      const pedido = await enviarConteo(store, productos, { titulo: `No encontrados del ${new Date().toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })}`, origen: 'alertas' })
      setEnviados((e) => ({ ...e, [store]: [...e[store], pedido] }))
      toast.ok(`Enviado: ${productos.length} ${productos.length === 1 ? 'producto' : 'productos'} al Conteo de depósito de ${store === 'bdi' ? 'BDI' : 'Zattia'}.`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setTrabajando(null)
    }
  }

  if (error) return <Notice tone="danger">{error}</Notice>
  if (!alertas) return <Esqueleto filas={4} />

  const lista = por[pestana]
  return (
    <SectionCard
      title="Alertas"
      subtitle="Lo que alguien de administración tiene que mirar. Queda guardado: si el problema vuelve, la alerta se reabre."
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: space[3], alignItems: 'center', marginBottom: space[3] }}>
        <Tabs
          value={pestana}
          onChange={(k) => setPestana(k as Pestana)}
          items={[
            { key: 'abiertas', label: 'Abiertas', badge: por.abiertas.length || undefined },
            { key: 'resueltas', label: 'Resueltas' },
            { key: 'sin_aviso', label: 'Sin aviso', badge: por.sin_aviso.length || undefined },
          ]}
        />
        <Tabs
          variant="underline"
          value={marca}
          onChange={(k) => setMarca(k as FiltroMarca)}
          items={[{ key: 'todas', label: 'Las dos' }, { key: 'zattia', label: 'Zattia' }, { key: 'bdi', label: 'BDI' }]}
          style={{ marginLeft: 'auto' }}
        />
      </div>
      <div style={{ marginBottom: space[3] }}>
        <Tabs
          variant="underline"
          value={tipo}
          onChange={(k) => setTipo(k as FiltroTipo)}
          items={[{ key: 'todos', label: 'Todas' }, ...(Object.keys(TIPO) as TipoAlerta[]).map((k) => ({ key: k, label: TIPO[k].nombre }))]}
        />
      </div>
      {pestana === 'abiertas' && (
        <div style={{ display: 'flex', gap: space[2], flexWrap: 'wrap', marginBottom: space[3] }}>
          {(['zattia', 'bdi'] as const)
            .filter((s) => marca === 'todas' || marca === s)
            .map((s) => {
              const todos = productosDeAlertas(alertas, s)
              return { s, total: todos.length, n: sinEnviar(todos, enviados[s]).length }
            })
            .filter((x) => x.total > 0)
            .map(({ s, total, n }) => n > 0 ? (
              <Button key={s} size="sm" variant="solid" tone="brand" loading={trabajando === `contar:${s}`} onClick={() => void enviarAContar(s)}>
                Enviar a contar · {s === 'bdi' ? 'BDI' : 'Zattia'} ({n})
              </Button>
            ) : (
              <Badge key={s} tone="success">✓ Enviado a contar · {s === 'bdi' ? 'BDI' : 'Zattia'} ({total})</Badge>
            ))}
        </div>
      )}
      {!lista.length ? (
        <EmptyState dashed title={pestana === 'abiertas' ? 'No hay alertas abiertas' : pestana === 'resueltas' ? 'Todavía no se resolvió ninguna' : 'Ninguna está sin aviso'} />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: space[2] }}>
          {lista.map((a) => <Fila key={a.id} a={a} enviado={!!a.datos.pid && yaEnviados.has(String(a.datos.pid))} trabajando={trabajando === a.id} onAccion={(x) => void actuar(a, x)} />)}
        </div>
      )}
    </SectionCard>
  )
}

function Fila({ a, enviado, trabajando, onAccion }: { a: Alerta; enviado: boolean; trabajando: boolean; onAccion: (x: AccionAlerta) => void }) {
  const [verHistorial, setVerHistorial] = useState(false)
  const viva = a.estado === 'abierta' || a.estado === 'reabierta'
  const veces = a.datos.veces ?? 1
  // El `tnId` de «Pedido cancelado» es el de un PEDIDO: ⛔ es un producto de la tienda.
  const base = a.datos.tnId && a.tipo !== 'pedido-cancelado' && a.tipo !== 'venta-a-recibir' ? adminBaseUrl(a.linea || a.store) : null
  const linkTienda = base ? `${base}/${a.datos.tnId}` : null
  return (
    <div style={{ border: `1px solid ${color.line}`, borderRadius: 10, padding: space[3], display: 'grid', gap: space[1.5] }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: space[2], flexWrap: 'wrap' }}>
        <Badge tone={(TIPO[a.tipo] ?? TIPO['no-encontrado']).tono}>{(TIPO[a.tipo] ?? TIPO['no-encontrado']).nombre}</Badge>
        {a.estado === 'reabierta' && <Badge tone="warning">Reabierta</Badge>}
        {viva && enviado && <Badge tone="brand">Enviado a contar</Badge>}
        <b style={{ fontSize: font.md }}>{a.titulo}</b>
        <span style={{ color: color.mut, fontSize: font.sm }}>{a.store === 'bdi' ? 'BDI' : 'Zattia'}{a.linea && a.linea !== a.store ? ` · ${nombreLinea(a.linea)}` : ''}{a.datos.sku ? ` · ${a.datos.sku}` : ''}</span>
        <span style={{ marginLeft: 'auto', display: 'flex', gap: space[2] }}>
          {linkTienda && viva && (
            <a href={linkTienda} target="_blank" rel="noreferrer" style={{ alignSelf: 'center', fontSize: font.sm, color: color.brand }}>Abrir en la tienda</a>
          )}
          {viva && <Button size="sm" variant="solid" tone="success" loading={trabajando} onClick={() => onAccion('resolver')}>Resuelta</Button>}
          {a.estado !== 'sin_aviso' && a.estado !== 'resuelta' && <Button size="sm" variant="ghost" disabled={trabajando} onClick={() => onAccion('no-avisar')}>No avisar</Button>}
          {a.estado === 'sin_aviso' && <Button size="sm" variant="outline" loading={trabajando} onClick={() => onAccion('volver-a-avisar')}>Volver a avisar</Button>}
        </span>
      </div>
      <div style={{ fontSize: font.sm, color: color.ink }}>
        {a.tipo === 'oculto-con-stock' ? (
          <>Está oculto en la tienda y tiene {a.datos.stock ?? '—'} u. Si se tiene que vender, publicalo; si no, tocá «No avisar».</>
        ) : a.tipo === 'publicado-sin-stock' ? (
          <>Está publicado en la tienda y no le queda stock. Ocultalo o cargale stock.</>
        ) : a.tipo === 'pedido-cancelado' ? (
          <>Se canceló el {fecha(a.datos.canceladoEn)} con {a.datos.productos ?? '—'} {a.datos.productos === 1 ? 'producto empaquetado' : 'productos empaquetados'} y nadie dijo qué pasó con el paquete. Resolvelo en Areben Gestión › Stock › Pedidos cancelados.</>
        ) : a.tipo === 'venta-a-recibir' ? (
          <>Anulada el {fecha(a.datos.anuladaEn)} con {a.datos.productos ?? '—'} {a.datos.productos === 1 ? 'producto' : 'productos'} sin recibir. Areben Gestión › Stock › Pedidos cancelados › A recibir.</>
        ) : a.tipo === 'cambio-a-recibir' ? (
          <>{a.datos.productos ?? '—'} {a.datos.productos === 1 ? 'producto' : 'productos'} sin recibir desde el {fecha(a.datos.desde)}. Areben Gestión › Ventas › Cambios, venta #{a.datos.numero}.</>
        ) : a.tipo === 'venta-ml-sin-registrar' ? (
          <>Se vendió el {fecha(a.datos.vendidaEn)} y no bajó el stock. {a.datos.porque} {a.datos.detalle}</>
        ) : (
          <>El armado de la reposición no lo encontró en el Depósito {veces === 1 ? '1 vez' : `${veces} veces`} (la primera el {fecha(a.datos.primera)}{veces > 1 ? `, la última el ${fecha(a.datos.ultima)}` : ''}). Revisá el stock de este artículo en el Depósito.</>
        )}
      </div>
      <div style={{ display: 'flex', gap: space[2], alignItems: 'center', fontSize: font.xs, color: color.mut }}>
        {a.estado === 'resuelta' && <span>Resuelta {a.como === 'se_corrigio' ? '(se corrigió)' : '(a mano)'} por {a.resuelta_por ?? '—'} el {fecha(a.resuelta_en)}{a.nota ? ` · ${a.nota}` : ''}</span>}
        {!!a.historial?.length && (
          <button type="button" onClick={() => setVerHistorial((v) => !v)} style={{ height: 'auto', border: 0, background: 'transparent', padding: 0, color: color.brand, cursor: 'pointer', fontSize: font.xs }}>
            {verHistorial ? 'Ocultar historial' : `Historial (${a.historial.length})`}
          </button>
        )}
      </div>
      {verHistorial && (
        <ul style={{ margin: 0, paddingLeft: space[4], fontSize: font.xs, color: color.mut }}>
          {a.historial.map((h, i) => <li key={i}>{fecha(h.cuando)} · {h.que}{h.quien ? ` · ${h.quien}` : ''}{h.nota ? ` · ${h.nota}` : ''}</li>)}
        </ul>
      )}
    </div>
  )
}

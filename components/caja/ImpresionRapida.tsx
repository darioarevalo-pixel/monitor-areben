'use client'

/**
 * «Impresión rápida» (Darío, 29-dic-2026; pedido de Camila, reporte 8cd4d847): imprimir etiquetas sin salir de la Caja.
 * Escanear imprime directo; buscando por nombre se elige la cantidad y se aprieta «Imprimir». ⛔ Toca la venta.
 *
 * 🔑 Las variantes, los precios y el dibujo son los de Etiquetas (`resolverScan`, `conPreciosDelErp`, `conPreciosDeBikini`,
 * `buildEtiquetasPdf`): la etiqueta tiene que salir IGUAL que en Monitor › Etiquetas. 🔴 Si algo de eso ⛔ se pudo leer, ⛔ se
 * imprime la de precio.
 * «Bolsa» es otra cosa: el rollo de 80 mm y una por PRODUCTO (`lib/etiquetas/bolsa80.ts`).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Icono, Input, Modal, color, font, radius, space, weight } from '@/components/ui'
import { Foto } from '@/components/caja/partes'
import { leerFormasDePago, pdfDeExhibir } from '@/components/reposicion/EtiquetasArmado'
import { useBikinisEti } from '@/components/etiquetas/useBikinisEti'
import { useEtiquetasCampania } from '@/components/etiquetas/useEtiquetasCampania'
import { useEtiquetasTn } from '@/components/etiquetas/useEtiquetasTn'
import { useMinoristaErp } from '@/components/etiquetas/useMinoristaErp'
import { buscarRapida } from '@/lib/caja/impresionRapida'
import type { Variante } from '@/lib/caja/cliente'
import type { Producto } from '@/lib/etl/tipos'
import { bolsaDe, pdfBolsa80, unaPorBolsa, varianteDeBolsa } from '@/lib/etiquetas/bolsa80'
import { conPreciosDeBikini, variantesComoBikini } from '@/lib/etiquetas/bikinis.core.js'
import { conPreciosDelErp, construirPrecios, resolverScan, variantesEtiquetables } from '@/lib/etiquetas/core'
import { buildEtiquetasPdf, imprimirPdf, type CtxEtiqueta } from '@/lib/etiquetas/pdf'
import type { LineaEtiqueta, VarianteEti } from '@/lib/etiquetas/tipos'
import { leerRepoConfigOTirar } from '@/lib/reposicion/cfg'
import { etiquetaDeExhibir, type EtiquetaExhibir } from '@/lib/reposicion/etiquetasExhibir'

const MAX_COPIAS = 50
const ESPERA_MS = 20_000
const $ = (n: number) => '$' + Math.round(n).toLocaleString('es-AR')
const rotuloDe = (v: VarianteEti) => [v.name, v.size].filter(Boolean).join(' · ')
type Tipo = 'precio' | 'info' | 'bolsa'

/** `datos` es el catálogo que la Caja ya tiene cargado: `allProductos`, `allVariantes` y las huérfanas (producto recién cargado). */
type Props = {
  datos: { allProductos: Producto[]; allVariantes?: unknown[]; allVariantesHuerfanas?: unknown[] } | null
  fotoDe: (v: Variante) => string | null
  onCerrar: () => void
}

/** La ventana. Se monta al abrirla: cada vez lee los precios de nuevo. */
export function ImpresionRapida({ datos, fotoDe, onCerrar }: Props) {
  const [tipo, setTipo] = useState<Tipo>('precio')
  // 🔑 Arranca tildada en cada apertura: destildada para siempre, saldrían todas sin formas de pago y nadie se entera.
  const [conFp, setConFp] = useState(true)
  const [texto, setTexto] = useState('')
  const [cant, setCant] = useState<Record<string, number>>({})
  const [dice, setDice] = useState<{ tono: 'ok' | 'mal' | 'espera'; t: string } | null>(null)
  const campo = useRef<HTMLInputElement>(null)
  const ocupado = useRef(false)

  const tn = useEtiquetasTn('zattia')
  const erp = useMinoristaErp('zattia')
  const bik = useBikinisEti('zattia')
  const [cfg, setCfg] = useState<{ id: string | null; error?: string } | null>(null)
  useEffect(() => {
    let vivo = true
    leerRepoConfigOTirar('zattia').then(
      (c) => vivo && setCfg({ id: c.campaniaEtiqueta ?? null }),
      (e) => vivo && setCfg({ id: null, error: (e as Error).message }),
    )
    return () => { vivo = false }
  }, [])
  const campaniaId = cfg?.id ?? ''
  const camp = useEtiquetasCampania('zattia', campaniaId, !!campaniaId)

  const vars = useMemo(() => {
    const todas = [...((datos?.allVariantes ?? []) as VarianteEti[]), ...((datos?.allVariantesHuerfanas ?? []) as VarianteEti[])]
    return variantesEtiquetables(variantesComoBikini(todas.map((v) => ({ ...v, size: v.size || '' })), bik.bikinis) as VarianteEti[])
  }, [datos, bik.bikinis])
  const { precios, promos } = useMemo(
    () => conPreciosDeBikini(conPreciosDelErp(construirPrecios(datos?.allProductos ?? [], tn.tnIdx), erp.filas), bik.bikinis),
    [datos, tn.tnIdx, erp.filas, bik.bikinis],
  )
  const ctx: CtxEtiqueta = useMemo(
    () => ({ precioDe: (v) => precios[v.pid] || 0, promoDe: (v) => promos[v.pid] || null, fpLines: leerFormasDePago() }),
    [precios, promos],
  )
  const decidir = useCallback(
    (pid: string): EtiquetaExhibir => etiquetaDeExhibir(pid, campaniaId ? camp.porPid : null, precios[pid] || 0, promos[pid] || null),
    [campaniaId, camp.porPid, precios, promos],
  )

  const error = cfg?.error || (campaniaId && camp.error) || erp.error || bik.error || null
  const cargando = !error && (!datos || tn.cargando || !cfg || !erp.filas || !bik.bikinis || (!!campaniaId && (camp.cargando || !camp.rotulo)))
  // Lo último leído, para el que escanea antes de que lleguen los precios: espera y recién ahí resuelve.
  const vivo = useRef({ vars, decidir, camp, ctx, error, cargando })
  useEffect(() => { vivo.current = { vars, decidir, camp, ctx, error, cargando } })
  const montada = useRef(true)
  useEffect(() => { montada.current = true; return () => { montada.current = false } }, [])

  const enfocar = () => campo.current?.focus()
  // Al cerrarse el cuadro de imprimir la página recupera el foco: el lector tiene que volver a escribir acá.
  useEffect(() => {
    const t = setTimeout(enfocar, 80)
    window.addEventListener('focus', enfocar)
    return () => { clearTimeout(t); window.removeEventListener('focus', enfocar) }
  }, [])

  const imprimir = async (elegir: (vs: VarianteEti[]) => VarianteEti | null, copias: number, noEsta: string) => {
    if (ocupado.current) return
    ocupado.current = true
    try {
      if (vivo.current.cargando) setDice({ tono: 'espera', t: 'Cargando los precios…' })
      const limite = Date.now() + ESPERA_MS
      while (vivo.current.cargando && montada.current && Date.now() < limite) await new Promise((r) => setTimeout(r, 100))
      if (!montada.current) return
      const a = vivo.current
      if (a.cargando) throw new Error('No llegaron los precios. No se imprimió: volvé a intentar.')
      const v = elegir(a.vars)
      if (!v) throw new Error(noEsta)
      let pdf
      const bolsa = tipo === 'bolsa' ? bolsaDe(v) : null
      if (tipo === 'bolsa') {
        if (!bolsa) throw new Error(`${v.name}: no tiene SKU. No se imprime.`)
        pdf = await pdfBolsa80(bolsa, copias)
      } else if (tipo === 'info') pdf = await buildEtiquetasPdf(Array.from({ length: copias }, () => v), 'dep', a.ctx)
      else {
        if (a.error) throw new Error(`No se pudieron leer los precios (${a.error}). No se imprime hasta resolverlo.`)
        const e = a.decidir(v.pid)
        if (e.tipo === 'sin-precio') throw new Error(`${v.name}: no tiene precio. No se imprime.`)
        if (e.tipo === 'campania-provisoria') throw new Error(`${v.name}: el precio de la campaña no está confirmado. Consultá antes de etiquetar.`)
        pdf = await pdfDeExhibir(e, v, a.camp, a.ctx, { copias, conFp })
      }
      if (!pdf || !montada.current) return
      imprimirPdf(pdf)
      setDice({ tono: 'ok', t: `Enviado a imprimir: ${bolsa ? `bolsa ${bolsa.clave} · ${v.name}` : rotuloDe(v)}${copias > 1 ? ` ×${copias}` : ''}` })
    } catch (e) {
      setDice({ tono: 'mal', t: (e as Error).message })
    } finally {
      ocupado.current = false
      enfocar()
    }
  }

  const q = texto.trim()
  // Con alguna letra: mientras el lector tipea números ⛔ se abre la lista.
  const conLetra = q.length > 1 && /\p{L}/u.test(q)
  const hallados = useMemo(() => {
    if (!conLetra) return { lista: [], mas: false }
    if (tipo !== 'bolsa') return buscarRapida(vars, q)
    // Se junta por producto ANTES de cortar: doce colores de uno ⛔ tapan a los demás.
    const bolsas = unaPorBolsa(buscarRapida(vars, q, Infinity).lista)
    return { lista: bolsas.slice(0, 12), mas: bolsas.length > 12 }
  }, [vars, q, conLetra, tipo])
  // La etiqueta de una bolsa también se escanea, para reimprimirla.
  const delLector = (vs: VarianteEti[]) => resolverScan(vs, q) ?? (tipo === 'bolsa' ? varianteDeBolsa(vs, q) : null)
  // El lector tipea y manda Enter: un código exacto imprime UNA. ⛔ Un nombre: con Enter no sale nada, se elige en la lista.
  const leer = () => {
    if (!q || ocupado.current) return
    const esNombre = !delLector(vars) && hallados.lista.length > 0
    if (esNombre) return
    setTexto('')
    setCant({})
    void imprimir(delLector, 1, `Ningún producto coincide con «${q}». Si es nuevo, tocá «Actualizar productos» en la Caja.`)
  }
  // Apretar un botón ⛔ le roba el foco al campo del lector.
  const sinFoco = (e: React.MouseEvent) => e.preventDefault()
  const n = (v: VarianteEti) => cant[v.id] ?? 1
  const poner = (v: VarianteEti, x: number) => setCant((c) => ({ ...c, [v.id]: Math.min(MAX_COPIAS, Math.max(1, x)) }))
  const nombreDe = (v: VarianteEti) => (tipo === 'bolsa' ? v.name : rotuloDe(v))
  const muestra = hallados.lista[0] ?? null
  const etiquetaMuestra = muestra ? decidir(muestra.pid) : null
  const rotulo = 'Escanear o buscar por nombre y talle'
  return (
    <Modal abierto onCerrar={onCerrar} titulo="Impresión rápida">
      <style>{ESTILO}</style>
      <div style={{ display: 'grid', gap: space[3] }}>
        <div className="ir-eti">
          <div role="radiogroup" aria-label="Etiqueta">
            {([['precio', 'Precio'], ['info', 'Información de producto'], ['bolsa', 'Bolsa']] as const).map(([k, t]) => (
              <button key={k} type="button" role="radio" aria-checked={tipo === k} onMouseDown={sinFoco} onClick={() => { setTipo(k); setCant({}) }}>
                <Dibujo que={k} v={muestra} e={etiquetaMuestra} />
                <span><i aria-hidden />{t}</span>
              </button>
            ))}
          </div>
          <button type="button" role="checkbox" className="ir-fp" aria-checked={tipo === 'precio' && conFp} disabled={tipo !== 'precio'} onMouseDown={sinFoco} onClick={() => setConFp(!conFp)}>
            <i aria-hidden><Icono nombre="check" size={14} /></i>
            <span>Formas de pago</span>
            <Dibujo que="fp" ancho={92} fp={ctx.fpLines} />
          </button>
        </div>
        <Input ref={campo} data-foco value={texto} onChange={(e) => { setTexto(e.target.value); setCant({}); if (!ocupado.current) setDice(null) }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); leer() } }} placeholder={rotulo} aria-label={rotulo} autoComplete="off" autoCorrect="off" spellCheck={false} />
        {dice ? (
          <span role="status" style={{ fontSize: font.sm, color: dice.tono === 'ok' ? color.successInk : dice.tono === 'mal' ? color.danger : color.mut }}>{dice.t}</span>
        ) : tipo === 'precio' && error ? (
          <span role="status" style={{ fontSize: font.sm, color: color.danger }}>No se pudieron leer los precios ({error}). No se imprime hasta resolverlo.</span>
        ) : !q ? (
          <span style={{ fontSize: font.sm, color: color.mut }}>Al escanear, imprime directo.</span>
        ) : null}
        {conLetra && datos && !hallados.lista.length && <span style={{ color: color.mut }}>Ningún producto coincide con «{q}».</span>}
        {hallados.lista.map((v) => {
          const e = decidir(v.pid)
          const [pid, sid] = v.id.split('_')
          const foto = fotoDe({ product_id: Number(pid || v.pid), size_id: Number(sid || 0), product_name: v.name, size_name: v.size, sku: v.sku, barcode: v.barcode })
          return (
            <div key={v.id} style={{ display: 'flex', flexWrap: 'wrap', gap: space[2], alignItems: 'center', borderTop: `1px solid ${color.bg2}`, paddingTop: space[3] }}>
              <div style={{ display: 'flex', gap: space[2], alignItems: 'center', flex: '1 1 210px', minWidth: 0 }}>
                <div style={{ width: 36, flex: 'none' }}><Foto src={foto} ancho={36} proporcion="1 / 1" /></div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b style={{ fontSize: font.base }}>{v.name}</b>
                  <div style={{ fontSize: font.sm, color: color.mut }}>{tipo === 'bolsa' ? bolsaDe(v)?.clave : [v.size, v.sku].filter(Boolean).join(' · ')}</div>
                </div>
                {tipo !== 'bolsa' && !cargando && !error && <b style={{ fontSize: font.sm, whiteSpace: 'nowrap' }}>{precioDe(e)}</b>}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: space[1], marginLeft: 'auto' }}>
                <Button size="sm" variant="outline" aria-label={`Uno menos: «${nombreDe(v)}»`} disabled={n(v) <= 1} onMouseDown={sinFoco} onClick={() => poner(v, n(v) - 1)}>−</Button>
                <b style={{ minWidth: 22, textAlign: 'center' }}>{n(v)}</b>
                <Button size="sm" variant="outline" aria-label={`Uno más: «${nombreDe(v)}»`} disabled={n(v) >= MAX_COPIAS} onMouseDown={sinFoco} onClick={() => poner(v, n(v) + 1)}>+</Button>
                <Button size="sm" variant="solid" tone="brand" aria-label={`Imprimir «${nombreDe(v)}»`} onMouseDown={sinFoco} onClick={() => void imprimir((vs) => vs.find((x) => x.id === v.id) ?? null, n(v), 'Ese producto ya no está en la lista.')}>Imprimir</Button>
              </div>
            </div>
          )
        })}
        {hallados.mas && <span style={{ fontSize: font.sm, color: color.mut }}>{tipo === 'bolsa' ? 'Hay más: escribí más del nombre.' : 'Hay más: agregá el talle o el color.'}</span>}
      </div>
    </Modal>
  )
}

function precioDe(e: EtiquetaExhibir): string {
  if (e.tipo === 'sin-precio') return 'Sin precio'
  return $(e.tipo === 'rebajado' ? e.ahora : e.precio)
}

// ── El dibujo de cada opción, para elegir mirando ──────────────────────────────────────────────────────────────────────
// 🔑 ⛔ Es lo que se imprime: eso lo arma `buildEtiquetasPdf`. Copia sus medidas (mm y puntos) y las barras son de adorno.

const CHICA = { nameFS: 8, varFS: 7.5, skuFS: 7.5, nameH: 2.9, varH: 2.7, skuH: 2.8, a: 0.4, b: 1.2, c: 1, barH: 5.5, enc: 6.6, bold: false }
const GRANDE = { nameFS: 9.5, varFS: 8.5, skuFS: 9, nameH: 3.6, varH: 3.2, skuH: 3.4, a: 0.7, b: 1.8, c: 1.2, barH: 7, enc: 0, bold: true }
const FS_FP: Record<string, number> = { titulo: 11, subtitulo: 9, normal: 8, chico: 6.5 }
const BARRAS = (() => {
  const o: [number, number][] = []
  for (let x = 0, k = 7; x < 44; ) {
    k = (k * 31 + 17) % 97
    const lleno = 0.3 * (1 + (k % 3)), vacio = 0.3 * (1 + ((k >> 2) % 3))
    o.push([x, Math.min(lleno, 44 - x)])
    x += lleno + vacio
  }
  return o
})()

function Dibujo({ que, v, e, ancho, fp }: { que: Tipo | 'fp'; v?: VarianteEti | null; e?: EtiquetaExhibir | null; ancho?: number; fp?: LineaEtiqueta[] }) {
  const txt = (t: string, pt: number, y: number, bold: boolean, key: string, x = 25, extra?: React.SVGProps<SVGTextElement>) => (
    <text key={key} x={x} y={y + pt * 0.27} textAnchor="middle" fontSize={pt * 0.3528} fontWeight={bold ? 700 : 400} {...extra}>{t}</text>
  )
  const o: React.ReactNode[] = []
  if (que === 'fp') {
    const ls = (fp ?? []).filter((l) => (l.texto || '').trim())
    const alto = (l: LineaEtiqueta) => (FS_FP[l.tam] ?? 8) * 0.42
    let y = Math.max(1.2, (25 - ls.reduce((a, l) => a + alto(l), 0) - 0.8 * (ls.length - 1)) / 2)
    ls.forEach((l, i) => { o.push(txt(l.texto, FS_FP[l.tam] ?? 8, y, !!l.bold, `f${i}`)); y += alto(l) + 0.8 })
  } else if (que === 'bolsa') {
    // La hoja de 80 × 82, a escala del alto de las otras.
    const nombre = (v?.name || 'Remera Dusted').toUpperCase()
    o.push(txt((v && bolsaDe(v)?.clave) || 'RRE-0070', 13, 3.6, true, 'c'))
    o.push(<g key="b" transform="translate(15.2 0) scale(.445 1)">{BARRAS.map(([x, w]) => <rect key={x} x={x} y={9.6} width={w} height={7.9} />)}</g>)
    o.push(txt(nombre.length > 17 ? `${nombre.slice(0, 16)}…` : nombre, 5.4, 19, true, 'n'))
    return (
      <svg viewBox="0 0 50 25" aria-hidden style={{ display: 'block', width: '100%', flex: 'none', fontFamily: 'Helvetica, Arial, sans-serif', fill: '#111' }}>
        <rect x={12.6} y={0.2} width={24.8} height={24.6} rx={0.8} fill="#fff" stroke={color.line2} strokeWidth={0.3} />{o}
      </svg>
    )
  } else {
    const c = que === 'precio' ? CHICA : GRANDE
    const fijo = c.enc + c.nameH + c.a + c.varH + c.b + c.c + c.skuH
    const barH = fijo + c.barH > 22.4 ? Math.max(4.5, 22.4 - fijo) : c.barH
    let y = Math.max(1.3, (25 - fijo - barH) / 2)
    if (c.enc) {
      if (e?.tipo === 'rebajado') {
        o.push(txt($(e.antes), 8, y + 1.2, false, 'antes', 15, { fill: '#777', textDecoration: 'line-through' }))
        o.push(txt($(e.ahora), 13.5, y, true, 'ahora', 35))
      } else o.push(txt(e && e.tipo !== 'sin-precio' ? $(e.precio) : '$20.990', 14, y, true, 'p'))
      y += c.enc
    }
    const nombre = (v?.name || 'Remera Dusted').toUpperCase()
    o.push(txt(nombre.length > 26 ? `${nombre.slice(0, 25)}…` : nombre, c.nameFS, y, c.bold, 'n')); y += c.nameH + c.a
    o.push(txt(v ? v.size || '—' : 'Negro', c.varFS, y, false, 'v')); y += c.varH + c.b
    o.push(<g key="b">{BARRAS.map(([x, w]) => <rect key={x} x={3 + x} y={y} width={w} height={barH} />)}</g>); y += barH + c.c
    o.push(txt(v?.sku || (v ? '' : 'RRE-0070'), c.skuFS, y, true, 's'))
  }
  return (
    <svg viewBox="0 0 50 25" aria-hidden style={{ display: 'block', width: ancho ?? '100%', flex: 'none', background: '#fff', border: `1px solid ${color.line2}`, borderRadius: radius.sm, fontFamily: 'Helvetica, Arial, sans-serif', fill: '#111' }}>{o}</svg>
  )
}

const ESTILO = `
  .ir-eti { display: grid; gap: ${space[2]}px; }
  .ir-eti [role=radiogroup] { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: ${space[2]}px; }
  .ir-eti button { height: auto; border: 1.5px solid ${color.line2}; border-radius: ${radius.xl}px; background: ${color.bg2}; color: ${color.ink}; cursor: pointer; font-family: inherit; font-size: ${font.base}px; font-weight: ${weight.semibold}; text-align: left; }
  .ir-eti [role=radio] { display: grid; gap: ${space[2]}px; padding: 10px; align-content: start; }
  .ir-eti [role=radio] span { display: flex; align-items: center; line-height: 1.2; gap: ${space[2]}px; }
  .ir-eti i { flex: none; display: grid; place-items: center; width: 18px; height: 18px; border: 1.5px solid ${color.mut2}; background: #fff; color: transparent; }
  .ir-eti [role=radio] i { border-radius: 50%; }
  .ir-eti .ir-fp { display: flex; align-items: center; gap: ${space[2]}px; padding: ${space[2]}px 10px; }
  .ir-eti .ir-fp > span { flex: 1; }
  .ir-eti .ir-fp i { border-radius: 5px; }
  .ir-eti button[aria-checked=true] { border-color: ${color.brandSolid}; background: ${color.brandBg}; }
  .ir-eti [role=radio][aria-checked=true] i { border: 5.5px solid ${color.brandSolid}; }
  .ir-eti .ir-fp[aria-checked=true] i { border-color: ${color.brandSolid}; background: ${color.brandSolid}; color: #fff; }
  .ir-eti .ir-fp:not([aria-checked=true]) > svg { opacity: .35; }
  .ir-eti button:disabled { opacity: .45; cursor: default; }
  .ir-eti button:focus-visible { outline: 3px solid ${color.brandRing}; outline-offset: 1px; }
`

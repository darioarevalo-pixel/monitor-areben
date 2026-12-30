'use client'

/** Las dos tarjetas de crédito del cobro (Darío, 29-dic): los logos, su fila y «Tarjetas y cuotas». La regla, en `lib/caja/formas.ts`. */
import { useState, type ReactNode } from 'react'

import { color, font, space, weight } from '@/components/ui'
import type { FormaCaja } from '@/lib/caja/formas'

// Los colores son los de cada marca, ⛔ los del sistema.
function Logo({ nombre, fondo, borde = fondo, children }: { nombre: string; fondo: string; borde?: string; children: ReactNode }) {
  return (
    <svg role="img" aria-label={nombre} viewBox="0 0 36 24" width={33} height={22} style={{ flexShrink: 0 }}>
      <title>{nombre}</title>
      <rect x=".5" y=".5" width="35" height="23" rx="4" fill={fondo} stroke={borde} />
      {children}
    </svg>
  )
}
function Letras({ y, size, tinta, cursiva, children }: { y: number; size: number; tinta: string; cursiva?: boolean; children: string }) {
  return <text x="18" y={y} textAnchor="middle" fontFamily="Arial, sans-serif" fontWeight="900" fontSize={size} fill={tinta} fontStyle={cursiva ? 'italic' : undefined}>{children}</text>
}
const GRIS = '#d5d8e3'
const Visa = () => <Logo nombre="Visa" fondo="#fff" borde={GRIS}><Letras y={16} size={11.5} tinta="#1434cb" cursiva>VISA</Letras></Logo>
const Mastercard = () => (
  <Logo nombre="Mastercard" fondo="#fff" borde={GRIS}>
    <circle cx="14" cy="12" r="7" fill="#eb001b" /><circle cx="22" cy="12" r="7" fill="#f79e1b" />
    <path d="M18 6.26a7 7 0 0 1 0 11.48a7 7 0 0 1 0-11.48z" fill="#ff5f00" />
  </Logo>
)
const Cabal = () => <Logo nombre="Cabal" fondo="#fff" borde={GRIS}><Letras y={15.5} size={9} tinta="#00548f">CABAL</Letras></Logo>
const Amex = () => <Logo nombre="American Express" fondo="#016fd0"><Letras y={15.5} size={10} tinta="#fff">AMEX</Letras></Logo>
const NaranjaX = () => <Logo nombre="Naranja X" fondo="#fe5000"><Letras y={17.5} size={16} tinta="#fff">X</Letras></Logo>
const NaranjaXAmarilla = () => <Logo nombre="Naranja X amarilla" fondo="#ffd200"><Letras y={17.5} size={16} tinta="#3a2a00">X</Letras></Logo>

const Fila = ({ children }: { children: ReactNode }) => <span style={{ display: 'flex', flexWrap: 'wrap', gap: space[1] }}>{children}</span>

export function LogosDeForma({ forma }: { forma: FormaCaja }) {
  if (forma === 'credito') return <Fila><Visa /><Mastercard /></Fila>
  if (forma === 'credito_otra') return <Fila><Cabal /><Amex /><NaranjaX /><NaranjaXAmarilla /></Fila>
  return null
}

/** Lo que dice cada una abajo de los logos. `pct`: su descuento; `pctPromo`: el de Visa / Mastercard (si hay, la otra dice «Sin descuento»). */
export function CuotasDeForma({ forma, pct, pctPromo }: { forma: FormaCaja; pct: number; pctPromo: number }) {
  return (
    <>
      <span style={{ fontSize: font.xs, color: color.mut }}>{forma === 'credito_otra' ? 'Hasta 3 cuotas' : '3 cuotas sin interés'}</span>
      {forma === 'credito_otra' && !(pct > 0) && pctPromo > 0 && <span style={{ fontSize: font.xs, color: color.ink2, fontWeight: weight.semibold }}>Sin descuento</span>}
    </>
  )
}

/** La fila de las dos de crédito, siempre juntas (también en el celular), con «Tarjetas y cuotas» abajo. */
export function FilaCredito({ pctPromo, children }: { pctPromo: number; children: ReactNode }) {
  return (
    <div className="caja-credito" style={{ gridColumn: '1 / -1', display: 'grid', gap: space[1] }}>
      <div className="caja-fila-credito">{children}</div>
      <TarjetasYCuotas pctPromo={pctPromo} />
    </div>
  )
}

function TarjetasYCuotas({ pctPromo }: { pctPromo: number }) {
  const [abierto, setAbierto] = useState(false)
  const filas: Array<[ReactNode, string, string, number]> = [
    [<Fila key="v"><Visa /><Mastercard /></Fila>, 'Todas, menos Naranja X', '3 cuotas', pctPromo],
    [<Fila key="c"><Cabal /><Amex /></Fila>, 'Todas', '3 cuotas', 0],
    [<Fila key="n"><NaranjaX /><NaranjaXAmarilla /></Fila>, 'Todas', '1 pago', 0],
  ]
  return (
    <div>
      <button type="button" aria-expanded={abierto} onClick={() => setAbierto(!abierto)}
        style={{ height: 'auto', display: 'inline-flex', alignItems: 'center', gap: space[1], padding: `${space[1]}px`, border: 0, background: 'transparent', color: color.brand, fontSize: font.sm, fontWeight: weight.semibold, cursor: 'pointer' }}>
        <span aria-hidden style={{ display: 'grid', placeItems: 'center', width: 17, height: 17, border: '1.5px solid', borderRadius: '50%', fontSize: 11, fontWeight: weight.bold }}>i</span> Tarjetas y cuotas
      </button>
      {abierto && (
        <table className="caja-tarjetas-info">
          <tbody>
            {filas.map(([logos, cuales, cuotas, pct]) => (
              <tr key={cuotas + cuales + String(pct)}>
                <td>{logos}</td><td>{cuales}</td><td>{cuotas}</td>
                <td>{pct > 0 ? <b>{pct}% de descuento</b> : 'Sin descuento'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

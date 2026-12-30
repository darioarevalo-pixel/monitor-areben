/**
 * JulIA, el personaje del bot de consultas (Bruno, 30-dic-2026: «un bot tipo personita», «media mujer»). Es dibujo, ⛔ información:
 * lo que el gesto dice está siempre escrito al lado. Los movimientos están en globals.css y se apagan con `prefers-reduced-motion`.
 * En el código se sigue llamando Arebot, el nombre con el que nació.
 */
export type Gesto = 'normal' | 'pensando' | 'contento' | 'duda' | 'dormido'

const LUZ = 'var(--mo-arebot-luz)', PELO = 'var(--mo-arebot-pelo)', BUZO = 'var(--mo-arebot-buzo)', BORDE = 'var(--mo-brand-border)'
const trazo = { fill: 'none', stroke: LUZ, strokeWidth: 2.4, strokeLinecap: 'round' } as const
const PESTANIAS = <path d="M22.9 26.6l-2.8-1.6M24.5 25.3l-1.4-2.5M41.1 26.6l2.8-1.6M39.5 25.3l1.4-2.5" {...trazo} strokeWidth={1.5} />

function Cara({ gesto }: { gesto: Gesto }) {
  if (gesto === 'contento') return <><path d="M22 30q3.2-4.6 6.4 0M35.6 30q3.2-4.6 6.4 0" {...trazo} /><path d="M22 29l-2.2-1.6M42 29l2.2-1.6" {...trazo} strokeWidth={1.5} /><path d="M27.2 34.8q4.8 4.6 9.6 0" {...trazo} /></>
  if (gesto === 'dormido') return <><path d="M22 29q3.2 2.4 6.4 0M35.6 29q3.2 2.4 6.4 0" {...trazo} /><path d="M30.2 36h3.6" {...trazo} /></>
  if (gesto === 'duda') return <><path d="M22 23.8l5.2-1.2" {...trazo} strokeWidth={1.8} /><ellipse cx="25.2" cy="29.2" rx="2.4" ry="2.7" fill={LUZ} /><ellipse cx="38.8" cy="29" rx="3" ry="3.7" fill={LUZ} /><path d="M41.1 26.6l2.8-1.6M39.5 25.3l1.4-2.5" {...trazo} strokeWidth={1.5} /><path d="M28.2 36.2q1.9-2 3.8 0t3.8 0" {...trazo} strokeWidth={2.1} /></>
  return (
    <>
      <g className="arebot-ojos">{PESTANIAS}<ellipse cx="25.2" cy="29" rx="2.9" ry="3.7" fill={LUZ} /><ellipse cx="38.8" cy="29" rx="2.9" ry="3.7" fill={LUZ} /></g>
      {gesto === 'pensando' ? <path d="M30.2 36.2h3.6" {...trazo} /> : <path d="M28.4 35.4q3.6 3.4 7.2 0" {...trazo} />}
    </>
  )
}

export function Arebot({ gesto = 'normal', size = 48, saluda = false }: { gesto?: Gesto; size?: number; saluda?: boolean }) {
  return (
    <svg className="arebot" data-gesto={gesto} viewBox="0 0 64 64" width={size} height={size} aria-hidden focusable="false">
      {/* La melena de atrás va con la cabeza, pero queda detrás del buzo. */}
      <g className="arebot-cabeza"><path d="M32 3C17 3 8 12 8 26v16c0 5 3 7.5 7.5 7.5h33C53 49.5 56 47 56 42V26C56 12 47 3 32 3z" fill={PELO} /></g>
      {/* El cuerpo: buzo con la A de Areben. */}
      <path d="M13 64c0-11 7.5-17 19-17s19 6 19 17z" fill={BUZO} />
      <path d="M25 48.5q7 6 14 0" fill="none" stroke={BORDE} strokeWidth="2.2" strokeLinecap="round" />
      <path d="M28.6 61.5l3.4-7.6 3.4 7.6M29.9 59h4.2" fill="none" stroke="var(--mo-surface)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      {saluda && <g className="arebot-mano"><path d="M49 58q7-3 9.5-9" fill="none" stroke={BUZO} strokeWidth="6" strokeLinecap="round" /><circle cx="59.5" cy="46" r="4.2" fill="var(--mo-surface)" stroke={BORDE} strokeWidth="1.2" /></g>}
      <g className="arebot-cabeza">
        <rect x="13" y="11.5" width="38" height="34" rx="15" fill="var(--mo-surface)" stroke={BORDE} strokeWidth="1.4" />
        <rect x="17" y="18.5" width="30" height="22" rx="10" fill="var(--mo-ink)" />
        <Cara gesto={gesto} />
        <g fill="var(--mo-arebot-rubor)" opacity=".75"><circle cx="21" cy="35.4" r="1.9" /><circle cx="43" cy="35.4" r="1.9" /></g>
        <path d="M11 26C10.5 12.5 19 5 32 5s21.5 7.5 21 21c-3.5-2-6.5-5-8-9.5-7 3.5-21 4-27.5 0-1 4.5-3.5 7.5-6.5 9.5z" fill={PELO} />
        <g className="arebot-aros" fill={LUZ}><circle cx="12.4" cy="37" r="2" /><circle cx="51.6" cy="37" r="2" /></g>
      </g>
    </svg>
  )
}

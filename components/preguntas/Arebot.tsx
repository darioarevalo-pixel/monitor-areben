/**
 * Arebot, el personaje del bot de consultas (Bruno, 30-dic-2026: «un bot tipo personita»). Es dibujo, ⛔ información: lo que el
 * gesto dice está siempre escrito al lado. Los movimientos están en globals.css y se apagan con `prefers-reduced-motion`.
 */
export type Gesto = 'normal' | 'pensando' | 'contento' | 'duda' | 'dormido'

const LUZ = 'var(--mo-arebot-luz)'
const trazo = { fill: 'none', stroke: LUZ, strokeWidth: 2.6, strokeLinecap: 'round' } as const

function Cara({ gesto }: { gesto: Gesto }) {
  if (gesto === 'contento') return <><path d="M22 29q3-4.5 6 0M36 29q3-4.5 6 0" {...trazo} /><path d="M27 34.5q5 5 10 0" {...trazo} /></>
  if (gesto === 'dormido') return <><path d="M22 29h6M36 29h6" {...trazo} /><path d="M30 35.5h4" {...trazo} /></>
  if (gesto === 'duda') return <><path d="M21.5 23.5l5.5-1.2" {...trazo} strokeWidth={2} /><circle cx="25" cy="29" r="2.4" fill={LUZ} /><circle cx="39" cy="28.5" r="3.4" fill={LUZ} /><path d="M28 36q2-2 4 0t4 0" {...trazo} strokeWidth={2.2} /></>
  return (
    <>
      <g className="arebot-ojos"><ellipse cx="25" cy="28.5" rx="2.8" ry="3.5" fill={LUZ} /><ellipse cx="39" cy="28.5" rx="2.8" ry="3.5" fill={LUZ} /></g>
      {gesto === 'pensando' ? <path d="M30 36h4" {...trazo} /> : <path d="M28 35q4 3.4 8 0" {...trazo} />}
    </>
  )
}

export function Arebot({ gesto = 'normal', size = 48, saluda = false }: { gesto?: Gesto; size?: number; saluda?: boolean }) {
  return (
    <svg className="arebot" data-gesto={gesto} viewBox="0 0 64 64" width={size} height={size} aria-hidden focusable="false">
      {/* El cuerpo: buzo con la A de Areben. */}
      <path d="M13 64c0-11 7.5-17 19-17s19 6 19 17z" fill="var(--mo-arebot-buzo)" />
      <path d="M25 47.5q7 6 14 0" fill="none" stroke="var(--mo-brand-border)" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M28.6 61.5l3.4-7.6 3.4 7.6M29.9 59h4.2" fill="none" stroke="var(--mo-surface)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      {saluda && <g className="arebot-mano"><path d="M49 58q7-3 7.5-11" fill="none" stroke="var(--mo-arebot-buzo)" strokeWidth="6" strokeLinecap="round" /><circle cx="56.7" cy="44" r="4.2" fill="var(--mo-surface)" stroke="var(--mo-brand-border)" strokeWidth="1.2" /></g>}
      <g className="arebot-cabeza">
        <path d="M32 11V6.5" stroke="var(--mo-brand-border)" strokeWidth="2.4" strokeLinecap="round" />
        <circle className="arebot-antena" cx="32" cy="5" r="3.2" fill={LUZ} />
        <rect x="8.5" y="23" width="7" height="13" rx="3.5" fill="var(--mo-brand-border)" />
        <rect x="48.5" y="23" width="7" height="13" rx="3.5" fill="var(--mo-brand-border)" />
        <rect x="12" y="10.5" width="40" height="35" rx="15" fill="var(--mo-surface)" stroke="var(--mo-brand-border)" strokeWidth="1.4" />
        <rect x="16.5" y="18" width="31" height="22.5" rx="10" fill="var(--mo-ink)" />
        <Cara gesto={gesto} />
      </g>
    </svg>
  )
}

/**
 * JulIA, el personaje del bot de consultas (Bruno, 30-dic-2026: «un bot tipo personita», «media mujer»; eligió la de auriculares
 * entre cinco). Es dibujo, ⛔ información: lo que el gesto dice está siempre escrito al lado. Los movimientos están en globals.css
 * y se apagan con `prefers-reduced-motion`. En el código se sigue llamando Arebot, el nombre con el que nació.
 */
export type Gesto = 'normal' | 'pensando' | 'contento' | 'duda' | 'dormido'

const PELO = 'var(--mo-arebot-pelo)', PIEL = 'var(--mo-arebot-piel)', BUZO = 'var(--mo-arebot-buzo)', HONDO = 'var(--mo-arebot-hondo)'
const linea = { fill: 'none', stroke: 'var(--mo-arebot-ojo)', strokeWidth: 1.7, strokeLinecap: 'round' } as const
const boca = { fill: 'none', stroke: 'var(--mo-arebot-boca)', strokeWidth: 1.7, strokeLinecap: 'round' } as const

function Ojos() {
  return (
    <g className="arebot-ojos" fill="var(--mo-arebot-ojo)">
      <ellipse cx="27" cy="30.5" rx="1.7" ry="2.1" /><ellipse cx="37" cy="30.5" rx="1.7" ry="2.1" />
      <path d="M25.4 29.5l-1.7-1M38.6 29.5l1.7-1" {...linea} strokeWidth={1.1} />
    </g>
  )
}

function Cara({ gesto }: { gesto: Gesto }) {
  const cejas = gesto === 'duda' ? 'M24.7 26.8q2-.9 4.2-.3M35.1 24.2q2.2-1.2 4.2 0' : gesto === 'contento' ? 'M24.7 25.4q2-1.4 4.2-.6M35.1 24.8q2.2-.8 4.2.6' : 'M24.7 26.3q2-1.3 4.2-.5M35.1 25.8q2.2-.8 4.2.5'
  return (
    <>
      <path d={cejas} fill="none" stroke={PELO} strokeWidth="1.2" strokeLinecap="round" />
      {gesto === 'contento' ? <path d="M24.8 31q2.2-3 4.4 0M34.8 31q2.2-3 4.4 0" {...linea} />
        : gesto === 'dormido' ? <path d="M24.8 30.2q2.2 1.8 4.4 0M34.8 30.2q2.2 1.8 4.4 0" {...linea} />
          : <Ojos />}
      {gesto === 'contento' ? <path d="M27.8 35.6q4.2 1.4 8.4 0q-.8 4.6-4.2 4.6t-4.2-4.6z" fill="var(--mo-arebot-boca)" />
        : <path d={gesto === 'duda' ? 'M29 38q1.5-1.5 3 0t3 0' : gesto === 'normal' ? 'M28.3 36.8q3.7 3.6 7.4 0' : 'M30.2 37.8h3.6'} {...boca} />}
      <g fill="var(--mo-arebot-rubor)" opacity=".38"><circle cx="23.7" cy="35" r="2.3" /><circle cx="40.3" cy="35" r="2.3" /></g>
    </>
  )
}

export function Arebot({ gesto = 'normal', size = 48, saluda = false }: { gesto?: Gesto; size?: number; saluda?: boolean }) {
  return (
    <svg className="arebot" data-gesto={gesto} viewBox="0 0 64 64" width={size} height={size} aria-hidden focusable="false">
      {/* La melena de atrás se mueve con la cabeza, pero queda detrás del buzo. */}
      <g className="arebot-cabeza"><path d="M32 8C19.5 8 14 16.5 14 28v11c0 5 2.5 8 6.5 8h23c4 0 6.5-3 6.5-8V28C50 16.5 44.5 8 32 8z" fill={PELO} /></g>
      {saluda && <g className="arebot-mano"><path d="M48 60q7-3 9-10" fill="none" stroke={BUZO} strokeWidth="6.5" strokeLinecap="round" /><circle cx="58" cy="46" r="4" fill={PIEL} /></g>}
      <path d="M28 42h8v9h-8z" fill="var(--mo-arebot-sombra)" />
      <path d="M10.6 64C12.5 53.5 21 49.5 32 49.5S51.5 53.5 53.4 64z" fill={BUZO} />
      <path d="M26.5 49.7q5.5 6 11 0z" fill={PIEL} />
      <g className="arebot-cabeza">
        <path d="M20 26c0-8 5-12.5 12-12.5S44 18 44 26v5c0 8-6 13.5-12 13.5S20 39 20 31z" fill={PIEL} />
        <Cara gesto={gesto} />
        <path d="M18.6 30C17 17 23 10.5 32 10.5S47 17 45.4 30c-1.6-3-2.7-6-3.2-10C36 21.5 28 21 24.5 17.5c-.6 5-2.8 9.5-5.9 12.5z" fill={PELO} />
        {/* Los auriculares. */}
        <path d="M14.5 30C14 15 21 7 32 7s18 8 17.5 23" fill="none" stroke={HONDO} strokeWidth="2.6" strokeLinecap="round" />
        <rect x="11.5" y="27" width="6" height="10.5" rx="3" fill={BUZO} /><rect x="46.5" y="27" width="6" height="10.5" rx="3" fill={BUZO} />
        <path d="M49.5 37c0 4.5-4 6.5-9.5 6.5" fill="none" stroke={HONDO} strokeWidth="1.7" strokeLinecap="round" />
        <circle className="arebot-micro" cx="39.5" cy="43.5" r="1.9" fill={HONDO} />
      </g>
    </svg>
  )
}

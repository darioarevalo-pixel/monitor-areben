'use client'

import { useSesion } from '@/components/SesionProvider'
import { useDatosMonitor } from '@/components/fundas/useDatosMonitor'
import { ReposicionZattia } from './ReposicionZattia'
import { color, Esqueleto, space } from '@/components/ui'

/**
 * Las dos marcas reponen según ventas (`ReposicionZattia` + `lib/reposicion/porVentas.ts`): Zattia
 * desde el 11-oct-2026 y BDI desde el 12-oct. La pantalla vieja de BDI (mínimo fijo por modelo y
 * topes por producto, `lib/reposicion/core.ts`) se sacó ese día; lo que quedaba vivo de su
 * configuración está en Configurar › Productos (`ConfigRepo.tsx`).
 */
export function Reposicion() {
  const { marca } = useSesion()
  const { datos } = useDatosMonitor()
  // Pantalla completa, como el POS (12-dic-2026): la barra oscura (`BarraRepo`) va de punta a punta y fija arriba.
  return (
    <div className="repo-pantalla">
      <style>{`
        .repo-pantalla { min-height: 100vh; box-sizing: border-box; background: ${color.bg}; padding: 0 ${space[4]}px ${space[6]}px; }
        .repo-pantalla .repo-top { margin: 0 -${space[4]}px ${space[4]}px; border-radius: 0; position: sticky; top: 0; z-index: 20; }
      `}</style>
      {datos ? <ReposicionZattia key={marca} allProductos={datos.allProductos ?? []} /> : <div style={{ paddingTop: space[4] }}><Esqueleto forma="tabla" filas={8} /></div>}
    </div>
  )
}

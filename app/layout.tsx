import { SesionProvider } from '@/components/SesionProvider'
// Orden importante: tokens (las vars) → kit (los primitivos, que las usan) → globals
// (el chrome del shell y lo que queda del CSS legacy, que se va vaciando por tanda).
import './tokens.css'
import '@/components/ui/kit.css'
import './globals.css'

export const metadata = {
  title: 'Monitor AREBEN SRL', // el mismo que `TITULO_BASE` (lib/ventana.ts)
  // Nombre bajo el ícono al agregarlo a la pantalla de inicio del iPhone
  // (el ícono sale solo de app/apple-icon.png).
  // 🔔 `capable` + el manifest: agregado a inicio, abre como app a pantalla completa. Es lo que
  // Apple exige para mandar avisos (Darío, 20-oct-2026); desde Safari común ⛔ se pueden pedir.
  appleWebApp: { title: 'Monitor', capable: true, statusBarStyle: 'default' },
  manifest: '/manifest.webmanifest',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body>
        <SesionProvider>{children}</SesionProvider>
      </body>
    </html>
  )
}

'use client'

import { useEffect, useState } from 'react'
import { leerRepoConfig } from '@/lib/reposicion/cfg'
import type { Marca } from '@/lib/nav.datos'

/**
 * **Solo online** (Darío, 8-dic-2026): en Zattia, todo lo APAGADO en Reposición se vende solo
 * online. Si queda stock en el local, el chequeo ⛔ lo pide colgar: lo manda al depósito.
 * Sale de la misma config que usa Reposición (`cfg.apagados`). Mientras carga, o si ⛔ se pudo
 * leer, es un conjunto vacío y el chequeo queda como antes. Stunned y BDI ⛔ lo usan.
 */
export function useSoloOnline(marca: Marca): Set<string> {
  const [ids, setIds] = useState<Set<string>>(() => new Set())
  useEffect(() => {
    if (marca !== 'zattia') return
    let vivo = true
    void leerRepoConfig(marca).then((c) => vivo && setIds(new Set(c.apagados.map(String))))
    return () => {
      vivo = false
    }
  }, [marca])
  return ids
}

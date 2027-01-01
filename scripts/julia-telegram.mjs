// Conecta el bot de Telegram con el monitor: le dice a Telegram a dónde avisar y qué comandos mostrar (Bruno, 31-dic-2026).
//
//   TELEGRAM_BOT_TOKEN=… TELEGRAM_SECRETO=… node scripts/julia-telegram.mjs conectar https://<dominio>
//   TELEGRAM_BOT_TOKEN=…                    node scripts/julia-telegram.mjs estado
//   TELEGRAM_BOT_TOKEN=…                    node scripts/julia-telegram.mjs desconectar
//
// 🔴 La clave y el secreto van por el ambiente (salen de Bitwarden), ⛔ por argumento ni escritos acá, y ⛔ se imprimen.
// ⚠️ `conectar` muestra el enlace del PRIMER alta: quien lo abre queda como el que revisa. Sirve una sola vez.
import { createHmac } from 'node:crypto'

const [, , verbo, base] = process.argv
const token = process.env.TELEGRAM_BOT_TOKEN, secreto = process.env.TELEGRAM_SECRETO
const salir = (m) => { console.error(m); process.exit(1) }
if (!token) salir('Falta TELEGRAM_BOT_TOKEN.')

async function tg(metodo, cuerpo = {}) {
  const r = await fetch(`https://api.telegram.org/bot${token}/${metodo}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) }).catch(() => salir(`${metodo}: sin respuesta`))
  const j = await r.json().catch(() => null)
  if (!j?.ok) salir(`${metodo}: ${j?.description ?? r.status}`)
  return j.result
}

if (verbo === 'conectar') {
  if (!/^https:\/\/[^/]+$/.test(base || '')) salir('Falta la dirección: https://<dominio>')
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(secreto || '')) salir('TELEGRAM_SECRETO: de 32 a 256 letras, números, «_» o «-».')
  const yo = await tg('getMe')
  if (!yo.can_read_all_group_messages) console.warn('⚠️ El modo privacidad está activo: en el grupo lee todo sólo si es administradora.')
  await tg('setWebhook', { url: `${base}/api/datos?recurso=julia-telegram`, secret_token: secreto, allowed_updates: ['message', 'callback_query'], max_connections: 10 })
  await tg('setMyCommands', { commands: [{ command: 'pendientes', description: 'Preguntas pendientes' }, { command: 'sistemas', description: 'Responsable de cada sistema' }], scope: { type: 'all_private_chats' } })
  console.log(`Conectada: @${yo.username}`)
  console.log(`Primer alta: https://t.me/${yo.username}?start=${createHmac('sha256', secreto).update('julia-alta').digest('hex').slice(0, 32)}`)
} else if (verbo === 'estado') {
  const w = await tg('getWebhookInfo')
  console.log({ direccion: w.url || '—', en_espera: w.pending_update_count, ultimo_error: w.last_error_message ?? '—' })
} else if (verbo === 'desconectar') {
  await tg('deleteWebhook')
  console.log('Desconectada.')
} else salir('Uso: conectar <https://dominio> · estado · desconectar')

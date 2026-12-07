import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { roomServer } from './rooms.mjs'

const filename = process.env.DATABASE_PATH || fileURLToPath(new URL('./data/rooms.sqlite', import.meta.url))
const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 18463)
mkdirSync(dirname(filename), { recursive: true })
roomServer(filename).listen(port, host, () => {
  console.log('985记分房间服务已就绪', host, port)
})

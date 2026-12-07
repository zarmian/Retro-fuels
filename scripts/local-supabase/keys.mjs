// Prints the anon and service keys for the local test copy of Supabase (signed with its test secret).
import { createHmac } from 'node:crypto'

const secret = process.argv[2]
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const sign = (payload) => {
  const head = b64({ alg: 'HS256', typ: 'JWT' })
  const body = b64({ iss: 'supabase-local', iat: 1700000000, exp: 4100000000, ...payload })
  return `${head}.${body}.${createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url')}`
}
console.log(`ANON_KEY=${sign({ role: 'anon' })}`)
console.log(`SERVICE_KEY=${sign({ role: 'service_role' })}`)

// The FinanceFlow files the Timed out model depends on, shared by the build and its tests.
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
export const GATEWAY = 'backend/api-gateway/src/main/'
export const FALLBACK = GATEWAY+'java/com/financeflow/gateway/controller/FallbackController.java'
export const PAGE = 'frontend/src/pages/Transfer.tsx'
export const CLIENT = 'frontend/src/services/api.ts'

export function gatewayFiles() {
  const read = path => readFileSync(root+path, 'utf8').replaceAll('\r\n', '\n')
  const list = folder => execFileSync('git', ['ls-files', '--', folder], { cwd:root, encoding:'utf8' }).split('\n').filter(Boolean)
  const gateway = list(GATEWAY), resources = gateway.filter(path => path.includes('/resources/'))
  return {
    application:read(GATEWAY+'resources/application.yml'),
    profiles:resources.filter(path => /application-\w+\.yml$/.test(path)).map(read),
    fallback:read(FALLBACK), page:read(PAGE), client:read(CLIENT),
    java:gateway.filter(path => path.endsWith('.java')).map(read),
    transactions:list('backend/transaction-service/src/main/').filter(path => /\.(?:java|yml|properties)$/.test(path)).map(read)
  }
}

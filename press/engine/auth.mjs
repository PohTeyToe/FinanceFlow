// Signed out runs auth-service's sign-in, refresh and sign-out bodies in the browser. Again runs its sign-up.
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const read = path => readFileSync('../../'+path, 'utf8').replaceAll('\r\n', '\n')
const lineOf = (text, index) => text.slice(0, index).split('\n').length
const service = 'backend/auth-service/src/main/java/com/financeflow/auth/service/AuthService.java'
const client = 'frontend/src/services/api.ts'

// One lifetime from auth-service's own settings, in minutes.
function minutes(yml, name) {
  const [, millis] = new RegExp('^  '+name+': (\\d+)(?:\\s|$)', 'm').exec(yml) ?? []
  if (!millis || millis % 60000) throw Error('Review '+name+' in auth-service before changing the timeline.')
  return millis / 60000
}

export function prepareAuth(output) {
  const source = read(service)
  const slice = (from, to) => {
    const start = source.indexOf('    '+from), end = source.indexOf(to, start)
    if (start < 0 || end < 0) throw Error('AuthService changed shape. Review the session adapter.')
    return { start, end, text:source.slice(start, end) }
  }
  const entrance = slice('@Transactional\n    public AuthResponse register(', '    public UserDto getCurrentUser(')
  const respond = slice('private AuthResponse generateAuthResponse(', '\n}\n')
  const refreshAt = source.indexOf('    public AuthResponse refreshToken(')
  const refreshEnd = source.indexOf('\n    }\n', refreshAt)
  // Each method is one transaction, so a refresh can't hand out a token without dropping the old one.
  for (const name of ['register', 'login', 'refreshToken', 'logout']) {
    if (!new RegExp('@Transactional\\n    public \\w+ '+name+'\\(').test(entrance.text)) throw Error(name+' is no longer one transaction. Review the session adapter.')
  }
  // The adapter writes these queries by hand, so they have to say what it does.
  const queries = read('backend/auth-service/src/main/java/com/financeflow/auth/repository/RefreshTokenRepository.java')
  for (const query of [
    '@Query("UPDATE RefreshToken rt SET rt.revoked = true WHERE rt.user.id = :userId")\n    void revokeAllUserTokens(',
    '@Query("DELETE FROM RefreshToken rt WHERE rt.user.id = :userId")\n    void deleteAllUserTokens('
  ]) if (!queries.includes(query)) throw Error('A refresh token query changed. Review the session adapter.')
  // Access tokens stand on their signature, type and expiry. Nothing outside auth-service may look one up.
  const others = execFileSync('git', ['ls-files', '--', '../../backend/*/src/main/java/**/*.java'], { encoding:'utf8' })
    .split('\n').filter(path => path && !path.includes('/auth-service/'))
  const checks = others.filter(path => /\/(?:Jwt\w+|SecurityConfig)\.java$/.test(path))
  const known = /^(?:JwtService|JwtConfig|RouteConfig|SecretKey|String)$/
  const asks = checks.filter(path => [...readFileSync(path, 'utf8').matchAll(/^    private (?:final )?([\w<>]+) \w+;/gm)]
    .some(([, type]) => !known.test(type)))
  const lookups = others.filter(path => asks.includes(path) || /refresh_?token|revoked|(?:deny|block|black)_?list/i.test(
    readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')))
  if (!checks.length || lookups.length) throw Error('Review how access tokens are checked. '+lookups.join(', '))

  const stub = text => text.replace('import java.util.UUID;', 'import press.UUID;')
    .replace('import java.time.Instant;', 'import press.Instant;')
    .replace('import org.springframework.http.HttpStatus;', 'import press.HttpStatus;')
    .replace('import org.hibernate.annotations.CreationTimestamp;\n', '').replace('    @CreationTimestamp\n', '')
    // The web layer checks a form before the service sees it, and the page always sends the same good one.
    .replace(/^import (?:jakarta\.validation|com\.fasterxml|java\.nio).*\n/gm, '').replace(/^    @(?:NotBlank|Email|Size|Pattern)\b.*\n/gm, '').replace(/\n    @JsonIgnore\n[\s\S]*?\n    }\n/, '')
  for (const path of ['model/RefreshToken', 'dto/AuthResponse', 'dto/UserDto', 'dto/LoginRequest', 'dto/RegisterRequest', 'dto/RefreshTokenRequest', 'exception/AuthException', 'exception/UserAlreadyExistsException']) {
    writeFileSync(output+path.split('/')[1]+'.java', stub(read('backend/auth-service/src/main/java/com/financeflow/auth/'+path+'.java')))
  }
  for (const name of ['User', 'Instant', 'HttpStatus']) writeFileSync(output+name+'.java', readFileSync('auth/'+name+'.java', 'utf8'))
  const methods = (entrance.text+respond.text).replaceAll('    @Transactional\n', '')
  writeFileSync(output+'Sessions.java', readFileSync('auth/Sessions.java.in', 'utf8').replace('// AUTH_METHODS', () => methods))

  const yml = read('backend/auth-service/src/main/resources/application.yml')
  const access = minutes(yml, 'access-token-expiration'), refresh = minutes(yml, 'refresh-token-expiration')
  // The timeline moves in quarter hours and has to reach past the first access token.
  if (access % 15 || access < 30 || access > 120 || refresh <= 240) throw Error('Token lifetimes changed. Review the Signed out timeline.')
  const front = read(client)
  const interceptor = front.indexOf('api.interceptors.response.use(')
  writeFileSync('target/auth.json', JSON.stringify({
    accessMinutes:access, refreshMinutes:refresh,
    service, refreshStart:lineOf(source, refreshAt), refreshEnd:lineOf(source, refreshEnd) + 1,
    client, clientStart:lineOf(front, interceptor), clientEnd:lineOf(front, front.indexOf('\n);', interceptor)) + 1
  }))
}

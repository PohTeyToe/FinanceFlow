// Fib runs the assistant's receipt check in the browser, from the model's answer to what the customer gets.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const assistant = 'backend/assistant-service/src/main/java/com/financeflow/assistant/'
const paths = { service:'chat/AssistantService.java', context:'chat/RunContext.java', tools:'chat/AssistantTools.java',
  recorder:'chat/RecordingToolCallback.java', controller:'chat/ChatController.java', trace:'trace/RunTrace.java', checker:'guard/CitationChecker.java' }

export const answerFiles = () => Object.fromEntries(Object.entries(paths).map(([name, path]) =>
  [name, readFileSync(root+assistant+path, 'utf8').replaceAll('\r\n', '\n')]))

const squeeze = text => text.replace(/\s+/g, ' ')
const lineOf = (text, index) => text.slice(0, index).split('\n').length

export function readAnswers(files) {
  const changed = what => Error(what+' changed. Review the Fib adapter.')
  const slice = (source, from, to, what) => {
    const start = source.indexOf(from), end = source.indexOf(to, start)
    if (start < 0 || end < 0) throw changed(what)
    return { start, end:end + to.length, text:source.slice(start, end + to.length) }
  }
  const has = (source, parts, what) => { for (const part of parts) if (squeeze(source).split(part).length !== 2) throw changed(what) }

  const chat = slice(files.service, '    public RunTrace chat(', '\n    }\n', 'The chat request').text
  const check = slice(files.service, '        String draft = text(response);\n', '        cited.decisions().forEach(ctx::addGuard);\n', 'The receipt check')
  if (!chat.includes(check.text)) throw changed('The receipt check')
  // What comes before and after the check: the answer straight from the model, then out as the check left it.
  const around = squeeze(chat.replace(check.text, '')).trim()
  if (!/\.toolCallbacks\(toolsFor\(ctx\)\) \.advisors\([^;]*\) \.call\(\) \.chatResponse\(\); String model = /.test(around)
      || !around.endsWith('ctx.steps(), cited.answer(), cited.citations(), null); recorder.write(trace); return trace; }')) throw changed('The chat request')
  const revise = slice(files.service, '    private ChatResponse revise(', '\n    }\n', 'The second try').text
  if (/tool(?:s|Names|Callbacks)\(/.test(revise) || !revise.includes('AssistantMessage.builder().content(draft)')) throw changed('The second try')
  // A receipt counts once a lookup returned it, and an ID is known once a tool or the customer said it.
  has(files.tools, ['private Map<String, Object> row(Transaction t) { ctx.transactionReturned(t.id());', 'r.put("id", t.id());',
    'List<Map<String, Object>> rows = result.content().stream().map(this::row).toList();'], 'What a lookup returns')
  if (files.tools.split('ctx.transactionReturned(').length !== 2) throw changed('What a lookup returns')
  has(files.recorder, ['ctx.toolReturned(getToolDefinition().name(), result);'], 'What a lookup returns')
  // Every receipt and note passes through this class, and any method in it could drop one. After reviewing a change, put the new hash here.
  const remembers = createHash('sha256').update(squeeze(files.context.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, ''))).digest('hex')
  if (remembers !== 'adeef0099e234ec1f02c3ea620bdfd40f51db3e44ea32660c0be074b6f92db54') throw Error(changed('What a request remembers').message+' RunContext.java is now '+remembers+'.')
  has(files.controller, ['new ChatResponseBody(t.id(), t.backend(), t.model(), t.answer(), t.citations(),', 't.stepsOf(RunTrace.GuardStep.class).stream() .map(s -> new GuardView(s.rule(), s.decision().name(), s.reason())).toList(),',
    'return ResponseEntity.ok(ChatResponseBody.from(assistant.chat(user, request.message(), request.title())));'], 'The reply')
  has(files.trace, ['public static GuardStep of(GuardDecision d) { return new GuardStep(d.rule(), d.decision(), d.reason()); }',
    'public <T extends Step> List<T> stepsOf(Class<T> type) { List<T> out = new ArrayList<>(); for (Step s : steps) { if (type.isInstance(s)) { out.add(type.cast(s)); } } return out; }'], 'The reply')
  const known = slice(files.context, '    public synchronized Set<UUID> knownIds() {', '\n    }\n', 'What a request remembers').text.replace('synchronized ', '')
  const rule = slice(files.checker, '    public static Result check(', '\n    }\n', 'The receipt check')
  return {
    check:check.text, known,
    facts:{ checker:assistant+paths.checker, checkerStart:lineOf(files.checker, rule.start), checkerEnd:lineOf(files.checker, rule.end) - 1,
      service:assistant+paths.service, serviceStart:lineOf(files.service, check.start), serviceEnd:lineOf(files.service, check.end) - 1 }
  }
}

export function prepareAnswers(output) {
  const files = answerFiles(), { check, known, facts } = readAnswers(files)
  // TeaVM's Matcher only appends to a StringBuffer, which holds the same text.
  const buffer = '        StringBuilder out = new StringBuilder();\n'
  if (files.checker.split(buffer).length !== 2) throw Error('The receipt check changed. Review the Fib adapter.')
  writeFileSync(output+'CitationChecker.java', files.checker.replace('import java.util.UUID;', 'import press.UUID;').replace(buffer, buffer.replaceAll('StringBuilder', 'StringBuffer')))
  writeFileSync(output+'Answers.java', readFileSync('fib/Answers.java.in', 'utf8').replace('// KNOWN_IDS', () => known).replace('// CHECK', () => check))
  writeFileSync('target/fib.json', JSON.stringify(facts))
}

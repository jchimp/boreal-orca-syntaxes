// The rules Orca applies to a plugin's grammars and language configurations when it loads them,
// mirrored so a sync fails here and not silently in Orca. Taken from the Orca 1.4.284 bundle,
// chunk plugin-artifact-validation (parsePluginGrammarArtifact, parsePluginLanguageConfiguration,
// validatePluginGrammarIncludes). `orca plugin validate` checks none of them.

import { isRecord } from './languages.ts'

export type Grammar = Record<string, unknown> & {
  scopeName: string
  patterns: unknown[]
  repository: Record<string, unknown>
}

const GRAMMAR_MAX_BYTES = 1024 * 1024
const CONFIGURATION_MAX_BYTES = 64 * 1024
const MAX_DEPTH = 64
const MAX_NODES = 100_000
const MAX_PATTERNS = 10_000
const MAX_REGEX = 65_536
const MAX_NAME = 1024
const REPOSITORY_KEY = /^[A-Za-z0-9_.-]{1,128}$/
const CAPTURE_KEY = /^(?:0|[1-9][0-9]{0,2})$/
const INCLUDE =
  /^(?:\$self|\$base|#[A-Za-z0-9_.-]+|[A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)+(?:#[A-Za-z0-9_.-]+)?)$/
// Orca's printable-text rule for comment markers and pairs.
const PRINTABLE = /^[^\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]+$/u
const CAPTURE_FIELDS = ['captures', 'beginCaptures', 'endCaptures', 'whileCaptures'] as const

/** Parses JSON within Orca's size, depth and node limits. */
function parseLimited(text: string, maxBytes: number): unknown {
  const bytes = Buffer.byteLength(text)
  if (bytes > maxBytes) throw new Error(`${bytes} bytes, over ${maxBytes}`)
  const value: unknown = JSON.parse(text)
  const stack: Array<{ value: unknown; depth: number }> = [{ value, depth: 0 }]
  let nodes = 0
  for (let item = stack.pop(); item; item = stack.pop()) {
    if (++nodes > MAX_NODES || item.depth > MAX_DEPTH) {
      throw new Error('nested too deeply or too large')
    }
    if (typeof item.value === 'object' && item.value !== null) {
      for (const child of Object.values(item.value)) stack.push({ value: child, depth: item.depth + 1 })
    }
  }
  return value
}

function checkRule(rule: unknown, where: string, problems: string[]): void {
  if (!isRecord(rule)) {
    problems.push(`${where}: rule is not an object`)
    return
  }
  for (const key of ['match', 'begin', 'end', 'while', 'comment'] as const) {
    const v = rule[key]
    if (v !== undefined && (typeof v !== 'string' || v.length > MAX_REGEX)) {
      problems.push(`${where}.${key}: not a string of at most ${MAX_REGEX} characters`)
    }
  }
  for (const key of ['name', 'contentName'] as const) {
    const v = rule[key]
    if (v !== undefined && (typeof v !== 'string' || v.length > MAX_NAME)) {
      problems.push(`${where}.${key}: not a string of at most ${MAX_NAME} characters`)
    }
  }
  if (rule.include !== undefined && (typeof rule.include !== 'string' || !INCLUDE.test(rule.include))) {
    problems.push(`${where}.include: ${JSON.stringify(rule.include)} is not an include Orca accepts`)
  }
  if (rule.patterns !== undefined) {
    if (!Array.isArray(rule.patterns) || rule.patterns.length > MAX_PATTERNS) {
      problems.push(`${where}.patterns: not a list of at most ${MAX_PATTERNS}`)
    } else {
      rule.patterns.forEach((r, i) => checkRule(r, `${where}.patterns[${i}]`, problems))
    }
  }
  if (rule.repository !== undefined) checkRepository(rule.repository, `${where}.repository`, problems)
  for (const field of CAPTURE_FIELDS) {
    const captures = rule[field]
    if (captures === undefined) continue
    if (!isRecord(captures)) {
      problems.push(`${where}.${field}: not an object`)
      continue
    }
    for (const [key, r] of Object.entries(captures)) {
      if (!CAPTURE_KEY.test(key)) problems.push(`${where}.${field}: key ${key} is not 0 to 999`)
      checkRule(r, `${where}.${field}.${key}`, problems)
    }
  }
}

function checkRepository(repository: unknown, where: string, problems: string[]): void {
  if (!isRecord(repository)) {
    problems.push(`${where}: not an object`)
    return
  }
  for (const [key, r] of Object.entries(repository)) {
    if (!REPOSITORY_KEY.test(key)) problems.push(`${where}: key ${JSON.stringify(key)} is refused`)
    checkRule(r, `${where}.${key}`, problems)
  }
}

/** Checks one grammar file. Returns the grammar if it parsed, for the include check. */
export function checkGrammar(
  id: string,
  text: string,
  scopeName: string,
  problems: string[]
): Grammar | null {
  let value: unknown
  try {
    value = parseLimited(text, GRAMMAR_MAX_BYTES)
  } catch (error) {
    problems.push(`${id}: grammar ${(error as Error).message}`)
    return null
  }
  if (!isRecord(value) || !Array.isArray(value.patterns)) {
    problems.push(`${id}: grammar has no patterns list`)
    return null
  }
  if (value.scopeName !== scopeName) {
    problems.push(`${id}: grammar scope ${String(value.scopeName)} is not ${scopeName}`)
  }
  const before = problems.length
  value.patterns.forEach((r, i) => checkRule(r, `${id}.patterns[${i}]`, problems))
  checkRepository(value.repository ?? {}, `${id}.repository`, problems)
  if (problems.length > before) return null
  return { ...value, scopeName, patterns: value.patterns, repository: isRecord(value.repository) ? value.repository : {} }
}

/** Every `#name` include must resolve in an enclosing repository, and every
 *  `scope#name` include in a grammar of this plugin. An include of a scope the plugin does not
 *  have is allowed (it matches nothing). */
export function checkIncludes(grammars: readonly Grammar[], problems: string[]): void {
  type Scope = { repository: Record<string, unknown>; parent: Scope | null }
  const byScope = new Map(grammars.map((g) => [g.scopeName, g]))
  const inScope = (scope: Scope | null, name: string): boolean => {
    for (let s = scope; s; s = s.parent) if (Object.hasOwn(s.repository, name)) return true
    return false
  }
  for (const grammar of grammars) {
    const top: Scope = { repository: grammar.repository, parent: null }
    const stack: Array<{ rule: Record<string, unknown>; scope: Scope }> = [
      { rule: { patterns: grammar.patterns }, scope: top },
      ...Object.values(grammar.repository).filter(isRecord).map((rule) => ({ rule, scope: top }))
    ]
    for (let item = stack.pop(); item; item = stack.pop()) {
      const { rule } = item
      const scope: Scope = isRecord(rule.repository)
        ? { repository: rule.repository, parent: item.scope }
        : item.scope
      const include = rule.include
      if (typeof include === 'string' && include !== '$self' && include !== '$base') {
        const [scopeName = '', name] = include.split('#')
        const target = scopeName ? byScope.get(scopeName) : grammar
        const ok = !target || !name || (scopeName ? Object.hasOwn(target.repository, name) : inScope(scope, name))
        if (!ok) problems.push(`${grammar.scopeName}: include ${include} does not resolve`)
      }
      const children: unknown[] = [
        ...(Array.isArray(rule.patterns) ? rule.patterns : []),
        ...CAPTURE_FIELDS.flatMap((f) => (isRecord(rule[f]) ? Object.values(rule[f]) : []))
      ]
      for (const child of children) if (isRecord(child)) stack.push({ rule: child, scope })
      if (isRecord(rule.repository)) {
        for (const child of Object.values(rule.repository)) {
          if (isRecord(child)) stack.push({ rule: child, scope })
        }
      }
    }
  }
}

/** Checks a language configuration. Orca drops invalid parts without an error; here they fail,
 *  so nothing in the file is ignored. */
export function checkConfiguration(id: string, text: string, problems: string[]): void {
  let value: unknown
  try {
    value = parseLimited(text, CONFIGURATION_MAX_BYTES)
  } catch (error) {
    problems.push(`${id}: configuration ${(error as Error).message}`)
    return
  }
  if (!isRecord(value)) {
    problems.push(`${id}: configuration is not an object`)
    return
  }
  const text8 = (v: unknown, max: number): boolean =>
    typeof v === 'string' && v.length <= max && PRINTABLE.test(v)
  for (const key of Object.keys(value)) {
    if (!['comments', 'brackets', 'autoClosingPairs', 'surroundingPairs'].includes(key)) {
      problems.push(`${id}: configuration key ${key} is not used by Orca`)
    }
  }
  if (isRecord(value.comments)) {
    const { lineComment, blockComment } = value.comments
    if (lineComment !== undefined && !text8(lineComment, 128)) {
      problems.push(`${id}: lineComment is refused`)
    }
    if (
      blockComment !== undefined &&
      !(Array.isArray(blockComment) && blockComment.length === 2 && blockComment.every((v) => text8(v, 128)))
    ) {
      problems.push(`${id}: blockComment is refused`)
    }
  }
  if (Array.isArray(value.brackets)) {
    value.brackets.forEach((b, i) => {
      if (!(Array.isArray(b) && b.length === 2 && b.every((v) => text8(v, 128)))) {
        problems.push(`${id}: brackets[${i}] is refused`)
      }
    })
  }
  for (const key of ['autoClosingPairs', 'surroundingPairs'] as const) {
    const pairs = value[key]
    if (pairs === undefined) continue
    if (!Array.isArray(pairs) || pairs.length > 64) {
      problems.push(`${id}: ${key} is not a list of at most 64`)
      continue
    }
    pairs.forEach((p, i) => {
      if (!(isRecord(p) && text8(p.open, 8) && text8(p.close, 8))) {
        problems.push(`${id}: ${key}[${i}] is refused`)
      }
    })
  }
}

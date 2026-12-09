// Copies the grammars in tools/languages.ts from a VS Code install into syntaxes/, writes an
// Orca language configuration for each, and rewrites `contributes.syntaxes` in orca-plugin.json.
//
//   node tools/sync.ts [--source <VS Code resources/app/extensions>]   copy, check, write
//   node tools/sync.ts --check                                         check the files in syntaxes/
//
// Every grammar is checked against the rules Orca applies when it loads a plugin. `orca plugin
// validate` does not apply them, and one failing grammar makes Orca refuse all of them.

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { checkConfiguration, checkGrammar, checkIncludes, type Grammar } from './orca-rules.ts'
import { isRecord, LANGUAGES, type Language } from './languages.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const MANIFEST = path.join(ROOT, 'orca-plugin.json')

type Pair = { open: string; close: string }

/** The VS Code install with the highest version under %LOCALAPPDATA%\Programs\Microsoft VS Code
 *  (Windows). The updater keeps old versions next to the new one. */
function defaultSource(): string {
  const base = path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Microsoft VS Code')
  const versionKey = (v: string): number[] => v.split('.').map((n) => Number.parseInt(n, 10) || 0)
  const compare = (a: number[], b: number[]): number => {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const d = (b[i] ?? 0) - (a[i] ?? 0)
      if (d !== 0) return d
    }
    return 0
  }
  const installs = existsSync(base)
    ? readdirSync(base).flatMap((dir) => {
        const app = path.join(base, dir, 'resources', 'app')
        const pkg = path.join(app, 'package.json')
        if (!existsSync(pkg)) return []
        const version = (readJson(pkg) as { version?: string }).version ?? '0'
        return [{ extensions: path.join(app, 'extensions'), version: versionKey(version) }]
      })
    : []
  installs.sort((a, b) => compare(a.version, b.version))
  const found = installs[0]
  if (!found) {
    throw new Error('no VS Code install found; pass --source <VS Code resources/app/extensions>')
  }
  return found.extensions
}

/** Parses JSON with comments and trailing commas, as VS Code writes its configuration files. */
function parseJsonc(text: string): unknown {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '"') {
      let j = i + 1
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1
      out += text.slice(i, j + 1)
      i = j
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++
      out += '\n'
    } else if (c === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2) + 1
    } else {
      out += c
    }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'))
}

function readJson(file: string, jsonc = false): unknown {
  try {
    const text = readFileSync(file, 'utf8')
    return jsonc ? parseJsonc(text) : JSON.parse(text)
  } catch (error) {
    throw new Error(`cannot read ${file}: ${(error as Error).message}`)
  }
}

function toPair(value: unknown): Pair | null {
  if (Array.isArray(value) && typeof value[0] === 'string' && typeof value[1] === 'string') {
    return { open: value[0], close: value[1] }
  }
  if (isRecord(value) && typeof value.open === 'string' && typeof value.close === 'string') {
    return { open: value.open, close: value.close }
  }
  return null
}

/** VS Code's language configuration in Orca's shape. Orca takes pairs as {open, close} only
 *  (no `notIn`), and drops a pair that contains a line break, such as PowerShell's here-string. */
function orcaConfiguration(vscode: unknown): Record<string, unknown> {
  if (!isRecord(vscode)) throw new Error('language configuration is not a JSON object')
  const pairs = (key: string): Pair[] | undefined =>
    Array.isArray(vscode[key])
      ? (vscode[key] as unknown[])
          .map(toPair)
          .filter((p): p is Pair => p !== null && !/[\r\n]/.test(p.open + p.close))
      : undefined
  const config: Record<string, unknown> = {}
  if (isRecord(vscode.comments)) config.comments = vscode.comments
  if (Array.isArray(vscode.brackets)) config.brackets = vscode.brackets
  const autoClosingPairs = pairs('autoClosingPairs')
  if (autoClosingPairs) config.autoClosingPairs = autoClosingPairs
  const surroundingPairs = pairs('surroundingPairs')
  if (surroundingPairs) config.surroundingPairs = surroundingPairs
  return config
}

function configurationPath(lang: Language): string {
  return `syntaxes/${lang.id}-language-configuration.json`
}

function json(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`
}

function main(): void {
  const { values } = parseArgs({
    options: { source: { type: 'string' }, check: { type: 'boolean', default: false } }
  })
  const problems: string[] = []
  const files = new Map<string, string>()
  const grammars: Grammar[] = []

  const source = values.check ? '' : path.resolve(values.source ?? defaultSource())
  if (!values.check) console.log(`source: ${source}`)

  for (const lang of LANGUAGES) {
    let grammarText: string
    let configText: string
    if (values.check) {
      grammarText = readFileSync(path.join(ROOT, lang.grammar), 'utf8')
      configText = readFileSync(path.join(ROOT, configurationPath(lang)), 'utf8')
    } else {
      const dir = path.join(source, lang.extension)
      const grammar = readJson(path.join(dir, lang.grammar))
      if (!isRecord(grammar)) throw new Error(`${lang.id}: grammar is not a JSON object`)
      for (const patch of lang.patches ?? []) {
        if (patch.apply(grammar) === 0) {
          problems.push(`${lang.id}: patch no longer applies, remove it: ${patch.reason}`)
        }
      }
      grammarText = json(grammar)
      configText = json(orcaConfiguration(readJson(path.join(dir, 'language-configuration.json'), true)))
    }
    const grammar = checkGrammar(lang.id, grammarText, lang.scopeName, problems)
    if (grammar) grammars.push(grammar)
    checkConfiguration(lang.id, configText, problems)
    files.set(lang.grammar, grammarText)
    files.set(configurationPath(lang), configText)
    const version = grammar && typeof grammar.version === 'string' ? grammar.version : 'no version'
    console.log(`${lang.id}: ${Buffer.byteLength(grammarText)} bytes, ${version}`)
  }
  checkIncludes(grammars, problems)

  if (problems.length > 0) {
    console.error(`\n${problems.length} problem(s), nothing written:`)
    for (const p of problems) console.error(`  ${p}`)
    process.exit(1)
  }
  if (values.check) {
    console.log('check passed')
    return
  }

  const manifest = readJson(MANIFEST)
  if (!isRecord(manifest) || !isRecord(manifest.contributes)) {
    throw new Error('orca-plugin.json has no contributes object')
  }
  manifest.contributes.syntaxes = LANGUAGES.map((lang) => ({
    id: lang.id,
    title: lang.title,
    scopeName: lang.scopeName,
    path: lang.grammar,
    configuration: configurationPath(lang),
    extensions: lang.extensions,
    ...(lang.filenames ? { filenames: lang.filenames } : {})
  }))
  files.set('orca-plugin.json', json(manifest))
  for (const [file, text] of files) writeFileSync(path.join(ROOT, file), text)
  console.log(`wrote ${files.size} files`)
}

try {
  main()
} catch (error) {
  console.error(`error: ${(error as Error).message}`)
  process.exit(1)
}

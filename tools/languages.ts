// The languages this plugin adds, and where each grammar comes from in a VS Code install
// (resources/app/extensions/<extension>). File extensions and names are VS Code's own.

export type Patch = {
  /** Why the grammar needs it. */
  reason: string
  /** Changes the parsed grammar. Returns how many places it changed; 0 fails the sync, so a
   *  patch that upstream made unneeded is noticed and removed. */
  apply: (grammar: Record<string, unknown>) => number
}

export type Language = {
  id: string
  title: string
  scopeName: string
  /** Folder under resources/app/extensions. */
  extension: string
  /** Grammar file inside that folder. */
  grammar: string
  extensions: readonly string[]
  filenames?: readonly string[]
  patches?: readonly Patch[]
}

/** Removes every `{ "include": "<include>" }` rule from the grammar. */
function dropInclude(include: string): Patch['apply'] {
  return (grammar) => {
    let removed = 0
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) {
        for (let i = node.length - 1; i >= 0; i--) {
          const item: unknown = node[i]
          if (isRecord(item) && item.include === include && Object.keys(item).length === 1) {
            node.splice(i, 1)
            removed++
          } else {
            walk(item)
          }
        }
      } else if (isRecord(node)) {
        Object.values(node).forEach(walk)
      }
    }
    walk(grammar)
    return removed
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export const LANGUAGES: readonly Language[] = [
  {
    id: 'rust',
    title: 'Rust',
    scopeName: 'source.rust',
    extension: 'rust',
    grammar: 'syntaxes/rust.tmLanguage.json',
    extensions: ['.rs']
  },
  {
    id: 'csharp',
    title: 'C#',
    scopeName: 'source.cs',
    extension: 'csharp',
    grammar: 'syntaxes/csharp.tmLanguage.json',
    extensions: ['.cs', '.csx', '.cake']
  },
  {
    id: 'python',
    title: 'Python',
    scopeName: 'source.python',
    extension: 'python',
    grammar: 'syntaxes/MagicPython.tmLanguage.json',
    extensions: ['.py', '.rpy', '.pyw', '.cpy', '.gyp', '.gypi', '.pyi', '.ipy', '.pyt'],
    filenames: ['SConstruct', 'SConscript']
  },
  {
    id: 'powershell',
    title: 'PowerShell',
    scopeName: 'source.powershell',
    extension: 'powershell',
    grammar: 'syntaxes/powershell.tmLanguage.json',
    extensions: ['.ps1', '.psm1', '.psd1', '.pssc', '.psrc']
  },
  {
    id: 'shellscript',
    title: 'Shell Script',
    scopeName: 'source.shell',
    extension: 'shellscript',
    grammar: 'syntaxes/shell-unix-bash.tmLanguage.json',
    // VS Code's list less '.Xsession': Orca matches extensions without case, and refuses the
    // duplicate of '.xsession'.
    extensions: [
      '.sh', '.bash', '.bashrc', '.bash_aliases', '.bash_profile', '.bash_login', '.ebuild',
      '.eclass', '.profile', '.bash_logout', '.xprofile', '.xsession', '.xsessionrc',
      '.zsh', '.zshrc', '.zprofile', '.zlogin', '.zlogout', '.zshenv',
      '.zsh-theme', '.fish', '.ksh', '.csh', '.cshrc', '.tcshrc', '.yashrc', '.yash_profile'
    ],
    filenames: [
      'APKBUILD', 'PKGBUILD', '.envrc', '.hushlogin', 'zshrc', 'zshenv', 'zlogin', 'zprofile',
      'zlogout', 'bashrc_Apple_Terminal', 'zshrc_Apple_Terminal'
    ],
    patches: [
      {
        reason:
          '`line_comment` includes `#line_continuation_character`, which the grammar never ' +
          'defines. VS Code ignores it; Orca refuses every grammar in the plugin.',
        apply: dropInclude('#line_continuation_character')
      },
      {
        reason:
          'A rule includes `#arithmetic_dollar`, which the grammar never defines. VS Code ' +
          'ignores it; Orca refuses every grammar in the plugin.',
        apply: dropInclude('#arithmetic_dollar')
      }
    ]
  }
]

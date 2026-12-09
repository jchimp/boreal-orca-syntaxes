# Boreal Syntaxes for Orca

VS Code's TextMate grammars for Rust, C#, Python, PowerShell and shell scripts, as a plugin for
[Orca](https://github.com/stablyai/orca). With it, an Orca theme colors these languages the way
the same theme does in VS Code. It is made for the
[Boreal theme](https://github.com/jchimp/boreal-orca-theme), but works with any theme.

The plugin is content only: no code runs in Orca.

## Why

A grammar splits code into tokens and gives each a TextMate scope, such as
`entity.name.function.rust`. A theme's `tokenColors` gives each scope a color.

Orca's editor colors most languages with Monaco's basic tokenizers. These know only a few kinds of
token. In Rust, for example, every name is `identifier` and every built-in type is `keyword`, so a
function name, a type and a macro get the same color whatever the theme says. This plugin gives
Orca the grammars VS Code uses, so these scopes exist and the theme's colors apply.

| Language | Files | VS Code extension | Source |
|---|---|---|---|
| Rust | `.rs` | `rust` | [rust-syntax](https://github.com/dustypomerleau/rust-syntax) |
| C# | `.cs` `.csx` `.cake` | `csharp` | [csharp-tmLanguage](https://github.com/dotnet/csharp-tmLanguage) |
| Python | `.py` `.pyi` `.pyw` and others | `python` | [MagicPython](https://github.com/MagicStack/MagicPython) |
| PowerShell | `.ps1` `.psm1` `.psd1` `.pssc` `.psrc` | `powershell` | [EditorSyntax](https://github.com/PowerShell/EditorSyntax) |
| Shell Script | `.sh` `.bash` `.zsh` and others | `shellscript` | [better-shell-syntax](https://github.com/jeff-hykin/better-shell-syntax) |

The exact file extensions and names are in `orca-plugin.json`. They are VS Code's lists.

### Not possible

Orca does not let a plugin replace the grammar for TypeScript, JavaScript, JSON, CSS, SCSS, Less,
HTML or Markdown.

### Differences from VS Code

- **No semantic colors.** Language servers such as rust-analyzer, Pylance and the C# extension add
  semantic colors on top of the grammar. Orca does not support semantic tokens, so the result
  matches VS Code with the language server off.
- **Auto-closing quotes everywhere.** VS Code does not auto-close a quote inside a string or
  comment (`notIn`). Orca has no such setting, so the plugin drops it. PowerShell's here-string
  pairs (`@'` and `@"`) are dropped, because Orca refuses a pair with a line break.
- **Shell grammar patched.** It includes two rules that it never defines:
  `#line_continuation_character` and `#arithmetic_dollar`. VS Code ignores them; Orca refuses
  every grammar in the plugin. The sync removes the two includes (`tools/languages.ts`).
- **Every theme.** Orca uses these grammars for every theme while the plugin is enabled.

## Install

Needs the Orca CLI (see the
[Boreal theme README](https://github.com/jchimp/boreal-orca-theme#install) for PATH on Windows).
Pick one:

- **Development folder (this machine).** Orca reads the folder in place.

  ```sh
  orca plugin dev load .
  ```

  To remove it: `orca plugin dev unload .`

- **From GitHub** (needs a `vX.Y.Z` release tag):

  ```sh
  orca plugin install jchimp/boreal-orca-syntaxes
  ```

Do not use `orca plugin install .` on a working copy: it copies `node_modules/` too.

## Update the grammars

The files in `syntaxes/` and the `syntaxes` list in `orca-plugin.json` are generated. Do not edit
them by hand. Needs Node 23.6 or later and the Orca CLI.

```sh
npm install         # TypeScript, for the typecheck only
npm run sync        # copy grammars from VS Code, check them, write syntaxes/ and the manifest
npm run check       # check the files in syntaxes/; write nothing
npm run typecheck
npm run validate    # Orca's own validator: orca plugin validate .
```

`npm run sync` reads the newest VS Code install in `%LOCALAPPDATA%\Programs\Microsoft VS Code`.
On another system, or for another install: `node tools/sync.ts --source <VS Code
resources/app/extensions>`. To add a language, add an entry to `tools/languages.ts`.

| File | What it does |
|---|---|
| `tools/languages.ts` | The languages, where each grammar is in VS Code, and the patches. |
| `tools/sync.ts` | Copies grammars, converts language configurations, writes the manifest. |
| `tools/orca-rules.ts` | The rules Orca applies when it loads a grammar, mirrored from Orca 1.4.284. |

`orca plugin validate` does not check grammar files. It accepts a grammar whose `include` points
at a rule that does not exist, and Orca then refuses every grammar in the plugin when it loads.
`npm run check` applies Orca's load rules, so run it before a release.

The sync stops and writes nothing if a grammar breaks one of Orca's rules, or if a patch no
longer changes anything (upstream fixed the grammar, so remove the patch).

## Credits

Grammars from [VS Code](https://github.com/microsoft/vscode) by Microsoft (MIT), which takes them
from the projects in the table above (all MIT). Grammar rules from
[Orca](https://github.com/stablyai/orca) by Stably (MIT).

## License

MIT. See [LICENSE](LICENSE), which includes the third-party notices.

# Development

## Updating runtime dependencies

Keep `@langchain/*`, `langchain`, `deepagents`, and `langsmith` at exact
versions. Update them with `pnpm add --save-exact`, check `pnpm peers check`,
and commit `package.json` and `pnpm-lock.yaml` together.

`pnpm-lock.yaml` is the source of truth. npm ignores it, so `prepack` makes a
hoisted production install from the frozen lock offline, runs `npm shrinkwrap`
in that temporary directory, and restores the registry URLs and integrity hashes
from the locked packages. Run `pnpm install --frozen-lockfile` before packing to
populate the store. `postpack` removes the generated `npm-shrinkwrap.json` from
the checkout, not the tarball.

The shrinkwrap targets npm registry installs. Installing a local `.tgz` directly
can bypass it because npm lacks the registry's shrinkwrap metadata. Other package
managers may also resolve transitive dependencies independently.

## Run Against Another Local Repo

Prerequisites:

- Node.js 22.22.0 or newer
- pnpm

Set up pnpm's global bin directory once if `pnpm link --global` has not worked
on this machine yet:

```sh
pnpm setup
```

Restart your shell, or source the profile file that `pnpm setup` changed. Then
set up and link this package:

```sh
cd /path/to/openwiki
pnpm install
pnpm run build
pnpm link --global
```

Run a dry test from the repo you want OpenWiki to inspect:

```sh
cd /path/to/target/repo
OPENWIKI_DEV=1 openwiki --dry-run
```

Run the real CLI from the target repo:

```sh
cd /path/to/target/repo
openwiki
openwiki -p "Summarize what you can do"
openwiki --modelId openai/gpt-5.5
openwiki "Please focus on API documentation"
```

The target repo is still the current working directory. The global link only
avoids typing the path to `dist/cli/cli.js`.

If you do not want to configure pnpm globals, use a shell alias instead:

```sh
alias openwiki='node /path/to/openwiki/dist/cli/cli.js'
```

That alias can go in `~/.zshrc` if you want it to persist.

After changing OpenWiki source code, rebuild from this package directory:

```sh
pnpm run build
```

The existing global link will keep using the rebuilt `dist/cli/cli.js`.

Real runs can write:

- `openwiki/`
- `~/.openwiki/.env` for local OpenRouter model/key settings and optional LangSmith credentials

Scheduled update workflow example:

- `examples/openwiki-update.yml`

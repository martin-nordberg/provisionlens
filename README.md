# ProvisionLens

Your household's money, past to future, in one file.

ProvisionLens keeps a household's ledger, budget, goals and long-range plan (working years through retirement, with
Social Security, taxes and Medicare simulated across thousands of futures) in one encrypted `.plens` file on your own
computer. It's an installable web app that runs offline and sends your data nowhere. It is an educational planning
tool, not financial, tax or legal advice.

## Development

[Bun](https://bun.sh) is the only toolchain (the version is pinned in `mise.toml`).

```sh
bun install
bun run dev        # the app on a local Vite server
bun run check      # types, lint and unit tests
bun run check:all  # plus the Playwright tests
```

Try the app without your own data: **Try a sample** on Home opens one of eight made-up households.
`bun scripts/samples/samples.ts <dir>` writes them as `.plens` files.

## Docs

- `docs/provisionlens-requirements.md`: what the app does (requirement IDs)
- `docs/provisionlens-plan.md`: the implementation plan and its status
- `docs/rule-data.md`: keeping the tax and benefit rule tables current (the yearly checklist)
- `docs/releasing.md`: how to cut a release
- `CLAUDE.md`: layout and conventions

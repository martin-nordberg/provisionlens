# Cloudflare Pages site root

The root of the emmenwood.com Pages project. `bun run build:pages` copies these files into `dist-pages/` and the
app's build under `dist-pages/privateapps/provisionlens/`. This README isn't copied. See `docs/cloudflare-setup.md`.

- `index.html`: the public page at emmenwood.com/.
- `404.html`: any path that doesn't exist. Its presence also turns off Pages' single-page-app fallback, which would
  otherwise answer unknown paths with `index.html`.
- `_headers`: response headers.

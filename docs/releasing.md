# Releasing ProvisionLens

Releases are versioned [FR-PRD-2]. Each one has release notes that the app shows after the update, and an installed
app waits for the user to choose **Reload** before it switches to a new build (NFR-ARCH-7), refusing while there are
unsaved changes.

## Steps

1. Update the rule tables if a new year's are out: follow the annual checklist in `docs/rule-data.md`. The January
   release should carry the new year's tables (by mid-January).
2. Bump `version` in `package.json` (the app reads it at build time for About, diagnostics and release notes).
3. Add the version's section at the top of `src/help/about/release-notes.md`: what changed, in the app's words.
4. Run `bun run check:all`.
5. Commit as `Release X.Y.Z`, tag it `vX.Y.Z`, and push the commit and the tag.
6. Pushing the tag deploys it: `.github/workflows/deploy.yml` runs the checks, builds the Pages site
   (`bun run build:pages`) and uploads it to Cloudflare Pages. Watch it under GitHub's **Actions** tab.

## Hosting

The app is at https://emmenwood.com/privateapps/provisionlens/ on Cloudflare Pages, behind Cloudflare Access, which
lets in only the email addresses on its list [FR-PRD-1, D: OQ-PRD-2]. The setup and day-to-day administration
(adding users, rolling back a release) are in `docs/cloudflare-setup.md`.

- The app is built for that path (`base` in `vite.config.ts`); the dev server, the preview and the e2e tests use it
  too.
- `bun run build:pages` writes `dist-pages/`: the site root from `site/` (the public page, the 404 page and
  `_headers`) with the app's build under `privateapps/provisionlens/`.
- To deploy without a release (for example a fix to the public page), run the **Deploy** workflow by hand from the
  Actions tab. It deploys whatever commit you pick.

## Checks after publishing

- Open the published app in a browser that has the previous version installed: the "A new version of the app is
  available" notice appears; **Reload** switches to it, and "ProvisionLens was updated to X.Y.Z" links to the notes.
- Help › About shows the new version and the rule tables' years.
- `https://emmenwood.pages.dev/` still asks for sign-in (the Access application covers it).

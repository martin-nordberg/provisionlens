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
6. Pushing the tag deploys it: `.github/workflows/deploy.yml` runs the checks, builds the app
   (`bun run build`) and deploys `dist/` to Cloudflare Workers (`wrangler.jsonc`). Watch it under GitHub's **Actions** tab.

## Hosting

The app is at https://provisionlens.emmenwood.com/ as a Cloudflare Worker with static assets (`provisionlens`,
configured in `wrangler.jsonc`), behind Cloudflare
Access, which lets in only the email addresses on its list [FR-PRD-1, D: OQ-PRD-2]. The setup and day-to-day
administration (adding users, rolling back a release) are in `docs/cloudflare-setup.md`.

- `public/_headers` sets the response headers; Vite copies it into `dist/`.
- To deploy without a release, run the **Deploy** workflow by hand from the Actions tab. It deploys whatever commit
  you pick.

## Checks after publishing

- Open the published app in a browser that has the previous version installed: the "A new version of the app is
  available" notice appears; **Reload** switches to it, and "ProvisionLens was updated to X.Y.Z" links to the notes.
- Help › About shows the new version and the rule tables' years.
- A private browser window still gets Cloudflare's sign-in page at the app's address.

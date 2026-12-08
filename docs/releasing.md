# Releasing ProvisionLens

A release's version is when it was built: `YY.MM.DD.HH.MM`, 24-hour time in US Eastern time, such as
`26.12.08.08.09` [FR-PRD-2]. The build sets it (`src/lib/buildVersion.ts`); nobody bumps a number, and
`package.json`'s version isn't used. Every build has its own version, so a local build and the deployed one differ. Each one has release notes that the app shows after the update, and an installed
app waits for the user to choose **Reload** before it switches to a new build (NFR-ARCH-7), refusing while there are
unsaved changes.

## Steps

1. Update the rule tables if a new year's are out: follow the annual checklist in `docs/rule-data.md`. The January
   release should carry the new year's tables (by mid-January).
2. Add a section at the top of `src/help/about/release-notes.md`, headed with the release date as `YY.MM.DD` (the
   start of the version it will get): what changed, in the app's words.
3. Run `bun run check:all`.
4. Commit as `Release YY.MM.DD`, tag it `vYY.MM.DD` (add `.HH.MM` for a second release the same day), and push the
   commit and the tag.
5. Pushing the tag deploys it: `.github/workflows/deploy.yml` runs the checks, builds the app
   (`bun run build`, which stamps the version) and deploys `dist/` to Cloudflare Workers (`wrangler.jsonc`). Watch it under GitHub's **Actions** tab.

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
  available" notice appears; **Reload** switches to it, and "ProvisionLens was updated to YY.MM.DD.HH.MM" links to
  the notes. The version is in the deploy log's build step too (About shows it).
- Help › About shows the new version and the rule tables' years.
- A private browser window still gets Cloudflare's sign-in page at the app's address.

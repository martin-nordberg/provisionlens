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
6. Build with `bun run build` and publish `dist/`.

## Hosting

Static hosting at an unlisted URL, deployed from CI on each tag, is still to be chosen [FR-PRD-1, D: OQ-PRD-2].
Until then a release is built locally (step 6) and shared from wherever `dist/` is put. When a host is chosen, a
workflow in `.github/workflows` should build on `v*` tags and deploy `dist/`.

## Checks after publishing

- Open the published app in a browser that has the previous version installed: the "A new version of the app is
  available" notice appears; **Reload** switches to it, and "ProvisionLens was updated to X.Y.Z" links to the notes.
- Help › About shows the new version and the rule tables' years.

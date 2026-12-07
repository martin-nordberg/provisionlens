# Hosting on Cloudflare: setup guide

How to put ProvisionLens at **https://provisionlens.emmenwood.com/** on Cloudflare Pages, with Cloudflare Access
letting in only the people you list [FR-PRD-1]. Everything is done in Cloudflare's dashboard, apart from two secrets
you add on GitHub. Allow about an hour, plus the time a new domain takes to become active.

Cloudflare renames menus now and then. If a label below doesn't match what you see, look for the nearest equivalent
or use the dashboard's search box (top of the page).

## How it fits together

```
browser ──► provisionlens.emmenwood.com ──► Cloudflare Access ──► Pages project "provisionlens" (dist/)
            provisionlens.pages.dev     ──►   (the whole hostname)
```

- **One Pages project per app, one subdomain per app.** The app is built for the root of its hostname, and its
  project is attached to `provisionlens.emmenwood.com`. Another app later gets its own subdomain, project and repo,
  and neither can overwrite the other (see "Adding another private app").
- **Access guards the whole hostname.** Nobody reaches the app's files, not even its icons, without signing in.
  The bare `emmenwood.com` has nothing on it until you choose to put something there.
- **GitHub deploys releases.** Pushing a `v*` tag runs `.github/workflows/deploy.yml`: checks, build, upload of
  `dist/` to Pages. You can also run it by hand.
- **Household data never goes to Cloudflare.** The app is static files; files stay on each user's device. Cloudflare
  sees who signs in and when.

**Order matters.** The project's `provisionlens.pages.dev` address is public the moment anything is uploaded, so the
steps below upload a placeholder first, lock everything down, then deploy the app.

## What it costs

- The domain: Cloudflare Registrar charges the registry's price (roughly $10–11 a year for a `.com`), no markup.
  Subdomains cost nothing; the free certificate covers `emmenwood.com` and every first-level subdomain
  (`provisionlens.emmenwood.com`, not `a.b.emmenwood.com`).
- Pages: free. Uploads from GitHub don't count against its monthly build limit.
- Zero Trust (Access): free for up to 50 users, each counted once however many apps they use. Signing up may ask
  for a payment method even on the free plan.

## Step 1. Register emmenwood.com

1. Sign in at **dash.cloudflare.com** (create an account if needed, and turn on two-factor authentication under
   **My Profile › Authentication**: this account controls who can see your finances' app).
2. In the left sidebar, open **Domain Registration › Register Domains**.
3. Search for `emmenwood.com`, choose it, pick a term (1 year, auto-renew on), fill in the contact details and pay.
   Leave WHOIS privacy on (it's the default).
4. Cloudflare adds the domain to your account as a zone. Wait until **Websites** (or **Account home**) lists
   `emmenwood.com` as **Active**; a new registration is usually active within minutes, sometimes a few hours.
5. Open the domain, then **SSL/TLS › Edge Certificates**, and turn on **Always Use HTTPS**. (The app needs HTTPS
   anyway: its file and offline features only work on secure pages.)

## Step 2. Create the Pages project with a placeholder

1. On your computer, make a folder with a single placeholder page, for example:

   ```sh
   mkdir /tmp/plens-first && echo '<p>Coming soon.</p>' > /tmp/plens-first/index.html
   ```

2. In the dashboard: **Workers & Pages › Create** (or **Create application**), choose the **Pages** tab, then
   **Upload assets** (also called **Direct Upload**). Don't choose "Connect to Git": the GitHub workflow uploads
   releases, after its checks pass.
3. **Project name:** `provisionlens`. (If you choose another, change `PAGES_PROJECT` in
   `.github/workflows/deploy.yml`.) Click **Create project**.
4. Drag in the `/tmp/plens-first` folder, then **Deploy site**.
5. Note the address it shows, such as `https://provisionlens.pages.dev`. If the name was taken, Cloudflare adds a
   suffix (`provisionlens-abc.pages.dev`); use your actual address wherever this guide says
   `provisionlens.pages.dev`.

## Step 3. Point provisionlens.emmenwood.com at the project

1. In the project, open **Custom domains › Set up a custom domain**.
2. Enter `provisionlens.emmenwood.com`, **Continue**, then **Activate domain**. Because the domain is on Cloudflare,
   it adds the DNS record (a CNAME to `provisionlens.pages.dev`) itself.
3. Wait for the status to show **Active** (usually a few minutes; certificates can take up to a day). Open
   `https://provisionlens.emmenwood.com/`: "Coming soon."

## Step 4. Turn on Zero Trust

1. In the left sidebar, open **Zero Trust**. The first time, it asks for:
   - a **team name**, such as `emmenwood`. It becomes your sign-in page's address, `emmenwood.cloudflareaccess.com`,
     which your users will see.
   - a **plan**: choose **Free**.
2. **Sign-in methods.** Under **Settings › Authentication › Login methods** (newer dashboards: **Integrations ›
   Identity providers**), **One-time PIN** is there by default: users type their email address and get a code. That
   needs no setup and works with any email address, so it's a good start. You can add **Google** later if everyone
   has a Google account, so they can sign in with one click.

## Step 5. Create the access list (a reusable policy)

1. In Zero Trust, open **Access › Policies** (newer dashboards: **Access controls › Policies**), **Add a policy**.
2. **Policy name:** `ProvisionLens users`. **Action:** **Allow**. **Session duration:** **1 month** (see "Sign-in and
   the installed app" below for why long is better here).
3. Under **Add rules › Include**, choose the selector **Emails** and type each person's address, pressing Enter after
   each. Include your own.
4. Leave **Require** and **Exclude** empty. **Save**.

To let someone in later or take them out, edit this policy's email list (see "Day-to-day administration").

## Step 6. Protect the app and its pages.dev addresses

1. In Zero Trust, open **Access › Applications** (newer: **Access controls › Applications**), **Add an
   application**, choose **Self-hosted**.
2. **Application name:** `ProvisionLens`.
3. **Session duration:** **1 month**.
4. **Public hostnames** (older dashboards: **Application domain**). Add three entries, all with the path blank:

   | Subdomain | Domain |
   |---|---|
   | `provisionlens` | `emmenwood.com` |
   | *(blank)* | `provisionlens.pages.dev` |
   | `*` | `provisionlens.pages.dev` |

   The first is the app. The second and third close the back door: without them, the app would be public at
   `provisionlens.pages.dev` and at every deployment's own address (`<id>.provisionlens.pages.dev`). If the
   dashboard won't accept a pages.dev hostname here, open the Pages project's **Settings › General › Access policy**
   and choose **Enable** (that protects the deployment addresses), then add the production pages.dev address as a
   second application with the same policy.
5. **Policies:** **Select existing policies**, tick `ProvisionLens users`.
6. **Login methods:** leave all allowed, or only One-time PIN. If only one is allowed, turn on **Instant Auth**
   (skip the identity-provider choice).
7. **Settings / Advanced:** leave **Cookie settings** at their defaults (SameSite Lax, HTTP Only on). Leave CORS
   alone: the app makes no cross-site requests. Optionally turn off the **App Launcher** visibility, and customize
   the block page.
8. **Save** (or **Add application**).

**Check it:** in a private browser window, open `https://provisionlens.emmenwood.com/` and
`https://provisionlens.pages.dev/`. Both should show Cloudflare's sign-in page; after signing in, "Coming soon."

## Step 7. Let GitHub deploy

### An API token

1. Back in the main dashboard (leave Zero Trust), click the person icon at the top right, **My Profile › API Tokens ›
   Create Token**, then **Create Custom Token › Get started**.
2. **Token name:** `GitHub deploy (Pages)`.
3. **Permissions:** **Account** · **Cloudflare Pages** · **Edit**. Nothing else.
4. **Account Resources:** **Include** · your account.
5. Optional: **TTL** with an end date if you want to renew it yearly.
6. **Continue to summary › Create Token**, and copy the token now: it's shown only once.

The same token can deploy your other apps' Pages projects later.

### The account ID

On **Workers & Pages** (or **Account home**), the right-hand column shows **Account ID** with a copy button.

### Secrets on GitHub

In the repository on GitHub: **Settings › Secrets and variables › Actions › New repository secret**, twice:

- `CLOUDFLARE_API_TOKEN`: the token.
- `CLOUDFLARE_ACCOUNT_ID`: the account ID.

## Step 8. Deploy the app

Either follow a release (`docs/releasing.md`: bump the version, add release notes, commit, tag `vX.Y.Z`, push the
tag), or deploy the current `main` by hand: on GitHub, **Actions › Deploy › Run workflow**.

The workflow runs the checks (`bun run check`), builds with `bun run build`, and uploads `dist/` as the project's
production deployment, replacing the placeholder. In the Pages project, **Deployments** lists it with the commit.

**Check it:**

1. Open `https://provisionlens.emmenwood.com/`, sign in, and the app opens.
2. Open a sample household, then reload: it still works.
3. Install it (the install icon in Chrome or Edge's address bar). It opens in its own window, and `.plens` files
   open with it.
4. Help › About shows the version you deployed.

Send your users the address. The first time, they sign in with their email address and a code; then they can
install the app.

## Sign-in and the installed app

Once loaded, the app runs from its offline copy, so it keeps working after the Access session ends (and without a
network). What stops is updates: Cloudflare answers the app's update checks with its sign-in page. When the app
sees that, it shows "Your sign-in to the app's site has expired, so the app can't get updates" with a **Sign in**
button, which goes to the address past the offline copy (`/?signin`) so Cloudflare can ask for the code; the app then
loads as usual. A long session (1 month) keeps that rare.

The check is a request for the app's own `sw.js`, the same request the browser makes to look for updates; the app
still makes no requests anywhere else (NFR-ARCH-1).

## Day-to-day administration

- **Add or remove a user:** Zero Trust › Access › Policies › `ProvisionLens users` › edit the **Emails** list ›
  **Save**. A removed user's current session lasts until it expires; to end it now, also revoke it (below).
- **End someone's session now:** Zero Trust › **My Team › Users** (or **Team & Resources › Users**), select the user,
  **Revoke session**. Or, on the application, **Revoke existing tokens** to sign everyone out.
- **See who signed in:** Zero Trust › **Logs › Access** (newer: **Insights › Logs**), filtered by the application.
- **Roll back a bad release:** Pages project › **Deployments**, open an earlier production deployment, **⋯ ›
  Rollback to this deployment**. Installed apps get the older build through the usual reload prompt.
- **Renew the domain:** auto-renew charges the card on file each year; Cloudflare emails before it does.
- **Rotate the API token:** create a new one (Step 7), update the GitHub secret in each repo that uses it, delete the
  old token.

## Adding another private app

Repeat Steps 2, 3, 6 and 7 for it, with its own names:

1. A Pages project (say `otherapp`) created with a placeholder upload.
2. The custom domain `otherapp.emmenwood.com`.
3. An Access application covering `otherapp.emmenwood.com`, `otherapp.pages.dev` and `*.otherapp.pages.dev`, with
   the `ProvisionLens users` policy or a new one for a different list (rename the policy to something like
   `Family` if it's shared).
4. In the other repo, the same two GitHub secrets and a deploy workflow like this repo's, with its own
   `PAGES_PROJECT` and build folder. The app must be built for the root of its hostname (Vite's default).

Because each app has its own hostname, the browser keeps their storage apart: neither app can read the other's
settings, recent files or working copies.

## Putting something on emmenwood.com itself

Nothing is there now, so the bare domain doesn't answer. To add a public page later, create another Pages project
and attach `emmenwood.com` (and optionally `www.emmenwood.com`) as its custom domain. Don't put private apps on
paths under it: a deploy replaces the whole project, and apps on one hostname share the browser's storage.

## If something goes wrong

- **"Coming soon" after a deploy:** the deploy went to a different project, or as a preview. Check `PAGES_PROJECT`
  and that the workflow passes `--branch=main` (the production branch of a direct-upload project).
- **No sign-in page on `provisionlens.pages.dev`:** Step 6's pages.dev hostnames are missing.
- **The deploy fails with "Authentication error":** the token's permission (Account · Cloudflare Pages · Edit) or the
  account ID secret is wrong.
- **The deploy fails with "Project not found":** the project's name differs from `PAGES_PROJECT` in
  `.github/workflows/deploy.yml`.
- **Users get no code email:** check spam; One-time PIN emails come from `noreply@notify.cloudflare.com`. The address
  must exactly match one in the policy.
- **The installed app doesn't update:** it waits for **Reload** (by design, NFR-ARCH-7). If it never offers one, its
  sign-in may have expired: look for the sign-in notice, or open `https://provisionlens.emmenwood.com/?signin` in the
  browser.

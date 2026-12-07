# Hosting on Cloudflare: setup guide

How to put ProvisionLens at **https://emmenwood.com/privateapps/provisionlens/** on Cloudflare Pages, with Cloudflare
Access letting in only the people you list [FR-PRD-1]. Everything is done in Cloudflare's dashboard, apart from
two secrets you add on GitHub. Allow about an hour, plus the time a new domain takes to become active.

Cloudflare renames menus now and then. If a label below doesn't match what you see, look for the nearest equivalent
or use the dashboard's search box (top of the page).

## How it fits together

```
browser ──► emmenwood.com ──► Cloudflare Access ──► Cloudflare Pages project "emmenwood"
                               (only for            /                       public page (site/index.html)
                                /privateapps/       /privateapps/provisionlens/   the app (dist/)
                                provisionlens)
```

- **One Pages project serves all of emmenwood.com.** Pages can't mount a project at a sub-path of a domain, so the
  project's files are laid out with the app in a folder: `bun run build:pages` writes `dist-pages/` with the site
  root from `site/` and the app's build in `privateapps/provisionlens/`. The app is built for that path
  (`base` in `vite.config.ts`).
- **Access guards the path, not the files.** Nobody reaches the app's files, not even its icons, without signing in.
  The page at emmenwood.com/ stays public.
- **GitHub deploys releases.** Pushing a `v*` tag runs `.github/workflows/deploy.yml`: checks, build, upload to
  Pages. You can also run it by hand.
- **Household data never goes to Cloudflare.** The app is static files; files stay on each user's device. Cloudflare
  sees who signs in and when.

**Order matters.** The project's `emmenwood.pages.dev` address is public the moment anything is uploaded, so the
steps below upload only the public page first, lock everything down, then deploy the app.

## What it costs

- The domain: Cloudflare Registrar charges the registry's price (roughly $10–11 a year for a `.com`), no markup.
- Pages: free (500 builds a month; this setup uses a handful).
- Zero Trust (Access): free for up to 50 users. Signing up may ask for a payment method even on the free plan.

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

## Step 2. Create the Pages project with the public page only

1. On your computer, in the repo: `bun run build:pages`. This writes `dist-pages/`. You'll upload only its root
   files now, not the app.
2. Make a folder with just the public files, for example `cp -r site /tmp/emmenwood-first` and delete its
   `README.md`.
3. In the dashboard: **Workers & Pages › Create** (or **Create application**), choose the **Pages** tab, then
   **Upload assets** (also called **Direct Upload**). Don't choose "Connect to Git": the GitHub workflow uploads
   releases, after its checks pass.
4. **Project name:** `emmenwood`. (If you choose another, change `PAGES_PROJECT` in `.github/workflows/deploy.yml`.)
   Click **Create project**.
5. Drag in the `/tmp/emmenwood-first` folder, then **Deploy site**.
6. Note the address it shows, such as `https://emmenwood.pages.dev`. If the name was taken, Cloudflare adds a
   suffix (`emmenwood-abc.pages.dev`); use your actual address wherever this guide says `emmenwood.pages.dev`.
   Open it: you should see a page that says "Emmenwood".

## Step 3. Point emmenwood.com at the project

1. In the project, open **Custom domains › Set up a custom domain**.
2. Enter `emmenwood.com`, **Continue**, then **Activate domain**. Because the domain is on Cloudflare, it adds the DNS
   record itself.
3. Wait for the status to show **Active** (usually a few minutes; certificates can take up to a day). Open
   `https://emmenwood.com/`: the same "Emmenwood" page.
4. Optional: add `www.emmenwood.com` the same way, then a redirect from www to the bare domain (the domain's
   **Rules › Redirect Rules**, template "Redirect from WWW to root").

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

## Step 6. Protect the app and the pages.dev addresses

1. In Zero Trust, open **Access › Applications** (newer: **Access controls › Applications**), **Add an
   application**, choose **Self-hosted**.
2. **Application name:** `ProvisionLens`.
3. **Session duration:** **1 month**.
4. **Public hostnames** (older dashboards: **Application domain**). Add three entries:

   | Subdomain | Domain | Path |
   |---|---|---|
   | *(blank)* | `emmenwood.com` | `privateapps/provisionlens` |
   | *(blank)* | `emmenwood.pages.dev` | *(blank)* |
   | `*` | `emmenwood.pages.dev` | *(blank)* |

   The first is the app. The second and third close the back door: without them, the app would be public at
   `emmenwood.pages.dev/privateapps/provisionlens/` and at every deployment's own address
   (`<id>.emmenwood.pages.dev`). If the dashboard won't accept a pages.dev hostname here, open the Pages project's
   **Settings › General › Access policy** and choose **Enable** (that protects the preview addresses), then add the
   production one as a second application.
5. **Policies:** **Select existing policies**, tick `ProvisionLens users`.
6. **Login methods:** leave all allowed, or only One-time PIN. If only one is allowed, turn on **Instant Auth**
   (skip the identity-provider choice).
7. **Settings / Advanced:** leave **Cookie settings** at their defaults (SameSite Lax, HTTP Only on). Leave CORS
   alone: the app makes no cross-site requests. Optionally set the **App Launcher** visibility off, and customize
   the block page.
8. **Save** (or **Add application**).

**Check it:** in a private browser window, open `https://emmenwood.com/privateapps/provisionlens/`. You should get
Cloudflare's sign-in page, not a 404. Also open `https://emmenwood.pages.dev/` and expect a sign-in page there too.
`https://emmenwood.com/` should still show the public page without sign-in. (The app isn't uploaded yet, so after
signing in you'll see "There's no page here.")

## Step 7. Let GitHub deploy

### An API token

1. Back in the main dashboard (leave Zero Trust), click the person icon at the top right, **My Profile › API Tokens ›
   Create Token**, then **Create Custom Token › Get started**.
2. **Token name:** `GitHub deploy (emmenwood Pages)`.
3. **Permissions:** **Account** · **Cloudflare Pages** · **Edit**. Nothing else.
4. **Account Resources:** **Include** · your account.
5. Optional: **TTL** with an end date if you want to renew it yearly.
6. **Continue to summary › Create Token**, and copy the token now: it's shown only once.

### The account ID

On **Workers & Pages** (or **Account home**), the right-hand column shows **Account ID** with a copy button.

### Secrets on GitHub

In the repository on GitHub: **Settings › Secrets and variables › Actions › New repository secret**, twice:

- `CLOUDFLARE_API_TOKEN`: the token.
- `CLOUDFLARE_ACCOUNT_ID`: the account ID.

## Step 8. Deploy the app

Either follow a release (`docs/releasing.md`: bump the version, add release notes, commit, tag `vX.Y.Z`, push the
tag), or deploy the current `main` by hand: on GitHub, **Actions › Deploy › Run workflow**.

The workflow runs the checks (`bun run check`), builds with `bun run build:pages`, and uploads `dist-pages/` as the
project's production deployment. In the Pages project, **Deployments** lists it with the commit.

**Check it:**

1. Open `https://emmenwood.com/privateapps/provisionlens/`, sign in, and the app opens.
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
button, which goes to the address past the offline copy (`…/provisionlens/?signin`) so Cloudflare can ask for the
code; the app then loads as usual. A long session (1 month) keeps that rare.

The check is a request for the app's own `sw.js` on emmenwood.com, the same request the browser makes to look for
updates; the app still makes no requests anywhere else (NFR-ARCH-1).

## Day-to-day administration

- **Add or remove a user:** Zero Trust › Access › Policies › `ProvisionLens users` › edit the **Emails** list ›
  **Save**. A removed user's current session lasts until it expires; to end it now, also revoke it (below).
- **End someone's session now:** Zero Trust › **My Team › Users** (or **Team & Resources › Users**), select the user,
  **Revoke session**. Or, on the application, **Revoke existing tokens** to sign everyone out.
- **See who signed in:** Zero Trust › **Logs › Access** (newer: **Insights › Logs**), filtered by the application.
- **Roll back a bad release:** Pages project › **Deployments**, open an earlier production deployment, **⋯ ›
  Rollback to this deployment**. Installed apps get the older build through the usual reload prompt.
- **Renew the domain:** auto-renew charges the card on file each year; Cloudflare emails before it does.
- **Rotate the API token:** create a new one (Step 7), update the GitHub secret, delete the old token.

## Adding another private app later

Two ways:

- **In the same project:** build the new app for `/privateapps/<name>/`, add it to `scripts/pages.ts`, and add a
  hostname row `emmenwood.com` · `privateapps/<name>` to an Access application (its own, for a different list of
  users, or ProvisionLens's). Simple, but both apps then deploy together.
- **A project per app:** give the new app its own Pages project and route `emmenwood.com/privateapps/<name>/*` to it
  with a small Worker (Workers routes can map a path to another site). More setup, but the apps deploy separately.

## If something goes wrong

- **A 404 at `/privateapps/provisionlens/`:** the app isn't deployed, or the deploy didn't use `dist-pages/`. Check
  the latest deployment's files in the Pages project.
- **A blank page and 404s for `/assets/...`:** the app was built without its base path (`base` in `vite.config.ts`).
- **No sign-in page on `emmenwood.pages.dev`:** Step 6's pages.dev hostnames are missing.
- **The deploy fails with "Authentication error":** the token's permission (Account · Cloudflare Pages · Edit) or the
  account ID secret is wrong.
- **The deploy fails with "Project not found":** the project's name differs from `PAGES_PROJECT` in
  `.github/workflows/deploy.yml`.
- **Users get no code email:** check spam; One-time PIN emails come from `noreply@notify.cloudflare.com`. The address
  must exactly match one in the policy.
- **The installed app doesn't update:** it waits for **Reload** (by design, NFR-ARCH-7). If it never offers one, its
  sign-in may have expired: look for the sign-in notice, or open `…/provisionlens/?signin` in the browser.

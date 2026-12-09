# Hosting on Cloudflare: setup guide

How ProvisionLens is served at **https://provisionlens.emmenwood.com/** as a Cloudflare Worker with static assets,
with Cloudflare Access letting in only the people you list [FR-PRD-1]. Everything is done in Cloudflare's dashboard,
apart from two secrets you add on GitHub.

Cloudflare renames menus now and then. If a label below doesn't match what you see, look for the nearest equivalent
or use the dashboard's search box (top of the page). This guide follows Cloudflare's docs as of December 2026.

## How it fits together

```
browser ──► provisionlens.emmenwood.com ──► Cloudflare Access ──► Worker "provisionlens" (static assets: dist/)
```

- **A Worker with no code, only files.** `wrangler.jsonc` names the Worker (`provisionlens`) and its assets folder
  (`dist/`). Cloudflare serves the files and the headers in `public/_headers`. Cloudflare Pages, which this guide
  described before, has been superseded by Workers for static sites.
- **One Worker per app, one subdomain per app.** Another app later gets its own Worker, subdomain and repo, and
  neither can overwrite the other. Each subdomain also keeps its own browser storage.
- **Only the custom domain serves the app.** `wrangler.jsonc` turns off the Worker's `workers.dev` address and its
  preview addresses, so there's no second door to lock.
- **Access guards the whole Worker.** Nobody reaches the app's files, not even its icons, without signing in.
- **GitHub deploys releases.** Pushing a `v*` tag runs `.github/workflows/deploy.yml`: checks, build, `wrangler
  deploy`. You can also run it by hand.
- **Household data never goes to Cloudflare.** The app is static files; files stay on each user's device. Cloudflare
  sees who signs in and when.

## What it costs

- The domain: Cloudflare Registrar charges the registry's price (roughly $10–11 a year for a `.com`). Subdomains
  cost nothing, and the free certificate covers every first-level subdomain.
- Workers: free. Requests for static assets are free and unlimited.
- Zero Trust (Access): free for up to 50 users, each counted once however many apps they use.

## Step 1. The domain

You've done this: `emmenwood.com` is registered with Cloudflare and active. Under the domain's **SSL/TLS › Edge
Certificates**, check that **Always Use HTTPS** is on.

## Step 2. A deploy token

You need a token that can deploy this one Worker, and nothing else.

1. In the dashboard, go to **Manage account › Account API tokens** (direct link:
   `https://dash.cloudflare.com/?to=/:account/api-tokens`), then **Create Token**.
2. Either of these works:
   - **Narrowest (what you have):** a token with **Individual Workers Editor** on the `provisionlens` Worker. It
     needs Wrangler 4.151.3 or later, which the workflow pins (see "The deploy error" below). It can't manage custom
     domains, so Step 4 attaches the domain in the dashboard.
   - **Cloudflare's documented default:** the **Edit Cloudflare Workers** permission policy (under **Custom**),
     with **Account resources** limited to your account and **Zone resources** to `emmenwood.com`.
3. Name it something like `GitHub deploy: provisionlens`, create it, and copy it: it's shown only once.
4. The **Account ID** is on **Workers & Pages** (right-hand column) or **Account home**, with a copy button.
5. In the GitHub repository: **Settings › Secrets and variables › Actions**, set the repository secrets
   `CLOUDFLARE_API_TOKEN` (the token) and `CLOUDFLARE_ACCOUNT_ID` (the account ID).

## Step 3. Deploy

On GitHub: **Actions › Deploy › Run workflow** (or push a release tag; see `docs/releasing.md`). The workflow runs the
checks, builds, and runs `wrangler deploy`. The first run creates the Worker if it doesn't exist yet. It ends with
"Deployed provisionlens" and a version ID, and lists no URLs, because the Worker has no `workers.dev` address.

## Step 4. Attach provisionlens.emmenwood.com

1. **Workers & Pages**, open **provisionlens**, then **Settings › Domains & Routes › Add › Custom Domain**.
2. Enter `provisionlens.emmenwood.com` and **Add domain**. Cloudflare creates the DNS record and certificate itself;
   the status turns **Active** within a few minutes.
3. In the same **Domains & Routes** list, `workers.dev` and **Preview URLs** should show as disabled (the deploy sets
   this from `wrangler.jsonc`). If either is enabled, disable it there.

Don't open the address yet: until Step 6 it's public.

## Step 5. Turn on Zero Trust and make the list of users

1. In the left sidebar, open **Zero Trust**. The first time, choose a **team name** (for example `emmenwood`; your
   users will see `emmenwood.cloudflareaccess.com` when they sign in) and the **Free** plan.
2. **One-time PIN** sign-in (an emailed code) is on by default and needs no setup. You can add Google sign-in later
   under **Integrations › Identity providers** (older: **Settings › Authentication**).
3. Make the list: **Access controls › Policies** (older: **Access › Policies**) › **Add a policy**.
   - **Policy name:** `ProvisionLens users`. **Action:** **Allow**. **Session duration:** **1 month**.
   - **Include:** selector **Emails**, then each address, pressing Enter after each. Include your own.
   - **Save**.

## Step 6. Put the Worker behind Access

1. **Workers & Pages › provisionlens**, open the **Access** tab, and choose **Protect this Worker behind Access**.
2. Choose **All traffic** (not "Previews only").
3. Pick a policy. The quick setup may offer only **Cloudflare account** or **Email domain**; pick **Cloudflare
   account** for now (that's you), then **Apply Access**. This covers every address the Worker has: the custom
   domain, and the `workers.dev` and preview addresses if they're ever turned back on.
4. Now attach your list. In **Zero Trust › Access controls › Applications**, open the application Cloudflare just
   made for the Worker. Under **Policies**, add `ProvisionLens users` (**Select existing policies**). Set its
   **Session duration** to **1 month**. **Save**.

**Check it:** in a private browser window, open `https://provisionlens.emmenwood.com/`. You should get Cloudflare's
sign-in page. Sign in with an address on your list: the app opens. An address not on the list is refused.

## Step 7. Check the app

1. Open a sample household, then reload: it still works.
2. Install it (the install icon in Chrome or Edge's address bar). It opens in its own window, and `.plens` files
   open with it.
3. Help › About shows the version you deployed.

Send your users the address. The first time, they sign in with their email address and a code; then they can
install the app.

## The deploy error ("Unable to retrieve email for this user")

With `cloudflare/wrangler-action@v3`, the action installed Wrangler 3.90.0. It uploaded the files, then failed:

```
✘ [ERROR] A request to the Cloudflare API (/accounts/…/workers/subdomain) failed.
  Authentication error [code: 10000]
```

That request asks for the account's `workers.dev` subdomain, which a token scoped to one Worker isn't allowed to
read; Wrangler fixed this for Worker-scoped tokens in 4.151.3. The "Unable to retrieve email… `User->User
Details->Read`" line that follows isn't the cause: after any authentication error, Wrangler prints who you're logged
in as, and a narrow token can't read your email. The workflow now uses `wrangler-action@v4` with Wrangler pinned to
4.171.1. When you update the pin, stay at 4.151.3 or later.

If a deploy still fails with code 10000, either switch to the **Edit Cloudflare Workers** token (Step 2), or check
whether the failing request in the log is about routes or custom domains, which a Worker-scoped token can't manage.

## Sign-in and the installed app

Once loaded, the app runs from its offline copy, so it keeps working after the Access session ends (and without a
network). What stops is updates: Cloudflare answers the app's update checks with its sign-in page. When the app
sees that, it shows "Your sign-in to the app's site has expired, so the app can't get updates" with a **Sign in**
button, which loads `/?signin` past the offline copy so Cloudflare can ask for the code; the app then loads as usual.
A long session (1 month) keeps that rare. The check asks only for the app's own `sw.js`, the request the browser
makes anyway to look for updates (NFR-ARCH-1).

The offline copy must leave Cloudflare's own addresses, `/cdn-cgi/…`, to the network: Access finishes a sign-in at
`/cdn-cgi/access/authorized`, which sets its cookie. Up to 26.12.09 the offline copy answered that address with the
app itself, so signing in never took and the notice kept coming back. A browser stuck that way needs the old offline
copy removed once:

1. In Edge or Chrome, open `edge://serviceworker-internals` (or `chrome://serviceworker-internals`).
2. Find `https://provisionlens.emmenwood.com/` and choose **Unregister**. Don't clear the site's data: that deletes
   the rolling backups and any working copy not yet saved to the file.
3. Close the installed app and open the site in a browser tab. Cloudflare asks for the code, the latest version loads,
   and the installed app uses it from then on.

## Day-to-day administration

- **Add or remove a user:** Zero Trust › Access controls › Policies › `ProvisionLens users`, edit the **Emails** list,
  **Save**. A removed user's current session lasts until it expires; to end it now, revoke it (below).
- **End someone's session now:** Zero Trust › **Team & Resources › Users** (older: **My Team › Users**), select the
  user, **Revoke session**.
- **See who signed in:** Zero Trust › **Insights › Logs** (older: **Logs › Access**).
- **Roll back a bad release:** Workers & Pages › provisionlens › **Deployments**, pick an earlier version and deploy
  it. Installed apps get the older build through the usual reload prompt.
- **Rotate the token:** create a new one (Step 2), update the GitHub secret, delete the old token.

## Adding another private app

Repeat Steps 2–6 with its own names: a Worker (say `otherapp`) deployed from its own repo with its own
`wrangler.jsonc`, the custom domain `otherapp.emmenwood.com`, and Access on that Worker with `ProvisionLens users` or
a new list (rename the shared policy to something like `Family` if you like). The app must be built for the root
of its hostname (Vite's default).

## Putting something on emmenwood.com itself

Deploy another Worker (or any site) and attach `emmenwood.com` (and `www.emmenwood.com` if you like) as its custom
domain. It's public unless you put it behind Access. Keep private apps on their own subdomains, not paths under it.

## If something goes wrong

- **Authentication error [code: 10000] after "Uploaded provisionlens":** see "The deploy error" above.
- **"No account id found":** the `CLOUDFLARE_ACCOUNT_ID` secret is missing.
- **A blank page or 404s for `/assets/...`:** the deploy didn't use `dist/`; check `assets.directory` in
  `wrangler.jsonc`.
- **No sign-in page:** Step 6 isn't done, or "Previews only" was chosen instead of "All traffic".
- **Users get no code email:** check spam; One-time PIN emails come from `noreply@notify.cloudflare.com`. The address
  must exactly match one in the policy.
- **The installed app doesn't update:** it waits for **Reload** (by design, NFR-ARCH-7). If it never offers one, its
  sign-in may have expired: look for the sign-in notice, or open `https://provisionlens.emmenwood.com/?signin`.

# Atlas inside HighLevel (Marketplace app Custom Page)

Written 2026-12-12 on branch `ghl-embed`. Not yet tested in a browser.

## Goal

Open Atlas as a HighLevel Marketplace app **Custom Page**. HighLevel shows a Custom Page
in an **iframe** (a page inside its own page). Before this change the browser said
"refused to connect", because Atlas told browsers never to show it in a frame.

Nothing about GoHighLevel's data changes: Atlas still only reads GoHighLevel through
`src/lib/ghl/client.ts`, read-only. No SSO, OAuth or HighLevel Shared Secret yet.

## 1. Who may frame Atlas

| | Before | After |
|---|---|---|
| `X-Frame-Options` | `DENY` | removed (it can't name another site; DENY would block HighLevel) |
| CSP `frame-ancestors` | `'none'` | `'self' https://app.gohighlevel.com https://app.leadconnectorhq.com` + extras |

- Exact addresses only, no wildcards (owner, 2026-12-12).
- Extras: `GHL_FRAME_ANCESTORS` (Vercel setting, not a secret), space-separated, for a
  white-label HighLevel address, e.g. `https://app.ouragency.com`. Each entry must be
  `https://` + a domain name (optional port), lowercase, no `*`, quotes, semicolons,
  commas, path or trailing slash; at most 5. A bad entry **stops the build** with a
  message naming it, so a typo can't quietly open or close framing.
- Code: `src/lib/frame-ancestors.ts`, used by `next.config.ts`. Every other header is unchanged.

## 2. Cookies inside the frame

Inside HighLevel, Atlas is a "third-party" site. Browsers only send its cookies there when
they are `SameSite=None; Secure`, and Chrome keeps them only when they are also
`Partitioned` (a separate cookie jar per parent site).

| Cookie | Before (hosted) | After (hosted) | On this computer (http://127.0.0.1:3200) |
|---|---|---|---|
| Sign-in (Supabase) | `sb-<project>-auth-token`, HttpOnly, Lax, Secure | `atlas-auth`, HttpOnly, None, Secure, Partitioned | HttpOnly, Lax (unchanged) |
| Preview (`atlas_preview`) | HttpOnly, **Strict**, Secure | HttpOnly, None, Secure, Partitioned | HttpOnly, Lax |
| Home layout | `atlas_home`, HttpOnly, Lax, Secure | `atlas_home_v2`, HttpOnly, None, Secure, Partitioned | HttpOnly, Lax |
| Welcome (invite step) | HttpOnly, Lax, Secure | HttpOnly, None, Secure, Partitioned | HttpOnly, Lax |
| Theme, BizToad mode (saved by the page) | Lax, Secure | None, Secure, Partitioned (old copy removed first) | Lax |

Why the new names: a partitioned cookie and an old unpartitioned one can live side by side
under the **same name**, and the browser may send the stale one. For the sign-in cookie that
could mean a sign-out loop, so it gets a new name and the old one is simply never read.
**Everyone signs in once (password + two-factor) after this goes live.** Home layout
choices reset once too.

Removing a cookie now passes the same rules (`Partitioned` included); without them the
browser would not remove a partitioned cookie.

**Separate jars:** signing in inside HighLevel does not sign you in to Atlas opened on its
own tab, and the other way round. That is how partitioned cookies work.

**Writes stay protected.** With `SameSite=None` the browser sends the cookie on requests
from other sites too. Next.js refuses any server action whose `Origin` isn't Atlas itself
(we never set `serverActions.allowedOrigins`; a guardrail pins that). Inside the frame the
page is Atlas, so its own requests pass.

### Route handlers (`route.ts`)

Next's Origin check covers server actions only, not `route.ts` files. Audit (2026-12-12):

| Route | Methods | Changes data? | Called by | Lock |
|---|---|---|---|---|
| `src/app/api/owner-summary/route.ts` | GET | No (the database logs each read) | the owner's own dashboard, outside Atlas | `Authorization: Bearer` key (fingerprint, constant time) + database check + rate limit; never reads the sign-in cookie |
| `src/app/auth/confirm/route.ts` | GET | Yes: signs the invited person in | the invite email link, outside Atlas | one-time `token_hash` checked by Supabase; **new:** only a real page visit in a tab (`Sec-Fetch-Mode: navigate`, `Sec-Fetch-Dest: document`), so another site's image, fetch or frame is refused before the token is used |

There are no POST/PUT/PATCH/DELETE routes and no `pages/api`. `src/app/manifest.ts` and
`src/app/robots.ts` are static GET files with no data.

For the future: any route handler that answers POST/PUT/PATCH/DELETE must start with
`const blocked = rejectCrossOrigin(request); if (blocked) return blocked;`
(`src/lib/same-origin.ts`: Origin must be present and exactly Atlas's own `https://` origin,
and `Sec-Fetch-Site` must be `same-origin` when sent). A route that outside services call
(webhook, cron) must instead be added to the guardrail's `OUTSIDE_CALLERS` list with its
own secret or signature check pinned. The guardrail also lists every route and its
methods, so adding one is always a deliberate change to the test.

## 3. Flows checked

- **Invite email → `/auth/confirm` → `/welcome` → `/mfa`:** opened from the email in a normal
  tab, so it works as before (the cookies just live in Atlas's own jar).
- **`/mfa` (set up and enter code):** server actions + redirects inside the frame; no pop-ups.
- **Sign out:** server action, redirects to `/login` inside the frame.
- **`window.top` / `window.open`:** Atlas had none. The new help only *compares*
  `window.self` with `window.top`; it never moves or reads the HighLevel page (guardrail).
- Outside links already open in a new tab (`target="_blank" rel="noopener noreferrer"`).

## 4. Safari fallback

Safari (and Chrome with every third-party cookie blocked) won't keep the sign-in cookie
inside someone else's page. On `/login` and `/mfa`, `FrameSignInHelp` checks, in the browser
only, with a throwaway test cookie:

- not in a frame: nothing shown;
- in a frame, cookies work: small "Open Atlas in a new tab" link;
- in a frame, cookies blocked: a note ("This browser won't keep you signed in inside
  HighLevel…") with the same link.

## Risks

- **Clickjacking (lowered, not zero):** HighLevel's app pages (and any white-label address
  you add) can now show Atlas in a frame. A bug or malicious script on those pages could
  overlay Atlas and trick a click. Exact addresses (no wildcards) keep this to HighLevel's
  own app, not every customer subdomain.
- **SameSite=None:** cookies now ride along on cross-site requests. Server actions are
  protected by Next's Origin check; pages that only read are not changed by a cross-site
  request. Keep it that way: never add GET routes that change data, and never set `allowedOrigins`.
- **One-time sign-in** for everyone after deploy (new cookie name).
- **Safari** users inside HighLevel will likely need the new-tab link.
- `next.config.ts` now imports a file from `src/`; the build will show if that fails.

## How to test (after deploying a preview on Vercel)

Chrome, inside HighLevel (Custom Page pointing at the Atlas address):
1. Page loads (no "refused to connect"). DevTools → Network → document → Response headers:
   `content-security-policy` contains the frame-ancestors line above; no `x-frame-options`.
2. Sign in, enter the two-factor code, reach Home. DevTools → Application → Cookies:
   `atlas-auth…` shows SameSite None, Secure, HttpOnly, Partitioned (partition key = HighLevel).
3. Save something (e.g. a check-in), switch theme, sign out; each works and stays in the frame.
4. Open a page from another site that tries to frame Atlas: it must be refused.

Chrome, Atlas in its own tab: sign in again once; everything works as before.

Safari, inside HighLevel: if sign-in can't stick, the yellow note and
"Open Atlas in a new tab" link appear; the link opens Atlas normally.

Invite: send a test invite, open the email link in a normal tab, choose a password,
set up two-factor.

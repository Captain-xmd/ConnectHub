# ConnectHub
Real social app: sign-up/login, posts, likes, comments, follows, search, delete own posts.

## Setup
1. Create a free project at https://supabase.com.
2. SQL Editor -> paste and run `supabase/schema.sql`.
3. Project Settings -> API: copy the URL and anon key into `js/config.js`.
4. Authentication -> URL Configuration: add your site URL (and `http://localhost:5500`) to Site URL / Redirect URLs.
5. Run locally with any static server (VS Code "Live Server", or `npx serve`) and open `login.html`.
6. Deploy free on Vercel or GitHub Pages (static, no build step).

## Feature pack (v5)
Run `supabase/schema_v5.sql` once in the Supabase SQL Editor (after v4). It adds blocks, reports, unread tracking and the trending function.

- **Password reset**: "Forgot password?" on `login.html` emails a link to `reset.html`. In Supabase -> Authentication -> URL Configuration, add `https://YOUR-SITE/reset` (and `/reset.html`, plus `http://localhost:5500/reset.html` for local testing) to Redirect URLs.
- **Terms and Privacy**: `terms.html` and `privacy.html`, linked from the login page, settings and the sidebar. Replace the `[add your contact email here]` placeholders.
- **Report and block**: buttons on posts, comments and DMs. Reports land in Supabase -> Table Editor -> `reports`. Blocked users are managed in Settings.
- **Unread badge**: Messages nav badge, per-chat badges, tab title count and the installed-app icon badge.
- **Hashtags and trending**: `#tags` in posts are clickable and filter the feed; "Trending topics" shows real counts for the last 7 days.
- **Syntax highlighting**: fenced code blocks (```js, ```py, ```sql ...) are coloured by `js/highlight.js`.
- **PWA**: `manifest.webmanifest`, `sw.js` (offline shell) and `js/pwa.js` ("Install app" buttons). Bump `VERSION` in `sw.js` when you ship changes.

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

## Feature pack (v6): profiles, mentions, admin
Run `supabase/schema_v6.sql` once in the SQL Editor (after v5).

- **Public profile pages**: click any name (posts, comments, Who to follow, Explore, @mentions) to open that person's profile with follow, message, report and block. Shareable as `index.html#@username`.
- **@mentions**: `@username` in a post or comment becomes a link and sends that person a notification (created by a database trigger, so it can't be faked). Code blocks are ignored and blocked users are skipped.
- **Admin dashboard** (`admin.html`): review reports, dismiss/mark reviewed, delete reported posts or comments, ban and unban users. To make yourself an admin, run this once (replace the username):
  `insert into public.admins (user_id) select id from public.profiles where username = 'YOUR_USERNAME';`
  Banned accounts can still read but cannot post, comment, message or add statuses. The "Admin" link only appears for admins, and every action is re-checked on the server.

## Feature pack (v7): edit and delete messages
Run `supabase/schema_v7.sql` once (after v6). In Messages, hover your own message (always visible on touch screens) for ✎ edit (text only) and 🗑 delete. Edits show "edited"; deleting removes the message, and any photo/video/voice file, for both people. A database trigger makes sure recipients can still only mark messages read, never rewrite them.

## Multiple tabs and devices
ConnectHub no longer locks to one tab. You can stay signed in on several tabs, windows and devices at once. Note: a browser keeps one login per site, so to use two different accounts at the same time, use a second browser, a private window, or another device.

## Google sign-in
1. Google Cloud Console -> APIs & Services -> Credentials -> Create OAuth client ID (Web application). Add Authorized redirect URI `https://YOUR-PROJECT-REF.supabase.co/auth/v1/callback` and your site as an Authorized JavaScript origin.
2. Supabase -> Authentication -> Providers -> Google: enable it and paste the Client ID and Client Secret.
3. Supabase -> Authentication -> URL Configuration: add `https://YOUR-SITE/login` and `/login.html` (plus `http://localhost:5500/login.html` for local testing) to Redirect URLs.
New Google users get a profile through the existing sign-up trigger (username from the email name, full name from Google). No SQL changes needed.

## Feature pack (v8): follow lists, edit posts/comments, push notifications
Run `supabase/schema_v8.sql` once (after v7).

- **Followers / following lists**: tap the counts on any profile to see the people, follow or unfollow them, or open their profile.
- **Edit posts and comments**: "Edit" on your own posts and "edit" on your own comments. Edited ones show "edited". Only the text can change (a database trigger locks media, author and dates).
- **Push notifications** (new messages, @mentions, new followers), delivered even when the app is closed:
  1. Generate keys once on your computer: `npx web-push generate-vapid-keys`.
  2. Put the **public** key in `js/config.js` as `VAPID_PUBLIC_KEY`. Never put the private key in the repo.
  3. In Vercel -> Settings -> Environment Variables add: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (Supabase -> Project Settings -> API, the secret key), `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (e.g. `mailto:you@example.com`) and `PUSH_SECRET` (any long random string). Redeploy.
  4. In the SQL Editor run the commented `insert into public.push_config ...` block at the bottom of `schema_v8.sql`, with the same `PUSH_SECRET` value.
  5. Each user turns it on in Settings -> push_notifications. On iPhone the app must be installed to the Home Screen first.

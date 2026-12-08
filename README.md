# ConnectHub
Real social app: sign-up/login, posts, likes, comments, follows, search, delete own posts.

## Setup
1. Create a free project at https://supabase.com.
2. SQL Editor -> paste and run `supabase/schema.sql`.
3. Project Settings -> API: copy the URL and anon key into `js/config.js`.
4. Authentication -> URL Configuration: add your site URL (and `http://localhost:5500`) to Site URL / Redirect URLs.
5. Run locally with any static server (VS Code "Live Server", or `npx serve`) and open `login.html`.
6. Deploy free on Vercel or GitHub Pages (static, no build step).

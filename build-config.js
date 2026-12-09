// Optional: used only if you set "Build Command" to `node build-config.js` on Vercel.
// Writes js/config.js from the SUPABASE_URL and SUPABASE_ANON_KEY environment variables.
// If they are not set, js/config.js is left as it is.
const fs = require("fs");
const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_ANON_KEY;
if (!url || !key) { console.log("No env vars set; keeping js/config.js as is."); process.exit(0); }
fs.writeFileSync("js/config.js",
  "window.CONNECTHUB = " + JSON.stringify(Object.assign({ SUPABASE_URL: url, SUPABASE_ANON_KEY: key }, process.env.VAPID_PUBLIC_KEY ? { VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY } : {}), null, 2) + ";\n");
console.log("js/config.js written from environment variables.");

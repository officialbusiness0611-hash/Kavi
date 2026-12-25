# Kavi website
1. Copy .env.example to .env and fill it (OmniDimension API key, Razorpay test keys, SECRET).
2. npm install && node --env-file=.env server.js  (Node 20+), then open http://localhost:3000
3. Deploy to an HTTPS host with a persistent disk (users.json holds accounts). Set NODE_ENV=production.
4. APK: enter your live URL at pwabuilder.com, download the Android package, put the APK in public/ and link it.
5. iPhone: Share > Add to Home Screen. Windows/macOS: Install from Chrome or Edge.
To rename: change APP_NAME, the title and h1 in public/index.html, and public/manifest.json.
Before launch: add privacy policy, terms, refund policy, password reset, and a real database.

## Desktop apps
1. Deploy the website first.
2. On GitHub: Settings > Secrets and variables > Actions > Variables, add APP_URL (your live https link).
3. Actions > Build desktop apps > Run workflow.
4. In Render set DOWNLOAD_BASE to https://github.com/USER/REPO/releases/download/apps-v1
   The repository must be public for visitors to download. Never commit .env or keys.

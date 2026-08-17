import { getRedirectUri, requiredEnv, verifyState } from "../lib/spotify.js";

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export default async function handler(req, res) {
  try {
    const { code, error, state } = req.query;

    if (error) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "text/plain");
      res.end(`Spotify authorization failed: ${error}`);
      return;
    }

    if (!code || !verifyState(state)) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "text/plain");
      res.end("Missing code or invalid OAuth state. Start again from /api/login.");
      return;
    }

    const clientId = requiredEnv("SPOTIFY_CLIENT_ID");
    const clientSecret = requiredEnv("SPOTIFY_CLIENT_SECRET");
    const redirectUri = getRedirectUri(req);
    const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");

    const tokenRes = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: {
        "Authorization": `Basic ${basic}`,
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri
      })
    });

    const data = await tokenRes.json().catch(() => ({}));

    if (!tokenRes.ok) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "text/plain");
      res.end(`Token exchange failed: ${tokenRes.status}\n${JSON.stringify(data, null, 2)}`);
      return;
    }

    const refreshToken = data.refresh_token;

    if (!refreshToken) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "text/plain");
      res.end("Spotify did not return a refresh token. Try removing app access from your Spotify account and login again.");
      return;
    }

    res.statusCode = 200;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(`<!doctype html>
<html>
  <head>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Spotify Refresh Token</title>
    <style>
      body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; max-width: 760px; margin: 40px auto; padding: 0 20px; line-height: 1.5; }
      code, pre { background: #f4f4f4; border-radius: 8px; }
      pre { padding: 16px; overflow-wrap: anywhere; white-space: pre-wrap; }
    </style>
  </head>
  <body>
    <h1>Spotify login worked</h1>
    <p>Granted scopes: <code>${escapeHtml(data.scope || "(none returned)")}</code></p>
    <p>Copy this refresh token into Vercel as <code>SPOTIFY_REFRESH_TOKEN</code>.</p>
    <pre>${escapeHtml(refreshToken)}</pre>
    <p>After adding it, redeploy/restart the Vercel project. Then test <code>/api/widgy-current</code> and <code>/api/widgy-control?action=playpause</code>.</p>
  </body>
</html>`);
  } catch (err) {
    res.statusCode = 500;
    res.setHeader("Content-Type", "text/plain");
    res.end(err.stack || err.message);
  }
}
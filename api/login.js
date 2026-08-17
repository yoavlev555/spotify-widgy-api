import { createState, getRedirectUri, requiredEnv } from "../lib/spotify.js";

export default async function handler(req, res) {
  try {
    const clientId = requiredEnv("SPOTIFY_CLIENT_ID");
    const redirectUri = getRedirectUri(req);
    const state = createState();

    const params = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      scope: "user-read-playback-state user-modify-playback-state user-library-read user-library-modify",
      redirect_uri: redirectUri,
      state,
      show_dialog: "true"
    });

    res.statusCode = 302;
    res.setHeader("Location", `https://accounts.spotify.com/authorize?${params.toString()}`);
    res.end();
  } catch (err) {
    res.statusCode = 500;
    res.setHeader("Content-Type", "text/plain");
    res.end(err.message);
  }
}
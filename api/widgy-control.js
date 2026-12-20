import {
  assertWidgetSecret,
  getCurrentPlayback,
  getSpotifyAccessToken,
  handleCors,
  sendJson,
  sleep,
  invalidatePlaybackCache,
  setTrackSaved
} from "../lib/spotify.js";

function normalizeAction(action) {
  const value = String(action || "").toLowerCase().trim();

  if (["next", "forward", "forwards", "skip", "skip-next"].includes(value)) return "next";
  if (["previous", "prev", "back", "backward", "backwards"].includes(value)) return "previous";
  if (["playpause", "toggle", "toggle-playback"].includes(value)) return "playpause";
  if (value === "play") return "play";
  if (value === "pause") return "pause";
  if (["like", "favorite", "save"].includes(value)) return "like";
  if (["unlike", "unfavorite", "unsave", "remove-favorite"].includes(value)) return "unlike";
  if (["togglelike", "toggle-like", "togglefavorite", "toggle-favorite"].includes(value)) return "togglelike";

  return null;
}

async function spotifyControl(accessToken, action) {
  let endpoint;
  let method = "POST";

  if (action === "next") {
    endpoint = "https://api.spotify.com/v1/me/player/next";
  } else if (action === "previous") {
    endpoint = "https://api.spotify.com/v1/me/player/previous";
  } else if (action === "play") {
    endpoint = "https://api.spotify.com/v1/me/player/play";
    method = "PUT";
  } else if (action === "pause") {
    endpoint = "https://api.spotify.com/v1/me/player/pause";
    method = "PUT";
  } else {
    throw new Error(`Unsupported action: ${action}`);
  }

  const spotifyRes = await fetch(endpoint, {
    method,
    headers: {
      "Authorization": `Bearer ${accessToken}`
    }
  });

  if (!spotifyRes.ok && spotifyRes.status !== 204) {
    const details = await spotifyRes.json().catch(() => ({}));
    const err = new Error(`Spotify ${action} request failed`);
    err.status = spotifyRes.status;
    err.details = details;
    throw err;
  }
}

export default async function handler(req, res) {
  if (handleCors(req, res)) return;

  try {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJson(res, 405, { ok: false, error: "Use GET or POST" });
      return;
    }

    const action = normalizeAction(req.query?.action || req.body?.action);

    if (!action) {
      sendJson(res, 400, {
        ok: false,
        error: "Missing or invalid action. Use action=next, previous, playpause, play, pause, like, unlike, or togglelike."
      });
      return;
    }

    // Keyless only for widget actions; everything else still needs the secret
    const KEYLESS = ["playpause", "next", "previous", "togglelike"];
    if (!KEYLESS.includes(action)) assertWidgetSecret(req);

    // Simple rate limit: 30 calls a minute
    const hits = (globalThis.__widgetHits ??= []);
    const now = Date.now();
    while (hits.length && hits[0] < now - 60000) hits.shift();
    if (hits.length >= 30) {
      sendJson(res, 429, { ok: false, error: "Too many requests" });
      return;
    }
    hits.push(now);

    const accessToken = await getSpotifyAccessToken();

    if (action === "like" || action === "unlike" || action === "togglelike") {
      const playback = await getCurrentPlayback(accessToken);
      const trackId = playback.track?.id;

      if (!trackId) {
        sendJson(res, 409, { ok: false, error: "No active track to like/unlike." });
        return;
      }

      const saved = action === "togglelike" ? !playback.track.is_favorite : action === "like";

      await setTrackSaved(accessToken, trackId, saved);
      invalidatePlaybackCache();

      sendJson(res, 200, {
        ok: true,
        requested_action: action,
        action: saved ? "like" : "unlike",
        is_favorite: saved,
        message: `Spotify track ${saved ? "liked" : "unliked"}.`
      });
      return;
    }

    let finalAction = action;

    if (action === "playpause") {
      const playback = await getCurrentPlayback(accessToken);
      finalAction = playback.is_playing ? "pause" : "play";
    }

    await spotifyControl(accessToken, finalAction);
    invalidatePlaybackCache();

    // For next/previous/playpause, Spotify Connect may need a moment to update playback state.
    // Keep this short so Widgy tap actions do not time out.
    await sleep(100);

    sendJson(res, 200, {
      ok: true,
      requested_action: action,
      action: finalAction,
      message: `Spotify ${finalAction} sent.`
    });
  } catch (err) {
    sendJson(res, err.status || 500, {
      ok: false,
      error: err.message,
      details: err.details || null
    });
  }
}
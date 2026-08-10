import {
  assertWidgetSecret,
  getCurrentPlayback,
  getSpotifyAccessToken,
  handleCors,
  sendJson,
  sleep,
  invalidatePlaybackCache
} from "../lib/spotify.js";

function normalizeAction(action) {
  const value = String(action || "").toLowerCase().trim();

  if (["next", "forward", "forwards", "skip", "skip-next"].includes(value)) return "next";
  if (["previous", "prev", "back", "backward", "backwards"].includes(value)) return "previous";
  if (["playpause", "toggle", "toggle-playback"].includes(value)) return "playpause";
  if (value === "play") return "play";
  if (value === "pause") return "pause";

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

    assertWidgetSecret(req);

    const action = normalizeAction(req.query?.action || req.body?.action);

    if (!action) {
      sendJson(res, 400, {
        ok: false,
        error: "Missing or invalid action. Use action=next, previous, playpause, play, or pause."
      });
      return;
    }

    const accessToken = await getSpotifyAccessToken();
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
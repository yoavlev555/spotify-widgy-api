import { assertWidgetSecret, getCurrentPlaybackCached, getSpotifyAccessToken, handleCors, sendJson } from "../lib/spotify.js";

export default async function handler(req, res) {
  if (handleCors(req, res)) return;

  try {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJson(res, 405, { ok: false, error: "Use GET or POST" });
      return;
    }

    assertWidgetSecret(req);

    const accessToken = await getSpotifyAccessToken();
    const playback = await getCurrentPlaybackCached(accessToken);
    const track = playback.track || null;

    const progressPercent = track?.duration_ms && track?.progress_ms !== null
      ? Math.max(0, Math.min(100, Math.round((track.progress_ms / track.duration_ms) * 100)))
      : null;

    sendJson(res, 200, {
      ok: true,
      is_playing: Boolean(playback.is_playing),
      has_track: Boolean(playback.has_track),
      name: track?.name || "",
      artist: track?.artist || "",
      album: track?.album || "",
      duration: track?.duration || "",
      progress: track?.progress || "",
      remaining: track?.remaining || "",
      duration_ms: track?.duration_ms ?? null,
      progress_ms: track?.progress_ms ?? null,
      remaining_ms: track?.remaining_ms ?? null,
      progress_percent: progressPercent,
      album_image_url: track?.album_image_url || "",
      spotify_url: track?.spotify_url || "",
      is_favorite: Boolean(track?.is_favorite),
      device_name: playback.device?.name || "",
      device_type: playback.device?.type || "",
      updated_at: new Date().toISOString()
    });
  } catch (err) {
    sendJson(res, err.status || 500, {
      ok: false,
      error: err.message,
      details: err.details || null
    });
  }
}
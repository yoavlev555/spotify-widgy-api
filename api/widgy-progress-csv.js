import { assertWidgetSecret, getCurrentPlaybackCached, getSpotifyAccessToken, handleCors } from "../lib/spotify.js";

function sendCsv(res, status, csv) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,x-widget-secret");
  res.status(status).setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(csv);
}

export default async function handler(req, res) {
  if (handleCors(req, res)) return;

  try {
    if (req.method !== "GET" && req.method !== "POST") {
      sendCsv(res, 405, "Progress\n0\n");
      return;
    }

    assertWidgetSecret(req);

    const accessToken = await getSpotifyAccessToken();
    const playback = await getCurrentPlaybackCached(accessToken);
    const track = playback.track || null;

    const progressPercent = track?.duration_ms && track?.progress_ms !== null
      ? Math.max(0, Math.min(100, Math.round((track.progress_ms / track.duration_ms) * 100)))
      : 0;

    // Widgy table/gauge-friendly CSV format:
    // Progress
    // 50
    sendCsv(res, 200, `Progress\n${progressPercent}\n`);
  } catch (err) {
    // Return a valid CSV even on errors so Widgy does not break the table/gauge.
    sendCsv(res, err.status || 500, "Progress\n0\n");
  }
}
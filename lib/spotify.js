import crypto from "node:crypto";

export function requiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing environment variable: ${name}`);
  }
  return value;
}

export function getBaseUrl(req) {
  const proto = req.headers["x-forwarded-proto"] || "https";
  const host = req.headers.host;
  return `${proto}://${host}`;
}

export function getRedirectUri(req) {
  // Prefer explicit env var because Spotify requires exact redirect URI matching.
  return process.env.SPOTIFY_REDIRECT_URI || `${getBaseUrl(req)}/api/callback`;
}

export function createState() {
  const secret = requiredEnv("OAUTH_STATE_SECRET");
  const payload = {
    ts: Date.now(),
    nonce: crypto.randomBytes(16).toString("hex")
  };
  const rawPayload = JSON.stringify(payload);
  const sig = crypto.createHmac("sha256", secret).update(rawPayload).digest("base64url");
  return Buffer.from(JSON.stringify({ payload, sig })).toString("base64url");
}

export function verifyState(state) {
  const secret = requiredEnv("OAUTH_STATE_SECRET");
  if (!state) return false;

  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(state, "base64url").toString("utf8"));
  } catch {
    return false;
  }

  if (!parsed?.payload || !parsed?.sig) return false;

  const rawPayload = JSON.stringify(parsed.payload);
  const expected = crypto.createHmac("sha256", secret).update(rawPayload).digest("base64url");

  const givenBuffer = Buffer.from(parsed.sig);
  const expectedBuffer = Buffer.from(expected);
  if (givenBuffer.length !== expectedBuffer.length) return false;
  if (!crypto.timingSafeEqual(givenBuffer, expectedBuffer)) return false;

  const ageMs = Date.now() - parsed.payload.ts;
  return ageMs >= 0 && ageMs < 10 * 60 * 1000;
}

let _cachedToken = null;
let _tokenExpiresAt = 0;
let _grantedScope = null;

let _cachedPlayback = null;
let _playbackExpiresAt = 0;

export async function getSpotifyAccessToken() {
  if (_cachedToken && Date.now() < _tokenExpiresAt) {
    return _cachedToken;
  }

  const clientId = requiredEnv("SPOTIFY_CLIENT_ID");
  const clientSecret = requiredEnv("SPOTIFY_CLIENT_SECRET");
  const refreshToken = requiredEnv("SPOTIFY_REFRESH_TOKEN");

  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");

  const tokenRes = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      "Authorization": `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken
    })
  });

  const data = await tokenRes.json().catch(() => ({}));

  if (!tokenRes.ok) {
    throw new Error(`Spotify token refresh failed: ${tokenRes.status} ${JSON.stringify(data)}`);
  }

  const expiresIn = typeof data.expires_in === "number" ? data.expires_in : 3600;
  _cachedToken = data.access_token;
  _grantedScope = data.scope || null;
  _tokenExpiresAt = Date.now() + (expiresIn - 60) * 1000;

  return _cachedToken;
}

export function handleCors(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,x-widget-secret");
  res.setHeader("Access-Control-Max-Age", "86400");
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return true;
  }
  return false;
}

export function assertWidgetSecret(req) {
  const expectedSecret = requiredEnv("WIDGET_SECRET");
  const providedSecret = req.headers["x-widget-secret"] || req.query?.secret || req.query?.widget_secret;

  if (!providedSecret || providedSecret !== expectedSecret) {
    const err = new Error("Unauthorized");
    err.status = 401;
    throw err;
  }
}

export function sendJson(res, status, data) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,x-widget-secret");
  res.status(status).setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data, null, 2));
}

export function formatMs(ms) {
  if (typeof ms !== "number" || Number.isNaN(ms)) return null;
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function normalizePlayback(data) {
  if (!data || !data.item) {
    return {
      ok: true,
      is_playing: false,
      has_track: false,
      track: null
    };
  }

  const item = data.item;
  const artists = Array.isArray(item.artists)
    ? item.artists.map((artist) => artist.name).filter(Boolean)
    : [];

  const durationMs = typeof item.duration_ms === "number" ? item.duration_ms : null;
  const progressMs = typeof data.progress_ms === "number" ? data.progress_ms : null;
  const remainingMs = durationMs !== null && progressMs !== null
    ? Math.max(0, durationMs - progressMs)
    : null;

  return {
    ok: true,
    is_playing: Boolean(data.is_playing),
    has_track: true,
    track: {
      id: item.id || null,
      type: item.type || null,
      name: item.name || null,
      artist: artists.join(", ") || null,
      artists,
      album: item.album?.name || null,
      album_image_url: item.album?.images?.[0]?.url || null,
      duration_ms: durationMs,
      duration: formatMs(durationMs),
      progress_ms: progressMs,
      progress: formatMs(progressMs),
      remaining_ms: remainingMs,
      remaining: formatMs(remainingMs),
      spotify_url: item.external_urls?.spotify || null,
      uri: item.uri || null
    },
    device: data.device ? {
      id: data.device.id || null,
      name: data.device.name || null,
      type: data.device.type || null,
      is_active: Boolean(data.device.is_active),
      volume_percent: data.device.volume_percent ?? null
    } : null,
    repeat_state: data.repeat_state ?? null,
    shuffle_state: data.shuffle_state ?? null,
    timestamp: data.timestamp ?? null
  };
}

export async function checkTrackSaved(accessToken, trackId) {
  if (!trackId) return false;

  const savedRes = await fetch(`https://api.spotify.com/v1/me/library/contains?uris=${encodeURIComponent(`spotify:track:${trackId}`)}`, {
    method: "GET",
    headers: {
      "Authorization": `Bearer ${accessToken}`
    }
  });

  const data = await savedRes.json().catch(() => null);

  if (!savedRes.ok) {
    const err = new Error("Spotify check-saved-track request failed");
    err.status = savedRes.status;
    err.details = { ...data, token_scope: _grantedScope };
    throw err;
  }

  return Boolean(data?.[0]);
}

export async function setTrackSaved(accessToken, trackId, saved) {
  if (!trackId) {
    const err = new Error("Missing trackId for save/unsave request");
    err.status = 400;
    throw err;
  }

  const savedRes = await fetch(`https://api.spotify.com/v1/me/library?uris=${encodeURIComponent(`spotify:track:${trackId}`)}`, {
    method: saved ? "PUT" : "DELETE",
    headers: {
      "Authorization": `Bearer ${accessToken}`
    }
  });

  if (!savedRes.ok && savedRes.status !== 200 && savedRes.status !== 204) {
    const details = await savedRes.json().catch(() => ({}));
    const err = new Error(`Spotify ${saved ? "save" : "remove"}-track request failed`);
    err.status = savedRes.status;
    err.details = details;
    throw err;
  }
}

export async function getCurrentPlayback(accessToken) {
  const spotifyRes = await fetch("https://api.spotify.com/v1/me/player", {
    method: "GET",
    headers: {
      "Authorization": `Bearer ${accessToken}`
    }
  });

  if (spotifyRes.status === 204) {
    return {
      ok: true,
      is_playing: false,
      has_track: false,
      track: null,
      message: "No active Spotify playback found."
    };
  }

  const data = await spotifyRes.json().catch(() => ({}));

  if (!spotifyRes.ok) {
    const err = new Error("Spotify current playback request failed");
    err.status = spotifyRes.status;
    err.details = data;
    throw err;
  }

  const playback = normalizePlayback(data);

  if (playback.has_track && playback.track?.id) {
    playback.track.is_favorite = await checkTrackSaved(accessToken, playback.track.id);
  }

  return playback;
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function invalidatePlaybackCache() {
  _cachedPlayback = null;
  _playbackExpiresAt = 0;
}

export async function getCurrentPlaybackCached(accessToken) {
  const ttlMs = Number(process.env.PLAYBACK_CACHE_MS || 5000);

  if (_cachedPlayback && Date.now() < _playbackExpiresAt) {
    return _cachedPlayback;
  }

  const playback = await getCurrentPlayback(accessToken);
  _cachedPlayback = playback;
  _playbackExpiresAt = Date.now() + Math.max(0, ttlMs);
  return playback;
}
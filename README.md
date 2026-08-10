# Widgy Spotify Optimized Backend with Controls

This Vercel backend is optimized for Widgy. It keeps Spotify display data in combined/cached endpoints and uses one single control endpoint for next, previous/back, and play/pause.

## Serverless functions included

Files inside `/api`:

- `/api/login` — one-time Spotify OAuth login to generate a refresh token
- `/api/callback` — receives Spotify OAuth callback and displays the refresh token
- `/api/widgy-current` — JSON endpoint for all current song metadata
- `/api/widgy-progress-csv` — CSV endpoint for only the gauge progress column
- `/api/widgy-all-csv` — one combined CSV endpoint for progress + name + artist + album + image URL
- `/api/widgy-control` — one control endpoint for next, previous/back, play, pause, and play/pause toggle

That is 6 serverless functions, under Vercel Hobby's 12-function deployment limit.

## Environment variables

Set these in Vercel:

```env
SPOTIFY_CLIENT_ID=your_spotify_client_id
SPOTIFY_CLIENT_SECRET=your_spotify_client_secret
SPOTIFY_REDIRECT_URI=https://widgy-spotify.vercel.app/api/callback
OAUTH_STATE_SECRET=your_random_oauth_state_secret
WIDGET_SECRET=your_widget_secret
SPOTIFY_REFRESH_TOKEN=your_refresh_token_after_login
PLAYBACK_CACHE_MS=5000
```

## Important OAuth note

The login endpoint now requests:

```text
user-read-playback-state user-modify-playback-state
```

If your existing refresh token was generated from the read-only version, go to `/api/login` again and replace `SPOTIFY_REFRESH_TOKEN` in Vercel with the new refresh token.

## Display endpoints

Combined CSV:

```text
https://widgy-spotify.vercel.app/api/widgy-all-csv?secret=YOUR_WIDGET_SECRET
```

JSON:

```text
https://widgy-spotify.vercel.app/api/widgy-current?secret=YOUR_WIDGET_SECRET
```

Gauge-only CSV:

```text
https://widgy-spotify.vercel.app/api/widgy-progress-csv?secret=YOUR_WIDGET_SECRET
```

## Control endpoint

Use only in a tap action / JavaScript button, never as a JSON data source.

```text
https://widgy-spotify.vercel.app/api/widgy-control?action=next&secret=YOUR_WIDGET_SECRET
https://widgy-spotify.vercel.app/api/widgy-control?action=previous&secret=YOUR_WIDGET_SECRET
https://widgy-spotify.vercel.app/api/widgy-control?action=playpause&secret=YOUR_WIDGET_SECRET
```

Aliases:

- `action=forward` -> next
- `action=back`, `action=backward`, `action=backwards` -> previous
- `action=toggle` -> playpause
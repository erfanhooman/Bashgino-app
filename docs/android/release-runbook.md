# Android release runbook — publish, then move the policy

Operational companion of [ADR-020](../../../Bashgino) (server-owned release
policy, 426 gate, version telemetry). Client code:
`src/services/appUpdate/*`, `src/store/appUpdate.ts`,
`src/components/appUpdate/AppUpdateGate.tsx`. Server side: `apps.appconfig`
(`AppPolicy`, `GET /api/v1/app/config/`, `GET /api/v1/app/metrics/`) and
`core/middleware/app_version.py` in the `Bashgino` repository.

## 1. Cut the build (tag → GitHub Release)

```bash
git tag -a v1.3.0 -m "Bashgino Android 1.3.0"
git push origin v1.3.0
```

`.github/workflows/android-release.yml` runs `npm run verify`, prebuilds, builds
a signed APK + AAB and attaches them to the GitHub Release. The workflow stamps
`versionName = 1.3.0` and `versionCode = 10300`
(`major*10000 + minor*100 + patch`) into `app.json` — the same formula the
policy uses, so a tag and its policy numbers always agree.

The landing's same-origin link `https://bashgino.ir/download/android` 302s to
`releases/latest/download/bashgino-android.apk`, so the newest build becomes
the direct download with no landing change.

## 2. Upload to the stores (manual — by design)

Myket and Cafe Bazaar have no CI upload API. Upload the **AAB/APK** from the
release in both publisher panels and wait until **both** listings are live.
Submission order matters: a policy floor raised before the new build is
available in a store locks those users out until the store approves it.

## 3. Move the policy (Django admin → App release policies)

| Field | Meaning |
| --- | --- |
| `min_supported_version(_code)` | Hard floor. Below it every `/api/v1/` call (except `/app/config/`, `/health/`) answers `426 APP_UPDATE_REQUIRED`. `0` / `0.0.0` = no gate. |
| `latest_version(_code)` | Newest advertised build. At/above the floor and below this → dismissible banner only. |
| `message_fa` / `message_en` | Copy shown on the blocking screen (fa is what the app renders). |
| `is_active` | Untick to disable the gate for the platform without deleting the row. |

Order for a release:

1. Right after tagging, set `latest_version` / `latest_version_code` — old
   installs get the optional banner, nothing is blocked.
2. Once the new build is live in **both** stores, raise
   `min_supported_version(_code)` to the version you are retiring.
3. To roll back a bad policy, lower the floor (or untick `is_active`) — the
   change reaches a foregrounded app on its next check (≤ 60 s config cache,
   plus a foreground re-check).

Seeded row: `android` with a zero floor (`0002_seed_android_policy`), so
deploying the gate never locks out installs already in the wild.

## 4. Verify

```bash
# Public config (anonymous, cacheable) — policy + store links
curl -s https://api.bashgino.ir/api/v1/app/config/ | jq

# Blocked build → 426 envelope with the update instructions
curl -si https://api.bashgino.ir/api/v1/muscles/ \
  -H "X-App-Platform: android" -H "X-App-Version: 1.0.0" -H "X-App-Version-Code: 10000" | head -20

# Current build → 200
curl -s -o /dev/null -w "%{http_code}\n" https://api.bashgino.ir/api/v1/muscles/ \
  -H "X-App-Platform: android" -H "X-App-Version: 1.3.0" -H "X-App-Version-Code: 10300"

# Web PWA must never be gated (no app headers → 200)
curl -s -o /dev/null -w "%{http_code}\n" https://api.bashgino.ir/api/v1/muscles/

# Store links + direct APK
curl -sIL https://bashgino.ir/download/android | grep -i -E "^(HTTP|location|content-disposition)"
```

## 5. Telemetry (staff only)

Every native request bumps the Redis hash `app:stats:<YYYYMMDD>:<platform>`
(`<version>|requests`, `<version>|426`, `<version>|5xx`, 14-day TTL). Read it
with a staff session/bearer token:

```bash
curl -s "https://api.bashgino.ir/api/v1/app/metrics/?day=$(date -u +%Y%m%d)" \
  -H "Authorization: Bearer <staff-access-token>" | jq
```

Response: `total_requests`, `update_required_426`, `active_versions`, and per
version `requests`, `update_required`, `server_errors`, `share`,
`server_error_rate`. Watch `active_versions` shrink against `426` before
deciding the old build is gone; `server_error_rate` is the server-side 5xx rate
per version.

## 6. Compatibility discipline

- `/api/v1` stays additive; breaking changes go to `/api/v2`.
- Keep v1 working through store review plus an adoption window.
- Raise the floor only after the new build is live in both stores.
- Client-side crash reporting is not wired; 5xx rate is computed server-side
  from the counters above.

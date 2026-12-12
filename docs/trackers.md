# Tracker Subtitle Sources

BttrSubs can look up subtitle attachments directly from Node.js. Each saved install link has its own accounts, settings, session state and private files. **All six options start disabled.** Neither a tracker account nor an AI subscription is needed for ordinary BttrSubs use. The existing iTunes adapter is unchanged.

## Upgrade on Whatbox

For an existing checkout of this fork on the feature branch, back up `.env` and `.whatbox/cache` privately, or the actual `CACHE_DIR` if you changed it. Keep `CONFIG_SECRET`, the cache path and the public origin unchanged. Run over SSH with your normal user account.

```sh
cd "$HOME/BttrSubs"
python3 scripts/whatbox.py stop
git pull --ff-only origin feature/itunes-ai
python3 scripts/whatbox.py install
python3 scripts/whatbox.py start
python3 scripts/whatbox.py status
```

For a fresh installation use the [rootless Whatbox guide](whatbox.md). The existing installer installs the pinned Node dependencies. No extra daemon, Python provider package or elevated privileges are needed. Check both your host's rules and your tracker's policy on automated downloads, shared IPs, remote logins and account use on seedboxes. Some sites may bind sessions to a particular IP. Never transfer a session to a forbidden host.

## Docker

The [Compose example](../docker-compose.example.yml) builds this branch for the host and keeps one service. A fresh setup needs the normal [.env settings](../.env.example). Set a long random `CONFIG_SECRET`, a public HTTPS origin and access passwords before exposing the service.

```sh
git clone --branch feature/itunes-ai https://github.com/nicpaesk/BttrSubs.git
cd BttrSubs
cp .env.example .env
chmod 600 .env
# Fill in .env privately before continuing.
docker compose -f docker-compose.example.yml up -d --build
```

For an upgrade, use the same Compose project, named volume or bind mount at `/app/cache`, `CONFIG_SECRET` and public URL as before. Keep your existing `.env`. If your Compose file references an older image, use `build: .` with this checkout as its build context and rebuild. Keep the existing writable `/tmp` tmpfs for temporary files and the unprivileged user. The existing release workflow targets AMD64 and ARM64. No new architecture-specific binaries or extra containers are needed.

## Configure a source

1. Save a private configuration with your usual languages and at least one existing source. For dialogue in the original audio, select **English Subtitles** if you want English. **English Dub** is a different track.
2. Open **Tracker Subtitle Sources** on the saved configuration, the final setup screen or that link's dashboard row. Keep the install URL private. Each person should get a different installation. The installation URL itself authorizes playback and can allow configuration if the server has no addon password.
3. Enable a provider, enter its own account details, then confirm that automated access is permitted. Leave it disabled if the rules are unclear. **Save** before using **Test connection**. A successful test checks the documented request below. It cannot prove a particular film has usable subtitles.
4. Optionally adjust priority between −10 and 10. Zero is neutral. Higher values break ties after quality, machine policy, season, hash, cut, release and episode matching. Private sources get no automatic retail boost. An explicit community credit or approved translation entry counts as human unless machine indicators are present. A streaming-service name in a release is insufficient to establish official provenance.
5. Start playback. If a tracker was slow, wait about 20–30 seconds and reopen or refresh the subtitle list. Clients that keep a list may need playback reopened. A title can be absent, restricted or fail identity checks. **Refresh status** shows local counters and the latest error without making another site request.

**Save** rotates that provider's private references and discards its old state, including cached derived translations. Blank credential fields keep saved values on the same origin. On a shared computer, check for unwanted password-manager autofill. **Clear cache** keeps account settings but removes local sessions, files and derived results, resets statistics and invalidates issued links. **Disable** and save to suspend use. **Remove account** also erases saved credentials. For permanent revocation, revoke the token, passkey or session at the provider as well. Removing a local credential cannot invalidate remote tokens or recall copies already read by a player.

## Compatibility matrix

The public site checks below were unauthenticated GETs on 2026-12-12 from one network. HTTP numbers describe a page response or redirect, not account validity or a working subtitle service. **All six new adapters have deterministic mock tests. No private login, subscription inference or end-to-end live subtitle download was verified in this work.** A verified protocol and a site's permission to automate it are separate questions.

| Source and public response | Subtitle discovery and media | Authentication and connection test | Languages and verification |
|---|---|---|---|
| Karagarga and forum, both 200 | Completed approved movie translation entries and their forum attachments. No TV. | Tracker username/password plus optional separate forum credentials. Tests both logins. **Forum robots disallows crawling. Obtain explicit permission for automation on both sites before use.** | English is the reference implementation's documented language. Other unambiguous supported row labels are accepted and tested synthetically. Account required. |
| HDBits, 302 | Movies by IMDb and episodes by TVDB series ID and season. The official JSON subtitle call needs a release ID from a constrained identifier lookup. Only attachments are fetched. | Username and passkey. Test runs the IMDb lookup for `tt0120737`. | Recognized flags, including `uk` for English, `br` for Brazilian Portuguese, `gr` for Greek, `cn` and `hk` for Chinese variants. No inferred Ukrainian from `uk`. Account required. |
| AvistaZ, 200 | Mapped movie or individual episode release pages with independent downloads | Authorized session cookie and optional matching User-Agent. Test checks `/rules` without following a redirect. | Recognized labels, including Asian languages and regional variants. Authorized release page required for retrieval. |
| CinemaZ, 200 | Mapped international movie or episode release pages with independent downloads | Same method as AvistaZ, with a separate CinemaZ account and cookie jar | Recognized attachment labels. Authorized release page required for retrieval. |
| UNIT3D subtitle API v1, site-dependent | ID-filtered movie or episode search, including identified ZIP packs, on approved instances with the extension | Bearer key. Requires a successful `/api/subtitles/status` with search and download permissions | ISO language codes. [Proposal 5599](https://github.com/HDInnovations/UNIT3D/pull/5599) was open at review. No named deployment assumed. Requires a compatible host and key. |
| YIFY Subtitles, 200 | Public movie release subtitle community. IMDb listing, individual detail page, then ZIP. Separate from any video tracker. | No credentials. Test checks the public homepage. | Recognized language names, SDH and ratings. Live [Nosferatu listing](https://yifysubtitles.ch/movie-imdb/tt0013442) parsed five entries in four languages, and a detail page exposed a ZIP. ZIP access returned HTTP 403 with a challenge. No workaround attempted. |

### Additional communities investigated

For the unimplemented entries below, no reliable, authorized standalone subtitle search and download pair was established in the reviewed sources. Their **subtitle** languages, media coverage, authentication scheme, API rates, caching rights and redistribution terms remain unverified unless specified. The presence of a video index, a subtitle language flag, an upload feature or a working login page does not establish those facts. The application sends no requests to these sites on the strength of the table alone.

| Candidate | Public response | Findings and decision |
|---|---|---|
| PassThePopcorn | passthepopcorn.me 200 | PTPAPI reads subtitle options from metadata. No independently downloadable subtitle API established. |
| Cinematik | cinematik.net 302 | No verified automated method for individual community translations. |
| Secret Cinema | secret-cinema.pw 200 | No verified attachment contract, including for archival titles. |
| AsianCinema | asiancinema.me 404 | Operational status unresolved. No confirmed API extension. |
| BeyondHD | beyond-hd.me 302 | Release metadata alone is insufficient to fetch subtitles. |
| BroadcastTheNet | broadcasthe.net 200 | No verified subtitle-only episode endpoint. |
| HD-Torrents | hd-torrents.org 200 | No confirmed independent attachment route or automation policy. |
| PrivateHD | privatehd.to 200 | No validated equivalent to the AvistaZ and CinemaZ subtitle routes. |
| ExoticaZ | exoticaz.to 200 | Network membership cannot establish the same attachment contract. |
| AnimeTorrents | animetorrents.me 200 | No confirmed route for separate subtitle files. |
| Blutopia | blutopia.cc 302 | No confirmation of subtitle API v1. No preset. |
| Aither | aither.cc 302 | No confirmation of subtitle API v1. No preset. |
| FearNoPeer | fearnopeer.com 503 | Availability unresolved. No confirmed extension. |
| LAT-Team | lat-team.com 302 | No confirmed standalone API for regional translations. |
| TorrentLeech | torrentleech.org 403 | Access denied. No authenticated investigation. |
| RuTracker | Connection blocked by network | No verified permitted method for independent forum subtitle files. |
| Nyaa | nyaa.si 200 | Torrent indexes alone do not satisfy subtitle-only discovery. |
| Anime Tosho | animetosho.org 200 | Existing native BttrSubs anime attachment integration retained. No duplicate provider. |
| TsukiHime | No new probe | Existing BttrSubs anime subtitle archive support retained. |

### Account-specific details

**Karagarga** uses the tracker search for completed entries, verifies title and year or an explicit IMDb match, and follows approved forum topics only. It tries up to three titles and scans at most three topics per lookup. The forum fields default to the tracker credentials if omitted. The tracker and forum have separate cookie jars. A missing form token, interactive challenge or expired login can block the operation. See the [forum crawler policy](https://forum.karagarga.in/robots.txt).

**HDBits** checks up to six release IDs, ordered by evidence from the playing filename. It never requests torrent data. A series needs a positive TVDB ID and an episode-specific file or usable pack. Filename and size evidence are not treated as an OpenSubtitles hash.

**AvistaZ and CinemaZ** require a session explicitly authorized for the deployment. Supply the session as `name=value` pairs separated by semicolons. Do not enter a password or access-control challenge token. The reference providers rely on a release-page URL from library history. A Stremio subtitle request has no reliable equivalent. Instead, supply your own authorized release pages in the matching provider's encrypted settings, one per line. Example syntax with fictitious identifiers follows.

```text
tt1234567=https://avistaz.to/torrent/123-film
tt7654321:1:2=https://avistaz.to/torrent/456-show
```

For CinemaZ use `https://cinemaz.to/torrent/...`. Use the actual canonical page without query strings. The parser accepts up to 200 mappings per account and checks up to four pages per title or episode. Save a full replacement list to change mappings. An IMDb ID in the page, or a known title followed by the year, must agree. TV pages also need episode evidence. No general torrent search or title-only fallback is used. A session bound to another IP, two-factor prompt or challenge requires manual resolution with the site.

**UNIT3D** requires the operator to set `TRACKER_UNIT3D_ORIGINS` to a comma-separated list of exact public HTTPS origins in `.env` and restart the service. Pick one approved origin per installation and enter a key issued by that site. The service sends IDs, selected languages and, when usable, the playing filename and size. It requests up to three pages of 50 results and checks returned IDs, type, episode and pack metadata. The proposed API documents 30 calls per minute per user. Do not enable a site unless its operator confirms support and permission.

**International titles** use Cinemeta and, when already configured on this link under iTunes & AI, TMDB's official find, external ID and alternative-title responses. The optional key is used only with TMDB. Title metadata can include the original name and translated aliases. Missing identities, conflicting years and explicit mismatches are omitted. Source coverage depends on the labels actually provided. No local movie file is required.


## Privacy, translation and storage

- Keep `CONFIG_SECRET` and backups secure. Use HTTPS and a separate private installation per person. Do not share links or leave them in reverse-proxy access logs. Anyone with an install URL can use that installation's playback permissions. The administrator controls the server and can access its files.
- Credentials, account mappings and session records use the existing server-side AES-256-GCM store. Users can replace secrets without reading them back. Requests use fixed origins, verified public DNS addresses, TLS, no redirect following and separate session state. The server alone constructs authenticated download URLs. Players receive opaque references bound to a link and provider configuration. No video, audio or torrent files are sent to a tracker by these adapters.
- An active account, current server-side ticket and valid local authentication check are required to serve a private file, including from cache. Successful checks have a ten-minute local validity window. **This is not a guaranteed remote session expiry time.** An upstream revocation might only be noticed on the next remote request. A rejected login invalidates local authorization. Refresh the list to renew a stale check. Replace expired account credentials or cookies and test again. Do not keep refreshing a challenged site.
- **Private storage** and **AI translation** are separate opt-ins. With storage off, lookup records stay in process memory, with temporary working files in a private directory under the operating system's temporary folder. Session state, account settings and counters remain encrypted on disk. A temporary file ticket lasts up to 30 minutes. Idle workspaces are swept every minute and on normal exit. A crash or forced termination can leave temporary files on a non-tmpfs host. Use a private temporary area and protect server storage. If even temporary working copies or persistent login state are prohibited, do not enable the source.
- Turn storage on only when permitted. Search metadata is encrypted. Working subtitles and sync outputs are regular files in a private provider directory. Saved file tickets last up to 24 hours. Old private metadata and outputs are subject to the existing daily cleanup, with two days for metadata and 14 days for working files and translations. These are age thresholds for unused files, not a deletion deadline. Use **Clear cache** to invalidate immediately. A backup may still contain prior data.
- Translation requires both opt-ins and an enabled [AI backend and mode](itunes-ai.md). The ordinary machine-translation preference does not authorize generation. Explicitly confirm that you may send the dialogue to the selected backend and any configured fallback, create derivatives and keep cached results. This applies to both LLM API and Codex. The AI engine uses the selected source's existing timing and styling path. The source provider and explicit translator credit, if available, appear with the track. Tracker credentials, account names and private URLs are excluded from AI requests. Normal usage limits and pricing still apply.
- No tracker attachment can silently substitute for a public translation source. Generated results and partial work are scoped by the installation and the provider configuration. Revoking permission invalidates related offers, aborts active tracker translations and prevents cached retries. A long job can require renewing access, reopening the title and retrying. No user is granted an administrator's tracker session.

## Performance and troubleshooting

The adapters start in parallel with conventional sources and share the existing list deadline. Each has a maximum 750 ms foreground wait. Work can continue inside BttrSubs, with an 18-second search budget and a 12-second file budget. Some providers, particularly HDBits, normally need a second list request on a cold search. Refresh after 20–30 seconds. A slow search cannot attach a private source as a hidden fallback to a different track. Automatic synchronization or a player prefetch can download a listed attachment before manual selection.

Requests for the same search or file share work inside a single account. Operations serialize within the account, with at most five pending keys per provider configuration and 32 across the process. Positive lookups are kept for five minutes and misses for 90 seconds. BttrSubs imposes a local 24-request rolling minute window, at least 1.1 seconds between HDBits requests and 500 ms elsewhere. A site's rules may be stricter. Other than the UNIT3D contract above there is **no verified universal rate or caching permission**. Disable access where the rules cannot be met. Never redistribute private files.

| Symptom | Action |
|---|---|
| Connection succeeds but no tracks appear | Refresh after the background search finishes. Check language and HI settings, embedded-track preference, episode ID and edition. On AvistaZ and CinemaZ verify the saved release page. Check that the mapped page has its own subtitle downloads. |
| Login rejected, interactive challenge or HTTP 403 | Stop and review the site's policy. Update an authorized session or key when appropriate. No CAPTCHA solver, proxy workaround, sign-in bypass or challenge automation is included. |
| HTTP 429 or outage | Wait for the displayed cooldown. The client honors Retry-After, backs off on transient lookup errors and pauses after repeated failures. Login submissions and file downloads are not automatically replayed on failure. |
| Missing or expired track | Refresh the subtitle list. Changing provider settings, disabling, clearing or removing an account invalidates old references. Check the original link is still active. |
| Translation missing | Check the two permissions, source languages, AI mode, limits and model. A forced-only or machine-translated source is ineligible. A fallback translation is suppressed when an acceptable target track exists. |
| Invalid file | Supported text includes SRT, WebVTT, ASS and SSA. A text SUB with recognized timings can work. Bitmap SUB/IDX, frame-number MicroDVD, SUP, RAR, 7z, encrypted archives, ambiguous TV packs, redirects and non-subtitle payloads are unsupported. |

**Refresh status** reports the most recent local authentication result, cooldown, search count, failed searches, average search duration including queue time, successful downloads, combined search and file cache hit rate and timing success among played sync attempts. A dash means there are no observations. These are local counters for that provider configuration. They do not measure site-wide availability or grant permissions.

ZIPs are never unpacked onto the filesystem by member name. The reader limits network payloads to 8 MiB, individual scripts to 4 MiB, total declared extraction to 32 MiB and archives to 128 entries. It rejects traversal, unsafe members, excessive expansion and invalid checksums. Episode selection uses BttrSubs' existing pack logic and explicit season and episode evidence for packs. Warm files are compared by normalized content, including cue times, styling, forced and hearing-impaired state. Distinct cuts or translations stay separate. Cold copies can both appear before their contents are available. No extra download is made solely for deduplication.

## Reference implementations

The adapters were written in TypeScript against published request and response behavior. No Python provider is launched. The only new direct runtime dependency is the pinned MIT HTML parser. See [notices](../THIRD_PARTY_NOTICES.md).

- [Bazarr](https://github.com/morpheus65535/bazarr/tree/bfe4593/custom_libs/subliminal_patch/providers) and [Bazarr+](https://github.com/LavX/bazarr/tree/3fae6e4) under GPLv3 supplied examples of provider selection, login, manual lookup, release history and archive handling.
- The [MIT Bazarr+ Provider Catalog](https://github.com/LavX/bazarr-provider-catalog/tree/feb51a6/docs/provider-notes) documents the individual contracts and includes synthetic tests. Its UNIT3D contract was checked against the [proposed server implementation](https://github.com/HDInnovations/UNIT3D/pull/5599/files). No stock UNIT3D deployment is assumed to expose these routes.
- [Subliminal](https://github.com/Diaoul/subliminal/tree/1a562d2/src/subliminal/providers) under MIT and [Sublarr](https://github.com/Abrechen2/sublarr/tree/14ff630/backend/providers/hub/bundles) under GPLv3 were cross-checked for additional independent sources. [Subflux](https://github.com/cplieger/subflux/tree/main/internal/provider/hdbits) under AGPLv3 documents additional HDBits language flags and API status handling. [PTPAPI](https://github.com/kannibalox/PTPAPI/blob/a47a431/src/ptpapi/api.py) was inspected for metadata versus independent downloads.
- New synthetic fixtures and route tests live in [test/trackers.test.ts](../test/trackers.test.ts). Run `npm run typecheck`, `npm test`, `npm run build` and `npm run bench` when refreshing a contract. Recheck permissions with the site operator, avoid collecting real account data in fixtures and use the per-link connection test before enabling playback.

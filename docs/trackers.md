# Tracker Subtitle Sources

BttrSubs can look up subtitle attachments directly from Node.js. Each saved install link has its own accounts, settings, session state and private files. **All sources here start disabled.** Neither a tracker account nor an AI subscription is needed for ordinary BttrSubs use. The existing iTunes adapter is unchanged.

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

Public checks were made without login on 2026-12-12 from one network. HTTP status alone cannot establish that an account or download works. All listed adapters have deterministic tests. No private tracker account was used. Confirm permission to automate access separately.

| Source and public response | Subtitle discovery and media | Authentication and connection test | Languages and verification |
|---|---|---|---|
| HDBits, 302 | Movies by IMDb and episodes by TVDB series ID and season. The official JSON subtitle call needs a release ID from a constrained identifier lookup. Only attachments are fetched. | Username and passkey. Test runs the IMDb lookup for `tt0120737`. | Recognized flags, including `uk` for English, `br` for Brazilian Portuguese, `gr` for Greek, `cn` and `hk` for Chinese variants. No inferred Ukrainian from `uk`. Account required. |
| UNIT3D subtitle API v1, site-dependent | ID-filtered movie or episode search, including identified ZIP packs, on approved instances with the extension | Bearer key. Requires a successful `/api/subtitles/status` with search and download permissions | ISO language codes. [Proposal 5599](https://github.com/HDInnovations/UNIT3D/pull/5599) was open at review. No named deployment assumed. Requires a compatible host and key. |
| YIFY Subtitles, 200 | Public movie release subtitle community. IMDb listing, individual detail page, then ZIP. Separate from any video tracker. | No credentials. Test checks the public homepage. | Recognized language names, SDH and ratings. Live [Nosferatu listing](https://yifysubtitles.ch/movie-imdb/tt0013442) parsed five entries in four languages, and a detail page exposed a ZIP. ZIP access returned HTTP 403 with a challenge. No workaround attempted. |

### External subtitle hosts

The [PassThePopcorn subtitle manager](https://passthepopcorn.me/wiki.php?action=article&id=102#subtitlemanager) requires release language information. Uploaders may also link to approved external hosts. BttrSubs queries the sources independently. It sends nothing to PTP and cannot guarantee an exact copy of a member's link.

The first four entries use the existing source controls. For the next four, open **Tracker Subtitle Sources** on the saved configuration, enable the sources you want, review their permissions and select **Save** followed by **Test connection**. Each runs in Node.js. The test checks a public page for Titrari and SubSynchro, a fixed title for PlanetDP or one authenticated search for SubX. A successful connection alone cannot establish file availability. Add the relevant language to your profile or preferred translation sources.

| PTP host | How to enable it | Support and evidence |
|---|---|---|
| OpenSubtitles | OpenSubtitles in ordinary sources | Existing V3+ integration with optional OpenSubtitles.com API search. No direct import of .org links. |
| SubDL | SubDL in ordinary sources with your key | Existing API search and downloads. Review PTP's linked forum guidance before posting links there. |
| Addic7ed | Gestdown in ordinary sources | Existing indirect TV episode coverage. No direct Addic7ed account or movie integration. |
| Subtitle Cat | Subtitle Cat alongside another source | Existing title-based lookup and machine-translation policy. |
| Titrari | Titrari, no credentials | Romanian and English movies and episodes by IMDb. Reads the search form and result HTML. Preserves translator credits and requires an episode match inside a season archive. |
| SubSynchro | SubSynchro, no credentials | French movies. Checks up to two title spellings and the year. Reads up to five release pages with files, prioritizing the playing filename. |
| Subdivx | Subdivx via SubX | Spanish films and episodes. Generate a key with [SubX](https://subx-api.duckdns.org/docs/getting-started/authentication/) and enter it only in this provider's password field. The independent index receives the IMDb ID, media type and season when available. Choose generic Spanish to include unlabelled results. Regional choices require evidence in the description. [SubX limits](https://subx-api.duckdns.org/docs/guides/rate-limits/) apply. Public health returned OK. Credentialed search and downloads were tested only with mocks. |
| PlanetDP | Experimental, no credentials. Keep disabled. | [Listing check required](#planetdp). The original service appears closed. The current domain returned HTTP 403 here. Movie and episode retrieval has only been tested with synthetic responses. |
| Podnapisi | Unavailable | The www hostname had no DNS record and the apex had no A record at review. See [catalog status](https://github.com/LavX/bazarr-provider-catalog/blob/feb51a6/docs/provider-notes/podnapisi.md). |
| Subscene | Retired | Listed as defunct by PTP. No verified replacement for its old link targets. |

The compiled adapters were tested with public responses on Node 22.24.0 and in live searches and downloads through a test transport using the development network’s required HTTPS proxy. The ordinary direct HTTPS client timed out on this network. SubSynchro returned four French releases of *Seconds* (1966). One ZIP yielded 981 SRT cues. Titrari returned five Romanian matches for *Dune* (2021). One RAR5 yielded 1,187 SRT cues. Connectivity on a specific Whatbox IP and playback in a player remain unverified. No downloaded material is distributed.

### Additional communities investigated

For the unimplemented entries below, no reliable, authorized standalone subtitle search and download pair was established in the reviewed sources. Their **subtitle** languages, media coverage, authentication scheme, API rates, caching rights and redistribution terms remain unverified unless specified. The presence of a video index, a subtitle language flag, an upload feature or a working login page does not establish those facts. The application sends no requests to these sites on the strength of the table alone.

| Candidate | Public response | Findings and decision |
|---|---|---|
| PassThePopcorn | passthepopcorn.me 200 | Release subtitle labels and optional external links. See [external host coverage](#external-subtitle-hosts). |
| Cinematik | cinematik.net 302 | Login page reports UNIT3D-rs. Subtitle API support unconfirmed. |
| Secret Cinema | secret-cinema.pw 200 | No verified attachment contract, including for archival titles. |
| AsianCinema | [eiga.moi](https://eiga.moi/) 200 | Login page reports UNIT3D v9.2.0. Its [web subtitle library](https://github.com/HDInnovations/UNIT3D/blob/v9.2.0/routes/web.php#L319-L327) does not establish deployment of the API extension. |
| BeyondHD | beyond-hd.me 302 | Release metadata alone is insufficient to fetch subtitles. |
| BroadcastTheNet | broadcasthe.net 200 | No verified subtitle-only episode endpoint. |
| HD-Torrents | hd-torrents.org 200 | No confirmed independent attachment route or automation policy. |
| Karagarga | Disabled | Subtitles are in [forum 88](https://forum.karagarga.in/index.php?showforum=88). The [forum crawler policy](https://forum.karagarga.in/robots.txt) disallows crawling. Automated retrieval is probably not permitted. BttrSubs makes no Karagarga login, search or attachment requests, including for previously enabled accounts. |
| PrivateHD | privatehd.to 200 | [API client](https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Indexers/Definitions/Abstract/AvistazTracker.cs) reads subtitle language tags. No verified API for subtitle files. No HTML access implemented. |
| AvistaZ and CinemaZ | Removed | Previous adapters required per-release page mappings and HTML parsing. A movie or series ID does not supply these pages. No independently verified attachment download API. |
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

Upgrading disables Karagarga, AvistaZ and CinemaZ and invalidates their playback references. If settings remain, **Erase inactive provider data** appears in Tracker Subtitle Sources for that link. Confirm only if you want to erase the saved credentials, sessions, mappings, caches and derived translations for **all three**. Other providers and backups are unaffected. Revoke any previously used sessions on the tracker itself.

### PlanetDP

Treat the original service as likely closed. A [community report from May 2025](https://www.pc.net.tr/sosyal/konu/altyazi-sitesi-planetdp-acilmiyor.6470/#post-11499) describes its closure. An [August 2026 snapshot](https://web.archive.org/web/20260818194729/https://www.planetdp.org/) still displayed news from 2020. A [December 2026 client report](https://github.com/BlackDamage-Plugin/mpv-trsub/blob/e63f1a7595d2c63a30df3cdd285e714b0d92a17e/README.md) saw a listing but could not verify a file download. We could not verify who operates the current site or whether downloads work.

Leave it disabled unless you trust the site and have permission. **Test connection** searches for a fixed public IMDb ID (`tt0120737`) and requires a recognizable Turkish or English subtitle row with a local detail link. It submits no viewing history and downloads no subtitle. A homepage alone fails. Each saved configuration needs its own successful check, including upgrades. Saving or clearing that provider resets the check. A failed retest, access denial or unexpected file format pauses use. Stop if blocked.

After a successful check, the adapter searches by IMDb first. If necessary it tries up to two known names with the release year and media type. It skips ambiguous title matches and conflicting IMDb IDs. It recognizes Turkish, English and other labeled languages, checks season and episode markers and requires an individually identifiable file in a pack. Selection submits the site's download form in the same session. No account credentials or challenge workarounds are supported.

### Account-specific details

**HDBits** checks up to six release IDs, ordered by evidence from the playing filename. It never requests torrent data. A series needs a positive TVDB ID and an episode-specific file or usable pack. Filename and size evidence are not treated as an OpenSubtitles hash.

**UNIT3D** requires the operator to set `TRACKER_UNIT3D_ORIGINS` to a comma-separated list of exact public HTTPS origins in `.env` and restart the service. Pick one approved origin per installation and enter a key issued by that site. The service sends IDs, selected languages and, when usable, the playing filename and size. It requests up to three pages of 50 results and checks returned IDs, type, episode and pack metadata. The proposed API documents 30 calls per minute per user. Do not enable a site unless its operator confirms support and permission.

**International titles** use Cinemeta and, when already configured on this link under iTunes & AI, TMDB's official find, external ID and alternative-title responses. The optional key is used only with TMDB. Title metadata can include the original name and translated aliases. Missing identities, conflicting years and explicit mismatches are omitted. Source coverage depends on the labels actually provided. No local movie file is required.


## Privacy, translation and storage

- Keep `CONFIG_SECRET` and backups secure. Use HTTPS and a separate private installation per person. Do not share links or leave them in reverse-proxy access logs. Anyone with an install URL can use that installation's playback permissions. The administrator controls the server and can access its files.
- Credentials and session records use the existing server-side AES-256-GCM store. Users can replace secrets without reading them back. Requests use fixed origins, verified public DNS addresses, TLS and separate session state. Only SubSynchro and PlanetDP can follow one explicitly allowed same-origin redirect to a public page or attachment. The server alone constructs authenticated download URLs. Players receive opaque references bound to a link and provider configuration. No video, audio or torrent files are sent to a tracker by these adapters.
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
| Connection succeeds but no tracks appear | Refresh after the background search finishes. Check language and HI settings, embedded-track preference, episode ID and edition. For SubSynchro check title and year. For SubX try generic Spanish. |
| Login rejected, interactive challenge or HTTP 403 | Stop and review the site's policy. Update an authorized session or key when appropriate. No CAPTCHA solver, proxy workaround, sign-in bypass or challenge automation is included. |
| HTTP 429 or outage | Wait for the displayed cooldown. The client honors Retry-After, backs off on transient lookup errors and pauses after repeated failures. Login submissions and file downloads are not automatically replayed on failure. |
| Missing or expired track | Refresh the subtitle list. Changing provider settings, disabling, clearing or removing an account invalidates old references. Check the original link is still active. |
| Translation missing | Check the two permissions, source languages, AI mode, limits and model. A forced-only or machine-translated source is ineligible. A fallback translation is suppressed when an acceptable target track exists. |
| Invalid file | Supported text includes SRT, WebVTT, ASS and SSA. A text SUB with recognized timings can work. Bitmap SUB/IDX, frame-number MicroDVD, SUP, 7z, encrypted archives, ambiguous TV packs, unapproved redirects and non-subtitle payloads are unsupported. |

**Refresh status** reports the most recent local authentication result, cooldown, search count, failed searches, average search duration including queue time, successful downloads, combined search and file cache hit rate and timing success among played sync attempts. A dash means there are no observations. These are local counters for that provider configuration. They do not measure site-wide availability or grant permissions.

ZIP and RAR members are read in memory. A maximum of two RAR workers run at once, each with a 3.5 second deadline. No additional system archive tools are required. The reader limits network payloads to 8 MiB, individual scripts to 4 MiB, total declared extraction to 32 MiB and archives to 128 entries. It rejects traversal, unsafe members, excessive expansion and invalid ZIP checksums. Episode selection uses BttrSubs' existing pack logic and explicit season and episode evidence for packs. Warm files are compared by normalized content, including cue times, styling, forced and hearing-impaired state. Distinct cuts or translations stay separate. Cold copies can both appear before their contents are available. No extra download is made solely for deduplication.

## Reference implementations

The adapters were written in TypeScript against published request and response behavior. No Python provider is launched. HTML parsing and RAR decoding use pinned npm dependencies. See [notices](../THIRD_PARTY_NOTICES.md).

- [Bazarr](https://github.com/morpheus65535/bazarr/tree/bfe4593/custom_libs/subliminal_patch/providers) and [Bazarr+](https://github.com/LavX/bazarr/tree/3fae6e4) under GPLv3 supplied examples of provider selection, login, manual lookup, release history and archive handling.
- The [MIT Bazarr+ Provider Catalog](https://github.com/LavX/bazarr-provider-catalog/tree/feb51a6/docs/provider-notes) documents the individual contracts and includes synthetic tests. Its UNIT3D contract was checked against the [proposed server implementation](https://github.com/HDInnovations/UNIT3D/pull/5599/files). No stock UNIT3D deployment is assumed to expose these routes.
- [Subliminal](https://github.com/Diaoul/subliminal/tree/1a562d2/src/subliminal/providers) under MIT and [Sublarr](https://github.com/Abrechen2/sublarr/tree/14ff630/backend/providers/hub/bundles) under GPLv3 were cross-checked for additional independent sources. [Subflux](https://github.com/cplieger/subflux/tree/main/internal/provider/hdbits) under AGPLv3 documents additional HDBits language flags and API status handling. [PTPAPI](https://github.com/kannibalox/PTPAPI/blob/a47a431/src/ptpapi/api.py) was inspected for metadata versus independent downloads.
- New synthetic fixtures and route tests live in [tracker tests](../test/trackers.test.ts) and [external host tests](../test/community-hosts.test.ts). Run `npm run typecheck`, `npm test`, `npm run build` and `npm run bench` when refreshing a contract. Recheck permissions with the site operator, avoid collecting real account data in fixtures and use the per-link connection test before enabling playback.

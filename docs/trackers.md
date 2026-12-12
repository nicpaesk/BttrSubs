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

### Regional and community sources

All eight are optional TypeScript adapters under **Tracker Subtitle Sources**. These sources use your installation's private cache, the existing ranker, synchronization and permission checks. No extra software or services are needed on Whatbox or in Docker. In **Configure**, add the languages you want to watch. For translation, add the source language under **iTunes & AI** too. Enable each provider separately, confirm permission, save and test. Adding the same service under **Other addons** can send duplicate requests.

| Source | Setup and lookup | Scope and limitations |
|---|---|---|
| [Jimaku](https://jimaku.cc/api/docs) | Generate a [Jimaku API key](https://jimaku.cc/account). Save a TMDB key in **iTunes & AI** for IMDb resolution. The connection test queries the public movie ID for *Tokyo Story* with your Jimaku key. | Japanese, movies and TV. Searches live-action and then anime by exact TMDB type and ID. AniList-only entries, unverified entries, ambiguous season matches and image-only files are skipped. A valid Jimaku key alone cannot resolve an IMDb ID. |
| [Stremio Community Subtitles](https://stremio-community-subtitles.top/) | Set languages and any connected providers in your SCS account. Paste its personal installation link. The test checks the manifest. | Movies and series in the languages your account returns. Includes community uploads and linked providers. SCS keeps viewing activity. An upstream result can be a timed notice when no file exists. BttrSubs rejects recognized SCS notices at download. |
| [Titlovi.com](https://titlovi.com/stremio/) | Get a personal [official Stremio installation link](https://stremio.titlovi.com/configure). Membership and enabled API access are required. Check the site's current supporter fees. Test loads the manifest. | Movies and TV in Serbian, Croatian, Bosnian, Macedonian, Slovenian and English. Public demo links and sign-in subtitles are excluded. Only files on the official add-on host are accepted. |
| [Subs.ro](https://subs.ro/api) | Generate an API key in your account. Test checks the v1.0 API quota. Searches by IMDb. | Romanian and other recognized labels including English. Movie and TV release details and translator credits are preserved. A season archive needs a matching episode inside. |
| [AltyazıDB](https://altyazidb.com/api-docs.php) | Use your own API key. The test requests the v1 account endpoint. | Turkish movies and TV by IMDb, season and episode. Requests individual and pack listings separately and requests the chosen episode from the pack. Provider AI markers follow the existing machine-translation policy. |
| [Napisy24](https://napisy24.pl/) | Enter your own username and password. Test uses a synthetic filename, size and hash with the HTTPS CheckSub endpoint. | Polish films and episodes. Requires the OpenSubtitles hash, byte size and filename. The ZIP arrives during search and stays scoped to your account. No plaintext fallback or shared account. Only supported text subtitle files in the ZIP can be used. |
| [BetaSeries](https://www.betaseries.com/api/) | Enter your developer API key. Test looks up a known show by IMDb. | TV only. Resolves an exact episode ID. Accepts French VF and English VO when supported by the show language or filename. Downloads use the public file host without your API key. |
| [TVsubtitles](https://www.tvsubtitles.net/) | No credentials. Test refreshes the public series directory. | Multiple languages, TV only. Matches a unique title and start year, then season and episode. The directory is cached per installation for up to a day. The client respects the download timer and reads only a literal local ZIP link. Changed markup or a challenge can stop retrieval. |

**Personal installation links** must start with `https://` or `stremio://` and end in `/manifest.json`. Use the link from the provider, never the BttrSubs or AIOStreams link. Treat it as a password. SCS and Titlovi receive the content ID plus filename, video hash and size when available. They remain external services subject to their own account policies. A successful manifest test cannot establish download entitlement.

**Playback and AI.** If the player does not supply a hash, AIOStreams file analysis may make it available on a later refresh. Napisy24 skips searches without it. For Jimaku, select Japanese as a preferred source if you want to translate Japanese captions. Enable private storage and AI use only when you have permission to keep files, create derivatives and send dialogue to the configured backend. Do not upload AI output to Jimaku. For normal playback leave both options off.

**Verification on 2026-12-12.** Synthetic tests cover all eight adapters. The compiled TVsubtitles adapter used a test HTTP transport through the development network's HTTPS proxy. For *House M.D.* S01E22 it found two English releases and one Spanish release, waited for the site's countdown, then downloaded and parsed the Spanish ZIP. Jimaku's public listings for [Pale Flower](https://jimaku.cc/entry/7559), [Late Spring](https://jimaku.cc/entry/10891) and [Kwaidan](https://jimaku.cc/entry/8990) exposed SRT files. The two public Stremio manifests were reachable. The public Titlovi demo returned login notices. Subs.ro's API specification loaded, but its API host and AltyazıDB returned HTTP 403 here. Napisy24's HTTPS endpoint responded to a public GET only. No account credentials were used, so authentication, private downloads, player compatibility and access from an individual Whatbox IP remain unverified. Leave blocked services disabled.


### Cinema and TV sources

Select **English Subtitles**, **French**, **Spanish** or **Portuguese (Brazil)** as needed. All ten sources below start disabled. In **Tracker Subtitle Sources**, enable the ones you are authorized to use, save and test each connection. Private storage and AI translation are separate opt-ins. The normal list may finish while a provider is still searching. Reopen it after 20–30 seconds to pick up late results. No new environment variables, Python packages or services are required.

For classic films, start with MovieSubtitles, Sous-Titres.eu, Archivo Argenteam and Legendei. These four need no account. A title lookup can use alternate names and years from the existing TMDB setting. Select Portuguese (Brazil) explicitly for Legendei and Legendas.net. Keep the existing SubDL and SubSource providers enabled if you use them.

| Source | Setup, languages and lookup | Verification and limitations |
|---|---|---|
| [MovieSubtitles.org](https://www.moviesubtitles.org/) | Public film directory, including English, French, Spanish and Brazilian Portuguese. Test reads the first letter index. | Downloaded English for *L’Avventura* (1960). Requires a unique title and year match in a queried index. |
| [Sous-Titres.eu](https://www.sous-titres.eu/) | Public French and English films and TV. Test checks the homepage. A bilingual ZIP can produce two separate language choices. | Downloaded French for *Ordet* (1955) and both languages for *House M.D.* S01E22. Requires film year or a unique matching series name and episode. |
| [Archivo Argenteam](https://arar.net.ar/) | Public Spanish community archive. Test checks its search form. | Found three releases of *Rashomon* (1950) and parsed the first ZIP. No new works after 2023. Ambiguous archival episode numbers are skipped. |
| [Legendei](https://legendei.net/) | Public Brazilian Portuguese. Test checks the homepage. Uses the Brazilian language label and checks the year, or an exact episode and matching video name. | Downloaded a Brazilian Portuguese release of *Rashomon*. Only direct post attachments are used. |
| [Legendas.net](https://desenvolvedor.legendas.net/reference/) | Brazilian Portuguese movies and episodes. Enter your account email and password. Test obtains a JWT from the public API. The client renews it before expiry or once after a 401. | Mock-tested. The free account quota is 15 downloads per day per the [API documentation](https://legendasnet.readme.io/reference/downloadmovie). An HTTP 200 quota notice is not a subtitle. The search reads up to 25 matches. |
| [Subtitulamos.tv](https://www.subtitulamos.tv/) | Public episodes. Includes Spanish regional labels, English and other recognized languages. Test queries the show directory. | Downloaded English for *House of the Dragon* S01E02. Checks the series and episode again after navigating the season selector. |
| [Subt.is](https://api.subt.is/) | Spanish movies. Sends available video hash, byte size and filename without its directory. Test uses a synthetic filename. Some results overlap with Subdivx. | Downloaded Spanish for *Parasite* (2019). Rejected a sequel filename under the IMDb ID for *The Matrix*. Unvalidated index entries need both filenames to agree with the requested title and year and a nonempty preview. |
| [SubF2M](https://subf2m.co/) | Public multilingual direct title pages. Test checks the homepage. Verifies IMDb and checks episode markers. | Downloaded English for *The Matrix*. Does not call the [disallowed search route](https://subf2m.co/robots.txt). Irregular title URLs, unverifiable series and season packs without episode evidence can be missed. |
| [Pipocas.tv](https://pipocas.tv/) | Portuguese, Brazilian Portuguese, English and Spanish. Enter your username and password. Test signs in and checks for account access. Limited to three detail pages per language. | Mock-tested. Uses the site's CSRF form, private cookies and one renewal on expiry. Enable only if account rules allow automation from your host. |
| [ASSRT](https://assrt.net/api/doc) | Subtitle service provided by [assrt.net](https://assrt.net). Enter a personal API token. Test checks quota. Sends the filename if present or title and year or episode. | Mock-tested. English requires an explicit English label. Also recognizes simplified and traditional Chinese. Ambiguous packs are skipped. The default 20 calls per minute are shared by IP. Other applications can consume the same allowance. |

**Scope of verification (2026-12-12).** Live examples used the compiled providers with the development environment's HTTPS proxy as the transport. Each example includes parsing an actual subtitle. No private accounts, Whatbox IP or player sessions were used. Tests cannot establish site-wide permission for your particular deployment. Stop on access restrictions. Do not copy restricted subtitles or send them to an AI backend without permission.

**Subscene overlap.** [SubDL](https://subdl.com/subscene-alternative) explicitly describes a searchable Subscene mirror. [SubSource](https://subsource.net/about) says it began with Subscene's English and Persian databases. BttrSubs already queries both with your API keys. This does not guarantee every archived file is returned. For example, the SubDL request asks for 30 results per page. These sources do not require a separate Subscene dump.

**Excluded sources.** [SuperSubtitles](https://www.feliratok.eu/robots.txt) disallows automated access. Subs4Free, Subs4Series, LegendasDivX and Yavka have challenge-dependent access, so there is no integration here. [TuSubtitulo](https://www.tusubtitulo.com/) displays a closure notice. No working secure HTTPS subtitle flow was established for the legacy BSPlayer SOAP service. The adapters never run third-party scripts or solve challenges.

### External subtitle hosts

The [PassThePopcorn subtitle manager](https://passthepopcorn.me/wiki.php?action=article&id=102#subtitlemanager) requires release language information. Uploaders may also link to approved external hosts. BttrSubs queries the sources independently. It sends nothing to PTP and cannot guarantee an exact copy of a member's link.

The first four entries use the existing source controls. For the next three, open **Tracker Subtitle Sources** on the saved configuration, enable the sources you want, review their permissions and select **Save** followed by **Test connection**. Each runs in Node.js. The test checks a public page for Titrari and SubSynchro or one authenticated search for SubX. A successful connection alone cannot establish file availability. Add the relevant language to your profile or preferred translation sources.

| PTP host | How to enable it | Support and evidence |
|---|---|---|
| OpenSubtitles | OpenSubtitles in ordinary sources | Existing V3+ integration with optional OpenSubtitles.com API search. No direct import of .org links. |
| SubDL | SubDL in ordinary sources with your key | Existing API search and downloads. Review PTP's linked forum guidance before posting links there. |
| Addic7ed | Gestdown in ordinary sources | Existing indirect TV episode coverage. No direct Addic7ed account or movie integration. |
| Subtitle Cat | Subtitle Cat alongside another source | Existing title-based lookup and machine-translation policy. |
| Titrari | Titrari, no credentials | Romanian and English movies and episodes by IMDb. Reads the search form and result HTML. Preserves translator credits and requires an episode match inside a season archive. |
| SubSynchro | SubSynchro, no credentials | French movies. Checks up to two title spellings and the year. Reads up to five release pages with files, prioritizing the playing filename. |
| Subdivx | Subdivx via SubX | Spanish films and episodes. Generate a key with [SubX](https://subx-api.duckdns.org/docs/getting-started/authentication/) and enter it only in this provider's password field. The independent index receives the IMDb ID, media type and season when available. Choose generic Spanish to include unlabelled results. Regional choices require evidence in the description. [SubX limits](https://subx-api.duckdns.org/docs/guides/rate-limits/) apply. Public health returned OK. Credentialed search and downloads were tested only with mocks. |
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

Upgrading disables Karagarga, PlanetDP, AvistaZ and CinemaZ and invalidates their playback references. If settings remain, **Erase inactive provider data** appears in Tracker Subtitle Sources for that link. Confirm only if you want to erase the saved credentials, sessions, mappings, caches and derived translations for **all four**. Other providers and backups are unaffected. Revoke any previously used sessions on the tracker itself.

### Account-specific details

**HDBits** checks up to six release IDs, ordered by evidence from the playing filename. It never requests torrent data. A series needs a positive TVDB ID and an episode-specific file or usable pack. Filename and size evidence are not treated as an OpenSubtitles hash.

**UNIT3D** requires the operator to set `TRACKER_UNIT3D_ORIGINS` to a comma-separated list of exact public HTTPS origins in `.env` and restart the service. Pick one approved origin per installation and enter a key issued by that site. The service sends IDs, selected languages and, when usable, the playing filename and size. It requests up to three pages of 50 results and checks returned IDs, type, episode and pack metadata. The proposed API documents 30 calls per minute per user. Do not enable a site unless its operator confirms support and permission.

**International titles** use Cinemeta and, when already configured on this link under iTunes & AI, TMDB's official find, external ID and alternative-title responses. The optional key is used only with TMDB. Title metadata can include the original name and translated aliases. Missing identities, conflicting years and explicit mismatches are omitted. Source coverage depends on the labels actually provided. No local movie file is required.


## Privacy, translation and storage

- Keep `CONFIG_SECRET` and backups secure. Use HTTPS and a separate private installation per person. Do not share links or leave them in reverse-proxy access logs. Anyone with an install URL can use that installation's playback permissions. The administrator controls the server and can access its files.
- Credentials and session records use the existing server-side AES-256-GCM store. Users can replace secrets without reading them back. Requests use fixed origins, verified public DNS addresses, TLS and separate session state. SubSynchro can follow one explicitly allowed same-origin redirect to a public page or attachment. The server alone constructs authenticated download URLs. Players receive opaque references bound to a link and provider configuration. No video, audio or torrent files are sent to a tracker by these adapters.
- An active account, current server-side ticket and valid local authentication check are required to serve a private file, including from cache. Successful checks have a ten-minute local validity window. **This is not a guaranteed remote session expiry time.** An upstream revocation might only be noticed on the next remote request. A rejected login invalidates local authorization. Refresh the list to renew a stale check. Replace expired account credentials or cookies and test again. Do not keep refreshing a challenged site.
- **Private storage** and **AI translation** are separate opt-ins. With storage off, lookup records stay in process memory (5,000 entries or 64 MiB of serialized data across providers, whichever fills first), with temporary working files in a private directory under the operating system's temporary folder. Session state, account settings and counters remain encrypted on disk. A temporary file ticket lasts up to 30 minutes. Idle workspaces are swept every minute and on normal exit. A crash or forced termination can leave temporary files on a non-tmpfs host. Use a private temporary area and protect server storage. If even temporary working copies or persistent login state are prohibited, do not enable the source.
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

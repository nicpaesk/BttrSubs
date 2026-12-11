# iTunes movie subtitles and AI translation

Both features start disabled. You can enable either one independently. One Compose service includes the Python worker and Codex app-server. No translation account is needed for ordinary subtitles.

## Install or migrate

**On Whatbox**, follow the [rootless installation and SSH callback guide](whatbox.md). The Docker commands and port forwarding below apply to Compose deployments only.

Use Docker Compose v2 on Linux amd64 or arm64. For a fresh install run

```sh
git clone --branch feature/itunes-ai https://github.com/nicpaesk/BttrSubs.git
cd BttrSubs
git remote add upstream https://github.com/jager-gg/BttrSubs.git
git remote set-url --push upstream DISABLED
cp .env.example .env
cp docker-compose.example.yml docker-compose.yml
chmod 600 .env
openssl rand -hex 32
```

Set `CONFIG_SECRET` to the generated value. Set `PUBLIC_BASE_URL` to the HTTPS origin reachable by both players and AIOStreams, without a trailing slash. Use a unique strong `ADMIN_PASSWORD` (8 characters minimum) and a separate `ADDON_PASSWORD` to protect configuration pages. Set `OWN_AIOSTREAMS` to your public AIOStreams origin. If needed, set `AIOSTREAMS_BASE` to its internal address or `ALLOWED_AIOSTREAMS` to approved public instances. Keep the port behind your proxy or firewall. Disable logging of full request paths, query strings and request bodies at the proxy, especially for install links and the OAuth callback.

```sh
docker compose config -q
docker compose up -d --build
docker compose ps
docker compose logs --tail=50 bttr-subs
```

For an existing deployment, first back up the volume and .env securely. Keep your original secret, URL, Compose project name, networks, mounts and volume identity. Replace the service's image with `build: /absolute/path/to/this/checkout` or use an actual published fork tag when available. Run the same Compose commands. Keep `bttr-subs-cache:/app/cache` writable by UID 1000. Never run `down -v` during migration. Use one running instance per volume. To roll back, disable the additions, restore the previous image and, if necessary, restore the snapshot.

Open `/configure`. Connect AIOStreams using its address, configuration UUID and password. Select sources and target languages, set preferences, save and install as in the [setup walkthrough](../README.md#setting-up-a-configuration). Link and push your Stremio account in AIOStreams when using Stremio-compatible players. The existing list deadline still applies. Use **Add to AIOStreams** or allow at least `LIST_BUDGET_MS + 2500` ms for this addon.

Open **iTunes & AI translation** on the saved configuration or from its row on the dashboard. The direct page is the install URL with `/manifest.json` replaced by `/configure/extras`. Each install URL is a bearer credential. Use a new configuration for each person. Anyone who can replay a link can request its tracks and spend its allowance. Only trust players, proxies and aggregators you give it to. Pause a leaked link and revoke its credentials.

Save before testing, connecting or changing pages. Saving stops active jobs and invalidates outdated offers. Refresh the subtitle list after changes. Blank password fields preserve saved values, and entering `remove` clears one. Changing provider or base URL clears the old API key. Switching backends on the same link requires no reinstallation.

## 1. iTunes with translation off

1. Request a [TMDB API credential](https://www.themoviedb.org/settings/api). Enable **Use iTunes retail subtitles** and enter a v3 key or read access token. Prefer the read token, sent in the authorization header.
2. Enter up to 16 supported two-letter storefront codes, for example `us, gb, ca, fr`. The default is `us, gb, ca`. See the [storefront map](../adapters/itunes.py). Choose regions you may access.
3. Leave **Backend** disabled and save. Play a movie with an IMDb ID. Check the Apple status, track count, failure count and cache hit rate. If the first list lacks Apple tracks, wait 30–120 seconds and refresh the list. Clear the AIOStreams subtitles cache if it still serves an earlier list.

The [itsubdl](https://github.com/9Oc/itsubdl) adaptation uses Python's standard library in isolated temporary directories. It resolves a unique TMDB movie, confirms its IMDb ID, then matches Apple by title, year and available duration. Ambiguous results are skipped. The movie lookup cannot establish an exact season and episode, so TV requests bypass this source. Other sources and AI translation still support episodes.

The worker retrieves accessible, unencrypted, complete WebVTT subtitle playlists only. It never requests video segments, decryption keys or an Apple login. Catalogues can differ and change. Respect regional access rules, service terms and subtitle rights. This product uses the TMDB API but is not endorsed or certified by TMDB.

BttrSubs converts to SRT, keeps distinct text, timings, regional labels, forced and SDH metadata, and sends retail records through its usual ranking and sync. Normal language and result-count filters still apply. Up to four searches run together. Matching requests share work. A cold search can continue for two minutes after its short list wait. Results are cached for a day, misses for 15 minutes and errors for 90 seconds.

## 2. iTunes with an LLM API

Complete step 1 above if you want Apple as a source. Any suitable enabled source can supply dialogue.

1. Choose **LLM API** and a mode below. Pick a provider, enter its own key and save. Leave the base blank for built-in providers.
2. Use **Check & list models** or type an exact model ID. Model lists can be incomplete. Choose a text model able to return the required JSON. Leave temperature and reasoning effort unset unless supported.
3. Set the context and output budgets within the model's limits. Set spending controls at the provider before testing. Save and click **Test translation (uses quota)**. This translates one synthetic English sentence into French. It uses the active backend directly.
4. Select an AI track for one of your target languages. Check **Jobs & usage** while it runs.

| Provider | Interface |
|---|---|
| OpenAI, OpenRouter, DeepSeek, Mistral | Chat Completions with provider-specific model IDs |
| Anthropic | Messages |
| Google Gemini | generateContent, model ID without the models/ prefix |
| OpenAI-compatible | Chat Completions, optional key |
| Ollama | Existing server's OpenAI-compatible /v1 base, usually keyless |

For a custom endpoint or an override, the operator must first list exact trusted bases in .env and recreate the service with `docker compose up -d`. For example

```dotenv
AI_ENDPOINTS=http://ollama:11434/v1,https://models.example.org/v1
```

Enter the matching base in the form. Omit the final operation such as `/chat/completions`. The name must resolve from inside the container. For Ollama on another machine use a private address reachable from the Docker network and restrict access by firewall. Loopback inside Docker points at BttrSubs. Use HTTPS outside trusted networks. Never allowlist a general proxy, metadata service, user-controlled DNS or a URL containing credentials. All configured users can select an approved base. Redirects are rejected. Local inference can still have operating costs.

## 3. iTunes with Codex

### Sign in with ChatGPT

This uses the [open-source Sign in with ChatGPT flow](https://developers.openai.com/siwc/token-sharing-open-source) and [Codex app-server](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server). Check the current preview terms, account eligibility, workspace policy and [usage settings](https://chatgpt.com/settings/usage). Use it for your own trusted self-hosted installation. Do not offer pooled access or a hosted service using someone's personal subscription. Plan limits and purchased credits can apply. A subscription does not guarantee access.

1. Choose **Codex / ChatGPT subscription**, **Sign in with ChatGPT** and an active mode. Save. No OpenAI API key is required for this choice.
2. The browser must reach `http://127.0.0.1:7000/auth/callback` on this service. With the default local port mapping this works directly. For a remote server, open an SSH forward from the browser computer and keep it open during login.

   ```sh
   ssh -N -L 127.0.0.1:7000:127.0.0.1:7000 user@server
   ```

   If local port 7000 is occupied, use e.g. 17000 on the left, set `CHATGPT_CALLBACK_PORT=17000` in .env and recreate the service. Target the actual server port on the right. Preserve the loopback Host header. Keep the normal configuration page on HTTPS.
3. Click **Sign in / reauthorize**, then **Continue with ChatGPT**. Verify the app, account, workspace and permissions. Return to the settings page and click **Refresh**. If the request expires, restart sign-in.
4. Use **Check & list models**, choose an available Codex model, save and test. Authorization alone does not establish model access. If denied, check entitlement and reauthorize or deliberately select a different backend.

The server checks OAuth state, PKCE, nonce and signed identity, retains the registration and installation ID, and refreshes the grant for later requests. Reauthorization uses the same identity. Use a fresh install link for a different account. **Sign out** removes the local grant and requests revocation. Check ChatGPT settings if remote revocation fails. Sign out before switching if you want to remove the old authorization.

### Other Codex credentials

* **OpenAI API key (paid)** uses a separate key field and app-server. Save, enter a supported model and test. This option bills the API account.
* **Dedicated local Codex login** and **Enterprise Codex access token** require trusted operator access. Choose the option, save and copy the displayed directory under `/app`. Replace OWNER below with the displayed hash. Use only one method. Confirm device login or enterprise tokens are enabled by the workspace.

```sh
docker compose exec -e CODEX_HOME=/app/cache/codex/OWNER/session bttr-subs \
  sh -c 'umask 077; mkdir -p "$CODEX_HOME"; exec node_modules/.bin/codex login --device-auth'
```

For a supported enterprise token, supply it via a protected shell variable without printing it or placing it in command history.

```sh
printf '%s' "$CODEX_ACCESS_TOKEN" | docker compose exec -T \
  -e CODEX_HOME=/app/cache/codex/OWNER/enterprise bttr-subs \
  sh -c 'umask 077; mkdir -p "$CODEX_HOME"; exec node_modules/.bin/codex login --with-access-token'
unset CODEX_ACCESS_TOKEN
```

You can provision an existing dedicated, authorized file-based Codex session by securely moving only its `auth.json` into that link's displayed directory (UID 1000, directory 0700, file 0600). Give the service exclusive ownership of renewal. Never mount your home directory, general Codex profile or Docker socket. CLI-managed credential files may contain plaintext secrets. Use an encrypted volume. A file's presence is not proof of access. Refresh, select a model, save and test. Managed sessions require ChatGPT account mode and refuse API fallback. Sign out removes the dedicated file. Revoke externally as appropriate. See [Codex authentication](https://developers.openai.com/codex/auth) and [noninteractive operation](https://developers.openai.com/codex/noninteractive).

The pinned app-server runs over stdio in an ephemeral workspace with a minimal environment, read-only sandbox and no approvals. Shell, MCP configuration, apps, plugins, search and bundled skills are excluded. Unexpected tool activity fails the request. The browser cannot supply commands, custom source text or arbitrary download URLs to the translation operation.

## Selection, quality and permissions

| Mode | Behaviour |
|---|---|
| Disabled | No AI offer or generation |
| Fallback only | Offer if no acceptable non-forced target track remains |
| Always offer | Append an AI track alongside regular results when a source exists |
| On demand | Label the offer for explicit selection and reject marked browser prefetch or prerender requests |

Listing does not invoke a model. Translation starts when the track URL is downloaded. Some clients automatically select tracks or prefetch without identifying the request. The subtitle protocol provides no reliable manual-selection signal. If this could lead to unwanted charges, disable generation for that client. The existing switch allowing retrieval of machine-translated uploads is independent.

Targets follow your ordinary Languages settings. For English use **English Subtitles**. **English Dub** is reserved for dub captions. Specify one to four comma-separated [source names](../src/langcodes.ts), for example `english, french, spanish`. English is the default. Sources can be searched without displaying them as targets. The engine considers synchronization, file hash, retail quality, release fit and source preference. It skips marked machine translations, forced tracks, wrong editions and other seasons. Original results keep priority. An AI label describes the requested operation. **Synced source** refers to verified source timing.

Both backends use the normal source download, timing and styling pipeline before translating. Only subtitle text, relevant dialogue context, language names and translation instructions go to the model. Never include secrets in style instructions. Use this field for a glossary or preferred names and pronouns. Batches include nearby cues, prior translations and recurring names where space permits. The server checks structured cue IDs, counts, empty text, markup and line breaks and rebuilds the file using the original timing and identifiers. Automated checks cannot guarantee correct meaning, language or readability. Review important translations.

SRT is preferred. Simple ASS/SSA dialogue with Text last can retain its headers, tags and event timings. For drawing or karaoke tracks, turn off original styling and select SRT output. Complex effects are unsupported. Input is limited to 4 MB, 10,000 translatable cues and 5,000 characters per cue.

## Usage and recovery

* Start with **Limits & model settings**. Defaults are 16,384 context tokens, 4,096 output tokens, 90 seconds per request, one job and 300,000 tokens per link per UTC day. Set up to four concurrent jobs. Managed logins run serially and the process allows eight active translations. The job deadline is one hour. Codex uses the output setting for batching and budget reservation. The plan transport does not support a hard output-token parameter.
* Set provider billing limits independently. Enter both current USD prices per million tokens to enable cost estimates and an optional daily dollar limit. Zero disables the dollar limit. Each attempt reserves budget before inference. Reported usage replaces reservations where available. Unreported attempts retain reservations. Costs can use reported OpenRouter amounts or configured prices. Estimates may differ from invoices. Missing usage, quota or purchased credit figures are unavailable. Managed login quota is a snapshot from Codex when available. Check the provider for authoritative balances and subscription overage settings.
* Transient API errors or incomplete output get up to two retries with exponential backoff. **Allow ChatGPT plan fallback** optionally switches from API to an authorized plan model after repeated retryable errors. Connect the plan and specify its model first. This can send dialogue to both providers. Plan failure or quota exhaustion never selects a paid API.
* Check **Jobs & usage → Refresh**. Cancel a running job, then use **Retry** for failed, interrupted or cancelled jobs. Retries can incur charges. A restart leaves interrupted jobs awaiting action. If the backend changed, refresh the title and request a new offer. **Clear translations** requires idle jobs and removes results, retry data and history for this link. It leaves usage intact.
* Identical active requests share work. Accepted batches and completed text are cached for 14 days per link, source dialogue, language pair, format, backend, model and translation settings. Timing changes alone reuse translated text. The 30 most recent jobs are retained, with encrypted source data for unfinished retries.

### If the player times out

A long translation continues in the background. The download normally waits up to about 10.5 seconds including source preparation, then returns HTTP 503 with Retry-After 15. Source retrieval itself can take longer. Players often show a generic failure. Wait for **done**, then reselect the track. If necessary reopen playback, refresh the subtitle list or clear the AIOStreams subtitles cache. Offers expire after three days. An expired offer returns 410, a missing sync can return 409 and a failed translation can return 422. No partial translation is served.

The wait was chosen after reviewing these client paths. Platform, proxy and player settings vary. These are source observations, not live device tests.

| Client | Observed behaviour |
|---|---|
| [AIOStreams](https://github.com/Viren070/AIOStreams/blob/3c17e08fb8c8d28d17bb68ec544897b9c072c5e7/packages/server/src/routes/jellyfin/subtitles.ts) | Jellyfin subtitle fetch has a 15 s timeout. Addon list budgets are separate. |
| [Stremio video](https://github.com/Stremio/stremio-video/blob/d71f656a36247641a1f528a9b704a54c479f2bf0/src/withHTMLSubtitles/withHTMLSubtitles.js) | The HTML subtitle path calls fetch without its own explicit timeout. Native playback can differ. |
| [NuvioTV](https://github.com/NuvioMedia/NuvioTV/blob/71c1aa49589f2c14f9c7b6471cae54a32d7306dd/app/src/main/java/com/nuvio/tv/data/repository/SubtitleRepositoryImpl.kt) | The addon list has a 20 s per-addon deadline. [Auto-sync](https://github.com/NuvioMedia/NuvioTV/blob/71c1aa49589f2c14f9c7b6471cae54a32d7306dd/app/src/main/java/com/nuvio/tv/ui/screens/player/autosync/AutomaticSubtitleSync.kt) uses a 15 s subtitle download deadline. |

## Storage, builds and licensing

The named volume contains links, preferences, credentials, subtitle text and diagnostics. New API keys, TMDB credentials and browser grants are AES-256-GCM encrypted in `private/` using a key derived from `CONFIG_SECRET`. CLI-managed logins in `codex/` and ordinary cached text require filesystem protection. Restrict access to the Docker host. Back up the volume and the secret securely and separately. Never publish them or mount the cache under a web root.

To verify changes with Node 22, Python 3 and Docker, run

```sh
ONNXRUNTIME_NODE_INSTALL=skip npm ci
python3 -m unittest discover -s test -p '*_test.py'
npm run typecheck
npm test
npm run build
docker build --build-arg RUN_TESTS=false -t bttrsubs:check .
```

The CI test workflow runs the native tests before the image build. Fork owners may need to enable Actions. A manual Release run tests the multi-platform build without publishing. For publication, prepare a new package version and matching changelog section, then push the matching version tag to the fork with package write permission. The workflow targets the fork owner's GHCR namespace. Check the actual published tag before switching from the source build.

See [third-party notices](../THIRD_PARTY_NOTICES.md) and [AGPLv3](../LICENSE). If you run a modified version for others, prominently offer the corresponding source of your deployed revision to network users, including your changes and build instructions.

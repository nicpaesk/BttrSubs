# Whatbox installation without root or Docker

BttrSubs runs under your SSH account. A [Whatbox Managed Link](https://whatbox.ca/wiki/Managed_Links) provides HTTPS and forwards requests to a private Unix socket. There is no public HTTP listener, separate Nginx process or privileged port. Use a dedicated checkout outside any folder served by a web server.

[Whatbox's software rules](https://whatbox.ca/wiki/Installing_Software) prohibit running LLM models on the shared server. Use a provider API or remote Codex inference. The bundled Codex executable is a client. It contains no local LLM weights. Only connect an account if you trust the host with its credentials and its provider allows this deployment. The existing speech and subtitle recognition models still run on the seedbox. Monitor resource and bandwidth usage.

## Install

1. On **Whatbox → Manage → Manage Links**, find the unique domain assigned to your slot. For example, with `example.box.ca` and an app named `bttrsubs`, the public URL will be `https://bttrsubs.example.box.ca`. Substitute your own domain in the commands below. You can also use your own domain configured through Whatbox.
2. Connect using [SSH](https://whatbox.ca/wiki/ssh). Use Linux x86-64 or ARM64, Python 3.9+, Git, curl and tar with xz support. Allow a few GB for dependencies plus the subtitle cache.

```sh
umask 077
git clone --branch feature/itunes-ai https://github.com/nicpaesk/BttrSubs.git "$HOME/BttrSubs"
cd "$HOME/BttrSubs"
git remote add upstream https://github.com/jager-gg/BttrSubs.git
git remote set-url --push upstream DISABLED
python3 scripts/whatbox.py install https://bttrsubs.example.box.ca
nano .env
```

The installer downloads checksum-verified Node.js 22.24.0 with npm and [FFmpeg and FFprobe 8.1.3](https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/tag/autobuild-2026-11-30-12-45) into `.whatbox/`. It installs locked packages and builds the application. This keeps the versions consistent under cron and supports FFprobe's bounded HTTP requests. It does not change system packages or shell profiles.

3. In `.env`, verify `PUBLIC_BASE_URL` matches the final HTTPS origin without a trailing slash. Store the generated `ADMIN_PASSWORD` and `ADDON_PASSWORD` privately. Keep `CONFIG_SECRET` unchanged. Uncomment and set `OWN_AIOSTREAMS` if you run AIOStreams yourself. For another instance, see [the AIOStreams settings](../.env.example). The installer starts with a conservative 2 GB daily limit on file reads for sync. Adjust `DAILY_READ_GB` to suit your slot. Save the file.
4. Start the service and copy the **absolute socket path** it prints.

```sh
python3 scripts/whatbox.py start
python3 scripts/whatbox.py status
```

5. In **Manage Links → Add a custom app**, call it `bttrsubs`. In advanced options choose a **Unix domain socket** and enter the printed path, for example `/home/USER/BttrSubs/.whatbox/bttr.sock`. WebSockets are unnecessary. Use the exact path printed on your slot. If Whatbox assigns a different URL, edit `.env` and run `python3 scripts/whatbox.py restart`.
6. Open `https://bttrsubs.example.box.ca/manifest.json` and check for a JSON response. Visit `/configure` with the addon password and `/dashboard` with the admin password. Keep the addon endpoints accessible to players without an extra proxy login. Follow the [AIOStreams walkthrough](../README.md#setting-up-a-configuration), including Stremio linking if applicable. Give each person a different install link.

The service runs after you disconnect from SSH. To restart after reboots or crashes, add this line with [`crontab -e`](https://whatbox.ca/wiki/Cron). Adjust the checkout and Python paths as needed. Use `command -v python3` on your slot if cron cannot find Python.

```cron
*/5 * * * * cd "$HOME/BttrSubs" && python3 scripts/whatbox.py ensure
```

The check uses a lock and launches only when missing. A manual `stop` disables the check until the next successful `start`. If Whatbox reports excessive usage or stops the service for policy reasons, disable the cron entry and resolve that with support.

## Enable optional features

Use **Tracker Subtitle Sources** on the saved configuration for private tracker accounts and optional public communities. See [provider requirements and the compatibility matrix](trackers.md). Confirm that automated access from a shared seedbox IP is allowed before enabling any source. Keep permissions on your checkout and cache private. No extra software or services are required. The [external subtitle host table](trackers.md#external-subtitle-hosts) explains which sources need a key. The [cinema and TV guide](trackers.md#cinema-and-tv-sources) covers the ten additional sources, including Portuguese (Brazil). No extra installer is needed. The [regional setup table](trackers.md#regional-and-community-sources) explains API keys, personal manifests and checks for all eight additional sources. Jimaku needs a separate TMDB key and Napisy24 needs a file hash. The installer pulls the RAR decoder through npm. After upgrading, use **Erase inactive provider data** only if you want to delete saved data for Karagarga, PlanetDP, AvistaZ and CinemaZ together.

Open **iTunes & AI translation** on the saved configuration. Changes here apply to that installation without restarting the server.

- **iTunes only** — enter your TMDB read token or key and region codes. Enable the provider, leave the AI backend disabled and save. This source is for movies only.
- **LLM API** — select the provider, translation mode and source languages. Enter the key and model ID. Set token and billing limits, save and test. Custom API bases need the operator's exact `AI_ENDPOINTS` entry in `.env` and a restart. Use a remote HTTPS endpoint. Do not install Ollama or run local LLMs on Whatbox.
- **Codex / ChatGPT subscription** — select **Sign in with ChatGPT**, choose a mode and save. For the callback, use the SSH forwarding instructions below. Eligibility and usage limits apply. A separate paid key can be selected explicitly instead.

### ChatGPT browser callback

The browser on your own computer must reach the same private socket on the seedbox. In a terminal **on the computer running the browser**, use OpenSSH with the exact socket path from `status` and the SSH server name from Whatbox. The public Managed Link name is different from the SSH host.

```sh
ssh -N -o ExitOnForwardFailure=yes \
  -L 127.0.0.1:7000:/home/USER/BttrSubs/.whatbox/bttr.sock USER@SERVER.whatbox.ca
```

Leave the terminal open. Check `http://127.0.0.1:7000/manifest.json` locally before signing in. If port 7000 is occupied, replace it in the command and set the same `CHATGPT_CALLBACK_PORT` in the server's `.env`, then restart. Keep the normal configuration page on HTTPS. Click **Sign in / reauthorize → Continue with ChatGPT**, approve the intended account and return to the dashboard. Refresh, list models, select one, save and test. Close the tunnel with Ctrl+C. Renewal uses the protected server-side grant.

If SSH socket forwarding is unavailable on your slot or client, a separate **Dedicated local Codex login** is an alternative for eligible accounts with device login enabled. Select it, save and use the exact owner hash shown there. The Whatbox install uses `.whatbox/cache` as its default cache root. Run the following in the seedbox SSH session after replacing OWNER.

```sh
cd "$HOME/BttrSubs"
umask 077
export PATH="$PWD/.whatbox/node-22.24.0/bin:$PATH"
export CODEX_HOME="$PWD/.whatbox/cache/codex/OWNER/session"
mkdir -p "$CODEX_HOME"
node_modules/.bin/codex login --device-auth
unset CODEX_HOME
```

Use a dedicated login for each configuration. Never share login files or reuse a personal coding profile. For enterprise access, choose the enterprise mode, use `OWNER/enterprise` and pipe the authorized token to `node_modules/.bin/codex login --with-access-token` through stdin. CLI login files may contain plaintext credentials. If the host cannot be trusted with them, leave account access disabled.

See [translation settings, limits, retries and privacy](itunes-ai.md#selection-quality-and-permissions). Cloud translation sends subtitle dialogue to the selected provider. Players can prefetch subtitles. Large translations may require reselecting the track after it finishes.

## Maintenance and migration

```sh
cd "$HOME/BttrSubs"
python3 scripts/whatbox.py status
curl -fsS --unix-socket "$PWD/.whatbox/bttr.sock" http://localhost/manifest.json
```

For startup errors check `.whatbox/startup.log` privately. If the socket responds locally but the public link fails, check the selected app, URL and socket path in Manage Links. Keep directory permissions private. Contact Whatbox support if the proxy cannot reach a user-owned socket. Never expose the cache or make the socket world-writable.

Back up `.env` and `.whatbox/cache/` securely, including the saved link settings, encrypted credentials and any CLI logins. Use the actual `CACHE_DIR` if different. To migrate an existing deployment, stop the old instance, retain its secret and move its cache contents to that directory. Preserve the old public origin to keep existing client links usable. A change of domain requires updating URLs in AIOStreams and clients. The installer preserves an existing `.env`, including its old cache setting. Check paths for Docker-specific values before starting.

Update the feature branch from SSH with

```sh
cd "$HOME/BttrSubs"
python3 scripts/whatbox.py stop
git pull --ff-only origin feature/itunes-ai
python3 scripts/whatbox.py install
python3 scripts/whatbox.py start
```

For a settings-only change, use `python3 scripts/whatbox.py restart`. Keep your working directory and backups private. The launcher assumes one dedicated checkout per service and does not install a system daemon.

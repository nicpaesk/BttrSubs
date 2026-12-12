# Third-party notices

BttrSubs is licensed under AGPL-3.0 (see [LICENSE](LICENSE)). It ships, or uses, these from other projects, each under its own license.

| What | Where | License |
|---|---|---|
| [Silero VAD](https://github.com/snakers4/silero-vad), the speech detection model | `assets/silero_vad.onnx` | MIT: [licenses/silero-vad-MIT.txt](licenses/silero-vad-MIT.txt) |
| [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) PP-OCRv5 mobile line recognition for Latin scripts, as converted to ONNX by [RapidOCR](https://github.com/RapidAI/RapidOCR) (`latin_PP-OCRv5_rec_mobile.onnx`, release v3.10.0, SHA-256 `b20bd37c168a570f583afbc8cd7925603890efbcdc000a59e22c269d160b5f5a`), and its character list, taken from the model's own metadata | `assets/ocr/latin.onnx`, `assets/ocr/latin.txt` | Apache-2.0: [licenses/Apache-2.0.txt](licenses/Apache-2.0.txt) |
| [Bodoni Moda](https://github.com/indestructible-type/Bodoni), [Big Shoulders](https://github.com/xotypeco/big_shoulders) and [Hanken Grotesk](https://github.com/marcologous/hanken-grotesk), the pages' fonts (Latin subsets) | `assets/ui/fonts/` | SIL OFL 1.1: [licenses/fonts-OFL-1.1.txt](licenses/fonts-OFL-1.1.txt) |
| [FFmpeg](https://ffmpeg.org/download.html) 8.1.2 (`ffmpeg`, `ffprobe`), static builds from [wader/static-ffmpeg](https://github.com/wader/static-ffmpeg) | the Docker image only | GPL-3.0-or-later |
| npm packages: Express, ONNX Runtime for Node, adm-zip, cors, xz-decompress, dotenv, and what they depend on | the Docker image's `node_modules` | MIT; dotenv BSD-2-Clause |
| [anime-offline-database](https://github.com/manami-project/anime-offline-database), anime titles | downloaded by a running server unless `ANIME_TITLES_DATASET` is off; not shipped | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/), contents DbCL 1.0 |

FFmpeg is copied into the image unchanged and run as a separate program; it is built with `--enable-gpl --enable-version3`. A copy of BttrSubs run from source uses whatever `ffmpeg` is on its machine.

**Source icons.** `assets/sources/` holds a small copy (64 px) of the icon each subtitle source and AIOStreams publishes (its site's favicon or app icon; OpenSubtitles' from its GitHub organisation, github.com/opensubtitles): SubSource, SubDL, Wyzie Subs, OpenSubtitles, TheSubtitleDB, Gestdown, Anime Tosho, TsukiHime, aninzb, Subtitle Cat and AIOStreams; and, for the setup page's question about where you watch, Stremio (from github.com/Stremio/stremio-web), AIOMetadata (from github.com/cedya77/aiometadata) and Jellyfin (from github.com/jellyfin/jellyfin-ux, © the Jellyfin contributors, CC BY-SA 4.0, resized). They are their owners' trademarks, used only to show which service a row is about. They are not covered by this project's license, and BttrSubs is not affiliated with or endorsed by any of them. They are served from this server, so a viewer's browser never calls the sites.

BttrSubs is built for [AIOStreams](https://github.com/Viren070/AIOStreams), a separate project: it talks to it over HTTP and includes none of its code.

## Optional subtitle integrations

* [itsubdl](https://github.com/9Oc/itsubdl/tree/b2f857ab82cb607b80aca728b419f59105547701), by squash, version 1.0.6, GPL-3.0-or-later. The modified Python worker in `adapters/itunes.py` adapts its storefront data and Apple movie discovery, offer selection, subtitle rendition and segment handling. It replaces interactive configuration, dependencies and output management with bounded standard-library operations and a JSON interface. Its license is in [licenses/itsubdl-GPL-3.0.txt](licenses/itsubdl-GPL-3.0.txt). GPLv3 section 13 and AGPLv3 section 13 allow combining the works with each part retaining its license and the AGPL network interaction requirement applying to the combination.
* [OpenAI Codex](https://github.com/openai/codex), CLI and app-server 0.177.1, Apache-2.0. The official npm distribution runs in a separate process. See [Apache-2.0](licenses/Apache-2.0.txt). Service and account terms apply separately.
* [jose](https://github.com/panva/jose) 6.1.3, MIT, [license](licenses/jose-MIT.md). Used for OpenID Connect ID token verification.
* Python 3 and the standard library are provided by Debian Bookworm. The image retains Debian copyright files under /usr/share/doc. The adapter has no pip dependencies.
* This product uses the TMDB API but is not endorsed or certified by TMDB. Apple, Apple TV and iTunes are trademarks of Apple Inc. Subtitle and catalogue rights remain with their owners.

## Optional Whatbox installer

The installer downloads separate upstream binaries directly into the user's checkout. [Node.js 22.24.0](https://nodejs.org/dist/v22.24.0/) includes its MIT license and third-party notices. [FFmpeg-Builds 8.1.3](https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/tag/autobuild-2026-11-30-12-45) is the GPL build with source and build instructions from [FFmpeg](https://ffmpeg.org/) and [FFmpeg-Builds](https://github.com/FFmpeg-Builds/FFmpeg-Builds). The downloaded archives retain their license files. The [Whatbox documentation](https://whatbox.ca/wiki/Managed_Links) describes Managed Links and is licensed under CC BY-SA 4.0.

## Tracker adapters

The original TypeScript modules in `src/trackers` use [node-html-parser 7.0.1](https://github.com/taoqf/node-html-parser) under the [MIT license](licenses/node-html-parser-MIT.txt). Its parsing and selector dependencies ship with their package notices in node_modules. MIT, ISC and BSD-2-Clause licenses permit distribution with this AGPL-3.0 project.

The [provider research notes](docs/trackers.md#reference-implementations) identify the Bazarr family, Subliminal, Sublarr, Subflux and the proposed UNIT3D API. These were behavioral and protocol references. No provider source, fixture, tracker logo, subtitle collection or account data from those projects is bundled. The upstream GPL components remain separate. Provider names identify their respective services and imply no endorsement. A software license grants no rights over tracker content.

[libarchive-wasm 1.2.0](https://github.com/ofk/libarchive-wasm) (MIT, ofk) supplies the in-memory RAR decoder. The WebAssembly distribution reports libarchive 3.7.7 (BSD), zlib 1.3.1 (zlib), liblzma 5.6.4 (0BSD) and bzip2 1.0.8 (BSD-style). Their permissive licenses allow inclusion in this AGPL-3.0 distribution. See [license texts and acknowledgements](licenses/libarchive-wasm.txt).

The [SubX API documentation](https://subx-api.duckdns.org/docs/) and the [provider catalog notes](https://github.com/LavX/bazarr-provider-catalog/tree/feb51a6/docs/provider-notes) informed the request formats. The TypeScript implementations and test data are original. No third-party provider code or downloaded subtitles are included.

The regional integrations use published protocols and original TypeScript. References include the [Jimaku API](https://jimaku.cc/api/docs), [Subs.ro OpenAPI](https://subs.ro/apiv1.0-openapi.spec.yaml), [official Titlovi addon](https://titlovi.com/stremio/), [Stremio Community Subtitles](https://github.com/skoruppa/stremio-community-subtitles), [SubSense](https://github.com/NepiRaw/Stremio-SubSense), [SubMaker](https://github.com/xtremexq/StremioSubMaker), [AIOsubtitles provider mappings](https://github.com/mahelbir/aiosubtitles/tree/HEAD/apps/api/src/lib/subtitle-sources), [Bazarr](https://github.com/morpheus65535/bazarr) and [Napisy24 protocol notes](https://github.com/LavX/bazarr-provider-catalog/blob/HEAD/docs/provider-notes/napisy24.md). The TVsubtitles adapter reads public HTML. No provider source, test fixtures, credentials or subtitles from those projects are redistributed. No additional runtime dependency is introduced.

The cinema adapters use original TypeScript based on public interfaces, including the [Legendas.net public API](https://desenvolvedor.legendas.net/reference/) and [ASSRT API](https://assrt.net/api/doc). Subtitle service provided by [assrt.net](https://assrt.net). Reference material included [Archivo Argenteam](https://github.com/esaracho/archivo-argenteam), [Bazarr](https://github.com/morpheus65535/bazarr/tree/master/custom_libs/subliminal_patch/providers) and [Bazarr+ provider notes](https://github.com/LavX/bazarr-provider-catalog/tree/main/docs/provider-notes). No third-party provider code, private credentials, subtitle files or archive data are bundled by these integrations.

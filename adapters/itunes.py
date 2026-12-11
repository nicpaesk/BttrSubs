"""Movie-only, noninteractive adaptation of squash's itsubdl 1.0.6
(appletv.py b2f857ab82cb607b80aca728b419f59105547701). GPL-3.0-or-later.
No CLI state, redirects to arbitrary hosts, video downloads or key requests.
"""
import concurrent.futures as futures
import datetime
import json
import re
import sys
import threading
import time
import unicodedata
import urllib.error
import urllib.parse as url
import urllib.request

REGION_STOREFRONT_MAP = {
    "ae": 143481,
    "ag": 143540,
    "ai": 143538,
    "am": 143524,
    "ao": 143564,
    "ar": 143505,
    "at": 143445,
    "au": 143460,
    "az": 143568,
    "bb": 143541,
    "bd": 143490,
    "be": 143446,
    "bg": 143526,
    "bh": 143559,
    "bm": 143542,
    "bn": 143560,
    "bo": 143556,
    "br": 143503,
    "bs": 143539,
    "bw": 143525,
    "by": 143565,
    "bz": 143555,
    "ca": 143455,
    "ch": 143459,
    "ci": 143527,
    "cl": 143483,
    "cn": 143465,
    "co": 143501,
    "cr": 143495,
    "cv": 143580,
    "cy": 143557,
    "cz": 143489,
    "de": 143443,
    "dk": 143458,
    "dm": 143545,
    "do": 143508,
    "dz": 143563,
    "ec": 143509,
    "ee": 143518,
    "eg": 143516,
    "es": 143454,
    "fi": 143447,
    "fj": 143583,
    "fm": 143591,
    "fr": 143442,
    "gb": 143444,
    "gd": 143546,
    "gh": 143573,
    "gm": 143584,
    "gr": 143448,
    "gt": 143504,
    "gw": 143585,
    "gy": 143553,
    "hk": 143463,
    "hn": 143510,
    "hr": 143494,
    "hu": 143482,
    "id": 143476,
    "ie": 143449,
    "il": 143491,
    "in": 143467,
    "is": 143558,
    "it": 143450,
    "jm": 143511,
    "jo": 143528,
    "jp": 143462,
    "ke": 143529,
    "kg": 143586,
    "kh": 143579,
    "kn": 143548,
    "kr": 143466,
    "kw": 143493,
    "ky": 143544,
    "kz": 143517,
    "la": 143587,
    "lb": 143497,
    "lc": 143549,
    "li": 143522,
    "lk": 143486,
    "lt": 143520,
    "lu": 143451,
    "lv": 143519,
    "md": 143523,
    "mg": 143531,
    "mk": 143530,
    "ml": 143532,
    "mn": 143592,
    "mo": 143515,
    "ms": 143547,
    "mt": 143521,
    "mu": 143533,
    "mv": 143488,
    "mx": 143468,
    "my": 143473,
    "mz": 143593,
    "na": 143594,
    "ne": 143534,
    "ng": 143561,
    "ni": 143512,
    "nl": 143452,
    "no": 143457,
    "np": 143484,
    "nz": 143461,
    "om": 143562,
    "pa": 143485,
    "pe": 143507,
    "ph": 143474,
    "pk": 143477,
    "pl": 143478,
    "pt": 143453,
    "py": 143513,
    "qa": 143498,
    "ro": 143487,
    "rs": 143500,
    "ru": 143469,
    "sa": 143479,
    "se": 143456,
    "sg": 143464,
    "si": 143499,
    "sk": 143496,
    "sn": 143535,
    "sr": 143554,
    "sv": 143506,
    "sz": 143602,
    "tc": 143552,
    "th": 143475,
    "tj": 143603,
    "tm": 143604,
    "tn": 143536,
    "tr": 143480,
    "tt": 143551,
    "tw": 143470,
    "tz": 143572,
    "ua": 143492,
    "ug": 143537,
    "us": 143441,
    "uk": 143444,
    "uy": 143514,
    "uz": 143566,
    "vc": 143550,
    "ve": 143502,
    "vg": 143543,
    "vn": 143471,
    "ye": 143571,
    "za": 143472,
    "zw": 143605,
}

APPLE = "https://tv.apple.com/api/uts/v3"
TMDB = "https://api.themoviedb.org/3"
limited = threading.Event()
segments_pool = futures.ThreadPoolExecutor(8)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def read(address, headers=None):
    for attempt in range(3):
        parts = url.urlsplit(address)
        host = parts.hostname or ""
        if (parts.scheme != "https" or parts.username or parts.port or
                not (host.endswith((".apple.com", ".mzstatic.com")) or host == "api.themoviedb.org")):
            raise ValueError("Host")
        if limited.is_set():
            raise ValueError("Rate limit")
        try:
            request = urllib.request.Request(address, headers=headers or {})
            with urllib.request.build_opener(NoRedirect).open(request, timeout=6) as response:
                data = response.read(4_000_001)
                if len(data) > 4_000_000:
                    raise ValueError("Size")
                return data.decode("utf-8-sig")
        except urllib.error.HTTPError as error:
            if error.code == 429:
                limited.set()
            if 300 <= error.code < 400 and not headers:
                address = url.urljoin(address, error.headers["Location"])
                continue
            if error.code < 500:
                raise
        except OSError:
            pass
        time.sleep(0.25 * 2 ** attempt)
    raise ValueError("Upstream")


def resolve(imdb, key):
    if not re.fullmatch(r"tt\d{5,12}", imdb):
        return None
    bearer = "." in key
    query = {"external_source": "imdb_id"}
    if not bearer:
        query["api_key"] = key
    headers = {"Authorization": "Bearer " + key} if bearer else {}
    hits = json.loads(read(f"{TMDB}/find/{imdb}?" + url.urlencode(query), headers))["movie_results"]
    if len(hits) != 1:
        return None
    movie_id = int(hits[0]["id"])
    query.pop("external_source")
    movie = json.loads(read(f"{TMDB}/movie/{movie_id}?" + url.urlencode(query), headers))
    return movie if movie.get("imdb_id") == imdb and movie.get("release_date") else None


def catalogue(region, movie):
    sf = REGION_STOREFRONT_MAP[region]

    def get(path, **params):
        return json.loads(read(APPLE + path + "?" + url.urlencode(params)))["data"]

    props = get("/configurations", utscf="OjAAAAAAAAA~", caller="web", v=84,
                pfm="web", sf=sf)["applicationProps"]
    params = dict(props["requiredParamsMap"]["Default"])
    params.update(sf=sf, locale="en-US")
    search = dict(params, caller="js", pfm="iphone", v=90,
                  utscf="OjAAAAEAAAAAAAQAEAAAAAwADQAjACQAKwA~", searchTermSource="keyboard")

    def norm(text):
        return "".join(c for c in unicodedata.normalize("NFKC", text).casefold() if c.isalnum())

    titles = {norm(movie["title"]), norm(movie["original_title"])}
    matches = set()
    for title in dict.fromkeys([movie["title"], movie["original_title"]]):
        shelves = get("/search", searchTerm=title, **search)["canvas"]["shelves"]
        for item in (i for s in shelves for i in s.get("items", [])):
            if item.get("type") != "Movie" or not item.get("releaseDate"):
                continue
            year = datetime.datetime.fromtimestamp(item["releaseDate"] / 1000, datetime.timezone.utc).year
            if year != int(movie["release_date"][:4]) or norm(item.get("title", "")) not in titles:
                continue
            if movie.get("runtime") and item.get("duration") and abs(item["duration"] - movie["runtime"]*60) > 300:
                continue
            if re.fullmatch(r"umc\.cmc\.[a-z0-9]{20,34}", item.get("id", "")):
                matches.add(item["id"])
        if matches:
            break
    if len(matches) != 1:
        return []
    data = get("/movies/" + matches.pop(), **params)
    return [o["hlsUrl"] for p in data.get("playables", {}).values()
            if p.get("channelId") == "tvs.sbd.9001"
            for o in p.get("itunesMediaApiData", {}).get("offers", []) if o.get("hlsUrl")]


def tracks(master, languages):
    result = {}
    for line in read(master).splitlines():
        if not line.startswith("#EXT-X-MEDIA:"):
            continue
        a = {k: v.strip('"') for k, v in re.findall(r'([A-Z0-9-]+)=("[^"]*"|[^,]+)', line)}
        lang = a.get("LANGUAGE", "").lower()
        if a.get("TYPE") != "SUBTITLES" or not a.get("URI") or lang.split("-")[0] not in languages:
            continue
        address = url.urljoin(master, a["URI"])
        cc = bool(re.search(r"describes-music-and-sound|transcribes-spoken-dialog", a.get("CHARACTERISTICS", "")))
        key = (lang, a.get("FORCED") == "YES", cc, a.get("STABLE-RENDITION-ID", address))
        result.setdefault(key, []).append(address)
    return result


def subtitle(key, urls):
    for address in urls[:3]:
        try:
            playlist = read(address)
            if not playlist.startswith("#EXTM3U") or "#EXT-X-KEY:" in playlist or "#EXT-X-ENDLIST" not in playlist:
                continue
            segments = [s.strip() for s in playlist.splitlines() if s.strip() and not s.startswith("#")]
            if not 0 < len(segments) <= 500:
                continue
            parts, size = [], 0
            for start in range(0, len(segments), 12):
                batch = [url.urljoin(address, seg) for seg in segments[start:start+12]]
                for raw in segments_pool.map(read, batch):
                    text = raw.replace("\r", "")
                    size += len(text)
                    if size > 3_000_000 or not text.startswith("WEBVTT"):
                        raise ValueError("Invalid WebVTT")
                    parts.append(text.strip())
            return dict(tag=key[0], forced=key[1], cc=key[2], vtt="\n\n".join(parts))
        except (ValueError, OSError):
            continue
    raise ValueError("No accessible WebVTT")


def fetch(request):
    movie = resolve(request["imdb"], request["key"])
    if not movie:
        return []
    with futures.ThreadPoolExecutor(5) as pool:
        def collect(tasks):
            results = []
            for task in tasks:
                try:
                    results.append(task.result())
                except (KeyError, ValueError, TypeError, OSError):
                    continue
            if tasks and not results:
                raise ValueError("Unavailable")
            return results

        regions = collect([pool.submit(catalogue, r, movie) for r in request["regions"]])
        masters = {}
        for address in (a for offers in regions for a in offers):
            identity = url.parse_qs(url.urlsplit(address).query).get("id", [address])[0]
            masters.setdefault(identity, address)
        lists = collect([pool.submit(tracks, m, request["languages"]) for m in list(masters.values())[:16]])
        unique = {urls[0]: (key, urls) for group in lists for key, urls in group.items()}
        return collect([pool.submit(subtitle, key, urls) for key, urls in list(unique.values())[:48]])


if __name__ == "__main__":
    try:
        print(json.dumps(fetch(json.load(sys.stdin)), ensure_ascii=False))
    except Exception:
        sys.exit(2 if limited.is_set() else 1)

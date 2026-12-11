"""Public catalogue and HLS fixtures. No network, credentials or copyrighted dialogue."""
import json
import unittest
from unittest.mock import patch
from adapters import itunes as a


class Retail(unittest.TestCase):
    def setUp(self):
        a.limited.clear()

    @patch.object(a, "read")
    def test_find(self, read):
        read.side_effect = ['{"movie_results":[{"id":42}]}',
                            '{"imdb_id":"tt0000001","release_date":"2001-01-01","id":42}']
        self.assertEqual(a.resolve("tt0000001", "demo.token")["id"], 42)
        url, headers = read.call_args_list[0].args
        self.assertIn("/find/tt0000001?external_source=imdb_id", url)
        self.assertNotIn("demo", url)
        self.assertEqual(headers["Authorization"], "Bearer demo.token")
        read.side_effect = ['{"movie_results":[]}']
        self.assertIsNone(a.resolve("tt0000001", "demo"))

    @patch.object(a, "read")
    def test_catalogue(self, read):
        candidate = {"type":"Movie", "title":"Test", "releaseDate":978307200000,
                     "duration":6000, "id":"umc.cmc."+"x"*22}
        movie = {"title":"Test","original_title":"Test","release_date":"2001","runtime":100}
        config = {"applicationProps":{"requiredParamsMap":{"Default":{}}}}
        data = {"playables":{"p":{"channelId":"tvs.sbd.9001",
                "itunesMediaApiData":{"offers":[{"hlsUrl":"https://tv.apple.com/a"}]}}}}
        def fixtures(items):
            read.side_effect = [json.dumps({"data":d}) for d in
                                [config,{"canvas":{"shelves":[{"items":items}]}},data]]
        fixtures([candidate])
        self.assertEqual(a.catalogue("us", movie), ["https://tv.apple.com/a"])
        fixtures([dict(candidate, type="Episode"),dict(candidate, duration=60),dict(candidate,title="Other")])
        self.assertEqual(a.catalogue("gb", movie), [])

    @patch.object(a, "read")
    def test_only_plain_subtitles(self, read):
        read.return_value = ('#EXTM3U\n#EXT-X-MEDIA:TYPE=SUBTITLES,LANGUAGE="pt-BR",FORCED=YES,'
                             'CHARACTERISTICS="public.accessibility.describes-music-and-sound",URI="captions"\n'
                             '#EXT-X-MEDIA:TYPE=AUDIO,LANGUAGE="pt",URI="audio"')
        tracks = a.tracks("https://tv.apple.com/master", ["pt"])
        key, urls = next(iter(tracks.items()))
        self.assertEqual(key[:3], ("pt-br",True,True))
        self.assertEqual(urls, ["https://tv.apple.com/captions"])
        read.side_effect = ["#EXTM3U\n#EXT-X-KEY:METHOD=AES-128\none\n#EXT-X-ENDLIST"]
        with self.assertRaises(ValueError):
            a.subtitle(key, urls)
        read.side_effect = ["#EXTM3U\none\ntwo\n#EXT-X-ENDLIST","WEBVTT\n\nA","WEBVTT\n\nB"]
        self.assertEqual(a.subtitle(key, urls)["vtt"].count("WEBVTT"), 2)

    def test_host_restrictions(self):
        for url in ["file:///etc/hosts","https://127.0.0.1/x","https://tv.apple.com.example.org/a"]:
            with self.assertRaises(ValueError):
                a.read(url)

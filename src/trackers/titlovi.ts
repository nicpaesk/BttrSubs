import { personalAddon } from "./personal-addon.js";

export const titlovi = personalAddon({
  id: "titlovi",
  name: "Titlovi.com",
  origin: "https://stremio.titlovi.com",
  description:
    "Official personal Stremio link for movies and series. Requires a Titlovi account with API access (supporter plan). Sends IMDb ID, filename, size and hash when available. Test checks your manifest.",
  accepts: (_, wanted) => wanted.some((l) => ["english", "serbian", "croatian", "slovenian", "bosnian", "macedonian"].includes(l)),
  allowedFile: (path) =>
    !/(?:^|\/)(?:login|register|configure|manifest|error|donate)(?:[./]|$)/i.test(path) &&
    !path.includes("/subtitles/") &&
    !/\b(?:logout|delete|reset|revoke)\b/i.test(path)
});

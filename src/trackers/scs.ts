import { personalAddon } from "./personal-addon.js";

export const scs = personalAddon({
  id: "scs",
  name: "Stremio Community Subtitles",
  origin: "https://stremio-community-subtitles.top",
  description:
    "Community uploads and linked providers for movies and series. Set languages in your SCS account. Sends IMDb ID, filename, size and video hash when available. SCS records viewing activity. Test checks your manifest.",
  allowedFile: (path, prefix) =>
    path.startsWith(prefix + "/download/") && /^\/download\/[\w.=-]+\.(?:srt|vtt|ass|ssa|sub)$/i.test(path.slice(prefix.length))
});

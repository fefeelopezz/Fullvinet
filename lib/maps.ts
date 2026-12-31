export function mapsUrl(text: string) {
  const found = text.match(/https?:\/\/\S+/)?.[0];
  if (!found || !URL.canParse(found)) return null;
  const url = new URL(found);
  const google = /^(www\.|maps\.)?google\.com?(\.[a-z]{2})?$/.test(url.hostname);
  const isMaps =
    url.hostname === "maps.app.goo.gl" ||
    (url.hostname === "goo.gl" && url.pathname.startsWith("/maps/")) ||
    (google && (url.hostname.startsWith("maps.") || /^\/maps(\/|$)/.test(url.pathname)));
  if (!isMaps || url.username || url.port) return null;
  url.protocol = "https:";
  return url.href;
}

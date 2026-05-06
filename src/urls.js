const BVID_RE = /BV[a-zA-Z0-9]{10}/;

export function parseBilibiliId(input) {
  const match = String(input).match(BVID_RE);
  if (match) {
    return { bvid: match[0] };
  }
  return {};
}

export function normalizeSubtitleUrl(url) {
  if (url.startsWith('//')) {
    return `https:${url}`;
  }
  return url;
}


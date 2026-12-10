export const wikimediaUserAgent = 'DelightTravel/2.0 (https://sabeb.stei.fun/api/docs)';

export function remotePhotoSource(uri) {
  if (/^https:\/\/(?:commons|upload|thumb)\.wikimedia\.org\//i.test(uri)) {
    return { uri, headers: { 'User-Agent': wikimediaUserAgent } };
  }
  return { uri };
}

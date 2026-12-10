import { remotePhotoSource } from '../utils/wikimedia.js';

const commons = 'https://commons.wikimedia.org';

function linkedPhoto(value, label) {
  const url = value?.trim();
  if (!url) return null;
  const file = url.match(/^File:(.+)$/i)?.[1];
  if (file) {
    const encodedFile = encodeURIComponent(file.trim().replaceAll(' ', '_'));
    return {
      source: remotePhotoSource(commons + '/wiki/Special:FilePath/' + encodedFile + '?width=960'),
      url: commons + '/wiki/File:' + encodedFile,
      label,
    };
  }
  const wikiPage = url.match(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:(.+)$/i)?.[1];
  if (wikiPage) return { source: remotePhotoSource(commons + '/wiki/Special:FilePath/' + wikiPage + '?width=960'), url, label };
  if (/^https:\/\//i.test(url)) return { source: remotePhotoSource(url), url, label };
  return null;
}

export function destinationPhotos(place, relatedPhotos = []) {
  const tags = place.raw_tags;
  const taggedFiles = [tags?.image, tags?.wikimedia_commons]
    .filter(value => typeof value === 'string')
    .flatMap(value => value.split(';'))
    .filter(value => !/^Category:/i.test(value.trim()));
  const label = place.name || 'Foto destinasi';
  const photos = [
    ...[place.image_url, ...taggedFiles].map(value => typeof value === 'string' ? linkedPhoto(value, label) : null).filter(Boolean),
    ...relatedPhotos,
  ];
  const seen = new Set();
  return photos.filter(photo => {
    const key = commonsFileKey(photo.url) || commonsFileKey(photo.source.uri) ||
      (photo.url ? decodePhotoUrl(photo.url) : photo.source.uri || photo.source);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function commonsFileKey(url) {
  if (typeof url !== 'string') return null;
  const page = url.match(/^https:\/\/commons\.wikimedia\.org\/wiki\/(?:File:|Special:FilePath\/)([^?#]+)/i);
  const upload = url.match(/^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/(?:thumb\/)?[a-f]\/\w{2}\/([^/?#]+)/i);
  const file = page?.[1] || upload?.[1];
  return file ? 'commons:' + decodePhotoUrl(file) : null;
}

function decodePhotoUrl(url) {
  try {
    return decodeURI(url).replaceAll('_', ' ');
  } catch {
    return url;
  }
}

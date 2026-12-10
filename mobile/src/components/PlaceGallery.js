import { useState } from 'react';
import { View } from 'react-native';
import { Photo } from './Destinations';
import PhotoCredit from './PhotoCredit';
import { Notice, Txt, styles } from './Ui';
import { COLORS } from '../theme/colors';

const photoKey = photo => photo.source.uri || photo.source;

export default function PlaceGallery({ photos, nearbyOnly, loading, error, retry }) {
  const [unavailable, setUnavailable] = useState(() => new Set());
  const visible = photos.filter(photo => !unavailable.has(photoKey(photo))).slice(0, 3);
  const [first, ...rest] = visible;
  const markUnavailable = photo => setUnavailable(previous => new Set(previous).add(photoKey(photo)));

  return <View style={[styles.panel, { padding: 12, gap: 8 }]}>
    <View style={styles.between}>
      <Txt kind="strong" size={16}>Foto Tempat Terkait</Txt>
      <Txt kind="mono" size={11}>{visible.length} foto</Txt>
    </View>
    {first ? <>
      {nearbyOnly ? <View style={{ gap: 3 }}>
        <Txt kind="strong" size={13}>Foto Sekitar</Txt>
        <Txt size={12} color={COLORS.muted}>Foto ini memperlihatkan lokasi lain di sekitar destinasi.</Txt>
      </View> : null}
      <GalleryItem key={photoKey(first)} photo={first} height={180} onUnavailable={() => markUnavailable(first)} />
      {rest.length ? <View style={[styles.row, { alignItems: 'stretch' }]}>
        {rest.map(photo => <GalleryItem key={photoKey(photo)} photo={photo} height={110} flex={1}
          onUnavailable={() => markUnavailable(photo)} />)}
      </View> : null}
    </> : null}
    {!first && loading ? <Notice loading /> : null}
    {!first && !loading && error ? <Notice message={error} retry={retry} /> : null}
    {!first && !loading && !error ? <Txt size={12} color={COLORS.muted}>Foto terkait belum tersedia untuk destinasi ini.</Txt> : null}
    {visible.map(photo => <PhotoCredit key={photoKey(photo)} photo={photo} />)}
  </View>;
}

function GalleryItem({ photo, height, flex, onUnavailable }) {
  return <Photo source={photo.source} onUnavailable={onUnavailable}
    style={{ flex, height, borderRadius: 14, padding: 8, justifyContent: 'flex-end', borderWidth: 1, borderColor: COLORS.border }}>
    <Txt size={11} color={COLORS.background} numberOfLines={2}>{photo.label}</Txt>
  </Photo>;
}

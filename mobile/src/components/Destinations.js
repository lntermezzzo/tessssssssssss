import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Button, Icon, IconButton, Tag, Txt, report, styles } from './Ui';
import PhotoCredit from './PhotoCredit';
import { categories, distance } from '../utils/format';
import { destinationPhotos } from '../data/destinationPhotos';
import usePlacePhoto from '../hooks/usePlacePhoto';
import { useTravel } from '../context/TravelContext';
import { COLORS } from '../theme/colors';

const photoShades = {
  default: ['#101C253D', 'transparent', '#101C25B8'],
  hero: ['transparent', '#101C2540', '#101C25E6'],
  thumbnail: ['transparent', 'transparent', '#101C25D9'],
};

export function Photo({ source, sources = source ? [source] : [], style, children, shade = true, onUnavailable, onSourceLoad, placeholder, cachePolicy = 'memory-disk' }) {
  const [failed, setFailed] = useState(() => new Set());
  const current = sources.find(candidate => !failed.has(candidate.uri || candidate));
  const key = current?.uri || current;

  return <View style={[local.photo, style]}>
    {current ? <Image key={key} source={current} contentFit="cover" style={StyleSheet.absoluteFill} cachePolicy={cachePolicy}
      onLoad={onSourceLoad ? () => onSourceLoad(key) : undefined}
      onError={() => {
        setFailed(previous => new Set(previous).add(key));
        if (sources.every(candidate => (candidate.uri || candidate) === key || failed.has(candidate.uri || candidate))) {
          onUnavailable?.();
        }
      }} /> : (
      placeholder ? (
        <LinearGradient pointerEvents="none" colors={placeholder.colors?.length >= 2 ? placeholder.colors : [COLORS.navy, COLORS.blue]}
          start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, local.photoPlaceholder]}
          accessible accessibilityLabel={'Ilustrasi kategori ' + (placeholder.label || 'destinasi')}>
          <Icon name={placeholder.icon || 'image-outline'} size={30} color="rgba(245,254,255,0.85)" />
        </LinearGradient>
      ) : (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, local.photoPlaceholder]}>
          <Icon name="image-outline" size={24} color={COLORS.muted} />
        </View>
      )
    )}
    {shade ? <LinearGradient pointerEvents="none" colors={photoShades[shade] || photoShades.default}
      locations={[0, shade === true ? 0.42 : 0.5, 1]} style={StyleSheet.absoluteFill} /> : null}
    {children}
  </View>;
}

export function Bookmark({ place, style, light = false, remove = false }) {
  const { isSaved, toggleSaved } = useTravel();
  const [busy, setBusy] = useState(false);
  const saved = isSaved(place.id, place.saved);
  return <IconButton style={style}
    disabled={busy}
    label={saved ? 'Hapus ' + place.name + ' dari Tersimpan' : 'Simpan ' + place.name}
    icon={remove ? 'unsave' : saved ? 'bookmark-sharp' : light ? 'bookmarkLight' : 'bookmark'}
    color={remove ? COLORS.danger : light ? COLORS.background : COLORS.blue}
    onPress={async () => {
      setBusy(true);
      try { await toggleSaved(place); } catch (error) { report(error); } finally { setBusy(false); }
    }} />;
}

export function placeSetting(place) {
  if (place.category === 'alam') return 'Outdoor';
  if (place.category === 'hiburan' || /gedung sate.*taman/i.test(place.name || '')) return 'Semi-Outdoor';
  if (place.category) return 'Indoor · Aman Hujan';
  return null;
}

export function PlaceCard({ place, featured, topPick, savedList, alternateCorners, matchedPhoto, photoStatus, onOpen, onPlan }) {
  const [unavailablePreviewUri, setUnavailablePreviewUri] = useState(null);
  const category = categories[place.category]?.[0];
  const distanceLabel = distance(place.distance_m);
  const closeHour = place.opening_hours?.match(/^\d{2}:\d{2}\s*-\s*(\d{2}:\d{2})$/)?.[1];
  const hours = closeHour ? 's.d. ' + closeHour : place.opening_hours === '24/7' ? '24 jam' : null;
  const metadata = [category, place.address, featured && !savedList && hours ? 'Buka ' + hours : distanceLabel]
    .filter(Boolean).join(' · ');
  const expandedDescription = savedList ? place.reasons?.[0] : place.description?.trim();
  const score = Number.isFinite(place.score) ? Math.round(place.score * 100) + '% cocok' : null;
  const linked = destinationPhotos(place, matchedPhoto ? [matchedPhoto] : []);
  // Fallback dari backend untuk foto destinasi dan placeholder kategori.
  const fallback = usePlacePhoto(place, !linked.length);
  const previewCandidate = !savedList && !linked.length && !fallback.photo ? fallback.preview : null;
  const nearbyPreview = previewCandidate?.source.uri === unavailablePreviewUri ? null : previewCandidate;
  const onPreviewUnavailable = nearbyPreview ? () => setUnavailablePreviewUri(nearbyPreview.source.uri) : undefined;
  const fallbackPhoto = fallback.photo || nearbyPreview;
  const sources = [...linked, ...(fallbackPhoto ? [fallbackPhoto] : [])].map(photo => photo.source);
  const placeholder = fallback.placeholder ||
    { category: place.category, label: categories[place.category]?.[0], icon: categories[place.category]?.[2] };
  const creditPhoto = matchedPhoto || (!linked.length ? fallbackPhoto : null);
  const openHint = featured || savedList ? 'Buka detail destinasi' : 'Perbesar kartu destinasi';
  const outdoor = place.category === 'alam';
  const setting = placeSetting(place);
  const settingIcon = outdoor ? 'leaf-outline' : place.category === 'kuliner' ? 'cafe-outline' : 'business-outline';
  if (featured) {
    return <View style={[styles.panel, !savedList && [local.cards, local.featuredCard]]}>
      <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={place.name}
        accessibilityHint={openHint} accessibilityState={savedList ? undefined : { expanded: true }}>
        <Photo sources={sources} placeholder={placeholder} shade={savedList ? true : 'hero'}
          onUnavailable={onPreviewUnavailable}
          cachePolicy={matchedPhoto?.google ? 'none' : 'memory-disk'}
          style={savedList ? local.savedHero : local.featuredPhoto}>
          <View style={[styles.row, { paddingRight: 40 }]}>
            <Tag kind="mono" size={12} style={local.score}>{score}</Tag>{topPick ? <Tag soft size={12}>Pilihan Utama</Tag> : null}
          </View>
          {nearbyPreview ? <Tag size={10} style={local.featuredPreviewLabel}>Foto sekitar</Tag> : null}
          <View style={styles.between}>
            <Tag soft icon={settingIcon} size={12} style={{ flexShrink: 1 }}>{setting}</Tag>
            {distanceLabel ? <Txt kind="mono" color={COLORS.chip} size={12}>{distanceLabel}</Txt> : null}
          </View>
        </Photo>
        <View style={local.featuredBody}>
          <Txt kind="subheading" size={18}>{place.name}</Txt>
          <Txt color={COLORS.muted} size={12}>{metadata}</Txt>
          {expandedDescription ? <Txt color="#334959" numberOfLines={3} style={local.description}>{expandedDescription}</Txt> : null}
          {photoStatus ? <Txt size={12} color={COLORS.muted} accessibilityLiveRegion="polite">{photoStatus}</Txt> : null}
        </View>
      </Pressable>
      {creditPhoto ? <View style={{ paddingHorizontal: 14, paddingBottom: 12 }}><PhotoCredit photo={creditPhoto} /></View> : null}
      {!savedList ? <Bookmark place={place} style={[local.bookmark, local.bookmarkOnPhoto]} light /> : (
        <View style={[styles.row, { padding: 12, paddingTop: 0 }]}>
          <Button style={{ flex: 1 }} compact title="Buat Rencana" icon="calendarSmall" onPress={onPlan} />
          <Bookmark place={place} remove />
        </View>
      )}
    </View>;
  }

  const thumbnail = (
    <Photo sources={sources} placeholder={placeholder} shade={savedList ? true : 'thumbnail'}
      onUnavailable={onPreviewUnavailable}
      style={savedList ? local.savedThumbnail : local.thumbnail}>
      {nearbyPreview ? <Tag size={10} style={local.thumbnailPreviewLabel}>Foto sekitar</Tag> : null}
      <Tag kind="mono" size={12} style={local.score}>{score}</Tag>
    </Photo>
  );
  const summary = <>
    <View style={!savedList && { paddingRight: 36 }}>
      <Txt kind="subheading" size={16} numberOfLines={2}>{place.name}</Txt>
      <Txt size={12} color="#334959" numberOfLines={2}>{metadata}</Txt>
    </View>
    <View style={styles.between}>
      <Tag soft icon={settingIcon} size={12} color={outdoor ? '#FFDCBC' : undefined}
        textColor={outdoor ? '#2C1700' : undefined} style={local.setting}>{setting}</Tag>
      {!savedList && hours ? <Txt color="#334959" size={12} numberOfLines={1}>{hours}</Txt> : null}
    </View>
  </>;

  if (!savedList) {
    return <View style={[styles.panel, local.cards, alternateCorners && local.alternateCorners]}>
      <Pressable style={local.compactRow} onPress={onOpen} accessibilityRole="button" accessibilityLabel={place.name}
        accessibilityHint={openHint} accessibilityState={{ expanded: false }}>
        {thumbnail}
        <View style={local.compactBody}>
          {summary}
          {nearbyPreview ? <PhotoCredit photo={nearbyPreview} /> : null}
        </View>
      </Pressable>
      <Bookmark place={place} style={[local.bookmark, local.compactBookmark]} />
    </View>;
  }

  return <View style={[styles.panel, local.compactRow]}>
    <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={place.name}>
      {thumbnail}
    </Pressable>
    <View style={local.compactBody}>
      <Pressable style={{ gap: 5 }} onPress={onOpen} accessibilityRole="button">{summary}</Pressable>
      <View style={styles.row}>
        <Button compact style={{ flex: 1 }} title="Buat Rencana" icon="calendarCompact" onPress={onPlan} />
        <Bookmark place={place} remove />
      </View>
    </View>
  </View>;
}

const local = StyleSheet.create({
  photo: { backgroundColor: COLORS.chip, overflow: 'hidden' },
  photoPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  cards: { borderTopLeftRadius: 24, borderTopRightRadius: 12, borderBottomLeftRadius: 12, borderBottomRightRadius: 24 },
  alternateCorners: { borderTopLeftRadius: 12, borderTopRightRadius: 24, borderBottomLeftRadius: 24, borderBottomRightRadius: 12 },
  featuredCard: { borderColor: '#63899A80' },
  featuredPhoto: { width: '100%', maxHeight: 200.25, aspectRatio: 16 / 9, justifyContent: 'space-between', padding: 12 },
  savedHero: { width: '100%', aspectRatio: 16 / 9, justifyContent: 'space-between', padding: 10 },
  featuredBody: { padding: 16, gap: 2 },
  description: { marginTop: 6, lineHeight: 21 },
  compactRow: { flexDirection: 'row' },
  compactBody: { flex: 1, minWidth: 0, padding: 12, gap: 4, justifyContent: 'space-between' },
  thumbnail: { width: '31.5%', maxWidth: 112, minHeight: 88, flexShrink: 0, alignSelf: 'stretch', justifyContent: 'flex-end', padding: 4 },
  savedThumbnail: { width: 112, minHeight: 100, flexGrow: 1, justifyContent: 'flex-end', padding: 6 },
  score: { backgroundColor: '#101C25E6', paddingVertical: 2, paddingHorizontal: 8 },
  thumbnailPreviewLabel: { position: 'absolute', top: 4, left: 4, paddingHorizontal: 6, paddingVertical: 2 },
  featuredPreviewLabel: { backgroundColor: '#101C25E6', paddingHorizontal: 8, paddingVertical: 2 },
  setting: { flexShrink: 1, paddingVertical: 2, paddingHorizontal: 8 },
  bookmark: { position: 'absolute', right: 10, top: 10 },
  compactBookmark: { top: 12, right: 12, width: 32, height: 32 },
  bookmarkOnPhoto: { backgroundColor: 'rgba(16,28,37,0.72)', borderColor: COLORS.blue },
});

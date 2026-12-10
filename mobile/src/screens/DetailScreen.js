import { useCallback, useMemo, useState } from 'react';
import { Linking, ScrollView, View } from 'react-native';
import { Attribution, Button, Gradient, Header, Icon, Notice, Sheet, Tag, Txt, report, styles } from '../components/Ui';
import { Bookmark, Photo, placeSetting } from '../components/Destinations';
import PlaceGallery from '../components/PlaceGallery';
import PhotoCredit from '../components/PhotoCredit';
import BusAccessCard from '../components/BusAccessCard';
import { useTravel } from '../context/TravelContext';
import useCommonsPhotoSearch from '../hooks/useCommonsPhotoSearch';
import useGooglePlacePhotos from '../hooks/useGooglePlacePhotos';
import usePlacePhoto from '../hooks/usePlacePhoto';
import useResource from '../hooks/useResource';
import { request } from '../services/ApiService';
import { loadCommonsPhotos } from '../services/CommonsPhotos';
import { categories, clock, distance, weatherIcon } from '../utils/format';
import { destinationPhotos } from '../data/destinationPhotos';
import { COLORS } from '../theme/colors';

const open = url => Linking.openURL(url).catch(report);

export default function DetailScreen({ navigation, route }) {
  const initial = route.params.place;
  const [loadedCoverUri, setLoadedCoverUri] = useState(null);
  const { coordinates, isSaved, toggleSaved } = useTravel();
  const load = useCallback(signal => request('/places/' + encodeURIComponent(initial.id), { signal }), [initial.id]);
  const detail = useResource(load);
  const place = {
    ...initial,
    ...detail.data?.place,
    image_url: detail.data?.place?.image_url || initial.image_url,
    distance_m: initial.distance_m ?? detail.data?.place?.distance_m,
  };
  const { lat, lng } = place;
  const destination = useMemo(() => ({ lat, lng }), [lat, lng]);
  const hasCoords = Number.isFinite(lat) && Number.isFinite(lng);
  const loadWeather = useCallback(signal => hasCoords ? request('/context', { query: { lat, lng }, signal }) : null, [hasCoords, lat, lng]);
  const forecast = useResource(loadWeather);
  const weather = forecast.data?.weather;
  const time = clock(forecast.data?.best_window_6h?.time);
  const saved = isSaved(place.id, place.saved);
  const commonsTag = place.raw_tags?.wikimedia_commons;
  const commonsCategory = typeof commonsTag === 'string' ? commonsTag.split(';')
    .map(tag => tag.trim()).find(tag => /^Category:/i.test(tag)) : null;
  const loadGallery = useCallback(async signal => commonsCategory
    ? { category: commonsCategory, photos: await loadCommonsPhotos(commonsCategory, signal) }
    : null, [commonsCategory]);
  const gallery = useResource(loadGallery);
  const categoryPhotos = gallery.data?.category === commonsCategory ? gallery.data?.photos : undefined;
  const taggedPhotos = destinationPhotos(place, categoryPhotos);
  const categoryPending = Boolean(commonsCategory && !categoryPhotos && !gallery.error);
  const serverPhoto = usePlacePhoto(place, !taggedPhotos.length && !categoryPending);
  const searchCommons = !detail.loading && !categoryPending &&
    taggedPhotos.length < 4 && Boolean(taggedPhotos.length || serverPhoto.done);
  const photoSearch = useCommonsPhotoSearch(place, searchCommons);
  const existingPhotos = destinationPhotos(place, [
    ...(categoryPhotos || []),
    ...(serverPhoto.photo ? [serverPhoto.photo] : []),
    ...photoSearch.matches,
  ]);
  const googlePhotos = useGooglePlacePhotos(place, searchCommons && !photoSearch.loading && !existingPhotos.length);
  const photos = existingPhotos.length ? existingPhotos : googlePhotos.photos;
  const coverUri = photos.some(photo => photo.source.uri === loadedCoverUri) ? loadedCoverUri : photos[0]?.source.uri;
  const googleCover = googlePhotos.photos.find(photo => photo.source.uri === coverUri);
  const galleryPhotos = photos.filter(photo => photo.source.uri !== coverUri);
  const rows = [
    ['address', 'Alamat', place.address],
    ['hours', 'Jam Buka', place.opening_hours],
    ['phone', 'Telepon', place.phone, place.phone && (() => open('tel:' + place.phone.replace(/[^+0-9]/g, '')))],
    ['web', 'Situs Web', place.website, /^https?:\/\//i.test(place.website || '') && (() => open(place.website))],
    ['coordinates', 'Koordinat', hasCoords && lat.toFixed(4) + ', ' + lng.toFixed(4)],
  ].filter(([, , value]) => value);

  return <ScrollView style={styles.page} contentContainerStyle={{ flexGrow: 1 }}>
    <Header variant="detail" title="Detail Destinasi" subtitle={categories[place.category]?.[1]}
      onBack={navigation.goBack} right={<Bookmark place={place} light />} />
    <Sheet>
      <View style={googleCover && styles.panel}>
        <Photo sources={photos.map(photo => photo.source)} onSourceLoad={setLoadedCoverUri}
          cachePolicy={googleCover ? 'none' : 'memory-disk'} placeholder={serverPhoto.placeholder}
          style={{ height: 200, padding: 12, justifyContent: 'space-between', borderRadius: 16 }}>
          <View style={styles.between}>
            <Tag>{Number.isFinite(place.score) ? Math.round(place.score * 100) + '% cocok' : null}</Tag>
            <Tag soft>{distance(place.distance_m)}</Tag>
          </View>
          <View style={styles.between}><Tag>{placeSetting(place)}</Tag><Txt kind="mono" size={10} color={COLORS.faint}>ID: {place.id}</Txt></View>
        </Photo>
        {googleCover ? <View style={{ paddingHorizontal: 12 }}><PhotoCredit photo={googleCover} /></View> : null}
      </View>
      <View style={{ gap: 5 }}>
        <Txt kind="heading" size={32} style={{ lineHeight: 36 }}>{place.name || 'Detail Destinasi'}</Txt>
        {place.description ? <Txt color={COLORS.navy}>{place.description}</Txt> : null}
      </View>
      <Notice loading={detail.loading} message={detail.error} retry={detail.refresh} />
      {weather ? <Gradient style={{ borderRadius: 16, padding: 16, gap: 10 }}>
        <View style={styles.between}>
          <View style={[styles.row, { flex: 1 }]}>
            <Icon name={weatherIcon(weather.condition)} size={24} color={COLORS.faint} />
            <View style={{ flex: 1 }}>
              <Txt kind="strong" color={COLORS.background}>{[weather.temperature_c == null ? null : Math.round(weather.temperature_c) + '°C', weather.condition].filter(Boolean).join(' · ')}</Txt>
              {weather.humidity_pct != null ? <Txt size={12} color={COLORS.faint}>Kelembapan {weather.humidity_pct}% di lokasi tujuan</Txt> : null}
            </View>
          </View>
          <Tag>{time}</Tag>
        </View>
        {forecast.data?.advisory?.message ? <Txt color={COLORS.background}>{forecast.data.advisory.message}</Txt> : null}
      </Gradient> : <Notice loading={hasCoords && forecast.loading} message={forecast.error} retry={forecast.refresh} />}
      <PlaceGallery key={place.id} photos={galleryPhotos}
        loading={detail.loading || categoryPending || serverPhoto.loading || photoSearch.loading || googlePhotos.loading}
        error={googlePhotos.photos.length ? null : googlePhotos.error || photoSearch.error || gallery.error}
        retry={googlePhotos.error ? googlePhotos.refresh : photoSearch.error ? photoSearch.refresh : gallery.refresh} />
      <View style={[styles.panel, { padding: 16, gap: 12 }]}>
        <Txt kind="strong" size={16}>Informasi Tempat</Txt>
        {rows.map(([icon, label, value, action]) => <View key={label} style={[styles.row, { alignItems: 'flex-start' }]}>
          <Icon name={icon} />
          <View style={{ flex: 1, gap: 3 }}>
            <Txt kind="strong" size={12} color={COLORS.navy}>{label}</Txt>
            <Txt onPress={action || undefined} accessibilityRole={action ? 'link' : undefined} color={action ? COLORS.blue : COLORS.ink}
              style={action ? { textDecorationLine: 'underline' } : undefined}>{value}</Txt>
          </View>
        </View>)}
        {!rows.length ? <Txt size={12}>Informasi tambahan belum tersedia.</Txt> : null}
      </View>
      <BusAccessCard origin={coordinates} destination={destination} />
      <View style={{ gap: 8 }}>
        <Button title="Rencanakan Besok" icon="calendarLight" onPress={() => navigation.navigate('PlanForm', { place })} />
        <View style={styles.row}>
          <Button style={{ flex: 1 }} variant="secondary" title={saved ? 'Tersimpan' : 'Simpan'} icon="bookmark" onPress={() => toggleSaved(place).catch(report)} />
          <Button style={{ flex: 1 }} variant="secondary" title="Buka Peta" icon="map" disabled={!hasCoords}
            onPress={() => open('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(lat + ',' + lng))} />
        </View>
      </View>
      <Attribution />
    </Sheet>
  </ScrollView>;
}

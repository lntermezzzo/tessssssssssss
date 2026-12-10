import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { Attribution, Button, Chips, Header, Icon, Notice, Sheet, Txt, styles } from '../components/Ui';
import { PlaceCard } from '../components/Destinations';
import { WeatherCard } from '../components/Weather';
import LocationPicker from '../components/LocationPicker';
import { useAuth } from '../context/AuthContext';
import { useTravel } from '../context/TravelContext';
import { destinationPhotos } from '../data/destinationPhotos';
import useCommonsPhotoSearch from '../hooks/useCommonsPhotoSearch';
import useGooglePlacePhotos from '../hooks/useGooglePlacePhotos';
import usePlacePhoto from '../hooks/usePlacePhoto';
import useResource from '../hooks/useResource';
import { categories, travelerName } from '../utils/format';
import { COLORS } from '../theme/colors';

export default function ExploreScreen({ navigation }) {
  const { session, useApi } = useAuth();
  const { coordinates, locationBusy, locationError } = useTravel();
  const [picker, setPicker] = useState(false);
  const [filter, setFilter] = useState('all');
  const [expanded, setExpanded] = useState(null);
  const radius = session.user.max_radius_m || 5000;
  const load = useCallback(signal => coordinates
    ? useApi('/recommendations/dashboard', { signal, query: { ...coordinates, radius, limit: 50 } })
    : null, [useApi, coordinates, radius]);
  const dashboard = useResource(load);
  const data = dashboard.data;
  const loadHourly = useCallback(signal => coordinates && data?.weather && !data.weather.hourly_next_6h
    ? useApi('/context/weather', { signal, query: coordinates })
    : null, [coordinates, data?.weather, useApi]);
  const hourly = useResource(loadHourly);
  const loadCategory = useCallback(async signal => {
    if (!coordinates || filter === 'all') return null;
    const result = await useApi('/recommendations', {
      signal, query: { ...coordinates, radius, category: filter, limit: 50 },
    });
    return { filter, places: result.recommendations };
  }, [coordinates, filter, radius, useApi]);
  const category = useResource(loadCategory);
  const refresh = () => {
    dashboard.refresh();
    hourly.refresh();
    if (filter !== 'all') category.refresh();
  };
  const categoryItems = [['all', 'Semua'], ...Object.entries(categories).map(([key, [label]]) => {
    const count = data?.category_counts?.[key];
    return [key, count == null ? label : label + ' ' + count];
  })];
  const places = filter === 'all' ? data?.recommendations || []
    : category.data?.filter === filter ? category.data.places : [];
  const expandedId = expanded && expanded.coordinates === coordinates && expanded.radius === radius
    ? expanded.placeId : null;
  const expandedPlace = places.find(place => place.id === expandedId);
  const expandedLinked = Boolean(expandedPlace && destinationPhotos(expandedPlace).length);
  // Foto fallback dari backend dibagi dengan kartu (tanpa permintaan ganda)
  const serverPhoto = usePlacePhoto(expandedPlace, Boolean(expandedPlace && !expandedLinked));
  const searchPhoto = Boolean(expandedPlace && !expandedLinked && serverPhoto.done && !serverPhoto.photo);
  const photos = useCommonsPhotoSearch(expandedPlace, searchPhoto);
  const googlePhotos = useGooglePlacePhotos(expandedPlace, searchPhoto && !photos.loading && !photos.matches.length, 1);
  const matchedPhoto = photos.matches[0] || googlePhotos.photos[0];
  let photoStatus = null;
  if (expandedPlace && !expandedLinked && serverPhoto.loading) {
    photoStatus = 'Mencari foto destinasi…';
  } else if (searchPhoto && !matchedPhoto) {
    if (photos.loading || googlePhotos.loading) photoStatus = 'Mencari foto destinasi…';
    else if (googlePhotos.error || photos.error) photoStatus = googlePhotos.error || photos.error;
    else photoStatus = 'Foto destinasi belum tersedia.';
  }
  const choosingCategory = filter !== 'all' && !category.error && category.data?.filter !== filter;
  const weather = hourly.data?.coordinates?.lat === coordinates?.lat &&
    hourly.data?.coordinates?.lng === coordinates?.lng
    ? { ...data?.weather, ...hourly.data?.weather } : data?.weather;

  return <ScrollView style={styles.page} contentContainerStyle={{ flexGrow: 1 }}
    refreshControl={coordinates ? <RefreshControl refreshing={dashboard.loading && Boolean(data)} onRefresh={refresh} /> : undefined}>
    <Header variant="explore">
      <View style={styles.between}>
        <Pressable onPress={() => setPicker(true)} accessibilityRole="button" accessibilityLabel="Ubah lokasi" style={[styles.row, { flex: 1 }]}>
          <Icon name="pin" />
          <Txt color={COLORS.background} kind="strong" size={16} numberOfLines={1} style={{ flexShrink: 1 }}>
            {data?.location?.label || 'Pilih lokasi'}
          </Txt>
          <Icon name="down" size={14} />
        </Pressable>
        <View style={[styles.row, { borderWidth: 1, borderColor: COLORS.blue, borderRadius: 18, paddingHorizontal: 8, paddingVertical: 4, gap: 4 }]}>
          <Icon name="museum" size={14} />
          <Txt color={COLORS.background} kind="strong" size={11}>{travelerName(data?.traveler_type || session.user.traveler_type)}</Txt>
        </View>
      </View>
    </Header>
    <Sheet style={{ paddingTop: 16, gap: 24 }}>
      {!coordinates ? <>
        <Notice loading={locationBusy} message={locationError} />
        {!locationBusy ? <Button title="Cari nama kota" onPress={() => setPicker(true)} /> : null}
      </> : <>
        <Notice loading={!data && dashboard.loading} message={dashboard.error} retry={dashboard.refresh} />
        {data ? <>
          <WeatherCard weather={weather} advisory={data.advisory} best={data.best_window_6h} radius={data.radius_m || radius} />
          <Chips items={categoryItems} value={filter} onChange={value => {
            if (value !== filter) setExpanded(null);
            setFilter(value);
          }} />
          <View style={{ gap: 12 }}>
            <View style={styles.between}>
              <Txt kind="subheading" size={21}>Rekomendasi Untukmu</Txt>
              {data.total_nearby != null ? <Txt kind="mono" size={11}>{data.total_nearby} titik OSM</Txt> : null}
            </View>
            {data.meta?.stale ? <Txt size={12} color={COLORS.muted}>Menampilkan data destinasi dari cache.</Txt> : null}
            {filter !== 'all' ? <Notice loading={choosingCategory} message={category.error} retry={category.refresh} /> : null}
            {!places.length && !choosingCategory && (filter === 'all' || !category.error) ? <Txt>Belum ada rekomendasi untuk pilihan ini.</Txt> : null}
            {places.map((place, index) => {
              const isExpanded = expandedId === place.id;
              return <PlaceCard key={place.id} place={place} featured={isExpanded} topPick={index === 0}
                alternateCorners={index % 2 === 1}
                matchedPhoto={isExpanded ? matchedPhoto : null} photoStatus={isExpanded ? photoStatus : null}
                onOpen={() => {
                  if (isExpanded) navigation.navigate('Detail', { place });
                  else setExpanded({ placeId: place.id, coordinates, radius });
                }} />;
            })}
          </View>
          <Attribution />
        </> : null}
      </>}
    </Sheet>
    {picker ? <LocationPicker onClose={() => setPicker(false)} /> : null}
  </ScrollView>;
}

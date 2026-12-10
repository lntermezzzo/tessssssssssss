import { useCallback, useEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Gradient, Icon, Notice, Txt, styles } from './Ui';
import { useAuth } from '../context/AuthContext';
import useResource from '../hooks/useResource';
import { busFeed, busStops } from '../services/PartnerMobility';
import { directBusRoute, stopDistance, validPoint, wibParts } from '../utils/mobility';
import { COLORS } from '../theme/colors';

const feedText = { color: COLORS.chip, size: 12 };

export default function BusAccessCard({ origin, destination }) {
  const focused = useIsFocused();
  const { session } = useAuth();
  const token = session?.token;
  const hasCoords = validPoint(origin?.lat, origin?.lng) && validPoint(destination?.lat, destination?.lng);
  const loadStops = useCallback(signal => hasCoords ? busStops(signal) : null, [hasCoords]);
  const stops = useResource(loadStops);
  const journey = useMemo(() => hasCoords && stops.data ? directBusRoute(stops.data, origin, destination) : null,
    [destination, hasCoords, origin, stops.data]);
  const journeyKey = journey ? [journey.route.id, journey.board.id, journey.exit.id].join(':') : null;

  const loadFeed = useCallback(async signal => {
    if (!journey || !focused) return null;
    const feed = await busFeed(journey, token, signal);
    return { ...feed, journeyKey };
  }, [focused, journey, journeyKey, token]);
  const feed = useResource(loadFeed);
  useEffect(() => {
    if (!focused || !journeyKey) return undefined;
    const timer = setInterval(feed.refresh, 30000);
    return () => clearInterval(timer);
  }, [feed.refresh, focused, journeyKey]);

  const live = feed.data?.journeyKey === journeyKey ? feed.data : null;
  const arrival = live?.arrival;
  const occupancy = live?.occupancy;
  const expected = arrival ? wibParts(live.calculatedAt + arrival.eta_minutes * 60000) : null;
  const seats = Number.isFinite(occupancy?.capacity) && Number.isFinite(occupancy?.current)
    ? Math.max(0, occupancy.capacity - occupancy.current) : null;
  const occupancyLabel = occupancy?.category ? occupancy.category[0].toUpperCase() + occupancy.category.slice(1) : null;
  const occupancySummary = [occupancyLabel, Number.isFinite(occupancy?.percentage) ? Math.round(occupancy.percentage) + '%' : null]
    .filter(Boolean).join(' · ');
  const unavailable = !hasCoords ? 'Pilih lokasi asal untuk mencari akses bus.'
    : !journey && !stops.loading && !stops.error ? 'Belum ada rute langsung dengan halte terdekat.' : null;

  return <View style={[styles.panel, local.panel]}>
    <View style={styles.between}>
      <View style={local.heading}>
        <Icon name="busAccess" />
        <Txt kind="subheading" size={16}>Akses Bus</Txt>
      </View>
      <View style={local.badge}><Txt kind="strong" size={12} color={COLORS.blue}>Bis.In Bandung</Txt></View>
    </View>
    <Notice loading={hasCoords && stops.loading && !stops.data} message={stops.error} retry={stops.refresh} />
    {unavailable ? <Txt size={13} color={COLORS.muted}>{unavailable}</Txt> : null}
    {journey ? <>
      <RouteRow icon="busRoute" label="Nama Rute"
        value={[journey.route.code ? 'Koridor ' + journey.route.code : null, journey.route.name].filter(Boolean).join(' — ')} />
      <RouteRow icon="boardBus" label="Halte Naik Terdekat" value={journey.board.name + ' (' + stopDistance(journey.board.fromOrigin) + ')'} />
      <RouteRow icon="exitBus" label="Halte Turun Terdekat" value={journey.exit.name + ' (' + stopDistance(journey.exit.fromDestination) + ')'} />
      <Gradient style={local.feed}>
        <View style={styles.between}>
          <View style={[local.heading, { gap: 6 }]}>
            <MaterialIcons name="sensors" size={12} color={COLORS.chip} />
            <Txt kind="strong" {...feedText}>Simulasi Bis.In</Txt>
          </View>
          <View style={local.liveBadge}>
            <Txt kind="mono" {...feedText}>{live?.etaAvailable || occupancy ? 'Live Feed' : 'ETA Bus'}</Txt>
          </View>
        </View>

        <View style={[styles.row, { alignItems: 'stretch' }]}>
          <View style={local.metric}>
            <Txt kind="strong" {...feedText}>Tiba di Halte Naik</Txt>
            <Txt kind="mono" size={16} color={COLORS.chip}>{arrival ? arrival.eta_minutes + ' menit' : '—'}</Txt>
            <Txt kind="mono" {...feedText}>{expected ? 'Est. ' + expected.time + ' WIB'
              : !live && feed.loading ? 'Memuat…' : 'ETA belum tersedia'}</Txt>
          </View>
          <View style={local.metric}>
            <Txt kind="strong" {...feedText}>Keterisian Bus</Txt>
            <Txt kind="strong" color={COLORS.chip}>{occupancySummary || '—'}</Txt>
            {seats !== null ? <Txt {...feedText}>{'± ' + seats + ' tempat tersedia'}</Txt> : null}
          </View>
        </View>
      </Gradient>
    </> : null}
  </View>;
}

function RouteRow({ icon, label, value }) {
  return <View style={local.routeRow}>
    <Icon name={icon} />
    <View style={{ flex: 1, gap: 2.5 }}>
      <Txt kind="strong" size={12} color="#334959">{label}</Txt>
      <Txt>{value}</Txt>
    </View>
  </View>;
}

const local = StyleSheet.create({
  panel: { padding: 16, gap: 12, borderColor: '#BFC8C9', borderTopLeftRadius: 24, borderTopRightRadius: 12, borderBottomLeftRadius: 12, borderBottomRightRadius: 24 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 30, borderWidth: 1,
    borderColor: 'rgba(53,88,106,0.2)', backgroundColor: 'rgba(53,88,106,0.1)' },
  routeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  feed: { borderRadius: 16, padding: 12, gap: 8 },
  liveBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 30, borderWidth: 1,
    borderColor: 'rgba(163,187,196,0.3)', backgroundColor: 'rgba(16,28,37,0.6)' },
  metric: { flex: 1, borderRadius: 12, gap: 2, padding: 8, borderWidth: 1,
    borderColor: 'rgba(163,187,196,0.2)', backgroundColor: 'rgba(16,28,37,0.45)' },
});

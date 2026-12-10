import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button, Icon, Txt, styles } from './Ui';
import { useAuth } from '../context/AuthContext';
import useResource from '../hooks/useResource';
import { getOnTimePrediction } from '../services/PartnerMobility';
import { stopDistance, metersBetween, targetArrival, validPoint, wibParts } from '../utils/mobility';
import { COLORS } from '../theme/colors';

const modes = [
  { id: 'motorcycle', label: 'Motor', icon: 'motorcycle' },
  { id: 'car', label: 'Mobil', icon: 'car' },
];

export function clockField(time) {
  if (!time) return '—';
  const [hours, minutes] = time.split(':');
  const hour = Number(hours);
  return String(hour % 12 || 12).padStart(2, '0') + ':' + minutes + (hour < 12 ? ' AM' : ' PM');
}

export default function DepartureEstimate({ date, origin, destination, attempt, onPickTarget, targetTime, onApply }) {
  const { session } = useAuth();
  const [vehicle, setVehicle] = useState('motorcycle');
  const token = session?.token;
  const hasRoute = validPoint(origin?.lat, origin?.lng) && validPoint(destination?.lat, destination?.lng);
  const arrival = targetArrival(date, targetTime);
  const requestKey = JSON.stringify([origin, destination, vehicle, date, targetTime, attempt]);

  const load = useCallback(async signal => {
    if (!arrival || !hasRoute || !token) return null;
    try {
      const result = await getOnTimePrediction({ token, origin, destination, vehicle, targetArrival: arrival, signal });
      return { requestKey, result };
    } catch (error) {
      const message = error.status === 404 || error.status === 503
        ? 'Layanan estimasi OnTime belum tersedia. Jam berangkat bisa dipilih secara manual.'
        : error.message;
      return { requestKey, message };
    }
  }, [arrival, destination, hasRoute, origin, requestKey, token, vehicle]);
  const prediction = useResource(load);
  const current = prediction.data?.requestKey === requestKey ? prediction.data : null;
  const result = current?.result;
  const latest = result?.latestSafe;
  const fastest = result?.fastest;
  const departure = latest?.meetsTarget ? wibParts(latest.departure) : null;
  const fastDeparture = wibParts(fastest?.departure);
  const loading = Boolean(arrival && hasRoute && token && (!current || prediction.loading));
  const canApply = Boolean(!loading && departure?.date === date && new Date(latest.departure).getTime() > Date.now());
  const distance = hasRoute ? stopDistance(metersBetween(origin, destination)) : null;
  const validation = !hasRoute ? 'Tentukan lokasi asal dan destinasi untuk menghitung estimasi.'
    : !arrival ? 'Target tiba harus di masa depan dan maksimal 7 hari ke depan.'
      : null;
  const status = validation || current?.message ||
    (result && !departure ? 'Tidak ada jam berangkat yang memenuhi target tiba.' : null) ||
    (departure && departure.date !== date ? 'Jam berangkat ini jatuh pada hari sebelumnya.' : null);

  return <View style={[styles.panel, local.panel]}>
    <View style={styles.between}>
      <View style={local.heading}>
        <Icon name="estimateDeparture" />
        <Txt kind="subheading" size={16}>Estimasi Berangkat</Txt>
      </View>
      {distance ? <Txt kind="mono" size={12} color={COLORS.blue} accessibilityLabel={'Jarak garis lurus ' + distance}>{distance}</Txt> : null}
    </View>

    <View style={styles.row}>
      {modes.map(mode => {
        const active = vehicle === mode.id;
        return <Pressable key={mode.id} onPress={() => setVehicle(mode.id)} accessibilityRole="button"
          accessibilityState={{ selected: active }} hitSlop={6} style={[local.vehicle, active && local.active]}>
          <Icon name={mode.icon} size={14} tintColor={active ? COLORS.chip : COLORS.ink} />
          <Txt kind="strong" size={12} color={active ? COLORS.chip : COLORS.ink}>{mode.label}</Txt>
        </Pressable>;
      })}
    </View>

    <Pressable onPress={onPickTarget} style={[styles.between, local.target]} accessibilityRole="button"
      accessibilityLabel={'Target Jam Tiba ' + clockField(targetTime)}>
      <Txt kind="strong" size={12} color="#334959">Target Jam Tiba</Txt>
      <Txt kind="mono" size={12} style={local.targetClock}>{clockField(targetTime)}</Txt>
    </Pressable>

    <View style={{ gap: 8 }}>
      <View style={[styles.between, local.metric, { minHeight: 40 }]}>
        <Txt kind="strong" size={12} color="#334959" style={{ flexShrink: 1 }}>Jam Berangkat Paling Lambat</Txt>
        <Txt kind="mono" size={16} style={{ flexShrink: 0 }}>{departure ? departure.time + ' WIB' : '—'}</Txt>
      </View>
      <View style={[styles.row, { alignItems: 'stretch' }]}>
        <View style={[local.metric, local.half]}>
          <Txt kind="strong" size={12} color="#334959">Perkiraan Durasi</Txt>
          <Txt kind="mono" size={16}>{Number.isFinite(latest?.durationMinutes) ? latest.durationMinutes + ' menit' : '—'}</Txt>
        </View>
        <View style={[local.metric, local.half]}>
          <Txt kind="strong" size={12} color="#334959">Opsi Tercepat</Txt>
          <Txt kind="mono" size={12} color={COLORS.blue}>{fastDeparture && Number.isFinite(fastest?.durationMinutes)
            ? fastDeparture.time + ' WIB · ' + fastest.durationMinutes + ' menit' +
              (fastest.meetsTarget ? '' : ' · Lewat target') : '—'}</Txt>
        </View>
      </View>
    </View>

    {status && !loading ? <Txt size={12} color={COLORS.muted} accessibilityLiveRegion="polite">{status}</Txt> : null}
    <Button title="Pakai Jam Ini" icon="applyDeparture" iconSize={14}
      disabled={!canApply} busy={loading} onPress={() => { if (canApply) onApply(departure.time); }}
      style={{ minHeight: 36 }} />
  </View>;
}

const local = StyleSheet.create({
  panel: { padding: 12, gap: 12, borderColor: '#BFC8C9', borderTopLeftRadius: 24, borderTopRightRadius: 12, borderBottomLeftRadius: 12, borderBottomRightRadius: 24 },
  heading: { flexDirection: 'row', gap: 4, alignItems: 'center', flexShrink: 1 },
  vehicle: { flex: 1, flexDirection: 'row', gap: 4, alignItems: 'center', justifyContent: 'center',
    paddingVertical: 5, backgroundColor: COLORS.chip, borderWidth: 1, borderColor: '#BFC8C9', borderRadius: 24 },
  active: { backgroundColor: COLORS.ink, borderColor: COLORS.ink },
  target: { minHeight: 36, paddingHorizontal: 12, borderWidth: 1, borderColor: '#BFC8C9', borderRadius: 16, backgroundColor: COLORS.background },
  targetClock: { minWidth: 86 },
  metric: { padding: 8, gap: 2, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(99,137,154,0.3)', backgroundColor: 'rgba(225,234,235,0.8)' },
  half: { flex: 1, minHeight: 68 },
});

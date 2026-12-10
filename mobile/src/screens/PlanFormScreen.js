import { useCallback, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Attribution, Button, Chip, Gradient, Header, Icon, Input, Sheet, Tag, Txt, styles } from '../components/Ui';
import { Photo, placeSetting } from '../components/Destinations';
import DepartureEstimate, { clockField } from '../components/DepartureEstimate';
import { useAuth } from '../context/AuthContext';
import { useTravel } from '../context/TravelContext';
import useResource from '../hooks/useResource';
import { destinationPhotos } from '../data/destinationPhotos';
import { request } from '../services/ApiService';
import { categories, clock, dateKey, daysFromToday, distance, localDate, shortDate, weatherIcon, weekDay } from '../utils/format';
import { COLORS } from '../theme/colors';

const timeLabel = date => [date.getHours(), date.getMinutes()].map(part => String(part).padStart(2, '0')).join(':');

export default function PlanFormScreen({ navigation, route }) {
  const { place, plan } = route.params;
  const { useApi } = useAuth();
  const { coordinates, refreshPlans } = useTravel();
  const [date, setDate] = useState(plan?.planned_date || daysFromToday(1));
  const [time, setTime] = useState(plan?.planned_time?.slice(0, 5) || '');
  const [note, setNote] = useState(plan?.note || '');
  const [status, setStatus] = useState(plan?.status || 'planned');
  const [picker, setPicker] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [estimateAttempt, setEstimateAttempt] = useState(0);
  const [targetTime, setTargetTime] = useState('11:00');
  const [estimatedTime, setEstimatedTime] = useState(null);
  const { lat, lng } = place;
  const destination = useMemo(() => ({ lat, lng }), [lat, lng]);
  const load = useCallback(signal => Number.isFinite(lat) && Number.isFinite(lng)
    ? request('/context', { query: { lat, lng }, signal })
    : null, [lat, lng]);
  const weather = useResource(load);
  const dates = [daysFromToday(1), daysFromToday(2), daysFromToday(3)];
  const daily = weather.data?.weather?.daily || [];
  const day = daily.find(item => item.date === date);
  const best = weather.data?.best_window_6h;
  const bestTime = best?.time?.slice(0, 10) === date ? clock(best.time) : null;
  const preferredTime = (estimatedTime?.date === date && estimatedTime.time) || bestTime || '11:00';
  const baseTimes = ['09:00', preferredTime, '13:30', '14:30'];
  if (time && !baseTimes.includes(time)) baseTimes[1] = time;
  const timings = [...new Set(baseTimes)].sort();

  function openPicker(mode) {
    const initial = localDate(date);
    if (mode !== 'date') {
      const [hours, minutes] = (mode === 'target' ? targetTime : time || '11:00').split(':').map(Number);
      initial.setHours(hours, minutes, 0, 0);
    }
    const props = {
      value: initial, mode: mode === 'date' ? 'date' : 'time', is24Hour: true,
      minimumDate: mode === 'date' && !plan ? localDate(daysFromToday(0)) : undefined,
      onChange: (event, value) => {
        setPicker(null);
        if (event.type !== 'set' || !value) return;
        if (mode === 'date') setDate(dateKey(value));
        else if (mode === 'target') setTargetTime(timeLabel(value));
        else setTime(timeLabel(value));
      },
    };
    if (Platform.OS === 'android') DateTimePickerAndroid.open(props);
    else setPicker(props);
  }

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const body = { planned_date: date, note: note.trim(), ...(time ? { planned_time: time } : {}) };
      if (plan) {
        await useApi('/plans/' + plan.id, { method: 'PATCH', body: { ...body, status } });
      } else {
        await useApi('/plans', { method: 'POST', body: { ...body, place_id: place.id } });
      }
      refreshPlans();
      navigation.popTo('Main', { screen: 'Rencana' });
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return <ScrollView keyboardShouldPersistTaps="handled" style={styles.page} contentContainerStyle={{ flexGrow: 1 }}>
    <Header variant="form" subtitle="Jadwal Perjalanan" title={plan ? 'Ubah Rencana Kunjungan' : 'Buat Rencana Kunjungan'} onBack={navigation.goBack} />
    <Sheet style={{ gap: 24 }}>
      <View style={[styles.panel, styles.row, { gap: 0, minHeight: 92 }]}>
        <Photo sources={destinationPhotos(place).map(photo => photo.source)}
          style={{ width: 96, alignSelf: 'stretch', padding: 5, justifyContent: 'flex-end' }}>
          <Tag>{Number.isFinite(place.score) ? Math.round(place.score * 100) + '% cocok' : null}</Tag>
        </Photo>
        <View style={{ flex: 1, padding: 12, gap: 3 }}>
          <Tag soft>{placeSetting(place)}</Tag>
          <Txt kind="strong" size={16}>{place.name}</Txt>
          <Txt size={11} color={COLORS.muted}>{[categories[place.category]?.[0], place.address, distance(place.distance_m)].filter(Boolean).join(' · ')}</Txt>
        </View>
      </View>
      <View style={{ gap: 8 }}>
        <View style={styles.between}><Txt kind="strong" size={16}>Pilih Tanggal</Txt><Txt kind="strong" size={11}>Prakiraan 3 Hari</Txt></View>
        <View style={[styles.row, { alignItems: 'stretch' }]}>
          {dates.map((item, index) => {
            const chosen = date === item;
            const forecast = daily.find(value => value.date === item);
            const color = chosen ? COLORS.background : COLORS.ink;
            return <Pressable key={item} accessibilityRole="button" accessibilityState={{ selected: chosen }}
              onPress={() => setDate(item)} style={[local.dateCard, chosen && local.checkedDate]}>
              <Txt kind="strong" size={12} color={chosen ? COLORS.faint : COLORS.navy}>{index ? weekDay(item) : 'Besok'}</Txt>
              <Txt kind="subheading" size={16} color={color}>{shortDate(item)}</Txt>
              {forecast ? <View style={[styles.row, { justifyContent: 'center', gap: 3 }]}>
                <Icon name={weatherIcon(forecast.condition)} size={12} color={color} />
                <Txt kind="mono" size={10} color={color}>{forecast.temp_max_c == null ? '—' : Math.round(forecast.temp_max_c) + '°C'}</Txt>
              </View> : null}
            </Pressable>;
          })}
        </View>
        <Pressable onPress={() => openPicker('date')} accessibilityRole="button"
          style={[styles.between, local.picker, { minHeight: 42 }]}>
          <View style={[styles.row, { flex: 1 }]}><Icon name="date" /><Txt kind="strong" size={14}>Atau pilih tanggal lain</Txt></View>
          <Txt kind="mono" size={11}>{localDate(date).toLocaleDateString('id-ID')}</Txt>
        </Pressable>
      </View>
      <View style={{ gap: 8 }}>
        <View style={styles.between}>
          <Txt kind="strong" size={16}>Jam Berangkat</Txt>
          {place.opening_hours ? <Txt kind="strong" size={11} numberOfLines={2} style={{ flexShrink: 1 }}>Buka {place.opening_hours}</Txt> : null}
        </View>
        <View style={local.timeGrid}>
          {timings.map(item => <Chip key={item} active={time === item} onPress={() => setTime(item)}
            style={{ alignItems: 'center', flexBasis: '48%', flexGrow: 1, minHeight: 34 }}>
            {item} WIB{item === preferredTime ? ' Optimal' : ''}</Chip>)}
        </View>
        <View style={styles.row}>
          <Pressable onPress={() => openPicker('time')} accessibilityRole="button"
            accessibilityLabel={'Jam Berangkat ' + clockField(time)} style={[styles.between, local.picker, { flex: 1 }]}>
            <View style={[styles.row, { gap: 4 }]}><Icon name="hours" /><Txt kind="strong" size={12}>Jam</Txt></View>
            <Txt kind="mono" size={11}>{clockField(time)}</Txt>
          </Pressable>
          <Button variant="secondary" compact title="Cek Jam Berangkat" icon="checkDeparture" iconSize={16}
            style={{ flex: 1, minHeight: 36 }} onPress={() => setEstimateAttempt(value => value + 1)} />
        </View>
        {estimateAttempt > 0 ? <DepartureEstimate date={date} origin={coordinates} destination={destination}
          attempt={estimateAttempt} targetTime={targetTime} onPickTarget={() => openPicker('target')} onApply={value => {
            setTime(value);
            setEstimatedTime({ date, time: value });
          }} /> : null}
        {picker ? <DateTimePicker {...picker} /> : null}
      </View>
      {day ? <Gradient colors={['#D6E5E8', '#B9CED6']} style={[styles.panel, { minHeight: 82, padding: 12, gap: 5 }]}>
        <View style={styles.between}>
          <Txt size={11} kind="mono">{shortDate(date)}{time ? ' · ' + time + ' WIB' : ''}</Txt>
          <Txt kind="strong" size={11}>{[Number.isFinite(day.temp_max_c) ? Math.round(day.temp_max_c) + '°C' : null, day.condition].filter(Boolean).join(' · ')}</Txt>
        </View>
        {day.precipitation_probability_max != null ? <Txt size={12}>Peluang hujan harian hingga {day.precipitation_probability_max}%.</Txt> : null}
      </Gradient> : null}
      <Input label="Catatan Kunjungan" placeholder="Tambahkan catatan" value={note} onChangeText={setNote} multiline maxLength={500} />
      {plan ? <View style={{ gap: 8 }}>
        <Txt kind="strong">Status Rencana</Txt>
        <View style={[styles.row, { flexWrap: 'wrap' }]}>
          {[['planned', 'Direncanakan'], ['done', 'Selesai'], ['cancelled', 'Dibatalkan']].map(([key, label]) =>
            <Chip small key={key} active={status === key} onPress={() => setStatus(key)}>{label}</Chip>)}
        </View>
      </View> : null}
      {error ? <Txt color={COLORS.danger} accessibilityLiveRegion="polite">{error}</Txt> : null}
      <View style={{ gap: 8 }}>
        <Button title="Simpan Rencana Kunjungan" icon="calendarLight" busy={busy} onPress={submit} />
        <Button title="Batal" variant="secondary" disabled={busy} onPress={navigation.goBack} style={{ minHeight: 38 }} />
      </View>
      <Attribution />
    </Sheet>
  </ScrollView>;
}

const local = StyleSheet.create({
  dateCard: { flex: 1, minHeight: 80, borderRadius: 16, borderWidth: 1, borderColor: '#BFC8C9',
    backgroundColor: COLORS.chip, alignItems: 'center', justifyContent: 'center', gap: 4 },
  checkedDate: { backgroundColor: COLORS.ink, borderColor: COLORS.ink },
  picker: { minHeight: 36, paddingHorizontal: 12, borderRadius: 24, borderWidth: 1,
    borderColor: '#BFC8C9', backgroundColor: COLORS.chip },
  timeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});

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
  const [estimateOpen, setEstimateOpen] = useState(false);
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

  function toggleEstimate() {
    if (!estimateOpen) setEstimateAttempt(value => value + 1);
    setEstimateOpen(!estimateOpen);
  }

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
      <View style={[styles.panel, local.corners, styles.row, local.destination]}>
        <Photo sources={destinationPhotos(place).map(photo => photo.source)}
          shade="thumbnail" style={local.destinationPhoto}>
          <Tag kind="mono" size={12} style={local.photoScore}>{Number.isFinite(place.score) ? Math.round(place.score * 100) + '% cocok' : null}</Tag>
        </Photo>
        <View style={local.destinationInfo}>
          <Tag soft icon={place.category === 'alam' ? 'leaf-outline' : 'business-outline'} size={12} style={local.photoScore}>{placeSetting(place)}</Tag>
          <Txt kind="subheading" size={16}>{place.name}</Txt>
          <Txt size={12} color="#334959">{[categories[place.category]?.[0], place.address, distance(place.distance_m)].filter(Boolean).join(' · ')}</Txt>
        </View>
      </View>
      <View style={{ gap: 8 }}>
        <View style={styles.between}><Txt kind="subheading" size={16}>Pilih Tanggal</Txt><Txt kind="strong" size={12} color="#334959">Prakiraan 3 Hari</Txt></View>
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
        <Pressable onPress={() => openPicker('date')} accessibilityRole="button" style={[styles.between, local.picker]}>
          <View style={[styles.row, local.pickerLabel]}><Icon name="date" /><Txt kind="strong" size={14} color="#334959">Atau pilih tanggal lain</Txt></View>
          <Txt kind="mono" size={12}>{localDate(date).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' })}</Txt>
        </Pressable>
      </View>
      <View style={{ gap: 8 }}>
        <View style={styles.between}>
          <Txt kind="subheading" size={16}>Jam Berangkat</Txt>
          {place.opening_hours ? <Txt kind="strong" size={12} color={COLORS.blue} numberOfLines={2} style={{ flexShrink: 1 }}>Buka {place.opening_hours}</Txt> : null}
        </View>
        <View style={local.timeGrid}>
          {timings.map(item => {
            const selected = time === item;
            return <Pressable key={item} accessibilityRole="button" accessibilityState={{ selected }}
              onPress={() => setTime(item)} style={[styles.chip, local.timeOption, selected && styles.active]}>
              <Txt kind="mono" size={12} color={selected ? COLORS.chip : COLORS.ink}>{item} WIB</Txt>
              {item === preferredTime ? <Txt kind="strong" size={12} color={selected ? COLORS.faint : COLORS.blue}>Optimal</Txt> : null}
            </Pressable>;
          })}
        </View>
        <Pressable onPress={() => openPicker('time')} accessibilityRole="button"
          accessibilityLabel={'Jam Berangkat ' + clockField(time)} style={[styles.between, local.picker]}>
          <View style={[styles.row, local.pickerLabel]}><Icon name="manualTime" /><Txt kind="strong" size={14} color="#334959">Atau atur jam sendiri</Txt></View>
          <Txt kind="mono" size={12}>{clockField(time)}</Txt>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: estimateOpen }}
          accessibilityLabel="Cek Jam Berangkat" onPress={toggleEstimate} style={[styles.between, local.estimateTrigger]}>
          <View style={[styles.row, local.pickerLabel]}>
            <Icon name="checkDeparture" />
            <Txt kind="strong" color={COLORS.chip} style={{ flexShrink: 1 }}>Cek Jam Berangkat</Txt>
          </View>
          <View style={styles.row}>
            <Txt kind="strong" color={COLORS.chip} size={12}>Hitung rute</Txt>
            <Icon name="estimateChevron" style={{ width: 16, height: 16, transform: [{ rotate: estimateOpen ? '0deg' : '180deg' }] }} />
          </View>
        </Pressable>
        {estimateAttempt > 0 ? <View style={estimateOpen ? local.estimatePanel : { display: 'none' }}>
          <DepartureEstimate date={date} origin={coordinates} destination={destination} open={estimateOpen}
            attempt={estimateAttempt} targetTime={targetTime} onPickTarget={() => openPicker('target')} onApply={value => {
              setTime(value);
              setEstimatedTime({ date, time: value });
            }} />
        </View> : null}
        {picker ? <DateTimePicker {...picker} /> : null}
      </View>
      {day ? <Gradient colors={[COLORS.chip, '#C0D1D7', '#B4C9D0']} style={[styles.panel, local.corners, local.forecast]}>
        <View style={styles.between}>
          <Txt size={12} kind="mono" color={COLORS.blue} style={{ flexShrink: 1 }}>{date === dates[0] ? 'Besok, ' : ''}{shortDate(date)}{time ? ' · ' + time + ' WIB' : ''}</Txt>
          <Txt kind="strong" size={12} style={{ flexShrink: 1, textAlign: 'right' }}>{[Number.isFinite(day.temp_max_c) ? Math.round(day.temp_max_c) + '°C' : null, day.condition].filter(Boolean).join(' · ')}</Txt>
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
        <Button title="Simpan Rencana Kunjungan" icon="savePlan" busy={busy} onPress={submit} />
        <Button title="Batal" variant="secondary" disabled={busy} onPress={navigation.goBack} style={{ minHeight: 38 }} />
      </View>
      <Attribution />
    </Sheet>
  </ScrollView>;
}

const local = StyleSheet.create({
  corners: { borderTopLeftRadius: 24, borderTopRightRadius: 12, borderBottomLeftRadius: 12, borderBottomRightRadius: 24 },
  destination: { gap: 0, minHeight: 92 },
  destinationPhoto: { width: 96, alignSelf: 'stretch', padding: 4, justifyContent: 'flex-end' },
  destinationInfo: { flex: 1, padding: 12, gap: 3 },
  photoScore: { paddingVertical: 2, paddingHorizontal: 8 },
  dateCard: { flex: 1, minHeight: 80, borderRadius: 16, borderWidth: 1, borderColor: '#BFC8C9',
    backgroundColor: COLORS.chip, alignItems: 'center', justifyContent: 'center', gap: 4 },
  checkedDate: { backgroundColor: COLORS.ink, borderColor: COLORS.ink },
  picker: { minHeight: 38, paddingVertical: 6, paddingLeft: 12, paddingRight: 38, borderRadius: 16,
    borderWidth: 1, borderColor: '#BFC8C9', backgroundColor: COLORS.panel },
  pickerLabel: { flex: 1, gap: 4 },
  timeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  timeOption: { minHeight: 34, flexBasis: '47%', flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 5 },
  estimateTrigger: { minHeight: 38, borderRadius: 24, paddingHorizontal: 16, paddingVertical: 6, backgroundColor: COLORS.blue },
  estimatePanel: { paddingTop: 4 },
  forecast: { minHeight: 82, padding: 12, gap: 4, borderColor: '#63899A66' },
});

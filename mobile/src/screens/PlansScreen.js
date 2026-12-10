import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Attribution, Button, Chips, Header, Icon, IconButton, Notice, Sheet, Tag, Txt, report, styles } from '../components/Ui';
import { placeSetting } from '../components/Destinations';
import { useAuth } from '../context/AuthContext';
import { useTravel } from '../context/TravelContext';
import useResource from '../hooks/useResource';
import { COLORS } from '../theme/colors';
import { categories, daysFromToday, distance, shortDate, weekDay } from '../utils/format';
import { metersBetween, validPoint } from '../utils/mobility';

const tabs = [['all', 'Semua'], ['today', 'Hari Ini'], ['week', 'Minggu Ini']];
const statuses = { planned: 'Direncanakan', done: 'Selesai', cancelled: 'Dibatalkan' };

export default function PlansScreen({ navigation }) {
  const { useApi } = useAuth();
  const { coordinates, saved, planRevision, refreshPlans } = useTravel();
  const [filter, setFilter] = useState('all');
  const [pending, setPending] = useState(null);
  const load = useCallback(signal => useApi('/plans/outlook', { signal }), [useApi]);
  const loadAll = useCallback(signal => useApi('/plans', { signal }), [useApi]);
  const plans = useResource(loadAll);
  const outlook = useResource(load);
  const refresh = useCallback(() => {
    plans.refresh();
    outlook.refresh();
  }, [plans.refresh, outlook.refresh]);

  // Refresh both horizon data and historical visits after a successful edit.
  const seenRevision = useRef(planRevision);
  useEffect(() => {
    if (seenRevision.current !== planRevision) {
      seenRevision.current = planRevision;
      refresh();
    }
  }, [planRevision, refresh]);

  const today = daysFromToday(0);
  const tomorrow = daysFromToday(1);
  const weekEnd = daysFromToday((7 - new Date().getDay()) % 7);
  const forecasts = new Map((outlook.data?.plans || []).map(plan => [plan.id, plan]));
  const savedPlaces = saved.data?.saved || [];
  const savedById = new Map(savedPlaces.map(place => [place.place_id, place]));
  const items = (plans.data?.plans || [])
    .filter(plan => filter === 'all' || (filter === 'today' ? plan.planned_date === today
      : plan.planned_date >= today && plan.planned_date <= weekEnd))
    .sort((a, b) => a.planned_date.localeCompare(b.planned_date) || (a.planned_time || '').localeCompare(b.planned_time || ''));

  async function change(id, method, body) {
    setPending(id);
    try {
      await useApi('/plans/' + id, { method, body });
      refreshPlans();
    } catch (error) {
      report(error);
    } finally {
      setPending(null);
    }
  }

  return <ScrollView style={styles.page} contentContainerStyle={{ flexGrow: 1 }}
    refreshControl={<RefreshControl refreshing={plans.loading && Boolean(plans.data)} onRefresh={() => { refresh(); saved.refresh(); }} />}>
    <Header variant="plans" title="Rencana Kunjungan" subtitle={'Jadwal perjalananmu, dipantau\notomatis lewat prakiraan cuaca.'} />
    <Sheet style={local.sheet}>
      <Chips items={tabs} value={filter} onChange={setFilter} />
      <View style={local.visits}>
        <View style={styles.between}>
          <Txt kind="subheading" size={22} style={{ flexShrink: 1 }}>Jadwal Mendatang</Txt>
          <Txt color="#334959" kind="strong" size={12}>Prakiraan 3 Hari</Txt>
        </View>
        <Notice loading={!plans.data && plans.loading} message={plans.error} retry={plans.refresh} />
        {outlook.error ? <Notice message="Prakiraan untuk rencana belum tersedia." retry={outlook.refresh} /> : null}
        {!plans.loading && !plans.error && !items.length ? <Txt>Belum ada rencana untuk pilihan ini.</Txt> : null}
        {items.map((plan, index) => {
          const name = plan.place_name || 'Destinasi ' + plan.place_id;
          const place = { ...savedById.get(plan.place_id), id: plan.place_id, name, lat: plan.lat, lng: plan.lng };
          const alert = forecasts.get(plan.id)?.alert;
          const dayLabel = plan.planned_date === today ? 'Hari ini' : plan.planned_date === tomorrow ? 'Besok' : weekDay(plan.planned_date);
          const category = categories[place.category]?.[1];
          const setting = placeSetting(place)?.split(' · ')[0];
          return <View key={plan.id} style={[styles.panel, local.visitCard, index % 2 === 1 && local.alternate]}>
            <View style={local.visitHeader}>
              <View style={local.thumbnail} />
              <View style={local.visitSummary}>
                <Txt kind="mono" size={12} color={COLORS.blue}>{dayLabel}, {shortDate(plan.planned_date)}{plan.planned_time ? ' ·' : ''}</Txt>
                {plan.planned_time ? <Txt kind="mono" size={12} color={COLORS.blue}>{plan.planned_time.slice(0, 5)} WIB</Txt> : null}
                <Txt kind="subheading" size={16}>{name}</Txt>
                {category ? <Txt size={12} color="#334959">{[category, setting].filter(Boolean).join(' · ')}</Txt> : null}
              </View>
              <Tag size={12} style={local.status}>{statuses[plan.status] || plan.status}</Tag>
            </View>
            {alert?.message ? <View style={[local.alert, { backgroundColor: alert.level === 'warn' ? '#FFDCBC' : COLORS.chip }]}>
              <Icon name="warning" />
              <Txt color={alert.level === 'warn' ? '#2C1700' : '#334959'} size={12} style={local.alertCopy}>{alert.message}</Txt>
            </View> : null}
            {plan.note ? <Txt size={12} color="#334959" style={{ lineHeight: 18 }}>Catatan: {plan.note}</Txt> : null}
            <View style={[styles.between, local.visitActions]}>
              <Button compact variant="secondary" icon="reschedule" title="Geser Tanggal" disabled={pending !== null}
                style={local.reschedule}
                onPress={() => navigation.navigate('PlanForm', { place, plan })} />
              <View style={styles.row}>
                {plan.status === 'planned' ? <Button compact variant="ocean" style={local.action} icon="done" title="Selesai" disabled={pending !== null}
                  onPress={() => change(plan.id, 'PATCH', { status: 'done' })} /> : null}
                <IconButton label="Hapus rencana" icon="delete" style={local.remove} disabled={pending !== null} onPress={() =>
                  Alert.alert('Hapus rencana?', name, [
                    { text: 'Batal', style: 'cancel' },
                    { text: 'Hapus', style: 'destructive', onPress: () => change(plan.id, 'DELETE') },
                  ])} />
              </View>
            </View>
          </View>;
        })}
      </View>
      <View style={local.visits}>
        <View style={styles.between}>
          <Txt kind="subheading" size={22} style={{ flexShrink: 1 }}>Tempat Tersimpan</Txt>
          <Txt color="#334959" kind="strong" size={12}>Tanpa tanggal</Txt>
        </View>
        <Notice loading={saved.loading && !saved.data} message={saved.error} retry={saved.refresh} />
        <View style={{ gap: 8 }}>
          {savedPlaces.map(item => {
            const place = { ...item, id: item.place_id, name: item.name || 'Destinasi ' + item.place_id };
            const hasDistance = validPoint(coordinates?.lat, coordinates?.lng) && validPoint(place.lat, place.lng);
            const metadata = [categories[place.category]?.[1], hasDistance ? distance(metersBetween(coordinates, place)) : null]
              .filter(Boolean).join(' · ');
            return <View key={place.id} style={[styles.panel, styles.between, local.savedCard]}>
              <View style={{ flex: 1 }}>
                <Txt kind="subheading" size={16}>{place.name}</Txt>
                {metadata ? <Txt color="#334959" size={12}>{metadata}</Txt> : null}
              </View>
              <Button compact title="Jadwalkan" style={{ minHeight: 32 }} onPress={() => navigation.navigate('PlanForm', { place })} />
            </View>;
          })}
        </View>
      </View>
      <Attribution />
    </Sheet>
  </ScrollView>;
}

const local = StyleSheet.create({
  sheet: { gap: 24 },
  visits: { gap: 12 },
  visitCard: { padding: 16, gap: 12, borderLeftWidth: 4, borderTopLeftRadius: 12, borderTopRightRadius: 24,
    borderBottomLeftRadius: 12, borderBottomRightRadius: 24, borderColor: '#BFC8C9' },
  alternate: { borderTopLeftRadius: 24, borderTopRightRadius: 12 },
  visitHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  visitSummary: { flex: 1, minWidth: 0, gap: 4 },
  thumbnail: { width: 56, height: 56, borderRadius: 12, borderWidth: 1, borderColor: '#BFC8C9' },
  status: { paddingHorizontal: 8, paddingVertical: 4, flexShrink: 1 },
  alert: { flexDirection: 'row', alignItems: 'flex-start', borderRadius: 12, gap: 8, padding: 12 },
  alertCopy: { flex: 1, lineHeight: 18 },
  visitActions: { borderTopWidth: 1, borderColor: '#BFC8C999', paddingTop: 4 },
  action: { minHeight: 26 },
  reschedule: { minHeight: 26, backgroundColor: COLORS.background },
  remove: { width: 32, height: 32, backgroundColor: 'transparent' },
  savedCard: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 30, backgroundColor: COLORS.chip, borderColor: '#63899A66' },
});

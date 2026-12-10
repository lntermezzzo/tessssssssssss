import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, RefreshControl, ScrollView, View } from 'react-native';
import { Attribution, Button, Chips, Header, Icon, IconButton, Notice, Sheet, Tag, Txt, report, styles } from '../components/Ui';
import { useAuth } from '../context/AuthContext';
import { useTravel } from '../context/TravelContext';
import useResource from '../hooks/useResource';
import { COLORS } from '../theme/colors';
import { categories, daysFromToday, shortDate } from '../utils/format';

const tabs = [['all', 'Semua'], ['today', 'Hari Ini'], ['week', 'Minggu Ini']];
const statuses = { planned: 'Direncanakan', done: 'Selesai', cancelled: 'Dibatalkan' };

export default function PlansScreen({ navigation }) {
  const { useApi } = useAuth();
  const { saved, planRevision, refreshPlans } = useTravel();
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
  const weekEnd = daysFromToday((7 - new Date().getDay()) % 7);
  const forecasts = new Map((outlook.data?.plans || []).map(plan => [plan.id, plan]));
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
    <Sheet>
      <Chips items={tabs} value={filter} onChange={setFilter} />
      <View style={styles.between}>
        <Txt kind="subheading" size={22}>Jadwal Kunjungan</Txt>
        <Txt kind="strong" size={11}>Prakiraan 3 Hari</Txt>
      </View>
      <Notice loading={!plans.data && plans.loading} message={plans.error} retry={plans.refresh} />
      {outlook.error ? <Notice message="Prakiraan untuk rencana belum tersedia." retry={outlook.refresh} /> : null}
      {!plans.loading && !plans.error && !items.length ? <Txt>Belum ada rencana untuk pilihan ini.</Txt> : null}
      {items.map(plan => {
        const name = plan.place_name || 'Destinasi ' + plan.place_id;
        const place = { id: plan.place_id, name, lat: plan.lat, lng: plan.lng };
        const alert = forecasts.get(plan.id)?.alert;
        return <View key={plan.id} style={[styles.panel, { padding: 14, gap: 10, borderLeftWidth: 4 }]}>
          <View style={[styles.row, { alignItems: 'flex-start', gap: 10 }]}>
            <View style={{ width: 56, height: 56, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border }} />
            <View style={{ flex: 1, gap: 5 }}>
              <Txt kind="mono" size={11} color={COLORS.blue}>{shortDate(plan.planned_date)}{plan.planned_time ? ' · ' + plan.planned_time : ''}</Txt>
              <Txt kind="strong" size={15}>{name}</Txt>
            </View>
            <Tag>{statuses[plan.status] || plan.status}</Tag>
          </View>
          {alert?.message ? <View style={[styles.row, { backgroundColor: alert.level === 'warn' ? COLORS.warning : COLORS.chip, borderRadius: 9, padding: 10, alignItems: 'flex-start' }]}>
            <Icon name="warning" />
            <Txt size={12} style={{ flex: 1 }}>{alert.message}</Txt>
          </View> : null}
          {plan.note ? <Txt size={12} color={COLORS.muted}>Catatan: {plan.note}</Txt> : null}
          <View style={[styles.between, { borderTopWidth: 1, borderColor: COLORS.border, paddingTop: 10 }]}>
            <Button compact variant="secondary" icon="reschedule" title="Geser Tanggal" disabled={pending !== null}
              onPress={() => navigation.navigate('PlanForm', { place, plan })} />
            <View style={styles.row}>
              {plan.status === 'planned' ? <Button compact icon="done" title="Selesai" disabled={pending !== null}
                onPress={() => change(plan.id, 'PATCH', { status: 'done' })} /> : null}
              <IconButton label="Hapus rencana" icon="delete" disabled={pending !== null} onPress={() =>
                Alert.alert('Hapus rencana?', name, [
                  { text: 'Batal', style: 'cancel' },
                  { text: 'Hapus', style: 'destructive', onPress: () => change(plan.id, 'DELETE') },
                ])} />
            </View>
          </View>
        </View>;
      })}
      <View style={styles.between}><Txt kind="subheading" size={21}>Tempat Tersimpan</Txt><Txt size={11}>Tanpa tanggal</Txt></View>
      <Notice loading={saved.loading && !saved.data} message={saved.error} retry={saved.refresh} />
      {(saved.data?.saved || []).map(item => {
        const place = { ...item, id: item.place_id, name: item.name || 'Destinasi ' + item.place_id };
        return <View key={place.id} style={[styles.panel, styles.between, { padding: 10, borderRadius: 24 }]}>
          <View style={{ flex: 1 }}><Txt kind="strong">{place.name}</Txt><Txt size={11}>{categories[place.category]?.[1]}</Txt></View>
          <Button compact title="Jadwalkan" onPress={() => navigation.navigate('PlanForm', { place })} />
        </View>;
      })}
      <Attribution />
    </Sheet>
  </ScrollView>;
}

import { useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { Attribution, Button, Chip, Gradient, Header, Sheet, Tag, Txt, report, styles } from '../components/Ui';
import LocationPicker from '../components/LocationPicker';
import { useAuth } from '../context/AuthContext';
import { COLORS } from '../theme/colors';
import { categories, travelerName } from '../utils/format';

const levels = [['Jarang', 0.15], ['Sesekali', 0.45], ['Suka', 0.75], ['Favorit', 1]];
const nearest = value => levels.reduce((best, [, rank]) => Math.abs(rank - value) < Math.abs(best - value) ? rank : best, 0.15);

export default function ProfileScreen({ navigation }) {
  const { session: { user }, useApi, updateUser, logout } = useAuth();
  const [preferences, setPreferences] = useState(user.preferences || {});
  const [radius, setRadius] = useState(user.max_radius_m || 5000);
  const [busy, setBusy] = useState(false);
  const [picker, setPicker] = useState(false);
  const [message, setMessage] = useState(null);
  const name = user.name || user.email;

  async function save() {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await useApi('/survey/preferences', {
        method: 'PATCH',
        body: {
          preferences: Object.fromEntries(Object.keys(categories).map(key => [key, preferences[key] ?? 0.5])),
          max_radius_m: radius,
        },
      });
      await updateUser();
      setMessage('Preferensi tersimpan.');
    } catch (error) {
      report(error);
    } finally {
      setBusy(false);
    }
  }

  return <ScrollView style={styles.page} contentContainerStyle={{ flexGrow: 1 }}>
    <Header variant="profile" title={'Profil &\nPreferensi'} subtitle="Atur minat wisata dan jangkauan eksplorasimu."
      right={<Tag soft style={{ position: 'absolute', right: 0, top: 4 }}>{travelerName(user.traveler_type)}</Tag>} />
    <Sheet>
      <Gradient colors={['#D4E4E8', '#B0C6CE']} style={[styles.panel, styles.row, { padding: 16, borderColor: COLORS.faint, gap: 12 }]}>
        <Gradient style={{ width: 56, height: 56, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }}>
          <Txt kind="subheading" size={21} color={COLORS.background}>{name.split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()}</Txt>
        </Gradient>
        <View style={{ flex: 1 }}><Txt kind="subheading" size={21}>{name}</Txt><Txt size={12} color={COLORS.navy}>{user.email}</Txt></View>
      </Gradient>
      <View style={[styles.panel, { padding: 16, gap: 12 }]}>
        <View style={{ gap: 4 }}>
          <Txt kind="strong" size={16}>Minat Kategori Wisata</Txt>
          <Txt size={12} color={COLORS.navy}>Pilih tingkat ketertarikanmu. Kategori teratas membentuk tipe travelermu.</Txt>
        </View>
        {Object.entries(categories).map(([key, [, label]]) => <View key={key} style={{ gap: 4 }}>
          <Txt kind="strong">{label}</Txt>
          <View style={[styles.row, { gap: 5 }]}>
            {levels.map(([title, weight]) => <Chip key={title} small style={{ flex: 1, paddingHorizontal: 2 }}
              active={nearest(preferences[key] ?? 0.5) === weight}
              onPress={() => { setPreferences(value => ({ ...value, [key]: weight })); setMessage(null); }}>{title}</Chip>)}
          </View>
        </View>)}
      </View>
      <View style={[styles.panel, { padding: 16, gap: 10 }]}>
        <Txt kind="strong" size={16}>Radius Pencarian</Txt>
        <View style={[styles.row, { gap: 6 }]}>
          {[2000, 5000, 10000, 20000].map(value => <Chip key={value} style={{ flex: 1, alignItems: 'center', paddingHorizontal: 2 }}
            active={radius === value} onPress={() => { setRadius(value); setMessage(null); }}>{value / 1000} km</Chip>)}
        </View>
      </View>
      <View style={{ gap: 8 }}>
        <Button title="Simpan Preferensi" icon="savePrefs" onPress={save} busy={busy} />
        {message ? <Txt accessibilityLiveRegion="polite" color={COLORS.blue}>{message}</Txt> : null}
        <Button title="Cari Ulang Lokasi" icon="find" variant="secondary" onPress={() => setPicker(true)} />
        <Button title="Keluar Akun" icon="logout" variant="danger" onPress={() => Alert.alert('Keluar akun?', 'Kamu bisa masuk kembali kapan saja.', [
          { text: 'Batal', style: 'cancel' },
          { text: 'Keluar', style: 'destructive', onPress: () => logout().catch(report) },
        ])} />
      </View>
      <Attribution />
      {picker ? <LocationPicker onClose={() => { setPicker(false); navigation.navigate('Jelajah'); }} /> : null}
    </Sheet>
  </ScrollView>;
}

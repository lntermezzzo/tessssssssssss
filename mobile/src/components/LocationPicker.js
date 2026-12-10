import { useState } from 'react';
import { Keyboard, Modal, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Input, Notice, Txt, styles } from './Ui';
import { useTravel } from '../context/TravelContext';
import { request } from '../services/ApiService';

export default function LocationPicker({ onClose }) {
  const { locate, chooseCity, locationBusy, locationError } = useTravel();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [error, setError] = useState(null);
  const [searching, setSearching] = useState(false);

  async function search() {
    if (searching) return;
    if (query.trim().length < 3) return setError('Masukkan minimal 3 huruf nama kota.');
    Keyboard.dismiss();
    setSearching(true);
    setError(null);
    try {
      const data = await request('/context/search', { query: { q: query.trim() } });
      setResults(data.results.filter(city => Number.isFinite(city.lat) && Number.isFinite(city.lng)));
    } catch (error) {
      setError(error.message);
    } finally {
      setSearching(false);
    }
  }

  return <Modal visible animationType="slide" onRequestClose={onClose}>
    <SafeAreaView style={styles.page}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 24, gap: 12 }}>
        <Txt kind="heading" size={28}>Pilih Lokasi</Txt>
        {locationError ? <Txt>{locationError}</Txt> : null}
        <Button title="Gunakan lokasi saat ini" icon="find" variant="secondary" busy={locationBusy}
          onPress={async () => { if (await locate()) onClose(); }} />
        <Input label="Cari nama kota" placeholder="Contoh: Bandung" value={query} onChangeText={setQuery} onSubmitEditing={search} returnKeyType="search" />
        <Button title="Cari Kota" busy={searching} onPress={search} />
        <Notice message={error || (results?.length === 0 ? 'Kota tidak ditemukan.' : null)} />
        {results?.map((city, index) => <Button key={city.lat + ':' + city.lng + ':' + index} variant="secondary"
          title={city.display_name || city.label || city.city} onPress={() => { chooseCity(city); onClose(); }} />)}
        <View style={{ marginTop: 8 }}><Button title="Kembali" variant="secondary" onPress={onClose} /></View>
      </ScrollView>
    </SafeAreaView>
  </Modal>;
}

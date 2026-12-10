import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { Attribution, Chips, Header, Notice, Sheet, styles } from '../components/Ui';
import { PlaceCard } from '../components/Destinations';
import { useTravel } from '../context/TravelContext';
import { categories } from '../utils/format';

export default function SavedScreen({ navigation }) {
  const { saved, isSaved } = useTravel();
  const [filter, setFilter] = useState('all');
  const items = [['all', 'Semua'], ...['budaya', 'kuliner', 'alam', 'hiburan', 'belanja'].map(key => [key, categories[key][0]])];
  const places = (saved.data?.saved || [])
    .filter(item => isSaved(item.place_id, true) && (filter === 'all' || item.category === filter))
    .map(item => ({ ...item, id: item.place_id, name: item.name || 'Destinasi ' + item.place_id, saved: true }));

  return <ScrollView style={styles.page} contentContainerStyle={{ flexGrow: 1 }}
    refreshControl={<RefreshControl refreshing={saved.loading && Boolean(saved.data)} onRefresh={saved.refresh} />}>
    <Header variant="saved" title="Tempat Tersimpan" subtitle="Koleksi destinasi pilihanmu, siap dijadwalkan kapan saja." />
    <Sheet>
      <Chips items={items} value={filter} onChange={setFilter} />
      <Notice loading={saved.loading && !saved.data} message={saved.error} retry={saved.refresh} />
      {!saved.loading && !saved.error && !places.length ? <Notice message="Belum ada tempat tersimpan untuk pilihan ini." /> : null}
      <View style={{ gap: 14 }}>
        {places.map((place, index) => <PlaceCard key={place.id} place={place} featured={index === 0} savedList
          onOpen={() => navigation.navigate('Detail', { place, fromTab: 'Tersimpan' })}
          onPlan={() => navigation.navigate('PlanForm', { place })} />)}
      </View>
      <Attribution />
    </Sheet>
  </ScrollView>;
}

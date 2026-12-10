import { View } from 'react-native';
import { Gradient, Icon, Txt, styles } from './Ui';
import { COLORS } from '../theme/colors';
import { clock, weatherIcon } from '../utils/format';

const glyphs = {
  'rainy-outline': 'rain',
  'partly-sunny-outline': 'mixed',
  'sunny-outline': 'sun',
  'cloud-outline': 'cloud',
};

export function WeatherCard({ weather, advisory, best, radius }) {
  const hourly = weather?.hourly_next_6h || [];
  const time = clock(best?.time);
  return <Gradient colors={['#D2E1E4', '#B8CDD3', '#C9DCE0']}
    style={[styles.panel, { borderColor: COLORS.faint, gap: 12, padding: 14 }]}>
    <View style={[styles.between, { alignItems: 'flex-start' }]}>
      <View style={{ flex: 1, gap: 4 }}>
        <View style={styles.row}>
          <Icon name={weatherIcon(weather?.condition) === 'partly-sunny-outline' ? 'partly' : glyphs[weatherIcon(weather?.condition)]} size={14} />
          <Txt kind="strong" size={12} style={{ flex: 1 }}>
            {weather?.condition || 'Cuaca belum tersedia'}{weather?.humidity_pct != null ? ' · Kelembapan ' + weather.humidity_pct + '%' : ''}
          </Txt>
        </View>
        <Txt kind="heading" size={32}>{weather?.temperature_c != null ? Math.round(weather.temperature_c) + '°C' : '—'}</Txt>
      </View>
      <View style={{ width: 95, borderRadius: 8, padding: 9, backgroundColor: '#EDF8FA', alignItems: 'flex-end' }}>
        <Txt kind="strong" size={12} style={{ textAlign: 'right' }}>{'Radius\nAktif'}</Txt>
        <Txt kind="mono" size={11}>{(radius / 1000).toFixed(1)} km</Txt>
      </View>
    </View>
    {advisory?.message ? <Txt color={COLORS.navy}>{advisory.message}</Txt> : null}
    {hourly.length ? <View style={{ backgroundColor: '#EDF8FA', borderRadius: 14, padding: 8, gap: 6 }}>
      <View style={styles.between}>
        <Txt kind="strong" size={11}>Jendela 6 Jam ke Depan</Txt>
        {time ? <Txt kind="mono" size={10} color={COLORS.navy}>{time} Optimal</Txt> : null}
      </View>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {hourly.slice(0, 6).map((item, index) => {
          const selected = clock(item.time) === time;
          return <View key={item.time || index} style={{ flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center',
            gap: 3, backgroundColor: selected ? COLORS.navy : '#DAE8EB', borderColor: COLORS.faint, borderWidth: 1, borderRadius: 10 }}>
            <Txt kind="mono" size={10} color={selected ? COLORS.background : COLORS.navy}>{clock(item.time)?.slice(0, 2)}</Txt>
            <Icon name={selected ? weatherIcon(item.condition) : glyphs[weatherIcon(item.condition)]} size={14}
              color={selected ? COLORS.background : COLORS.navy} />
            <Txt kind="mono" size={10} color={selected ? COLORS.background : COLORS.navy}>
              {item.temperature_c != null ? Math.round(item.temperature_c) + '°' : '—'}
            </Txt>
          </View>;
        })}
      </View>
    </View> : null}
  </Gradient>;
}

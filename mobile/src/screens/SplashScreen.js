import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Button, Gradient, Icon, Txt, styles } from '../components/Ui';
import { artwork } from '../theme/artwork';
import { COLORS } from '../theme/colors';

export default function SplashScreen({ error, retry }) {
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(opacity, { toValue: 1, duration: 440, useNativeDriver: true }).start();
  }, [opacity]);
  return <Gradient style={{ flex: 1 }}>
    <Image source={artwork.splash} style={StyleSheet.absoluteFill} contentFit="fill" />
    <View style={{ flex: 1, padding: 24, paddingTop: 32, justifyContent: 'space-between' }}>
      <View style={styles.between}>
        <Txt kind="mono" color={COLORS.faint} size={12} style={{ letterSpacing: 1 }}>TOURISM & CULTURE</Txt>
        <Txt kind="mono" color={COLORS.faint} size={12}>v2.0</Txt>
      </View>
      <Animated.View style={{ opacity, gap: 10 }}>
        <Gradient colors={[COLORS.faint, COLORS.blue, COLORS.ink]} style={{ width: 64, height: 64, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="compass" size={32} color={COLORS.ink} />
        </Gradient>
        <Txt kind="heading" size={32} color={COLORS.background} style={{ lineHeight: 36 }}>{'DELIGHT\nTRAVEL'}</Txt>
        <Txt color={COLORS.faint}>Temukan destinasi budaya dan alam di sekitarmu, disusun real-time mengikuti cuaca dan langkahmu.</Txt>
      </Animated.View>
      <View style={{ gap: 10 }}>
        <View style={{ height: 4, backgroundColor: COLORS.navy, borderRadius: 4 }}>
          <Gradient colors={[COLORS.blue, COLORS.background]} style={{ width: '67%', height: 4, borderRadius: 4 }} />
        </View>
        {error ? <View style={{ gap: 8 }}><Txt color={COLORS.background}>{error}</Txt><Button title="Coba lagi" onPress={retry} variant="secondary" /></View>
          : <View style={styles.between}>
            <Txt size={12} color={COLORS.faint}>Memulihkan sesi lokal...</Txt>
            <Txt kind="mono" size={12} color={COLORS.background}>OSM · Open-Meteo</Txt>
          </View>}
      </View>
    </View>
  </Gradient>;
}

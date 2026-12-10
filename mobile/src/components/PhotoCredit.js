import { Linking, View } from 'react-native';
import { Image } from 'expo-image';
import { Txt, report, styles } from './Ui';
import { COLORS } from '../theme/colors';

const open = url => Linking.openURL(url).catch(report);
const linkStyle = { textDecorationLine: 'underline' };

export default function PhotoCredit({ photo }) {
  if (!photo.url) return null;
  if (photo.google) return <View style={{ gap: 4, paddingVertical: 4 }}>
    <Txt size={12} accessibilityRole="link" accessibilityLabel="Lihat foto sumber di Google Maps"
      color="#1F1F1F" style={[linkStyle, { fontFamily: undefined }]} onPress={() => open(photo.url)}>Google Maps</Txt>
    {photo.authors?.map((author, index) => <View key={index} style={styles.row}>
      {author.avatar ? <Image source={{ uri: author.avatar }} cachePolicy="none"
        style={{ width: 20, height: 20, borderRadius: 10 }} /> : null}
      <Txt size={12} color={COLORS.navy} style={author.url ? [linkStyle, { flexShrink: 1 }] : { flexShrink: 1 }}
        accessibilityRole={author.url ? 'link' : undefined} onPress={author.url ? () => open(author.url) : undefined}>
        {author.name || 'Profil fotografer'}
      </Txt>
    </View>)}
  </View>;

  return <Txt size={10} color={COLORS.muted}>
    <Txt size={10} color={COLORS.blue} accessibilityRole="link" style={linkStyle} onPress={() => open(photo.url)}>
      {photo.author ? photo.label + ' · ' + photo.author : 'Sumber foto: ' + photo.label}
    </Txt>
    {photo.licenseUrl ? <>
      {' · '}
      <Txt size={10} color={COLORS.blue} accessibilityRole="link" style={linkStyle}
        onPress={() => open(photo.licenseUrl)}>{photo.license}</Txt>
    </> : null}
  </Txt>;
}

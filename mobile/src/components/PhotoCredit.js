import { Linking } from 'react-native';
import { Txt, report } from './Ui';
import { COLORS } from '../theme/colors';

export default function PhotoCredit({ photo }) {
  if (!photo.url) return null;
  return <Txt size={10} color={COLORS.muted}>
    <Txt size={10} color={COLORS.blue} accessibilityRole="link" style={{ textDecorationLine: 'underline' }}
      onPress={() => Linking.openURL(photo.url).catch(report)}>
      {photo.author ? photo.label + ' · ' + photo.author : 'Sumber foto: ' + photo.label}
    </Txt>
    {photo.licenseUrl ? <>
      {' · '}
      <Txt size={10} color={COLORS.blue} accessibilityRole="link" style={{ textDecorationLine: 'underline' }}
        onPress={() => Linking.openURL(photo.licenseUrl).catch(report)}>{photo.license}</Txt>
    </> : null}
  </Txt>;
}

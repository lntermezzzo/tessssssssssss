import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import { COLORS, darkGradient } from '../theme/colors';
import { artwork } from '../theme/artwork';

const fonts = {
  body: 'InstrumentSans_400Regular',
  strong: 'InstrumentSans_600SemiBold',
  heading: 'WixMadeforDisplay_700Bold',
  subheading: 'WixMadeforDisplay_600SemiBold',
  mono: 'SourceCodePro_500Medium',
};

export function Txt({ kind = 'body', size = 14, color = COLORS.ink, style, ...props }) {
  return <Text {...props} style={[{
    color, fontFamily: fonts[kind], fontSize: size, lineHeight: Math.ceil(size * 1.27), includeFontPadding: false,
  }, style]} />;
}

export function Icon({ name, size = 16, color = COLORS.blue, ...props }) {
  return artwork[name] ? (
    <Image source={artwork[name]} style={{ width: size, height: size }} contentFit="contain" {...props} />
  ) : <Ionicons name={name} size={size} color={color} {...props} />;
}

export function Gradient({ style, children, colors = darkGradient }) {
  return <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={style}>{children}</LinearGradient>;
}

export function Button({ title, icon, iconSize, trailingIcon, onPress, variant = 'primary', disabled, busy, compact, style }) {
  const primary = variant === 'primary';
  const filled = primary || variant === 'ocean';
  const color = filled ? COLORS.background : variant === 'danger' ? COLORS.danger : COLORS.ink;
  const content = busy ? <ActivityIndicator color={color} /> : (
    <View style={styles.buttonRow}>
      {icon ? <Icon name={icon} color={color} size={iconSize || (compact ? 14 : 16)} /> : null}
      <Txt kind="strong" color={color} size={compact ? 12 : 14} style={{ textAlign: 'center' }}>{title}</Txt>
      {trailingIcon ? <Icon name={trailingIcon} color={color} /> : null}
    </View>
  );
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title}
      disabled={disabled || busy} onPress={onPress}
      style={({ pressed }) => [styles.button, compact && styles.compact,
        !filled && styles.secondary, variant === 'ocean' && { backgroundColor: COLORS.blue },
        variant === 'danger' && styles.danger, style,
        (pressed || disabled || busy) && { opacity: 0.65 }]}>
      {primary ? <Gradient style={styles.fillButton}>{content}</Gradient> : content}
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, style, color, disabled }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
    hitSlop={6} onPress={onPress} style={[styles.iconButton, style]}>
    <Icon name={icon} color={color} />
  </Pressable>;
}

export function Input({ label, icon, onIconPress, style, ...props }) {
  return <View style={style}>
    {label ? <Txt kind="strong" style={{ marginBottom: 4 }}>{label}</Txt> : null}
    <View style={styles.inputWrap}>
      <TextInput placeholderTextColor={COLORS.muted} {...props}
        style={[styles.input, props.multiline && { minHeight: 82, textAlignVertical: 'top' }]} />
      {icon ? <Pressable onPress={onIconPress} accessibilityRole="button" accessibilityLabel="Tampilkan atau sembunyikan password" hitSlop={10} style={{ paddingRight: 12 }}>
        <Icon name={icon} />
      </Pressable> : null}
    </View>
  </View>;
}

export function Chip({ children, active, onPress, small, style }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: active }}
      style={[styles.chip, active && styles.active, small && styles.smallChip, style]}>
      <Txt size={small ? 11 : 13} kind="strong" color={active ? COLORS.background : COLORS.ink} numberOfLines={1}>{children}</Txt>
    </Pressable>
  );
}

export function Chips({ items, value, onChange }) {
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }}
    contentContainerStyle={{ gap: 8 }}>
    {items.map(([key, label]) => <Chip key={key} active={value === key} onPress={() => onChange(key)}>{label}</Chip>)}
  </ScrollView>;
}

export function Tag({ children, soft = false, color, style, textColor = COLORS.background, kind = 'strong', size = 11, icon }) {
  if (!children) return null;
  return <View style={[styles.tag, { backgroundColor: color || (soft ? COLORS.blue : COLORS.ink) }, style]}>
    {icon ? <Icon name={icon} size={12} color={textColor} /> : null}
    <Txt kind={kind} size={size} color={textColor} style={{ flexShrink: 1 }}>{children}</Txt>
  </View>;
}

const headerHeights = { login: 174, register: 138, explore: 66, detail: 80, plans: 114, saved: 96, form: 84, profile: 130 };

export function Header({ variant, title, subtitle, onBack, right, children }) {
  const height = headerHeights[variant];
  const auth = variant === 'login' || variant === 'register';
  const compact = Boolean(onBack);
  const planForm = variant === 'form';
  return <Gradient style={{ minHeight: height, paddingHorizontal: auth ? 24 : 16, paddingTop: auth ? 30 : 16, paddingBottom: auth ? 22 : 24 }}>
    <Image source={artwork[variant]} style={{ position: 'absolute', bottom: 0, width: '100%', aspectRatio: 390 / height }} contentFit="contain" />
    {children || <View style={[styles.row, { alignItems: compact ? 'center' : 'flex-start' }]}>
      {onBack ? <IconButton icon="arrow-back" label="Kembali" color={COLORS.background}
        style={planForm ? styles.planBack : { backgroundColor: COLORS.navy, borderColor: COLORS.blue }} onPress={onBack} /> : null}
      <View style={{ flex: 1, gap: planForm ? 0 : 4 }}>
        {compact && subtitle ? <Txt color={COLORS.faint} kind="strong" size={12}>{subtitle}</Txt> : null}
        <Txt color={planForm ? COLORS.chip : COLORS.background} kind={planForm ? 'subheading' : 'heading'}
          size={compact ? (planForm ? 22 : 19) : auth ? 32 : 29}
          style={{ lineHeight: compact ? (planForm ? 28 : 23) : auth ? 36 : 32 }}>{title}</Txt>
        {!compact && subtitle ? <Txt color={COLORS.faint} size={auth ? 14 : 12}>{subtitle}</Txt> : null}
      </View>
      {right}
    </View>}
  </Gradient>;
}

export function Sheet({ children, style }) {
  return <View style={[styles.sheet, style]}>{children}</View>;
}

export function Notice({ message, loading, retry }) {
  if (loading) return <ActivityIndicator style={{ padding: 20 }} color={COLORS.blue} />;
  if (!message) return null;
  return <View style={[styles.panel, { padding: 14, gap: 10 }]} accessibilityLiveRegion="polite">
    <Txt>{message}</Txt>
    {retry ? <Button title="Coba lagi" onPress={retry} variant="secondary" /> : null}
  </View>;
}

export function report(error) {
  Alert.alert('Delight Travel', error.message);
}

export function Attribution() {
  return <Txt color={COLORS.muted} size={10}>Data destinasi dan geocoding © OpenStreetMap contributors · Cuaca © Open-Meteo</Txt>;
}

export const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: COLORS.background },
  sheet: { backgroundColor: COLORS.background, borderTopLeftRadius: 24, borderTopRightRadius: 24, marginTop: -16, flexGrow: 1, gap: 16, padding: 16 },
  panel: { backgroundColor: COLORS.panel, borderColor: COLORS.border, borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  button: { minHeight: 44, borderRadius: 24, overflow: 'hidden', justifyContent: 'center' },
  buttonRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 10 },
  compact: { minHeight: 30 },
  fillButton: { flexGrow: 1, justifyContent: 'center', paddingVertical: 5 },
  secondary: { backgroundColor: COLORS.chip, borderWidth: 1, borderColor: COLORS.border },
  danger: { backgroundColor: 'transparent', borderColor: COLORS.danger },
  iconButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center',
    backgroundColor: COLORS.chip, borderRadius: 22, borderColor: COLORS.border, borderWidth: 1 },
  inputWrap: { flexDirection: 'row', alignItems: 'center', borderRadius: 16, borderColor: COLORS.border,
    borderWidth: 1, backgroundColor: COLORS.panel, minHeight: 46 },
  input: { fontFamily: fonts.body, flex: 1, fontSize: 14, color: COLORS.ink, paddingHorizontal: 16, paddingVertical: 10 },
  chip: { borderRadius: 30, minHeight: 37, paddingHorizontal: 14, justifyContent: 'center',
    backgroundColor: COLORS.chip, borderWidth: 1, borderColor: COLORS.border },
  active: { backgroundColor: COLORS.ink, borderColor: COLORS.ink },
  smallChip: { minHeight: 26, paddingHorizontal: 8, alignItems: 'center' },
  tag: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4,
    borderRadius: 24, paddingHorizontal: 9, paddingVertical: 4 },
  planBack: { width: 40, height: 40, backgroundColor: '#101C2599', borderColor: '#A3BBC44D' },
});

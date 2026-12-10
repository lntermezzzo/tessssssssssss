import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { Button, Header, Input, Sheet, Txt, styles } from '../components/Ui';
import { useAuth } from '../context/AuthContext';
import { COLORS } from '../theme/colors';

export default function AuthScreen({ navigation, route }) {
  const register = route.name === 'Register';
  const { authenticate } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [secure, setSecure] = useState(true);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (busy) return;
    if (register && !name.trim()) return setError('Nama lengkap wajib diisi.');
    if (!/^\S+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('Email harus berformat valid.');
    if (!password || (register && password.length < 6)) return setError(register ? 'Password minimal 6 karakter.' : 'Masukkan password.');
    setBusy(true);
    setError(null);
    try {
      await authenticate(register ? 'register' : 'login', {
        email: email.trim(), password, ...(register ? { name: name.trim() } : {}),
      });
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
      <Header variant={register ? 'register' : 'login'} title={register ? 'Buat Akun Baru' : 'Selamat Datang Kembali'}
        subtitle={register
          ? 'Setelah mendaftar, kamu akan mengisi 6 pertanyaan singkat untuk memetakan gaya jelajahmu.'
          : 'Masuk untuk mengakses preferensi traveler, tempat tersimpan, dan rencana kunjunganmu.'} />
      <Sheet style={{ paddingHorizontal: 24, paddingTop: 24 }}>
        <View style={{ gap: 16 }}>
          {register ? <Input label="Nama Lengkap" placeholder="Nama lengkap" value={name} onChangeText={setName} autoComplete="name" /> : null}
          <Input label="Email" placeholder="nama@email.com" value={email} onChangeText={setEmail}
            keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
          <View style={{ gap: 5 }}>
            <Input label="Password" placeholder={register ? 'Minimal 6 karakter' : 'Masukkan password'}
              value={password} onChangeText={setPassword} secureTextEntry={secure}
              autoCapitalize="none" icon="eye" onIconPress={() => setSecure(value => !value)} onSubmitEditing={submit} />
            {register ? <Txt size={12} color={COLORS.muted}>Minimal 6 karakter, email harus unik dan valid.</Txt> : null}
          </View>
          {error ? <Txt color={COLORS.danger} accessibilityLiveRegion="polite">{error}</Txt> : null}
          <Button busy={busy} title={register ? 'Daftar & Lanjut ke Survey' : 'Masuk ke Akun'} onPress={submit} />
        </View>
        <View style={{ flex: 1 }} />
        <View style={{ alignItems: 'center', gap: 8, borderTopWidth: 1, borderColor: COLORS.border, paddingTop: 16, paddingBottom: 8 }}>
          <Txt>{register ? 'Sudah punya akun?' : 'Belum punya akun DELIGHT TRAVEL?'}</Txt>
          <Button variant="secondary" title={register ? 'Masuk di Sini' : 'Daftar Akun Baru'}
            onPress={() => register ? navigation.goBack() : navigation.navigate('Register')} />
        </View>
      </Sheet>
    </ScrollView>
  </KeyboardAvoidingView>;
}

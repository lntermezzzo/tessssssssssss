import { useCallback, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Button, Gradient, Icon, Notice, Txt, styles } from '../components/Ui';
import { useAuth } from '../context/AuthContext';
import useResource from '../hooks/useResource';
import { COLORS } from '../theme/colors';

const symbols = ['business-outline', 'leaf-outline', 'restaurant-outline', 'bag-handle-outline', 'sparkles-outline'];
const intros = ['Galeri, situs bersejarah, arsitektur lokal', 'Taman kota, hutan pinus, titik pandang',
  'Kopi klasik, jajanan khas, restoran', 'Pasar seni, oleh-oleh, taman atraksi'];

export default function SurveyScreen() {
  const { useApi, updateUser, logout } = useAuth();
  const load = useCallback(signal => useApi('/survey/questions', { signal }), [useApi]);
  const survey = useResource(load);
  const questions = survey.data?.questions || [];
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const question = questions[index];
  const last = index === questions.length - 1;

  async function next() {
    if (!question || !answers[question.id] || busy) return;
    if (!last) return setIndex(value => value + 1);
    setBusy(true);
    setError(null);
    try {
      await useApi('/survey/submit', {
        method: 'POST',
        body: { answers: questions.map(item => ({ question_id: item.id, option_id: answers[item.id] })) },
      });
      await updateUser();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return <ScrollView style={styles.page} contentContainerStyle={{ flexGrow: 1, padding: 24, gap: 16 }}>
    <View style={styles.between}>
      <Txt size={12} kind="strong" color={COLORS.blue}>PREFERENSI TRAVELER</Txt>
      <Txt size={12} kind="mono" color={COLORS.blue}>{index + 1} / {questions.length || 6}</Txt>
    </View>
    <View style={[styles.row, { gap: 4 }]}>
      {Array.from({ length: questions.length || 6 }, (_, step) => (
        <View key={step} style={{ flex: 1, height: 6, borderRadius: 4, backgroundColor: step <= index ? COLORS.blue : COLORS.chip }} />
      ))}
    </View>
    {!question ? <>
      <Notice message={survey.error || 'Pertanyaan survey belum tersedia.'} loading={survey.loading} retry={survey.refresh} />
      {!survey.loading ? <Button variant="secondary" title="Keluar Akun" onPress={() => logout().catch(error => setError(error.message))} /> : null}
    </> : <>
      <View style={{ gap: 5, marginTop: 10 }}>
        <Txt kind="heading" size={28} style={{ lineHeight: 34 }}>{question.question}</Txt>
        <Txt color={COLORS.navy}>Pilih satu jawaban untuk membentuk bobot awal 5 kategori dan tipe travelermu.</Txt>
      </View>
      <View style={{ gap: 12, marginTop: 4 }}>
        {question.options.map((option, itemIndex) => {
          const active = answers[question.id] === option.id;
          const content = <>
            <View style={{ backgroundColor: active ? COLORS.blue : COLORS.chip, width: 44, height: 44,
              borderRadius: 24, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: active ? COLORS.blue : COLORS.border }}>
              <Icon name={symbols[itemIndex % symbols.length]} color={active ? COLORS.background : COLORS.blue} size={18} />
            </View>
            <View style={{ flex: 1 }}>
              <Txt kind="strong" size={16} color={active ? COLORS.background : COLORS.ink}>{option.label}</Txt>
              {index === 0 && intros[itemIndex] ? <Txt size={12} color={active ? COLORS.faint : COLORS.muted}>{intros[itemIndex]}</Txt> : null}
            </View>
            {active ? <Icon name="checkmark-circle" color={COLORS.background} /> : null}
          </>;
          return <Pressable key={option.id} accessibilityRole="radio" accessibilityState={{ selected: active }}
            onPress={() => setAnswers(value => ({ ...value, [question.id]: option.id }))}
            style={[styles.panel, active && { borderColor: COLORS.navy }]}>
            {active ? <Gradient style={[styles.row, { padding: 16, gap: 12 }]}>{content}</Gradient>
              : <View style={[styles.row, { padding: 16, gap: 12 }]}>{content}</View>}
          </Pressable>;
        })}
      </View>
      <View style={{ flex: 1 }} />
      {error ? <Txt color={COLORS.danger}>{error}</Txt> : null}
      <Button title={last ? 'Selesai Survey' : 'Lanjut ke Pertanyaan ' + (index + 2)} trailingIcon={last ? undefined : 'next'} busy={busy}
        disabled={!answers[question.id]} onPress={next} />
      <Txt size={12} color={COLORS.muted} style={{ textAlign: 'center' }}>Survey wajib diisi sekali untuk mempersonalisasi skor destinasi.</Txt>
      {index > 0 ? <Button variant="secondary" compact title="Pertanyaan sebelumnya" onPress={() => setIndex(value => value - 1)} /> : null}
    </>}
  </ScrollView>;
}

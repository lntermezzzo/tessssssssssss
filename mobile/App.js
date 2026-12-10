import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { InstrumentSans_400Regular, InstrumentSans_600SemiBold } from '@expo-google-fonts/instrument-sans';
import { WixMadeforDisplay_600SemiBold, WixMadeforDisplay_700Bold } from '@expo-google-fonts/wix-madefor-display';
import { SourceCodePro_500Medium } from '@expo-google-fonts/source-code-pro';
import { AuthProvider } from './src/context/AuthContext';
import AppNavigator from './src/navigation/AppNavigator';
import SplashScreen from './src/screens/SplashScreen';
import { COLORS } from './src/theme/colors';

export default function App() {
  const [loaded, fontError] = useFonts({
    InstrumentSans_400Regular, InstrumentSans_600SemiBold,
    WixMadeforDisplay_600SemiBold, WixMadeforDisplay_700Bold, SourceCodePro_500Medium,
  });

  return <SafeAreaProvider>
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: COLORS.ink }}>
      <StatusBar style="light" />
      {loaded || fontError ? <AuthProvider><AppNavigator /></AuthProvider> : <SplashScreen />}
    </SafeAreaView>
  </SafeAreaProvider>;
}

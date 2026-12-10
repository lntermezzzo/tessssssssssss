import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { TravelProvider } from '../context/TravelContext';
import { Gradient, Icon, Txt } from '../components/Ui';
import { COLORS } from '../theme/colors';
import SplashScreen from '../screens/SplashScreen';
import AuthScreen from '../screens/AuthScreen';
import SurveyScreen from '../screens/SurveyScreen';
import ExploreScreen from '../screens/ExploreScreen';
import DetailScreen from '../screens/DetailScreen';
import SavedScreen from '../screens/SavedScreen';
import PlansScreen from '../screens/PlansScreen';
import PlanFormScreen from '../screens/PlanFormScreen';
import ProfileScreen from '../screens/ProfileScreen';

const Stack = createNativeStackNavigator();
const Tabs = createBottomTabNavigator();
const tabScreens = [
  ['Jelajah', ExploreScreen, 'compass-outline', 'compass'],
  ['Tersimpan', SavedScreen, 'bookmark-outline', 'bookmark'],
  ['Rencana', PlansScreen, 'calendar-outline', 'calendar'],
  ['Profil', ProfileScreen, 'person-outline', 'person'],
];
const theme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: COLORS.background, primary: COLORS.blue } };

function TravelTabBar({ active, onSelect }) {
  return <SafeAreaView edges={['bottom']} style={{ backgroundColor: COLORS.ink }}>
    <View style={local.bar}>
      {tabScreens.map(([label, , regular, filled]) => {
        const selected = label === active;
        const color = selected ? COLORS.background : COLORS.faint;
        const content = <>
          <Icon name={selected ? filled : regular} size={18} color={color} />
          <Txt size={11} color={color} kind="strong">{label}</Txt>
        </>;
        return <Pressable style={local.item} key={label} accessibilityRole="tab"
          accessibilityState={{ selected }} onPress={() => onSelect(label)}>
          {selected ? <Gradient style={local.content} colors={[COLORS.blue, COLORS.navy]}>{content}</Gradient>
            : <View style={local.content}>{content}</View>}
        </Pressable>;
      })}
    </View>
  </SafeAreaView>;
}

function renderTabBar({ state, navigation }) {
  return <TravelTabBar active={state.routes[state.index].name} onSelect={label => {
    const target = state.routes.find(item => item.name === label);
    const event = navigation.emit({ type: 'tabPress', target: target.key, canPreventDefault: true });
    if (!event.defaultPrevented) navigation.navigate(label);
  }} />;
}

function MainTabs() {
  return <Tabs.Navigator screenOptions={{ headerShown: false }} tabBar={renderTabBar}>
    {tabScreens.map(([name, screen]) => <Tabs.Screen key={name} name={name} component={screen} />)}
  </Tabs.Navigator>;
}

function DetailWithTabs(props) {
  const { navigation, route } = props;
  return <View style={{ flex: 1 }}>
    <DetailScreen {...props} />
    <TravelTabBar active={route.params.fromTab || 'Jelajah'}
      onSelect={screen => navigation.popTo('Main', { screen })} />
  </View>;
}

function SafeBottom({ children }) {
  return <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: COLORS.background }}>{children}</SafeAreaView>;
}

function Account(props) {
  return <SafeBottom><AuthScreen {...props} /></SafeBottom>;
}

function Survey() {
  return <SafeBottom><SurveyScreen /></SafeBottom>;
}

function PlanForm(props) {
  return <SafeBottom><PlanFormScreen {...props} /></SafeBottom>;
}

const stackOptions = { headerShown: false, animation: 'slide_from_right' };

export default function AppNavigator() {
  const { session, starting, restoreError, restore } = useAuth();
  if (starting || restoreError) return <SplashScreen error={restoreError} retry={restore} />;

  if (!session || !session.user.onboarded) {
    return <NavigationContainer theme={theme}>
      <Stack.Navigator screenOptions={stackOptions}>
        {session ? <Stack.Screen name="Survey" component={Survey} /> : <>
          <Stack.Screen name="Login" component={Account} />
          <Stack.Screen name="Register" component={Account} />
        </>}
      </Stack.Navigator>
    </NavigationContainer>;
  }

  return <TravelProvider key={session.user.id}>
    <NavigationContainer theme={theme}>
      <Stack.Navigator screenOptions={stackOptions}>
        <Stack.Screen name="Main" component={MainTabs} />
        <Stack.Screen name="Detail" component={DetailWithTabs} />
        <Stack.Screen name="PlanForm" component={PlanForm} />
      </Stack.Navigator>
    </NavigationContainer>
  </TravelProvider>;
}

const local = StyleSheet.create({
  bar: { flexDirection: 'row', paddingHorizontal: 12, paddingVertical: 8, minHeight: 63, gap: 4 },
  item: { flex: 1, minHeight: 46 },
  content: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 15, gap: 4 },
});

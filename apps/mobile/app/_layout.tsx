import { Ionicons } from '@expo/vector-icons';
import { Tabs, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ColorValue, Pressable, StyleSheet, View } from 'react-native';
import { PaperProvider } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, tints } from '@atp/ui-tokens';
import { atpPaperTheme } from '../src/theme/paperTheme';
import { AlertBanner } from '../src/components/AlertBanner';
import { showPushWhileOpen } from '../src/lib/push';

showPushWhileOpen();

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const TAB_BAR_HEIGHT = 72;
const TAB_ICON_SIZE = 24;

/** Outline icon when idle, filled icon on a soft pill when the tab is active. */
const tabIcon =
  (idle: IconName, active: IconName) =>
  ({ color, focused }: { color: ColorValue; focused: boolean }) => (
    <View style={[styles.iconPill, focused && styles.iconPillActive]}>
      <Ionicons
        name={focused ? active : idle}
        size={TAB_ICON_SIZE}
        color={typeof color === 'string' ? color : undefined}
      />
    </View>
  );

/** Screens reached from shortcuts rather than the tab bar. They get a back button. */
const HIDDEN: Array<[name: string, title: string]> = [
  ['trade-desk', 'AI Trade Desk'],
  ['paper-trading', 'Paper trading'],
  ['strategy-lab', 'Strategy Lab'],
  ['my-trades', 'My trades'],
  ['options', 'Options chain'],
  ['chart', 'Chart'],
  ['capital-guard', 'Position size'],
  ['assistant', 'AI assistant'],
  ['alerts', 'Alerts & inbox'],
  ['workspace', 'Research tools'],
  ['account', 'Privacy & settings'],
  ['brokers', 'Brokers & tax'],
  ['subscriptions', 'Plans & billing'],
  ['support', 'Support'],
  ['admin', 'Admin'],
  ['forgot-password', 'Reset password'],
];

function BackButton() {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Go back"
      hitSlop={10}
      onPress={() => (router.canGoBack() ? router.back() : router.replace('/more' as never))}
      style={styles.back}
    >
      <Ionicons name="chevron-back" size={26} color={colors.textPrimary} />
    </Pressable>
  );
}

export default function RootLayout() {
  const insets = useSafeAreaInsets();

  return (
    <PaperProvider theme={atpPaperTheme}>
      <StatusBar style="light" />
      <Tabs
        backBehavior="history"
        screenOptions={{
          headerStyle: { backgroundColor: colors.bgPrimary },
          headerTintColor: colors.textPrimary,
          headerTitleAlign: 'left',
          headerTitleStyle: { fontWeight: '700', fontSize: 20, letterSpacing: -0.3 },
          headerShadowVisible: false,
          tabBarStyle: {
            backgroundColor: colors.bgSurface,
            borderTopColor: colors.borderSubtle,
            borderTopWidth: 1,
            height: TAB_BAR_HEIGHT + insets.bottom,
            paddingTop: 6,
            paddingBottom: insets.bottom + 6,
          },
          tabBarActiveTintColor: colors.brandPrimaryHover,
          tabBarInactiveTintColor: colors.textSecondary,
          tabBarLabelPosition: 'below-icon',
          tabBarAllowFontScaling: false,
          tabBarLabelStyle: { fontSize: 11, lineHeight: 14, fontWeight: '600', marginTop: 2 },
          tabBarIconStyle: { width: 52, height: 30 },
          tabBarHideOnKeyboard: true,
          sceneStyle: { backgroundColor: colors.bgPrimary },
        }}
      >
        <Tabs.Screen name="index" options={{ title: 'Markets', tabBarIcon: tabIcon('stats-chart-outline', 'stats-chart') }} />
        <Tabs.Screen name="invest" options={{ title: 'Invest', tabBarIcon: tabIcon('trending-up-outline', 'trending-up') }} />
        <Tabs.Screen name="portfolio" options={{ title: 'Portfolio', tabBarIcon: tabIcon('briefcase-outline', 'briefcase') }} />
        <Tabs.Screen name="discover" options={{ title: 'Discover', tabBarIcon: tabIcon('compass-outline', 'compass') }} />
        <Tabs.Screen name="more" options={{ title: 'All tools', tabBarLabel: 'Tools', tabBarIcon: tabIcon('grid-outline', 'grid') }} />
        <Tabs.Screen name="login" options={{ title: 'Account', tabBarIcon: tabIcon('person-circle-outline', 'person-circle') }} />
        {HIDDEN.map(([name, title]) => (
          <Tabs.Screen key={name} name={name} options={{ href: null, title, headerLeft: () => <BackButton /> }} />
        ))}
      </Tabs>
      <AlertBanner />
    </PaperProvider>
  );
}

const styles = StyleSheet.create({
  iconPill: { width: 52, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  iconPillActive: { backgroundColor: tints.brand },
  back: { paddingHorizontal: 8 },
});

import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ColorValue, StyleSheet, View } from 'react-native';
import { PaperProvider } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, tints } from '@atp/ui-tokens';
import { atpPaperTheme } from '../src/theme/paperTheme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const TAB_BAR_HEIGHT = 64;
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

export default function RootLayout() {
  const insets = useSafeAreaInsets();

  return (
    <PaperProvider theme={atpPaperTheme}>
      <StatusBar style="light" />
      <Tabs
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
        <Tabs.Screen name="trade-desk" options={{ href: null, title: 'AI Trade Desk' }} />
        <Tabs.Screen name="discover" options={{ title: 'Discover', tabBarIcon: tabIcon('compass-outline', 'compass') }} />
        <Tabs.Screen name="options" options={{ href: null, title: 'Options chain' }} />
        <Tabs.Screen name="alerts" options={{ href: null, title: 'Alerts & inbox' }} />
        <Tabs.Screen name="workspace" options={{ title: 'Workspace', tabBarLabel: 'Tools', tabBarIcon: tabIcon('grid-outline', 'grid') }} />
        <Tabs.Screen name="login" options={{ title: 'Account', tabBarIcon: tabIcon('person-circle-outline', 'person-circle') }} />
        <Tabs.Screen name="account" options={{ title: 'Privacy & settings', href: null }} />
        <Tabs.Screen name="paper-trading" options={{ href: null, title: 'Paper trading' }} />
        <Tabs.Screen name="forgot-password" options={{ href: null, title: 'Reset password' }} />
      </Tabs>
    </PaperProvider>
  );
}

const styles = StyleSheet.create({
  iconPill: { width: 52, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  iconPillActive: { backgroundColor: tints.brand },
});

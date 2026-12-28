import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { mobileApiClient } from './secure-api';

declare const require: (name: string) => unknown;

interface NotificationsModule {
  AndroidImportance: { HIGH: number };
  setNotificationChannelAsync(id: string, channel: { name: string; importance: number }): Promise<unknown>;
  getPermissionsAsync(): Promise<{ granted: boolean }>;
  requestPermissionsAsync(): Promise<{ granted: boolean }>;
  getExpoPushTokenAsync(options: { projectId: string }): Promise<{ data: string }>;
  setNotificationHandler(handler: {
    handleNotification: () => Promise<{ shouldShowBanner: boolean; shouldShowList: boolean; shouldPlaySound: boolean; shouldSetBadge: boolean }>;
  }): void;
}

/** Required inside try so the app still builds when the library is not installed. */
function loadNotifications(): NotificationsModule {
  try {
    return require('expo-notifications') as NotificationsModule;
  } catch {
    throw new Error('This build does not include push notifications yet.');
  }
}

const inExpoGo = () => Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

/** Without a handler, a message that arrives while the app is open is not shown. */
export function showPushWhileOpen(): void {
  if (Platform.OS === 'web' || inExpoGo()) return;
  try {
    loadNotifications().setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
    });
  } catch {
    // A build without the library has nothing to show.
  }
}

/**
 * Registers this phone for push. Remote push does not work in Expo Go or the web preview, so the
 * library is loaded only in an installed build.
 */
export async function enablePush(): Promise<string> {
  if (Platform.OS === 'web') throw new Error('Push notifications work on a phone, not in the web preview.');
  if (inExpoGo()) {
    throw new Error('Expo Go cannot receive push notifications. Install the app build to use them.');
  }
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  if (!projectId) throw new Error('This build has no Expo project id. Run "eas init" and build again.');

  const Notifications = loadNotifications();
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', { name: 'Alerts', importance: Notifications.AndroidImportance.HIGH });
  }
  const current = await Notifications.getPermissionsAsync();
  const permission = current.granted ? current : await Notifications.requestPermissionsAsync();
  if (!permission.granted) throw new Error('Notification permission was not given. Allow it in phone settings.');

  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  await mobileApiClient.addPushToken(token);
  return 'This phone will now receive alerts.';
}

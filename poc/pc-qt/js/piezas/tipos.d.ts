// Módulos del iPad que aquí se cambian por otra cosa al armar (js/preparar.mjs): para revisar tipos basta con saber que existen.
declare module 'expo-file-system';
declare module 'expo-document-picker';
declare module 'expo-sharing';
declare module 'expo-notifications' {
  export type NotificationResponse = any;
  export const setNotificationHandler: any, setNotificationChannelAsync: any, AndroidImportance: any, getPermissionsAsync: any, requestPermissionsAsync: any, scheduleNotificationAsync: any,
    SchedulableTriggerInputTypes: any, cancelScheduledNotificationAsync: any, clearLastNotificationResponseAsync: any;
  export function getLastNotificationResponseAsync(): Promise<any>;
  export function addNotificationResponseReceivedListener(f: (r: any) => void): { remove(): void };
}

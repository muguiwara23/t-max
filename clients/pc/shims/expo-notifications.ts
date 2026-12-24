// expo-notifications en la PC: avisos del sistema (Windows/Mac/Linux) mientras T-Max PC está abierta.
// Se programan con temporizadores; al tocar un aviso, T-Max abre ese canal (igual que en el iPad).
export type NotificationResponse = { notification: { request: { content: { data: Record<string, unknown> } } } };
type Listener = (r: NotificationResponse) => void;

const timers = new Map<string, ReturnType<typeof setTimeout>>();
const listeners = new Set<Listener>();
let seq = 0;

export const AndroidImportance = { HIGH: 4, DEFAULT: 3 } as const;
export const SchedulableTriggerInputTypes = { DATE: 'date', TIME_INTERVAL: 'timeInterval' } as const;

export function setNotificationHandler(..._a: unknown[]): void {}
export async function setNotificationChannelAsync(..._a: unknown[]): Promise<null> {
  return null;
}

const hasApi = () => typeof Notification !== 'undefined';

export async function getPermissionsAsync(): Promise<{ granted: boolean; canAskAgain: boolean; status: string }> {
  const granted = hasApi() && Notification.permission === 'granted';
  return { granted, canAskAgain: hasApi() && Notification.permission !== 'denied', status: granted ? 'granted' : 'undetermined' };
}

export async function requestPermissionsAsync(_o?: unknown): Promise<{ granted: boolean; canAskAgain: boolean; status: string }> {
  if (hasApi() && Notification.permission === 'default') await Notification.requestPermission().catch(() => 'denied');
  return getPermissionsAsync();
}

function show(content: { title?: string; body?: string; data?: Record<string, unknown> }) {
  if (!hasApi() || Notification.permission !== 'granted') return;
  const n = new Notification(content.title ?? 'T-Max', { body: content.body ?? '' });
  n.onclick = () => {
    const r: NotificationResponse = { notification: { request: { content: { data: content.data ?? {} } } } };
    for (const l of listeners) l(r);
  };
}

export async function scheduleNotificationAsync(req: {
  content: { title?: string; body?: string; data?: Record<string, unknown>; sound?: boolean };
  trigger: { type?: string; date?: Date | number; channelId?: string } | null;
}): Promise<string> {
  const id = `n${++seq}`;
  const at = req.trigger?.date ? new Date(req.trigger.date).getTime() : Date.now();
  const wait = Math.max(0, at - Date.now());
  // Los temporizadores largos se encadenan (el máximo de setTimeout es ~24 días).
  const arm = (left: number) => {
    timers.set(id, setTimeout(() => {
      const rest = at - Date.now();
      if (rest > 1000) return arm(rest);
      timers.delete(id);
      show(req.content);
    }, Math.min(left, 2 ** 31 - 1)));
  };
  arm(wait);
  return id;
}

export async function cancelScheduledNotificationAsync(id: string): Promise<void> {
  const t = timers.get(id);
  if (t) clearTimeout(t);
  timers.delete(id);
}

export async function cancelAllScheduledNotificationsAsync(): Promise<void> {
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();
}

export async function getLastNotificationResponseAsync(): Promise<NotificationResponse | null> {
  return null;
}
export async function clearLastNotificationResponseAsync(): Promise<void> {}

export function addNotificationResponseReceivedListener(l: Listener): { remove: () => void } {
  listeners.add(l);
  return { remove: () => listeners.delete(l) };
}

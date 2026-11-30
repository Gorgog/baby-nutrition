// Красный коммит: заглушка — тесты reminders.test.ts должны падать.
export interface StoredSubscription {
  id: string;
  uid: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
}
export interface DueReminder {
  fid: string;
  dueAt: Date;
  attempts: number;
}
export interface ReminderStore {
  listDue(now: Date): Promise<DueReminder[]>;
  claim(fid: string, now: Date, attempts: number): Promise<boolean>;
  release(fid: string): Promise<void>;
  subscriptions(fid: string): Promise<StoredSubscription[]>;
  deleteSubscription(fid: string, id: string): Promise<void>;
}
export interface PushSender {
  send(sub: StoredSubscription, payload: object): Promise<void>;
}
export function reminderPayload(_appUrl: string): { web_push: number; notification: { title: string; body: string; navigate: string } } {
  throw new Error('not implemented');
}
export async function processDueReminders(_s: ReminderStore, _p: PushSender, _now: Date, _url: string): Promise<{ families: number; sent: number; removed: number }> {
  throw new Error('not implemented');
}

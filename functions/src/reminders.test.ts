import { describe, expect, it, vi } from 'vitest';
import {
  isPushServiceEndpoint,
  MAX_SUBS_PER_FAMILY,
  processDueReminders,
  reminderPayload,
  sendToAll,
  type ReminderStore,
  type PushSender,
  type StoredSubscription
} from './reminders';

const NOW = new Date('2026-11-30T12:00:00Z');
const sub = (id: string, uid = 'mom'): StoredSubscription => ({
  id,
  uid,
  endpoint: `https://fcm.googleapis.com/fcm/send/${id}`,
  keys: { p256dh: 'k', auth: 'a' }
});

function store(over: Partial<ReminderStore> = {}): ReminderStore & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    listDue: vi.fn(async () => [{ fid: 'fam1', dueAt: new Date('2026-11-30T11:59:30Z'), attempts: 0 }]),
    claim: vi.fn(async (fid) => {
      calls.push(`claim ${fid}`);
      return true;
    }),
    release: vi.fn(async (fid) => {
      calls.push(`release ${fid}`);
    }),
    subscriptions: vi.fn(async () => [sub('s1'), sub('s2', 'dad')]),
    deleteSubscription: vi.fn(async (fid, id) => {
      calls.push(`delete ${fid}/${id}`);
    }),
    ...over
  };
}

const okSender = (): PushSender & { sent: string[] } => {
  const sent: string[] = [];
  return {
    sent,
    send: vi.fn(async (s) => {
      sent.push(s.id);
    })
  };
};

describe('processDueReminders', () => {
  it('шлёт пуш на все телефоны семьи и не отпускает отметку «отправлено»', async () => {
    const st = store();
    const sender = okSender();
    const r = await processDueReminders(st, sender, NOW, 'https://app.example/');
    expect(sender.sent).toEqual(['s1', 's2']);
    expect(st.calls).toEqual(['claim fam1']);
    expect(r).toEqual({ families: 1, sent: 2, removed: 0 });
  });

  it('отметку ставит до отправки: если другой запуск уже забрал — не шлёт второй раз', async () => {
    const st = store({ claim: vi.fn(async () => false) });
    const sender = okSender();
    await processDueReminders(st, sender, NOW, 'https://app.example/');
    expect(sender.sent).toEqual([]);
  });

  it('мёртвую подписку (404/410) удаляет, живым всё равно шлёт', async () => {
    const st = store();
    const sender: PushSender = {
      send: vi.fn(async (s) => {
        if (s.id === 's1') throw Object.assign(new Error('gone'), { statusCode: 410 });
      })
    };
    const r = await processDueReminders(st, sender, NOW, 'https://app.example/');
    expect(st.calls).toContain('delete fam1/s1');
    expect(st.calls).not.toContain('release fam1');
    expect(r).toMatchObject({ sent: 1, removed: 1 });
  });

  it('сбой сети на всех телефонах — отпускает напоминание, чтобы повторить через минуту', async () => {
    const st = store();
    const sender: PushSender = {
      send: vi.fn(async () => {
        throw Object.assign(new Error('timeout'), { statusCode: 503 });
      })
    };
    await processDueReminders(st, sender, NOW, 'https://app.example/');
    expect(st.calls).toEqual(['claim fam1', 'release fam1']);
  });

  it('после 5 неудачных попыток больше не повторяет', async () => {
    const st = store({ listDue: vi.fn(async () => [{ fid: 'fam1', dueAt: NOW, attempts: 4 }]) });
    const sender: PushSender = {
      send: vi.fn(async () => {
        throw new Error('down');
      })
    };
    await processDueReminders(st, sender, NOW, 'https://app.example/');
    expect(st.calls).toEqual(['claim fam1']);
  });

  it('нет подписок — отметка остаётся, без ошибок', async () => {
    const st = store({ subscriptions: vi.fn(async () => []) });
    const r = await processDueReminders(st, okSender(), NOW, 'https://app.example/');
    expect(r).toEqual({ families: 1, sent: 0, removed: 0 });
  });
});

describe('processDueReminders — сбои после отметки (ревью M5)', () => {
  it('ошибка чтения подписок после отметки — отметку отпускает, чтобы повторить', async () => {
    const st = store({
      subscriptions: vi.fn(async () => {
        throw new Error('firestore down');
      })
    });
    await processDueReminders(st, okSender(), NOW, 'https://app.example/');
    expect(st.calls).toEqual(['claim fam1', 'release fam1']);
  });

  it('сбой на одной семье не мешает другой', async () => {
    const st = store({
      listDue: vi.fn(async () => [
        { fid: 'bad', dueAt: NOW, attempts: 0 },
        { fid: 'good', dueAt: NOW, attempts: 0 }
      ]),
      subscriptions: vi.fn(async (fid: string) => {
        if (fid === 'bad') throw new Error('boom');
        return [sub('s1')];
      })
    });
    const sender = okSender();
    const r = await processDueReminders(st, sender, NOW, 'https://app.example/');
    expect(sender.sent).toEqual(['s1']);
    expect(r.sent).toBe(1);
    expect(st.calls).toContain('release bad');
  });

  it('падение release не роняет обработку', async () => {
    const st = store({
      subscriptions: vi.fn(async () => {
        throw new Error('down');
      }),
      release: vi.fn(async () => {
        throw new Error('нет документа');
      })
    });
    await expect(processDueReminders(st, okSender(), NOW, 'https://app.example/')).resolves.toMatchObject({ families: 1 });
  });
});

describe('reminderPayload', () => {
  it('декларативный Web Push: web_push 8030 и ссылка в приложение', () => {
    const p = reminderPayload('https://app.example/');
    expect(p.web_push).toBe(8030);
    expect(p.notification.navigate).toBe('https://app.example/');
    expect(p.notification.title).toBe('Пора кормить');
  });
});

describe('открытая регистрация: функция шлёт только в пуш-сервисы (ревью BN-signup H2)', () => {
  it('адрес пуш-сервиса — да; чужой сервер, http, мусор — нет', () => {
    expect(isPushServiceEndpoint('https://web.push.apple.com/QGx1')).toBe(true);
    expect(isPushServiceEndpoint('https://fcm.googleapis.com/fcm/send/abc')).toBe(true);
    expect(isPushServiceEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x')).toBe(true);
    expect(isPushServiceEndpoint('https://wns2-par02p.notify.windows.com/w/?token=x')).toBe(true);
    expect(isPushServiceEndpoint('https://slow.attacker.example:8443/any/path')).toBe(false);
    expect(isPushServiceEndpoint('https://fcm.googleapis.com.attacker.example/x')).toBe(false);
    expect(isPushServiceEndpoint('http://fcm.googleapis.com/fcm/send/abc')).toBe(false);
    expect(isPushServiceEndpoint('not a url')).toBe(false);
    expect(isPushServiceEndpoint(undefined as unknown as string)).toBe(false);
  });

  it('подписку на чужой адрес не трогает сетью и удаляет', async () => {
    const st = store();
    const sender = okSender();
    const bad = { ...sub('evil'), endpoint: 'https://slow.attacker.example:8443/any' };
    const res = await sendToAll(st, sender, 'fam1', [sub('s1'), bad], reminderPayload('https://app/'));
    expect(sender.sent).toEqual(['s1']);
    expect(st.calls).toContain('delete fam1/evil');
    expect(res.sent).toBe(1);
  });

  it(`не больше ${MAX_SUBS_PER_FAMILY} телефонов на семью за раз`, async () => {
    const sender = okSender();
    const many = Array.from({ length: 50 }, (_, i) => sub(`s${i}`));
    await sendToAll(store(), sender, 'fam1', many, reminderPayload('https://app/'));
    expect(sender.sent.length).toBe(MAX_SUBS_PER_FAMILY);
  });

  it('напоминание старше суток не берёт и не шлёт — оно не встаёт первым в очередь', async () => {
    const st = store({ listDue: vi.fn(async () => [{ fid: 'old', dueAt: new Date('2000-01-01T00:00:00Z'), attempts: 0 }]) });
    const sender = okSender();
    await processDueReminders(st, sender, NOW, 'https://app/');
    expect(st.claim).not.toHaveBeenCalled();
    expect(sender.sent).toEqual([]);
  });
});

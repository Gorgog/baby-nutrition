// Выгрузка всех записей в файл — страховка от привязки к Firebase (решение backend-firebase-pwa).
import { toCsv } from '../domain/csv';
import { allEvents } from './repo';

export async function downloadCsv(fid: string) {
  const csv = toCsv(await allEvents(fid));
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const name = `kormleniya-${new Date().toISOString().slice(0, 10)}.csv`;
  const file = new File([blob], name, { type: blob.type });
  // На телефоне — системное «Поделиться» (сохранить в Файлы, отправить), иначе — обычная загрузка.
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return;
    } catch {
      /* отмена — падаем на загрузку */
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

// Первый запуск проходится один раз на каждом телефоне.
const KEY = 'bn-welcomed';

export function welcomed(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return true;
  }
}

export function markWelcomed() {
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    /* приватный режим — экран может показаться снова */
  }
}

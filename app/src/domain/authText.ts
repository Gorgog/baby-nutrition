// Ошибки Firebase Auth → по-человечески (BN-texts): что случилось и что сделать, без технических слов.
export type AuthMode = 'in' | 'up' | 'reset';

export const SHORT_PASSWORD = 'Пароль слишком короткий — нужно не меньше 6 символов.';
export const NO_INTERNET = 'Нет интернета. Подключитесь и попробуйте снова.';

// Firebase с защитой от перечисления почт не говорит, чего нет — аккаунта или верного пароля: один текст на все.
const WRONG_LOGIN = new Set([
  'auth/invalid-credential',
  'auth/wrong-password',
  'auth/user-not-found',
  'auth/invalid-login-credentials'
]);

export function authMessage(code: string, mode: AuthMode): string {
  if (code === 'auth/email-already-in-use')
    return 'С этой почтой уже есть аккаунт. Войдите — если пароль забыли, на экране входа есть «Забыли пароль?».';
  if (code === 'auth/weak-password') return SHORT_PASSWORD;
  if (code === 'auth/invalid-email') return 'В адресе почты ошибка. Проверьте, как он написан.';
  if (code === 'auth/too-many-requests') return 'Слишком много попыток. Подождите несколько минут и попробуйте снова.';
  if (code === 'auth/network-request-failed') return NO_INTERNET;
  if (mode === 'in') return WRONG_LOGIN.has(code) ? 'Неверная почта или пароль.' : 'Не получилось войти. Попробуйте ещё раз.';
  if (mode === 'up') return 'Не получилось создать аккаунт. Попробуйте ещё раз.';
  return 'Не получилось отправить письмо. Попробуйте ещё раз.';
}

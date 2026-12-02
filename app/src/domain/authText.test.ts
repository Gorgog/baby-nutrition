import { describe, expect, it } from 'vitest';
import { authMessage } from './authText';

describe('authMessage — ошибки входа, регистрации и сброса пароля по-человечески (BN-texts)', () => {
  it('неверный пароль и несуществующая почта — один и тот же текст (не раскрываем, чья почта есть)', () => {
    for (const code of [
      'auth/invalid-credential',
      'auth/wrong-password',
      'auth/user-not-found',
      'auth/invalid-login-credentials'
    ])
      expect(authMessage(code, 'in')).toBe('Неверная почта или пароль.');
  });
  it('прочий сбой входа — не «неверный пароль», а «не получилось войти» (ревью M1)', () => {
    for (const code of ['auth/internal-error', 'auth/user-disabled', 'auth/operation-not-allowed', ''])
      expect(authMessage(code, 'in')).toBe('Не получилось войти. Попробуйте ещё раз.');
  });
  it('почта занята — войти, а пароль сбросить на экране входа (ссылки «восстановить» на экране регистрации нет, ревью M2)', () => {
    expect(authMessage('auth/email-already-in-use', 'up')).toBe(
      'С этой почтой уже есть аккаунт. Войдите — если пароль забыли, на экране входа есть «Забыли пароль?».'
    );
  });
  it('нет интернета — одинаково во всех режимах', () => {
    for (const mode of ['in', 'up', 'reset'] as const)
      expect(authMessage('auth/network-request-failed', mode)).toBe('Нет интернета. Подключитесь и попробуйте снова.');
  });
  it('общий сбой регистрации и сброса — свой текст для каждого', () => {
    expect(authMessage('auth/internal-error', 'up')).toBe('Не получилось создать аккаунт. Попробуйте ещё раз.');
    expect(authMessage('auth/internal-error', 'reset')).toBe('Не получилось отправить письмо. Попробуйте ещё раз.');
  });
  it('короткий пароль, ошибка в адресе, много попыток', () => {
    expect(authMessage('auth/weak-password', 'up')).toBe('Пароль слишком короткий — нужно не меньше 6 символов.');
    expect(authMessage('auth/invalid-email', 'in')).toBe('В адресе почты ошибка. Проверьте, как он написан.');
    expect(authMessage('auth/too-many-requests', 'in')).toBe(
      'Слишком много попыток. Подождите несколько минут и попробуйте снова.'
    );
  });
});

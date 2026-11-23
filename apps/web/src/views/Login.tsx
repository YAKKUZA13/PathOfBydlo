import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Session } from '../App';
export function Login({ onLogin }: { onLogin: (s: Session) => void }) {
  const [register, setRegister] = useState(false),
    [username, setUsername] = useState(''),
    [password, setPassword] = useState(''),
    [name, setName] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [demo, setDemo] = useState(false);
  useEffect(() => {
    api
      .health()
      .then((h) => setDemo(h.demoAuth))
      .catch((e) => setError(String(e)));
  }, []);
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      onLogin(
        register
          ? await api.register(username, password, name)
          : await api.passwordLogin(username, password),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="auth-page">
      <div className="auth-box">
        <h1>{register ? 'Создать аккаунт' : 'Вход'}</h1>
        <p className="muted">Сохранённый герой, авторские карты и награды.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label>
            Логин
            <input
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              minLength={3}
              maxLength={32}
            />
          </label>
          {register && (
            <label>
              Имя игрока
              <input
                autoComplete="nickname"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                minLength={2}
                maxLength={40}
              />
            </label>
          )}
          <label>
            Пароль
            <input
              type="password"
              autoComplete={register ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={10}
              maxLength={128}
            />
          </label>
          {error && (
            <p className="notice error" role="alert">
              {error}
            </p>
          )}
          <button className="button primary" disabled={busy}>
            {busy ? 'Подождите…' : register ? 'Зарегистрироваться' : 'Войти'}
          </button>
        </form>
        <button
          className="text-button"
          onClick={() => {
            setRegister(!register);
            setError('');
          }}
        >
          {register ? 'Уже есть аккаунт? Войти' : 'Нет аккаунта? Зарегистрироваться'}
        </button>
        <a href="#/atlas">Продолжить без аккаунта</a>
        {demo && (
          <details>
            <summary>Тестовые аккаунты</summary>
            {['user_001', 'user_002', 'user_003'].map((id) => (
              <button
                key={id}
                onClick={() =>
                  void api
                    .login(id)
                    .then(onLogin)
                    .catch((e) => setError(String(e)))
                }
              >
                {id}
              </button>
            ))}
          </details>
        )}
      </div>
    </section>
  );
}

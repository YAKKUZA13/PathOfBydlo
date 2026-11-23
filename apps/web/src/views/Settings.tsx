import { useState } from 'react';
import {
  readPadBindings,
  writePadBindings,
  DEFAULT_PAD_BINDINGS,
  type PadBindings,
  readBindings,
  writeBindings,
  DEFAULT_BINDINGS,
  type KeyBindings,
} from '@arpg/game-client';
export interface Preferences {
  quality: 'high' | 'low';
  sound: boolean;
  reducedMotion: boolean;
  tutorial: boolean;
}
export function readPreferences(): Preferences {
  try {
    return {
      quality: 'high',
      sound: true,
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      tutorial: true,
      ...JSON.parse(localStorage.getItem('arpg.preferences') ?? '{}'),
    };
  } catch {
    return { quality: 'high', sound: true, reducedMotion: false, tutorial: true };
  }
}
export function SettingsView() {
  const [pad, setPad] = useState(readPadBindings);
  const [prefs, setPrefs] = useState(readPreferences),
    [bindings, setBindings] = useState(readBindings),
    [capture, setCapture] = useState<keyof KeyBindings | null>(null);
  const change = (next: Preferences) => {
    setPrefs(next);
    localStorage.setItem('arpg.preferences', JSON.stringify(next));
  };
  const names: Partial<Record<keyof KeyBindings, string>> = {
    moveForward: 'Вперёд',
    moveBack: 'Назад',
    moveLeft: 'Влево',
    moveRight: 'Вправо',
    basic: 'Базовая атака',
    skill1: 'Навык 1',
    skill2: 'Навык 2',
    skill3: 'Навык 3',
    dodge: 'Перекат',
    sprint: 'Бег',
    guard: 'Блок',
    parry: 'Парирование',
    heal: 'Лечение',
    pause: 'Пауза',
  };
  return (
    <section className="settings-page">
      <h1>Настройки</h1>
      <div className="settings-grid">
        <section className="panel">
          <h2>Изображение и звук</h2>
          <label>
            Качество
            <select
              value={prefs.quality}
              onChange={(e) => change({ ...prefs, quality: e.target.value as 'high' | 'low' })}
            >
              <option value="high">Высокое</option>
              <option value="low">Экономное</option>
            </select>
          </label>
          {(
            [
              ['sound', 'Звуки боя'],
              ['reducedMotion', 'Уменьшить вспышки и тряску'],
              ['tutorial', 'Показывать подсказки управления'],
            ] as const
          ).map(([id, label]) => (
            <label className="check-label" key={id}>
              <input
                type="checkbox"
                checked={prefs[id]}
                onChange={(e) => change({ ...prefs, [id]: e.target.checked })}
              />
              {label}
            </label>
          ))}
          <p className="muted">Изменения применяются при следующем входе в подземелье.</p>
        </section>
        <section className="panel">
          <h2>Клавиатура</h2>
          <p className="muted">Выберите действие и нажмите клавишу. Escape отменяет назначение.</p>
          <div className="binding-list">
            {Object.entries(names).map(([id, label]) => (
              <div key={id}>
                <span>{label}</span>
                <button
                  onClick={() => setCapture(id as keyof KeyBindings)}
                  onKeyDown={(e) => {
                    if (capture !== id) return;
                    e.preventDefault();
                    if (e.code !== 'Escape') {
                      const next = { ...bindings, [id]: e.code };
                      setBindings(next);
                      writeBindings(next);
                    }
                    setCapture(null);
                  }}
                >
                  {capture === id ? 'Нажмите клавишу…' : bindings[id as keyof KeyBindings]}
                </button>
              </div>
            ))}
          </div>
          <button
            onClick={() => {
              setBindings(DEFAULT_BINDINGS);
              writeBindings(DEFAULT_BINDINGS);
            }}
          >
            Сбросить назначения
          </button>
        </section>
        <section className="panel">
          <h2>Геймпад</h2>
          <p className="muted">
            Правый стик — ручной прицел. D-pad ↑ / ↓ меняет дальность точки от 1 до 12.
          </p>
          <div className="binding-list">
            {Object.keys(DEFAULT_PAD_BINDINGS).map((key) => (
              <label key={key}>
                {names[key as keyof KeyBindings] ?? key}
                <select
                  value={pad[key as keyof PadBindings]}
                  onChange={(e) => {
                    const next = { ...pad, [key]: Number(e.target.value) };
                    setPad(next);
                    writePadBindings(next);
                  }}
                >
                  {Array.from({ length: 16 }, (_, i) => (
                    <option value={i} key={i}>
                      Кнопка {i}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <button
            onClick={() => {
              setPad(DEFAULT_PAD_BINDINGS);
              writePadBindings(DEFAULT_PAD_BINDINGS);
            }}
          >
            Сбросить геймпад
          </button>
        </section>
      </div>
    </section>
  );
}

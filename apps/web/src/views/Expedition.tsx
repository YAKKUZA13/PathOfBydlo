import { classes } from '../components/hero/hero-model';
import { useState } from 'react';
import { EXPEDITION_THEMES } from '@arpg/game-dungeon';
import { CATALOG, CLASS_IDS, DEFAULT_CLASS } from '../content';

export function Expedition() {
  const [theme, setTheme] = useState('');
  const [classId, setClassId] = useState(DEFAULT_CLASS);
  const [seed, setSeed] = useState('');
  return (
    <section className="expedition-setup panel">
      <a href="#/atlas">← Атлас</a>
      <h1>Экспедиция</h1>
      <p className="muted">
        Исследуйте сгенерированные комнаты, победите босса и найдите выход. За экспедиции не
        начисляются постоянные награды.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const value = seed === '' ? crypto.getRandomValues(new Uint32Array(1))[0]! : Number(seed);
          const params = new URLSearchParams({ class: classId });
          if (theme) params.set('theme', theme);
          location.hash = `/expedition/${value}?${params}`;
        }}
      >
        <label>
          Область
          <select value={theme} onChange={(e) => setTheme(e.target.value)}>
            <option value="">Случайная</option>
            {Object.entries(EXPEDITION_THEMES).map(([id, area]) => (
              <option key={id} value={id}>
                {area.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          Герой
          <select value={classId} onChange={(e) => setClassId(e.target.value)}>
            {CLASS_IDS.map((id) => (
              <option key={id} value={id}>
                {classes[id] ?? CATALOG.classes[id]?.title ?? id}
              </option>
            ))}
          </select>
        </label>
        <label>
          Код карты
          <input
            type="number"
            min={0}
            max={0xffffffff}
            step={1}
            value={seed}
            onChange={(e) => setSeed(e.target.value)}
            placeholder="Случайный"
          />
        </label>
        <button className="primary">Начать экспедицию</button>
      </form>
    </section>
  );
}

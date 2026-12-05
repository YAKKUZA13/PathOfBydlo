const icons = {
  attack:
    'M4 3h4l10 10-2 2L4 5V3Zm12 13 3-3 2 2-2 2 2 2-2 2-2-2-2 2-2-2 3-3ZM20 3h-4l-4 4 2 2 6-4V3ZM9 13l2 2-2 2 2 2-2 2-2-2-2 2-2-2 2-2-2-2 2-2 2 2 2-2Z',
  guard: 'M12 2 4 5v6c0 5 3 8 8 11 5-3 8-6 8-11V5l-8-3Zm0 3 5 2v4c0 3-2 6-5 8-3-2-5-5-5-8V7l5-2Z',
  parry: 'm18 2-2 4 4-2-2 4 4-2-3 4-3-2-6 8 3 2-2 2-3-2-3 4-2-2 3-4-3-2 2-2 3 2 7-8 3-4Z',
  dodge: 'M2 7h8l5 5-5 5H2l5-5-5-5Zm11 0h4l5 5-5 5h-4l5-5-5-5Z',
  sprint:
    'M16 2h4v4h-4V2ZM8 7h7l2 4h4v3h-6l-2-3-2 4 4 2v5h-3v-3l-5-3 3-6H8l-3 3-2-2 5-4Zm-2 9 2 2-3 4H1v-3h3l2-3Z',
  target:
    'M11 1h2v4h4l2 2v4h4v2h-4v4l-2 2h-4v4h-2v-4H7l-2-2v-4H1v-2h4V7l2-2h4V1ZM8 7 7 8v8l1 1h8l1-1V8l-1-1H8Zm2 3h4v4h-4v-4Z',
  heal: 'M8 2h8v3h-1v3l5 5v7l-2 2H6l-2-2v-7l5-5V5H8V2Zm3 9v3H8v2h3v3h2v-3h3v-2h-3v-3h-2Z',
  pause: 'M4 4h6v16H4V4Zm10 0h6v16h-6V4Z',
  spark: 'M12 1l2 7 7-3-4 6 6 1-6 2 4 6-7-3-2 6-2-6-7 3 4-6-6-2 6-1-4-6 7 3 2-7Z',
  strike: 'M22 2 14 22l-3-8-8-3L22 2Zm-4 4-9 5 4 1 1 4 4-10ZM2 16h6v2H2v-2Zm2 4h6v2H4v-2Z',
  rune: 'M12 1 23 12 12 23 1 12 12 1Zm0 4-7 7 7 7 7-7-7-7Zm0 3 4 4-4 4-4-4 4-4Z',
};

export function TouchIcon({ name }: { name: keyof typeof icons }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path fill="currentColor" d={icons[name]} />
    </svg>
  );
}

const witchPalette = ['#735388', '#ab80be'] as const;
const palettes: Record<string, readonly [string, string]> = {
  druid: ['#6b523a', '#b48e59'],
  ranger: ['#395f53', '#75a188'],
};

const portraits = import.meta.glob('../assets/portraits/*-portrait.webp', {
  eager: true,
  import: 'default',
  query: '?url',
}) as Record<string, string>;

const figures = import.meta.glob('../assets/portraits/*-figure.webp', {
  eager: true,
  import: 'default',
  query: '?url',
}) as Record<string, string>;

export function HeroFigure({ classId }: { classId: string }) {
  const source = figures[`../assets/portraits/${classId}-figure.webp`];
  return source ? (
    <img className="hero-class-art" src={source} alt="" />
  ) : (
    <HeroPortrait classId={classId} />
  );
}

export function HeroPortrait({ classId, form }: { classId: string; form?: 'bear' | 'wolf' }) {
  const id = form ? `druid-${form}` : classId;
  const source = portraits[`../assets/portraits/${id}-portrait.webp`];
  if (source) return <img className="hero-portrait" src={source} alt="" draggable={false} />;
  const [shadow, light] =
    form === 'wolf' ? ['#4c6472', '#9cb1be'] : (palettes[classId] ?? witchPalette);
  return (
    <svg
      className="hero-portrait"
      viewBox="0 0 20 20"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      {form ? (
        <>
          <path fill="#181624" d="M2 3h5v3h6V3h5v5h1v6h-2v3h-3v2h-4v-1H6v-2H3v-3H1V7h1z" />
          <path fill={shadow} d="M3 4h3v3h8V4h3v4h1v5h-2v3h-3v2h-3v-1H6v-2H4v-3H2V8h1z" />
          <path fill={light} d="M5 8h10v5h-2v3H7v-3H5z" />
          <path fill="#211d2a" d="M6 10h2v2H6zm6 0h2v2h-2zm-4 3h4v2H8z" />
        </>
      ) : (
        <>
          <path fill="#181624" d="M7 1h6v2h3v3h2v8h-2v2h2v2h2v2H0v-2h2v-2h2v-2H2V6h2V3h3z" />
          <path fill={shadow} d="M7 2h6v2h3v3h1v6h-2v3h2v2h2v2H1v-2h2v-2h2v-3H3V7h1V4h3z" />
          <path fill={light} d="M7 3h6v2h2v2h-3V6H8v2H5V6h2zm-2 13h2v2h6v-2h2v4H5z" />
          <path fill="#d59b78" d="M7 8h6v1h2v4h-2v3H7v-2H5v-4h2z" />
          <path fill="#f4c29c" d="M7 10h6v3h-2v2H8v-2H7z" />
          <path fill="#30253b" d="M6 10h2v2H6zm6 0h2v2h-2z" />
          {classId === 'witch' && <path fill="#e2b76d" d="M9 4h2v2H9z" />}
        </>
      )}
    </svg>
  );
}

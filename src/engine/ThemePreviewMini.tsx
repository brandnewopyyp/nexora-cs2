import type { ThemeDefinition } from '../types/nexora';

interface Props {
  theme: ThemeDefinition;
  hovered: boolean;
}

export function ThemePreviewMini({ theme, hovered }: Props) {
  return (
    <div
      className="relative h-36 w-full overflow-hidden rounded-lg border transition-all duration-300"
      style={{
        backgroundColor: theme.bgHex,
        borderColor: theme.isLight ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.08)',
      }}
    >
      {/* Flowing silk layer */}
      {theme.previewImage ? (
        <img
          src={theme.previewImage}
          alt={theme.name}
          referrerPolicy="no-referrer"
          className={`absolute inset-0 h-full w-full object-cover transition-transform duration-700 ease-out ${
            hovered ? 'scale-110 translate-x-1' : 'scale-100'
          }`}
        />
      ) : (
        <div
          className="absolute inset-0 transition-transform duration-700 ease-out"
          style={{
            transform: hovered ? 'scale(1.08) translate3d(4px, -4px, 0)' : 'scale(1)',
            background: `
              radial-gradient(ellipse 90% 60% at 22% 28%, ${theme.accentHex}38, transparent 62%),
              radial-gradient(ellipse 75% 65% at 80% 78%, ${theme.accent2Hex}2E, transparent 66%),
              linear-gradient(135deg, ${theme.bgHex} 0%, ${theme.surface2Hex} 50%, ${theme.bgHex} 100%)
            `,
          }}
        />
      )}

      {/* Satin specular fold highlight */}
      <div
        className="absolute inset-0 pointer-events-none transition-opacity duration-500"
        style={{
          opacity: hovered ? 0.9 : 0.45,
          background: `linear-gradient(125deg, transparent 20%, ${theme.accentHex}22 48%, rgba(255,255,255,0.14) 52%, transparent 72%)`,
        }}
      />

      {/* Mini application shell preview */}
      <div className="relative z-10 flex h-full p-2.5 gap-2">
        <div
          className="w-8 rounded-md flex flex-col items-center py-1.5 gap-1.5 border"
          style={{
            backgroundColor: theme.isLight ? 'rgba(255,255,255,0.88)' : 'rgba(10,12,17,0.86)',
            borderColor: theme.isLight ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.09)',
          }}
        >
          <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: theme.accentHex }} />
          <span className="h-1 w-3.5 rounded-sm opacity-45" style={{ backgroundColor: theme.textHex }} />
          <span className="h-1 w-3.5 rounded-sm opacity-25" style={{ backgroundColor: theme.textHex }} />
          <span className="h-1 w-3.5 rounded-sm opacity-25" style={{ backgroundColor: theme.textHex }} />
        </div>
        <div className="flex-1 flex flex-col gap-1.5">
          <div
            className="h-4 rounded-md px-2 flex items-center justify-between border"
            style={{
              backgroundColor: theme.isLight ? 'rgba(255,255,255,0.88)' : 'rgba(13,15,20,0.86)',
              borderColor: theme.isLight ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.09)',
            }}
          >
            <span className="h-1.5 w-10 rounded-sm opacity-75" style={{ backgroundColor: theme.textHex }} />
            <span className="h-2 w-5 rounded-sm" style={{ backgroundColor: theme.accentHex }} />
          </div>
          <div className="grid grid-cols-2 gap-1.5 flex-1">
            <div
              className="rounded-md p-1.5 border flex flex-col justify-between"
              style={{
                backgroundColor: theme.isLight ? 'rgba(255,255,255,0.80)' : 'rgba(13,15,20,0.80)',
                borderColor: theme.isLight ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.09)',
              }}
            >
              <span className="h-1.5 w-8 rounded-sm opacity-60" style={{ backgroundColor: theme.textHex }} />
              <span className="h-2 w-12 rounded-sm" style={{ backgroundColor: theme.accentHex }} />
            </div>
            <div
              className="rounded-md p-1.5 border flex flex-col justify-between"
              style={{
                backgroundColor: theme.isLight ? 'rgba(255,255,255,0.80)' : 'rgba(13,15,20,0.80)',
                borderColor: theme.isLight ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.09)',
              }}
            >
              <span className="h-1.5 w-7 rounded-sm opacity-60" style={{ backgroundColor: theme.textHex }} />
              <span className="h-2 w-10 rounded-sm" style={{ backgroundColor: theme.accent2Hex }} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

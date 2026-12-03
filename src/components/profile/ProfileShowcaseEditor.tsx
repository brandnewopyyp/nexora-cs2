import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Eye, EyeOff, GripVertical, Plus, Trash2 } from 'lucide-react';
import { useNexora } from '../../context/NexoraContext';
import { InteractiveCard, MagneticButton } from '../ui/MotionPrimitives';
import type { ProfileShowcaseModule, ShowcaseModuleType } from '../../types/nexora';

export const SHOWCASE_MODULE_CATALOG: Array<{
  type: ShowcaseModuleType;
  labelEn: string;
  labelMn: string;
  descEn: string;
}> = [
  { type: 'favorite_skins', labelEn: 'Favorite Skins', labelMn: 'Дуртай скинүүд', descEn: 'Highlight signature weapon skins' },
  { type: 'equipped_loadout', labelEn: 'Equipped Loadout', labelMn: 'Идэвхтэй зэвсэг', descEn: 'CT / T side loadout snapshot' },
  { type: 'rank_showcase', labelEn: 'Rank Showcase', labelMn: 'Цолны самбар', descEn: 'Current & Peak ELO prestige' },
  { type: 'stats_summary', labelEn: 'Stats Summary', labelMn: 'Үзүүлэлтүүд', descEn: 'K/D, ADR, HS%, Win Rate' },
  { type: 'recent_matches', labelEn: 'Recent Matches', labelMn: 'Сүүлийн тоглолт', descEn: 'Latest verified match feed' },
  { type: 'achievements', labelEn: 'Achievements', labelMn: 'Амжилтууд', descEn: 'Unlocked milestone medals' },
  { type: 'clan_banner', labelEn: 'Clan Banner', labelMn: 'Кланы туг', descEn: 'Active clan crest & ELO' },
  { type: 'bio_social', labelEn: 'Bio & Socials', labelMn: 'Танилцуулга', descEn: 'About & external links' },
  { type: 'custom_spotlight', labelEn: 'Custom Spotlight', labelMn: 'Тусгай онцлох', descEn: 'Custom note or highlight text' },
  { type: 'featured_cosmetics', labelEn: 'Featured Cosmetics', labelMn: 'Онцлох эд зүйлс', descEn: 'Curated inventory picks' },
  { type: 'music_playlist', labelEn: 'Soundtrack Taste', labelMn: 'Дууны сонголт', descEn: 'Favorite NEXORA lobby theme' },
  { type: 'screenshot_highlight', labelEn: 'Screenshot Highlight', labelMn: 'Зургийн онцлох', descEn: 'Custom uploaded highlight' },
  { type: 'badges_medals', labelEn: 'Badges & Medals', labelMn: 'Тэмдэг ба медаль', descEn: 'Community & staff roles' },
];

export function ProfileShowcaseEditor({
  modules,
  onSaved,
}: {
  modules: ProfileShowcaseModule[];
  onSaved: (next: ProfileShowcaseModule[]) => void;
}) {
  const { apiFetch, lang, showToast } = useNexora();
  const [draft, setDraft] = useState<ProfileShowcaseModule[]>(modules);
  const [newType, setNewType] = useState<ShowcaseModuleType>('custom_spotlight');
  const [saving, setSaving] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  useEffect(() => {
    setDraft(modules);
  }, [modules]);

  const handleAddModule = () => {
    if (draft.length >= 13) {
      showToast(lang === 'mn' ? 'Дээд тал нь 13 модуль нэмнэ' : 'Maximum of 13 modules allowed');
      return;
    }
    const meta = SHOWCASE_MODULE_CATALOG.find((m) => m.type === newType);
    setDraft((prev) => [
      ...prev,
      {
        id: `psm_${Math.random().toString(36).slice(2, 10)}`,
        moduleType: newType,
        title: lang === 'mn' ? meta?.labelMn || newType : meta?.labelEn || newType,
        config: newType === 'custom_spotlight' ? { headline: 'Aiming for NEXORA Legend', caption: '' } : {},
        sortOrder: prev.length,
        isVisible: true,
      },
    ]);
  };

  const handleMove = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= draft.length) return;
    const next = [...draft];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    setDraft(next.map((m, idx) => ({ ...m, sortOrder: idx })));
  };

  const handleDropOn = (targetIdx: number) => {
    if (dragIdx === null || dragIdx === targetIdx) {
      setDragIdx(null);
      return;
    }
    const next = [...draft];
    const [item] = next.splice(dragIdx, 1);
    next.splice(targetIdx, 0, item);
    setDraft(next.map((m, idx) => ({ ...m, sortOrder: idx })));
    setDragIdx(null);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await apiFetch<{ ok: boolean; modules: ProfileShowcaseModule[] }>('/api/profile/showcase', {
        method: 'PUT',
        body: JSON.stringify({
          modules: draft.map((m) => ({
            id: m.id,
            moduleType: m.moduleType,
            title: m.title,
            config: m.config || {},
            isVisible: m.isVisible,
          })),
        }),
      });
      onSaved(res.modules || draft);
      showToast(lang === 'mn' ? 'Профайл витрин хадгалагдлаа' : 'Profile showcase saved');
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <InteractiveCard tilt={false} className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-bold text-[var(--nx-text)]">
            {lang === 'mn' ? 'Профайл Витрин Засварлагч (13 модуль)' : 'Custom Profile Showcase Editor (13 Modules)'}
          </h3>
          <p className="text-xs text-[var(--nx-muted)]">
            {lang === 'mn'
              ? 'Модулиудыг чирж эсвэл сум товчоор дарааллыг өөрчилж нуух/харуулах боломжтой'
              : 'Drag-and-drop or use arrow buttons to reorder, rename, or toggle showcase modules'}
          </p>
        </div>

        <MagneticButton disabled={saving} onClick={handleSave} className="rounded-lg px-4 py-2 text-xs">
          <Check className="h-3.5 w-3.5" />
          <span>{saving ? '...' : lang === 'mn' ? 'Витрин хадгалах' : 'Save Showcase'}</span>
        </MagneticButton>
      </div>

      {/* Add Module Picker */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] p-3">
        <select
          value={newType}
          onChange={(e) => setNewType(e.target.value as ShowcaseModuleType)}
          className="flex-1 min-w-[200px] rounded-lg border border-[var(--nx-border)] bg-[#080A0F] px-3 py-1.5 text-xs text-[var(--nx-text)]"
        >
          {SHOWCASE_MODULE_CATALOG.map((m) => (
            <option key={m.type} value={m.type}>
              {lang === 'mn' ? m.labelMn : m.labelEn} — {m.descEn}
            </option>
          ))}
        </select>
        <MagneticButton variant="secondary" onClick={handleAddModule} className="rounded-lg px-3 py-1.5 text-xs">
          <Plus className="h-3.5 w-3.5" />
          <span>{lang === 'mn' ? 'Модуль нэмэх' : 'Add Module'}</span>
        </MagneticButton>
      </div>

      {/* Reorderable Modules List */}
      <div className="space-y-2">
        {draft.map((mod, idx) => (
          <div
            key={mod.id}
            draggable
            onDragStart={() => setDragIdx(idx)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => handleDropOn(idx)}
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs transition-colors ${
              dragIdx === idx
                ? 'border-[var(--nx-accent)] bg-[var(--nx-accent)]/10'
                : 'border-[var(--nx-border)] bg-[var(--nx-surface-elevated)]'
            }`}
          >
            <div className="flex items-center gap-2.5 flex-1 min-w-[200px]">
              <GripVertical className="h-4 w-4 text-[var(--nx-muted)] cursor-grab shrink-0" />
              <div className="flex-1 min-w-0 space-y-1">
                <input
                  value={mod.title}
                  onChange={(e) =>
                    setDraft((prev) => prev.map((m, i) => (i === idx ? { ...m, title: e.target.value } : m)))
                  }
                  placeholder={mod.moduleType}
                  className="w-full rounded border border-[var(--nx-border)] bg-[#080A0F] px-2 py-1 text-xs font-semibold text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
                />
                {mod.moduleType === 'custom_spotlight' && (
                  <input
                    value={String(mod.config?.headline || '')}
                    onChange={(e) =>
                      setDraft((prev) =>
                        prev.map((m, i) =>
                          i === idx ? { ...m, config: { ...(m.config || {}), headline: e.target.value } } : m
                        )
                      )
                    }
                    placeholder="Spotlight text..."
                    className="w-full rounded border border-[var(--nx-border)] bg-[#080A0F] px-2 py-1 text-[11px] text-[var(--nx-muted)] focus:border-[var(--nx-accent)] focus:outline-none"
                  />
                )}
              </div>
              <span className="font-mono text-[10px] text-[var(--nx-muted)] hidden sm:inline">{mod.moduleType}</span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) => prev.map((m, i) => (i === idx ? { ...m, isVisible: !m.isVisible } : m)))
                }
                aria-label="Toggle visibility"
                className={`rounded border p-1.5 ${
                  mod.isVisible
                    ? 'border-[#59D98E]/40 text-[#59D98E]'
                    : 'border-[var(--nx-border)] text-[var(--nx-muted)]'
                }`}
              >
                {mod.isVisible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => handleMove(idx, -1)}
                aria-label="Move up"
                className="rounded border border-[var(--nx-border)] p-1.5 text-[var(--nx-muted)] hover:text-white disabled:opacity-30"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={idx === draft.length - 1}
                onClick={() => handleMove(idx, 1)}
                aria-label="Move down"
                className="rounded border border-[var(--nx-border)] p-1.5 text-[var(--nx-muted)] hover:text-white disabled:opacity-30"
              >
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setDraft((prev) => prev.filter((_, i) => i !== idx))}
                aria-label="Remove module"
                className="rounded border border-rose-500/30 p-1.5 text-rose-400 hover:bg-rose-500/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </InteractiveCard>
  );
}

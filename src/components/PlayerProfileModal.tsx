import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Trash2, X, Check } from 'lucide-react';
import {
  ALL_TACTICAL_TAGS,
  DominantHand,
  PositionDefinition,
  TacticalTag,
  TeamPlayerProfile,
} from '../types/aureon';
import {
  compressImageToBase64,
  evaluatePlayerBenchmarks,
  getPrimaryPosition,
} from '../utils/benchmarks';

interface PlayerProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  teamAccountId: string;
  squadId: string;
  squadName: string;
  squadColor: string;
  editingPlayer: TeamPlayerProfile | null;
  positions: PositionDefinition[];
  onSave: (player: TeamPlayerProfile) => void;
}

const HANDS: DominantHand[] = ['Right', 'Left', 'Ambidextrous'];

const GRADE_STYLE = {
  emerald:
    'bg-emerald-50 dark:bg-[#10B981]/15 text-[#059669] dark:text-[#10B981] border-[#059669]/35 dark:border-[#10B981]/35',
  gold: 'bg-amber-50 dark:bg-[#D4AF37]/15 text-[#9A7214] dark:text-[#F3D06B] border-[#B48A1E]/40 dark:border-[#D4AF37]/40',
  red: 'bg-red-50 dark:bg-[#EF4444]/15 text-[#DC2626] dark:text-[#EF4444] border-[#DC2626]/35 dark:border-[#EF4444]/40',
};

export const PlayerProfileModal: React.FC<PlayerProfileModalProps> = ({
  isOpen,
  onClose,
  teamAccountId,
  squadId,
  squadName,
  squadColor,
  editingPlayer,
  positions,
  onSave,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [number, setNumber] = useState<string>('10');
  const [name, setName] = useState<string>('');
  const [primaryPosition, setPrimaryPosition] = useState<string>(positions[1]?.code ?? 'SG');
  const [secondaryPosition, setSecondaryPosition] = useState<string>('');
  const [heightCm, setHeightCm] = useState<string>('196');
  const [dominantHand, setDominantHand] = useState<DominantHand>('Right');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | undefined>(undefined);
  const [ppg, setPpg] = useState<string>('10.0');
  const [fgPct, setFgPct] = useState<string>('46');
  const [threePct, setThreePct] = useState<string>('35');
  const [ftPct, setFtPct] = useState<string>('78');
  const [ast, setAst] = useState<string>('2.0');
  const [tov, setTov] = useState<string>('1.4');
  const [tags, setTags] = useState<TacticalTag[]>([]);
  const [scoutingNote, setScoutingNote] = useState<string>('');
  const [uploadError, setUploadError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setUploadError(null);
    if (editingPlayer) {
      setNumber(String(editingPlayer.number));
      setName(editingPlayer.name);
      setPrimaryPosition(getPrimaryPosition(editingPlayer));
      setSecondaryPosition(editingPlayer.secondaryPosition ?? '');
      setHeightCm(String(editingPlayer.heightCm));
      setDominantHand(editingPlayer.dominantHand);
      setPhotoDataUrl(editingPlayer.photoDataUrl);
      setPpg(String(editingPlayer.stats.ppg));
      setFgPct(String(editingPlayer.stats.fgPct));
      setThreePct(String(editingPlayer.stats.threePct));
      setFtPct(String(editingPlayer.stats.ftPct));
      setAst(String(editingPlayer.stats.ast));
      setTov(String(editingPlayer.stats.tov));
      setTags(editingPlayer.tags);
      setScoutingNote(editingPlayer.scoutingNote ?? '');
    } else {
      setNumber('0');
      setName('');
      setPrimaryPosition(positions[1]?.code ?? positions[0]?.code ?? 'SG');
      setSecondaryPosition('');
      setHeightCm('195');
      setDominantHand('Right');
      setPhotoDataUrl(undefined);
      setPpg('8.5');
      setFgPct('45');
      setThreePct('34');
      setFtPct('76');
      setAst('2.2');
      setTov('1.5');
      setTags([]);
      setScoutingNote('');
    }
  }, [isOpen, editingPlayer, positions]);

  const previewPlayer = useMemo<TeamPlayerProfile>(
    () => ({
      id: editingPlayer?.id ?? 'preview',
      team_account_id: teamAccountId,
      squadId,
      number: Number(number) || 0,
      name: name || 'Player',
      primaryPosition,
      ...(secondaryPosition && secondaryPosition !== primaryPosition
        ? { secondaryPosition }
        : {}),
      position: primaryPosition,
      heightCm: Number(heightCm) || 195,
      dominantHand,
      photoDataUrl,
      stats: {
        ppg: Number(ppg) || 0,
        fgPct: Number(fgPct) || 0,
        threePct: Number(threePct) || 0,
        ftPct: Number(ftPct) || 0,
        ast: Number(ast) || 0,
        tov: Number(tov) || 0,
      },
      tags,
    }),
    [
      editingPlayer,
      teamAccountId,
      squadId,
      number,
      name,
      primaryPosition,
      secondaryPosition,
      heightCm,
      dominantHand,
      photoDataUrl,
      ppg,
      fgPct,
      threePct,
      ftPct,
      ast,
      tov,
      tags,
    ]
  );

  const liveGrades = useMemo(
    () => evaluatePlayerBenchmarks(previewPlayer, positions),
    [previewPlayer, positions]
  );

  if (!isOpen) return null;

  const toggleTag = (tag: TacticalTag) => {
    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    try {
      const compressed = await compressImageToBase64(file, 220, 0.72);
      setPhotoDataUrl(compressed);
    } catch {
      setUploadError('Could not process image. Please try a JPG or PNG.');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) return;

    const cleanSec =
      secondaryPosition && secondaryPosition !== primaryPosition
        ? secondaryPosition
        : undefined;

    const payload: TeamPlayerProfile = {
      id: editingPlayer?.id ?? `pl-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      team_account_id: teamAccountId,
      squadId,
      ...(editingPlayer?.linkedTrackingId ? { linkedTrackingId: editingPlayer.linkedTrackingId } : {}),
      number: Math.max(0, Math.min(99, Math.round(Number(number) || 0))),
      name: trimmedName,
      primaryPosition,
      ...(cleanSec ? { secondaryPosition: cleanSec } : {}),
      position: primaryPosition,
      heightCm: Math.max(150, Math.min(240, Math.round(Number(heightCm) || 195))),
      dominantHand,
      ...(photoDataUrl ? { photoDataUrl } : {}),
      stats: {
        ppg: Math.max(0, Number(ppg) || 0),
        fgPct: Math.max(0, Math.min(100, Number(fgPct) || 0)),
        threePct: Math.max(0, Math.min(100, Number(threePct) || 0)),
        ftPct: Math.max(0, Math.min(100, Number(ftPct) || 0)),
        ast: Math.max(0, Number(ast) || 0),
        tov: Math.max(0, Number(tov) || 0),
      },
      tags,
      scoutingNote: scoutingNote.trim(),
    };

    onSave(payload);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 dark:bg-black/75 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.12] rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-display font-bold text-slate-900 dark:text-white">
              {editingPlayer ? 'Edit Player Profile' : 'Add Player Profile'}
            </h2>
            <p className="text-xs text-slate-600 dark:text-neutral-400 mt-0.5">{squadName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
            aria-label="Close player modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto p-5 space-y-5 text-xs">
          {/* Portrait Upload + Core Identity */}
          <div className="flex flex-col sm:flex-row gap-5 items-start">
            <div className="flex flex-col items-center gap-2 shrink-0">
              <div
                className="w-20 h-20 rounded-full overflow-hidden flex items-center justify-center border-2 bg-slate-100 dark:bg-[#0E0F12]"
                style={{
                  borderColor: squadColor,
                }}
              >
                {photoDataUrl ? (
                  <img
                    src={photoDataUrl}
                    alt={name || 'Player portrait'}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="font-mono font-bold text-2xl text-slate-800 dark:text-white">
                    #{number || '0'}
                  </span>
                )}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={(e) => void handlePhotoChange(e)}
                className="hidden"
              />

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-amber-50 dark:bg-[#0E0F12] border border-[#B48A1E]/40 dark:border-white/[0.12] text-[#9A7214] dark:text-[#F3D06B] hover:border-[#B48A1E] dark:hover:border-[#D4AF37] cursor-pointer whitespace-nowrap"
                >
                  <Camera className="w-3 h-3" />
                  {photoDataUrl ? 'Change' : 'Upload Photo'}
                </button>
                {photoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setPhotoDataUrl(undefined)}
                    title="Remove photo"
                    className="p-1 rounded-md bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-500 dark:text-neutral-400 hover:text-[#DC2626] dark:hover:text-[#EF4444] cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
              {uploadError && <span className="text-[10px] text-[#DC2626] dark:text-[#EF4444]">{uploadError}</span>}
            </div>

            <div className="flex-1 grid grid-cols-2 sm:grid-cols-3 gap-3 w-full">
              <label className="space-y-1 col-span-2">
                <span className="text-slate-600 dark:text-neutral-400">Full Name *</span>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Marko Petrovic"
                  className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-600 dark:text-neutral-400">Jersey #</span>
                <input
                  type="number"
                  min={0}
                  max={99}
                  required
                  value={number}
                  onChange={(e) => setNumber(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-600 dark:text-neutral-400">Primary Position *</span>
                <select
                  required
                  value={primaryPosition}
                  onChange={(e) => setPrimaryPosition(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                >
                  {positions.map((pos) => (
                    <option key={pos.id} value={pos.code}>
                      {pos.code} — {pos.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-600 dark:text-neutral-400">Secondary Position</span>
                <select
                  value={secondaryPosition}
                  onChange={(e) => setSecondaryPosition(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                >
                  <option value="">None</option>
                  {positions
                    .filter((pos) => pos.code !== primaryPosition)
                    .map((pos) => (
                      <option key={pos.id} value={pos.code}>
                        {pos.code} — {pos.name}
                      </option>
                    ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-600 dark:text-neutral-400">Height (cm)</span>
                <input
                  type="number"
                  min={150}
                  max={240}
                  value={heightCm}
                  onChange={(e) => setHeightCm(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                />
              </label>

              <label className="space-y-1 col-span-2 sm:col-span-3">
                <span className="text-slate-600 dark:text-neutral-400">Dominant Hand</span>
                <select
                  value={dominantHand}
                  onChange={(e) => setDominantHand(e.target.value as DominantHand)}
                  className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                >
                  {HANDS.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          {/* Core Stats + Live Position-Relative Benchmark Preview */}
          <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-white/[0.06]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-display font-semibold text-slate-900 dark:text-white">
                Core Stats (Graded by Primary: {primaryPosition})
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {liveGrades.map((g) => (
                  <span
                    key={g.metric}
                    className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${GRADE_STYLE[g.grade]}`}
                  >
                    {g.metric}: {g.label}
                  </span>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
              {[
                { label: 'PPG', value: ppg, set: setPpg, step: '0.1' },
                { label: 'FG%', value: fgPct, set: setFgPct, step: '0.1' },
                { label: '3P%', value: threePct, set: setThreePct, step: '0.1' },
                { label: 'FT%', value: ftPct, set: setFtPct, step: '0.1' },
                { label: 'AST', value: ast, set: setAst, step: '0.1' },
                { label: 'TOV', value: tov, set: setTov, step: '0.1' },
              ].map((stat) => (
                <label key={stat.label} className="space-y-1">
                  <span className="text-slate-600 dark:text-neutral-400 text-[11px]">{stat.label}</span>
                  <input
                    type="number"
                    step={stat.step}
                    min={0}
                    value={stat.value}
                    onChange={(e) => stat.set(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-2.5 py-1.5 font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Multi-Select Tactical Tags */}
          <div className="space-y-2 pt-4 border-t border-slate-200 dark:border-white/[0.06]">
            <span className="font-display font-semibold text-slate-900 dark:text-white block">Tactical Tags</span>
            <div className="flex flex-wrap gap-1.5">
              {ALL_TACTICAL_TAGS.map((tag) => {
                const active = tags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#C59B27] dark:bg-[#D4AF37] border-[#B48A1E] dark:border-[#F3D06B] text-[#0E0F12] font-semibold'
                        : 'bg-slate-50 dark:bg-[#0E0F12] border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-300 hover:border-slate-400 dark:hover:border-white/25'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scouting Note */}
          <label className="block space-y-1 pt-2">
            <span className="text-slate-600 dark:text-neutral-400">Scouting Note</span>
            <textarea
              rows={2}
              value={scoutingNote}
              onChange={(e) => setScoutingNote(e.target.value)}
              placeholder="Tendencies, counter reads, late-game target notes..."
              className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37] resize-none"
            />
          </label>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-white/[0.06]">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              {editingPlayer ? 'Save Changes' : 'Add Player'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

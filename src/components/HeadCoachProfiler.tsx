import React, { useRef, useState } from 'react';
import {
  Camera,
  Pencil,
  Check,
  X,
  Plus,
  Trash2,
  Play,
  ShieldAlert,
  Clock,
  Target,
  Zap,
} from 'lucide-react';
import {
  DefensiveCoverage,
  HeadCoachProfile,
  OpponentTeamProfile,
  TendencyPlayLink,
} from '../types/aureon';
import { formatCoverageLabel, formatSetLabel } from '../utils/analytics';
import { compressImageToBase64 } from '../utils/benchmarks';

interface HeadCoachProfilerProps {
  opponent: OpponentTeamProfile;
  onUpdateCoach: (opponentId: string, coach: HeadCoachProfile) => void;
  onJumpToSetClips: (setFilter: string, coverageFilter?: DefensiveCoverage) => void;
}

const AVAILABLE_SETS = ['Horns_Right', 'Spain_PnR', 'Delay_Split', 'Empty_Corner', 'Transition'];
const AVAILABLE_COVERAGES: (DefensiveCoverage | '')[] = [
  '',
  'Hard_Hedge',
  'Drop',
  'Switch',
  'ICE',
  'Blitz',
];

export const HeadCoachProfiler: React.FC<HeadCoachProfilerProps> = ({
  opponent,
  onUpdateCoach,
  onJumpToSetClips,
}) => {
  const coach = opponent.headCoach;
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [isEditingMeta, setIsEditingMeta] = useState<boolean>(false);

  // Editable form copies
  const [name, setName] = useState<string>(coach.name);
  const [systemStyle, setSystemStyle] = useState<string>(coach.systemStyle);
  const [pressPct, setPressPct] = useState<string>(String(coach.fullCourtPressPct));
  const [zoneTriggers, setZoneTriggers] = useState<string>(coach.zoneVsManTriggers);
  const [toThreshold, setToThreshold] = useState<string>(coach.timeoutThreshold);
  const [foulUpThree, setFoulUpThree] = useState<string>(coach.foulUpThreeRule);
  const [eogStyle, setEogStyle] = useState<string>(coach.endOfGameStyle);

  // New linked play form
  const [addingCategory, setAddingCategory] = useState<'ATO' | 'SLOB_BLOB' | null>(null);
  const [playLabel, setPlayLabel] = useState<string>('');
  const [playType, setPlayType] = useState<'ATO' | 'SLOB' | 'BLOB'>('ATO');
  const [playSet, setPlaySet] = useState<string>('Horns_Right');
  const [playCov, setPlayCov] = useState<DefensiveCoverage | ''>('');
  const [playNote, setPlayNote] = useState<string>('');

  const startEdit = () => {
    setName(coach.name);
    setSystemStyle(coach.systemStyle);
    setPressPct(String(coach.fullCourtPressPct));
    setZoneTriggers(coach.zoneVsManTriggers);
    setToThreshold(coach.timeoutThreshold);
    setFoulUpThree(coach.foulUpThreeRule);
    setEogStyle(coach.endOfGameStyle);
    setIsEditingMeta(true);
  };

  const saveMeta = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateCoach(opponent.id, {
      ...coach,
      name: name.trim() || coach.name,
      systemStyle: systemStyle.trim(),
      fullCourtPressPct: Math.max(0, Math.min(100, Math.round(Number(pressPct) || 0))),
      zoneVsManTriggers: zoneTriggers.trim(),
      timeoutThreshold: toThreshold.trim(),
      foulUpThreeRule: foulUpThree.trim(),
      endOfGameStyle: eogStyle.trim(),
    });
    setIsEditingMeta(false);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageToBase64(file, 220, 0.72);
      onUpdateCoach(opponent.id, { ...coach, photoDataUrl: compressed });
    } catch {
      // Silently ignore invalid images
    }
  };

  const handleAddPlayLink = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = playLabel.trim();
    if (!trimmed) return;

    const entry: TendencyPlayLink = {
      id: `tpl-${Date.now()}`,
      label: trimmed,
      category: addingCategory === 'ATO' ? 'ATO' : playType === 'ATO' ? 'SLOB' : playType,
      setFilter: playSet,
      ...(playCov ? { coverageFilter: playCov } : {}),
      note: playNote.trim() || `Tagged scouting play linked to ${formatSetLabel(playSet)}.`,
    };

    if (addingCategory === 'ATO') {
      onUpdateCoach(opponent.id, {
        ...coach,
        atoFavorites: [...coach.atoFavorites, entry],
      });
    } else {
      onUpdateCoach(opponent.id, {
        ...coach,
        slobBlobSets: [...coach.slobBlobSets, entry],
      });
    }

    setPlayLabel('');
    setPlayNote('');
    setPlayCov('');
    setAddingCategory(null);
  };

  const handleDeletePlayLink = (listKey: 'atoFavorites' | 'slobBlobSets', id: string) => {
    onUpdateCoach(opponent.id, {
      ...coach,
      [listKey]: coach[listKey].filter((item) => item.id !== id),
    });
  };

  const coachInitials = coach.name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const renderPlayCard = (
    item: TendencyPlayLink,
    listKey: 'atoFavorites' | 'slobBlobSets'
  ) => (
    <div
      key={item.id}
      className="bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] hover:border-[#B48A1E]/55 dark:hover:border-[#D4AF37]/45 rounded-xl p-4 space-y-2.5 transition-colors"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-[#D4AF37]/15 border border-[#B48A1E]/35 dark:border-[#D4AF37]/35 text-[10px] font-mono font-bold text-[#9A7214] dark:text-[#F3D06B]">
              {item.category}
            </span>
            <h4 className="text-sm font-display font-bold text-slate-900 dark:text-white truncate">{item.label}</h4>
          </div>
          <div className="text-[11px] font-mono text-slate-600 dark:text-neutral-400 mt-1">
            Set: <span className="text-slate-900 dark:text-white font-semibold">{formatSetLabel(item.setFilter)}</span>
            {item.coverageFilter && (
              <>
                <span className="mx-1.5 text-slate-300 dark:text-white/20">·</span>
                vs <span className="text-slate-900 dark:text-white font-semibold">{formatCoverageLabel(item.coverageFilter)}</span>
              </>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => handleDeletePlayLink(listKey, item.id)}
          className="p-1 text-slate-400 dark:text-neutral-500 hover:text-[#DC2626] dark:hover:text-[#EF4444] cursor-pointer shrink-0"
          aria-label={`Delete ${item.label}`}
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      <p className="text-xs text-slate-600 dark:text-neutral-400 leading-relaxed">{item.note}</p>

      <div className="pt-1 flex items-center justify-end">
        <button
          type="button"
          onClick={() => onJumpToSetClips(item.setFilter, item.coverageFilter)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 dark:bg-[#D4AF37]/15 border border-[#B48A1E]/45 dark:border-[#D4AF37]/45 text-[#9A7214] dark:text-[#F3D06B] hover:bg-[#C59B27] dark:hover:bg-[#D4AF37] hover:text-[#0E0F12] transition-colors whitespace-nowrap cursor-pointer"
        >
          <Play className="w-3 h-3 fill-current" />
          Open Matching Clips on 2D Court
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Head Coach Identity Banner */}
      <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] shadow-xs dark:shadow-none rounded-xl p-5">
        {!isEditingMeta ? (
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="flex items-center gap-4">
              <div className="relative group shrink-0">
                <div
                  className="w-18 h-18 rounded-full overflow-hidden flex items-center justify-center border-2 bg-slate-100 dark:bg-[#0E0F12]"
                  style={{ borderColor: opponent.primaryColor }}
                >
                  {coach.photoDataUrl ? (
                    <img
                      src={coach.photoDataUrl}
                      alt={coach.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="font-display font-bold text-xl text-slate-800 dark:text-white">
                      {coachInitials}
                    </span>
                  )}
                </div>
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handlePhotoUpload(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                  title="Upload coach portrait"
                  className="absolute -bottom-1 -right-1 p-1.5 rounded-full bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] shadow cursor-pointer"
                >
                  <Camera className="w-3 h-3" />
                </button>
              </div>

              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="px-2 py-0.5 rounded text-[10px] font-mono font-bold text-white"
                    style={{ backgroundColor: opponent.primaryColor }}
                  >
                    {opponent.code}
                  </span>
                  <span className="text-xs text-slate-600 dark:text-neutral-400">{opponent.name} · Head Coach</span>
                </div>
                <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white">{coach.name}</h2>
                <p className="text-xs text-[#9A7214] dark:text-[#F3D06B] font-medium">{coach.systemStyle}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={startEdit}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.12] text-slate-700 dark:text-neutral-200 hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/50 hover:text-[#9A7214] dark:hover:text-[#F3D06B] transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start md:self-center"
            >
              <Pencil className="w-3.5 h-3.5" />
              Edit Coach Profile
            </button>
          </div>
        ) : (
          <form onSubmit={saveMeta} className="space-y-4 text-xs">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-white/[0.06]">
              <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                Edit Head Coach Profile — {opponent.name}
              </h3>
              <button
                type="button"
                onClick={() => setIsEditingMeta(false)}
                className="text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="space-y-1">
                <span className="text-slate-600 dark:text-neutral-400">Coach Name</span>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-600 dark:text-neutral-400">System Style</span>
                <input
                  type="text"
                  value={systemStyle}
                  onChange={(e) => setSystemStyle(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-600 dark:text-neutral-400">Full-Court Press / Trap Frequency (%)</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={pressPct}
                  onChange={(e) => setPressPct(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                />
              </label>

              <label className="space-y-1 md:col-span-3">
                <span className="text-slate-600 dark:text-neutral-400">Zone vs. Man Triggers</span>
                <input
                  type="text"
                  value={zoneTriggers}
                  onChange={(e) => setZoneTriggers(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-600 dark:text-neutral-400">Timeout Run-Stopper Threshold</span>
                <input
                  type="text"
                  value={toThreshold}
                  onChange={(e) => setToThreshold(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-600 dark:text-neutral-400">End-of-Game: Foul-up-3 Rule</span>
                <input
                  type="text"
                  value={foulUpThree}
                  onChange={(e) => setFoulUpThree(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-600 dark:text-neutral-400">End-of-Game: ISO vs. Set</span>
                <input
                  type="text"
                  value={eogStyle}
                  onChange={(e) => setEogStyle(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-white/[0.06]">
              <button
                type="button"
                onClick={() => setIsEditingMeta(false)}
                className="px-3 py-1.5 rounded-lg text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                Save Coach Profile
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Strategic Trigger Cards */}
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] shadow-xs dark:shadow-none rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-600 dark:text-neutral-400">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Zap className="w-3.5 h-3.5 text-[#DC2626] dark:text-[#EF4444]" />
              Full-Court Press / Trap
            </span>
            <span className="font-mono font-bold text-[#9A7214] dark:text-[#F3D06B] tabular-nums">
              {coach.fullCourtPressPct}%
            </span>
          </div>
          <div className="h-2 rounded-full bg-slate-100 dark:bg-[#0E0F12] overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#C59B27] to-[#DC2626] dark:from-[#D4AF37] dark:to-[#EF4444]"
              style={{ width: `${Math.min(100, coach.fullCourtPressPct)}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-600 dark:text-neutral-400">
            {coach.fullCourtPressPct >= 30
              ? 'High pressure risk — rehearse primary press-break outlets.'
              : coach.fullCourtPressPct >= 15
              ? 'Selective situational traps after made baskets.'
              : 'Conservative retreat — rarely presses full court.'}
          </p>
        </div>

        <div className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] shadow-xs dark:shadow-none rounded-xl p-4 space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-neutral-400">
            <ShieldAlert className="w-3.5 h-3.5 text-[#B48A1E] dark:text-[#D4AF37]" />
            Zone vs. Man Triggers
          </div>
          <p className="text-xs text-slate-800 dark:text-neutral-200 leading-relaxed">{coach.zoneVsManTriggers}</p>
        </div>

        <div className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] shadow-xs dark:shadow-none rounded-xl p-4 space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-neutral-400">
            <Clock className="w-3.5 h-3.5 text-[#059669] dark:text-[#10B981]" />
            Timeout Run-Stopper
          </div>
          <p className="text-xs text-slate-800 dark:text-neutral-200 leading-relaxed">{coach.timeoutThreshold}</p>
        </div>

        <div className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] shadow-xs dark:shadow-none rounded-xl p-4 space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-neutral-400">
            <Target className="w-3.5 h-3.5 text-[#B48A1E] dark:text-[#F3D06B]" />
            End-of-Game Rules
          </div>
          <p className="text-[11px] text-slate-800 dark:text-neutral-200 leading-relaxed">
            <span className="text-[#9A7214] dark:text-[#F3D06B] font-semibold">Foul-up-3:</span> {coach.foulUpThreeRule}
          </p>
          <p className="text-[11px] text-slate-700 dark:text-neutral-300 leading-relaxed">
            <span className="text-[#059669] dark:text-[#10B981] font-semibold">Action:</span> {coach.endOfGameStyle}
          </p>
        </div>
      </section>

      {/* Inline Add Tendency Play Modal/Panel */}
      {addingCategory && (
        <section className="bg-white dark:bg-[#18191D] border border-[#B48A1E]/50 dark:border-[#D4AF37]/45 shadow-sm dark:shadow-none rounded-xl p-5">
          <form onSubmit={handleAddPlayLink} className="space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                {addingCategory === 'ATO' ? 'Add ATO Favorite Play' : 'Add SLOB / BLOB Set'}
              </h3>
              <button
                type="button"
                onClick={() => setAddingCategory(null)}
                className="text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <label className="space-y-1 lg:col-span-2">
                <span className="text-slate-600 dark:text-neutral-400">Play Name</span>
                <input
                  type="text"
                  required
                  value={playLabel}
                  onChange={(e) => setPlayLabel(e.target.value)}
                  placeholder="e.g. Horns Elbow Twist ATO"
                  className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                />
              </label>

              {addingCategory === 'SLOB_BLOB' && (
                <label className="space-y-1">
                  <span className="text-slate-600 dark:text-neutral-400">Type</span>
                  <select
                    value={playType}
                    onChange={(e) => setPlayType(e.target.value as 'SLOB' | 'BLOB')}
                    className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                  >
                    <option value="SLOB">SLOB (Sideline)</option>
                    <option value="BLOB">BLOB (Baseline)</option>
                  </select>
                </label>
              )}

              <label className="space-y-1">
                <span className="text-slate-600 dark:text-neutral-400">Linked Tagged Set</span>
                <select
                  value={playSet}
                  onChange={(e) => setPlaySet(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                >
                  {AVAILABLE_SETS.map((s) => (
                    <option key={s} value={s}>
                      {formatSetLabel(s)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-600 dark:text-neutral-400">Optional Coverage Filter</span>
                <select
                  value={playCov}
                  onChange={(e) => setPlayCov(e.target.value as DefensiveCoverage | '')}
                  className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                >
                  {AVAILABLE_COVERAGES.map((c) => (
                    <option key={c || 'ALL'} value={c}>
                      {c ? formatCoverageLabel(c) : 'Any Coverage'}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 sm:col-span-2 lg:col-span-4">
                <span className="text-slate-600 dark:text-neutral-400">Scouting Note</span>
                <input
                  type="text"
                  value={playNote}
                  onChange={(e) => setPlayNote(e.target.value)}
                  placeholder="Describe the primary read and counter..."
                  className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddingCategory(null)}
                className="px-3 py-1.5 text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] cursor-pointer"
              >
                Add Linked Play
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Linked ATO Favorites & SLOB/BLOB Sets */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] shadow-xs dark:shadow-none rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-white/[0.06]">
            <div>
              <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                ATO (After Timeout) Favorites
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-neutral-400">
                Click any tendency to open its matching possessions on the 2D court
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setAddingCategory('ATO');
                setPlayType('ATO');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-amber-50 dark:bg-[#D4AF37]/15 border border-[#B48A1E]/45 dark:border-[#D4AF37]/45 text-[#9A7214] dark:text-[#F3D06B] hover:bg-[#C59B27] dark:hover:bg-[#D4AF37] hover:text-[#0E0F12] cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3 h-3" />
              Add ATO
            </button>
          </div>
          <div className="space-y-3">
            {coach.atoFavorites.length === 0 ? (
              <div className="text-xs text-slate-500 dark:text-neutral-500 text-center py-6">
                No ATO favorites added yet.
              </div>
            ) : (
              coach.atoFavorites.map((item) => renderPlayCard(item, 'atoFavorites'))
            )}
          </div>
        </section>

        <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] shadow-xs dark:shadow-none rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-white/[0.06]">
            <div>
              <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">SLOB &amp; BLOB Sets</h3>
              <p className="text-[11px] text-slate-600 dark:text-neutral-400">
                Sideline and baseline out-of-bounds triggers linked to tracked film
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setAddingCategory('SLOB_BLOB');
                setPlayType('SLOB');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-amber-50 dark:bg-[#D4AF37]/15 border border-[#B48A1E]/45 dark:border-[#D4AF37]/45 text-[#9A7214] dark:text-[#F3D06B] hover:bg-[#C59B27] dark:hover:bg-[#D4AF37] hover:text-[#0E0F12] cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3 h-3" />
              Add SLOB/BLOB
            </button>
          </div>
          <div className="space-y-3">
            {coach.slobBlobSets.length === 0 ? (
              <div className="text-xs text-slate-500 dark:text-neutral-500 text-center py-6">
                No SLOB/BLOB sets added yet.
              </div>
            ) : (
              coach.slobBlobSets.map((item) => renderPlayCard(item, 'slobBlobSets'))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};

import React, { useState } from 'react';
import { FolderPlus, X, Check, FolderArchive, Plus } from 'lucide-react';
import { Possession, RepoBin, RepoClipItem, TeamAccount } from '../types/aureon';
import { formatCoverageLabel, formatGameClock, formatSetLabel } from '../utils/analytics';

interface SaveToBinModalProps {
  possession: Possession | null;
  teamAccount: TeamAccount;
  bins: RepoBin[];
  repoClips: RepoClipItem[];
  onClose: () => void;
  onSaveToBin: (binId: string, possessionId: string, note: string) => void;
  onCreateBin: (name: string, folderId: string | null) => RepoBin;
}

export const SaveToBinModal: React.FC<SaveToBinModalProps> = ({
  possession,
  teamAccount,
  bins,
  repoClips,
  onClose,
  onSaveToBin,
  onCreateBin,
}) => {
  const [selectedBinId, setSelectedBinId] = useState<string>(bins[0]?.id ?? '');
  const [note, setNote] = useState<string>('');
  const [newBinName, setNewBinName] = useState<string>('');
  const [creatingBin, setCreatingBin] = useState<boolean>(false);

  if (!possession) return null;

  const existingBinIds = new Set(
    repoClips
      .filter((c) => c.team_account_id === teamAccount.id && c.possession_id === possession.id)
      .map((c) => c.bin_id)
  );

  const effectiveBinId = bins.some((b) => b.id === selectedBinId)
    ? selectedBinId
    : bins[0]?.id ?? '';

  const handleQuickCreateBin = () => {
    const trimmed = newBinName.trim();
    if (!trimmed) return;
    const created = onCreateBin(trimmed, null);
    setSelectedBinId(created.id);
    setNewBinName('');
    setCreatingBin(false);
  };

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveBinId) return;
    onSaveToBin(effectiveBinId, possession.id, note.trim());
    setNote('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 dark:bg-black/75 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.12] rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <FolderArchive className="w-4 h-4 text-[#B48A1E] dark:text-[#F3D06B] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                Save Clip to Bin
              </h2>
              <p className="text-[11px] font-mono text-slate-600 dark:text-neutral-400 truncate">
                {possession.id} · Q{possession.period} {formatGameClock(possession.game_clock_ms)} ·{' '}
                {formatSetLabel(possession.detected_set)} / {formatCoverageLabel(possession.defensive_coverage)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.05] cursor-pointer shrink-0"
            aria-label="Close save to bin dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="p-5 space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-neutral-300">
                Select {teamAccount.code} Bin
              </span>
              <button
                type="button"
                onClick={() => setCreatingBin((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#9A7214] dark:text-[#F3D06B] hover:underline cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                {creatingBin ? 'Cancel' : 'New Bin'}
              </button>
            </div>

            {creatingBin && (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newBinName}
                  onChange={(e) => setNewBinName(e.target.value)}
                  placeholder="e.g. Q4 Endgame ATOs"
                  autoFocus
                  className="flex-1 bg-slate-50 dark:bg-[#0E0F12] border border-[#B48A1E]/45 dark:border-[#D4AF37]/45 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#F3D06B]"
                />
                <button
                  type="button"
                  onClick={handleQuickCreateBin}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add
                </button>
              </div>
            )}

            <div className="max-h-48 overflow-y-auto space-y-1 pr-0.5">
              {bins.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-600 dark:text-neutral-400 bg-slate-50 dark:bg-[#0E0F12] rounded-lg border border-dashed border-slate-300 dark:border-white/[0.1]">
                  No bins yet. Create one above to start organizing clips.
                </div>
              ) : (
                bins.map((bin) => {
                  const isSelected = bin.id === effectiveBinId;
                  const alreadyIn = existingBinIds.has(bin.id);
                  const clipCount = repoClips.filter(
                    (c) => c.team_account_id === teamAccount.id && c.bin_id === bin.id
                  ).length;

                  return (
                    <button
                      key={bin.id}
                      type="button"
                      onClick={() => setSelectedBinId(bin.id)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-xs border transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-amber-50 dark:bg-[#D4AF37]/15 border-[#B48A1E] dark:border-[#F3D06B] text-slate-900 dark:text-white'
                          : 'bg-slate-50 dark:bg-[#0E0F12] border-slate-200 dark:border-white/[0.07] text-slate-700 dark:text-neutral-300 hover:border-slate-300 dark:hover:border-white/20'
                      }`}
                    >
                      <span className="font-medium truncate">{bin.name}</span>
                      <span className="inline-flex items-center gap-2 shrink-0 text-[11px] font-mono tabular-nums">
                        {alreadyIn && (
                          <span className="text-[#059669] dark:text-[#10B981] inline-flex items-center gap-0.5">
                            <Check className="w-3 h-3" />
                            Saved
                          </span>
                        )}
                        <span className="text-slate-500 dark:text-neutral-500">{clipCount}</span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <label className="block space-y-1.5 text-xs">
            <span className="font-medium text-slate-700 dark:text-neutral-300">
              Coaching Note (optional)
            </span>
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Show weak-side low-man earlier on roll..."
              className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37] resize-none"
            />
          </label>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-white/[0.06]">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!effectiveBinId}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] disabled:opacity-40 transition-colors cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              Save to Bin
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileJson,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { OpponentTeamProfile, TeamAccount } from '../types/aureon';
import {
  FibaImportResult,
  parseFibaLiveStatsJson,
  SAMPLE_FIBA_LIVESTATS_JSON,
} from '../utils/fibaLiveStatsParser';

interface FibaJsonImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  teamAccount: TeamAccount;
  targetOpponent: OpponentTeamProfile | null;
  onImportConfirm: (result: FibaImportResult, replaceExistingImported: boolean) => void;
}

export const FibaJsonImportModal: React.FC<FibaJsonImportModalProps> = ({
  isOpen,
  onClose,
  teamAccount,
  targetOpponent,
  onImportConfirm,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [rawJson, setRawJson] = useState<string>('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [replaceImported, setReplaceImported] = useState<boolean>(true);
  const [importedSuccess, setImportedSuccess] = useState<boolean>(false);

  const parseOutcome = useMemo<{
    result: FibaImportResult | null;
    error: string | null;
  }>(() => {
    const trimmed = rawJson.trim();
    if (!trimmed) return { result: null, error: null };
    try {
      const res = parseFibaLiveStatsJson(
        trimmed,
        teamAccount,
        targetOpponent?.id ?? `opp-team-fiba-${teamAccount.id}`
      );
      return { result: res, error: null };
    } catch (err) {
      return {
        result: null,
        error: err instanceof Error ? err.message : 'Unable to parse FIBA LiveStats JSON.',
      };
    }
  }, [rawJson, teamAccount, targetOpponent]);

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setImportedSuccess(false);
    const reader = new FileReader();
    reader.onload = () => {
      setRawJson(String(reader.result ?? ''));
    };
    reader.readAsText(file);
  };

  const handleLoadSample = () => {
    const sample = {
      ...SAMPLE_FIBA_LIVESTATS_JSON,
      tm: {
        ...SAMPLE_FIBA_LIVESTATS_JSON.tm,
        '1': {
          ...SAMPLE_FIBA_LIVESTATS_JSON.tm['1'],
          name: teamAccount.name,
          code: teamAccount.code,
        },
        '2': {
          ...SAMPLE_FIBA_LIVESTATS_JSON.tm['2'],
          name: targetOpponent?.name ?? 'Valkyrie Belgrade',
          code: targetOpponent?.code ?? 'VLK',
        },
      },
    };
    setFileName('sample_fiba_livestats_match.json');
    setRawJson(JSON.stringify(sample, null, 2));
    setImportedSuccess(false);
  };

  const handleConfirm = () => {
    if (!parseOutcome.result) return;
    onImportConfirm(parseOutcome.result, replaceImported);
    setImportedSuccess(true);
    setTimeout(() => {
      setImportedSuccess(false);
      onClose();
    }, 350);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 dark:bg-black/75 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.12] rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-[#D4AF37]/15 border border-[#B48A1E]/40 dark:border-[#D4AF37]/35 flex items-center justify-center text-[#9A7214] dark:text-[#F3D06B]">
              <FileJson className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-display font-bold text-slate-900 dark:text-white">
                FIBA LiveStats / PBP JSON Importer
              </h2>
              <p className="text-xs text-slate-600 dark:text-neutral-400">
                Ingest standard{' '}
                <span className="font-mono text-slate-800 dark:text-neutral-300">tm</span>,{' '}
                <span className="font-mono text-slate-800 dark:text-neutral-300">pl</span>, and{' '}
                <span className="font-mono text-slate-800 dark:text-neutral-300">pbp</span> match
                feeds into {teamAccount.name}.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
            aria-label="Close FIBA importer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto text-xs">
          {/* Quick Action Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg font-semibold bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.12] text-slate-900 dark:text-white hover:border-[#B48A1E]/60 dark:hover:border-[#D4AF37]/60 transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-[#9A7214] dark:text-[#F3D06B]" />
                Upload .JSON File
              </button>

              <button
                type="button"
                onClick={handleLoadSample}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg font-semibold bg-amber-50 dark:bg-[#D4AF37]/15 border border-[#B48A1E]/45 dark:border-[#D4AF37]/45 text-[#9A7214] dark:text-[#F3D06B] hover:bg-amber-100 dark:hover:bg-[#D4AF37]/25 transition-colors cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Load Sample FIBA Match JSON
              </button>
            </div>

            {fileName && (
              <span className="font-mono text-[11px] text-slate-600 dark:text-neutral-400 truncate max-w-[200px]">
                {fileName}
              </span>
            )}
          </div>

          {/* Raw JSON Textarea */}
          <label className="block space-y-1.5">
            <span className="text-slate-700 dark:text-neutral-400 font-medium">
              Raw FIBA LiveStats JSON Payload
            </span>
            <textarea
              rows={9}
              value={rawJson}
              onChange={(e) => {
                setRawJson(e.target.value);
                setImportedSuccess(false);
              }}
              placeholder='Paste FIBA LiveStats JSON here: { "tm": { "1": {...}, "2": {...} }, "pbp": [ ... ] }'
              className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-xl px-3.5 py-2.5 font-mono text-[11px] text-slate-900 dark:text-neutral-200 placeholder:text-slate-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37] resize-y"
            />
          </label>

          {/* Live Validation / Preview Box */}
          {parseOutcome.error && (
            <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-red-50 dark:bg-[#EF4444]/10 border border-[#DC2626]/35 dark:border-[#EF4444]/35 text-[#DC2626] dark:text-[#EF4444]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">Parse Error</div>
                <div className="text-[11px] text-red-700 dark:text-red-200/90 mt-0.5">
                  {parseOutcome.error}
                </div>
              </div>
            </div>
          )}

          {parseOutcome.result && (
            <div className="bg-emerald-50/60 dark:bg-[#0E0F12] border border-[#059669]/35 dark:border-[#10B981]/35 rounded-xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#059669] dark:text-[#10B981]">
                  <CheckCircle2 className="w-4 h-4" />
                  Valid FIBA LiveStats Feed Detected
                </span>
                <span className="font-mono text-[11px] text-slate-600 dark:text-neutral-400">
                  {parseOutcome.result.homeTeamName} vs. {parseOutcome.result.awayTeamName}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums">
                <div className="bg-white dark:bg-[#18191D] rounded-lg px-2.5 py-2 border border-slate-200 dark:border-white/[0.06]">
                  <div className="text-[10px] text-slate-500 dark:text-neutral-500">
                    Client Roster
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    {parseOutcome.result.clientPlayers.length} players
                  </div>
                </div>
                <div className="bg-white dark:bg-[#18191D] rounded-lg px-2.5 py-2 border border-slate-200 dark:border-white/[0.06]">
                  <div className="text-[10px] text-slate-500 dark:text-neutral-500">
                    Opponent Roster
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    {parseOutcome.result.opponentPlayers.length} players
                  </div>
                </div>
                <div className="bg-white dark:bg-[#18191D] rounded-lg px-2.5 py-2 border border-slate-200 dark:border-white/[0.06]">
                  <div className="text-[10px] text-slate-500 dark:text-neutral-500">
                    PBP Possessions
                  </div>
                  <div className="text-sm font-bold text-[#9A7214] dark:text-[#F3D06B]">
                    {parseOutcome.result.possessions.length} events
                  </div>
                </div>
                <div className="bg-white dark:bg-[#18191D] rounded-lg px-2.5 py-2 border border-slate-200 dark:border-white/[0.06]">
                  <div className="text-[10px] text-slate-500 dark:text-neutral-500">
                    Charted Shots
                  </div>
                  <div className="text-sm font-bold text-[#059669] dark:text-[#10B981]">
                    {parseOutcome.result.shotCount} FGA
                  </div>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-[11px] text-slate-700 dark:text-neutral-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={replaceImported}
                  onChange={(e) => setReplaceImported(e.target.checked)}
                  className="accent-[#B48A1E] dark:accent-[#D4AF37]"
                />
                Replace previously imported FIBA PBP possessions for this workspace
              </label>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-white/[0.08] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!parseOutcome.result}
            onClick={handleConfirm}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {importedSuccess ? 'Imported!' : 'Import Into Workspace'}
          </button>
        </div>
      </div>
    </div>
  );
};

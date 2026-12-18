import React, { useState } from 'react';
import { X, Building2 } from 'lucide-react';
import { TeamAccount } from '../types/aureon';

interface CreateTeamModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreate: (account: TeamAccount) => void;
}

const COLOR_PRESETS = [
  { label: 'Crimson Red', value: '#EF4444' },
  { label: 'Pro Teal', value: '#26B6B1' },
  { label: 'Royal Blue', value: '#3B82F6' },
  { label: 'Emerald', value: '#10B981' },
  { label: 'Amber Gold', value: '#D4AF37' },
  { label: 'Sunset Orange', value: '#F97316' },
];

export const CreateTeamModal: React.FC<CreateTeamModalProps> = ({
  isOpen,
  onClose,
  onCreate,
}) => {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#3B82F6');
  const [coachName, setCoachName] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedCode = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
    const trimmedCoach = coachName.trim();

    if (!trimmedName) {
      setError('Enter a team account name.');
      return;
    }
    if (trimmedCode.length < 2) {
      setError('Enter a 2 to 3-letter team code (e.g. FRA, BOS).');
      return;
    }

    const newAccount: TeamAccount = {
      id: `team-${trimmedCode.toLowerCase()}-${Date.now().toString(36)}`,
      name: trimmedName.slice(0, 60),
      code: trimmedCode,
      primaryColor,
      secondaryColor: '#FFFFFF',
      coachName: trimmedCoach || 'Head Coach',
      createdAt: new Date().toISOString(),
    };

    onCreate(newAccount);
    setName('');
    setCode('');
    setPrimaryColor('#3B82F6');
    setCoachName('');
    setError(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 dark:bg-black/75 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-team-title"
    >
      <div className="w-full max-w-md bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.12] rounded-xl overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Building2 className="w-4 h-4 text-[#B48A1E] dark:text-[#F3D06B]" />
            <h2
              id="create-team-title"
              className="text-sm font-display font-bold text-slate-900 dark:text-white"
            >
              Create Team Account
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.05] cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <p className="text-slate-600 dark:text-neutral-400">
            Provision an isolated workspace inside Aureon Coach. Film clips, live logs, and custom formulas stay scoped to this team.
          </p>

          <label className="block space-y-1">
            <span className="text-slate-700 dark:text-neutral-300 font-medium">Team Name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              placeholder="e.g. Spain National Team"
              maxLength={60}
              className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-slate-700 dark:text-neutral-300 font-medium">3-Letter Code</span>
              <input
                type="text"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3));
                  setError(null);
                }}
                placeholder="ESP"
                maxLength={3}
                className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 font-mono uppercase text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-slate-700 dark:text-neutral-300 font-medium">Coach Name</span>
              <input
                type="text"
                value={coachName}
                onChange={(e) => setCoachName(e.target.value)}
                placeholder="Coach Name"
                maxLength={50}
                className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
              />
            </label>
          </div>

          <div className="space-y-2">
            <span className="text-slate-700 dark:text-neutral-300 font-medium block">
              Jersey Color
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {COLOR_PRESETS.map((preset) => {
                const active = primaryColor.toLowerCase() === preset.value.toLowerCase();
                return (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => setPrimaryColor(preset.value)}
                    title={preset.label}
                    aria-label={preset.label}
                    className={`w-7 h-7 rounded-full border-2 transition-transform cursor-pointer ${
                      active
                        ? 'border-slate-900 dark:border-white scale-110 ring-2 ring-[#B48A1E]/40 dark:ring-white/20'
                        : 'border-transparent hover:scale-105'
                    }`}
                    style={{ backgroundColor: preset.value }}
                  />
                );
              })}
              <input
                type="color"
                value={primaryColor}
                onChange={(e) => setPrimaryColor(e.target.value)}
                aria-label="Custom jersey color"
                className="w-8 h-7 rounded bg-transparent border border-slate-300 dark:border-white/[0.12] cursor-pointer"
              />
              <span className="font-mono text-[11px] text-slate-600 dark:text-neutral-400 uppercase ml-1">
                {primaryColor}
              </span>
            </div>
          </div>

          {error && (
            <p className="text-[#DC2626] dark:text-[#EF4444] text-[11px] font-medium">{error}</p>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-white/[0.06]">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] transition-colors cursor-pointer"
            >
              Create &amp; Switch Workspace
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

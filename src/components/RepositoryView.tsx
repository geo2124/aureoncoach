import React, { useCallback, useMemo, useState } from 'react';
import {
  Folder,
  FolderOpen,
  FolderPlus,
  Archive,
  Plus,
  Play,
  Square,
  Trash2,
  Pencil,
  Check,
  X,
  FileDown,
  Download,
  Video,
  Loader2,
  Smartphone,
  Link2,
} from 'lucide-react';
import {
  Possession,
  RepoBin,
  RepoClipItem,
  RepoFolder,
  TeamAccount,
} from '../types/aureon';
import {
  formatCoverageLabel,
  formatGameClock,
  formatOutcomeLabel,
  formatSetLabel,
  getPlayerById,
} from '../utils/analytics';
import { exportBinSummaryPdf } from '../utils/pdfExport';
import { buildPlayerPortalUrl } from '../utils/portal';
import { exportPossessionMp4 } from '../utils/clipExport';
import { useTheme } from '../context/ThemeContext';
import { useBridge } from '../context/BridgeContext';
import { formatVideoTimestamp, hasVideoTimestamp } from '../utils/youtube';
import { FibaCourtSimulator } from './FibaCourtSimulator';
import { FilmPlaylistModal } from './FilmPlaylistModal';

interface RepositoryViewProps {
  teamAccount: TeamAccount;
  possessions: Possession[];
  folders: RepoFolder[];
  bins: RepoBin[];
  repoClips: RepoClipItem[];
  onCreateFolder: (name: string) => void;
  onRenameFolder: (id: string, name: string) => void;
  onDeleteFolder: (id: string) => void;
  onCreateBin: (name: string, folderId: string | null) => RepoBin;
  onRenameBin: (id: string, name: string) => void;
  onDeleteBin: (id: string) => void;
  onUpdateClipNote: (clipItemId: string, note: string) => void;
  onRemoveClipFromBin: (clipItemId: string) => void;
  onPreviewBinPortal?: (bin: RepoBin) => void;
}

export const RepositoryView: React.FC<RepositoryViewProps> = ({
  teamAccount,
  possessions,
  folders,
  bins,
  repoClips,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onCreateBin,
  onRenameBin,
  onDeleteBin,
  onUpdateClipNote,
  onRemoveClipFromBin,
  onPreviewBinPortal,
}) => {
  const { theme } = useTheme();
  const { requestClipDownload, downloadingClipId } = useBridge();
  const [selectedBinId, setSelectedBinId] = useState<string>(bins[0]?.id ?? '');
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [isAddingFolder, setIsAddingFolder] = useState<boolean>(false);
  const [newFolderName, setNewFolderName] = useState<string>('');
  const [addingBinInFolder, setAddingBinInFolder] = useState<string | 'ROOT' | null>(null);
  const [newBinName, setNewBinName] = useState<string>('');

  // Inline rename state
  const [editingTarget, setEditingTarget] = useState<{
    type: 'folder' | 'bin';
    id: string;
    value: string;
  } | null>(null);

  // Playback / playlist state
  const [activeClipIdx, setActiveClipIdx] = useState<number>(0);
  const [isPlaylistPlaying, setIsPlaylistPlaying] = useState<boolean>(false);
  const [isFilmPlaylistOpen, setIsFilmPlaylistOpen] = useState<boolean>(false);
  const [exportingClipId, setExportingClipId] = useState<string | null>(null);
  const [exportToast, setExportToast] = useState<string | null>(null);
  const [copiedBinId, setCopiedBinId] = useState<string | null>(null);

  const possessionsMap = useMemo(() => {
    const map = new Map<string, Possession>();
    for (const p of possessions) map.set(p.id, p);
    return map;
  }, [possessions]);

  const activeBin = useMemo(
    () => bins.find((b) => b.id === selectedBinId) ?? bins[0] ?? null,
    [bins, selectedBinId]
  );

  const binItems = useMemo(() => {
    if (!activeBin) return [];
    return repoClips.filter((c) => c.bin_id === activeBin.id);
  }, [repoClips, activeBin]);

  const resolvedBinPossessions = useMemo(() => {
    return binItems
      .map((item) => ({ item, pos: possessionsMap.get(item.possession_id) }))
      .filter((entry): entry is { item: RepoClipItem; pos: Possession } => Boolean(entry.pos));
  }, [binItems, possessionsMap]);

  const binVideoClips = useMemo(
    () => resolvedBinPossessions.map((entry) => entry.pos).filter(hasVideoTimestamp),
    [resolvedBinPossessions]
  );

  const safeIdx =
    resolvedBinPossessions.length > 0
      ? Math.min(activeClipIdx, resolvedBinPossessions.length - 1)
      : 0;
  const activeEntry = resolvedBinPossessions[safeIdx] ?? null;

  const advanceBinPlaylist = useCallback(() => {
    if (resolvedBinPossessions.length === 0) return;
    const next = activeClipIdx + 1;
    if (next >= resolvedBinPossessions.length) {
      setIsPlaylistPlaying(false);
      setActiveClipIdx(0);
      return;
    }
    setActiveClipIdx(next);
  }, [resolvedBinPossessions.length, activeClipIdx]);

  const toggleBinPlaylist = () => {
    if (resolvedBinPossessions.length === 0) return;
    if (!isPlaylistPlaying) {
      setActiveClipIdx(0);
      setIsPlaylistPlaying(true);
    } else {
      setIsPlaylistPlaying(false);
    }
  };

  const handleSelectBin = (id: string) => {
    setSelectedBinId(id);
    setActiveClipIdx(0);
    setIsPlaylistPlaying(false);
  };

  const submitNewFolder = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    onCreateFolder(trimmed);
    setNewFolderName('');
    setIsAddingFolder(false);
  };

  const submitNewBin = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newBinName.trim();
    if (!trimmed) return;
    const folderId = addingBinInFolder === 'ROOT' || !addingBinInFolder ? null : addingBinInFolder;
    const created = onCreateBin(trimmed, folderId);
    setSelectedBinId(created.id);
    setActiveClipIdx(0);
    setNewBinName('');
    setAddingBinInFolder(null);
    if (folderId) {
      setExpandedFolders((prev) => ({ ...prev, [folderId]: true }));
    }
  };

  const commitRename = () => {
    if (!editingTarget) return;
    const trimmed = editingTarget.value.trim();
    if (trimmed) {
      if (editingTarget.type === 'folder') {
        onRenameFolder(editingTarget.id, trimmed);
      } else {
        onRenameBin(editingTarget.id, trimmed);
      }
    }
    setEditingTarget(null);
  };

  const handleExportPdf = () => {
    if (!activeBin) return;
    const folderName = activeBin.folder_id
      ? folders.find((f) => f.id === activeBin.folder_id)?.name ?? null
      : null;
    exportBinSummaryPdf({
      teamAccount,
      bin: activeBin,
      folderName,
      items: binItems,
      possessionsMap,
    });
  };

  const handleCopyBinPortalLink = async () => {
    if (!activeBin) return;
    const url = buildPlayerPortalUrl({ teamId: teamAccount.id, binId: activeBin.id });
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const el = document.createElement('textarea');
        el.value = url;
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
    } catch {
      // Ignore clipboard permission errors
    }
    setCopiedBinId(activeBin.id);
    window.setTimeout(() => {
      setCopiedBinId((cur) => (cur === activeBin.id ? null : cur));
    }, 2200);
  };

  const handleExportClip = async (pos: Possession, item?: RepoClipItem) => {
    if (exportingClipId) return;
    setExportingClipId(pos.id);
    setExportToast(`Rendering ${pos.id}...`);
    try {
      const { filename } = await exportPossessionMp4(
        pos,
        teamAccount,
        undefined,
        item?.annotations ?? [],
        theme
      );
      setExportToast(`Downloaded ${filename}`);
      window.setTimeout(() => setExportToast(null), 2800);
    } catch {
      setExportToast('Export unavailable in this browser.');
      window.setTimeout(() => setExportToast(null), 2800);
    } finally {
      setExportingClipId(null);
    }
  };

  const rootBins = bins.filter((b) => !b.folder_id || !folders.some((f) => f.id === b.folder_id));

  const renderBinRow = (bin: RepoBin, indented = false) => {
    const isSelected = activeBin?.id === bin.id;
    const count = repoClips.filter((c) => c.bin_id === bin.id).length;
    const isEditing = editingTarget?.type === 'bin' && editingTarget.id === bin.id;

    return (
      <div
        key={bin.id}
        className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs transition-colors ${
          indented ? 'ml-4' : ''
        } ${
          isSelected
            ? 'bg-amber-50 dark:bg-[#D4AF37]/16 text-[#9A7214] dark:text-[#F3D06B]'
            : 'text-slate-700 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-white/[0.04] hover:text-slate-900 dark:hover:text-white'
        }`}
      >
        {isEditing ? (
          <div className="flex items-center gap-1 flex-1 min-w-0">
            <input
              type="text"
              value={editingTarget.value}
              onChange={(e) => setEditingTarget({ ...editingTarget, value: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRename();
                if (e.key === 'Escape') setEditingTarget(null);
              }}
              autoFocus
              className="flex-1 min-w-0 bg-slate-50 dark:bg-[#0E0F12] border border-[#B48A1E]/60 dark:border-[#D4AF37]/60 rounded px-2 py-0.5 text-xs text-slate-900 dark:text-white focus:outline-none"
            />
            <button
              type="button"
              onClick={commitRename}
              className="p-0.5 text-[#059669] dark:text-[#10B981] cursor-pointer"
              aria-label="Save name"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setEditingTarget(null)}
              className="p-0.5 text-slate-500 dark:text-neutral-400 cursor-pointer"
              aria-label="Cancel rename"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => handleSelectBin(bin.id)}
              className="flex items-center gap-2 flex-1 min-w-0 text-left cursor-pointer"
            >
              <Archive
                className={`w-3.5 h-3.5 shrink-0 ${
                  isSelected
                    ? 'text-[#9A7214] dark:text-[#F3D06B]'
                    : 'text-slate-400 dark:text-neutral-500'
                }`}
              />
              <span className="truncate font-medium">{bin.name}</span>
            </button>

            <div className="flex items-center gap-1 shrink-0">
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-neutral-500 group-hover:hidden">
                {count}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setEditingTarget({ type: 'bin', id: bin.id, value: bin.name });
                }}
                title="Rename bin"
                aria-label={`Rename ${bin.name}`}
                className="hidden group-hover:inline-flex p-0.5 text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <Pencil className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteBin(bin.id);
                }}
                title="Delete bin"
                aria-label={`Delete ${bin.name}`}
                className="hidden group-hover:inline-flex p-0.5 text-slate-500 dark:text-neutral-400 hover:text-[#DC2626] dark:hover:text-[#EF4444] cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] shadow-xs dark:shadow-none rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-display font-bold text-slate-900 dark:text-white">
            {teamAccount.name} — Film Repository &amp; Bins
          </h1>
          <p className="text-xs text-slate-600 dark:text-neutral-400 mt-1">
            Organize {teamAccount.code} scouting playlists, halftime clips, and practice corrections inside folders and bins.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {exportToast && (
            <span className="text-xs font-mono text-[#9A7214] dark:text-[#F3D06B] mr-1">
              {exportToast}
            </span>
          )}
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={!activeBin}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-amber-50 dark:bg-[#0E0F12] border border-[#B48A1E]/45 dark:border-[#D4AF37]/45 text-[#9A7214] dark:text-[#F3D06B] hover:bg-[#C59B27] dark:hover:bg-[#D4AF37] hover:text-[#0E0F12] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            Export Bin Summary PDF
          </button>
        </div>
      </section>

      {/* Two-Pane NLE Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-[290px_1fr] gap-5 items-start">
        {/* LEFT PANE: Folder & Bin Tree */}
        <aside className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] shadow-xs dark:shadow-none rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-white/[0.06]">
            <span className="text-xs font-display font-bold text-slate-900 dark:text-white">
              {teamAccount.code} Bins
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setIsAddingFolder((v) => !v);
                  setAddingBinInFolder(null);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:text-[#9A7214] dark:hover:text-[#F3D06B] hover:border-[#B48A1E]/45 dark:hover:border-[#D4AF37]/40 transition-colors whitespace-nowrap cursor-pointer"
              >
                <FolderPlus className="w-3 h-3" />
                Folder
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddingBinInFolder((v) => (v === 'ROOT' ? null : 'ROOT'));
                  setIsAddingFolder(false);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-amber-50 dark:bg-[#D4AF37]/15 border border-[#B48A1E]/45 dark:border-[#D4AF37]/45 text-[#9A7214] dark:text-[#F3D06B] hover:bg-[#C59B27] dark:hover:bg-[#D4AF37] hover:text-[#0E0F12] transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                Bin
              </button>
            </div>
          </div>

          {isAddingFolder && (
            <form onSubmit={submitNewFolder} className="flex items-center gap-1.5">
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="Folder name..."
                autoFocus
                className="flex-1 min-w-0 bg-slate-50 dark:bg-[#0E0F12] border border-[#B48A1E]/45 dark:border-[#D4AF37]/45 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#F3D06B]"
              />
              <button
                type="submit"
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] cursor-pointer"
              >
                Add
              </button>
            </form>
          )}

          {addingBinInFolder === 'ROOT' && (
            <form onSubmit={submitNewBin} className="flex items-center gap-1.5">
              <input
                type="text"
                value={newBinName}
                onChange={(e) => setNewBinName(e.target.value)}
                placeholder="New bin name..."
                autoFocus
                className="flex-1 min-w-0 bg-slate-50 dark:bg-[#0E0F12] border border-[#B48A1E]/45 dark:border-[#D4AF37]/45 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#F3D06B]"
              />
              <button
                type="submit"
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] cursor-pointer"
              >
                Add
              </button>
            </form>
          )}

          <div className="space-y-1">
            {/* Folders */}
            {folders.map((folder) => {
              const isOpen = expandedFolders[folder.id] ?? true;
              const folderBins = bins.filter((b) => b.folder_id === folder.id);
              const isEditingFolder =
                editingTarget?.type === 'folder' && editingTarget.id === folder.id;

              return (
                <div key={folder.id} className="space-y-0.5">
                  <div className="group flex items-center justify-between gap-1 px-2 py-1.5 rounded-lg text-xs text-slate-700 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-white/[0.04]">
                    {isEditingFolder ? (
                      <div className="flex items-center gap-1 flex-1 min-w-0">
                        <input
                          type="text"
                          value={editingTarget.value}
                          onChange={(e) =>
                            setEditingTarget({ ...editingTarget, value: e.target.value })
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename();
                            if (e.key === 'Escape') setEditingTarget(null);
                          }}
                          autoFocus
                          className="flex-1 min-w-0 bg-slate-50 dark:bg-[#0E0F12] border border-[#B48A1E]/60 dark:border-[#D4AF37]/60 rounded px-2 py-0.5 text-xs text-slate-900 dark:text-white focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={commitRename}
                          className="p-0.5 text-[#059669] dark:text-[#10B981] cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingTarget(null)}
                          className="p-0.5 text-slate-500 dark:text-neutral-400 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedFolders((prev) => ({ ...prev, [folder.id]: !isOpen }))
                          }
                          className="flex items-center gap-2 flex-1 min-w-0 text-left font-semibold text-slate-900 dark:text-white cursor-pointer"
                        >
                          {isOpen ? (
                            <FolderOpen className="w-3.5 h-3.5 text-[#B48A1E] dark:text-[#D4AF37] shrink-0" />
                          ) : (
                            <Folder className="w-3.5 h-3.5 text-[#B48A1E] dark:text-[#D4AF37] shrink-0" />
                          )}
                          <span className="truncate">{folder.name}</span>
                        </button>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setAddingBinInFolder(folder.id);
                              setIsAddingFolder(false);
                              setExpandedFolders((prev) => ({ ...prev, [folder.id]: true }));
                            }}
                            title="Add bin inside folder"
                            className="hidden group-hover:inline-flex p-0.5 text-slate-500 dark:text-neutral-400 hover:text-[#9A7214] dark:hover:text-[#F3D06B] cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setEditingTarget({
                                type: 'folder',
                                id: folder.id,
                                value: folder.name,
                              })
                            }
                            title="Rename folder"
                            className="hidden group-hover:inline-flex p-0.5 text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteFolder(folder.id)}
                            title="Delete folder"
                            className="hidden group-hover:inline-flex p-0.5 text-slate-500 dark:text-neutral-400 hover:text-[#DC2626] dark:hover:text-[#EF4444] cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>

                  {isOpen && (
                    <div className="space-y-0.5">
                      {addingBinInFolder === folder.id && (
                        <form
                          onSubmit={submitNewBin}
                          className="ml-4 flex items-center gap-1.5 py-1"
                        >
                          <input
                            type="text"
                            value={newBinName}
                            onChange={(e) => setNewBinName(e.target.value)}
                            placeholder="Bin name..."
                            autoFocus
                            className="flex-1 min-w-0 bg-slate-50 dark:bg-[#0E0F12] border border-[#B48A1E]/45 dark:border-[#D4AF37]/45 rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none"
                          />
                          <button
                            type="submit"
                            className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] cursor-pointer"
                          >
                            Add
                          </button>
                        </form>
                      )}
                      {folderBins.map((bin) => renderBinRow(bin, true))}
                      {folderBins.length === 0 && addingBinInFolder !== folder.id && (
                        <div className="ml-6 py-1 text-[11px] text-slate-500 dark:text-neutral-500">
                          Empty folder
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Unfiled / Root Bins */}
            {rootBins.map((bin) => renderBinRow(bin, false))}

            {folders.length === 0 && bins.length === 0 && (
              <div className="p-4 text-center text-xs text-slate-500 dark:text-neutral-500">
                Create a folder or bin to start saving game clips.
              </div>
            )}
          </div>
        </aside>

        {/* RIGHT PANE: Selected Bin Player & Clips List */}
        <div className="space-y-5 min-w-0">
          {!activeBin ? (
            <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] shadow-xs dark:shadow-none rounded-xl p-10 text-center space-y-2">
              <Archive className="w-8 h-8 text-slate-400 dark:text-neutral-600 mx-auto" />
              <div className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                No bin selected
              </div>
              <p className="text-xs text-slate-600 dark:text-neutral-400">
                Select or create a bin in the left panel to review saved possessions.
              </p>
            </section>
          ) : (
            <>
              {/* Active Bin Player */}
              {activeEntry ? (
                <FibaCourtSimulator
                  possession={activeEntry.pos}
                  teamAccount={teamAccount}
                  autoPlay={isPlaylistPlaying}
                  loop={!isPlaylistPlaying}
                  initialAnnotations={activeEntry.item.annotations}
                  seekToMs={
                    typeof activeEntry.item.freezeTimeMs === 'number' && !isPlaylistPlaying
                      ? activeEntry.item.freezeTimeMs
                      : null
                  }
                  seekToken={
                    typeof activeEntry.item.freezeTimeMs === 'number' && !isPlaylistPlaying
                      ? safeIdx + 1
                      : 0
                  }
                  onClipComplete={isPlaylistPlaying ? advanceBinPlaylist : undefined}
                  possessionIndex={safeIdx}
                  totalPossessions={resolvedBinPossessions.length}
                  onPrevPossession={() => {
                    if (resolvedBinPossessions.length === 0) return;
                    setIsPlaylistPlaying(false);
                    setActiveClipIdx(
                      safeIdx <= 0 ? resolvedBinPossessions.length - 1 : safeIdx - 1
                    );
                  }}
                  onNextPossession={() => {
                    if (resolvedBinPossessions.length === 0) return;
                    setIsPlaylistPlaying(false);
                    setActiveClipIdx(
                      safeIdx >= resolvedBinPossessions.length - 1 ? 0 : safeIdx + 1
                    );
                  }}
                  canvasHeaderSlot={
                    isPlaylistPlaying ? (
                      <div className="bg-amber-50 dark:bg-[#D4AF37]/15 border-b border-[#B48A1E]/30 dark:border-[#D4AF37]/30 px-4 py-1.5 flex items-center justify-between text-xs font-mono text-[#9A7214] dark:text-[#F3D06B]">
                        <span>
                          PLAYING BIN PLAYLIST · {activeBin.name.toUpperCase()} · CLIP{' '}
                          {safeIdx + 1} OF {resolvedBinPossessions.length}
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsPlaylistPlaying(false)}
                          className="text-slate-900 dark:text-white font-semibold hover:underline cursor-pointer"
                        >
                          Stop
                        </button>
                      </div>
                    ) : undefined
                  }
                />
              ) : (
                <section className="bg-white dark:bg-[#18191D] border border-dashed border-slate-300 dark:border-white/[0.12] rounded-xl p-10 text-center space-y-2">
                  <Archive className="w-7 h-7 text-slate-400 dark:text-neutral-500 mx-auto" />
                  <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                    {activeBin.name}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-neutral-400 max-w-md mx-auto">
                    This bin is empty. Use the{' '}
                    <span className="text-[#9A7214] dark:text-[#F3D06B] font-semibold">
                      + Save to Bin
                    </span>{' '}
                    button inside Live Game, Practice Lab, or Scouting &amp; Clips to add plays here.
                  </p>
                </section>
              )}

              {/* Saved Clips List with Editable Notes */}
              <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] shadow-xs dark:shadow-none rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                      {activeBin.name}{' '}
                      <span className="text-slate-500 dark:text-neutral-500 font-mono font-normal text-xs ml-1">
                        ({resolvedBinPossessions.length} clips)
                      </span>
                    </h2>
                    <p className="text-[11px] text-slate-600 dark:text-neutral-400 mt-0.5">
                      Add coaching notes directly on each clip — automatically included in your PDF summary.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {onPreviewBinPortal && (
                      <button
                        type="button"
                        onClick={() => onPreviewBinPortal(activeBin)}
                        title="Preview this bin as a read-only mobile Player Portal"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-200 hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/50 hover:text-[#9A7214] dark:hover:text-[#F3D06B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        Preview Portal
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleCopyBinPortalLink()}
                      title="Copy shareable Player Portal link for this bin"
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        copiedBinId === activeBin.id
                          ? 'bg-emerald-50 dark:bg-[#10B981]/15 border-emerald-300 dark:border-[#10B981]/40 text-[#059669] dark:text-[#10B981]'
                          : 'bg-slate-50 dark:bg-[#0E0F12] border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-200 hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/50 hover:text-[#9A7214] dark:hover:text-[#F3D06B]'
                      }`}
                    >
                      {copiedBinId === activeBin.id ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          Copied Link!
                        </>
                      ) : (
                        <>
                          <Link2 className="w-3.5 h-3.5" />
                          Copy Player Link
                        </>
                      )}
                    </button>

                    {binVideoClips.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsPlaylistPlaying(false);
                          setIsFilmPlaylistOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 dark:bg-[#10B981]/15 border border-[#059669]/35 dark:border-[#10B981]/35 text-[#059669] dark:text-[#10B981] hover:bg-[#059669] dark:hover:bg-[#10B981] hover:text-white dark:hover:text-[#0E0F12] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Video className="w-3.5 h-3.5" />
                        Watch Film Playlist ({binVideoClips.length})
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={toggleBinPlaylist}
                      disabled={resolvedBinPossessions.length === 0}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer ${
                        isPlaylistPlaying
                          ? 'bg-[#DC2626] dark:bg-[#EF4444] text-white hover:bg-[#b91c1c] dark:hover:bg-[#dc2626]'
                          : 'bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B]'
                      }`}
                    >
                      {isPlaylistPlaying ? (
                        <>
                          <Square className="w-3 h-3 fill-current" />
                          Stop Bin Playlist
                        </>
                      ) : (
                        <>
                          <Play className="w-3 h-3 fill-current" />
                          Play Bin Playlist
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {resolvedBinPossessions.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-neutral-500">
                    No clips assigned to this bin yet.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-white/[0.05]">
                    {resolvedBinPossessions.map(({ item, pos }, idx) => {
                      const bh = getPlayerById(pos.ball_handler_id);
                      const isActive = idx === safeIdx;
                      const isExporting = exportingClipId === pos.id;

                      return (
                        <div
                          key={item.id}
                          className={`p-4 space-y-2.5 transition-colors ${
                            isActive
                              ? 'bg-amber-50/80 dark:bg-[#D4AF37]/10'
                              : 'hover:bg-slate-50 dark:hover:bg-white/[0.02]'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setIsPlaylistPlaying(false);
                                setActiveClipIdx(idx);
                              }}
                              className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-left cursor-pointer"
                            >
                              <span className="font-mono font-bold text-[#9A7214] dark:text-[#F3D06B]">
                                {pos.id}
                              </span>
                              {hasVideoTimestamp(pos) && (
                                <span
                                  title="Real YouTube clip window"
                                  className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-[#10B981]/15 border border-[#059669]/30 dark:border-[#10B981]/30 text-[10px] font-mono font-semibold text-[#059669] dark:text-[#10B981]"
                                >
                                  {formatVideoTimestamp(pos.video_start_sec)}–
                                  {formatVideoTimestamp(
                                    typeof pos.video_end_sec === 'number' &&
                                      pos.video_end_sec > pos.video_start_sec
                                      ? pos.video_end_sec
                                      : pos.video_start_sec + 12
                                  )}
                                </span>
                              )}
                              {item.annotations && item.annotations.length > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-[#D4AF37]/15 border border-[#B48A1E]/40 dark:border-[#D4AF37]/40 text-[10px] font-mono font-semibold text-[#9A7214] dark:text-[#F3D06B]">
                                  Diagram ({item.annotations.length})
                                </span>
                              )}
                              <span className="text-slate-500 dark:text-neutral-500 font-mono tabular-nums">
                                Q{pos.period} {formatGameClock(pos.game_clock_ms)}
                              </span>
                              <span className="font-semibold text-slate-900 dark:text-white">
                                {item.diagramTitle ?? formatSetLabel(pos.detected_set)}
                              </span>
                              <span className="text-slate-600 dark:text-neutral-400">
                                / {formatCoverageLabel(pos.defensive_coverage)}
                              </span>
                              <span className="text-slate-600 dark:text-neutral-400">
                                · #{bh?.number} {bh?.name}
                              </span>
                              <span
                                className={
                                  pos.points > 0
                                    ? pos.offense_team === 'OUR'
                                      ? 'text-[#059669] dark:text-[#10B981] font-medium'
                                      : 'text-[#DC2626] dark:text-[#EF4444] font-medium'
                                    : 'text-slate-600 dark:text-neutral-400'
                                }
                              >
                                · {formatOutcomeLabel(pos.outcome)} ({pos.points} pts)
                              </span>
                            </button>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleExportClip(pos, item)}
                                disabled={Boolean(exportingClipId)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-200 hover:border-[#B48A1E]/50 dark:hover:border-[#D4AF37]/50 hover:text-[#9A7214] dark:hover:text-[#F3D06B] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                              >
                                {isExporting ? (
                                  <>
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                    Rendering Clip...
                                  </>
                                ) : (
                                  <>
                                    <Download className="w-3 h-3" />
                                    Download 2D Clip (.mp4)
                                  </>
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  if (hasVideoTimestamp(pos)) {
                                    void requestClipDownload(pos, teamAccount.code);
                                  } else {
                                    void handleExportClip(pos, item);
                                  }
                                }}
                                disabled={
                                  hasVideoTimestamp(pos)
                                    ? downloadingClipId === pos.id
                                    : Boolean(exportingClipId)
                                }
                                title={
                                  hasVideoTimestamp(pos)
                                    ? 'Download Video MP4 (Local Bridge / yt-dlp command)'
                                    : 'Download 2D Fallback MP4 (tag YouTube film in Live Game for raw video)'
                                }
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border disabled:opacity-50 whitespace-nowrap cursor-pointer ${
                                  hasVideoTimestamp(pos)
                                    ? 'bg-emerald-50 dark:bg-[#10B981]/15 border-[#059669]/35 dark:border-[#10B981]/35 text-[#059669] dark:text-[#10B981] hover:bg-[#059669] dark:hover:bg-[#10B981] hover:text-white dark:hover:text-[#0E0F12]'
                                    : 'bg-slate-50 dark:bg-[#0E0F12] border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-300 hover:border-[#B48A1E]/50 dark:hover:border-[#D4AF37]/50 hover:text-slate-900 dark:hover:text-white'
                                }`}
                              >
                                {downloadingClipId === pos.id ? (
                                  <>
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                    Exporting...
                                  </>
                                ) : (
                                  <>
                                    <Video className="w-3 h-3" />
                                    Download Video MP4
                                  </>
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => onRemoveClipFromBin(item.id)}
                                title="Remove clip from bin"
                                aria-label={`Remove ${pos.id} from bin`}
                                className="p-1.5 rounded-md text-slate-500 dark:text-neutral-500 hover:text-[#DC2626] dark:hover:text-[#EF4444] hover:bg-slate-100 dark:hover:bg-white/[0.04] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <input
                            type="text"
                            value={item.note}
                            onChange={(e) => onUpdateClipNote(item.id, e.target.value)}
                            placeholder="Add coaching note for this clip..."
                            className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.07] focus:border-[#B48A1E]/60 dark:focus:border-[#D4AF37]/60 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-neutral-200 placeholder:text-slate-400 dark:placeholder:text-neutral-600 focus:outline-none"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>

      <FilmPlaylistModal
        isOpen={isFilmPlaylistOpen && binVideoClips.length > 0}
        onClose={() => setIsFilmPlaylistOpen(false)}
        title={activeBin ? `${activeBin.name} — Film Playlist` : 'Bin Film Playlist'}
        subtitle={`${teamAccount.name} · Auto-playing ${binVideoClips.length} real YouTube clips`}
        clips={binVideoClips}
        teamAccount={teamAccount}
      />
    </div>
  );
};

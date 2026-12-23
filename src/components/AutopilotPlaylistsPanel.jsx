import React, { useState } from 'react';
import {
  Play,
  Square,
  Shuffle,
  Repeat,
  EyeOff,
  Gauge,
  ShieldCheck,
  Music2,
  ChevronDown,
  ChevronUp,
  CheckSquare,
  ListChecks
} from 'lucide-react';
import {
  AUTOPILOT_PLAYLISTS,
  AUTOPILOT_SPEEDS
} from '../utils/workstationAutopilot';

/**
 * Hidden Super-Admin-Only Autopilot Playlists Panel (rendered discreetly at the bottom of Settings).
 * Collapsed & concealed behind an unassuming build-version trigger (click 3× to reveal).
 * Supports multi-select, Select All -> Play All, Loop All, Shuffle, and Virtual Sandbox Shield.
 */
export default function AutopilotPlaylistsPanel({
  currentUser,
  autopilotState = null,
  onStartAutopilot = null,
  onStopAutopilot = null
}) {
  const [revealClicks, setRevealClicks] = useState(0);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [selectedPlaylistIds, setSelectedPlaylistIds] = useState(() =>
    AUTOPILOT_PLAYLISTS.map((p) => p.id)
  );
  const [speedId, setSpeedId] = useState(autopilotState?.speedId || 'normal');
  const [shuffle, setShuffle] = useState(Boolean(autopilotState?.shuffle));
  const [loop, setLoop] = useState(autopilotState?.loop !== false);
  const [ultraStealth, setUltraStealth] = useState(Boolean(autopilotState?.ultraStealth));

  // Strictly Super Admin only — renders nothing at all for every other role
  if (currentUser?.role !== 'super_admin') return null;

  const isRunning = Boolean(autopilotState?.active);
  const allSelected = selectedPlaylistIds.length === AUTOPILOT_PLAYLISTS.length;

  const handleVersionTap = () => {
    if (isUnlocked) {
      setIsUnlocked(false);
      setRevealClicks(0);
      return;
    }
    const next = revealClicks + 1;
    if (next >= 3) {
      setIsUnlocked(true);
      setRevealClicks(0);
    } else {
      setRevealClicks(next);
    }
  };

  const togglePlaylistSelection = (id) => {
    setSelectedPlaylistIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleToggleSelectAll = () => {
    if (allSelected) {
      setSelectedPlaylistIds([]);
    } else {
      setSelectedPlaylistIds(AUTOPILOT_PLAYLISTS.map((p) => p.id));
    }
  };

  const handlePlayQueue = (ids) => {
    const validIds = Array.isArray(ids) && ids.length > 0 ? ids : AUTOPILOT_PLAYLISTS.map((p) => p.id);
    onStartAutopilot?.({
      playlistIds: validIds,
      speedId,
      shuffle,
      loop,
      ultraStealth
    });
  };

  return (
    <div className="pt-2">
      {/* Unassuming subtle footer line — click 3× to reveal hidden Super Admin panel */}
      <div className="flex items-center justify-between px-2 py-1">
        <button
          type="button"
          data-testid="settings-hidden-autopilot-trigger"
          onClick={handleVersionTap}
          className="text-[10px] font-mono text-slate-400/70 dark:text-slate-600 hover:text-slate-500 dark:hover:text-slate-500 select-none cursor-default flex items-center gap-1.5 transition-colors"
          title="Portal Runtime Diagnostics"
        >
          <span>Pingcon RMA Runtime v2.0.1</span>
          {isRunning && (
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
          )}
          {isUnlocked && <ChevronUp className="w-3 h-3 inline text-slate-400" />}
        </button>

        {isRunning && !isUnlocked && (
          <button
            type="button"
            onClick={() => onStopAutopilot?.()}
            className="text-[10px] font-mono text-slate-400 hover:text-rose-500 cursor-pointer"
          >
            Stop (Esc)
          </button>
        )}
      </div>

      {/* Hidden Spotify-style Multi-Playlist Deck (revealed only after 3 clicks) */}
      {isUnlocked && (
        <div
          data-testid="super-admin-autopilot-panel"
          className="mt-2 rounded-3xl bg-slate-950 text-slate-100 border border-slate-800 shadow-xl overflow-hidden"
        >
          {/* Top Deck Header */}
          <div className="px-5 py-4 border-b border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                <Music2 className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-black tracking-tight text-white">
                    Workstation Activity Playlists
                  </h3>
                  <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                    Virtual Sandbox Shield
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Select one, multiple, or all {AUTOPILOT_PLAYLISTS.length} system playlists to play &amp; loop continuously. Press{' '}
                  <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 font-mono text-[10px]">Esc</kbd> or{' '}
                  <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 font-mono text-[10px]">Ctrl+Shift+.</kbd> anytime to stop instantly.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                type="button"
                data-testid="autopilot-select-all-btn"
                onClick={handleToggleSelectAll}
                className="px-3 py-2 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 border border-slate-700 cursor-pointer transition-colors"
              >
                <ListChecks className="w-3.5 h-3.5 text-emerald-400" />
                <span>{allSelected ? 'Deselect All' : `Select All (${AUTOPILOT_PLAYLISTS.length})`}</span>
              </button>

              {isRunning ? (
                <button
                  type="button"
                  data-testid="autopilot-stop-btn"
                  onClick={() => onStopAutopilot?.()}
                  className="px-4 py-2 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-black flex items-center gap-1.5 shadow-lg cursor-pointer transition-colors"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Stop Now</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="autopilot-play-btn"
                  disabled={selectedPlaylistIds.length === 0}
                  onClick={() => handlePlayQueue(selectedPlaylistIds)}
                  className="px-4 py-2 rounded-full bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 text-xs font-black flex items-center gap-1.5 shadow-lg cursor-pointer transition-colors"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>
                    {allSelected
                      ? `Play All (${AUTOPILOT_PLAYLISTS.length})`
                      : `Play Selected (${selectedPlaylistIds.length})`}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setIsUnlocked(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                title="Hide panel"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Playback Controls Bar */}
          <div className="px-5 py-3 bg-slate-900/70 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1">
                <Gauge className="w-3.5 h-3.5" />
                Pace:
              </span>
              {AUTOPILOT_SPEEDS.map((sp) => (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => setSpeedId(sp.id)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-colors cursor-pointer ${
                    speedId === sp.id
                      ? 'bg-emerald-500 text-slate-950 font-black'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                  title={sp.desc}
                >
                  {sp.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setShuffle((v) => !v)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold flex items-center gap-1 border cursor-pointer transition-colors ${
                  shuffle
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
                }`}
              >
                <Shuffle className="w-3 h-3" />
                <span>Shuffle</span>
              </button>

              <button
                type="button"
                onClick={() => setLoop((v) => !v)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold flex items-center gap-1 border cursor-pointer transition-colors ${
                  loop
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
                }`}
              >
                <Repeat className="w-3 h-3" />
                <span>Loop All</span>
              </button>

              <button
                type="button"
                onClick={() => setUltraStealth((v) => !v)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold flex items-center gap-1 border cursor-pointer transition-colors ${
                  ultraStealth
                    ? 'bg-indigo-500/25 text-indigo-300 border-indigo-400/50'
                    : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
                }`}
                title="Hide even the tiny corner status dot while playing (use Esc to stop)"
              >
                <EyeOff className="w-3 h-3" />
                <span>Ultra-Stealth</span>
              </button>
            </div>
          </div>

          {/* Spotify-style Multi-Select Playlist Grid */}
          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {AUTOPILOT_PLAYLISTS.map((pl) => {
              const isSelected = selectedPlaylistIds.includes(pl.id);
              const isPlayingThis = isRunning && autopilotState?.playlistId === pl.id;
              return (
                <div
                  key={pl.id}
                  data-testid={`autopilot-playlist-${pl.id}`}
                  onClick={() => togglePlaylistSelection(pl.id)}
                  className={`group rounded-2xl p-3.5 border transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                    isPlayingThis
                      ? 'bg-slate-900 border-emerald-500 ring-1 ring-emerald-500/40'
                      : isSelected
                        ? 'bg-slate-900/90 border-emerald-500/40'
                        : 'bg-slate-900/40 border-slate-800 opacity-75 hover:opacity-100 hover:border-slate-700'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => togglePlaylistSelection(pl.id)}
                          onClick={(e) => e.stopPropagation()}
                          aria-label={`Select ${pl.name}`}
                          className="w-4 h-4 rounded border-slate-600 bg-slate-800 text-emerald-500 focus:ring-emerald-500 cursor-pointer"
                        />
                        <div className={`w-9 h-9 rounded-xl bg-gradient-to-br ${pl.accent} flex items-center justify-center shadow-md shrink-0`}>
                          <Music2 className="w-4 h-4 text-white" />
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isPlayingThis) {
                            onStopAutopilot?.();
                          } else {
                            handlePlayQueue([pl.id]);
                          }
                        }}
                        className={`w-8 h-8 rounded-full flex items-center justify-center shadow-md transition-transform active:scale-95 cursor-pointer ${
                          isPlayingThis
                            ? 'bg-rose-600 hover:bg-rose-500 text-white'
                            : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                        }`}
                        title={isPlayingThis ? `Stop ${pl.name}` : `Play only ${pl.name}`}
                      >
                        {isPlayingThis ? (
                          <Square className="w-3 h-3 fill-current" />
                        ) : (
                          <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                        )}
                      </button>
                    </div>

                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h4 className="text-xs font-black text-white leading-snug">{pl.name}</h4>
                        {isPlayingThis && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 text-[9px] font-black uppercase animate-pulse">
                            Playing
                          </span>
                        )}
                      </div>
                      <span className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold border ${pl.badgeBg}`}>
                        {pl.mood}
                      </span>
                    </div>

                    <p className="text-[10.5px] text-slate-400 leading-relaxed">
                      {pl.description}
                    </p>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 text-[10px] font-mono text-slate-500">
                    <span>{pl.steps.length} actions</span>
                    <span>
                      {isPlayingThis
                        ? `Step ${autopilotState?.stepIndex || 1}/${autopilotState?.totalSteps || pl.steps.length}`
                        : isSelected
                          ? 'In Queue'
                          : 'Skipped'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Virtual Sandbox Safety Footer */}
          <div className="px-5 py-2.5 bg-slate-900/50 border-t border-slate-800/80 flex items-center gap-2 text-[11px] text-slate-400">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              <strong className="text-slate-200">Virtual Sandbox Shield Active During Playback:</strong> All writes, emails, SMS, Drive uploads &amp; RMA sequence numbers (`RMA-SIM-*`) are intercepted in-memory only and auto-purged when finished or on <strong className="text-slate-200">Esc</strong>. Zero real data or Test RMA numbers touched.
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

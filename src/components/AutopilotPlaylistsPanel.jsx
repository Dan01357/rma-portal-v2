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
  ChevronUp
} from 'lucide-react';
import {
  AUTOPILOT_PLAYLISTS,
  AUTOPILOT_SPEEDS
} from '../utils/workstationAutopilot';

/**
 * Hidden Super-Admin-Only Autopilot Playlists Panel (rendered discreetly at the bottom of Settings).
 * Collapsed & concealed behind an unassuming build-version trigger (click 3× to reveal).
 */
export default function AutopilotPlaylistsPanel({
  currentUser,
  autopilotState = null,
  onStartAutopilot = null,
  onStopAutopilot = null
}) {
  const [revealClicks, setRevealClicks] = useState(0);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState(
    autopilotState?.playlistId || AUTOPILOT_PLAYLISTS[0].id
  );
  const [speedId, setSpeedId] = useState(autopilotState?.speedId || 'normal');
  const [shuffle, setShuffle] = useState(Boolean(autopilotState?.shuffle));
  const [loop, setLoop] = useState(autopilotState?.loop !== false);
  const [ultraStealth, setUltraStealth] = useState(Boolean(autopilotState?.ultraStealth));

  // Strictly Super Admin only — renders nothing at all for every other role
  if (currentUser?.role !== 'super_admin') return null;

  const isRunning = Boolean(autopilotState?.active);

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

  const handlePlayPlaylist = (playlistId) => {
    setSelectedPlaylistId(playlistId);
    onStartAutopilot?.({
      playlistId,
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
          {isUnlocked && (
            <ChevronUp className="w-3 h-3 inline text-slate-400" />
          )}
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

      {/* Hidden Spotify-style Playlist Deck (revealed only after 3 clicks) */}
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
                    Super Admin Only
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Pick a playlist to run realistic read-only portal activity automatically. Press <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 font-mono text-[10px]">Esc</kbd> or <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 font-mono text-[10px]">Ctrl+Shift+.</kbd> anytime to stop instantly.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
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
                  onClick={() => handlePlayPlaylist(selectedPlaylistId)}
                  className="px-4 py-2 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black flex items-center gap-1.5 shadow-lg cursor-pointer transition-colors"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Play Selected</span>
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
                <span>Loop</span>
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

          {/* Spotify-style Playlist Grid */}
          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {AUTOPILOT_PLAYLISTS.map((pl) => {
              const isSelected = selectedPlaylistId === pl.id;
              const isPlayingThis = isRunning && autopilotState?.playlistId === pl.id;
              return (
                <div
                  key={pl.id}
                  data-testid={`autopilot-playlist-${pl.id}`}
                  onClick={() => setSelectedPlaylistId(pl.id)}
                  className={`group rounded-2xl p-3.5 border transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                    isPlayingThis
                      ? 'bg-slate-900 border-emerald-500 ring-1 ring-emerald-500/40'
                      : isSelected
                        ? 'bg-slate-900/90 border-slate-600'
                        : 'bg-slate-900/50 border-slate-800 hover:border-slate-700 hover:bg-slate-900'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${pl.accent} flex items-center justify-center shadow-md shrink-0`}>
                        <Music2 className="w-5 h-5 text-white" />
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isPlayingThis) {
                            onStopAutopilot?.();
                          } else {
                            handlePlayPlaylist(pl.id);
                          }
                        }}
                        className={`w-9 h-9 rounded-full flex items-center justify-center shadow-md transition-transform active:scale-95 cursor-pointer ${
                          isPlayingThis
                            ? 'bg-rose-600 hover:bg-rose-500 text-white'
                            : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                        }`}
                        title={isPlayingThis ? `Stop ${pl.name}` : `Play ${pl.name}`}
                      >
                        {isPlayingThis ? (
                          <Square className="w-3.5 h-3.5 fill-current" />
                        ) : (
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        )}
                      </button>
                    </div>

                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-xs font-black text-white">{pl.name}</h4>
                        {isPlayingThis && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 text-[9px] font-black uppercase animate-pulse">
                            Playing
                          </span>
                        )}
                      </div>
                      <span className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${pl.badgeBg}`}>
                        {pl.mood}
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      {pl.description}
                    </p>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 text-[10px] font-mono text-slate-500">
                    <span>{pl.steps.length} moves</span>
                    <span>
                      {isPlayingThis
                        ? `Step ${autopilotState?.stepIndex || 1}/${autopilotState?.totalSteps || pl.steps.length}`
                        : 'Read-Only'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Read-Only Safety Footer */}
          <div className="px-5 py-2.5 bg-slate-900/50 border-t border-slate-800/80 flex items-center gap-2 text-[11px] text-slate-400">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              <strong className="text-slate-200">100% Read-Only Safety:</strong> Only scrolls, switches tabs, and types/clears search filters. Never saves, deletes, or sends emails/SMS.
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

import type { Server } from 'socket.io';
import { MediaControlError, MprisMediaService } from './mpris-media.service';
import { AudioRoutingError, AudioRoutingService } from './audio-routing.service';
import { SystemAudioSpectrumService, type AudioSpectrumFrame } from './system-audio-spectrum.service';
import {
  activateMediaPlaylistSchema,
  mediaCommandSchema,
  selectAudioOutputSchema,
  selectMediaPlayerSchema,
  type AudioOutputOption,
  type MediaPlaylist,
  type MediaPlaybackState,
  type MediaPlayerOption
} from './media.schema';

interface MediaCommandResult {
  ok: boolean;
  error?: string;
}

type MediaCommandAcknowledgement = (result: MediaCommandResult) => void;

export const registerMediaGateway = (
  io: Server,
  mediaService: MprisMediaService,
  audioRoutingService: AudioRoutingService,
  spectrumService: SystemAudioSpectrumService
): void => {
  let interval: NodeJS.Timeout | undefined;
  let isRefreshing = false;
  let latestState: MediaPlaybackState | null = null;
  let latestPlayers: MediaPlayerOption[] = [];
  let latestPlaylists: MediaPlaylist[] | null = null;
  let latestOutputs: AudioOutputOption[] = [];
  let latestSpectrum: AudioSpectrumFrame | undefined;
  let lastPlayersJson = '';
  let lastPlaylistsJson = '';
  let lastRefreshError: string | undefined;

  spectrumService.on('spectrum', (frame: AudioSpectrumFrame) => {
    latestSpectrum = frame;
    io.emit('media:spectrum', frame);
  });

  const broadcastMediaState = async (): Promise<void> => {
    if (isRefreshing) return;

    isRefreshing = true;
    try {
      const snapshot = await mediaService.getPlaybackSnapshot();
      latestState = snapshot.state;
      latestPlayers = snapshot.players;
      latestPlaylists = snapshot.playlists;
      lastRefreshError = undefined;
      io.emit('media:state', latestState);
      emitPlayersIfChanged();
      emitPlaylistsIfChanged();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message !== lastRefreshError) {
        console.error('Failed to read media playback state:', error);
        lastRefreshError = message;
      }
      latestState = null;
      latestPlayers = [];
      latestPlaylists = null;
      io.emit('media:state', null);
      emitPlayersIfChanged();
      emitPlaylistsIfChanged();
    } finally {
      isRefreshing = false;
    }
  };

  const emitPlaylistsIfChanged = (): void => {
    const playlistsJson = JSON.stringify(latestPlaylists);
    if (playlistsJson === lastPlaylistsJson) return;

    lastPlaylistsJson = playlistsJson;
    io.emit('media:playlists', latestPlaylists);
  };

  const broadcastOutputs = async (): Promise<void> => {
    try {
      latestOutputs = await audioRoutingService.getOutputs();
      io.emit('media:outputs', latestOutputs);
    } catch (error) {
      latestOutputs = [];
      const message = error instanceof Error ? error.message : String(error);
      console.error('Failed to read audio output devices:', error);
      io.emit('media:outputs-error', { error: message });
    }
  };

  const emitPlayersIfChanged = (): void => {
    const playersJson = JSON.stringify(latestPlayers);
    if (playersJson === lastPlayersJson) return;

    lastPlayersJson = playersJson;
    io.emit('media:players', latestPlayers);
  };

  io.on('connection', (socket) => {
    socket.emit('media:state', latestState);
    socket.emit('media:players', latestPlayers);
    socket.emit('media:playlists', latestPlaylists);
    socket.emit('media:outputs', latestOutputs);
    if (latestSpectrum) socket.emit('media:spectrum', latestSpectrum);

    if (!interval) {
      void broadcastMediaState();
      interval = setInterval(() => void broadcastMediaState(), 1000);
    }
    void broadcastOutputs();
    void spectrumService.start();

    socket.on(
      'media:command',
      (payload: unknown, acknowledge?: MediaCommandAcknowledgement) => {
        if (typeof acknowledge !== 'function') {
          socket.emit('media:command-error', {
            error: 'Send a Socket.IO acknowledgement callback with media commands.'
          });
          return;
        }

        const parsed = mediaCommandSchema.safeParse(payload);
        if (!parsed.success) {
          acknowledge({ ok: false, error: 'Invalid media command.' });
          return;
        }

        void mediaService.execute(parsed.data).then(
          () => {
            acknowledge({ ok: true });
            void broadcastMediaState();
          },
          (error: unknown) => {
            if (error instanceof MediaControlError) {
              acknowledge({ ok: false, error: error.message });
              return;
            }
            console.error('Failed to execute media command:', error);
            acknowledge({ ok: false, error: 'Unable to control the active media player.' });
          }
        );
      }
    );

    socket.on(
      'media:select-player',
      (payload: unknown, acknowledge?: MediaCommandAcknowledgement) => {
        if (typeof acknowledge !== 'function') {
          socket.emit('media:command-error', {
            error: 'Send a Socket.IO acknowledgement callback when selecting a player.'
          });
          return;
        }

        const parsed = selectMediaPlayerSchema.safeParse(payload);
        if (!parsed.success) {
          acknowledge({ ok: false, error: 'Invalid media player selection.' });
          return;
        }

        const playerId = parsed.data.playerId || null;
        void mediaService.selectPlayer(playerId).then(
          (snapshot) => {
            latestState = snapshot.state;
            latestPlayers = snapshot.players;
            io.emit('media:state', latestState);
            emitPlayersIfChanged();
            acknowledge({ ok: true });
          },
          (error: unknown) => {
            if (error instanceof MediaControlError) {
              acknowledge({ ok: false, error: error.message });
              return;
            }
            console.error('Failed to select media player:', error);
            acknowledge({ ok: false, error: 'Unable to select that media player.' });
          }
        );
      }
    );

    socket.on(
      'media:activate-playlist',
      (payload: unknown, acknowledge?: MediaCommandAcknowledgement) => {
        if (typeof acknowledge !== 'function') {
          socket.emit('media:command-error', {
            error: 'Send a Socket.IO acknowledgement callback when activating a playlist.'
          });
          return;
        }

        const parsed = activateMediaPlaylistSchema.safeParse(payload);
        if (!parsed.success) {
          acknowledge({ ok: false, error: 'Invalid playlist selection.' });
          return;
        }

        void mediaService.activatePlaylist(parsed.data.playlistId).then(
          () => {
            acknowledge({ ok: true });
            void broadcastMediaState();
          },
          (error: unknown) => {
            if (error instanceof MediaControlError) {
              acknowledge({ ok: false, error: error.message });
              return;
            }
            console.error('Failed to activate media playlist:', error);
            acknowledge({ ok: false, error: 'Unable to activate that playlist.' });
          }
        );
      }
    );

    socket.on(
      'media:select-output',
      (payload: unknown, acknowledge?: MediaCommandAcknowledgement) => {
        if (typeof acknowledge !== 'function') {
          socket.emit('media:command-error', {
            error: 'Send a Socket.IO acknowledgement callback when selecting an audio output.'
          });
          return;
        }

        const parsed = selectAudioOutputSchema.safeParse(payload);
        if (!parsed.success) {
          acknowledge({ ok: false, error: 'Invalid audio output selection.' });
          return;
        }

        void audioRoutingService.selectOutput(parsed.data.outputId).then(
          async () => {
            await broadcastOutputs();
            await spectrumService.restart();
            acknowledge({ ok: true });
          },
          (error: unknown) => {
            if (error instanceof AudioRoutingError) {
              acknowledge({ ok: false, error: error.message });
              return;
            }
            console.error('Failed to select audio output:', error);
            acknowledge({ ok: false, error: 'Unable to select that audio output.' });
          }
        );
      }
    );

    socket.on('disconnect', () => {
      if (io.of('/').sockets.size === 0 && interval) {
        clearInterval(interval);
        interval = undefined;
      }
      if (io.of('/').sockets.size === 0) void spectrumService.stop();
    });
  });
};

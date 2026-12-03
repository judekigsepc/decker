import { z } from 'zod';

export const mediaCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('play-pause') }),
  z.object({ type: z.literal('next') }),
  z.object({ type: z.literal('previous') }),
  z.object({
    type: z.literal('seek'),
    positionSeconds: z.number().finite().min(0).max(604800)
  }),
  z.object({
    type: z.literal('set-volume'),
    volume: z.number().finite().min(0).max(1)
  }),
  z.object({ type: z.literal('toggle-shuffle') }),
  z.object({ type: z.literal('cycle-repeat') })
]);

export const selectMediaPlayerSchema = z.object({
  playerId: z.string().max(255)
});

export const activateMediaPlaylistSchema = z.object({
  playlistId: z.string().min(1).max(2048)
});

export const selectAudioOutputSchema = z.object({
  outputId: z.string().min(1).max(255)
});

export type MediaCommand = z.infer<typeof mediaCommandSchema>;

export interface MediaPlaylist {
  id: string;
  name: string;
  iconUrl: string;
}

export interface AudioOutputOption {
  id: string;
  name: string;
  isDefault: boolean;
}

export interface MediaPlayerOption {
  id: string;
  name: string;
  playbackStatus: 'Playing' | 'Paused' | 'Stopped';
}

export interface MediaPlaybackSnapshot {
  state: MediaPlaybackState | null;
  players: MediaPlayerOption[];
  playlists: MediaPlaylist[] | null;
}

export interface MediaTrack {
  title: string | null;
  artists: string[];
  album: string | null;
  durationSeconds: number | null;
}

export interface MediaPlaybackState extends MediaTrack {
  playerId: string;
  player: string;
  playbackStatus: 'Playing' | 'Paused' | 'Stopped';
  coverArtUrl: string | null;
  positionSeconds: number | null;
  volume: number | null;
  shuffle: boolean | null;
  loopStatus: 'None' | 'Track' | 'Playlist' | null;
  nextUp: MediaTrack[] | null;
  capabilities: {
    canControl: boolean;
    canPlay: boolean;
    canPause: boolean;
    canGoNext: boolean;
    canGoPrevious: boolean;
    canSeek: boolean;
  };
}

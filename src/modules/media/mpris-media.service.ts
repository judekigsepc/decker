import { fileURLToPath } from 'node:url';
import { sessionBus, Variant, type ClientInterface, type MessageBus, type ProxyObject } from 'dbus-next';
import type {
  MediaCommand,
  MediaPlaylist,
  MediaPlaybackSnapshot,
  MediaPlaybackState,
  MediaPlayerOption,
  MediaTrack
} from './media.schema';

const DBUS_INTERFACE = 'org.freedesktop.DBus';
const DBUS_PROPERTIES_INTERFACE = 'org.freedesktop.DBus.Properties';
const MPRIS_PREFIX = 'org.mpris.MediaPlayer2.';
const MPRIS_OBJECT_PATH = '/org/mpris/MediaPlayer2';
const ROOT_INTERFACE = 'org.mpris.MediaPlayer2';
const PLAYER_INTERFACE = 'org.mpris.MediaPlayer2.Player';
const TRACK_LIST_INTERFACE = 'org.mpris.MediaPlayer2.TrackList';
const PLAYLISTS_INTERFACE = 'org.mpris.MediaPlayer2.Playlists';

interface DBusDaemon extends ClientInterface {
  ListNames(): Promise<string[]>;
}

interface DBusProperties extends ClientInterface {
  GetAll(interfaceName: string): Promise<Record<string, Variant<unknown>>>;
  Set(interfaceName: string, propertyName: string, value: Variant<unknown>): Promise<void>;
}

interface MprisPlayer extends ClientInterface {
  PlayPause(): Promise<void>;
  Next(): Promise<void>;
  Previous(): Promise<void>;
  SetPosition(trackId: string, positionMicroseconds: bigint): Promise<void>;
}

interface MprisTrackList extends ClientInterface {
  GetTracksMetadata(trackIds: string[]): Promise<Array<Record<string, Variant<unknown>>>>;
}

interface MprisPlaylists extends ClientInterface {
  GetPlaylists(
    offset: number,
    maxCount: number,
    order: string,
    reverseOrder: boolean
  ): Promise<Array<[string, string, string]>>;
  ActivatePlaylist(playlistId: string): Promise<void>;
}

interface PlayerCandidate {
  serviceName: string;
  proxy: ProxyObject;
  properties: DBusProperties;
  playerInterface: MprisPlayer;
  playlistsInterface: MprisPlaylists | null;
  trackId: string | null;
  state: MediaPlaybackState;
}

export class MediaControlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MediaControlError';
  }
}

const unwrap = (value: unknown): unknown => {
  let result = value;
  while (result instanceof Variant) result = result.value;
  return result;
};

const asRecord = (value: unknown): Record<string, unknown> => {
  const unwrapped = unwrap(value);
  if (typeof unwrapped !== 'object' || unwrapped === null || Array.isArray(unwrapped)) return {};
  return Object.fromEntries(
    Object.entries(unwrapped).map(([key, item]) => [key, unwrap(item)])
  );
};

const asString = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 ? value : null;

const asStringArray = (value: unknown): string[] => {
  if (typeof value === 'string') return [value];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
};

const asFiniteNumber = (value: unknown): number | null => {
  const number = typeof value === 'bigint' ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : null;
};

const microsecondsToSeconds = (value: unknown): number | null => {
  const microseconds = asFiniteNumber(value);
  return microseconds === null ? null : microseconds / 1_000_000;
};

const createTrack = (metadata: Record<string, unknown>): MediaTrack => ({
  title: asString(metadata['xesam:title']),
  artists: asStringArray(metadata['xesam:artist']),
  album: asString(metadata['xesam:album']),
  durationSeconds: microsecondsToSeconds(metadata['mpris:length'])
});

const getArtwork = (artUrl: string | null): { url: string | null; filePath: string | null } => {
  if (!artUrl) return { url: null, filePath: null };

  try {
    const url = new URL(artUrl);
    if (url.protocol === 'file:') {
      return { url: '/media/cover-art', filePath: fileURLToPath(url) };
    }
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      return { url: artUrl, filePath: null };
    }
  } catch {
    return { url: null, filePath: null };
  }

  return { url: null, filePath: null };
};

export class MprisMediaService {
  private bus: MessageBus | undefined;
  private currentArtworkFilePath: string | null = null;
  private latestPlayers: PlayerCandidate[] = [];
  private selectedPlayerId: string | null = null;
  private readonly warnedPlayerFailures = new Set<string>();
  private readonly warnedTrackListFailures = new Set<string>();

  getArtworkFilePath(): string | null {
    return this.currentArtworkFilePath;
  }

  async getPlaybackSnapshot(): Promise<MediaPlaybackSnapshot> {
    return this.createSnapshot(await this.getPlayers());
  }

  async selectPlayer(playerId: string | null): Promise<MediaPlaybackSnapshot> {
    const players = await this.getPlayers();
    if (playerId && !players.some(({ serviceName }) => serviceName === playerId)) {
      throw new MediaControlError('That media player is no longer available.');
    }

    this.selectedPlayerId = playerId;
    return this.createSnapshot(players);
  }

  async execute(command: MediaCommand): Promise<void> {
    if (this.latestPlayers.length === 0) {
      this.latestPlayers = await this.getPlayers();
    }
    const selected =
      (this.selectedPlayerId &&
        this.latestPlayers.find(({ serviceName }) => serviceName === this.selectedPlayerId)) ??
      this.latestPlayers.find(({ state }) => state.playbackStatus === 'Playing') ??
      this.latestPlayers.find(({ state }) => state.playbackStatus === 'Paused') ??
      this.latestPlayers[0];

    if (!selected) throw new MediaControlError('No MPRIS media player is available.');

    const { state, playerInterface, properties, trackId } = selected;
    switch (command.type) {
      case 'play-pause':
        if (!state.capabilities.canControl) {
          throw new MediaControlError('The active player cannot be controlled.');
        }
        if (state.playbackStatus === 'Playing' && !state.capabilities.canPause) {
          throw new MediaControlError('The active player does not support pausing.');
        }
        if (state.playbackStatus !== 'Playing' && !state.capabilities.canPlay) {
          throw new MediaControlError('The active player does not support playback.');
        }
        await playerInterface.PlayPause();
        return;
      case 'next':
        if (!state.capabilities.canGoNext) {
          throw new MediaControlError('The active player does not support skipping forward.');
        }
        await playerInterface.Next();
        return;
      case 'previous':
        if (!state.capabilities.canGoPrevious) {
          throw new MediaControlError('The active player does not support skipping backward.');
        }
        await playerInterface.Previous();
        return;
      case 'seek': {
        if (!state.capabilities.canSeek || !trackId) {
          throw new MediaControlError('The active player does not support seeking.');
        }
        const positionSeconds =
          state.durationSeconds === null
            ? command.positionSeconds
            : Math.min(command.positionSeconds, state.durationSeconds);
        await playerInterface.SetPosition(trackId, BigInt(Math.round(positionSeconds * 1_000_000)));
        return;
      }
      case 'set-volume':
        if (!state.capabilities.canControl) {
          throw new MediaControlError('The active player cannot be controlled.');
        }
        await properties.Set(PLAYER_INTERFACE, 'Volume', new Variant('d', command.volume));
        return;
      case 'toggle-shuffle':
        if (!state.capabilities.canControl || state.shuffle === null) {
          throw new MediaControlError('The active player does not support shuffle control.');
        }
        await properties.Set(PLAYER_INTERFACE, 'Shuffle', new Variant('b', !state.shuffle));
        return;
      case 'cycle-repeat': {
        if (!state.capabilities.canControl || state.loopStatus === null) {
          throw new MediaControlError('The active player does not support repeat control.');
        }
        const statuses: Array<NonNullable<MediaPlaybackState['loopStatus']>> = [
          'None',
          'Track',
          'Playlist'
        ];
        const nextStatus =
          statuses[(statuses.indexOf(state.loopStatus) + 1) % statuses.length];
        await properties.Set(PLAYER_INTERFACE, 'LoopStatus', new Variant('s', nextStatus));
        return;
      }
    }
  }

  async activatePlaylist(playlistId: string): Promise<void> {
    const selected = this.getSelectedPlayer();
    if (!selected?.playlistsInterface) {
      throw new MediaControlError('The selected player does not expose playlists.');
    }
    if (!selected.state.capabilities.canControl) {
      throw new MediaControlError('The selected player cannot be controlled.');
    }
    const playlists = await this.getPlaylists(
      selected.serviceName,
      selected.properties,
      selected.playlistsInterface
    );
    if (!playlists?.some((playlist) => playlist.id === playlistId)) {
      throw new MediaControlError('That playlist is no longer available.');
    }
    await selected.playlistsInterface.ActivatePlaylist(playlistId);
  }

  private getBus(): MessageBus {
    if (!this.bus) {
      this.bus = sessionBus();
      this.bus.on('error', (error: unknown) => {
        console.error('Session D-Bus error:', error);
      });
    }
    return this.bus;
  }

  private async getPlayers(): Promise<PlayerCandidate[]> {
    const bus = this.getBus();
    const dbusObject = await bus.getProxyObject(DBUS_INTERFACE, '/org/freedesktop/DBus');
    const dbus = dbusObject.getInterface<DBusDaemon>(DBUS_INTERFACE);
    const names = (await dbus.ListNames())
      .filter((name) => name.startsWith(MPRIS_PREFIX))
      .sort();

    const players = await Promise.all(
      names.map(async (serviceName) => {
        try {
          const player = await this.getPlayer(bus, serviceName);
          this.warnedPlayerFailures.delete(serviceName);
          return player;
        } catch (error) {
          if (!this.warnedPlayerFailures.has(serviceName)) {
            console.warn(`Unable to read MPRIS player ${serviceName}:`, error);
            this.warnedPlayerFailures.add(serviceName);
          }
          return null;
        }
      })
    );

    return players.filter((player): player is PlayerCandidate => player !== null);
  }

  private async createSnapshot(players: PlayerCandidate[]): Promise<MediaPlaybackSnapshot> {
    this.latestPlayers = players;
    const requestedPlayer = this.selectedPlayerId
      ? players.find(({ serviceName }) => serviceName === this.selectedPlayerId)
      : undefined;
    if (this.selectedPlayerId && !requestedPlayer) this.selectedPlayerId = null;

    const selected =
      requestedPlayer ??
      players.find(({ state }) => state.playbackStatus === 'Playing') ??
      players.find(({ state }) => state.playbackStatus === 'Paused') ??
      players[0];

    let playlists: MediaPlaylist[] | null = null;
    if (selected) {
      selected.state.nextUp = await this.getNextUp(
        selected.serviceName,
        selected.proxy,
        selected.properties,
        selected.trackId
      );
      playlists = selected.playlistsInterface
        ? await this.getPlaylists(
            selected.serviceName,
            selected.properties,
            selected.playlistsInterface
          )
        : null;
      this.currentArtworkFilePath = getArtwork(selected.state.coverArtUrl).filePath;
    } else {
      this.currentArtworkFilePath = null;
    }

    const playerOptions: MediaPlayerOption[] = players.map(({ serviceName, state }) => ({
      id: serviceName,
      name: state.player,
      playbackStatus: state.playbackStatus
    }));

    return {
      state: selected?.state ?? null,
      players: playerOptions,
      playlists
    };
  }

  private async getPlayer(bus: MessageBus, serviceName: string): Promise<PlayerCandidate> {
    const proxy = await bus.getProxyObject(serviceName, MPRIS_OBJECT_PATH);
    const properties = proxy.getInterface<DBusProperties>(DBUS_PROPERTIES_INTERFACE);
    const playerInterface = proxy.getInterface<MprisPlayer>(PLAYER_INTERFACE);
    const playlistsInterface = proxy.interfaces[PLAYLISTS_INTERFACE]
      ? proxy.getInterface<MprisPlaylists>(PLAYLISTS_INTERFACE)
      : null;
    const [rootProperties, playerProperties] = await Promise.all([
      properties.GetAll(ROOT_INTERFACE),
      properties.GetAll(PLAYER_INTERFACE)
    ]);
    const root = asRecord(rootProperties);
    const player = asRecord(playerProperties);
    const metadata = asRecord(player.Metadata);
    const trackId = asString(metadata['mpris:trackid']);
    const art = getArtwork(asString(metadata['mpris:artUrl']));
    const status = player.PlaybackStatus;
    return {
      serviceName,
      proxy,
      properties,
      playerInterface,
      playlistsInterface,
      trackId,
      state: {
        ...createTrack(metadata),
        playerId: serviceName,
        player: asString(root.Identity) ?? serviceName.slice(MPRIS_PREFIX.length),
        playbackStatus:
          status === 'Playing' || status === 'Paused' || status === 'Stopped' ? status : 'Stopped',
        coverArtUrl: art.url,
        positionSeconds: microsecondsToSeconds(player.Position),
        volume: asFiniteNumber(player.Volume),
        shuffle: typeof player.Shuffle === 'boolean' ? player.Shuffle : null,
        loopStatus:
          player.LoopStatus === 'None' ||
          player.LoopStatus === 'Track' ||
          player.LoopStatus === 'Playlist'
            ? player.LoopStatus
            : null,
        nextUp: null,
        capabilities: {
          canControl: player.CanControl === true,
          canPlay: player.CanPlay === true,
          canPause: player.CanPause === true,
          canGoNext: player.CanGoNext === true,
          canGoPrevious: player.CanGoPrevious === true,
          canSeek: player.CanSeek === true
        }
      }
    };
  }

  private getSelectedPlayer(): PlayerCandidate | undefined {
    return (
      (this.selectedPlayerId &&
        this.latestPlayers.find(({ serviceName }) => serviceName === this.selectedPlayerId)) ||
      this.latestPlayers.find(({ state }) => state.playbackStatus === 'Playing') ||
      this.latestPlayers.find(({ state }) => state.playbackStatus === 'Paused') ||
      this.latestPlayers[0]
    );
  }

  private async getPlaylists(
    serviceName: string,
    properties: DBusProperties,
    playlistsInterface: MprisPlaylists
  ): Promise<MediaPlaylist[] | null> {
    try {
      const playlistProperties = asRecord(await properties.GetAll(PLAYLISTS_INTERFACE));
      const orderings = asStringArray(playlistProperties.Orderings);
      const [playlists] = await playlistsInterface.GetPlaylists(
        0,
        100,
        orderings[0] ?? 'Alphabetical',
        false
      );
      this.warnedTrackListFailures.delete(`${serviceName}:playlists`);
      return playlists.map(([id, name, iconUrl]) => ({ id, name, iconUrl }));
    } catch (error) {
      const warningKey = `${serviceName}:playlists`;
      if (!this.warnedTrackListFailures.has(warningKey)) {
        console.warn(`Unable to read MPRIS playlists for ${serviceName}:`, error);
        this.warnedTrackListFailures.add(warningKey);
      }
      return null;
    }
  }

  private async getNextUp(
    serviceName: string,
    proxy: ProxyObject,
    properties: DBusProperties,
    currentTrackId: string | null
  ): Promise<MediaTrack[] | null> {
    if (!proxy.interfaces[TRACK_LIST_INTERFACE]) return null;

    try {
      const trackList = proxy.getInterface<MprisTrackList>(TRACK_LIST_INTERFACE);
      const trackListProperties = asRecord(await properties.GetAll(TRACK_LIST_INTERFACE));
      const tracks = trackListProperties.Tracks;
      if (!Array.isArray(tracks) || !currentTrackId) return [];

      const currentIndex = tracks.indexOf(currentTrackId);
      const nextTrackId = currentIndex >= 0 ? tracks[currentIndex + 1] : undefined;
      if (typeof nextTrackId !== 'string') return [];

      const [metadata] = await trackList.GetTracksMetadata([nextTrackId]);
      this.warnedTrackListFailures.delete(serviceName);
      return metadata ? [createTrack(asRecord(metadata))] : [];
    } catch (error) {
      if (!this.warnedTrackListFailures.has(serviceName)) {
        console.warn(`Unable to read MPRIS next-up track for ${serviceName}:`, error);
        this.warnedTrackListFailures.add(serviceName);
      }
      return null;
    }
  }
}

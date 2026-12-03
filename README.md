# Terracotta Desk

A self-hosted dashboard for monitoring and controlling your workstation. It combines
live system telemetry, Linux media controls, and productivity tools in a browser UI,
with productivity data stored locally in SQLite.

## Features

- Live CPU, memory, network, GPU, sensor, filesystem, and process information.
- Linux media playback controls, player selection, playlists, audio output routing,
  and an optional audio spectrum visualizer.
- Notes, tasks, reminders, calendar events, timers, and weekly focus summaries.
- A responsive dashboard served directly by the backend, with live updates over
  Socket.IO.

## Requirements

- Node.js 20.19 or newer.
- Linux with a logged-in desktop session for MPRIS media controls.
- `pactl` for audio output selection, and `parec` plus an available monitor source
  for the optional audio spectrum visualizer.

System telemetry depends on what the host operating system and hardware expose.
The dashboard and productivity features can run without the optional Linux audio
tools.

## Getting started

```sh
cp .env.example .env
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The local `.env` file is
ignored by git; edit it to change the port, database path, or allowed frontend
origin.

### Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | HTTP and Socket.IO server port. |
| `SQLITE_PATH` | `./data/terracotta.sqlite` | SQLite database path; absolute or relative to the project directory. |
| `NODE_ENV` | `development` | Node.js environment. |
| `CORS_ORIGIN` | `http://localhost:3000` | Allowed frontend origin. |

### NPM scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Run the backend with TypeScript watch mode. |
| `npm run build` | Compile TypeScript into `dist/`. |
| `npm start` | Run the compiled server. |
| `npm run type-check` | Type-check without emitting files. |
| `npm test` | Run the productivity store tests. |

## Dashboard

The backend serves the legacy-browser-friendly dashboard from `public/` at `/`. It
uses plain ES5 JavaScript and the Socket.IO 2.x browser client, with Engine.IO 3
compatibility enabled on the server. Open `http://<laptop-lan-ip>:<PORT>/` on the
iPad while both devices are on the same local network. Find the laptop's address
with `hostname -I`. Allow the configured `PORT` through the laptop firewall if needed.

The detailed screens are available at `/system-monitor.html`, `/media-audio.html`,
`/tasks-reminders.html`, `/notes-ideas.html`, `/calendar-events.html`, and
`/timers-focus.html`. They use the local Socket.IO connection and do not load
external frontend assets.

Tasks, reminders, notes, calendar events, timers, and completed focus sessions are
stored in `./data/terracotta.sqlite` by default. Set `SQLITE_PATH` to an absolute
or project-relative path to use a different database file. The database and its
WAL files are excluded from version control. The backend creates its tables on
startup; no separate database server or migration command is needed.

The productivity API is mounted at `/productivity`: `/notes`, `/tasks`,
`/reminders`, `/events`, `/timers`, and `/focus/week`. Mutations are validated,
persisted to SQLite, and broadcast to connected dashboard clients as
`productivity:changed`. Due reminders emit `productivity:reminder-fired` once;
the dashboard displays an in-page alert while connected. Timers continue counting
down in the backend while the browser is closed.

Run the backend as the logged-in user whose media players should be controlled. The
dashboard and media integration have been smoke-tested in this project, but the
dashboard still needs to be checked on the actual iPad/iOS version.

## Socket.IO

The backend exposes Socket.IO on the same host and port as Express. Set `CORS_ORIGIN`
to the frontend origin if the frontend is hosted separately. The bundled dashboard
connects to the same origin automatically:

```ts
import { io } from 'socket.io-client';

const socket = io('http://localhost:3000');
```

The Socket.IO handshake accepts the configured origin or a same-origin request (so
the iPad can use the laptop's changing LAN IP). This is not authentication: do not
expose media controls to untrusted clients or networks.

### System stats

Listen for `system:stats` to receive a snapshot immediately on connect and then once
per second while clients are connected. This event is managed in the system-stats
module. The payload contains `cpuLoad`, memory totals in bytes, per-interface network
rates in bytes per second (a rate is `null` until available), CPU model/speed/per-core
load, GPU utilization and sensors where the driver exposes them, filesystem usage,
temperature readings, a top-24 process list, uptime, and an ISO `timestamp`.
Unavailable hardware values are represented as `null` or an empty list rather than
mock readings. `GET /system/stats` returns the same snapshot over HTTP.

Fan profiles are intentionally not remotely controllable: generic fan-control
interfaces are hardware-specific and can override firmware safety behavior. GPU fan
percentage is included only when the graphics driver reports it; Linux fan RPM
readings are collected from readable `/sys/class/hwmon` sensors.

### Linux media playback

Media state and controls are managed in the media module using MPRIS over the Linux
session D-Bus. Run the backend as the same logged-in user as the media players so it
can access that user's session bus. Only players that publish an MPRIS interface can
be discovered or controlled. The optional spectrum monitor reads the default output's
PulseAudio/PipeWire monitor stream in memory, computes frequency bands, then discards
the samples; it does not save or transmit raw audio.

Listen for `media:state` to receive the current track, playback status, position and
duration in seconds, volume from `0` to `1`, capabilities, and `nextUp`. The event is
sent once per second while clients are connected. It is `null` if there is no MPRIS
player, and `nextUp` is `null` when the selected player does not expose an MPRIS
TrackList. HTTP(S) cover art is sent as its original URL; local file cover art is
available from `GET /media/cover-art`.

The `media:players` event lists discoverable MPRIS applications. Select an application
with `media:select-player` and `{ playerId }`, using the matching `id` from that list.
Send an empty `playerId` to follow the active player automatically. Media controls
target the selected application.

Send commands with a Socket.IO acknowledgement callback:

```ts
socket.on('media:state', (state) => console.log(state));

socket.emit('media:command', { type: 'play-pause' }, (result) => {
  if (!result.ok) console.error(result.error);
});
```

Supported command payloads are `{ type: 'play-pause' }`, `{ type: 'next' }`,
`{ type: 'previous' }`, `{ type: 'seek', positionSeconds: 30 }` (absolute position),
`{ type: 'set-volume', volume: 0.5 }` (range `0`–`1`), `{ type: 'toggle-shuffle' }`,
and `{ type: 'cycle-repeat' }`. Unsupported player operations return
`{ ok: false, error }` in the acknowledgement.

The `media:playlists` event contains MPRIS playlists for the selected player, or `null`
when playlists are unsupported. Activate one with `media:activate-playlist` and
`{ playlistId }`.

On Linux systems with PulseAudio or PipeWire's PulseAudio compatibility server, the
`media:outputs` event lists available output devices. Use `media:select-output` with
`{ outputId }` to change the default output and move active streams when supported.
This needs `pactl` on `PATH`.

The `media:spectrum` event contains 24 frequency-band levels from 0 to 100. It is
computed locally from the default output's monitor source using `parec`; the audio
samples are not stored or sent to the browser. The capture requests low-latency
buffers and sends the newest complete analysis frame to keep the visualizer responsive.
Install `parec` and ensure the default output exposes a monitor source for this
visualizer to work. A missing monitor source does not affect other media controls.

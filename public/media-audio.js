(function () {
  var byId = function (id) { return document.getElementById(id); };
  var playerSelect = byId('player-select');
  var outputSelect = byId('output-select');
  var mediaState = null;
  var mediaPosition = 0;
  var mediaPositionReceivedAt = 0;
  var currentArtwork = '';
  var isFollowingActivePlayer = true;
  var isSeeking = false;
  var isChangingVolume = false;
  var spectrumAvailable = null;
  var volumeTimer = null;
  var socket;

  function setText(id, value) {
    byId(id).textContent = value;
  }

  function formatTime(seconds) {
    if (typeof seconds !== 'number' || !isFinite(seconds) || seconds < 0) return '0:00';
    var total = Math.floor(seconds);
    var hours = Math.floor(total / 3600);
    var minutes = Math.floor((total % 3600) / 60);
    var secs = total % 60;
    if (hours > 0) {
      return hours + ':' + (minutes < 10 ? '0' : '') + minutes + ':' +
        (secs < 10 ? '0' : '') + secs;
    }
    return minutes + ':' + (secs < 10 ? '0' : '') + secs;
  }

  function formatDuration(seconds) {
    return typeof seconds === 'number' && isFinite(seconds) ? formatTime(seconds) : '--:--';
  }

  function setArtwork(url, state) {
    var image = byId('media-cover');
    var placeholder = byId('cover-placeholder');
    var key = (url || '') + '|' + (state ? state.playerId + ':' + state.title : '');
    if (key === currentArtwork) return;
    currentArtwork = key;
    if (!url) {
      image.style.display = 'none';
      placeholder.style.display = 'flex';
      image.removeAttribute('src');
      return;
    }
    image.onload = function () {
      image.style.display = 'block';
      placeholder.style.display = 'none';
    };
    image.onerror = function () {
      image.style.display = 'none';
      placeholder.style.display = 'flex';
    };
    image.src = url.indexOf('/media/cover-art') === 0
      ? url + '?track=' + encodeURIComponent(state.title || '')
      : url;
  }

  function renderPlayers(players) {
    var selectedId = isFollowingActivePlayer
      ? (mediaState && mediaState.playerId)
      : playerSelect.value;
    var option;
    var i;
    while (playerSelect.firstChild) playerSelect.removeChild(playerSelect.firstChild);
    option = document.createElement('option');
    option.value = '';
    option.textContent = 'Automatic — active player';
    playerSelect.appendChild(option);
    for (i = 0; i < players.length; i += 1) {
      option = document.createElement('option');
      option.value = players[i].id;
      option.textContent = players[i].name + ' · ' + players[i].playbackStatus;
      playerSelect.appendChild(option);
    }
    playerSelect.disabled = players.length === 0;
    playerSelect.value = selectedId || '';
    if (!players.length) playerSelect.options[0].textContent = 'No MPRIS players found';
  }

  function renderPlaylists(playlists) {
    var list = byId('playlist-list');
    var i;
    var button;
    var title;
    var detail;
    while (list.firstChild) list.removeChild(list.firstChild);
    if (playlists === null) {
      setText('playlist-count', 'Not supported');
      list.innerHTML = '<p class="empty-state">This player does not expose a playlist library.</p>';
      return;
    }
    setText('playlist-count', playlists.length + ' playlists');
    if (!playlists.length) {
      list.innerHTML = '<p class="empty-state">No playlists are available from this player.</p>';
      return;
    }
    for (i = 0; i < playlists.length; i += 1) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'playlist-item';
      button.setAttribute('data-playlist-id', playlists[i].id);
      title = document.createElement('span');
      title.textContent = playlists[i].name || 'Untitled playlist';
      detail = document.createElement('span');
      detail.textContent = 'PLAY';
      button.appendChild(title);
      button.appendChild(detail);
      list.appendChild(button);
    }
  }

  function renderQueue(tracks) {
    var list = byId('next-up');
    var i;
    var row;
    var title;
    var metadata;
    while (list.firstChild) list.removeChild(list.firstChild);
    if (tracks === null) {
      list.innerHTML = '<p class="empty-state">This player does not expose its queue.</p>';
      return;
    }
    if (!tracks.length) {
      list.innerHTML = '<p class="empty-state">Nothing queued next.</p>';
      return;
    }
    for (i = 0; i < tracks.length; i += 1) {
      row = document.createElement('div');
      row.className = 'queue-item';
      title = document.createElement('span');
      title.textContent = tracks[i].title || 'Unknown track';
      metadata = document.createElement('span');
      metadata.textContent = (tracks[i].artists || []).join(', ') || formatDuration(tracks[i].durationSeconds);
      row.appendChild(title);
      row.appendChild(metadata);
      list.appendChild(row);
    }
  }

  function playbackPositionNow() {
    if (!mediaState) return 0;
    if (mediaState.playbackStatus === 'Playing') {
      return mediaPosition + Math.max(0, Date.now() - mediaPositionReceivedAt) / 1000;
    }
    return mediaPosition;
  }

  function renderPosition() {
    var duration;
    var position;
    if (!mediaState) return;
    duration = typeof mediaState.durationSeconds === 'number' ? mediaState.durationSeconds : 0;
    position = playbackPositionNow();
    if (duration > 0) position = Math.min(position, duration);
    setText('time-elapsed', formatTime(position));
    if (!isSeeking) byId('track-scrubber').value = Math.floor(position);
  }

  function updateMedia(state) {
    var capabilities;
    var duration;
    mediaState = state;
    setText('command-message', '');
    if (!state) {
      setText('playback-status', 'NO PLAYER');
      setText('media-title', 'Nothing is playing');
      setText('media-artist', 'Start an MPRIS-compatible media app');
      setText('media-album', '');
      byId('track-scrubber').disabled = true;
      byId('previous-button').disabled = true;
      byId('next-button').disabled = true;
      byId('play-pause-button').disabled = true;
      byId('volume-slider').disabled = true;
      byId('shuffle-button').disabled = true;
      byId('repeat-button').disabled = true;
      setText('time-elapsed', '0:00');
      setText('time-total', '0:00');
      setText('volume-value', '--');
      setArtwork(null, null);
      renderQueue(null);
      return;
    }
    capabilities = state.capabilities || {};
    setText('playback-status', (state.playbackStatus || 'Stopped').toUpperCase());
    setText('media-title', state.title || 'Unknown track');
    setText('media-artist', state.artists && state.artists.length
      ? state.artists.join(', ') : (state.player || 'Unknown artist'));
    setText('media-album', state.album || '');
    setArtwork(state.coverArtUrl, state);

    duration = typeof state.durationSeconds === 'number' ? state.durationSeconds : 0;
    mediaPosition = typeof state.positionSeconds === 'number' ? state.positionSeconds : 0;
    mediaPositionReceivedAt = Date.now();
    byId('track-scrubber').max = duration > 0 ? Math.floor(duration) : 1;
    byId('track-scrubber').disabled = !capabilities.canSeek || duration <= 0;
    setText('time-total', formatTime(duration));
    byId('previous-button').disabled = !capabilities.canGoPrevious;
    byId('next-button').disabled = !capabilities.canGoNext;
    byId('play-pause-button').disabled = !capabilities.canControl ||
      (state.playbackStatus === 'Playing' ? !capabilities.canPause : !capabilities.canPlay);
    byId('play-pause-button').textContent = state.playbackStatus === 'Playing' ? 'Ⅱ' : '▶';
    byId('play-pause-button').setAttribute('aria-label',
      state.playbackStatus === 'Playing' ? 'Pause playback' : 'Start playback');
    byId('shuffle-button').disabled = !capabilities.canControl ||
      (state.shuffle !== true && state.shuffle !== false);
    byId('shuffle-button').className = state.shuffle ? 'active' : '';
    byId('repeat-button').disabled = !capabilities.canControl || !state.loopStatus;
    byId('repeat-button').className = state.loopStatus && state.loopStatus !== 'None' ? 'active' : '';
    byId('repeat-button').setAttribute('title', 'Repeat: ' + (state.loopStatus || 'unsupported'));
    if (!isChangingVolume && typeof state.volume === 'number') {
      byId('volume-slider').value = Math.max(0, Math.min(1, state.volume));
      setText('volume-value', Math.round(state.volume * 100) + '%');
    }
    byId('volume-slider').disabled = !capabilities.canControl || typeof state.volume !== 'number';
    renderQueue(state.nextUp);
    renderPosition();
  }

  function sendCommand(command, onComplete) {
    if (!socket || !socket.connected) {
      setText('command-message', 'Not connected to the workstation.');
      if (onComplete) onComplete(false);
      return;
    }
    socket.emit('media:command', command, function (result) {
      if (!result || !result.ok) {
        setText('command-message', result && result.error ? result.error : 'The media command failed.');
        if (onComplete) onComplete(false);
        return;
      }
      setText('command-message', '');
      if (onComplete) onComplete(true);
    });
  }

  function selectPlayer(playerId) {
    isFollowingActivePlayer = !playerId;
    playerSelect.disabled = true;
    socket.emit('media:select-player', { playerId: playerId }, function (result) {
      playerSelect.disabled = false;
      if (!result || !result.ok) {
        setText('command-message', result && result.error ? result.error : 'Unable to select player.');
      } else {
        setText('command-message', '');
      }
    });
  }

  function renderOutputs(outputs) {
    var option;
    var i;
    while (outputSelect.firstChild) outputSelect.removeChild(outputSelect.firstChild);
    for (i = 0; i < outputs.length; i += 1) {
      option = document.createElement('option');
      option.value = outputs[i].id;
      option.textContent = outputs[i].name + (outputs[i].isDefault ? ' · Default' : '');
      outputSelect.appendChild(option);
    }
    outputSelect.disabled = outputs.length === 0;
    if (!outputs.length) {
      option = document.createElement('option');
      option.value = '';
      option.textContent = 'No audio outputs found';
      outputSelect.appendChild(option);
      return;
    }
    for (i = 0; i < outputs.length; i += 1) {
      if (outputs[i].isDefault) {
        outputSelect.value = outputs[i].id;
        break;
      }
    }
  }

  function renderSpectrum(frame) {
    var container = byId('spectrum-bars');
    var i;
    var bar;
    if (!container.childNodes.length) {
      for (i = 0; i < 24; i += 1) {
        bar = document.createElement('i');
        bar.className = 'spectrum-bar';
        container.appendChild(bar);
      }
    }
    if (!frame || !frame.available) {
      if (spectrumAvailable !== false) {
        setText('spectrum-status', frame && frame.error ? 'Unavailable' : 'Waiting for audio');
      }
      spectrumAvailable = false;
    } else if (spectrumAvailable !== true) {
      setText('spectrum-status', 'LIVE');
      spectrumAvailable = true;
    }
    for (i = 0; i < container.childNodes.length; i += 1) {
      container.childNodes[i].style.height =
        frame && frame.available && typeof frame.bands[i] === 'number'
          ? Math.max(2, frame.bands[i]) + '%'
          : '2px';
    }
  }

  byId('theme-toggle').onclick = function () {
    var isDark = document.documentElement.classList.toggle('dark');
    setText('theme-icon', isDark ? '☼' : '☾');
    setText('theme-label', isDark ? 'Light mode' : 'Dark mode');
    byId('theme-toggle').setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
  };
  playerSelect.addEventListener('change', function () { selectPlayer(this.value); });
  byId('previous-button').onclick = function () { sendCommand({ type: 'previous' }); };
  byId('play-pause-button').onclick = function () { sendCommand({ type: 'play-pause' }); };
  byId('next-button').onclick = function () { sendCommand({ type: 'next' }); };
  byId('shuffle-button').onclick = function () { sendCommand({ type: 'toggle-shuffle' }); };
  byId('repeat-button').onclick = function () { sendCommand({ type: 'cycle-repeat' }); };
  byId('track-scrubber').addEventListener('input', function () {
    isSeeking = true;
    setText('time-elapsed', formatTime(Number(this.value)));
  });
  byId('track-scrubber').addEventListener('change', function () {
    if (mediaState) {
      mediaPosition = Number(this.value);
      mediaPositionReceivedAt = Date.now();
      sendCommand({ type: 'seek', positionSeconds: mediaPosition });
    }
    isSeeking = false;
  });
  byId('volume-slider').addEventListener('input', function () {
    var slider = this;
    isChangingVolume = true;
    setText('volume-value', Math.round(Number(slider.value) * 100) + '%');
    if (volumeTimer) clearTimeout(volumeTimer);
    volumeTimer = setTimeout(function () {
      volumeTimer = null;
      sendCommand({ type: 'set-volume', volume: Number(slider.value) }, function (ok) {
        if (!ok) isChangingVolume = false;
        else setTimeout(function () { isChangingVolume = false; }, 350);
      });
    }, 100);
  });
  byId('volume-slider').addEventListener('change', function () {
    if (volumeTimer) {
      clearTimeout(volumeTimer);
      volumeTimer = null;
      sendCommand({ type: 'set-volume', volume: Number(this.value) }, function (ok) {
        isChangingVolume = false;
        if (!ok) setText('command-message', 'Unable to set player volume.');
      });
    }
  });
  byId('playlist-list').addEventListener('click', function (event) {
    var target = event.target;
    while (target && target !== this && !target.getAttribute('data-playlist-id')) target = target.parentNode;
    if (!target || target === this) return;
    target.disabled = true;
    socket.emit('media:activate-playlist', { playlistId: target.getAttribute('data-playlist-id') }, function (result) {
      target.disabled = false;
      setText('command-message', result && result.ok ? '' :
        (result && result.error ? result.error : 'Unable to activate playlist.'));
    });
  });
  outputSelect.addEventListener('change', function () {
    var selectedId = this.value;
    outputSelect.disabled = true;
    setText('output-message', 'Changing workstation output…');
    socket.emit('media:select-output', { outputId: selectedId }, function (result) {
      outputSelect.disabled = false;
      setText('output-message', result && result.ok ? 'Output changed.' :
        (result && result.error ? result.error : 'Unable to change audio output.'));
    });
  });

  setInterval(renderPosition, 250);
  if (typeof io !== 'function') return;
  socket = io();
  socket.on('connect', function () {
    setText('connection', 'WORKSTATION ONLINE');
    byId('connection').className = 'connection-pill connected';
    byId('sidebar-status-dot').className = 'status-dot connected';
  });
  socket.on('disconnect', function () {
    setText('connection', 'RECONNECTING');
    byId('connection').className = 'connection-pill disconnected';
    byId('sidebar-status-dot').className = 'status-dot disconnected';
  });
  socket.on('connect_error', function () {
    setText('connection', 'CONNECTION ERROR');
    byId('connection').className = 'connection-pill disconnected';
    byId('sidebar-status-dot').className = 'status-dot disconnected';
  });
  socket.on('media:state', updateMedia);
  socket.on('media:players', renderPlayers);
  socket.on('media:playlists', renderPlaylists);
  socket.on('media:outputs', renderOutputs);
  socket.on('media:outputs-error', function (result) {
    setText('output-message', result && result.error ? result.error : 'Audio outputs are unavailable.');
  });
  socket.on('media:spectrum', renderSpectrum);
  socket.on('media:command-error', function (result) {
    setText('command-message', result && result.error ? result.error : 'The media command failed.');
  });
})();

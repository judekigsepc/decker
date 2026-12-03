(function () {
  var byId = function (id) { return document.getElementById(id); };
  var connection = byId('connection');
  var sidebarStatus = byId('sidebar-status-dot');
  var playerSelect = byId('player-select');
  var mediaState = null;
  var mediaPosition = 0;
  var mediaPositionReceivedAt = 0;
  var currentArtwork = '';
  var isSeeking = false;
  var isChangingVolume = false;
  var volumeTimer = null;
  var volumeReleaseTimer = null;
  var lastVolumeValue = null;
  var lastVolumeCommandAt = 0;
  var timerDeadline = null;
  var timerRemaining = 25 * 60;
  var timerInterval = null;
  var focusTimer = null;
  var focusMinutes = 25;
  var calendarKey = '';
  var isFollowingActivePlayer = true;
  var socket;

  function setText(id, value) {
    byId(id).textContent = value;
  }

  function setConnection(text, status) {
    connection.textContent = text;
    connection.className = 'connection-pill ' + status;
    sidebarStatus.className = 'status-dot ' + status;
    sidebarStatus.title = text;
  }

  function productivityRequest(method, path, body, callback) {
    var xhr = new XMLHttpRequest();
    xhr.open(method, '/productivity' + path, true);
    xhr.setRequestHeader('Accept', 'application/json');
    if (body !== null && body !== undefined) {
      xhr.setRequestHeader('Content-Type', 'application/json');
    }
    xhr.onreadystatechange = function () {
      var result = null;
      if (xhr.readyState !== 4) return;
      if (xhr.responseText) {
        try {
          result = JSON.parse(xhr.responseText);
        } catch (error) {
          callback(new Error('Invalid response from the workstation.'));
          return;
        }
      }
      if (xhr.status < 200 || xhr.status >= 300) {
        callback(new Error(result && result.error ? result.error : 'Unable to load productivity data.'));
        return;
      }
      callback(null, result);
    };
    xhr.onerror = function () {
      callback(new Error('Could not connect to the workstation.'));
    };
    xhr.send(body === null || body === undefined ? null : JSON.stringify(body));
  }

  function renderSummaryItems(containerId, items, emptyMessage) {
    var container = byId(containerId);
    var i;
    var row;
    var title;
    var detail;
    while (container.firstChild) container.removeChild(container.firstChild);
    if (!items.length) {
      container.textContent = emptyMessage;
      return;
    }
    for (i = 0; i < items.length; i += 1) {
      row = document.createElement('div');
      row.className = 'event-preview';
      title = document.createElement('strong');
      title.textContent = items[i].title;
      row.appendChild(title);
      if (items[i].detail) {
        detail = document.createElement('span');
        detail.textContent = items[i].detail;
        row.appendChild(detail);
      }
      container.appendChild(row);
    }
  }

  function loadProductivitySummaries() {
    var now = new Date();
    var start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    productivityRequest('GET', '/tasks', null, function (error, tasks) {
      var open = [];
      var i;
      if (error) {
        byId('overview-task-count').textContent = 'UNAVAILABLE';
        renderSummaryItems('overview-task-preview', [], error.message);
        return;
      }
      for (i = 0; i < tasks.length; i += 1) {
        if (!tasks[i].completed) open.push(tasks[i]);
      }
      byId('overview-task-count').textContent = open.length + ' OPEN';
      renderSummaryItems('overview-task-preview', open.slice(0, 2).map(function (task) {
        return { title: task.title, detail: task.dueAt ? new Date(task.dueAt).toLocaleString() : task.category };
      }), 'No open tasks. Add one from the Tasks screen.');
    });
    productivityRequest('GET', '/events?from=' + encodeURIComponent(start.toISOString()) +
      '&to=' + encodeURIComponent(end.toISOString()), null, function (error, events) {
      var items = [];
      var i;
      if (error) {
        byId('overview-event-count').textContent = 'UNAVAILABLE';
        renderSummaryItems('overview-event-preview', [], error.message);
        return;
      }
      byId('overview-event-count').textContent = events.length + (events.length === 1 ? ' EVENT' : ' EVENTS');
      for (i = 0; i < events.length && i < 3; i += 1) {
        items.push({
          title: events[i].title,
          detail: events[i].allDay ? 'All day' : formatShortTime(events[i].startsAt)
        });
      }
      renderSummaryItems('overview-event-preview', items, 'No events scheduled for today.');
    });
    productivityRequest('GET', '/notes', null, function (error, notes) {
      var items = [];
      var i;
      if (error) {
        byId('overview-note-count').textContent = 'UNAVAILABLE';
        renderSummaryItems('overview-note-preview', [], error.message);
        return;
      }
      byId('overview-note-count').textContent = notes.length + (notes.length === 1 ? ' NOTE' : ' NOTES');
      for (i = 0; i < notes.length && i < 2; i += 1) {
        items.push({ title: notes[i].title || 'Untitled note' });
      }
      renderSummaryItems('overview-note-preview', items, 'No notes yet.');
    });
    productivityRequest('GET', '/focus/week', null, function (error, focus) {
      var bars = byId('overview-focus-bars').children;
      var max = 1;
      var i;
      if (error) {
        byId('focus-week-summary').textContent = 'Unavailable';
        return;
      }
      for (i = 0; i < focus.days.length; i += 1) {
        if (focus.days[i].minutes > max) max = focus.days[i].minutes;
      }
      byId('focus-week-summary').textContent = focus.totalMinutes >= 60
        ? (focus.totalMinutes / 60).toFixed(1) + ' h this week'
        : focus.totalMinutes + ' min this week';
      for (i = 0; i < bars.length; i += 1) {
        bars[i].style.height = focus.days[i]
          ? Math.max(8, (focus.days[i].minutes / max) * 100) + '%'
          : '8%';
        bars[i].className = focus.days[i] && focus.days[i].minutes ? 'warm' : '';
      }
    });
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

  function formatBytes(bytes) {
    if (typeof bytes !== 'number' || !isFinite(bytes)) return '--';
    return (bytes / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
  }

  function formatRate(rate) {
    if (typeof rate !== 'number' || !isFinite(rate)) return '--';
    if (rate < 1024) return rate.toFixed(0) + ' B/s';
    if (rate < 1024 * 1024) return (rate / 1024).toFixed(1) + ' KB/s';
    return (rate / (1024 * 1024)).toFixed(1) + ' MB/s';
  }

  function formatShortTime(value) {
    var date = new Date(value);
    var hour = date.getHours();
    var minute = date.getMinutes();
    return (hour < 10 ? '0' : '') + hour + ':' + (minute < 10 ? '0' : '') + minute;
  }

  function renderClock() {
    var now = new Date();
    var hour = now.getHours();
    var period = hour >= 12 ? 'PM' : 'AM';
    var displayHour = hour % 12 || 12;
    var minutes = now.getMinutes();
    var seconds = now.getSeconds();
    var monthNames = ['January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'];
    var weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    var shortMonthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    setText('clock-hm', displayHour + ':' + (minutes < 10 ? '0' : '') + minutes);
    setText('clock-seconds', (seconds < 10 ? '0' : '') + seconds);
    setText('clock-period', period);
    setText('date-day', now.getDate() < 10 ? '0' + now.getDate() : String(now.getDate()));
    setText('date-weekday', weekdayNames[now.getDay()]);
    setText('date-caption', monthNames[now.getMonth()] + ' ' + now.getFullYear());
    if (calendarKey !== now.getFullYear() + '-' + now.getMonth()) {
      calendarKey = now.getFullYear() + '-' + now.getMonth();
      setText('calendar-month', shortMonthNames[now.getMonth()] + ' ' + now.getFullYear());
      renderCalendar(now);
    }
  }

  function renderCalendar(now) {
    var days = byId('calendar-days');
    var firstDay = new Date(now.getFullYear(), now.getMonth(), 1).getDay();
    var daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    var previousDays = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
    var offset = (firstDay + 6) % 7;
    var i;
    var day;
    var cell;
    while (days.firstChild) days.removeChild(days.firstChild);
    for (i = 0; i < 42; i += 1) {
      cell = document.createElement('span');
      if (i < offset) {
        day = previousDays - offset + i + 1;
        cell.className = 'muted-day';
      } else if (i >= offset + daysInMonth) {
        day = i - offset - daysInMonth + 1;
        cell.className = 'muted-day';
      } else {
        day = i - offset + 1;
        if (day === now.getDate()) cell.className = 'today';
      }
      cell.textContent = String(day);
      days.appendChild(cell);
    }
  }

  function updateSystem(stats) {
    var rx = 0;
    var tx = 0;
    var hasRx = false;
    var hasTx = false;
    var interfaces = [];
    var gpu = stats && stats.gpu && stats.gpu.length ? stats.gpu[0] : null;
    var storage = null;
    var temperature;
    var storagePercent;
    var i;
    if (!stats) return;
    setText('cpu-load', typeof stats.cpuLoad === 'number' ? stats.cpuLoad.toFixed(1) + '%' : '--');
    setText('memory-used', formatBytes(stats.memory && stats.memory.activeBytes));
    setText('memory-total', formatBytes(stats.memory && stats.memory.totalBytes) + ' total');
    setText('gpu-load', gpu && typeof gpu.utilizationPercent === 'number'
      ? gpu.utilizationPercent.toFixed(0) + '%'
      : 'Unavailable');
    setText('gpu-name', gpu ? gpu.model : 'No GPU utilization telemetry');
    if (stats.storage && stats.storage.length) {
      for (i = 0; i < stats.storage.length; i += 1) {
        if (stats.storage[i].mount === '/') {
          storage = stats.storage[i];
          break;
        }
      }
      if (!storage) storage = stats.storage[0];
      storagePercent = typeof storage.usedPercent === 'number' ? storage.usedPercent : null;
      setText('storage-preview', formatBytes(storage.usedBytes) + ' / ' + formatBytes(storage.sizeBytes));
      byId('storage-preview-bar').style.width =
        storagePercent === null ? '0%' : Math.max(0, Math.min(100, storagePercent)) + '%';
    } else {
      setText('storage-preview', 'Unavailable');
    }
    temperature = stats.thermal && stats.thermal.cpuCelsius;
    setText('temperature-preview', typeof temperature === 'number'
      ? temperature.toFixed(0) + '°C'
      : 'Unavailable');
    byId('temperature-preview-bar').style.width = typeof temperature === 'number'
      ? Math.max(0, Math.min(100, temperature)) + '%'
      : '0%';
    if (stats.network && stats.network.length) {
      for (i = 0; i < stats.network.length; i += 1) {
        if (typeof stats.network[i].receivedBytesPerSecond === 'number' &&
            isFinite(stats.network[i].receivedBytesPerSecond)) {
          rx += stats.network[i].receivedBytesPerSecond;
          hasRx = true;
        }
        if (typeof stats.network[i].sentBytesPerSecond === 'number' &&
            isFinite(stats.network[i].sentBytesPerSecond)) {
          tx += stats.network[i].sentBytesPerSecond;
          hasTx = true;
        }
        if (stats.network[i].interface) interfaces.push(stats.network[i].interface);
      }
    }
    setText('network-rates', formatRate(hasRx ? rx : null) + ' / ' + formatRate(hasTx ? tx : null));
    setText('network-interfaces', interfaces.length ? interfaces.join(', ') : 'No interface data');
    if (stats.timestamp) {
      setText('system-updated', 'Updated ' + new Date(stats.timestamp).toLocaleTimeString());
    }
  }

  function renderPlayerList(players) {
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
    if (players.length === 0) {
      playerSelect.options[0].textContent = 'No MPRIS players found';
    }
  }

  function setArtwork(url, state) {
    var image = byId('media-cover');
    var placeholder = byId('cover-placeholder');
    var artworkKey = (url || '') + '|' + (state ? state.playerId + ':' + state.title : '');
    if (artworkKey === currentArtwork) return;
    currentArtwork = artworkKey;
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

  function renderQueue(tracks) {
    var list = byId('next-up');
    var i;
    var row;
    var title;
    var meta;
    while (list.firstChild) list.removeChild(list.firstChild);

    if (tracks === null) {
      list.innerHTML = '<p class="placeholder-note">This player does not expose a queue.</p>';
      return;
    }
    if (!tracks.length) {
      list.innerHTML = '<p class="placeholder-note">Nothing queued next.</p>';
      return;
    }
    for (i = 0; i < tracks.length; i += 1) {
      row = document.createElement('div');
      row.className = 'queue-track';
      title = document.createElement('div');
      title.className = 'queue-track-title';
      title.textContent = tracks[i].title || 'Unknown track';
      meta = document.createElement('div');
      meta.className = 'queue-track-meta';
      meta.textContent = (tracks[i].artists || []).join(', ') +
        (tracks[i].album ? ' · ' + tracks[i].album : '');
      row.appendChild(title);
      row.appendChild(meta);
      list.appendChild(row);
    }
  }

  function playbackPositionNow() {
    if (!mediaState || typeof mediaPosition !== 'number') return 0;
    if (mediaState.playbackStatus === 'Playing') {
      return mediaPosition + Math.max(0, Date.now() - mediaPositionReceivedAt) / 1000;
    }
    return mediaPosition;
  }

  function renderTrackPosition() {
    var duration;
    var position;
    var slider;
    if (!mediaState) return;
    duration = typeof mediaState.durationSeconds === 'number' ? mediaState.durationSeconds : 0;
    position = playbackPositionNow();
    if (duration > 0) position = Math.min(position, duration);
    setText('time-elapsed', formatTime(position));
    if (!isSeeking) {
      slider = byId('track-scrubber');
      slider.value = Math.floor(position);
    }
  }

  function updateMedia(state) {
    var capabilities;
    var duration;
    var position;
    mediaState = state;
    setText('command-message', '');

    if (!state) {
      setText('playback-status', 'NO PLAYER');
      setText('media-title', 'Nothing is playing');
      setText('media-artist', 'Start an MPRIS-compatible player');
      setText('media-album', '');
      byId('track-scrubber').disabled = true;
      byId('previous-button').disabled = true;
      byId('next-button').disabled = true;
      byId('play-pause-button').disabled = true;
      byId('volume-slider').disabled = true;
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
      ? state.artists.join(', ')
      : (state.player || 'Unknown artist'));
    setText('media-album', state.album || '');
    setArtwork(state.coverArtUrl, state);

    duration = typeof state.durationSeconds === 'number' ? state.durationSeconds : 0;
    position = typeof state.positionSeconds === 'number' ? state.positionSeconds : 0;
    mediaPosition = position;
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

    if (!isChangingVolume && typeof state.volume === 'number' && isFinite(state.volume)) {
      byId('volume-slider').value = Math.max(0, Math.min(1, state.volume));
      setText('volume-value', Math.round(state.volume * 100) + '%');
    }
    byId('volume-slider').disabled = !capabilities.canControl || state.volume === null;
    renderQueue(state.nextUp);
    renderTrackPosition();
  }

  function updateSpectrum(frame) {
    var bars = document.querySelectorAll('.visualizer-bars i');
    var status = byId('visualizer-status');
    var i;
    for (i = 0; i < bars.length; i += 1) {
      bars[i].style.height = frame && frame.available && typeof frame.bands[i] === 'number'
        ? Math.max(2, Math.round(frame.bands[i] * 0.24)) + 'px'
        : '2px';
    }
    status.textContent = frame && frame.available ? 'LIVE' : 'UNAVAILABLE';
    status.className = frame && frame.available ? 'soon-tag connected' : 'soon-tag';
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

  function commitVolume() {
    var value;
    if (volumeTimer) {
      clearTimeout(volumeTimer);
      volumeTimer = null;
    }
    if (!mediaState) {
      isChangingVolume = false;
      return;
    }

    value = Number(byId('volume-slider').value);
    if (value === lastVolumeValue && Date.now() - lastVolumeCommandAt < 500) return;
    lastVolumeValue = value;
    lastVolumeCommandAt = Date.now();
    sendCommand({ type: 'set-volume', volume: value }, function (ok) {
      if (volumeReleaseTimer) clearTimeout(volumeReleaseTimer);
      volumeReleaseTimer = setTimeout(function () {
        isChangingVolume = false;
      }, ok ? 350 : 0);
    });
  }

  function renderTimer() {
    if (timerDeadline !== null) {
      timerRemaining = Math.max(0, Math.ceil((timerDeadline - Date.now()) / 1000));
      if (timerRemaining === 0) {
        timerDeadline = null;
        setText('timer-toggle', 'Start');
        setText('timer-display', formatTime(0));
        return;
      }
    }
    setText('timer-display', formatTime(Math.max(0, timerRemaining)));
  }

  function loadFocusTimer() {
    productivityRequest('GET', '/timers', null, function (error, timers) {
      var i;
      if (error) {
        setText('timer-toggle', 'Unavailable');
        return;
      }
      focusTimer = null;
      for (i = 0; i < timers.length; i += 1) {
        if (timers[i].isFocus) {
          focusTimer = timers[i];
          break;
        }
      }
      if (!focusTimer) {
        timerDeadline = null;
        timerRemaining = focusMinutes * 60;
        setText('timer-toggle', 'Start');
        renderTimer();
        return;
      }
      focusMinutes = Math.max(1, Math.round(focusTimer.durationSeconds / 60));
      timerRemaining = focusTimer.remainingSeconds;
      timerDeadline = focusTimer.status === 'running' && focusTimer.endsAt
        ? new Date(focusTimer.endsAt).getTime() : null;
      setText('timer-toggle', focusTimer.status === 'running'
        ? 'Pause' : focusTimer.status === 'paused' ? 'Resume' : 'Start');
      renderTimer();
      updateFocusPresetButtons();
    });
  }

  function updateFocusPresetButtons() {
    var presets = document.querySelectorAll('.timer-preset');
    var i;
    for (i = 0; i < presets.length; i += 1) {
      presets[i].className = Number(presets[i].getAttribute('data-timer-mins')) === focusMinutes
        ? 'timer-preset selected' : 'timer-preset';
    }
  }

  function changeFocusTimer(action, durationSeconds) {
    if (!focusTimer) {
      if (action !== 'start') {
        renderTimer();
        return;
      }
      productivityRequest('POST', '/timers', {
        title: 'Pomodoro Focus',
        durationSeconds: focusMinutes * 60,
        isFocus: true,
        start: true
      }, function (error) {
        if (error) {
          setText('timer-toggle', 'Retry');
          return;
        }
        loadFocusTimer();
      });
      return;
    }
    productivityRequest('POST', '/timers/' + encodeURIComponent(focusTimer.id) + '/action', {
      action: action,
      durationSeconds: durationSeconds
    }, function (error) {
      if (error) {
        setText('timer-toggle', 'Retry');
        return;
      }
      loadFocusTimer();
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

  byId('theme-toggle').onclick = function () {
    var isDark = document.documentElement.classList.toggle('dark');
    setText('theme-icon', isDark ? '☼' : '☾');
    setText('theme-label', isDark ? 'Light mode' : 'Dark mode');
    byId('theme-toggle').setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
  };

  byId('module-search').addEventListener('input', function () {
    var query = this.value.toLowerCase();
    var cards = document.querySelectorAll('.bento-grid .card');
    var i;
    var text;
    for (i = 0; i < cards.length; i += 1) {
      text = (cards[i].getAttribute('data-search') || '').toLowerCase();
      if (query && text.indexOf(query) === -1) {
        cards[i].classList.add('search-hidden');
      } else {
        cards[i].classList.remove('search-hidden');
      }
    }
  });

  byId('player-select').addEventListener('change', function () {
    selectPlayer(this.value);
  });

  byId('previous-button').onclick = function () { sendCommand({ type: 'previous' }); };
  byId('play-pause-button').onclick = function () { sendCommand({ type: 'play-pause' }); };
  byId('next-button').onclick = function () { sendCommand({ type: 'next' }); };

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
    volumeTimer = setTimeout(commitVolume, 100);
  });
  byId('volume-slider').addEventListener('change', commitVolume);

  byId('timer-toggle').onclick = function () {
    if (focusTimer && focusTimer.status === 'running') changeFocusTimer('pause');
    else changeFocusTimer('start');
  };
  byId('timer-reset').onclick = function () {
    if (focusTimer) changeFocusTimer('set-duration', focusMinutes * 60);
    else {
      timerDeadline = null;
      timerRemaining = focusMinutes * 60;
      renderTimer();
    }
  };
  (function bindTimerPresets() {
    var presets = document.querySelectorAll('.timer-preset');
    var i;
    for (i = 0; i < presets.length; i += 1) {
      presets[i].onclick = function () {
        focusMinutes = Number(this.getAttribute('data-timer-mins'));
        updateFocusPresetButtons();
        if (focusTimer) changeFocusTimer('set-duration', focusMinutes * 60);
        else {
          timerDeadline = null;
          timerRemaining = focusMinutes * 60;
          setText('timer-toggle', 'Start');
          renderTimer();
        }
      };
    }
  })();

  renderClock();
  setInterval(renderClock, 1000);
  renderTimer();
  timerInterval = setInterval(renderTimer, 250);
  loadFocusTimer();
  loadProductivitySummaries();
  setInterval(renderTrackPosition, 250);

  if (typeof io !== 'function') {
    setConnection('SOCKET CLIENT MISSING', 'disconnected');
    return;
  }

  socket = io();
  socket.on('connect', function () {
    setConnection('WORKSTATION ONLINE', 'connected');
  });
  socket.on('disconnect', function () {
    setConnection('RECONNECTING', 'disconnected');
  });
  socket.on('connect_error', function () {
    setConnection('CONNECTION ERROR', 'disconnected');
  });
  socket.on('system:stats', updateSystem);
  socket.on('media:state', function (state) {
    updateMedia(state);
    if (isFollowingActivePlayer && state && playerSelect.options.length > 1) {
      playerSelect.value = state.playerId;
    }
  });
  socket.on('media:players', renderPlayerList);
  socket.on('media:spectrum', updateSpectrum);
  socket.on('media:command-error', function (result) {
    setText('command-message', result && result.error ? result.error : 'The media command failed.');
  });
  socket.on('productivity:changed', function (change) {
    if (!change) return;
    if (change.resource === 'timers') loadFocusTimer();
    if (change.resource === 'focus') loadProductivitySummaries();
    if (change.resource === 'tasks' || change.resource === 'events' || change.resource === 'notes') {
      loadProductivitySummaries();
    }
  });
})();

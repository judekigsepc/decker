(function () {
  var P = window.TerracottaProductivity;
  var timers = [];
  var focusTimer = null;
  var selectedMinutes = 25;

  function remaining(timer) {
    if (timer.status === 'running' && timer.endsAt) {
      return Math.max(0, Math.ceil((new Date(timer.endsAt).getTime() - Date.now()) / 1000));
    }
    return timer.remainingSeconds;
  }

  function renderFocus() {
    var seconds;
    var button;
    if (!focusTimer) {
      P.setText('focus-display', P.formatClock(selectedMinutes * 60));
      P.setText('focus-state', 'Ready when you are');
      P.setText('focus-toggle', 'Start focus');
      return;
    }
    seconds = remaining(focusTimer);
    P.setText('focus-display', P.formatClock(seconds));
    if (focusTimer.status === 'running') {
      P.setText('focus-state', seconds === 0 ? 'Finishing…' : 'Focus session in progress');
      button = 'Pause focus';
    } else if (focusTimer.status === 'completed') {
      P.setText('focus-state', 'Focus session complete');
      button = 'Start again';
    } else {
      P.setText('focus-state', 'Paused');
      button = 'Resume focus';
    }
    P.setText('focus-toggle', button);
  }

  function makeButton(label, action, id) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'productivity-small-button';
    button.textContent = label;
    button.setAttribute('data-timer-action', action);
    button.setAttribute('data-timer-id', id);
    return button;
  }

  function renderStudioTimers() {
    var list = P.byId('studio-timer-list');
    var studio = [];
    var i;
    var timer;
    var row;
    var copy;
    var title;
    var detail;
    var actions;
    while (list.firstChild) list.removeChild(list.firstChild);
    for (i = 0; i < timers.length; i += 1) {
      if (!timers[i].isFocus) studio.push(timers[i]);
    }
    P.setText('studio-timer-count', studio.length + ' timers');
    if (!studio.length) {
      row = document.createElement('p');
      row.className = 'empty-state';
      row.textContent = 'No studio timers yet. Add one below.';
      list.appendChild(row);
      return;
    }
    for (i = 0; i < studio.length; i += 1) {
      timer = studio[i];
      row = document.createElement('div');
      row.className = 'productivity-item';
      copy = document.createElement('div');
      copy.className = 'productivity-item-copy';
      title = document.createElement('strong');
      title.textContent = timer.title;
      detail = document.createElement('span');
      detail.textContent = P.formatClock(remaining(timer)) + ' · ' +
        (timer.status === 'running' ? 'Running' : timer.status === 'paused' ? 'Paused' : 'Complete');
      detail.setAttribute('data-studio-timer-time', timer.id);
      copy.appendChild(title);
      copy.appendChild(detail);
      actions = document.createElement('div');
      actions.className = 'productivity-item-actions';
      actions.appendChild(makeButton(timer.status === 'running' ? 'Pause' : 'Start',
        timer.status === 'running' ? 'pause' : 'start', timer.id));
      actions.appendChild(makeButton('Reset', 'reset', timer.id));
      actions.appendChild(makeButton('Delete', 'delete', timer.id));
      row.appendChild(copy);
      row.appendChild(actions);
      list.appendChild(row);
    }
  }

  function loadTimers() {
    P.request('GET', '/timers', null, function (error, result) {
      var i;
      if (error) {
        P.setMessage('timer-message', error.message, true);
        return;
      }
      timers = result || [];
      focusTimer = null;
      for (i = 0; i < timers.length; i += 1) {
        if (timers[i].isFocus) {
          focusTimer = timers[i];
          break;
        }
      }
      if (focusTimer) {
        selectedMinutes = Math.max(1, Math.round(focusTimer.durationSeconds / 60));
        updatePresets();
      }
      renderFocus();
      renderStudioTimers();
    });
  }

  function loadFocusWeek() {
    P.request('GET', '/focus/week', null, function (error, result) {
      var chart = P.byId('focus-chart');
      var days;
      var max = 1;
      var i;
      var day;
      var column;
      var bar;
      var label;
      var dateParts;
      var date;
      var dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      if (error) {
        P.setMessage('timer-message', error.message, true);
        return;
      }
      days = result.days || [];
      for (i = 0; i < days.length; i += 1) {
        if (days[i].minutes > max) max = days[i].minutes;
      }
      P.setText('focus-week-total', result.totalMinutes >= 60
        ? (result.totalMinutes / 60).toFixed(1) + ' h this week'
        : result.totalMinutes + ' min this week');
      while (chart.firstChild) chart.removeChild(chart.firstChild);
      for (i = 0; i < days.length; i += 1) {
        day = days[i];
        dateParts = day.date.split('-');
        date = new Date(Number(dateParts[0]), Number(dateParts[1]) - 1, Number(dateParts[2]));
        column = document.createElement('div');
        column.className = 'focus-day';
        column.title = day.date + ': ' + day.minutes + ' minutes';
        bar = document.createElement('i');
        bar.style.height = Math.max(3, (day.minutes / max) * 100) + 'px';
        label = document.createElement('span');
        label.textContent = dayNames[date.getDay()];
        column.appendChild(bar);
        column.appendChild(label);
        chart.appendChild(column);
      }
    });
  }

  function updatePresets() {
    var buttons = document.querySelectorAll('[data-focus-minutes]');
    var i;
    for (i = 0; i < buttons.length; i += 1) {
      buttons[i].className = Number(buttons[i].getAttribute('data-focus-minutes')) === selectedMinutes
        ? 'timer-preset active' : 'timer-preset';
    }
  }

  function timerAction(id, action, extra) {
    P.request('POST', '/timers/' + encodeURIComponent(id) + '/action',
      { action: action, durationSeconds: extra }, function (error) {
        if (error) {
          P.setMessage('timer-message', error.message, true);
          return;
        }
        P.setMessage('timer-message', '');
        loadTimers();
        if (action === 'reset' || action === 'set-duration') loadFocusWeek();
      });
  }

  function timerFor(id) {
    var i;
    for (i = 0; i < timers.length; i += 1) {
      if (timers[i].id === id) return timers[i];
    }
    return null;
  }

  function updateStudioClocks() {
    var labels = document.querySelectorAll('[data-studio-timer-time]');
    var i;
    var timer;
    for (i = 0; i < labels.length; i += 1) {
      timer = timerFor(labels[i].getAttribute('data-studio-timer-time'));
      if (timer) {
        labels[i].textContent = P.formatClock(remaining(timer)) + ' · ' +
          (timer.status === 'running' ? 'Running' : timer.status === 'paused' ? 'Paused' : 'Complete');
      }
    }
  }

  document.querySelector('.timer-presets').addEventListener('click', function (event) {
    var button = event.target;
    if (!button.getAttribute('data-focus-minutes')) return;
    selectedMinutes = Number(button.getAttribute('data-focus-minutes'));
    updatePresets();
    if (focusTimer) timerAction(focusTimer.id, 'set-duration', selectedMinutes * 60);
    else renderFocus();
  });

  P.byId('focus-toggle').addEventListener('click', function () {
    if (!focusTimer || focusTimer.status === 'completed') {
      P.request('POST', '/timers', {
        title: 'Pomodoro Focus',
        durationSeconds: selectedMinutes * 60,
        isFocus: true,
        start: true
      }, function (error) {
        if (error) {
          P.setMessage('timer-message', error.message, true);
          return;
        }
        P.setMessage('timer-message', '');
        loadTimers();
      });
      return;
    }
    timerAction(focusTimer.id, focusTimer.status === 'running' ? 'pause' : 'start');
  });

  P.byId('focus-reset').addEventListener('click', function () {
    if (!focusTimer) {
      renderFocus();
      return;
    }
    timerAction(focusTimer.id, 'set-duration', selectedMinutes * 60);
  });

  P.byId('studio-timer-form').addEventListener('submit', function (event) {
    var minutes = Number(P.byId('studio-timer-minutes').value);
    event.preventDefault();
    if (!minutes || minutes < 1 || minutes > 1440) {
      P.setMessage('timer-message', 'Choose a duration between 1 and 1440 minutes.', true);
      return;
    }
    P.request('POST', '/timers', {
      title: P.byId('studio-timer-title').value.replace(/^\s+|\s+$/g, ''),
      durationSeconds: Math.floor(minutes * 60),
      isFocus: false,
      start: true
    }, function (error) {
      if (error) {
        P.setMessage('timer-message', error.message, true);
        return;
      }
      P.byId('studio-timer-title').value = '';
      loadTimers();
    });
  });

  P.byId('studio-timer-list').addEventListener('click', function (event) {
    var button = event.target;
    var action;
    var id;
    while (button && button !== this && !button.getAttribute('data-timer-action')) {
      button = button.parentNode;
    }
    if (!button || button === this) return;
    action = button.getAttribute('data-timer-action');
    id = button.getAttribute('data-timer-id');
    if (action === 'delete') {
      if (!window.confirm('Delete this timer?')) return;
      P.request('DELETE', '/timers/' + encodeURIComponent(id), null, function (error) {
        if (error) {
          P.setMessage('timer-message', error.message, true);
          return;
        }
        loadTimers();
      });
      return;
    }
    timerAction(id, action);
  });

  if (P.socket()) {
    P.socket().on('productivity:changed', function (change) {
      if (change && change.resource === 'timers') loadTimers();
      if (change && change.resource === 'focus') loadFocusWeek();
    });
  }
  window.setInterval(function () {
    renderFocus();
    updateStudioClocks();
  }, 250);
  loadTimers();
  loadFocusWeek();
})();

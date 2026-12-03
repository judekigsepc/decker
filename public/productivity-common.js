(function (global) {
  var socket = null;
  var monthNames = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];
  var dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  function byId(id) {
    return document.getElementById(id);
  }

  function setText(id, value) {
    var element = byId(id);
    if (element) element.textContent = value;
  }

  function setMessage(id, message, isError) {
    var element = byId(id);
    if (!element) return;
    element.textContent = message || '';
    element.className = message ? (isError ? 'productivity-error' : 'productivity-status') : '';
  }

  function request(method, path, body, callback) {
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
          callback(new Error('The server returned an invalid response.'));
          return;
        }
      }
      if (xhr.status < 200 || xhr.status >= 300) {
        callback(new Error(result && result.error ? result.error : 'The request could not be completed.'));
        return;
      }
      callback(null, result);
    };
    xhr.onerror = function () {
      callback(new Error('Could not connect to the workstation.'));
    };
    xhr.send(body === null || body === undefined ? null : JSON.stringify(body));
  }

  function dateKey(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  function pad(value) {
    return value < 10 ? '0' + value : String(value);
  }

  function dateTimeToIso(dateValue, timeValue) {
    var dateParts = (dateValue || '').split('-');
    var timeParts = (timeValue || '00:00').split(':');
    var year = Number(dateParts[0]);
    var month = Number(dateParts[1]);
    var day = Number(dateParts[2]);
    var hour = Number(timeParts[0]);
    var minute = Number(timeParts[1]);
    var date;
    if (dateParts.length !== 3 || !year || !month || !day ||
        isNaN(hour) || isNaN(minute)) return null;
    date = new Date(year, month - 1, day, hour, minute, 0, 0);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 ||
        date.getDate() !== day) return null;
    return date.toISOString();
  }

  function dateTimeParts(value) {
    var date = new Date(value);
    return {
      date: date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()),
      time: pad(date.getHours()) + ':' + pad(date.getMinutes())
    };
  }

  function formatDate(value) {
    var date = new Date(value);
    if (isNaN(date.getTime())) return '';
    return monthNames[date.getMonth()].slice(0, 3) + ' ' + date.getDate() + ', ' + date.getFullYear();
  }

  function formatDateTime(value) {
    var date = new Date(value);
    if (isNaN(date.getTime())) return '';
    return dayNames[date.getDay()] + ', ' + monthNames[date.getMonth()].slice(0, 3) + ' ' +
      date.getDate() + ' · ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
  }

  function formatClock(seconds) {
    var total = Math.max(0, Math.ceil(Number(seconds) || 0));
    var hours = Math.floor(total / 3600);
    var minutes = Math.floor((total % 3600) / 60);
    var remainder = total % 60;
    if (hours > 0) return hours + ':' + pad(minutes) + ':' + pad(remainder);
    return pad(minutes) + ':' + pad(remainder);
  }

  function notify(message) {
    var toast = document.createElement('div');
    toast.className = 'toast-message';
    toast.setAttribute('role', 'status');
    toast.textContent = message;
    document.body.appendChild(toast);
    global.setTimeout(function () {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 7000);
  }

  function initTheme() {
    var toggle = byId('theme-toggle');
    if (!toggle) return;
    toggle.onclick = function () {
      var isDark = document.documentElement.classList.toggle('dark');
      setText('theme-icon', isDark ? '☼' : '☾');
      setText('theme-label', isDark ? 'Light mode' : 'Dark mode');
      toggle.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
    };
  }

  function initSocket() {
    var connection = byId('connection');
    var dot = byId('sidebar-status-dot');
    if (typeof global.io !== 'function') {
      if (connection) {
        connection.textContent = 'SOCKET.IO UNAVAILABLE';
        connection.className = 'connection-pill disconnected';
      }
      return;
    }
    socket = global.io();
    socket.on('connect', function () {
      if (connection) {
        connection.textContent = 'WORKSTATION ONLINE';
        connection.className = 'connection-pill connected';
      }
      if (dot) dot.className = 'status-dot connected';
    });
    socket.on('disconnect', function () {
      if (connection) {
        connection.textContent = 'RECONNECTING';
        connection.className = 'connection-pill disconnected';
      }
      if (dot) dot.className = 'status-dot disconnected';
    });
    socket.on('connect_error', function () {
      if (connection) {
        connection.textContent = 'CONNECTION ERROR';
        connection.className = 'connection-pill disconnected';
      }
      if (dot) dot.className = 'status-dot disconnected';
    });
    socket.on('productivity:reminder-fired', function (reminder) {
      notify('Reminder: ' + reminder.title);
    });
  }

  initTheme();
  initSocket();

  global.TerracottaProductivity = {
    byId: byId,
    setText: setText,
    setMessage: setMessage,
    request: request,
    socket: function () { return socket; },
    dateKey: dateKey,
    dateTimeToIso: dateTimeToIso,
    dateTimeParts: dateTimeParts,
    formatDate: formatDate,
    formatDateTime: formatDateTime,
    formatClock: formatClock,
    pad: pad
  };
})(window);

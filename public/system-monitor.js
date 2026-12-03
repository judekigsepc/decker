(function () {
  var byId = function (id) { return document.getElementById(id); };
  var processRows = [];
  var processSnapshot = '';
  var storageSnapshot = '';
  var socket;

  function setText(id, value) {
    byId(id).textContent = value;
  }

  function formatBytes(bytes) {
    if (typeof bytes !== 'number' || !isFinite(bytes) || bytes < 0) return '--';
    var units = ['B', 'KB', 'MB', 'GB', 'TB'];
    var value = bytes;
    var unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
      value /= 1024;
      unit += 1;
    }
    return value.toFixed(unit > 1 ? 1 : 0) + ' ' + units[unit];
  }

  function formatRate(rate) {
    if (typeof rate !== 'number' || !isFinite(rate) || rate < 0) return '--';
    if (rate < 1024) return rate.toFixed(0) + ' B/s';
    if (rate < 1048576) return (rate / 1024).toFixed(1) + ' KB/s';
    return (rate / 1048576).toFixed(1) + ' MB/s';
  }

  function formatDuration(seconds) {
    if (typeof seconds !== 'number' || !isFinite(seconds)) return '--';
    var days = Math.floor(seconds / 86400);
    var hours = Math.floor((seconds % 86400) / 3600);
    var minutes = Math.floor((seconds % 3600) / 60);
    return days + 'd ' + (hours < 10 ? '0' : '') + hours + 'h ' +
      (minutes < 10 ? '0' : '') + minutes + 'm';
  }

  function percent(value) {
    return typeof value === 'number' && isFinite(value)
      ? Math.max(0, Math.min(100, value))
      : null;
  }

  function setMeter(id, value) {
    var safe = percent(value);
    byId(id).style.width = safe === null ? '0%' : safe + '%';
  }

  function renderCores(cores) {
    var parent = byId('core-bars');
    var i;
    var column;
    var bar;
    var label;
    while (parent.firstChild) parent.removeChild(parent.firstChild);
    setText('core-count', (cores ? cores.length : 0) + ' threads');
    if (!cores || !cores.length) {
      parent.innerHTML = '<p class="empty-state">Per-core telemetry unavailable</p>';
      return;
    }
    for (i = 0; i < cores.length; i += 1) {
      column = document.createElement('div');
      column.className = 'core-column';
      bar = document.createElement('i');
      bar.className = 'core-bar';
      bar.style.height = (percent(cores[i]) || 0) + '%';
      bar.title = 'Core ' + (i + 1) + ': ' +
        (typeof cores[i] === 'number' ? cores[i].toFixed(1) : '--') + '%';
      label = document.createElement('span');
      label.textContent = String(i + 1);
      column.appendChild(bar);
      column.appendChild(label);
      parent.appendChild(column);
    }
  }

  function renderStorage(storage) {
    var parent = byId('storage-list');
    var snapshot = JSON.stringify(storage || []);
    var i;
    var volume;
    var row;
    var header;
    var bar;
    var fill;
    if (snapshot === storageSnapshot) return;
    storageSnapshot = snapshot;
    while (parent.firstChild) parent.removeChild(parent.firstChild);
    setText('storage-count', (storage ? storage.length : 0) + ' volumes');
    if (!storage || !storage.length) {
      parent.innerHTML = '<p class="empty-state">No filesystem data is available</p>';
      return;
    }
    for (i = 0; i < storage.length; i += 1) {
      volume = storage[i];
      row = document.createElement('div');
      row.className = 'storage-volume';
      header = document.createElement('div');
      header.className = 'storage-volume-heading';
      header.appendChild(document.createTextNode(volume.mount || volume.filesystem || 'Volume'));
      var amount = document.createElement('span');
      amount.textContent = formatBytes(volume.usedBytes) + ' / ' + formatBytes(volume.sizeBytes);
      header.appendChild(amount);
      bar = document.createElement('div');
      bar.className = 'meter';
      fill = document.createElement('i');
      fill.style.width = (percent(volume.usedPercent) || 0) + '%';
      bar.appendChild(fill);
      row.appendChild(header);
      row.appendChild(bar);
      parent.appendChild(row);
    }
  }

  function renderProcesses(list, total) {
    var parent = byId('process-rows');
    var snapshot = JSON.stringify(list || []);
    var i;
    var process;
    var row;
    var cell;
    var values;
    processRows = list || [];
    setText('process-total', (typeof total === 'number' ? total : 0) + ' processes · top ' +
      processRows.length + ' by CPU');
    if (snapshot === processSnapshot) {
      filterProcesses();
      return;
    }
    processSnapshot = snapshot;
    while (parent.firstChild) parent.removeChild(parent.firstChild);
    if (!processRows.length) {
      parent.innerHTML = '<p class="empty-state">No process information is available</p>';
      return;
    }
    for (i = 0; i < processRows.length; i += 1) {
      process = processRows[i];
      row = document.createElement('div');
      row.className = 'process-row process-data';
      values = [
        process.name || 'Unknown process',
        String(process.pid),
        typeof process.cpuPercent === 'number' ? process.cpuPercent.toFixed(1) + '%' : '--',
        formatBytes(process.memoryBytes)
      ];
      row.setAttribute('data-process', values.join(' ').toLowerCase());
      for (var j = 0; j < values.length; j += 1) {
        cell = document.createElement('span');
        cell.textContent = values[j];
        row.appendChild(cell);
      }
      parent.appendChild(row);
    }
    filterProcesses();
  }

  function filterProcesses() {
    var query = byId('proc-filter').value.toLowerCase();
    var rows = document.querySelectorAll('.process-data');
    var i;
    for (i = 0; i < rows.length; i += 1) {
      rows[i].style.display =
        rows[i].getAttribute('data-process').indexOf(query) === -1 ? 'none' : 'flex';
    }
  }

  function update(stats) {
    var cpu = stats.cpu || {};
    var gpu = stats.gpu && stats.gpu.length ? stats.gpu[0] : null;
    var memory = stats.memory || {};
    var thermal = stats.thermal || {};
    var fan = thermal.fans && thermal.fans.length ? thermal.fans[0] : null;
    var rx = 0;
    var tx = 0;
    var hasRx = false;
    var hasTx = false;
    var interfaces = [];
    var i;

    setText('cpu-value', typeof cpu.loadPercent === 'number' ? cpu.loadPercent.toFixed(1) + '%' : '--');
    setText('cpu-model', cpu.model || 'CPU model unavailable');
    setText('cpu-speed', typeof cpu.speedGHz === 'number' ? cpu.speedGHz.toFixed(2) + ' GHz' : '-- GHz');
    setText('cpu-cores', (cpu.logicalCores || 0) + ' logical · ' + (cpu.physicalCores || 0) + ' physical cores');
    setMeter('cpu-meter', cpu.loadPercent);

    setText('gpu-name', gpu ? gpu.model : 'No GPU data available');
    setText('gpu-value', gpu && typeof gpu.utilizationPercent === 'number'
      ? gpu.utilizationPercent.toFixed(1) + '%' : 'Unavailable');
    setMeter('gpu-meter', gpu && gpu.utilizationPercent);
    setText('gpu-memory', gpu && typeof gpu.memoryTotalMB === 'number'
      ? 'Memory ' + (gpu.memoryUsedMB === null ? '--' : gpu.memoryUsedMB.toFixed(0)) +
        ' / ' + gpu.memoryTotalMB.toFixed(0) + ' MB' : 'Memory unavailable');
    setText('gpu-temperature', gpu && typeof gpu.temperatureCelsius === 'number'
      ? gpu.temperatureCelsius.toFixed(0) + '°C' : 'Temperature unavailable');

    setText('memory-value', formatBytes(memory.usedBytes));
    setText('memory-total', 'Total ' + formatBytes(memory.totalBytes));
    setText('memory-available', formatBytes(memory.availableBytes) + ' available');
    setText('memory-caption', memory.totalBytes
      ? ((memory.usedBytes / memory.totalBytes) * 100).toFixed(1) + '% in use'
      : 'Memory usage unavailable');
    setMeter('memory-meter', memory.totalBytes ? (memory.usedBytes / memory.totalBytes) * 100 : null);

    if (stats.network) {
      for (i = 0; i < stats.network.length; i += 1) {
        if (typeof stats.network[i].receivedBytesPerSecond === 'number') {
          rx += stats.network[i].receivedBytesPerSecond;
          hasRx = true;
        }
        if (typeof stats.network[i].sentBytesPerSecond === 'number') {
          tx += stats.network[i].sentBytesPerSecond;
          hasTx = true;
        }
        if (stats.network[i].interface) interfaces.push(stats.network[i].interface);
      }
    }
    setText('network-rx', formatRate(hasRx ? rx : null));
    setText('network-tx', formatRate(hasTx ? tx : null));
    setText('network-interface', interfaces.length ? interfaces.join(', ') : 'No interface data');

    renderCores(cpu.perCoreLoadPercent);
    renderStorage(stats.storage);
    setText('cpu-temperature', typeof thermal.cpuCelsius === 'number'
      ? thermal.cpuCelsius.toFixed(0) + '°C' : 'Unavailable');
    setText('gpu-temperature-card', typeof thermal.gpuCelsius === 'number'
      ? thermal.gpuCelsius.toFixed(0) + '°C' : 'Unavailable');
    if (fan) {
      setText('fan-name', fan.name);
      setText('fan-speed', fan.rpm.toLocaleString() + ' RPM');
    } else if (thermal.gpuFanSpeedPercent && thermal.gpuFanSpeedPercent.length) {
      setText('fan-name', 'GPU fan');
      setText('fan-speed', thermal.gpuFanSpeedPercent[0].toFixed(0) + '%');
    } else {
      setText('fan-name', 'Fan sensors');
      setText('fan-speed', 'Unavailable');
    }
    setText('thermal-status', thermal.cpuCelsius === null && thermal.gpuCelsius === null
      ? 'Temperature sensors unavailable' : 'Live sensors');
    setText('uptime', 'Uptime ' + formatDuration(stats.uptimeSeconds));
    renderProcesses(stats.processes && stats.processes.list, stats.processes && stats.processes.total);
  }

  byId('proc-filter').addEventListener('input', filterProcesses);
  byId('theme-toggle').onclick = function () {
    var isDark = document.documentElement.classList.toggle('dark');
    setText('theme-icon', isDark ? '☼' : '☾');
    setText('theme-label', isDark ? 'Light mode' : 'Dark mode');
    byId('theme-toggle').setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
  };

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
  socket.on('system:stats', update);
})();

(function () {
  var P = window.TerracottaProductivity;
  var tasks = [];
  var reminders = [];
  var taskFilter = 'all';
  var taskList = P.byId('task-list');
  var reminderList = P.byId('reminder-list');

  function makeButton(label, action, id, className) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = className || 'productivity-small-button';
    button.textContent = label;
    button.setAttribute('data-action', action);
    button.setAttribute('data-id', id);
    return button;
  }

  function renderTasks() {
    var visible = [];
    var completed = 0;
    var i;
    var task;
    var row;
    var copy;
    var title;
    var detail;
    var actions;
    var action;
    while (taskList.firstChild) taskList.removeChild(taskList.firstChild);
    for (i = 0; i < tasks.length; i += 1) {
      if (tasks[i].completed) completed += 1;
      if (taskFilter === 'open' && tasks[i].completed) continue;
      if (taskFilter === 'done' && !tasks[i].completed) continue;
      visible.push(tasks[i]);
    }
    P.setText('task-count', tasks.length + ' tasks · ' + completed + ' completed');
    if (!visible.length) {
      row = document.createElement('p');
      row.className = 'empty-state';
      row.textContent = tasks.length ? 'No tasks match this filter.' : 'No tasks yet. Add one below.';
      taskList.appendChild(row);
      return;
    }
    for (i = 0; i < visible.length; i += 1) {
      task = visible[i];
      row = document.createElement('div');
      row.className = 'productivity-item' + (task.completed ? ' done' : '');
      copy = document.createElement('div');
      copy.className = 'productivity-item-copy';
      title = document.createElement('strong');
      title.textContent = task.title;
      detail = document.createElement('span');
      detail.textContent = task.category + (task.dueAt ? ' · ' + P.formatDateTime(task.dueAt) : '');
      copy.appendChild(title);
      copy.appendChild(detail);
      actions = document.createElement('div');
      actions.className = 'productivity-item-actions';
      action = makeButton(task.completed ? 'Undo' : 'Done', 'toggle-task', task.id);
      actions.appendChild(action);
      actions.appendChild(makeButton('Delete', 'delete-task', task.id));
      row.appendChild(copy);
      row.appendChild(actions);
      taskList.appendChild(row);
    }
  }

  function renderReminders() {
    var i;
    var reminder;
    var row;
    var copy;
    var title;
    var detail;
    var actions;
    while (reminderList.firstChild) reminderList.removeChild(reminderList.firstChild);
    P.setText('reminder-count', reminders.length + ' active');
    if (!reminders.length) {
      row = document.createElement('p');
      row.className = 'empty-state';
      row.textContent = 'No active reminders. Schedule one below.';
      reminderList.appendChild(row);
      return;
    }
    for (i = 0; i < reminders.length; i += 1) {
      reminder = reminders[i];
      row = document.createElement('div');
      row.className = 'productivity-item';
      copy = document.createElement('div');
      copy.className = 'productivity-item-copy';
      title = document.createElement('strong');
      title.textContent = reminder.title;
      detail = document.createElement('span');
      detail.textContent = P.formatDateTime(reminder.dueAt) +
        (reminder.details ? ' · ' + reminder.details : '') +
        (reminder.status === 'fired' ? ' · Due' : '');
      copy.appendChild(title);
      copy.appendChild(detail);
      actions = document.createElement('div');
      actions.className = 'productivity-item-actions';
      if (reminder.status === 'fired') {
        actions.appendChild(makeButton('Dismiss', 'dismiss-reminder', reminder.id));
      }
      actions.appendChild(makeButton('Delete', 'delete-reminder', reminder.id));
      row.appendChild(copy);
      row.appendChild(actions);
      reminderList.appendChild(row);
    }
  }

  function loadTasks() {
    P.request('GET', '/tasks', null, function (error, result) {
      if (error) {
        P.setMessage('task-message', error.message, true);
        return;
      }
      tasks = result || [];
      renderTasks();
    });
  }

  function loadReminders() {
    P.request('GET', '/reminders', null, function (error, result) {
      if (error) {
        P.setMessage('reminder-message', error.message, true);
        return;
      }
      reminders = result || [];
      renderReminders();
    });
  }

  function closestAction(target, root) {
    while (target && target !== root && !target.getAttribute('data-action')) {
      target = target.parentNode;
    }
    return target && target !== root ? target : null;
  }

  P.byId('new-task-form').addEventListener('submit', function (event) {
    var title = P.byId('new-task-title').value.replace(/^\s+|\s+$/g, '');
    var date = P.byId('new-task-date').value;
    var time = P.byId('new-task-time').value;
    var dueAt = null;
    event.preventDefault();
    if (date || time) {
      dueAt = P.dateTimeToIso(date, time || '09:00');
      if (!dueAt) {
        P.setMessage('task-message', 'Choose a valid due date.', true);
        return;
      }
    }
    P.request('POST', '/tasks', {
      title: title,
      category: P.byId('new-task-category').value,
      dueAt: dueAt
    }, function (error) {
      if (error) {
        P.setMessage('task-message', error.message, true);
        return;
      }
      P.byId('new-task-title').value = '';
      P.byId('new-task-date').value = '';
      P.byId('new-task-time').value = '';
      P.setMessage('task-message', 'Task saved.');
      loadTasks();
    });
  });

  taskList.addEventListener('click', function (event) {
    var button = closestAction(event.target, this);
    var task;
    var i;
    var body;
    if (!button) return;
    for (i = 0; i < tasks.length; i += 1) {
      if (tasks[i].id === button.getAttribute('data-id')) task = tasks[i];
    }
    if (!task) return;
    if (button.getAttribute('data-action') === 'delete-task') {
      if (!window.confirm('Delete this task?')) return;
      P.request('DELETE', '/tasks/' + encodeURIComponent(task.id), null, function (error) {
        if (error) {
          P.setMessage('task-message', error.message, true);
          return;
        }
        loadTasks();
      });
      return;
    }
    body = { completed: !task.completed };
    P.request('PATCH', '/tasks/' + encodeURIComponent(task.id), body, function (error) {
      if (error) {
        P.setMessage('task-message', error.message, true);
        return;
      }
      loadTasks();
    });
  });

  P.byId('task-list').parentNode.querySelector('.task-filters').addEventListener('click', function (event) {
    var button = event.target;
    var buttons;
    var i;
    if (!button.getAttribute('data-task-filter')) return;
    taskFilter = button.getAttribute('data-task-filter');
    buttons = this.querySelectorAll('[data-task-filter]');
    for (i = 0; i < buttons.length; i += 1) {
      buttons[i].className = buttons[i] === button ? 'filter-button active' : 'filter-button';
    }
    renderTasks();
  });

  P.byId('reminder-form').addEventListener('submit', function (event) {
    var dueAt;
    event.preventDefault();
    dueAt = P.dateTimeToIso(P.byId('reminder-date').value, P.byId('reminder-time').value);
    if (!dueAt) {
      P.setMessage('reminder-message', 'Choose a valid reminder date and time.', true);
      return;
    }
    P.request('POST', '/reminders', {
      title: P.byId('reminder-title').value.replace(/^\s+|\s+$/g, ''),
      details: P.byId('reminder-details').value,
      dueAt: dueAt
    }, function (error) {
      if (error) {
        P.setMessage('reminder-message', error.message, true);
        return;
      }
      P.byId('reminder-form').reset();
      P.setMessage('reminder-message', 'Reminder scheduled.');
      loadReminders();
    });
  });

  reminderList.addEventListener('click', function (event) {
    var button = closestAction(event.target, this);
    var path;
    if (!button) return;
    path = '/reminders/' + encodeURIComponent(button.getAttribute('data-id'));
    if (button.getAttribute('data-action') === 'dismiss-reminder') {
      P.request('POST', path + '/dismiss', {}, function (error) {
        if (error) {
          P.setMessage('reminder-message', error.message, true);
          return;
        }
        loadReminders();
      });
      return;
    }
    if (!window.confirm('Delete this reminder?')) return;
    P.request('DELETE', path, null, function (error) {
      if (error) {
        P.setMessage('reminder-message', error.message, true);
        return;
      }
      loadReminders();
    });
  });

  if (P.socket()) {
    P.socket().on('productivity:changed', function (change) {
      if (!change) return;
      if (change.resource === 'tasks') loadTasks();
      if (change.resource === 'reminders') loadReminders();
    });
  }
  loadTasks();
  loadReminders();
})();

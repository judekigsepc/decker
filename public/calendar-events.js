(function () {
  var P = window.TerracottaProductivity;
  var monthNames = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];
  var visibleMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  var selectedDate = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
  var events = [];
  var days = P.byId('calendar-days');
  var eventList = P.byId('event-list');
  var eventForm = P.byId('event-form');

  function localDateTime(date, hour, minute) {
    var value = new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, minute, 0, 0);
    return value.toISOString();
  }

  function calendarRange() {
    var first = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1);
    var offset = (first.getDay() + 6) % 7;
    var start = new Date(first.getFullYear(), first.getMonth(), first.getDate() - offset);
    var end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 42);
    return { start: start, end: end };
  }

  function loadEvents() {
    var range = calendarRange();
    var from = localDateTime(range.start, 0, 0);
    var to = localDateTime(range.end, 0, 0);
    var path = '/events?from=' + encodeURIComponent(from) + '&to=' + encodeURIComponent(to);
    P.request('GET', path, null, function (error, result) {
      if (error) {
        P.setMessage('calendar-message', error.message, true);
        return;
      }
      events = result || [];
      renderCalendar();
      renderEvents();
    });
  }

  function eventOccursOn(event, date) {
    var start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    var end = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
    return new Date(event.startsAt) < end && new Date(event.endsAt) > start;
  }

  function hasEventOn(date) {
    var i;
    for (i = 0; i < events.length; i += 1) {
      if (eventOccursOn(events[i], date)) return true;
    }
    return false;
  }

  function renderCalendar() {
    var range = calendarRange();
    var date;
    var button;
    var outside;
    var i;
    P.setText('month-label', monthNames[visibleMonth.getMonth()] + ' ' + visibleMonth.getFullYear());
    while (days.firstChild) days.removeChild(days.firstChild);
    for (i = 0; i < 42; i += 1) {
      date = new Date(range.start.getFullYear(), range.start.getMonth(), range.start.getDate() + i);
      outside = date.getMonth() !== visibleMonth.getMonth();
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'calendar-day';
      if (outside) button.className += ' outside';
      if (date.getFullYear() === selectedDate.getFullYear() &&
          date.getMonth() === selectedDate.getMonth() &&
          date.getDate() === selectedDate.getDate()) button.className += ' selected';
      if (!outside && date.getDate() === new Date().getDate() &&
          date.getMonth() === new Date().getMonth() &&
          date.getFullYear() === new Date().getFullYear()) button.className += ' today';
      if (hasEventOn(date)) button.className += ' has-events';
      button.textContent = String(date.getDate());
      button.setAttribute('data-date', P.dateKey(date));
      button.setAttribute('aria-label', P.formatDate(localDateTime(date, 12, 0)) +
        (hasEventOn(date) ? ', has events' : ''));
      button.setAttribute('role', 'gridcell');
      days.appendChild(button);
    }
  }

  function renderEvents() {
    var dayEvents = [];
    var row;
    var copy;
    var title;
    var detail;
    var actions;
    var i;
    var item;
    P.setText('selected-date-label', P.formatDate(localDateTime(selectedDate, 12, 0)));
    while (eventList.firstChild) eventList.removeChild(eventList.firstChild);
    for (i = 0; i < events.length; i += 1) {
      if (eventOccursOn(events[i], selectedDate)) dayEvents.push(events[i]);
    }
    P.setText('event-count', dayEvents.length + (dayEvents.length === 1 ? ' event' : ' events'));
    if (!dayEvents.length) {
      row = document.createElement('p');
      row.className = 'empty-state';
      row.textContent = 'Nothing scheduled for this day.';
      eventList.appendChild(row);
      return;
    }
    for (i = 0; i < dayEvents.length; i += 1) {
      item = dayEvents[i];
      row = document.createElement('div');
      row.className = 'productivity-item';
      copy = document.createElement('div');
      copy.className = 'productivity-item-copy';
      title = document.createElement('strong');
      title.textContent = item.title;
      detail = document.createElement('span');
      detail.textContent = (item.allDay ? 'All day' :
        P.dateTimeParts(item.startsAt).time + '–' + P.dateTimeParts(item.endsAt).time) +
        (item.location ? ' · ' + item.location : '');
      copy.appendChild(title);
      copy.appendChild(detail);
      actions = document.createElement('div');
      actions.className = 'productivity-item-actions';
      var edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'productivity-small-button';
      edit.textContent = 'Edit';
      edit.setAttribute('data-event-action', 'edit');
      edit.setAttribute('data-event-id', item.id);
      actions.appendChild(edit);
      row.appendChild(copy);
      row.appendChild(actions);
      eventList.appendChild(row);
    }
  }

  function setFormOpen(open) {
    if (open) eventForm.className = 'productivity-form event-form open';
    else eventForm.className = 'productivity-form event-form';
  }

  function clearForm() {
    eventForm.reset();
    P.byId('event-start-time').disabled = false;
    P.byId('event-end-time').disabled = false;
    P.byId('event-id').value = '';
    P.byId('delete-event').hidden = true;
    P.byId('save-event').textContent = 'Save event';
    setFormOpen(false);
  }

  function openNewEvent() {
    P.byId('event-form').reset();
    P.byId('event-id').value = '';
    P.byId('event-title').value = '';
    P.byId('event-start-date').value = P.dateKey(selectedDate);
    P.byId('event-start-time').value = '09:00';
    P.byId('event-end-date').value = P.dateKey(selectedDate);
    P.byId('event-end-time').value = '10:00';
    P.byId('event-start-time').disabled = false;
    P.byId('event-end-time').disabled = false;
    P.byId('delete-event').hidden = true;
    P.byId('save-event').textContent = 'Save event';
    setFormOpen(true);
    P.byId('event-title').focus();
  }

  function openEditEvent(eventId) {
    var item;
    var start;
    var end;
    var i;
    for (i = 0; i < events.length; i += 1) {
      if (events[i].id === eventId) item = events[i];
    }
    if (!item) return;
    start = P.dateTimeParts(item.startsAt);
    end = P.dateTimeParts(item.endsAt);
    P.byId('event-id').value = item.id;
    P.byId('event-title').value = item.title;
    P.byId('event-location').value = item.location;
    P.byId('event-description').value = item.description;
    P.byId('event-start-date').value = start.date;
    P.byId('event-start-time').value = start.time;
    P.byId('event-end-date').value = end.date;
    P.byId('event-end-time').value = end.time;
    P.byId('event-all-day').checked = item.allDay;
    P.byId('event-start-time').disabled = item.allDay;
    P.byId('event-end-time').disabled = item.allDay;
    P.byId('delete-event').hidden = false;
    P.byId('save-event').textContent = 'Update event';
    setFormOpen(true);
  }

  function selectDate(key) {
    var parts = key.split('-');
    selectedDate = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    clearForm();
    if (selectedDate.getMonth() !== visibleMonth.getMonth()) {
      visibleMonth = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
      loadEvents();
      return;
    }
    renderCalendar();
    renderEvents();
  }

  days.addEventListener('click', function (event) {
    var target = event.target;
    while (target && target !== this && !target.getAttribute('data-date')) target = target.parentNode;
    if (target && target !== this) selectDate(target.getAttribute('data-date'));
  });

  P.byId('month-previous').addEventListener('click', function () {
    visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() - 1, 1);
    selectedDate = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1);
    clearForm();
    loadEvents();
  });
  P.byId('month-next').addEventListener('click', function () {
    visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 1);
    selectedDate = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1);
    clearForm();
    loadEvents();
  });
  P.byId('month-today').addEventListener('click', function () {
    var today = new Date();
    visibleMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    selectedDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    clearForm();
    loadEvents();
  });
  P.byId('new-event').addEventListener('click', openNewEvent);
  P.byId('cancel-event').addEventListener('click', clearForm);
  P.byId('event-all-day').addEventListener('change', function () {
    var disabled = this.checked;
    P.byId('event-start-time').disabled = disabled;
    P.byId('event-end-time').disabled = disabled;
  });

  eventList.addEventListener('click', function (event) {
    var target = event.target;
    while (target && target !== this && !target.getAttribute('data-event-action')) {
      target = target.parentNode;
    }
    if (target && target !== this) openEditEvent(target.getAttribute('data-event-id'));
  });

  eventForm.addEventListener('submit', function (event) {
    var startDate = P.byId('event-start-date').value;
    var endDate = P.byId('event-end-date').value;
    var allDay = P.byId('event-all-day').checked;
    var start = P.dateTimeToIso(startDate, allDay ? '00:00' : P.byId('event-start-time').value);
    var end = P.dateTimeToIso(endDate, allDay ? '00:00' : P.byId('event-end-time').value);
    var id = P.byId('event-id').value;
    var body;
    event.preventDefault();
    if (allDay && startDate === endDate) {
      var afterStart = new Date(startDate.split('-')[0], Number(startDate.split('-')[1]) - 1,
        Number(startDate.split('-')[2]) + 1);
      end = localDateTime(afterStart, 0, 0);
    }
    if (!start || !end || new Date(end) <= new Date(start)) {
      P.setMessage('calendar-message', 'Choose an event end time after its start.', true);
      return;
    }
    body = {
      title: P.byId('event-title').value.replace(/^\s+|\s+$/g, ''),
      location: P.byId('event-location').value,
      description: P.byId('event-description').value,
      startsAt: start,
      endsAt: end,
      allDay: allDay
    };
    P.request(id ? 'PATCH' : 'POST', '/events' + (id ? '/' + encodeURIComponent(id) : ''), body,
      function (error) {
        if (error) {
          P.setMessage('calendar-message', error.message, true);
          return;
        }
        P.setMessage('calendar-message', 'Event saved.');
        clearForm();
        loadEvents();
      });
  });

  P.byId('delete-event').addEventListener('click', function () {
    var id = P.byId('event-id').value;
    if (!id || !window.confirm('Delete this event?')) return;
    P.request('DELETE', '/events/' + encodeURIComponent(id), null, function (error) {
      if (error) {
        P.setMessage('calendar-message', error.message, true);
        return;
      }
      clearForm();
      loadEvents();
    });
  });

  if (P.socket()) {
    P.socket().on('productivity:changed', function (change) {
      if (change && change.resource === 'events') loadEvents();
    });
  }
  loadEvents();
})();

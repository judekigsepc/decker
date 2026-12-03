(function () {
  var P = window.TerracottaProductivity;
  var notes = [];
  var currentNote = null;
  var selectedId = null;
  var saveTimer = null;
  var searchTimer = null;
  var list = P.byId('note-list');
  var titleInput = P.byId('note-title');
  var bodyInput = P.byId('note-body');

  function selectedNote() {
    return currentNote;
  }

  function renderList() {
    var i;
    var note;
    var button;
    var title;
    var preview;
    while (list.firstChild) list.removeChild(list.firstChild);
    P.setText('notes-count', notes.length + ' notes');
    if (!notes.length) {
      var empty = document.createElement('p');
      empty.className = 'empty-state';
      empty.textContent = 'No notes yet. Create one to get started.';
      list.appendChild(empty);
      return;
    }
    for (i = 0; i < notes.length; i += 1) {
      note = notes[i];
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'productivity-item note-list-item' + (note.id === selectedId ? ' active' : '');
      button.setAttribute('data-note-id', note.id);
      var copy = document.createElement('span');
      copy.className = 'productivity-item-copy';
      title = document.createElement('strong');
      title.textContent = note.title || 'Untitled note';
      preview = document.createElement('span');
      preview.textContent = (note.content || '').replace(/\s+/g, ' ').slice(0, 100) || 'Empty note';
      copy.appendChild(title);
      copy.appendChild(preview);
      button.appendChild(copy);
      list.appendChild(button);
    }
  }

  function showNote(note) {
    currentNote = note;
    selectedId = note ? note.id : null;
    titleInput.disabled = !note;
    bodyInput.disabled = !note;
    P.byId('delete-note').disabled = !note;
    titleInput.value = note ? note.title : '';
    bodyInput.value = note ? note.content : '';
    P.setText('note-save-status', note ? 'Saved' : 'Select a note to edit');
    renderList();
  }

  function loadNotes() {
    var query = P.byId('note-search').value.replace(/^\s+|\s+$/g, '');
    P.request('GET', '/notes?q=' + encodeURIComponent(query), null, function (error, result) {
      if (error) {
        P.setMessage('notes-message', error.message, true);
        return;
      }
      notes = result || [];
      renderList();
      if (!selectedId && notes.length) showNote(notes[0]);
    });
  }

  function saveNote(immediate) {
    var note = selectedNote();
    if (!note) return;
    if (saveTimer) {
      window.clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (!titleInput.value.replace(/^\s+|\s+$/g, '')) {
      P.setText('note-save-status', 'Add a title to save');
      return;
    }
    P.setText('note-save-status', 'Saving…');
    var save = function () {
      P.request('PATCH', '/notes/' + encodeURIComponent(note.id), {
        title: titleInput.value.replace(/^\s+|\s+$/g, ''),
        content: bodyInput.value
      }, function (error, updated) {
        if (error) {
          P.setText('note-save-status', 'Save failed');
          P.setMessage('notes-message', error.message, true);
          return;
        }
        currentNote = updated;
        if (selectedId === updated.id) P.setText('note-save-status', 'Saved');
        P.setMessage('notes-message', '');
        loadNotes();
      });
    };
    if (immediate) save();
    else saveTimer = window.setTimeout(function () {
      saveTimer = null;
      save();
    }, 500);
  }

  list.addEventListener('click', function (event) {
    var target = event.target;
    while (target && target !== this && !target.getAttribute('data-note-id')) {
      target = target.parentNode;
    }
    if (!target || target === this) return;
    saveNote(true);
    var noteId = target.getAttribute('data-note-id');
    var i;
    for (i = 0; i < notes.length; i += 1) {
      if (notes[i].id === noteId) {
        showNote(notes[i]);
        break;
      }
    }
  });

  P.byId('new-note').addEventListener('click', function () {
    saveNote(true);
    P.request('POST', '/notes', { title: 'Untitled Desk Note', content: '' }, function (error, note) {
      if (error) {
        P.setMessage('notes-message', error.message, true);
        return;
      }
      P.byId('note-search').value = '';
      loadNotes();
      showNote(note);
      titleInput.focus();
    });
  });

  titleInput.addEventListener('input', function () { saveNote(false); });
  bodyInput.addEventListener('input', function () { saveNote(false); });
  P.byId('note-search').addEventListener('input', function () {
    if (searchTimer) window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(function () {
      searchTimer = null;
      loadNotes();
    }, 180);
  });

  P.byId('delete-note').addEventListener('click', function () {
    var note = selectedNote();
    if (!note || !window.confirm('Delete "' + note.title + '"?')) return;
    if (saveTimer) window.clearTimeout(saveTimer);
    P.request('DELETE', '/notes/' + encodeURIComponent(note.id), null, function (error) {
      if (error) {
        P.setMessage('notes-message', error.message, true);
        return;
      }
      selectedId = null;
      showNote(null);
      loadNotes();
    });
  });

  if (P.socket()) {
    P.socket().on('productivity:changed', function (change) {
      if (change && change.resource === 'notes') loadNotes();
    });
  }
  loadNotes();
})();

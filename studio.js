
const $ = id => document.getElementById(id);

let stickers = [];
let activeFamily = 'green';
let editingId = null;

const families = {
  green: {
    name: 'Money & transactions',
    color: '#16834a',
    symbol: '↗',
    subtypes: [
      ['cashsend', 'CashSend'],
      ['voucher', 'Voucher'],
      ['transaction', 'Other transaction']
    ],
    fields: [
      ['amount', 'Amount', 'text'],
      ['reference', 'Transaction reference', 'text'],
      ['phone', 'Phone number', 'tel'],
      ['pin', 'Private PIN', 'password'],
      ['voucherPin', 'Voucher PIN', 'password']
    ]
  },

  yellow: {
    name: 'Documents & media',
    color: '#e9b928',
    symbol: '▤',
    subtypes: [
      ['document', 'Document'],
      ['image', 'Image / photo'],
      ['audio', 'Sound / audio'],
      ['video', 'Video'],
      ['media', 'Other media']
    ],
    fields: [
      ['filename', 'File name', 'text'],
      ['link', 'File location or link', 'url']
    ]
  },

  blue: {
    name: 'Contacts & locations',
    color: '#2166c1',
    symbol: '⌖',
    subtypes: [
      ['contact', 'Contact'],
      ['location', 'Location'],
      ['both', 'Contact + location']
    ],
    fields: [
      ['name', 'Contact name', 'text'],
      ['phone', 'Phone number', 'tel'],
      ['map', 'Google Maps link or location', 'text']
    ]
  },

  red: {
    name: 'Events & purchases',
    color: '#d94343',
    symbol: '◷',
    subtypes: [
      ['event', 'Event attended'],
      ['purchase', 'Purchase record'],
      ['other', 'Other experience']
    ],
    fields: [
      ['date', 'Date', 'date'],
      ['venue', 'Venue or place', 'text'],
      ['amount', 'Amount', 'text'],
      ['reference', 'Reference', 'text']
    ]
  }
};

// ----------------------------------
// CREATE FORM FIELDS
// ----------------------------------

function createField(key, label, type, value = '') {
  const wrapper = document.createElement('div');
  wrapper.className = 'dynamic-field';

  const fieldLabel = document.createElement('label');
  fieldLabel.className = 'field-label';
  fieldLabel.htmlFor = `field-${key}`;
  fieldLabel.textContent = label;

  const input = document.createElement('input');
  input.id = `field-${key}`;
  input.name = key;
  input.type = type;
  input.value = value ?? '';
  input.autocomplete = 'off';

  if (type === 'password') {
    input.autocomplete = 'new-password';
  }

  wrapper.append(fieldLabel, input);

  return wrapper;
}

function buildFormFields(family, existingData = {}) {
  const container = $('formFields');
  container.replaceChildren();

  families[family].fields.forEach(([key, label, type]) => {
    container.appendChild(
      createField(
        key,
        label,
        type,
        existingData[key] ?? ''
      )
    );
  });
}

function buildTypeOptions(family, selectedType = '') {
  const select = $('ticketType');
  select.replaceChildren();

  families[family].subtypes.forEach(([value, label]) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;

    if (value === selectedType) {
      option.selected = true;
    }

    select.appendChild(option);
  });
}

// ----------------------------------
// OPEN AND CLOSE FORM
// ----------------------------------

function openForm(family, existing = null) {
  activeFamily = family;
  editingId = existing?.id || null;

  const config = families[family];

  $('modalEyebrow').textContent =
    editingId ? 'EDIT TICKET' : `NEW ${family.toUpperCase()} TICKET`;

  $('formTitle').textContent =
    editingId ? 'Edit ticket' : `Create ${family} ticket`;

  $('ticketTitle').value = existing?.title || '';
  $('ticketDetails').value = existing?.details || '';

  buildTypeOptions(family, existing?.type || config.subtypes[0][0]);
  buildFormFields(family, existing?.data || {});

  $('saveBtn').textContent =
    editingId ? 'Save changes' : 'Save ticket';

  $('ticketModal').hidden = false;
  $('ticketTitle').focus();
}

function closeForm() {
  $('ticketModal').hidden = true;
  $('ticketForm').reset();
  $('formFields').replaceChildren();
  editingId = null;
}

// ----------------------------------
// READ FORM DATA
// ----------------------------------

function readDynamicFields() {
  const data = {};

  families[activeFamily].fields.forEach(([key]) => {
    const input = $(`field-${key}`);

    if (input && input.value.trim() !== '') {
      data[key] = input.value.trim();
    }
  });

  return data;
}

// ----------------------------------
// SAVE TICKET
// ----------------------------------

async function saveTicket(event) {
  event.preventDefault();

  const title = $('ticketTitle').value.trim();

  if (!title) {
    $('ticketTitle').focus();
    return;
  }

  const config = families[activeFamily];

  const item = {
    id: editingId || undefined,
    family: activeFamily,
    type: $('ticketType').value,
    title,
    details: $('ticketDetails').value.trim(),
    color: config.color,
    symbol: config.symbol,
    data: readDynamicFields()
  };

  try {
    $('saveBtn').disabled = true;
    $('saveBtn').textContent = 'Saving...';

    await window.netzar.save(item);

    closeForm();
    await refresh();
  } catch (error) {
    alert(`Could not save ticket: ${error.message}`);
  } finally {
    $('saveBtn').disabled = false;
    $('saveBtn').textContent = editingId
      ? 'Save changes'
      : 'Save ticket';
  }
}

// ----------------------------------
// DISPLAY LIBRARY
// ----------------------------------

function makeActionButton(label, className, callback) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  button.addEventListener('click', callback);
  return button;
}

function makeStickerCard(sticker) {
  const config = families[sticker.family] || families.green;

  const card = document.createElement('article');
  card.className = 'sticker-card';
  card.style.setProperty(
    '--sticker-color',
    sticker.color || config.color
  );

  const header = document.createElement('div');
  header.className = 'sticker-card-header';

  const symbol = document.createElement('span');
  symbol.className = 'sticker-card-symbol';
  symbol.textContent = sticker.symbol || config.symbol;

  const category = document.createElement('span');
  category.className = 'sticker-card-category';
  category.textContent = config.name;

  header.append(symbol, category);

  const title = document.createElement('h4');
  title.className = 'sticker-card-title';
  title.textContent = sticker.title || 'Untitled ticket';

  const type = document.createElement('p');
  type.className = 'sticker-card-type';
  const subtype = config.subtypes.find(
    item => item[0] === sticker.type
  );

  type.textContent = subtype
    ? subtype[1]
    : sticker.type || 'Ticket';

  const details = document.createElement('p');
  details.className = 'sticker-card-details';
  details.textContent = sticker.details || 'No additional details';

  const actions = document.createElement('div');
  actions.className = 'sticker-card-actions';

  const floatButton = makeActionButton(
    'Float ↗',
    'small-primary',
    async () => {
      await window.netzar.float(sticker.id);
    }
  );

  const editButton = makeActionButton(
    'Edit',
    'small-secondary',
    () => openForm(sticker.family || 'green', sticker)
  );

  const deleteButton = makeActionButton(
    'Delete',
    'small-delete',
    async () => {
      const confirmed = confirm(
        `Delete "${sticker.title}" from your library?`
      );

      if (!confirmed) return;

      await window.netzar.remove(sticker.id);
      await refresh();
    }
  );

  actions.append(floatButton, editButton, deleteButton);

  card.append(header, title, type, details, actions);

  return card;
}

function renderCollection() {
  const container = $('stickerCollection');
  const search = $('searchInput').value.trim().toLowerCase();

  container.replaceChildren();

  const filtered = stickers.filter(sticker => {
    const searchable = [
      sticker.title,
      sticker.details,
      sticker.family,
      sticker.type
    ].join(' ').toLowerCase();

    return searchable.includes(search);
  });

  $('stickerCount').textContent = stickers.length;

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';

    const icon = document.createElement('div');
    icon.className = 'empty-icon';
    icon.textContent = '✦';

    const heading = document.createElement('h3');
    heading.textContent = stickers.length
      ? 'No matching stickers'
      : 'Your collection is waiting';

    const paragraph = document.createElement('p');
    paragraph.textContent = stickers.length
      ? 'Try another search.'
      : 'Create your first ticket using one of the categories above.';

    empty.append(icon, heading, paragraph);
    container.appendChild(empty);
    return;
  }

  filtered.forEach(sticker => {
    container.appendChild(makeStickerCard(sticker));
  });
}

// ----------------------------------
// REFRESH LIBRARY
// ----------------------------------

async function refresh() {
  try {
    stickers = await window.netzar.list();
    renderCollection();
  } catch (error) {
    console.error('Could not load stickers:', error);
    $('stickerCollection').textContent =
      'Could not load the sticker library.';
  }
}

// ----------------------------------
// BUTTONS AND EVENTS
// ----------------------------------

document.querySelectorAll('[data-family]').forEach(button => {
  button.addEventListener('click', () => {
    openForm(button.dataset.family);
  });
});

$('ticketForm').addEventListener('submit', saveTicket);

$('cancelBtn').addEventListener('click', closeForm);
$('closeModalBtn').addEventListener('click', closeForm);

$('ticketModal').addEventListener('click', event => {
  if (event.target === $('ticketModal')) {
    closeForm();
  }
});

$('searchInput').addEventListener('input', renderCollection);

$('floatAllBtn').addEventListener('click', async () => {
  await window.netzar.floatAll();
});

$('hideAllBtn').addEventListener('click', async () => {
  await window.netzar.hideAll();
});

// Change the fields when the ticket subtype changes.
$('ticketType').addEventListener('change', () => {
  // Keep the currently entered values when changing subtype.
  const previousData = readDynamicFields();
  buildFormFields(activeFamily, previousData);
});

// Receive edit requests from floating tickets.
window.netzar.onEdit(id => {
  const sticker = stickers.find(item => item.id === id);

  if (sticker) {
    openForm(sticker.family || 'green', sticker);
  } else {
    refresh().then(() => {
      const found = stickers.find(item => item.id === id);

      if (found) {
        openForm(found.family || 'green', found);
      }
    });
  }
});

// Start the Studio library.
refresh();

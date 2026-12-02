
const ticket = document.getElementById('ticket');
const id = new URLSearchParams(window.location.search).get('id');

let sticker = null;

function addText(parent, className, value) {
  const element = document.createElement('div');
  element.className = className;
  element.textContent = String(value ?? '');
  parent.appendChild(element);
  return element;
}

function makeButton(label, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.addEventListener('click', action);
  return button;
}

async function loadTicket() {
  try {
    if (!id) throw new Error('Ticket ID is missing.');

    sticker = await window.netzar.read(id);

    if (!sticker) throw new Error('Ticket not found.');

    renderTicket();
  } catch (error) {
    ticket.textContent = error.message || 'Could not load ticket.';
  }
}

function renderTicket() {
  ticket.replaceChildren();

  const color = sticker.color || '#e9b928';
  ticket.style.setProperty('--ticket-color', color);

  const top = document.createElement('div');
  top.className = 'ticket-top';

  const heading = document.createElement('div');
  heading.className = 'ticket-heading';

  const symbol = document.createElement('span');
  symbol.className = 'ticket-symbol';
  symbol.textContent = sticker.symbol || '✦';

  const family = document.createElement('span');
  family.textContent = String(sticker.family || 'NETZAR').toUpperCase();

  heading.append(symbol, family);

  const actions = document.createElement('div');
  actions.className = 'ticket-actions';

  actions.append(
    makeButton('Edit', () => window.netzar.edit(id)),
    makeButton('×', () => window.netzar.hideTicket(id))
  );

  top.append(heading, actions);
  ticket.appendChild(top);

  const content = document.createElement('div');
  content.className = 'ticket-content';

  const info = document.createElement('div');
  info.className = 'ticket-info';

  addText(info, 'ticket-title', sticker.title || 'NETZAR Ticket');

  if (sticker.details) {
    addText(info, 'ticket-details', sticker.details);
  }

  const data = sticker.data || {};

  for (const [key, value] of Object.entries(data)) {
    if (
      value === null ||
      value === undefined ||
      value === '' ||
      key === 'pin' ||
      key === 'voucherPin' ||
      key === 'family'
    ) continue;

    let displayValue = value;

    if (typeof value === 'object') {
      displayValue = JSON.stringify(value);
    }

    addText(
      info,
      'ticket-details',
      `${key}: ${displayValue}`
    );
  }

  content.appendChild(info);

  if (sticker.qr) {
    const qr = document.createElement('img');
    qr.className = 'ticket-qr';
    qr.src = sticker.qr;
    qr.alt = 'Ticket QR code';
    content.appendChild(qr);
  }

  ticket.appendChild(content);

  const footer = document.createElement('div');
  footer.className = 'ticket-footer';
  footer.textContent = 'NETZAR • DOUBLE-CLICK TO HIDE';

  ticket.appendChild(footer);

  ticket.ondblclick = () => {
    window.netzar.hideTicket(id);
  };

  requestAnimationFrame(() => {
    window.netzar.resize(
      Math.max(160, Math.min(500, ticket.scrollHeight + 8))
    );
  });
}

// ----------------------------------
// DRAG THE FLOATING WINDOW
// ----------------------------------

let dragging = false;
let lastX = 0;
let lastY = 0;

ticket.querySelector('.ticket-top')?.addEventListener(
  'pointerdown',
  event => {
    if (event.target.closest('button')) return;

    dragging = true;
    lastX = event.screenX;
    lastY = event.screenY;
  }
);

window.addEventListener('pointermove', event => {
  if (!dragging) return;

  const dx = event.screenX - lastX;
  const dy = event.screenY - lastY;

  lastX = event.screenX;
  lastY = event.screenY;

  window.netzar.drag({ dx, dy });
});

window.addEventListener('pointerup', () => {
  dragging = false;
});

loadTicket();

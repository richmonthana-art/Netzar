const params = new URLSearchParams(location.search);
const id = params.get('id');
const $ = name => document.getElementById(name);

async function loadItem() {
  const item = await window.netzar.read(id);
  if (!item) {
    $('title').textContent = 'Item unavailable';
    $('details').textContent = 'This floating item could not be loaded.';
    return;
  }
  const family = String(item.family || 'yellow').toUpperCase();
  $('family').textContent = family;
  $('title').textContent = item.title || 'NETZAR item';
  $('details').textContent = item.details || 'No information saved in this item.';
  $('window').style.setProperty('--ticket-color', item.color || '#ffd500');
  document.title = `NETZAR ${family} — ${item.title || 'Floating item'}`;
}

$('close').addEventListener('click', () => window.netzar.hideTicket(id));

// Move the actual desktop BrowserWindow when the user drags its top bar.
let dragging = false;
let lastX = 0;
let lastY = 0;
$('dragHandle').addEventListener('pointerdown', event => {
  if (event.target.closest('button')) return;
  dragging = true;
  lastX = event.screenX;
  lastY = event.screenY;
  $('dragHandle').setPointerCapture(event.pointerId);
  event.preventDefault();
});
$('dragHandle').addEventListener('pointermove', event => {
  if (!dragging) return;
  const dx = event.screenX - lastX;
  const dy = event.screenY - lastY;
  lastX = event.screenX;
  lastY = event.screenY;
  window.netzar.drag({ dx, dy });
});
const stopDrag = () => { dragging = false; };
$('dragHandle').addEventListener('pointerup', stopDrag);
$('dragHandle').addEventListener('pointercancel', stopDrag);
$('dragHandle').addEventListener('lostpointercapture', stopDrag);

loadItem().catch(error => {
  $('title').textContent = 'Could not load';
  $('details').textContent = error.message || 'Unexpected error';
});

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('netzar', {
  list: () => ipcRenderer.invoke('stickers:list'),
  save: data => ipcRenderer.invoke('stickers:save', data),
  remove: id => ipcRenderer.invoke('stickers:delete', id),
  float: id => ipcRenderer.invoke('stickers:float', id),
  hide: id => ipcRenderer.invoke('stickers:hide', id),
  floatAll: () => ipcRenderer.invoke('stickers:floatAll'),
  hideAll: () => ipcRenderer.invoke('stickers:hideAll'),
  qr: id => ipcRenderer.invoke('stickers:qr', id),
  copy: value => ipcRenderer.invoke('ticket:copy', value),
  resize: height => ipcRenderer.invoke('ticket:resize', height),
  drag: point => ipcRenderer.invoke('ticket:drag', point),
  read: id => ipcRenderer.invoke('ticket:read', id),
  hideTicket: id => ipcRenderer.invoke('ticket:hide', id),
  edit: id => ipcRenderer.invoke('ticket:edit', id),
  openLibraryItem: item => ipcRenderer.invoke('library:float', item),
  onEdit: fn => ipcRenderer.on('studio:edit', (_, id) => fn(id))
});

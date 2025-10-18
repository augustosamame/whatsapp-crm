const { contextBridge, ipcRenderer } = require('electron');

// Expose safe API to renderer process
contextBridge.exposeInMainWorld('electronAPI', {
  // Send data to main process
  sendMessage: (channel, data) => {
    const validChannels = [
      'incoming-message',
      'contact-changed',
      'save-crm-data',
      'send-message-command'
    ];
    if (validChannels.includes(channel)) {
      ipcRenderer.send(channel, data);
    }
  },

  // Receive data from main process
  onMessage: (channel, callback) => {
    const validChannels = [
      'update-crm-panel',
      'crm-data-loaded',
      'crm-data-saved',
      'send-message-command',
      'message-sent-result'
    ];
    if (validChannels.includes(channel)) {
      ipcRenderer.on(channel, (event, ...args) => callback(...args));
    }
  },

  // Invoke and wait for response
  invoke: (channel, data) => {
    const validChannels = ['get-conversation-history'];
    if (validChannels.includes(channel)) {
      return ipcRenderer.invoke(channel, data);
    }
  }
});

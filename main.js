const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const Database = require('./database');
const MessageQueue = require('./message-queue');
const APIServer = require('./api-server');
const Scheduler = require('./scheduler');

let mainWindow;
let db;
let messageQueue;
let apiServer;
let scheduler;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1600,
    height: 1000,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      webviewTag: true
    },
    icon: path.join(__dirname, 'assets', 'icon.png')
  });

  mainWindow.loadFile('index.html');

  // Open DevTools in development
  if (process.env.NODE_ENV === 'development') {
    mainWindow.webContents.openDevTools();
  }

  // Listen for webview console messages
  mainWindow.webContents.on('did-attach-webview', (event, webContents) => {
    webContents.on('console-message', (event, level, message, line, sourceId) => {
      console.log(`[WhatsApp WebView] ${message}`);
    });

    // Add keyboard shortcut to open webview DevTools (Cmd+Shift+I or Ctrl+Shift+I)
    webContents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'F12') {
        webContents.openDevTools();
      }
      // Also support Cmd+Option+I (Mac) or Ctrl+Shift+I (Windows/Linux)
      if (input.type === 'keyDown' && input.key === 'I' &&
          ((input.meta && input.alt) || (input.control && input.shift))) {
        webContents.openDevTools();
      }
    });

    // Open webview DevTools in development mode automatically
    if (process.env.NODE_ENV === 'development') {
      console.log('Opening WhatsApp WebView DevTools...');
      setTimeout(() => {
        webContents.openDevTools();
      }, 3000); // Wait 3 seconds for WhatsApp to load
    }

    // Intercept downloads from WhatsApp webview
    webContents.session.on('will-download', (event, item, webContents) => {
      const filename = item.getFilename();
      console.log(`[Download Intercepted] File: ${filename}, Size: ${item.getTotalBytes()} bytes`);

      // Prevent the default download dialog
      event.preventDefault();

      // Create a temporary path for the download
      const tempPath = path.join(app.getPath('temp'), 'whatsapp-crm-downloads', filename);
      const fs = require('fs');
      const downloadDir = path.dirname(tempPath);

      // Ensure download directory exists
      if (!fs.existsSync(downloadDir)) {
        fs.mkdirSync(downloadDir, { recursive: true });
      }

      // Set the save path
      item.setSavePath(tempPath);

      item.on('updated', (event, state) => {
        if (state === 'progressing') {
          if (item.isPaused()) {
            console.log(`[Download] Paused: ${filename}`);
          } else {
            const percent = (item.getReceivedBytes() / item.getTotalBytes() * 100).toFixed(2);
            console.log(`[Download] Progress: ${filename} - ${percent}%`);
          }
        }
      });

      item.once('done', (event, state) => {
        if (state === 'completed') {
          console.log(`[Download] Completed: ${filename}`);

          // Read the file and convert to base64
          fs.readFile(tempPath, (err, data) => {
            if (err) {
              console.error('[Download] Error reading file:', err);
              return;
            }

            const base64 = data.toString('base64');
            const fileSize = data.length;

            console.log(`[Download] File converted to base64. Size: ${fileSize} bytes`);

            // Send the file data to renderer or save to database
            mainWindow.webContents.send('document-downloaded', {
              filename,
              fileSize,
              base64,
              mimeType: item.getMimeType(),
              url: item.getURL()
            });

            // Optionally delete the temp file
            fs.unlink(tempPath, (err) => {
              if (err) console.error('[Download] Error deleting temp file:', err);
            });
          });
        } else {
          console.log(`[Download] Failed: ${filename} - ${state}`);
        }
      });
    });
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

async function initialize() {
  // Initialize database
  db = new Database();
  await db.initialize();

  // Initialize message queue
  messageQueue = new MessageQueue(mainWindow, db);
  messageQueue.start();

  // Initialize API server
  apiServer = new APIServer(messageQueue, db, mainWindow);
  await apiServer.start();

  // Initialize scheduler
  scheduler = new Scheduler(messageQueue, db);
  scheduler.start();

  // Setup IPC handlers
  setupIPCHandlers();
}

function setupIPCHandlers() {
  // Handle messages from WhatsApp injection script
  ipcMain.on('incoming-message', async (event, message) => {
    await db.saveMessage({
      ...message,
      direction: 'incoming'
    });

    // Log what would be sent to backend CRM (with truncated images for readability)
    const logMessage = { ...message };
    if (logMessage.images && logMessage.images.length > 0) {
      logMessage.images = logMessage.images.map(img => ({
        ...img,
        base64: img.base64 ? img.base64.substring(0, 50) + '... [truncated]' : null
      }));
    }
    console.log('Would send to backend CRM:', JSON.stringify(logMessage, null, 2));

    // Forward to backend CRM (disabled - configure your backend URL when ready)
    // try {
    //   await fetch('https://your-crm-backend.com/api/incoming-message', {
    //     method: 'POST',
    //     headers: { 'Content-Type': 'application/json' },
    //     body: JSON.stringify(message)
    //   });
    // } catch (error) {
    //   console.error('Failed to forward message to CRM:', error);
    // }
  });

  // Handle contact changes
  ipcMain.on('contact-changed', async (event, contactInfo) => {
    console.log('Contact changed event received:', JSON.stringify(contactInfo, null, 2));
    
    mainWindow.webContents.send('update-crm-panel', contactInfo);

    // Load CRM data for this contact
    const crmData = await db.getCRMData(contactInfo.phoneNumber);
    console.log('CRM data loaded for contact:', JSON.stringify({
      phoneNumber: contactInfo.phoneNumber,
      crmData: crmData
    }, null, 2));
    
    mainWindow.webContents.send('crm-data-loaded', crmData);
  });

  // Save CRM data
  ipcMain.on('save-crm-data', async (event, data) => {
    await db.saveCRMData(data);
    mainWindow.webContents.send('crm-data-saved', { success: true });
  });

  // Get conversation history
  ipcMain.handle('get-conversation-history', async (event, phoneNumber) => {
    return await db.getConversationHistory(phoneNumber);
  });
}

app.whenReady().then(async () => {
  await initialize();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    if (apiServer) apiServer.stop();
    if (scheduler) scheduler.stop();
    if (db) db.close();
    app.quit();
  }
});

app.on('before-quit', () => {
  if (apiServer) apiServer.stop();
  if (scheduler) scheduler.stop();
  if (db) db.close();
});

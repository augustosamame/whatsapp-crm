# WhatsApp CRM Electron App - Technical Specification

## Project Overview

Build an Electron desktop application that wraps WhatsApp Web and adds CRM functionality with automation capabilities. The app will allow employees to:

1. Use WhatsApp Web with an integrated CRM panel
2. View and edit customer information alongside conversations
3. Send messages automatically via backend API triggers
4. Queue and schedule messages
5. Monitor incoming messages and sync to backend CRM

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────┐
│                    Electron Main Process                     │
│  ┌─────────────┐  ┌──────────────┐  ┌──────────────────┐  │
│  │ HTTP API    │  │ Message      │  │ Database         │  │
│  │ Server      │  │ Queue        │  │ (SQLite)         │  │
│  │ (Port 3000) │  │ Processor    │  │                  │  │
│  └─────────────┘  └──────────────┘  └──────────────────┘  │
│         │                 │                    │            │
│         └─────────────────┼────────────────────┘            │
│                           │                                 │
│                    IPC Communication                        │
│                           │                                 │
│  ┌────────────────────────┼────────────────────────────┐   │
│  │         Renderer Process (Main Window)              │   │
│  │  ┌──────────────────┐  │  ┌──────────────────────┐ │   │
│  │  │  WhatsApp Web    │  │  │   CRM Panel          │ │   │
│  │  │  (Webview)       │◄─┼─►│   (UI Controls)      │ │   │
│  │  │                  │  │  │                      │ │   │
│  │  │ - Chat Interface │  │  │ - Contact Info       │ │   │
│  │  │ - Messages       │  │  │ - Notes              │ │   │
│  │  │ - Contacts       │  │  │ - Quick Replies      │ │   │
│  │  └──────────────────┘  │  └──────────────────────┘ │   │
│  │                                                      │   │
│  │  ┌──────────────────────────────────────────────┐  │   │
│  │  │   WhatsApp Injection Script                  │  │   │
│  │  │   (whatsapp-inject.js)                       │  │   │
│  │  │   - DOM manipulation                         │  │   │
│  │  │   - Message sending                          │  │   │
│  │  │   - Message monitoring                       │  │   │
│  │  └──────────────────────────────────────────────┘  │   │
│  └─────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
         │                                      │
         │                                      │
    External API                          Backend CRM
    Calls from                            Webhooks
    Your Server                           
```

## Directory Structure

```
whatsapp-crm-electron/
├── package.json
├── main.js                          # Electron main process
├── preload.js                       # Preload script for security
├── database.js                      # SQLite database wrapper
├── message-queue.js                 # Message queue processor
├── api-server.js                    # HTTP API server
├── scheduler.js                     # Cron job scheduler
├── index.html                       # Main window HTML
├── renderer.js                      # Renderer process logic
├── styles.css                       # Application styles
├── whatsapp-inject.js              # Code injected into WhatsApp Web
├── selector-config.js              # WhatsApp selector configurations
├── assets/
│   ├── icon.png                    # App icon
│   └── logo.png                    # Company logo
└── build/
    ├── icon.ico                    # Windows icon
    └── icon.icns                   # macOS icon
```

## Complete Code Implementation

### 1. package.json

```json
{
  "name": "whatsapp-crm",
  "version": "1.0.0",
  "description": "WhatsApp Web CRM Integration",
  "main": "main.js",
  "scripts": {
    "start": "electron .",
    "build": "electron-builder",
    "build:win": "electron-builder --win",
    "build:mac": "electron-builder --mac",
    "build:linux": "electron-builder --linux"
  },
  "build": {
    "appId": "com.yourcompany.whatsapp-crm",
    "productName": "WhatsApp CRM",
    "directories": {
      "output": "dist"
    },
    "files": [
      "**/*",
      "!dist",
      "!node_modules"
    ],
    "win": {
      "target": "nsis",
      "icon": "build/icon.ico"
    },
    "mac": {
      "target": "dmg",
      "icon": "build/icon.icns"
    },
    "linux": {
      "target": "AppImage",
      "icon": "build/icon.png"
    }
  },
  "dependencies": {
    "express": "^4.18.2",
    "body-parser": "^1.20.2",
    "sqlite3": "^5.1.6",
    "node-cron": "^3.0.3",
    "electron-store": "^8.1.0"
  },
  "devDependencies": {
    "electron": "^28.0.0",
    "electron-builder": "^24.9.1"
  }
}
```

### 2. main.js (Electron Main Process)

```javascript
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

    // Forward to backend CRM
    try {
      await fetch('https://your-crm-backend.com/api/incoming-message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(message)
      });
    } catch (error) {
      console.error('Failed to forward message to CRM:', error);
    }
  });

  // Handle contact changes
  ipcMain.on('contact-changed', async (event, contactInfo) => {
    mainWindow.webContents.send('update-crm-panel', contactInfo);
    
    // Load CRM data for this contact
    const crmData = await db.getCRMData(contactInfo.phoneNumber);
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
```

### 3. preload.js (Security Bridge)

```javascript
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
```

### 4. database.js (SQLite Database)

```javascript
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const { app } = require('electron');

class Database {
  constructor() {
    const userDataPath = app.getPath('userData');
    this.dbPath = path.join(userDataPath, 'whatsapp-crm.db');
    this.db = null;
  }

  async initialize() {
    return new Promise((resolve, reject) => {
      this.db = new sqlite3.Database(this.dbPath, (err) => {
        if (err) {
          reject(err);
        } else {
          this.createTables().then(resolve).catch(reject);
        }
      });
    });
  }

  async createTables() {
    const queries = [
      // Messages table
      `CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        phone_number TEXT NOT NULL,
        message_text TEXT,
        direction TEXT NOT NULL,
        timestamp INTEGER NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )`,

      // CRM data table
      `CREATE TABLE IF NOT EXISTS crm_data (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        phone_number TEXT UNIQUE NOT NULL,
        contact_name TEXT,
        company TEXT,
        email TEXT,
        notes TEXT,
        tags TEXT,
        last_contact INTEGER,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )`,

      // Scheduled messages table
      `CREATE TABLE IF NOT EXISTS scheduled_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        phone_number TEXT NOT NULL,
        message TEXT NOT NULL,
        scheduled_time DATETIME NOT NULL,
        sent INTEGER DEFAULT 0,
        sent_at DATETIME,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )`,

      // Message queue table
      `CREATE TABLE IF NOT EXISTS message_queue (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        phone_number TEXT NOT NULL,
        message TEXT NOT NULL,
        priority TEXT DEFAULT 'normal',
        status TEXT DEFAULT 'pending',
        attempts INTEGER DEFAULT 0,
        error TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        sent_at DATETIME
      )`,

      // Create indexes
      `CREATE INDEX IF NOT EXISTS idx_messages_phone ON messages(phone_number)`,
      `CREATE INDEX IF NOT EXISTS idx_messages_timestamp ON messages(timestamp)`,
      `CREATE INDEX IF NOT EXISTS idx_scheduled_time ON scheduled_messages(scheduled_time, sent)`,
      `CREATE INDEX IF NOT EXISTS idx_queue_status ON message_queue(status)`
    ];

    for (const query of queries) {
      await this.run(query);
    }
  }

  run(query, params = []) {
    return new Promise((resolve, reject) => {
      this.db.run(query, params, function(err) {
        if (err) reject(err);
        else resolve({ id: this.lastID, changes: this.changes });
      });
    });
  }

  get(query, params = []) {
    return new Promise((resolve, reject) => {
      this.db.get(query, params, (err, row) => {
        if (err) reject(err);
        else resolve(row);
      });
    });
  }

  all(query, params = []) {
    return new Promise((resolve, reject) => {
      this.db.all(query, params, (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });
  }

  async saveMessage(message) {
    return this.run(
      `INSERT INTO messages (phone_number, message_text, direction, timestamp)
       VALUES (?, ?, ?, ?)`,
      [message.phoneNumber, message.text, message.direction, message.timestamp]
    );
  }

  async getConversationHistory(phoneNumber, limit = 100) {
    return this.all(
      `SELECT * FROM messages 
       WHERE phone_number = ? 
       ORDER BY timestamp DESC 
       LIMIT ?`,
      [phoneNumber, limit]
    );
  }

  async saveCRMData(data) {
    return this.run(
      `INSERT OR REPLACE INTO crm_data 
       (phone_number, contact_name, company, email, notes, tags, last_contact)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        data.phoneNumber,
        data.contactName,
        data.company,
        data.email,
        data.notes,
        JSON.stringify(data.tags || []),
        Date.now()
      ]
    );
  }

  async getCRMData(phoneNumber) {
    const row = await this.get(
      `SELECT * FROM crm_data WHERE phone_number = ?`,
      [phoneNumber]
    );
    
    if (row && row.tags) {
      row.tags = JSON.parse(row.tags);
    }
    
    return row;
  }

  async scheduleMessage(phoneNumber, message, scheduledTime) {
    return this.run(
      `INSERT INTO scheduled_messages (phone_number, message, scheduled_time)
       VALUES (?, ?, ?)`,
      [phoneNumber, message, scheduledTime]
    );
  }

  async getDueScheduledMessages() {
    return this.all(
      `SELECT * FROM scheduled_messages 
       WHERE scheduled_time <= datetime('now') AND sent = 0`
    );
  }

  async markScheduledMessageSent(id) {
    return this.run(
      `UPDATE scheduled_messages 
       SET sent = 1, sent_at = datetime('now') 
       WHERE id = ?`,
      [id]
    );
  }

  async queueMessage(phoneNumber, message, priority = 'normal') {
    return this.run(
      `INSERT INTO message_queue (phone_number, message, priority)
       VALUES (?, ?, ?)`,
      [phoneNumber, message, priority]
    );
  }

  async getPendingQueuedMessages(limit = 10) {
    return this.all(
      `SELECT * FROM message_queue 
       WHERE status = 'pending' 
       ORDER BY 
         CASE priority 
           WHEN 'urgent' THEN 1 
           WHEN 'high' THEN 2 
           WHEN 'normal' THEN 3 
           ELSE 4 
         END,
         created_at ASC 
       LIMIT ?`,
      [limit]
    );
  }

  async updateQueuedMessageStatus(id, status, error = null) {
    return this.run(
      `UPDATE message_queue 
       SET status = ?, 
           error = ?, 
           sent_at = CASE WHEN ? = 'sent' THEN datetime('now') ELSE sent_at END,
           attempts = attempts + 1
       WHERE id = ?`,
      [status, error, status, id]
    );
  }

  close() {
    if (this.db) {
      this.db.close();
    }
  }
}

module.exports = Database;
```

### 5. message-queue.js (Queue Processor)

```javascript
class MessageQueue {
  constructor(mainWindow, database) {
    this.mainWindow = mainWindow;
    this.db = database;
    this.processing = false;
    this.interval = null;
  }

  start() {
    // Process queue every 5 seconds
    this.interval = setInterval(() => this.processQueue(), 5000);
  }

  stop() {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
  }

  async processQueue() {
    if (this.processing) return;

    this.processing = true;

    try {
      const messages = await this.db.getPendingQueuedMessages(1);
      
      if (messages.length > 0) {
        const message = messages[0];
        await this.sendMessage(message);
      }
    } catch (error) {
      console.error('Queue processing error:', error);
    } finally {
      this.processing = false;
    }
  }

  async sendMessage(queueItem) {
    try {
      const result = await this.executeWhatsAppSend(
        queueItem.phone_number,
        queueItem.message
      );

      await this.db.updateQueuedMessageStatus(queueItem.id, 'sent');
      
      // Log successful send
      await this.db.saveMessage({
        phoneNumber: queueItem.phone_number,
        text: queueItem.message,
        direction: 'outgoing',
        timestamp: Date.now()
      });

      return result;
    } catch (error) {
      console.error('Failed to send message:', error);
      
      const newStatus = queueItem.attempts >= 3 ? 'failed' : 'pending';
      await this.db.updateQueuedMessageStatus(
        queueItem.id,
        newStatus,
        error.message
      );

      throw error;
    }
  }

  executeWhatsAppSend(phoneNumber, message) {
    return new Promise((resolve, reject) => {
      const requestId = Date.now();

      // Send command to WhatsApp webview
      this.mainWindow.webContents.send('send-message-command', {
        phoneNumber,
        message,
        requestId
      });

      // Wait for response with timeout
      const timeout = setTimeout(() => {
        reject(new Error('Message send timeout'));
      }, 30000);

      // Listen for result once
      const { ipcMain } = require('electron');
      ipcMain.once(`send-message-response-${requestId}`, (event, result) => {
        clearTimeout(timeout);
        
        if (result.success) {
          resolve(result);
        } else {
          reject(new Error(result.error));
        }
      });
    });
  }

  async addMessage(phoneNumber, message, priority = 'normal') {
    return this.db.queueMessage(phoneNumber, message, priority);
  }
}

module.exports = MessageQueue;
```

### 6. api-server.js (HTTP API)

```javascript
const express = require('express');
const bodyParser = require('body-parser');

class APIServer {
  constructor(messageQueue, database, mainWindow) {
    this.messageQueue = messageQueue;
    this.db = database;
    this.mainWindow = mainWindow;
    this.app = express();
    this.server = null;
    
    this.setupRoutes();
  }

  setupRoutes() {
    this.app.use(bodyParser.json());

    // Health check
    this.app.get('/health', (req, res) => {
      res.json({ status: 'ok', timestamp: Date.now() });
    });

    // Send immediate message
    this.app.post('/api/send-message', async (req, res) => {
      try {
        const { phoneNumber, message } = req.body;
        
        if (!phoneNumber || !message) {
          return res.status(400).json({
            success: false,
            error: 'phoneNumber and message are required'
          });
        }

        const result = await this.messageQueue.executeWhatsAppSend(
          phoneNumber,
          message
        );

        res.json({ success: true, result });
      } catch (error) {
        res.status(500).json({
          success: false,
          error: error.message
        });
      }
    });

    // Queue message
    this.app.post('/api/queue-message', async (req, res) => {
      try {
        const { phoneNumber, message, priority } = req.body;
        
        if (!phoneNumber || !message) {
          return res.status(400).json({
            success: false,
            error: 'phoneNumber and message are required'
          });
        }

        await this.messageQueue.addMessage(
          phoneNumber,
          message,
          priority || 'normal'
        );

        res.json({ success: true, queued: true });
      } catch (error) {
        res.status(500).json({
          success: false,
          error: error.message
        });
      }
    });

    // Schedule message
    this.app.post('/api/schedule-message', async (req, res) => {
      try {
        const { phoneNumber, message, scheduledTime } = req.body;
        
        if (!phoneNumber || !message || !scheduledTime) {
          return res.status(400).json({
            success: false,
            error: 'phoneNumber, message, and scheduledTime are required'
          });
        }

        await this.db.scheduleMessage(phoneNumber, message, scheduledTime);

        res.json({ success: true, scheduled: true });
      } catch (error) {
        res.status(500).json({
          success: false,
          error: error.message
        });
      }
    });

    // Get conversation history
    this.app.get('/api/conversation/:phoneNumber', async (req, res) => {
      try {
        const messages = await this.db.getConversationHistory(
          req.params.phoneNumber,
          parseInt(req.query.limit) || 100
        );

        res.json({ success: true, messages });
      } catch (error) {
        res.status(500).json({
          success: false,
          error: error.message
        });
      }
    });

    // Get CRM data
    this.app.get('/api/crm/:phoneNumber', async (req, res) => {
      try {
        const crmData = await this.db.getCRMData(req.params.phoneNumber);

        res.json({ success: true, data: crmData });
      } catch (error) {
        res.status(500).json({
          success: false,
          error: error.message
        });
      }
    });

    // Update CRM data
    this.app.post('/api/crm', async (req, res) => {
      try {
        await this.db.saveCRMData(req.body);

        res.json({ success: true });
      } catch (error) {
        res.status(500).json({
          success: false,
          error: error.message
        });
      }
    });
  }

  async start(port = 3000) {
    return new Promise((resolve, reject) => {
      this.server = this.app.listen(port, (err) => {
        if (err) {
          reject(err);
        } else {
          console.log(`API Server running on port ${port}`);
          resolve();
        }
      });
    });
  }

  stop() {
    if (this.server) {
      this.server.close();
    }
  }
}

module.exports = APIServer;
```

### 7. scheduler.js (Cron Scheduler)

```javascript
const cron = require('node-cron');

class Scheduler {
  constructor(messageQueue, database) {
    this.messageQueue = messageQueue;
    this.db = database;
    this.task = null;
  }

  start() {
    // Check for scheduled messages every minute
    this.task = cron.schedule('* * * * *', async () => {
      await this.processScheduledMessages();
    });
  }

  stop() {
    if (this.task) {
      this.task.stop();
    }
  }

  async processScheduledMessages() {
    try {
      const dueMessages = await this.db.getDueScheduledMessages();

      for (const msg of dueMessages) {
        // Add to message queue
        await this.messageQueue.addMessage(
          msg.phone_number,
          msg.message,
          'scheduled'
        );

        // Mark as sent in scheduled_messages table
        await this.db.markScheduledMessageSent(msg.id);
      }
    } catch (error) {
      console.error('Scheduler error:', error);
    }
  }
}

module.exports = Scheduler;
```

### 8. index.html (Main Window)

```html
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>WhatsApp CRM</title>
  <link rel="stylesheet" href="styles.css">
</head>
<body>
  <div class="container">
    <!-- WhatsApp Web Container -->
    <div class="whatsapp-container">
      <webview 
        id="whatsapp-webview"
        src="https://web.whatsapp.com"
        preload="./whatsapp-inject.js"
        partition="persist:whatsapp">
      </webview>
    </div>

    <!-- CRM Panel -->
    <div class="crm-panel" id="crm-panel">
      <div class="crm-header">
        <img src="assets/logo.png" alt="Company Logo" class="logo">
        <h2>Customer CRM</h2>
      </div>

      <div class="crm-content" id="crm-content">
        <div class="empty-state">
          <p>Select a conversation to view CRM data</p>
        </div>
      </div>

      <div class="crm-actions">
        <button id="btn-save" class="btn btn-primary" disabled>Save Changes</button>
        <button id="btn-refresh" class="btn btn-secondary">Refresh</button>
      </div>
    </div>
  </div>

  <script src="renderer.js"></script>
</body>
</html>
```

### 9. styles.css

```css
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
  height: 100vh;
  overflow: hidden;
}

.container {
  display: flex;
  height: 100vh;
}

.whatsapp-container {
  flex: 1;
  position: relative;
}

#whatsapp-webview {
  width: 100%;
  height: 100%;
  border: none;
}

.crm-panel {
  width: 400px;
  background: #f5f7fa;
  border-left: 1px solid #ddd;
  display: flex;
  flex-direction: column;
}

.crm-header {
  background: #25d366;
  color: white;
  padding: 20px;
  text-align: center;
}

.crm-header .logo {
  height: 40px;
  margin-bottom: 10px;
}

.crm-header h2 {
  font-size: 20px;
  font-weight: 500;
}

.crm-content {
  flex: 1;
  overflow-y: auto;
  padding: 20px;
}

.empty-state {
  text-align: center;
  color: #999;
  padding: 40px 20px;
}

.contact-info {
  background: white;
  border-radius: 8px;
  padding: 20px;
  margin-bottom: 20px;
  box-shadow: 0 1px 3px rgba(0,0,0,0.1);
}

.contact-info h3 {
  font-size: 18px;
  margin-bottom: 15px;
  color: #333;
}

.form-group {
  margin-bottom: 15px;
}

.form-group label {
  display: block;
  font-size: 12px;
  font-weight: 500;
  color: #666;
  margin-bottom: 5px;
  text-transform: uppercase;
}

.form-group input,
.form-group textarea {
  width: 100%;
  padding: 10px;
  border: 1px solid #ddd;
  border-radius: 4px;
  font-size: 14px;
  font-family: inherit;
}

.form-group textarea {
  min-height: 100px;
  resize: vertical;
}

.form-group input:focus,
.form-group textarea:focus {
  outline: none;
  border-color: #25d366;
}

.tags-container {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 5px;
}

.tag {
  background: #e3f2fd;
  color: #1976d2;
  padding: 4px 8px;
  border-radius: 12px;
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.tag .remove {
  cursor: pointer;
  font-weight: bold;
}

.quick-replies {
  background: white;
  border-radius: 8px;
  padding: 20px;
  margin-bottom: 20px;
  box-shadow: 0 1px 3px rgba(0,0,0,0.1);
}

.quick-replies h4 {
  font-size: 14px;
  margin-bottom: 10px;
  color: #333;
}

.quick-reply-btn {
  width: 100%;
  padding: 10px;
  margin-bottom: 8px;
  background: white;
  border: 1px solid #ddd;
  border-radius: 4px;
  cursor: pointer;
  text-align: left;
  transition: all 0.2s;
}

.quick-reply-btn:hover {
  background: #f5f5f5;
  border-color: #25d366;
}

.crm-actions {
  padding: 20px;
  border-top: 1px solid #ddd;
  display: flex;
  gap: 10px;
}

.btn {
  flex: 1;
  padding: 12px;
  border: none;
  border-radius: 4px;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s;
}

.btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.btn-primary {
  background: #25d366;
  color: white;
}

.btn-primary:hover:not(:disabled) {
  background: #20bd5a;
}

.btn-secondary {
  background: white;
  color: #333;
  border: 1px solid #ddd;
}

.btn-secondary:hover {
  background: #f5f5f5;
}

.status-indicator {
  position: absolute;
  top: 10px;
  right: 10px;
  background: rgba(0,0,0,0.7);
  color: white;
  padding: 5px 10px;
  border-radius: 4px;
  font-size: 12px;
  z-index: 1000;
}

.status-indicator.connected {
  background: rgba(37, 211, 102, 0.9);
}

.status-indicator.disconnected {
  background: rgba(244, 67, 54, 0.9);
}
```

### 10. renderer.js (Renderer Process)

```javascript
let currentContact = null;
let crmData = {};
let isDirty = false;

// Listen for contact changes
window.electronAPI.onMessage('update-crm-panel', (contactInfo) => {
  currentContact = contactInfo;
  updateCRMUI(contactInfo);
});

// Listen for CRM data loaded
window.electronAPI.onMessage('crm-data-loaded', (data) => {
  crmData = data || {};
  populateCRMForm(data);
  isDirty = false;
  updateSaveButton();
});

// Listen for save confirmation
window.electronAPI.onMessage('crm-data-saved', (result) => {
  if (result.success) {
    isDirty = false;
    updateSaveButton();
    showNotification('CRM data saved successfully');
  }
});

function updateCRMUI(contact) {
  const crmContent = document.getElementById('crm-content');
  
  crmContent.innerHTML = `
    <div class="contact-info">
      <h3>${contact.name || 'Unknown Contact'}</h3>
      <p class="phone-number">${contact.phoneNumber || 'No phone number'}</p>
      
      <div class="form-group">
        <label>Contact Name</label>
        <input type="text" id="input-name" value="${contact.name || ''}" />
      </div>
      
      <div class="form-group">
        <label>Company</label>
        <input type="text" id="input-company" value="${crmData.company || ''}" />
      </div>
      
      <div class="form-group">
        <label>Email</label>
        <input type="email" id="input-email" value="${crmData.email || ''}" />
      </div>
      
      <div class="form-group">
        <label>Notes</label>
        <textarea id="input-notes">${crmData.notes || ''}</textarea>
      </div>
      
      <div class="form-group">
        <label>Tags</label>
        <div class="tags-container" id="tags-container">
          ${renderTags(crmData.tags || [])}
        </div>
        <input type="text" id="input-tag" placeholder="Add tag and press Enter" />
      </div>
    </div>
    
    <div class="quick-replies">
      <h4>Quick Replies</h4>
      <button class="quick-reply-btn" data-message="Thanks for contacting us! How can we help you today?">
        Greeting
      </button>
      <button class="quick-reply-btn" data-message="I'll get back to you with that information shortly.">
        Follow-up
      </button>
      <button class="quick-reply-btn" data-message="Is there anything else I can help you with?">
        Closing
      </button>
    </div>
  `;
  
  // Add event listeners
  attachFormListeners();
}

function populateCRMForm(data) {
  if (!data) return;
  
  const fields = ['name', 'company', 'email', 'notes'];
  fields.forEach(field => {
    const input = document.getElementById(`input-${field}`);
    if (input && data[field]) {
      input.value = data[field];
    }
  });
}

function renderTags(tags) {
  if (!tags || tags.length === 0) return '';
  
  return tags.map(tag => `
    <span class="tag">
      ${tag}
      <span class="remove" onclick="removeTag('${tag}')">×</span>
    </span>
  `).join('');
}

function attachFormListeners() {
  // Track changes
  const inputs = document.querySelectorAll('input, textarea');
  inputs.forEach(input => {
    input.addEventListener('input', () => {
      isDirty = true;
      updateSaveButton();
    });
  });
  
  // Tag input
  const tagInput = document.getElementById('input-tag');
  if (tagInput) {
    tagInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter' && tagInput.value.trim()) {
        addTag(tagInput.value.trim());
        tagInput.value = '';
      }
    });
  }
  
  // Quick reply buttons
  const quickReplyBtns = document.querySelectorAll('.quick-reply-btn');
  quickReplyBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const message = btn.getAttribute('data-message');
      sendQuickReply(message);
    });
  });
}

function addTag(tag) {
  if (!crmData.tags) crmData.tags = [];
  if (!crmData.tags.includes(tag)) {
    crmData.tags.push(tag);
    isDirty = true;
    updateSaveButton();
    
    // Re-render tags
    const tagsContainer = document.getElementById('tags-container');
    tagsContainer.innerHTML = renderTags(crmData.tags);
  }
}

function removeTag(tag) {
  if (crmData.tags) {
    crmData.tags = crmData.tags.filter(t => t !== tag);
    isDirty = true;
    updateSaveButton();
    
    // Re-render tags
    const tagsContainer = document.getElementById('tags-container');
    tagsContainer.innerHTML = renderTags(crmData.tags);
  }
}

function updateSaveButton() {
  const saveBtn = document.getElementById('btn-save');
  saveBtn.disabled = !isDirty;
}

function sendQuickReply(message) {
  if (!currentContact) return;
  
  window.electronAPI.sendMessage('send-message-command', {
    phoneNumber: currentContact.phoneNumber,
    message: message,
    requestId: Date.now()
  });
}

// Save button handler
document.addEventListener('DOMContentLoaded', () => {
  const saveBtn = document.getElementById('btn-save');
  const refreshBtn = document.getElementById('btn-refresh');
  
  saveBtn.addEventListener('click', () => {
    if (!currentContact) return;
    
    const data = {
      phoneNumber: currentContact.phoneNumber,
      contactName: document.getElementById('input-name')?.value,
      company: document.getElementById('input-company')?.value,
      email: document.getElementById('input-email')?.value,
      notes: document.getElementById('input-notes')?.value,
      tags: crmData.tags || []
    };
    
    window.electronAPI.sendMessage('save-crm-data', data);
  });
  
  refreshBtn.addEventListener('click', async () => {
    if (currentContact) {
      const history = await window.electronAPI.invoke(
        'get-conversation-history',
        currentContact.phoneNumber
      );
      console.log('Conversation history:', history);
    }
  });
});

function showNotification(message) {
  // Simple notification - could be enhanced
  const notification = document.createElement('div');
  notification.className = 'notification';
  notification.textContent = message;
  notification.style.cssText = `
    position: fixed;
    top: 20px;
    right: 420px;
    background: #25d366;
    color: white;
    padding: 15px 20px;
    border-radius: 4px;
    z-index: 10000;
    animation: slideIn 0.3s ease;
  `;
  
  document.body.appendChild(notification);
  
  setTimeout(() => {
    notification.remove();
  }, 3000);
}
```

### 11. whatsapp-inject.js (Injected into WhatsApp Web)

```javascript
// This file is injected into the WhatsApp Web context
// It has access to the WhatsApp DOM and can interact with it

const { ipcRenderer } = require('electron');

class WhatsAppCRMIntegration {
  constructor() {
    this.currentContact = null;
    this.lastMessageCount = 0;
    
    this.init();
  }

  async init() {
    // Wait for WhatsApp to load
    await this.waitForWhatsAppLoad();
    
    // Setup monitoring
    this.monitorActiveChat();
    this.monitorIncomingMessages();
    this.setupMessageSender();
    
    console.log('WhatsApp CRM Integration initialized');
  }

  waitForWhatsAppLoad() {
    return new Promise((resolve) => {
      const checkInterval = setInterval(() => {
        const mainApp = document.querySelector('#app');
        if (mainApp && mainApp.children.length > 0) {
          clearInterval(checkInterval);
          setTimeout(resolve, 2000); // Extra delay for stability
        }
      }, 500);
    });
  }

  monitorActiveChat() {
    // Watch for chat header changes
    const observer = new MutationObserver(() => {
      this.checkActiveChatChange();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });

    // Initial check
    this.checkActiveChatChange();
  }

  checkActiveChatChange() {
    const contactInfo = this.extractContactInfo();
    
    if (contactInfo && contactInfo.phoneNumber !== this.currentContact?.phoneNumber) {
      this.currentContact = contactInfo;
      
      // Notify renderer process
      ipcRenderer.send('contact-changed', contactInfo);
    }
  }

  extractContactInfo() {
    try {
      // Try multiple selector strategies
      const nameElement = document.querySelector('header span[title]') ||
                         document.querySelector('header [data-testid="conversation-info-header-chat-title"]');
      
      if (!nameElement) return null;

      const name = nameElement.textContent || nameElement.title;
      
      // Extract phone number - multiple strategies
      const phoneNumber = this.extractPhoneNumber();

      return {
        name,
        phoneNumber,
        timestamp: Date.now()
      };
    } catch (error) {
      console.error('Error extracting contact info:', error);
      return null;
    }
  }

  extractPhoneNumber() {
    // Strategy 1: Look in header subtitle
    const subtitle = document.querySelector('header span[title] + span');
    if (subtitle) {
      const match = subtitle.textContent.match(/\+?\d{10,}/);
      if (match) return match[0];
    }

    // Strategy 2: Look at current URL
    const urlMatch = window.location.href.match(/phone=(\+?\d+)/);
    if (urlMatch) return urlMatch[1];

    // Strategy 3: Look in conversation data attributes
    const chatContainer = document.querySelector('[data-id]');
    if (chatContainer) {
      const dataId = chatContainer.getAttribute('data-id');
      const match = dataId.match(/\d+@/);
      if (match) return match[0].replace('@', '');
    }

    return null;
  }

  monitorIncomingMessages() {
    setInterval(() => {
      const messages = document.querySelectorAll('.message-in');
      
      if (messages.length > this.lastMessageCount) {
        const newMessages = Array.from(messages)
          .slice(this.lastMessageCount)
          .map(msg => this.extractMessageData(msg));
        
        newMessages.forEach(msg => {
          if (msg) {
            ipcRenderer.send('incoming-message', msg);
          }
        });
        
        this.lastMessageCount = messages.length;
      }
    }, 1000);
  }

  extractMessageData(messageElement) {
    try {
      const textElement = messageElement.querySelector('.selectable-text');
      const text = textElement?.textContent;
      
      if (!text) return null;

      return {
        phoneNumber: this.currentContact?.phoneNumber,
        text,
        timestamp: Date.now(),
        sender: this.currentContact?.name
      };
    } catch (error) {
      console.error('Error extracting message:', error);
      return null;
    }
  }

  setupMessageSender() {
    ipcRenderer.on('send-message-command', async (event, data) => {
      try {
        await this.sendMessage(data.phoneNumber, data.message);
        
        ipcRenderer.send(`send-message-response-${data.requestId}`, {
          success: true,
          timestamp: Date.now()
        });
      } catch (error) {
        ipcRenderer.send(`send-message-response-${data.requestId}`, {
          success: false,
          error: error.message
        });
      }
    });
  }

  async sendMessage(phoneNumber, message) {
    // Step 1: Navigate to conversation if not already there
    if (this.currentContact?.phoneNumber !== phoneNumber) {
      await this.openConversation(phoneNumber);
    }

    // Step 2: Wait for chat to be ready
    await this.waitForChatReady();

    // Step 3: Type message
    await this.typeMessage(message);

    // Step 4: Send message
    await this.clickSend();

    return { success: true };
  }

  async openConversation(phoneNumber) {
    const cleanNumber = phoneNumber.replace(/\D/g, '');
    window.location.href = `https://web.whatsapp.com/send?phone=${cleanNumber}`;
    
    await this.sleep(3000); // Wait for navigation
  }

  waitForChatReady() {
    return new Promise((resolve, reject) => {
      const maxAttempts = 30;
      let attempts = 0;
      
      const checkInterval = setInterval(() => {
        const inputBox = this.findInputBox();
        
        if (inputBox) {
          clearInterval(checkInterval);
          resolve();
        }
        
        attempts++;
        if (attempts >= maxAttempts) {
          clearInterval(checkInterval);
          reject(new Error('Chat failed to load'));
        }
      }, 500);
    });
  }

  findInputBox() {
    // Try multiple selectors
    return document.querySelector('[contenteditable="true"][data-tab="10"]') ||
           document.querySelector('[contenteditable="true"][role="textbox"]') ||
           document.querySelector('div[contenteditable="true"]');
  }

  async typeMessage(text) {
    const inputBox = this.findInputBox();
    
    if (!inputBox) {
      throw new Error('Input box not found');
    }

    // Focus and clear
    inputBox.focus();
    inputBox.textContent = '';

    // Type message
    inputBox.textContent = text;

    // Trigger input event (important!)
    const inputEvent = new InputEvent('input', {
      bubbles: true,
      cancelable: true,
      inputType: 'insertText',
      data: text
    });
    inputBox.dispatchEvent(inputEvent);

    await this.sleep(300);
  }

  async clickSend() {
    // Try multiple send button selectors
    const sendButton = document.querySelector('[data-icon="send"]')?.closest('button') ||
                      document.querySelector('button[aria-label*="Send"]') ||
                      document.querySelector('span[data-icon="send"]')?.parentElement;

    if (!sendButton) {
      throw new Error('Send button not found');
    }

    sendButton.click();
    
    await this.sleep(1000);

    // Verify message was sent
    await this.verifySent();
  }

  async verifySent() {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Message send verification timeout'));
      }, 5000);

      const checkInterval = setInterval(() => {
        const lastMessage = document.querySelector('.message-out:last-child');
        if (lastMessage) {
          clearInterval(checkInterval);
          clearTimeout(timeout);
          resolve();
        }
      }, 100);
    });
  }

  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

// Initialize when ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    new WhatsAppCRMIntegration();
  });
} else {
  new WhatsAppCRMIntegration();
}
```

### 12. selector-config.js (Version-Specific Selectors)

```javascript
// Configuration for different WhatsApp Web versions
// Update this file when selectors break

const SELECTOR_CONFIGS = {
  // Current version (update as needed)
  'v2.3000': {
    messageInput: '[contenteditable="true"][data-tab="10"]',
    sendButton: '[data-icon="send"]',
    messageIncoming: '.message-in',
    messageOutgoing: '.message-out',
    messageText: '.selectable-text',
    contactName: 'header span[title]',
    contactSubtitle: 'header span[title] + span',
    chatContainer: '[data-id]',
    mainApp: '#app'
  },

  // Fallback selectors
  'fallback': {
    messageInput: '[contenteditable="true"]',
    sendButton: 'button[aria-label*="Send"]',
    messageIncoming: '[class*="message-in"]',
    messageOutgoing: '[class*="message-out"]',
    messageText: '[class*="selectable-text"]',
    contactName: 'header [role="button"]',
    mainApp: '#app'
  }
};

module.exports = SELECTOR_CONFIGS;
```

## Setup and Installation Instructions

### Prerequisites
- Node.js 16+ installed
- npm or yarn package manager

### Installation Steps

```bash
# 1. Create project directory
mkdir whatsapp-crm-electron
cd whatsapp-crm-electron

# 2. Initialize npm project
npm init -y

# 3. Install dependencies
npm install electron express body-parser sqlite3 node-cron electron-store

# 4. Install dev dependencies
npm install --save-dev electron-builder

# 5. Copy all the code files into their respective locations

# 6. Create assets directory and add icons
mkdir assets
mkdir build

# 7. Run in development mode
npm start

# 8. Build for production
npm run build
```

### Building for Different Platforms

```bash
# Windows
npm run build:win

# macOS
npm run build:mac

# Linux
npm run build:linux
```

## API Documentation

### HTTP Endpoints

#### Send Immediate Message
```bash
POST http://localhost:3000/api/send-message
Content-Type: application/json

{
  "phoneNumber": "+1234567890",
  "message": "Hello from API"
}
```

#### Queue Message
```bash
POST http://localhost:3000/api/queue-message
Content-Type: application/json

{
  "phoneNumber": "+1234567890",
  "message": "Queued message",
  "priority": "normal"  // urgent, high, normal, low
}
```

#### Schedule Message
```bash
POST http://localhost:3000/api/schedule-message
Content-Type: application/json

{
  "phoneNumber": "+1234567890",
  "message": "Scheduled message",
  "scheduledTime": "2025-10-18T10:00:00Z"
}
```

#### Get Conversation History
```bash
GET http://localhost:3000/api/conversation/+1234567890?limit=100
```

#### Get CRM Data
```bash
GET http://localhost:3000/api/crm/+1234567890
```

#### Update CRM Data
```bash
POST http://localhost:3000/api/crm
Content-Type: application/json

{
  "phoneNumber": "+1234567890",
  "contactName": "John Doe",
  "company": "Acme Corp",
  "email": "john@acme.com",
  "notes": "Important client",
  "tags": ["vip", "priority"]
}
```

## Usage Examples

### From Python Backend
```python
import requests

# Send message
response = requests.post('http://localhost:3000/api/send-message', json={
    'phoneNumber': '+1234567890',
    'message': 'Hello from Python!'
})

# Queue message
response = requests.post('http://localhost:3000/api/queue-message', json={
    'phoneNumber': '+1234567890',
    'message': 'Queued message',
    'priority': 'high'
})

# Get CRM data
response = requests.get('http://localhost:3000/api/crm/+1234567890')
crm_data = response.json()
```

### From JavaScript/Node.js Backend
```javascript
const axios = require('axios');

// Send message
await axios.post('http://localhost:3000/api/send-message', {
  phoneNumber: '+1234567890',
  message: 'Hello from Node.js!'
});

// Schedule message
await axios.post('http://localhost:3000/api/schedule-message', {
  phoneNumber: '+1234567890',
  message: 'Reminder: Meeting at 3pm',
  scheduledTime: '2025-10-18T15:00:00Z'
});
```

## Deployment Strategy

### Option 1: Manual Distribution
1. Build the application for target OS
2. Copy installer to network share
3. Employees download and install
4. App auto-checks for updates

### Option 2: Auto-Update Server
1. Set up update server (see electron-updater docs)
2. Configure `autoUpdater` in main.js
3. Publish updates to server
4. App auto-downloads and installs updates

### Option 3: Portable Version
1. Build without installer
2. Distribute folder with executable
3. Run directly without installation
4. Good for corporate environments

## Maintenance and Updates

### When WhatsApp Web Updates Break Selectors

1. Open WhatsApp Web in Chrome DevTools
2. Inspect the broken elements
3. Find new selectors
4. Update `selector-config.js` or `whatsapp-inject.js`
5. Test thoroughly
6. Build new version
7. Deploy update to users (minutes, not hours)

### Monitoring Selector Health

The app logs errors when selectors fail. Monitor logs to detect breakage early.

## Security Considerations

1. **API Authentication**: Add authentication to HTTP endpoints for production
2. **HTTPS**: Use HTTPS for API in production
3. **Input Validation**: Validate all phone numbers and messages
4. **Rate Limiting**: Implement rate limiting to prevent abuse
5. **Firewall**: Restrict API port (3000) to internal network only

## Troubleshooting

### App Won't Start
- Check Node.js version (16+)
- Verify all dependencies installed
- Check console for errors

### WhatsApp Won't Load
- Clear cache: Delete app data folder
- Check internet connection
- Verify WhatsApp Web is accessible in browser

### Messages Not Sending
- Check WhatsApp Web is connected (QR code scanned)
- Verify phone number format (+1234567890)
- Check selector-config.js is up to date
- Enable DevTools and check console errors

### CRM Panel Not Updating
- Check IPC communication in console
- Verify database file is writable
- Check renderer.js for JavaScript errors

## Next Steps After Implementation

1. **Test with real WhatsApp account**
2. **Create company logo and icons**
3. **Customize CRM fields for your business**
4. **Add more quick reply templates**
5. **Implement authentication for API**
6. **Set up monitoring/logging**
7. **Deploy to pilot group**
8. **Gather feedback and iterate**

## Support and Maintenance Plan

1. **Monitor for WhatsApp updates** (weekly check)
2. **Keep Electron updated** (monthly security patches)
3. **Backup database regularly**
4. **Document all selector changes**
5. **Maintain changelog**
6. **Have rollback plan ready**

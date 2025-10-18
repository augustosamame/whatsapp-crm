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

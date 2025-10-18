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

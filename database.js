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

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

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

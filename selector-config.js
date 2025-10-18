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

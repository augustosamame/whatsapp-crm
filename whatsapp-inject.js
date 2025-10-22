// This file is injected into the WhatsApp Web context
// It has access to the WhatsApp DOM and can interact with it

const { ipcRenderer } = require('electron');

// Declare global variable at the top of the file
var whatsappCRM;

class WhatsAppCRMIntegration {
  constructor() {
    this.currentContact = null;
    this.processedMessages = new Set(); // Track processed message IDs to avoid duplicates
    this.verboseLogging = false; // Disable verbose logging by default

    // Assign to all possible global scopes
    whatsappCRM = this; // Module-level variable
    console.log('After assigning whatsappCRM:', whatsappCRM !== undefined ? 'DEFINED' : 'UNDEFINED');

    window.whatsappCRM = this;
    console.log('After assigning window.whatsappCRM:', window.whatsappCRM !== undefined ? 'DEFINED' : 'UNDEFINED');

    globalThis.whatsappCRM = this;
    console.log('After assigning globalThis.whatsappCRM:', globalThis.whatsappCRM !== undefined ? 'DEFINED' : 'UNDEFINED');

    this.constructor.instance = this; // Class static property
    console.log('After assigning constructor.instance:', this.constructor.instance !== undefined ? 'DEFINED' : 'UNDEFINED');

    console.log('Full verification:');
    console.log('  - whatsappCRM type:', typeof whatsappCRM, 'has debugDatePills?', typeof whatsappCRM?.debugDatePills);
    console.log('  - window.whatsappCRM type:', typeof window.whatsappCRM, 'has debugDatePills?', typeof window.whatsappCRM?.debugDatePills);
    console.log('  - globalThis.whatsappCRM type:', typeof globalThis.whatsappCRM, 'has debugDatePills?', typeof globalThis.whatsappCRM?.debugDatePills);

    // Inject into page context (bypass preload isolation)
    this.injectIntoPageContext();

    // Initialize async operations
    this.init();
  }

  injectIntoPageContext() {
    // Since CSP blocks script injection, we'll use Object.defineProperty which bypasses it
    try {
      // Define a non-configurable property that can't be deleted
      Object.defineProperty(window, '_whatsappCRMBridge', {
        value: {
          debugDatePills: this.debugDatePills.bind(this),
          extractDatePills: this.extractDatePills.bind(this),
          getElementPosition: this.getElementPosition.bind(this),
          extractDocuments: this.extractDocuments.bind(this),
          triggerDocumentDownload: this.triggerDocumentDownload.bind(this),
          downloadAllDocuments: this.downloadAllDocuments.bind(this),
          setVerboseLogging: this.setVerboseLogging.bind(this)
        },
        writable: false,
        configurable: false,
        enumerable: true
      });

      console.log('✓ WhatsApp CRM Bridge available via window._whatsappCRMBridge');
      console.log('✓ Try: window._whatsappCRMBridge.debugDatePills()');
    } catch (error) {
      console.error('Failed to inject bridge:', error);
      // Fallback - just assign directly (might work in some contexts)
      window._whatsappCRMBridge = this;
    }
  }

  async init() {
    // Wait for WhatsApp to load
    await this.waitForWhatsAppLoad();

    // Setup monitoring
    this.monitorActiveChat();
    this.monitorMessages();
    this.setupMessageSender();
    this.setupIPCCommands();

    // Console identifier
    window.CONTEXT = 'WHATSAPP_WEBVIEW';
    console.log('✓ You are in the WHATSAPP WEBVIEW console');
    console.log('✓ WhatsApp CRM Integration initialized');
    console.log('✓ Access via: window.whatsappCRM');
  }

  setupIPCCommands() {
    // Listen for commands from renderer
    ipcRenderer.on('debug-date-pills', () => {
      console.log('Received debug-date-pills command');
      this.debugDatePills();
    });

    ipcRenderer.on('download-all-documents', () => {
      console.log('Received download-all-documents command');
      this.downloadAllDocuments();
    });

    ipcRenderer.on('debug-documents', () => {
      console.log('Received debug-documents command');
      this.debugDocuments();
    });

    ipcRenderer.on('extract-documents-from-message', (event, messageIndex) => {
      console.log('Received extract-documents command for message', messageIndex);
      const messages = document.querySelectorAll('[data-testid="msg-container"]');
      if (messages[messageIndex]) {
        const docs = this.extractDocuments(messages[messageIndex]);
        console.log('Documents found:', docs);
        ipcRenderer.send('documents-extracted', docs);
      }
    });

    console.log('IPC commands set up');
  }

  debugDocuments() {
    console.log('=== Document Extraction Debug ===');

    const allMessages = document.querySelectorAll('[data-testid="msg-container"]');
    console.log(`Found ${allMessages.length} total messages`);

    let totalDocs = 0;
    allMessages.forEach((msg, index) => {
      const docs = this.extractDocuments(msg);
      if (docs.length > 0) {
        console.log(`Message ${index + 1}: Found ${docs.length} document(s)`, docs);
        totalDocs += docs.length;
      }
    });

    console.log(`=== Total: ${totalDocs} documents across all messages ===`);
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
      this.processedMessages.clear(); // Reset when switching contacts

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

  monitorMessages() {
    console.log('Setting up message monitoring...');

    // Use simple interval instead of MutationObserver for reliability
    setInterval(() => {
      this.processNewMessages();
    }, 2000); // Check every 2 seconds

    // Also process immediately
    setTimeout(() => {
      this.processNewMessages();
    }, 3000);
  }

  // Enable/disable verbose logging
  setVerboseLogging(enabled) {
    this.verboseLogging = enabled;
    console.log(`Verbose logging ${enabled ? 'enabled' : 'disabled'}`);
  }

  // Debug method to test date pill detection
  debugDatePills() {
    console.log('=== Date Pill Detection Debug ===');

    // Test all strategies
    const tabIndexDivs = document.querySelectorAll('div[tabindex="-1"]');
    console.log(`Found ${tabIndexDivs.length} divs with tabindex="-1"`);

    let matchCount = 0;
    tabIndexDivs.forEach((div, i) => {
      const text = div.textContent?.trim();
      if (text && text.length < 50) {
        const spans = div.querySelectorAll('span[dir="auto"]');
        if (spans.length > 0) {
          console.log(`Div ${i}: "${text}" (${spans.length} spans)`);
          if (text.match(/day|today|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday/i)) {
            console.log(`  ✓ MATCHES date pattern`);
            matchCount++;
          }
        }
      }
    });

    console.log(`Total matching date pills: ${matchCount}`);

    // Now test the actual extraction
    const pills = this.extractDatePills();
    console.log(`extractDatePills() returned: ${pills.length} pills`, pills.map(p => p.dateText));
  }

  async processNewMessages() {
    if (!this.currentContact) return;

    // Try multiple selectors to find message elements
    let allMessages = document.querySelectorAll('[data-testid="msg-container"]');

    // Fallback to class-based selectors if data-testid doesn't work
    if (allMessages.length === 0) {
      allMessages = document.querySelectorAll('.message-in, .message-out');
    }

    if (this.verboseLogging) {
      console.log(`Found ${allMessages.length} message elements to process`);
    }

    // Extract date context from date pills
    const datePills = this.extractDatePills();

    for (let index = 0; index < allMessages.length; index++) {
      const msgElement = allMessages[index];
      try {
        const messageData = await this.extractCompleteMessageData(msgElement, datePills);

        if (messageData && !this.processedMessages.has(messageData.id)) {
          this.processedMessages.add(messageData.id);

          // Only log if verbose logging is enabled
          if (this.verboseLogging) {
            // Log all messages for debugging
            const logData = {
              direction: messageData.direction,
              text: messageData.text?.substring(0, 50),
              humanTime: messageData.humanTime,
              hasMedia: messageData.hasMedia,
              imageCount: messageData.images.length,
              hasAudio: messageData.hasAudio,
              documentCount: messageData.documentCount
            };

            // Add image preview if exists
            if (messageData.images.length > 0) {
              logData.images = messageData.images.map(img => ({
                width: img.width,
                height: img.height,
                base64Preview: img.base64 ? img.base64.substring(0, 50) + '...' : 'N/A',
                hasBase64: !!img.base64
              }));
            }

            // Add audio info if exists
            if (messageData.audio) {
              logData.audio = {
                duration: messageData.audio.duration,
                hasSrc: !!messageData.audio.src,
                note: messageData.audio.note || messageData.audio.error || 'Available'
              };
            }

            // Add document info if exists
            if (messageData.documents.length > 0) {
              logData.documents = messageData.documents.map(doc => ({
                filename: doc.filename,
                fileSize: doc.fileSize,
                pageCount: doc.pageCount,
                fileType: doc.fileType
              }));
            }

            console.log(`Message ${index + 1}/${allMessages.length}:`, JSON.stringify(logData, null, 2));
          }

          // Only send incoming messages to CRM
          if (messageData.direction === 'incoming') {
            ipcRenderer.send('incoming-message', messageData);
          }
        }
      } catch (error) {
        console.error('Error processing message:', error);
      }
    }
  }

  extractDatePills() {
    // Extract all date separators in the conversation
    const datePills = [];
    const seen = new Set(); // Avoid duplicates

    // Strategy 1: Look for divs with tabindex="-1" that contain date text
    // These are the date divider elements between message groups
    const dateContainers = document.querySelectorAll('div[tabindex="-1"]');
    dateContainers.forEach((container) => {
      // Check if this container only has short text (likely a date pill)
      const containerText = container.textContent?.trim();
      if (!containerText || containerText.length > 50) return; // Skip if too long or empty

      const spans = container.querySelectorAll('span[dir="auto"]');
      spans.forEach((span) => {
        const text = span.textContent?.trim();
        // Check if it looks like a date (short text, common date words)
        if (text && text.length < 30 &&
            (text.match(/day|today|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}\/\d{1,2}\/\d{2,4}/i))) {
          // Avoid duplicate entries
          if (!seen.has(text)) {
            seen.add(text);
            datePills.push({
              element: container,
              dateText: text,
              position: this.getElementPosition(container)
            });
          }
        }
      });
    });

    // Strategy 2: Look for common class patterns in date dividers
    if (datePills.length === 0) {
      const possibleDates = document.querySelectorAll('span[dir="auto"]');
      possibleDates.forEach((span) => {
        const text = span.textContent?.trim();
        const parent = span.parentElement;

        // Check if parent is a small container (date pills are usually compact)
        if (text && text.length < 30 && parent &&
            (text.match(/^(monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|yesterday|\d{1,2}\/\d{1,2}\/\d{2,4})$/i))) {
          if (!seen.has(text)) {
            seen.add(text);
            datePills.push({
              element: parent.closest('div') || parent,
              dateText: text,
              position: this.getElementPosition(span)
            });
          }
        }
      });
    }

    // Strategy 3: Original selectors as fallback
    if (datePills.length === 0) {
      const dateElements = document.querySelectorAll('[data-testid="date-divider"]');
      dateElements.forEach((elem) => {
        const dateText = elem.textContent || elem.getAttribute('data-pre-plain-text');
        if (dateText && !seen.has(dateText)) {
          seen.add(dateText);
          datePills.push({
            element: elem,
            dateText,
            position: this.getElementPosition(elem)
          });
        }
      });
    }

    if (this.verboseLogging) {
      console.log(`Found ${datePills.length} date pills:`, datePills.map(d => d.dateText));
    }
    return datePills;
  }

  getElementPosition(element) {
    // Get vertical position of element in the page
    return element.getBoundingClientRect().top + window.scrollY;
  }

  findDateForMessage(messageElement, datePills) {
    // Find the most recent date pill before this message
    const msgPosition = this.getElementPosition(messageElement);

    let closestDate = null;
    let closestDistance = Infinity;

    datePills.forEach((pill) => {
      if (pill.position <= msgPosition) {
        const distance = msgPosition - pill.position;
        if (distance < closestDistance) {
          closestDistance = distance;
          closestDate = pill.dateText;
        }
      }
    });

    return closestDate;
  }

  async extractCompleteMessageData(messageElement, datePills = []) {
    try {
      // Determine message direction
      const isOutgoing = messageElement.classList.contains('message-out') ||
                        messageElement.closest('.message-out') !== null;
      const direction = isOutgoing ? 'outgoing' : 'incoming';

      // Extract message ID (use data-id or generate from content)
      const msgId = messageElement.getAttribute('data-id') ||
                   messageElement.querySelector('[data-id]')?.getAttribute('data-id') ||
                   this.generateMessageId(messageElement);

      // Find the date context for this message from date pills
      const messageDate = this.findDateForMessage(messageElement, datePills);

      // Extract timestamp - try multiple strategies
      let timestamp = Date.now();
      let humanTime = new Date(timestamp).toLocaleString();
      let timeOnly = null;
      let timeFound = false;

      // Strategy 1: Look for time span by class
      let timeElement = messageElement.querySelector('span[class*="time"]');

      if (timeElement) {
        const timeText = timeElement.textContent || '';
        if (timeText && timeText.match(/\d{1,2}:\d{2}/)) {
          timeOnly = timeText;
          if (messageDate) {
            humanTime = `${timeText}, ${messageDate}`;
            timestamp = this.parseWhatsAppTime(humanTime);
          } else {
            timestamp = this.parseWhatsAppTime(timeText);
            humanTime = timeText;
          }
          timeFound = true;
        }
      }

      // Strategy 2: Look for data-pre-plain-text attribute
      if (!timeFound) {
        const copyableText = messageElement.querySelector('.copyable-text[data-pre-plain-text]');
        if (copyableText) {
          const prePlainText = copyableText.getAttribute('data-pre-plain-text');
          if (prePlainText) {
            // Format: "[7:37 PM, 10/17/2024] Name: "
            const timeMatch = prePlainText.match(/\[([^\]]+)\]/);
            if (timeMatch) {
              humanTime = timeMatch[1];
              timestamp = this.parseWhatsAppTime(humanTime);
              timeFound = true;
            }
          }
        }
      }

      // Strategy 3: Look in message footer/metadata
      if (!timeFound) {
        const metaElement = messageElement.querySelector('[data-testid="msg-meta"]');
        if (metaElement) {
          // Look for any span with time pattern inside meta
          const spans = metaElement.querySelectorAll('span');
          for (const span of spans) {
            const text = span.textContent || '';
            if (text.match(/\d{1,2}:\d{2}/)) {
              timeOnly = text;
              if (messageDate) {
                humanTime = `${text}, ${messageDate}`;
                timestamp = this.parseWhatsAppTime(humanTime);
              } else {
                timestamp = this.parseWhatsAppTime(text);
                humanTime = text;
              }
              timeFound = true;
              break;
            }
          }
        }
      }

      // Strategy 4: Search all spans in message for time pattern
      if (!timeFound) {
        const allSpans = messageElement.querySelectorAll('span');
        for (const span of allSpans) {
          const text = span.textContent || '';
          // Match time pattern like "12:04 AM" or "12:17 AM"
          if (text.match(/^\d{1,2}:\d{2}\s*(AM|PM)?$/i)) {
            timeOnly = text;
            if (messageDate) {
              humanTime = `${text}, ${messageDate}`;
              timestamp = this.parseWhatsAppTime(humanTime);
            } else {
              timestamp = this.parseWhatsAppTime(text);
              humanTime = text;
            }
            timeFound = true;
            break;
          }
        }
      }

      // Extract text content
      const textElement = messageElement.querySelector('.selectable-text');
      const text = textElement?.textContent?.trim() || null;

      // Extract images
      const images = this.extractImages(messageElement);

      // Extract audio
      const audioData = await this.extractAudio(messageElement);

      // Extract documents
      const documents = this.extractDocuments(messageElement);

      // Extract other media types
      const hasVideo = messageElement.querySelector('video') !== null;
      const hasDocument = documents.length > 0;

      return {
        id: msgId,
        phoneNumber: this.currentContact?.phoneNumber,
        direction,
        text,
        timestamp,
        humanTime,
        sender: direction === 'incoming' ? this.currentContact?.name : 'You',
        hasMedia: images.length > 0 || audioData !== null || hasVideo || hasDocument,
        images,
        audio: audioData,
        hasAudio: audioData !== null,
        documents,
        documentCount: documents.length,
        hasVideo,
        hasDocument
      };
    } catch (error) {
      console.error('Error extracting message data:', error);
      return null;
    }
  }

  generateMessageId(messageElement) {
    // Generate a unique ID based on message content and position
    const text = messageElement.querySelector('.selectable-text')?.textContent || '';

    // Find actual position in the conversation
    const allMessagesInChat = document.querySelectorAll('.message-in, .message-out');
    const position = Array.from(allMessagesInChat).indexOf(messageElement);

    // Use text content + timestamp as unique identifier
    const hash = text.substring(0, 30).replace(/\s/g, '-');
    return `msg-${this.currentContact?.phoneNumber}-${position}-${hash}-${Date.now()}`;
  }

  parseWhatsAppTime(timeText) {
    if (!timeText) return Date.now();

    const now = new Date();

    // Handle full timestamp format: "7:37 PM, 10/17/2024"
    const fullTimeMatch = timeText.match(/(\d{1,2}):(\d{2})\s*(AM|PM),\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/i);
    if (fullTimeMatch) {
      const [_, hours, minutes, period, month, day, year] = fullTimeMatch;
      let hour = parseInt(hours);

      if (period.toUpperCase() === 'PM' && hour !== 12) {
        hour += 12;
      } else if (period.toUpperCase() === 'AM' && hour === 12) {
        hour = 0;
      }

      const date = new Date(parseInt(year), parseInt(month) - 1, parseInt(day), hour, parseInt(minutes), 0, 0);
      return date.getTime();
    }

    // Handle "Yesterday"
    if (timeText.toLowerCase().includes('yesterday')) {
      const yesterday = new Date(now);
      yesterday.setDate(yesterday.getDate() - 1);
      return yesterday.getTime();
    }

    // Handle time format like "7:37 PM" or "12:33 AM"
    const timeMatch = timeText.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
    if (timeMatch) {
      const [_, hours, minutes, period] = timeMatch;
      const date = new Date(now);
      let hour = parseInt(hours);

      if (period.toUpperCase() === 'PM' && hour !== 12) {
        hour += 12;
      } else if (period.toUpperCase() === 'AM' && hour === 12) {
        hour = 0;
      }

      date.setHours(hour, parseInt(minutes), 0, 0);

      // If the time is in the future, it's from yesterday
      if (date > now) {
        date.setDate(date.getDate() - 1);
      }

      return date.getTime();
    }

    // If we can't parse it, return current time
    return Date.now();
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

  // ============================================================================
  // MEDIA EXTRACTION METHODS
  // ============================================================================

  extractImages(messageElement) {
    const images = [];
    const imgElements = messageElement.querySelectorAll('img[src]');

    imgElements.forEach((img, index) => {
      // Skip emoji images and small icons (like profile pictures)
      if (img.classList.contains('emoji') ||
          img.classList.contains('icon') ||
          img.width < 100 ||
          img.height < 100) {
        return;
      }

      try {
        // Create a canvas to convert image to base64
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');

        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;

        ctx.drawImage(img, 0, 0);

        // Get base64 data
        const base64 = canvas.toDataURL('image/jpeg', 0.8);

        images.push({
          index,
          base64,
          width: canvas.width,
          height: canvas.height,
          originalSrc: img.src
        });
      } catch (error) {
        // If canvas conversion fails (CORS), just store the URL
        images.push({
          index,
          base64: null,
          error: 'Could not convert to base64 (CORS)',
          originalSrc: img.src,
          width: img.width,
          height: img.height
        });
      }
    });

    return images;
  }

  async extractAudio(messageElement) {
    // Check for audio elements - look for multiple indicators
    const audioPlayButton = messageElement.querySelector('[data-testid="audio-play"]') ||
                           messageElement.querySelector('[data-icon="audio-play"]') ||
                           messageElement.querySelector('[data-icon="audio-download"]') ||
                           messageElement.querySelector('button[aria-label*="Play"]');

    const pauseButton = messageElement.querySelector('[data-testid="audio-pause"]') ||
                       messageElement.querySelector('[data-icon="audio-pause"]');

    const audioContainer = messageElement.querySelector('[data-testid="audio-msg-container"]') ||
                          messageElement.querySelector('div[role="button"][aria-label*="audio"]');

    // If no audio indicators found, return null
    if (!audioPlayButton && !pauseButton && !audioContainer) {
      return null;
    }

    // Extract audio metadata (duration)
    const durationElement = messageElement.querySelector('[data-testid="audio-duration"]') ||
                           messageElement.querySelector('span[class*="duration"]') ||
                           messageElement.querySelector('span[aria-label*="duration"]');
    const duration = durationElement?.textContent || null;

    // Audio exists but cannot be extracted (WhatsApp uses encrypted media)
    return {
      duration,
      src: null,
      type: 'audio/ogg',
      base64: null,
      downloaded: false,
      note: 'Audio extraction not currently supported'
    };
  }

  extractDocuments(messageElement) {
    const documents = [];

    // Strategy 1: Look for document-specific test IDs
    const documentByTestId = messageElement.querySelectorAll('[data-testid="msg-document"]');

    // Strategy 2: Look for document icons (multiple variations)
    const documentIcons = messageElement.querySelectorAll('[data-testid="document-icon"], [data-icon="document"], [data-testid="msg-doc-icon"]');

    // Strategy 3: Look for PDF icons or any file type icons
    const pdfIcons = messageElement.querySelectorAll('svg[data-icon*="pdf"], svg[aria-label*="PDF"]');

    // Strategy 4: Look for elements with "page" or "kB/MB" text (common in document metadata)
    const possibleDocElements = [];
    const spans = messageElement.querySelectorAll('span');
    spans.forEach(span => {
      const text = span.textContent || '';
      // If it mentions pages and file size, it's likely a document
      if (text.match(/\d+\s*page/) || text.match(/\d+\s*kB/) || text.match(/\d+\s*MB/)) {
        possibleDocElements.push(span);
      }
    });

    // Combine all strategies - find unique parent containers
    const allIndicators = [...documentByTestId, ...documentIcons, ...pdfIcons, ...possibleDocElements];
    const containers = new Set();

    allIndicators.forEach(el => {
      // Try to find the parent container (usually a div or button)
      let container = el.closest('div[role="button"]') ||
                     el.closest('div[tabindex]') ||
                     el.closest('a') ||
                     el.parentElement;

      // Keep traversing up if we're still in a very small element
      while (container && container.textContent.length < 10 && container.parentElement) {
        container = container.parentElement;
      }

      if (container && container !== messageElement) {
        containers.add(container);
      }
    });

    if (this.verboseLogging) {
      console.log(`Found ${containers.size} potential document containers in message`);
    }

    containers.forEach((container, index) => {
      try {
        const containerText = container.textContent || '';
        if (this.verboseLogging) {
          console.log(`Analyzing document container ${index}:`, containerText.substring(0, 100));
        }

        // Extract filename - try multiple strategies
        let filename = null;

        // Strategy 1: Look for title attribute on any child element
        const titleElements = container.querySelectorAll('[title]');
        for (const el of titleElements) {
          if (el.title && !el.title.includes('Download') && el.title.match(/\.\w{2,4}$/)) {
            filename = el.title;
            if (this.verboseLogging) {
              console.log(`Found filename via title attribute: ${filename}`);
            }
            break;
          }
        }

        // Strategy 2: Look for aria-label with filename pattern
        if (!filename) {
          const ariaElements = container.querySelectorAll('[aria-label]');
          for (const el of ariaElements) {
            const ariaLabel = el.getAttribute('aria-label');
            // Match patterns like "document.pdf" or "file.docx"
            const match = ariaLabel.match(/([^\s,]+\.\w{2,5})/);
            if (match) {
              filename = match[1];
              if (this.verboseLogging) {
                console.log(`Found filename via aria-label: ${filename}`);
              }
              break;
            }
          }
        }

        // Strategy 3: Look through all text content for filename pattern
        if (!filename) {
          const allSpans = container.querySelectorAll('span');
          for (const span of allSpans) {
            const text = span.textContent || '';
            // Match filenames (word characters, numbers, underscores, dots, then extension)
            if (text.match(/^[\w\d_-]+\.\w{2,5}$/)) {
              filename = text;
              if (this.verboseLogging) {
                console.log(`Found filename via span text: ${filename}`);
              }
              break;
            }
          }
        }

        // Strategy 4: Parse from container text directly
        if (!filename) {
          const lines = containerText.split('\n');
          for (const line of lines) {
            if (line.match(/\.\w{2,5}$/) && line.length < 100) {
              filename = line.trim();
              if (this.verboseLogging) {
                console.log(`Found filename via container text: ${filename}`);
              }
              break;
            }
          }
        }

        // Extract file metadata
        let fileSize = null;
        let pageCount = null;
        let fileType = null;

        // Look for size indicators (like "140 kB", "1.2 MB")
        const sizeMatch = containerText.match(/(\d+(?:\.\d+)?)\s*(kB|MB|GB)/i);
        if (sizeMatch) {
          fileSize = sizeMatch[0];
        }

        // Look for page count (like "1 page", "3 pages")
        const pageMatch = containerText.match(/(\d+)\s*pages?/i);
        if (pageMatch) {
          pageCount = parseInt(pageMatch[1]);
        }

        // Look for file type indicator (PDF, DOCX, etc.)
        const typeMatch = containerText.match(/\b(PDF|DOCX?|XLSX?|PPTX?|TXT|ZIP|RAR)\b/i);
        if (typeMatch) {
          fileType = typeMatch[1].toUpperCase();
        }

        // Extract file type from extension if we have filename
        if (filename && !fileType) {
          const extMatch = filename.match(/\.(\w+)$/);
          if (extMatch) {
            fileType = extMatch[1].toUpperCase();
          }
        }

        // Only add if we found at least a filename OR significant metadata
        if (filename || (fileSize && fileType)) {
          // Try to find download link/button
          let downloadUrl = null;
          let downloadButton = null;

          // Look for download button
          downloadButton = container.querySelector('[data-testid="download-btn"]') ||
                          container.querySelector('[aria-label*="Download"]') ||
                          container.querySelector('a[href*="blob:"]') ||
                          container.querySelector('[data-icon="download"]')?.closest('button');

          // Look for any href that might be a blob or download URL
          const links = container.querySelectorAll('a[href]');
          for (const link of links) {
            const href = link.getAttribute('href');
            if (href && (href.startsWith('blob:') || href.includes('download'))) {
              downloadUrl = href;
              break;
            }
          }

          const doc = {
            index,
            filename: filename || `Unknown.${fileType?.toLowerCase() || 'file'}`,
            fileSize,
            pageCount,
            fileType,
            downloadable: !!downloadButton || !!downloadUrl,
            downloadUrl,
            hasDownloadButton: !!downloadButton,
            containerElement: container, // Store reference for potential download triggering
            note: downloadUrl ? 'Document extractable via blob URL' :
                  downloadButton ? 'Document can be downloaded via button click' :
                  'Document metadata only - file extraction requires download trigger'
          };

          if (this.verboseLogging) {
            console.log(`Extracted document:`, doc);
          }
          documents.push(doc);
        } else if (this.verboseLogging) {
          console.log(`Skipping container - insufficient data. Found: filename=${filename}, fileSize=${fileSize}, fileType=${fileType}`);
        }
      } catch (error) {
        console.error('Error extracting document:', error);
      }
    });

    if (this.verboseLogging) {
      console.log(`Total documents extracted: ${documents.length}`);
    }
    return documents;
  }

  async attemptDocumentDownload(documentData) {
    // Experimental: Try to download the actual document file
    try {
      // Strategy 1: If we have a blob URL, try to fetch it
      if (documentData.downloadUrl && documentData.downloadUrl.startsWith('blob:')) {
        console.log('Attempting to fetch blob URL:', documentData.downloadUrl);
        const response = await fetch(documentData.downloadUrl);
        const blob = await response.blob();
        const arrayBuffer = await blob.arrayBuffer();
        const base64 = this.arrayBufferToBase64(arrayBuffer);

        return {
          success: true,
          filename: documentData.filename,
          base64,
          size: blob.size,
          type: blob.type,
          method: 'blob-fetch'
        };
      }

      // Strategy 2: If we have a download button, simulate click and try to intercept
      if (documentData.hasDownloadButton && documentData.containerElement) {
        console.log('Attempting to trigger download button...');
        const downloadBtn = documentData.containerElement.querySelector('[data-testid="download-btn"]') ||
                           documentData.containerElement.querySelector('[aria-label*="Download"]');

        if (downloadBtn) {
          // This will trigger a download - we'd need to intercept it at the browser level
          // For now, just report that it's possible
          return {
            success: false,
            message: 'Download button found but file interception not implemented',
            canTrigger: true,
            filename: documentData.filename
          };
        }
      }

      return {
        success: false,
        message: 'No download method available',
        filename: documentData.filename
      };

    } catch (error) {
      console.error('Error attempting document download:', error);
      return {
        success: false,
        error: error.message,
        filename: documentData.filename
      };
    }
  }

  arrayBufferToBase64(buffer) {
    let binary = '';
    const bytes = new Uint8Array(buffer);
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  triggerDocumentDownload(documentData) {
    // Programmatically trigger download by clicking the download button
    if (!documentData.containerElement) {
      console.error('No container element available for download');
      return false;
    }

    try {
      // Find the download button
      const downloadBtn = documentData.containerElement.querySelector('[title*="Download"]') ||
                         documentData.containerElement.querySelector('[aria-label*="Download"]') ||
                         documentData.containerElement.querySelector('button[data-testid*="download"]');

      if (downloadBtn) {
        console.log(`Triggering download for: ${documentData.filename}`);
        downloadBtn.click();
        return true;
      } else {
        // Try clicking the container itself
        console.log(`No explicit download button found, trying container click for: ${documentData.filename}`);
        documentData.containerElement.click();
        return true;
      }
    } catch (error) {
      console.error('Error triggering download:', error);
      return false;
    }
  }

  // Download all documents in current conversation
  async downloadAllDocuments() {
    const allMessages = document.querySelectorAll('[data-testid="msg-container"]');
    const downloadedDocs = [];

    for (const msgElement of allMessages) {
      const documents = this.extractDocuments(msgElement);

      for (const doc of documents) {
        if (this.triggerDocumentDownload(doc)) {
          downloadedDocs.push(doc.filename);
          // Wait a bit between downloads to avoid overwhelming the system
          await this.sleep(2000);
        }
      }
    }

    console.log(`Triggered downloads for ${downloadedDocs.length} documents:`, downloadedDocs);
    return downloadedDocs;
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

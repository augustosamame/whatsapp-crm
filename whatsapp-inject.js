// This file is injected into the WhatsApp Web context
// It has access to the WhatsApp DOM and can interact with it

const { ipcRenderer } = require('electron');

class WhatsAppCRMIntegration {
  constructor() {
    this.currentContact = null;
    this.processedMessages = new Set(); // Track processed message IDs to avoid duplicates
    this.audioBlobCache = new Map(); // Cache blob URLs we've seen

    this.init();
  }

  async init() {
    // Intercept blob URL creation
    this.interceptBlobCreation();

    // Wait for WhatsApp to load
    await this.waitForWhatsAppLoad();

    // Setup monitoring
    this.monitorActiveChat();
    this.monitorMessages(); // New improved message monitoring
    this.setupMessageSender();

    console.log('WhatsApp CRM Integration initialized');
  }

  interceptBlobCreation() {
    const self = this;

    // 1. Intercept URL.createObjectURL
    const originalCreateObjectURL = URL.createObjectURL;
    URL.createObjectURL = function(blob) {
      const blobUrl = originalCreateObjectURL.call(URL, blob);
      console.log('🎵 createObjectURL called:', blob?.type, blob?.size, 'bytes');

      // Check if this is an audio blob
      if (blob && blob.type && blob.type.startsWith('audio/')) {
        console.log('🎵 BLOB URL CREATED:', {
          url: blobUrl,
          type: blob.type,
          size: blob.size
        });

        // Cache this blob for later extraction
        self.audioBlobCache.set(blobUrl, {
          blob: blob,
          type: blob.type,
          size: blob.size,
          timestamp: Date.now()
        });

        // Auto-extract if blob is audio
        self.extractBlobToBase64(blobUrl, blob).catch(err => {
          console.error('🎵 Failed to auto-extract blob:', err);
        });
      }

      return blobUrl;
    };

    // 2. Intercept fetch to catch audio downloads
    const originalFetch = window.fetch;
    window.fetch = async function(...args) {
      const response = await originalFetch.apply(this, args);

      // Clone the response so we can read it
      const clonedResponse = response.clone();
      const contentType = clonedResponse.headers.get('content-type');

      if (contentType && contentType.startsWith('audio/')) {
        console.log('🎵 FETCH AUDIO:', {
          url: args[0],
          contentType: contentType,
          size: clonedResponse.headers.get('content-length')
        });

        // Extract the blob
        try {
          const blob = await clonedResponse.blob();
          const base64 = await self.blobToBase64(blob);

          console.log('🎵 AUDIO EXTRACTED (from fetch):', {
            url: args[0],
            type: contentType,
            size: blob.size,
            base64Length: base64.length,
            base64Preview: base64.substring(0, 100) + '...',
            base64Full: base64
          });
        } catch (error) {
          console.error('🎵 Failed to extract fetched audio:', error);
        }
      }

      return response;
    };

    // 3. Intercept XMLHttpRequest
    const originalXHROpen = XMLHttpRequest.prototype.open;
    const originalXHRSend = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function(method, url, ...rest) {
      this._url = url;
      return originalXHROpen.call(this, method, url, ...rest);
    };

    XMLHttpRequest.prototype.send = function(...args) {
      this.addEventListener('load', function() {
        const contentType = this.getResponseHeader('content-type');
        if (contentType && contentType.startsWith('audio/')) {
          console.log('🎵 XHR AUDIO:', {
            url: this._url,
            contentType: contentType,
            size: this.response?.size || this.responseText?.length
          });

          if (this.response instanceof Blob) {
            self.blobToBase64(this.response).then(base64 => {
              console.log('🎵 AUDIO EXTRACTED (from XHR):', {
                url: this._url,
                type: contentType,
                size: this.response.size,
                base64Length: base64.length,
                base64Preview: base64.substring(0, 100) + '...',
                base64Full: base64
              });
            }).catch(err => console.error('🎵 XHR extraction error:', err));
          }
        }
      });
      return originalXHRSend.apply(this, args);
    };

    console.log('🎵 Blob, fetch, and XHR interception enabled');
  }

  async blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  async extractBlobToBase64(blobUrl, blob) {
    try {
      console.log('🎵 Converting blob to base64...', blobUrl);

      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });

      console.log('🎵 AUDIO EXTRACTED (from intercepted blob):', {
        blobUrl: blobUrl,
        type: blob.type,
        size: blob.size,
        base64Length: base64.length,
        base64Preview: base64.substring(0, 100) + '...',
        base64Full: base64
      });

      return base64;
    } catch (error) {
      console.error('🎵 Blob extraction error:', error);
      return null;
    }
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

  async processNewMessages() {
    if (!this.currentContact) return;

    // Try multiple selectors to find message elements
    let allMessages = document.querySelectorAll('[data-testid="msg-container"]');

    // Fallback to class-based selectors if data-testid doesn't work
    if (allMessages.length === 0) {
      allMessages = document.querySelectorAll('.message-in, .message-out');
    }

    console.log(`Found ${allMessages.length} message elements to process`);

    // Extract date context from date pills
    const datePills = this.extractDatePills();

    for (let index = 0; index < allMessages.length; index++) {
      const msgElement = allMessages[index];
      try {
        const messageData = await this.extractCompleteMessageData(msgElement, datePills);

        if (messageData && !this.processedMessages.has(messageData.id)) {
          this.processedMessages.add(messageData.id);

          // Log all messages for debugging
          const logData = {
            direction: messageData.direction,
            text: messageData.text?.substring(0, 50),
            humanTime: messageData.humanTime,
            hasMedia: messageData.hasMedia,
            imageCount: messageData.images.length,
            hasAudio: messageData.hasAudio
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

          console.log(`Message ${index + 1}/${allMessages.length}:`, JSON.stringify(logData, null, 2));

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
    const dateElements = document.querySelectorAll('[data-testid="date-divider"]') ||
                        document.querySelectorAll('.copyable-text[data-testid*="date"]');

    dateElements.forEach((elem) => {
      const dateText = elem.textContent || elem.getAttribute('data-pre-plain-text');
      if (dateText) {
        datePills.push({
          element: elem,
          dateText,
          position: this.getElementPosition(elem)
        });
      }
    });

    console.log(`Found ${datePills.length} date pills:`, datePills.map(d => d.dateText));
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

      // Strategy 1: Look for time span by class
      let timeElement = messageElement.querySelector('span[class*="time"]') ||
                       messageElement.querySelector('.copyable-text[data-pre-plain-text]');

      // Strategy 2: Look for data attributes
      if (!timeElement) {
        const copyableText = messageElement.querySelector('.copyable-text');
        if (copyableText) {
          const prePlainText = copyableText.getAttribute('data-pre-plain-text');
          if (prePlainText) {
            // Format: "[7:37 PM, 10/17/2024] Name: "
            const timeMatch = prePlainText.match(/\[([^\]]+)\]/);
            if (timeMatch) {
              humanTime = timeMatch[1];
              timestamp = this.parseWhatsAppTime(humanTime);
            }
          }
        }
      }

      // Strategy 3: Look in message metadata
      if (!timeElement) {
        timeElement = messageElement.querySelector('[data-testid="msg-meta"]') ||
                     messageElement.querySelector('span[aria-label]');
      }

      if (timeElement && !humanTime.includes('/')) {
        const timeText = timeElement.textContent || timeElement.getAttribute('aria-label') || '';
        if (timeText) {
          timeOnly = timeText;
          // Combine date pill with time if available
          if (messageDate) {
            humanTime = `${timeText}, ${messageDate}`;
            timestamp = this.parseWhatsAppTime(humanTime);
          } else {
            timestamp = this.parseWhatsAppTime(timeText);
            humanTime = timeText;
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

      // Extract other media types
      const hasVideo = messageElement.querySelector('video') !== null;
      const hasDocument = messageElement.querySelector('[data-testid="document-icon"]') !== null ||
                         messageElement.querySelector('[data-icon="document"]') !== null;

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
        hasVideo,
        hasDocument
      };
    } catch (error) {
      console.error('Error extracting message data:', error);
      return null;
    }
  }

  async extractAudio(messageElement) {
    // Check for audio elements - look for multiple indicators
    const audioElement = messageElement.querySelector('audio');
    const audioPlayButton = messageElement.querySelector('[data-testid="audio-play"]') ||
                           messageElement.querySelector('[data-icon="audio-play"]') ||
                           messageElement.querySelector('[data-icon="audio-download"]') ||
                           messageElement.querySelector('button[aria-label*="Play"]');

    const pauseButton = messageElement.querySelector('[data-testid="audio-pause"]') ||
                       messageElement.querySelector('[data-icon="audio-pause"]');

    const audioContainer = messageElement.querySelector('[data-testid="audio-msg-container"]') ||
                          messageElement.querySelector('div[role="button"][aria-label*="audio"]');

    // If no audio indicators found, return null
    if (!audioElement && !audioPlayButton && !pauseButton && !audioContainer) {
      return null;
    }

    console.log('🎵 Audio detection:', {
      hasAudioElement: !!audioElement,
      hasPlayButton: !!audioPlayButton,
      hasPauseButton: !!pauseButton,
      hasContainer: !!audioContainer,
      audioSrc: audioElement?.src || 'none'
    });

    // DEBUG: Dump the entire audio message HTML structure
    const audioParent = audioPlayButton?.closest('div[class*="message"]') ||
                       pauseButton?.closest('div[class*="message"]') ||
                       audioContainer?.closest('div[class*="message"]') ||
                       messageElement;

    if (audioParent) {
      console.log('🎵 AUDIO MESSAGE HTML STRUCTURE:', audioParent.innerHTML.substring(0, 1000));
    }

    // Look for all audio/video elements in the entire document (not just message)
    const allAudioElements = document.querySelectorAll('audio');
    console.log('🎵 Total audio elements in page:', allAudioElements.length);
    allAudioElements.forEach((audio, idx) => {
      console.log(`🎵 Audio element ${idx}:`, {
        src: audio.src || 'EMPTY',
        currentSrc: audio.currentSrc || 'EMPTY',
        duration: audio.duration,
        paused: audio.paused,
        readyState: audio.readyState
      });
    });

    // Extract audio metadata
    const durationElement = messageElement.querySelector('[data-testid="audio-duration"]') ||
                           messageElement.querySelector('span[class*="duration"]') ||
                           messageElement.querySelector('span[aria-label*="duration"]');
    const duration = durationElement?.textContent || null;

    // Try to get audio source
    let audioSrc = null;

    if (audioElement) {
      // Check src attribute
      audioSrc = audioElement.src;

      // Also check source child element
      if (!audioSrc) {
        const sourceElement = audioElement.querySelector('source');
        audioSrc = sourceElement?.src;
      }

      console.log('🎵 Audio element found, src:', audioSrc || 'EMPTY');

      if (audioSrc && audioSrc !== '' && !audioSrc.includes('blob:null')) {
        // We have a valid audio source! Try to convert to base64
        try {
          console.log('🎵 Fetching audio blob from:', audioSrc.substring(0, 100));

          // Fetch the blob URL
          const response = await fetch(audioSrc);
          const blob = await response.blob();

          console.log('🎵 Blob fetched:', blob.type, blob.size, 'bytes');

          // Convert blob to base64
          const base64 = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });

          const audioData = {
            duration,
            type: blob.type || 'audio/ogg',
            size: blob.size,
            base64: base64,
            downloaded: true
          };

          // Log audio extraction separately for verification
          console.log('🎵 AUDIO EXTRACTED:', {
            duration: audioData.duration,
            type: audioData.type,
            size: audioData.size,
            base64Length: audioData.base64.length,
            base64Preview: audioData.base64.substring(0, 100) + '...',
            base64Full: audioData.base64
          });

          return audioData;
        } catch (error) {
          // Fetch failed (CORS or other error)
          console.error('🎵 Audio fetch error:', error);
          return {
            duration,
            src: audioSrc,
            type: 'audio/ogg',
            base64: null,
            downloaded: true,
            error: `Could not extract audio: ${error.message}`
          };
        }
      }
    }

    // Audio exists but not yet downloaded/played
    return {
      duration,
      src: audioSrc || null,
      type: 'audio/ogg',
      base64: null,
      downloaded: false,
      note: 'Audio not downloaded yet - click play/download button first'
    };
  }

  extractImages(messageElement) {
    const images = [];

    // Find all image elements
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
}

// Initialize when ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    new WhatsAppCRMIntegration();
  });
} else {
  new WhatsAppCRMIntegration();
}

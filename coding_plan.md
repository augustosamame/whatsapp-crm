# WhatsApp CRM Electron - Coding Implementation Plan

## Overview
This plan outlines the step-by-step implementation of a WhatsApp CRM Electron application that wraps WhatsApp Web with integrated CRM functionality, message automation, and backend API integration.

## Phase 1: Project Setup & Configuration

### 1.1 Initialize Project Structure
- [ ] Create project directory structure
- [ ] Initialize npm project with `npm init -y`
- [ ] Install production dependencies:
  - electron
  - express
  - body-parser
  - sqlite3
  - node-cron
  - electron-store
- [ ] Install development dependencies:
  - electron-builder
- [ ] Create directory structure:
  - `assets/` (for icons and logos)
  - `build/` (for platform-specific icons)

### 1.2 Configure package.json
- [ ] Set main entry point to `main.js`
- [ ] Add npm scripts:
  - `start`: Run Electron in development mode
  - `build`: Build for current platform
  - `build:win`: Build Windows installer (NSIS)
  - `build:mac`: Build macOS DMG
  - `build:linux`: Build Linux AppImage
- [ ] Configure electron-builder settings:
  - App ID: `com.yourcompany.whatsapp-crm`
  - Product name: `WhatsApp CRM`
  - Output directory: `dist`
  - Platform-specific icon paths

## Phase 2: Core Infrastructure

### 2.1 Database Layer (database.js)
- [ ] Create Database class with SQLite3 integration
- [ ] Implement constructor to set database path in userData directory
- [ ] Create `initialize()` method with promise-based connection
- [ ] Define database schema in `createTables()`:
  - **messages** table: id, phone_number, message_text, direction, timestamp, created_at
  - **crm_data** table: id, phone_number (unique), contact_name, company, email, notes, tags (JSON), last_contact, updated_at
  - **scheduled_messages** table: id, phone_number, message, scheduled_time, sent (boolean), sent_at, created_at
  - **message_queue** table: id, phone_number, message, priority, status, attempts, error, created_at, sent_at
- [ ] Create indexes for performance:
  - messages: phone_number, timestamp
  - scheduled_messages: scheduled_time + sent
  - message_queue: status
- [ ] Implement helper methods:
  - `run(query, params)`: Execute write operations
  - `get(query, params)`: Fetch single row
  - `all(query, params)`: Fetch multiple rows
- [ ] Implement business logic methods:
  - `saveMessage(message)`: Store incoming/outgoing messages
  - `getConversationHistory(phoneNumber, limit)`: Retrieve message history
  - `saveCRMData(data)`: Upsert CRM information
  - `getCRMData(phoneNumber)`: Fetch CRM data with JSON tag parsing
  - `scheduleMessage(phoneNumber, message, scheduledTime)`: Add scheduled message
  - `getDueScheduledMessages()`: Get messages due for sending
  - `markScheduledMessageSent(id)`: Mark message as sent
  - `queueMessage(phoneNumber, message, priority)`: Add to queue
  - `getPendingQueuedMessages(limit)`: Get pending messages by priority
  - `updateQueuedMessageStatus(id, status, error)`: Update queue item
  - `close()`: Close database connection

### 2.2 Message Queue Processor (message-queue.js)
- [ ] Create MessageQueue class accepting mainWindow and database
- [ ] Implement `start()` method:
  - Set up interval to process queue every 5 seconds
  - Store interval reference for cleanup
- [ ] Implement `stop()` method to clear interval
- [ ] Create `processQueue()` method:
  - Check if already processing (prevent concurrent execution)
  - Fetch 1 pending message from database
  - Call `sendMessage()` if message exists
  - Handle errors gracefully
- [ ] Implement `sendMessage(queueItem)`:
  - Call `executeWhatsAppSend()` to send via WhatsApp
  - Update status to 'sent' on success
  - Log message to database
  - On failure: retry up to 3 times, then mark as 'failed'
- [ ] Create `executeWhatsAppSend(phoneNumber, message)`:
  - Generate unique requestId
  - Send IPC message to renderer: 'send-message-command'
  - Set 30-second timeout
  - Listen for response via IPC: `send-message-response-${requestId}`
  - Resolve/reject promise based on response
- [ ] Implement `addMessage()` helper to queue messages

### 2.3 HTTP API Server (api-server.js)
- [ ] Create APIServer class with Express app
- [ ] Accept messageQueue, database, and mainWindow in constructor
- [ ] Set up Express middleware (body-parser for JSON)
- [ ] Implement `setupRoutes()` with endpoints:
  - **GET /health**: Health check endpoint
  - **POST /api/send-message**: Send immediate message (bypass queue)
    - Validate phoneNumber and message required
    - Call messageQueue.executeWhatsAppSend()
    - Return success/error response
  - **POST /api/queue-message**: Add message to queue
    - Validate phoneNumber and message required
    - Accept optional priority (urgent/high/normal/low)
    - Call messageQueue.addMessage()
  - **POST /api/schedule-message**: Schedule future message
    - Validate phoneNumber, message, scheduledTime required
    - Call db.scheduleMessage()
  - **GET /api/conversation/:phoneNumber**: Get message history
    - Accept optional limit query parameter (default 100)
    - Call db.getConversationHistory()
  - **GET /api/crm/:phoneNumber**: Get CRM data
    - Call db.getCRMData()
  - **POST /api/crm**: Update CRM data
    - Accept full CRM object in body
    - Call db.saveCRMData()
- [ ] Implement `start(port)` method:
  - Default port 3000
  - Return promise that resolves when server is listening
- [ ] Implement `stop()` method to close server

### 2.4 Scheduler Service (scheduler.js)
- [ ] Create Scheduler class with node-cron
- [ ] Accept messageQueue and database in constructor
- [ ] Implement `start()` method:
  - Create cron task: `* * * * *` (every minute)
  - Call processScheduledMessages()
- [ ] Implement `stop()` method to stop cron task
- [ ] Create `processScheduledMessages()`:
  - Fetch due scheduled messages from database
  - For each message:
    - Add to message queue with 'scheduled' priority
    - Mark as sent in scheduled_messages table
  - Handle errors gracefully

## Phase 3: Electron Main Process

### 3.1 Main Process Setup (main.js)
- [ ] Import required Electron modules: app, BrowserWindow, ipcMain, dialog
- [ ] Import custom modules: Database, MessageQueue, APIServer, Scheduler
- [ ] Declare global variables for mainWindow and services
- [ ] Create `createWindow()` function:
  - Set window dimensions: 1600x1000
  - Configure webPreferences:
    - preload: path to preload.js
    - nodeIntegration: false
    - contextIsolation: true
    - webviewTag: true (for WhatsApp webview)
  - Load index.html
  - Open DevTools if NODE_ENV === 'development'
  - Handle 'closed' event
- [ ] Create `initialize()` async function:
  - Initialize and connect database
  - Create and start MessageQueue
  - Create and start APIServer
  - Create and start Scheduler
  - Call setupIPCHandlers()

### 3.2 IPC Communication Handlers (main.js)
- [ ] Implement `setupIPCHandlers()`:
  - **incoming-message** listener:
    - Save message to database with direction='incoming'
    - Forward to backend CRM via fetch() POST request
    - Handle network errors gracefully
  - **contact-changed** listener:
    - Send 'update-crm-panel' to renderer with contact info
    - Fetch CRM data from database
    - Send 'crm-data-loaded' to renderer
  - **save-crm-data** listener:
    - Save CRM data to database
    - Send 'crm-data-saved' confirmation to renderer
  - **get-conversation-history** handler (async):
    - Return conversation history from database

### 3.3 App Lifecycle Management (main.js)
- [ ] Set up app.whenReady():
  - Call initialize()
  - Call createWindow()
  - Handle activate event (macOS)
- [ ] Handle window-all-closed:
  - Stop API server
  - Stop scheduler
  - Close database
  - Quit app (except on macOS)
- [ ] Handle before-quit:
  - Clean up all services

### 3.4 Security Bridge (preload.js)
- [ ] Use contextBridge to expose safe API to renderer
- [ ] Create electronAPI with three methods:
  - **sendMessage(channel, data)**:
    - Whitelist channels: incoming-message, contact-changed, save-crm-data, send-message-command
    - Use ipcRenderer.send()
  - **onMessage(channel, callback)**:
    - Whitelist channels: update-crm-panel, crm-data-loaded, crm-data-saved, send-message-command, message-sent-result
    - Use ipcRenderer.on()
  - **invoke(channel, data)**:
    - Whitelist channels: get-conversation-history
    - Use ipcRenderer.invoke()

## Phase 4: User Interface

### 4.1 Main Window HTML (index.html)
- [ ] Create HTML structure:
  - Head with charset, title, and stylesheet link
  - Body with container div
  - WhatsApp container with webview:
    - id: whatsapp-webview
    - src: https://web.whatsapp.com
    - preload: ./whatsapp-inject.js
    - partition: persist:whatsapp
  - CRM panel with:
    - Header: logo and title
    - Content area: initially empty state message
    - Actions: Save and Refresh buttons
  - Script tag for renderer.js

### 4.2 Styling (styles.css)
- [ ] Reset defaults (margin, padding, box-sizing)
- [ ] Style body with system fonts and full viewport height
- [ ] Create flexbox layout for container (horizontal split)
- [ ] Style WhatsApp container (flex: 1)
- [ ] Style webview (full width/height, no border)
- [ ] Style CRM panel (fixed 400px width, flex column):
  - Header: green (#25d366), centered
  - Content: scrollable, padded
  - Actions: fixed bottom with buttons
- [ ] Style form elements:
  - Contact info cards with shadow
  - Form groups with labels and inputs
  - Tags container with removable chips
  - Quick reply buttons
- [ ] Style buttons (primary green, secondary white)
- [ ] Add status indicator styles (connected/disconnected)

### 4.3 Renderer Process Logic (renderer.js)
- [ ] Initialize state variables:
  - currentContact: null
  - crmData: {}
  - isDirty: false
- [ ] Set up IPC listeners:
  - **update-crm-panel**: Update currentContact and call updateCRMUI()
  - **crm-data-loaded**: Populate form and reset isDirty
  - **crm-data-saved**: Reset isDirty and show notification
- [ ] Implement `updateCRMUI(contact)`:
  - Build HTML for contact info form with all fields
  - Build HTML for quick reply buttons
  - Inject into crm-content div
  - Call attachFormListeners()
- [ ] Implement `populateCRMForm(data)`:
  - Fill in form fields from CRM data
- [ ] Implement `renderTags(tags)`:
  - Generate HTML for tag chips with remove buttons
- [ ] Implement `attachFormListeners()`:
  - Add input listeners to track changes (set isDirty)
  - Add tag input handler (Enter key to add tag)
  - Add quick reply button click handlers
- [ ] Implement tag management:
  - `addTag(tag)`: Add to crmData.tags and re-render
  - `removeTag(tag)`: Remove from array and re-render
- [ ] Implement `updateSaveButton()`:
  - Enable/disable based on isDirty flag
- [ ] Implement `sendQuickReply(message)`:
  - Send IPC message with send-message-command
- [ ] Set up DOMContentLoaded handler:
  - Save button: collect form data and send save-crm-data IPC
  - Refresh button: invoke get-conversation-history
- [ ] Implement `showNotification(message)`:
  - Create temporary notification element
  - Auto-remove after 3 seconds

## Phase 5: WhatsApp Web Integration

### 5.1 Injection Script Core (whatsapp-inject.js)
- [ ] Create WhatsAppCRMIntegration class
- [ ] Initialize state variables:
  - currentContact: null
  - lastMessageCount: 0
- [ ] Implement `init()` async method:
  - Wait for WhatsApp to load
  - Set up monitoring (active chat, incoming messages, message sender)
  - Log initialization success

### 5.2 WhatsApp Loading Detection
- [ ] Implement `waitForWhatsAppLoad()`:
  - Poll for #app element with children
  - Clear interval when found
  - Add 2-second stability delay

### 5.3 Contact Detection & Monitoring
- [ ] Implement `monitorActiveChat()`:
  - Create MutationObserver on document.body
  - Call checkActiveChatChange() on mutations
  - Run initial check
- [ ] Implement `checkActiveChatChange()`:
  - Extract contact info
  - Compare with currentContact
  - Send 'contact-changed' IPC if different
- [ ] Implement `extractContactInfo()`:
  - Try multiple selectors for name element:
    - `header span[title]`
    - `header [data-testid="conversation-info-header-chat-title"]`
  - Extract phone number via extractPhoneNumber()
  - Return object with name, phoneNumber, timestamp
- [ ] Implement `extractPhoneNumber()` with multiple strategies:
  - Strategy 1: Look in header subtitle for phone pattern
  - Strategy 2: Parse from window.location.href
  - Strategy 3: Extract from [data-id] attribute

### 5.4 Message Monitoring
- [ ] Implement `monitorIncomingMessages()`:
  - Set interval every 1 second
  - Query all .message-in elements
  - Compare count with lastMessageCount
  - Extract new messages via extractMessageData()
  - Send 'incoming-message' IPC for each
  - Update lastMessageCount
- [ ] Implement `extractMessageData(messageElement)`:
  - Find .selectable-text element
  - Extract text content
  - Return object with phoneNumber, text, timestamp, sender

### 5.5 Message Sending
- [ ] Implement `setupMessageSender()`:
  - Listen for 'send-message-command' IPC
  - Call sendMessage() method
  - Send response IPC with success/failure
- [ ] Implement `sendMessage(phoneNumber, message)`:
  - Step 1: Navigate if not current conversation
  - Step 2: Wait for chat to be ready
  - Step 3: Type message
  - Step 4: Click send button
- [ ] Implement `openConversation(phoneNumber)`:
  - Clean phone number (remove non-digits)
  - Navigate to https://web.whatsapp.com/send?phone={number}
  - Wait 3 seconds for navigation
- [ ] Implement `waitForChatReady()`:
  - Poll for input box with findInputBox()
  - Max 30 attempts with 500ms interval
  - Reject if timeout
- [ ] Implement `findInputBox()` with multiple selectors:
  - `[contenteditable="true"][data-tab="10"]`
  - `[contenteditable="true"][role="textbox"]`
  - `div[contenteditable="true"]`
- [ ] Implement `typeMessage(text)`:
  - Find and focus input box
  - Clear existing content
  - Set textContent to message
  - Dispatch InputEvent (critical for WhatsApp to recognize input)
  - Wait 300ms
- [ ] Implement `clickSend()` with multiple selectors:
  - `[data-icon="send"]` (closest button)
  - `button[aria-label*="Send"]`
  - `span[data-icon="send"]` (parentElement)
  - Click button
  - Wait 1 second
  - Call verifySent()
- [ ] Implement `verifySent()`:
  - Poll for .message-out:last-child
  - Timeout after 5 seconds
  - Resolve when message appears
- [ ] Implement `sleep(ms)` helper utility

### 5.6 Initialization
- [ ] Set up initialization logic:
  - Check if DOMContentLoaded or already loaded
  - Instantiate WhatsAppCRMIntegration class

### 5.7 Selector Configuration (selector-config.js)
- [ ] Create SELECTOR_CONFIGS object with versions:
  - Current version (v2.3000):
    - messageInput, sendButton, messageIncoming, messageOutgoing
    - messageText, contactName, contactSubtitle
    - chatContainer, mainApp
  - Fallback version with alternative selectors
- [ ] Export configuration for future use
- [ ] Document: Update this file when WhatsApp Web changes

## Phase 6: Assets & Icons

### 6.1 Asset Preparation
- [ ] Create placeholder assets/icon.png (app icon)
- [ ] Create placeholder assets/logo.png (company logo)
- [ ] Create build/icon.ico for Windows (256x256)
- [ ] Create build/icon.icns for macOS (512x512)
- [ ] Create build/icon.png for Linux (512x512)
- [ ] Document: Replace placeholders with actual company branding

## Phase 7: Testing & Validation

### 7.1 Database Testing
- [ ] Test database initialization and table creation
- [ ] Test message CRUD operations
- [ ] Test CRM data upsert with tags (JSON)
- [ ] Test scheduled message operations
- [ ] Test message queue operations with priority ordering
- [ ] Verify database location in userData directory

### 7.2 Message Queue Testing
- [ ] Test queue processing interval (5 seconds)
- [ ] Test priority ordering (urgent > high > normal > low)
- [ ] Test retry logic (3 attempts before failure)
- [ ] Test concurrent processing prevention
- [ ] Test message send timeout (30 seconds)

### 7.3 API Server Testing
- [ ] Test all 7 endpoints with curl or Postman:
  - Health check
  - Send immediate message
  - Queue message with priorities
  - Schedule message
  - Get conversation history
  - Get CRM data
  - Update CRM data
- [ ] Test input validation (missing required fields)
- [ ] Test error handling

### 7.4 Scheduler Testing
- [ ] Test cron execution (every minute)
- [ ] Test due message detection
- [ ] Test scheduled message queuing
- [ ] Test mark as sent functionality

### 7.5 WhatsApp Integration Testing
- [ ] Test QR code login flow
- [ ] Test contact detection when switching chats
- [ ] Test incoming message monitoring
- [ ] Test outgoing message sending via API
- [ ] Test phone number extraction strategies
- [ ] Test message input detection and typing
- [ ] Test send button detection and clicking
- [ ] Test send verification
- [ ] Test navigation to new conversation

### 7.6 UI/UX Testing
- [ ] Test CRM panel updates when switching contacts
- [ ] Test form field editing and dirty state
- [ ] Test save button enable/disable
- [ ] Test tag adding and removing
- [ ] Test quick reply buttons
- [ ] Test notifications
- [ ] Test empty state display

### 7.7 IPC Communication Testing
- [ ] Test all IPC channels are whitelisted in preload.js
- [ ] Test message flow from WhatsApp inject → main → renderer
- [ ] Test command flow from API → queue → inject
- [ ] Test CRM data flow from renderer → main → database

## Phase 8: Build & Distribution

### 8.1 Development Build
- [ ] Run `npm start` and verify app launches
- [ ] Test in development mode with DevTools enabled
- [ ] Fix any console errors or warnings

### 8.2 Production Builds
- [ ] Build for Windows: `npm run build:win`
  - Verify NSIS installer in dist/
  - Test installation on Windows machine
- [ ] Build for macOS: `npm run build:mac`
  - Verify DMG in dist/
  - Test installation on macOS
- [ ] Build for Linux: `npm run build:linux`
  - Verify AppImage in dist/
  - Test on Linux distribution

### 8.3 Distribution Preparation
- [ ] Document installation instructions
- [ ] Document QR code login process
- [ ] Document API usage examples (Python, Node.js)
- [ ] Create troubleshooting guide
- [ ] Plan deployment strategy (manual, auto-update, or portable)

## Phase 9: Documentation & Maintenance

### 9.1 Documentation
- [ ] Document all environment variables (NODE_ENV)
- [ ] Document database schema and migrations
- [ ] Document API endpoints with examples
- [ ] Document WhatsApp selector maintenance process
- [ ] Document security considerations for production
- [ ] Create user guide for employees

### 9.2 Maintenance Plan
- [ ] Set up weekly check for WhatsApp Web updates
- [ ] Create process for updating selectors when they break
- [ ] Plan monthly Electron security updates
- [ ] Set up database backup strategy
- [ ] Create changelog document
- [ ] Prepare rollback procedure

## Phase 10: Production Hardening

### 10.1 Security Enhancements
- [ ] Add authentication middleware to API endpoints
- [ ] Implement HTTPS/TLS for API server
- [ ] Add rate limiting per phone number
- [ ] Validate and sanitize phone numbers
- [ ] Validate and sanitize message content
- [ ] Add API key or token authentication
- [ ] Configure firewall rules for API port

### 10.2 Error Handling & Logging
- [ ] Add comprehensive error logging in main process
- [ ] Add error logging in API server
- [ ] Add error logging in WhatsApp inject script
- [ ] Implement log rotation
- [ ] Add error reporting/alerting mechanism

### 10.3 Performance Optimization
- [ ] Optimize database queries with proper indexing
- [ ] Add connection pooling if needed
- [ ] Optimize message queue processing
- [ ] Add monitoring for queue length
- [ ] Optimize WhatsApp DOM polling intervals

### 10.4 Monitoring & Analytics
- [ ] Add health check monitoring
- [ ] Track message send success rate
- [ ] Track queue processing metrics
- [ ] Monitor selector health (detect breaks early)
- [ ] Add application analytics (optional)

## Implementation Notes

### Critical Dependencies
- **Electron version**: 28.0.0+ (check for latest stable)
- **Node.js version**: 16+ required
- **WhatsApp Web**: Selectors are fragile and WILL break with updates

### Known Challenges
1. **WhatsApp Selector Fragility**: WhatsApp Web updates frequently break selectors. Keep selector-config.js updated and have a rapid deployment process.
2. **Message Send Reliability**: Network issues, WhatsApp rate limiting, or QR code expiration can cause failures. Implement robust retry logic.
3. **WebView Security**: Ensure preload script is secure and only exposes necessary APIs.
4. **Database Locking**: SQLite can have locking issues with concurrent writes. Consider write queue if needed.
5. **API Security**: Default setup has no authentication. Add before production deployment.

### Success Criteria
- [ ] Application launches and displays WhatsApp Web
- [ ] QR code scanning works and maintains session
- [ ] Contact changes update CRM panel
- [ ] Incoming messages are detected and stored
- [ ] API can send messages successfully
- [ ] Message queue processes with priority
- [ ] Scheduled messages execute on time
- [ ] CRM data persists across sessions
- [ ] Application builds successfully for all platforms

## Timeline Estimate

- **Phase 1-2**: 2-3 days (Setup & Core Infrastructure)
- **Phase 3**: 1 day (Main Process)
- **Phase 4**: 1-2 days (User Interface)
- **Phase 5**: 2-3 days (WhatsApp Integration - most complex)
- **Phase 6**: 0.5 day (Assets)
- **Phase 7**: 2-3 days (Testing)
- **Phase 8**: 1 day (Building)
- **Phase 9**: 1 day (Documentation)
- **Phase 10**: 2-3 days (Production Hardening)

**Total**: 13-19 days for full implementation and testing

## Next Steps After Plan Approval

1. Review plan with stakeholders
2. Set up development environment
3. Begin Phase 1 implementation
4. Use git for version control with frequent commits
5. Test each component before moving to next phase
6. Deploy pilot version to small test group
7. Gather feedback and iterate

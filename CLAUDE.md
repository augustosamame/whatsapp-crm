# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is a **WhatsApp CRM Electron Application** that wraps WhatsApp Web and adds CRM functionality with automation capabilities. The app enables employees to:
- Use WhatsApp Web with an integrated CRM panel
- View and edit customer information alongside conversations
- Send messages automatically via backend API triggers
- Queue and schedule messages
- Monitor incoming messages and sync to backend CRM

## Development Commands

### Running the Application
```bash
npm start                # Run in development mode (opens DevTools if NODE_ENV=development)
```

### Building for Distribution
```bash
npm run build           # Build for current platform
npm run build:win       # Build for Windows (creates NSIS installer)
npm run build:mac       # Build for macOS (creates DMG)
npm run build:linux     # Build for Linux (creates AppImage)
```

### Initial Setup
```bash
npm init -y
npm install electron express body-parser sqlite3 node-cron electron-store
npm install --save-dev electron-builder
```

## Architecture

### Process Structure
The application follows Electron's multi-process architecture:

**Main Process (main.js)**
- Entry point and core orchestration
- Manages the main window and lifecycle
- Initializes 4 key services:
  - **Database** (database.js): SQLite wrapper for local data storage
  - **MessageQueue** (message-queue.js): Processes queued messages at 5-second intervals
  - **APIServer** (api-server.js): HTTP API on port 3000 for external integrations
  - **Scheduler** (scheduler.js): Cron jobs that check for scheduled messages every minute

**Renderer Process**
- **index.html**: Main window layout with WhatsApp webview and CRM panel
- **renderer.js**: UI logic for CRM panel, form handling, and IPC communication
- **styles.css**: Application styling

**WhatsApp Integration**
- **whatsapp-inject.js**: Injected script that runs in WhatsApp Web context
  - DOM manipulation and monitoring
  - Message sending via WhatsApp Web UI
  - Contact detection and message monitoring
  - Uses preload script pattern for security

**Security Bridge**
- **preload.js**: Exposes safe API to renderer via contextBridge
- Validates IPC channels to prevent arbitrary message passing

### Data Flow

1. **Incoming Messages**: whatsapp-inject.js → IPC → main.js → database + backend webhook
2. **Outgoing Messages**: External API → api-server.js → message-queue.js → IPC → whatsapp-inject.js → WhatsApp Web
3. **Contact Changes**: whatsapp-inject.js → IPC → renderer.js (updates CRM panel)
4. **CRM Data**: renderer.js → IPC → database.js

### Database Schema

**messages** - Stores all message history
- phone_number, message_text, direction (incoming/outgoing), timestamp

**crm_data** - Stores customer information
- phone_number (unique), contact_name, company, email, notes, tags (JSON), last_contact

**scheduled_messages** - Messages scheduled for future sending
- phone_number, message, scheduled_time, sent (boolean), sent_at

**message_queue** - Queue for outgoing messages
- phone_number, message, priority (urgent/high/normal/low), status (pending/sent/failed), attempts, error

## HTTP API Endpoints

All endpoints are on `http://localhost:3000` by default:

- `POST /api/send-message` - Send immediate message (bypasses queue)
- `POST /api/queue-message` - Add message to queue with priority
- `POST /api/schedule-message` - Schedule message for specific time
- `GET /api/conversation/:phoneNumber` - Get conversation history (default 100 messages)
- `GET /api/crm/:phoneNumber` - Get CRM data for contact
- `POST /api/crm` - Update CRM data for contact
- `GET /health` - Health check endpoint

Phone numbers should be in format: `+1234567890`

## Critical Implementation Details

### WhatsApp Web Selector Management

The app relies on DOM selectors to interact with WhatsApp Web. These selectors **break frequently** when WhatsApp updates their web interface.

**When selectors break:**
1. Open WhatsApp Web in Chrome DevTools
2. Inspect the broken elements (message input, send button, etc.)
3. Find new selectors
4. Update **whatsapp-inject.js** (primary) or **selector-config.js** (fallback configurations)
5. Test thoroughly with actual message sending
6. Rebuild and deploy

**Critical selectors in whatsapp-inject.js:**
- `findInputBox()`: Message input field (line ~1604)
- `clickSend()`: Send button (line ~1637)
- `extractContactInfo()`: Contact name and phone extraction (line ~1453)
- `monitorIncomingMessages()`: Incoming message detection (line ~1500)

### Message Queue Processing

- Queue processes 1 message per 5-second interval (configurable in message-queue.js:554)
- Failed messages retry up to 3 times before marking as failed
- Priority order: urgent → high → normal → low
- Each send operation waits for verification before marking as sent

### IPC Communication Patterns

**From WhatsApp injection to Main:**
- `incoming-message`: New message received
- `contact-changed`: Active chat changed
- `send-message-response-{requestId}`: Message send result

**From Main to Renderer:**
- `update-crm-panel`: Update CRM UI with new contact
- `crm-data-loaded`: CRM data retrieved from database
- `send-message-command`: Command to send message via WhatsApp

**Security**: All IPC channels are whitelisted in preload.js. Never add channels without validation.

## Security Considerations

### Current State
- **No authentication** on HTTP API (localhost only)
- **No HTTPS** (local development setup)
- **No rate limiting** (vulnerable to abuse)
- API port 3000 should be restricted to internal network only

### For Production Deployment
1. Add authentication middleware to api-server.js
2. Implement HTTPS/TLS for API endpoints
3. Add rate limiting per phone number
4. Validate and sanitize all phone numbers and message content
5. Use firewall rules to restrict API access

## Common Development Tasks

### Adding a New Quick Reply Template
Edit renderer.js ~line 1219-1230 in the `quick-replies` div HTML

### Adding New CRM Fields
1. Update database schema in database.js `createTables()` (line ~334)
2. Add form fields in renderer.js `updateCRMUI()` (line ~1182)
3. Update `saveCRMData()` in database.js (line ~440)
4. Update save handler in renderer.js (line ~1336)

### Changing Message Queue Timing
- Queue interval: message-queue.js line 554 (default: 5000ms)
- Scheduler cron: scheduler.js line 837 (default: `* * * * *` = every minute)
- Send timeout: message-queue.js line 628 (default: 30000ms)

### Modifying API Port
Change default port in api-server.js `start()` method (line 800)

## Debugging

### Enable DevTools
Set environment variable: `NODE_ENV=development` before running `npm start`

### Check IPC Communication
1. Open main window DevTools
2. Monitor console for IPC messages
3. Check `incoming-message`, `contact-changed`, etc.

### Database Location
SQLite database is stored in Electron's userData directory:
- macOS: `~/Library/Application Support/whatsapp-crm/whatsapp-crm.db`
- Windows: `%APPDATA%/whatsapp-crm/whatsapp-crm.db`
- Linux: `~/.config/whatsapp-crm/whatsapp-crm.db`

### Common Issues

**Messages not sending:**
- Check WhatsApp Web is logged in (QR code scanned in webview)
- Verify selectors in whatsapp-inject.js are current
- Check phone number format (+1234567890)
- Look for errors in DevTools console

**CRM panel not updating:**
- Verify IPC channels in preload.js whitelist
- Check renderer.js event listeners are attached
- Ensure database is writable

**Scheduled messages not executing:**
- Verify scheduler is started (scheduler.start() called in main.js)
- Check cron syntax in scheduler.js
- Look for errors in main process console

## Deployment Notes

### Build Output
Built applications are in `dist/` directory after running build commands.

### Auto-Updates
To implement auto-updates:
1. Set up update server (see electron-updater documentation)
2. Configure autoUpdater in main.js
3. Publish builds to update server

### Portable Version
For corporate environments, build without installer and distribute the application folder directly.

## Maintenance

### Regular Checks
- **Weekly**: Monitor for WhatsApp Web updates that break selectors
- **Monthly**: Update Electron for security patches
- **As needed**: Backup SQLite database files

### Version Control
- Document all selector changes in git commits
- Maintain changelog for employee deployments
- Keep rollback builds available

## File Locations Reference

- **Main Process**: main.js
- **Database**: database.js
- **Message Queue**: message-queue.js
- **API Server**: api-server.js
- **Scheduler**: scheduler.js
- **Renderer**: renderer.js, index.html, styles.css
- **Security**: preload.js
- **WhatsApp Integration**: whatsapp-inject.js
- **Selector Config**: selector-config.js
- **Assets**: assets/ (logo.png, icon.png)
- **Build Icons**: build/ (icon.ico, icon.icns, icon.png)

# WhatsApp CRM Electron Application

A desktop application that wraps WhatsApp Web with integrated CRM functionality, message automation, and backend API integration.

## Features

- **WhatsApp Web Integration**: Full WhatsApp Web interface in an Electron window
- **CRM Panel**: Side panel for managing customer information
- **Message Automation**: Queue and schedule messages via API
- **Message Monitoring**: Capture incoming messages and sync to backend
- **Quick Replies**: Pre-defined message templates
- **Contact Management**: Store notes, tags, and company information
- **HTTP API**: RESTful API for external integrations

## Prerequisites

- Node.js 20+ (use `nvm use 20`)
- npm or yarn
- macOS, Windows, or Linux

## Installation

```bash
# Use Node 20
nvm use 20

# Install dependencies (already done)
npm install

# Add your company assets (optional but recommended)
# - assets/icon.png (512x512)
# - assets/logo.png (for CRM panel header)
```

## Development

```bash
# Start in development mode (opens DevTools)
NODE_ENV=development npm start

# Or simply
npm start
```

## Building for Distribution

```bash
# Build for current platform
npm run build

# Platform-specific builds
npm run build:win    # Windows NSIS installer
npm run build:mac    # macOS DMG
npm run build:linux  # Linux AppImage
```

Built files will be in the `dist/` directory.

## Project Structure

```
.
├── main.js              # Electron main process
├── preload.js           # Security bridge
├── database.js          # SQLite database layer
├── message-queue.js     # Message queue processor
├── api-server.js        # HTTP API server (port 3000)
├── scheduler.js         # Cron scheduler
├── index.html           # Main window
├── renderer.js          # Renderer process logic
├── styles.css           # Application styles
├── whatsapp-inject.js   # WhatsApp Web integration
├── selector-config.js   # WhatsApp selector configurations
├── assets/              # Icons and logos
└── build/               # Platform-specific build icons
```

## HTTP API Endpoints

The API server runs on `http://localhost:3000` by default.

### Send Immediate Message
```bash
POST /api/send-message
Content-Type: application/json

{
  "phoneNumber": "+1234567890",
  "message": "Hello from API"
}
```

### Queue Message
```bash
POST /api/queue-message
Content-Type: application/json

{
  "phoneNumber": "+1234567890",
  "message": "Queued message",
  "priority": "normal"  # urgent, high, normal, low
}
```

### Schedule Message
```bash
POST /api/schedule-message
Content-Type: application/json

{
  "phoneNumber": "+1234567890",
  "message": "Scheduled message",
  "scheduledTime": "2025-10-18T10:00:00Z"
}
```

### Get Conversation History
```bash
GET /api/conversation/:phoneNumber?limit=100
```

### Get/Update CRM Data
```bash
# Get CRM data
GET /api/crm/:phoneNumber

# Update CRM data
POST /api/crm
Content-Type: application/json

{
  "phoneNumber": "+1234567890",
  "contactName": "John Doe",
  "company": "Acme Corp",
  "email": "john@acme.com",
  "notes": "Important client",
  "tags": ["vip", "priority"]
}
```

### Health Check
```bash
GET /health
```

## Database

SQLite database stored in Electron's userData directory:
- macOS: `~/Library/Application Support/whatsapp-crm/whatsapp-crm.db`
- Windows: `%APPDATA%/whatsapp-crm/whatsapp-crm.db`
- Linux: `~/.config/whatsapp-crm/whatsapp-crm.db`

### Tables
- `messages`: Message history (incoming/outgoing)
- `crm_data`: Customer information
- `scheduled_messages`: Scheduled messages
- `message_queue`: Message queue with priorities

## Usage

1. **Start the application**: `npm start`
2. **Scan QR code**: Use your phone to scan the WhatsApp Web QR code
3. **Select a conversation**: Click on any chat to load CRM data
4. **Edit CRM data**: Update contact info, notes, tags in the right panel
5. **Send messages**: Use Quick Replies or send via API
6. **Integrate with backend**: Use the HTTP API endpoints

## API Integration Examples

### Python
```python
import requests

# Send message
response = requests.post('http://localhost:3000/api/send-message', json={
    'phoneNumber': '+1234567890',
    'message': 'Hello from Python!'
})
```

### Node.js
```javascript
const axios = require('axios');

// Queue message
await axios.post('http://localhost:3000/api/queue-message', {
  phoneNumber: '+1234567890',
  message: 'Queued message',
  priority: 'high'
});
```

## Configuration

### Message Queue
- Processing interval: 5 seconds (message-queue.js:554)
- Max retries: 3 attempts before marking as failed
- Timeout: 30 seconds per message

### Scheduler
- Check interval: Every minute (scheduler.js:837)
- Cron pattern: `* * * * *`

### API Server
- Default port: 3000 (api-server.js:800)
- No authentication by default (add before production!)

## Troubleshooting

### Application won't start
- Ensure Node.js 20+ is installed
- Run `nvm use 20`
- Check `npm install` completed successfully

### WhatsApp Web won't load
- Check internet connection
- Clear cache: Delete userData directory
- Verify WhatsApp Web is accessible in browser

### Messages not sending
- Ensure WhatsApp Web is logged in (QR code scanned)
- Check phone number format: `+1234567890`
- Open DevTools and check console for errors
- Verify selectors haven't broken (update whatsapp-inject.js)

### CRM panel not updating
- Check IPC communication in DevTools console
- Verify database file is writable
- Check renderer.js for JavaScript errors

## WhatsApp Selector Maintenance

WhatsApp Web updates frequently break DOM selectors. When this happens:

1. Open WhatsApp Web in Chrome DevTools
2. Inspect the broken elements
3. Find new selectors
4. Update `whatsapp-inject.js` or `selector-config.js`
5. Test thoroughly
6. Rebuild and deploy

**Critical selectors** (most likely to break):
- Message input box: whatsapp-inject.js:606
- Send button: whatsapp-inject.js:639
- Contact name: whatsapp-inject.js:456
- Incoming messages: whatsapp-inject.js:502

## Security Considerations

**⚠️ IMPORTANT for Production:**

1. **API Authentication**: Add authentication middleware to API endpoints
2. **HTTPS**: Use HTTPS/TLS for API server
3. **Rate Limiting**: Implement rate limiting per phone number
4. **Input Validation**: Validate and sanitize all phone numbers and messages
5. **Firewall**: Restrict API port 3000 to internal network only

The default setup has **NO AUTHENTICATION**. Do not expose to the internet!

## Development Notes

### Environment Variables
- `NODE_ENV=development`: Enables DevTools

### Debugging
- Main process logs: Check terminal output
- Renderer process: Open DevTools (Cmd/Ctrl+Shift+I)
- WhatsApp inject: Check webview console

## Documentation

- **CLAUDE.md**: Guidance for Claude Code when working in this repository
- **coding_plan.md**: Detailed implementation plan with all phases
- **whatsapp_crm_electron_spec.md**: Complete technical specification

## License

ISC

## Support

For issues or questions, refer to:
- CLAUDE.md for architecture details
- coding_plan.md for implementation details
- whatsapp_crm_electron_spec.md for complete specification

---

**Note**: Replace placeholder assets in `assets/` and `build/` with actual company branding before deployment.

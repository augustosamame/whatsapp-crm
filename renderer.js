let currentContact = null;
let crmData = {};
let isDirty = false;

// Listen for contact changes
window.electronAPI.onMessage('update-crm-panel', (contactInfo) => {
  currentContact = contactInfo;
  updateCRMUI(contactInfo);
});

// Listen for CRM data loaded
window.electronAPI.onMessage('crm-data-loaded', (data) => {
  crmData = data || {};
  populateCRMForm(data);
  isDirty = false;
  updateSaveButton();
});

// Listen for save confirmation
window.electronAPI.onMessage('crm-data-saved', (result) => {
  if (result.success) {
    isDirty = false;
    updateSaveButton();
    showNotification('CRM data saved successfully');
  }
});

function updateCRMUI(contact) {
  const crmContent = document.getElementById('crm-content');

  crmContent.innerHTML = `
    <div class="contact-info">
      <h3>${contact.name || 'Unknown Contact'}</h3>
      <p class="phone-number">${contact.phoneNumber || 'No phone number'}</p>

      <div class="form-group">
        <label>Contact Name</label>
        <input type="text" id="input-name" value="${contact.name || ''}" />
      </div>

      <div class="form-group">
        <label>Company</label>
        <input type="text" id="input-company" value="${crmData.company || ''}" />
      </div>

      <div class="form-group">
        <label>Email</label>
        <input type="email" id="input-email" value="${crmData.email || ''}" />
      </div>

      <div class="form-group">
        <label>Notes</label>
        <textarea id="input-notes">${crmData.notes || ''}</textarea>
      </div>

      <div class="form-group">
        <label>Tags</label>
        <div class="tags-container" id="tags-container">
          ${renderTags(crmData.tags || [])}
        </div>
        <input type="text" id="input-tag" placeholder="Add tag and press Enter" />
      </div>
    </div>

    <div class="quick-replies">
      <h4>Quick Replies</h4>
      <button class="quick-reply-btn" data-message="Thanks for contacting us! How can we help you today?">
        Greeting
      </button>
      <button class="quick-reply-btn" data-message="I'll get back to you with that information shortly.">
        Follow-up
      </button>
      <button class="quick-reply-btn" data-message="Is there anything else I can help you with?">
        Closing
      </button>
    </div>
  `;

  // Add event listeners
  attachFormListeners();
}

function populateCRMForm(data) {
  if (!data) return;

  const fields = ['name', 'company', 'email', 'notes'];
  fields.forEach(field => {
    const input = document.getElementById(`input-${field}`);
    if (input && data[field]) {
      input.value = data[field];
    }
  });
}

function renderTags(tags) {
  if (!tags || tags.length === 0) return '';

  return tags.map(tag => `
    <span class="tag">
      ${tag}
      <span class="remove" onclick="removeTag('${tag}')">×</span>
    </span>
  `).join('');
}

function attachFormListeners() {
  // Track changes
  const inputs = document.querySelectorAll('input, textarea');
  inputs.forEach(input => {
    input.addEventListener('input', () => {
      isDirty = true;
      updateSaveButton();
    });
  });

  // Tag input
  const tagInput = document.getElementById('input-tag');
  if (tagInput) {
    tagInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter' && tagInput.value.trim()) {
        addTag(tagInput.value.trim());
        tagInput.value = '';
      }
    });
  }

  // Quick reply buttons
  const quickReplyBtns = document.querySelectorAll('.quick-reply-btn');
  quickReplyBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const message = btn.getAttribute('data-message');
      sendQuickReply(message);
    });
  });
}

function addTag(tag) {
  if (!crmData.tags) crmData.tags = [];
  if (!crmData.tags.includes(tag)) {
    crmData.tags.push(tag);
    isDirty = true;
    updateSaveButton();

    // Re-render tags
    const tagsContainer = document.getElementById('tags-container');
    tagsContainer.innerHTML = renderTags(crmData.tags);
  }
}

function removeTag(tag) {
  if (crmData.tags) {
    crmData.tags = crmData.tags.filter(t => t !== tag);
    isDirty = true;
    updateSaveButton();

    // Re-render tags
    const tagsContainer = document.getElementById('tags-container');
    tagsContainer.innerHTML = renderTags(crmData.tags);
  }
}

function updateSaveButton() {
  const saveBtn = document.getElementById('btn-save');
  saveBtn.disabled = !isDirty;
}

function sendQuickReply(message) {
  if (!currentContact) return;

  window.electronAPI.sendMessage('send-message-command', {
    phoneNumber: currentContact.phoneNumber,
    message: message,
    requestId: Date.now()
  });
}

// Save button handler
document.addEventListener('DOMContentLoaded', () => {
  const saveBtn = document.getElementById('btn-save');
  const refreshBtn = document.getElementById('btn-refresh');

  saveBtn.addEventListener('click', () => {
    if (!currentContact) return;

    const data = {
      phoneNumber: currentContact.phoneNumber,
      contactName: document.getElementById('input-name')?.value,
      company: document.getElementById('input-company')?.value,
      email: document.getElementById('input-email')?.value,
      notes: document.getElementById('input-notes')?.value,
      tags: crmData.tags || []
    };

    window.electronAPI.sendMessage('save-crm-data', data);
  });

  refreshBtn.addEventListener('click', async () => {
    if (currentContact) {
      const history = await window.electronAPI.invoke(
        'get-conversation-history',
        currentContact.phoneNumber
      );
      console.log('Conversation history:', history);
    }
  });
});

function showNotification(message) {
  // Simple notification - could be enhanced
  const notification = document.createElement('div');
  notification.className = 'notification';
  notification.textContent = message;
  notification.style.cssText = `
    position: fixed;
    top: 20px;
    right: 420px;
    background: #25d366;
    color: white;
    padding: 15px 20px;
    border-radius: 4px;
    z-index: 10000;
    animation: slideIn 0.3s ease;
  `;

  document.body.appendChild(notification);

  setTimeout(() => {
    notification.remove();
  }, 3000);
}

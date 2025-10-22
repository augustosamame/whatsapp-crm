let currentContact = null;
let crmData = {};
let isDirty = false;

// Console identifier
window.CONTEXT = 'MAIN_RENDERER';
console.log('You are in the MAIN RENDERER console. To access WhatsApp, click inside the WhatsApp area and press F12');

// Add button to open webview DevTools
document.addEventListener('DOMContentLoaded', () => {
  const webview = document.getElementById('whatsapp-webview');

  const devtoolsBtn = document.getElementById('btn-devtools');
  if (devtoolsBtn) {
    devtoolsBtn.addEventListener('click', () => {
      if (webview) {
        webview.openDevTools();
      }
    });
  }

  // Debug date pills button - repurposed for document debugging
  const debugPillsBtn = document.getElementById('btn-debug-pills');
  if (debugPillsBtn) {
    debugPillsBtn.textContent = 'Debug Documents';
    debugPillsBtn.addEventListener('click', () => {
      console.log('Debug Documents button clicked');
      if (webview) {
        // Send IPC message to webview
        webview.send('debug-documents');
        alert('Document debug command sent! Check the WebView console for output.');
      } else {
        alert('Webview not found!');
      }
    });
  }

  // Download all documents button
  const downloadDocsBtn = document.getElementById('btn-download-docs');
  if (downloadDocsBtn) {
    downloadDocsBtn.addEventListener('click', () => {
      console.log('Download All Docs button clicked');
      if (webview) {
        // Send IPC message to webview
        webview.send('download-all-documents');
        alert('Download command sent! Check the WebView console and main terminal for output.');
      } else {
        alert('Webview not found!');
      }
    });
  }
});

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
    showNotification('Datos guardados exitosamente');
  }
});

function updateCRMUI(contact) {
  const crmContent = document.getElementById('crm-content');

  crmContent.innerHTML = `
    <div class="contact-info">
      <h3>${contact.name || 'Contacto Desconocido'}</h3>
      <p class="phone-number">${contact.phoneNumber || 'Sin número de teléfono'}</p>

      <div class="collection-data">
        <div class="data-line">
          <strong>Datos de Cobranza:</strong> D000009265939
        </div>
        <div class="data-line">
          <strong>Saldo Total:</strong> 16384.69 | <strong>Saldo Mora:</strong> 1016.18 | <strong>Días mora:</strong> 0 | <strong>Día Venc:</strong> 15-Set
        </div>
        <div class="data-line">
          <strong>Ult Acc:</strong> | <strong>Dist Dom:</strong> 1016.18 | <strong>Campaña:</strong> REPROGRAMACION - 556
        </div>
      </div>

      <div class="form-group">
        <label>Notas</label>
        <textarea id="input-notes">${crmData.notes || ''}</textarea>
      </div>
    </div>

    <div class="case-actions">
      <button class="case-btn case-btn-success" id="btn-close-with-agreement">
        Cerrar Con Acuerdo
      </button>
      <button class="case-btn case-btn-danger" id="btn-close-without-agreement">
        Cerrar Sin Acuerdo
      </button>
    </div>

    <div class="quick-replies">
      <h4>Respuestas Rápidas</h4>
      <button class="quick-reply-btn" data-message="¡Gracias por contactarnos! ¿Cómo podemos ayudarte hoy?">
        Saludo
      </button>
      <button class="quick-reply-btn" data-message="Te responderé con esa información en breve.">
        Seguimiento
      </button>
      <button class="quick-reply-btn" data-message="¿Hay algo más en lo que pueda ayudarte?">
        Cierre
      </button>
    </div>
  `;

  // Add event listeners
  attachFormListeners();
}

function populateCRMForm(data) {
  if (!data) return;

  // Populate notes field
  const notesInput = document.getElementById('input-notes');
  if (notesInput && data.notes) {
    notesInput.value = data.notes;
  }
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

  // Case action buttons
  const closeWithAgreementBtn = document.getElementById('btn-close-with-agreement');
  const closeWithoutAgreementBtn = document.getElementById('btn-close-without-agreement');
  
  if (closeWithAgreementBtn) {
    closeWithAgreementBtn.addEventListener('click', () => {
      handleCloseCase('con_acuerdo');
    });
  }
  
  if (closeWithoutAgreementBtn) {
    closeWithoutAgreementBtn.addEventListener('click', () => {
      handleCloseCase('sin_acuerdo');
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

function handleCloseCase(caseType) {
  if (!currentContact) return;

  const caseTypeText = caseType === 'con_acuerdo' ? 'Con Acuerdo' : 'Sin Acuerdo';
  
  // Save case closure data
  const data = {
    phoneNumber: currentContact.phoneNumber,
    contactName: currentContact.name,
    notes: document.getElementById('input-notes')?.value,
    caseStatus: caseType,
    closedAt: new Date().toISOString()
  };

  window.electronAPI.sendMessage('save-crm-data', data);
  showNotification(`Caso cerrado: ${caseTypeText}`);
}

// Save button handler
document.addEventListener('DOMContentLoaded', () => {
  const saveBtn = document.getElementById('btn-save');
  const refreshBtn = document.getElementById('btn-refresh');

  saveBtn.addEventListener('click', () => {
    if (!currentContact) return;

    const data = {
      phoneNumber: currentContact.phoneNumber,
      contactName: currentContact.name,
      notes: document.getElementById('input-notes')?.value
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

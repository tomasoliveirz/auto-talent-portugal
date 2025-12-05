document.addEventListener('DOMContentLoaded', () => {
  const startBtn = document.getElementById('startBtn');
  const stopBtn = document.getElementById('stopBtn');
  const clearBtn = document.getElementById('clearBtn');
  const statusDiv = document.getElementById('status');

  function updateStatus(text) {
    statusDiv.textContent = text;
  }

  // load initial status
  chrome.storage.local.get(['crawlerStatus'], (result) => {
    if (result.crawlerStatus) {
      updateStatus(`Status: ${result.crawlerStatus}`);
    }
  });

  startBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ action: 'start_crawler' }, (response) => {
      updateStatus('A iniciar...');
    });
  });

  stopBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ action: 'stop_crawler' }, (response) => {
      updateStatus('A parar...');
    });
  });

  clearBtn.addEventListener('click', () => {
    if (confirm('Tem a certeza que deseja limpar o histórico de empresas visitadas?')) {
      chrome.storage.local.set({ appliedCompanies: {} }, () => {
        updateStatus('Histórico limpo.');

        // also clear session storage in the current tab
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          if (tabs[0]) {
            chrome.tabs.sendMessage(tabs[0].id, { action: 'clear_session' }).catch(() => { });
          }
        });

        setTimeout(() => updateStatus('Pronto para iniciar.'), 2000);
      });
    }
  });

  // listen for status updates from background
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'update_status') {
      updateStatus(message.status);
    }
  });
});

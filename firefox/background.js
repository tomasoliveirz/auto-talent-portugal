let isRunning = false;

// listen for messages from popup or content script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'start_crawler') {
        isRunning = true;
        chrome.storage.local.set({ crawlerStatus: 'Running' });
        // trigger the content script on the current active tab
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (tabs[0]) {
                chrome.tabs.sendMessage(tabs[0].id, { action: 'init_crawler' }).catch(() => {
                    // content script might not be ready
                    console.log('could not send init_crawler to tab.');
                });
            }
        });
        sendResponse({ status: 'started' });
    } else if (message.action === 'stop_crawler') {
        isRunning = false;
        chrome.storage.local.set({ crawlerStatus: 'Stopped' });
        sendResponse({ status: 'stopped' });
    } else if (message.action === 'log_status') {
        // relay status to popup (optional, or just store it)
        chrome.runtime.sendMessage({ action: 'update_status', status: message.status }).catch(() => { });
    }
    return true;
});

// handle tab updates to re-inject/trigger logic if needed
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (isRunning && changeInfo.status === 'complete' && tab.url.includes('talentportugal.com')) {
        chrome.tabs.sendMessage(tabId, { action: 'page_loaded' }).catch(() => {
            // content script might not be ready or page is not relevant
        });
    }
});

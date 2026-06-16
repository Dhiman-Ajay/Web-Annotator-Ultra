// Background service worker for Web Annotator Ultra

// On extension install or update, inject content scripts and styles into all open tabs
chrome.runtime.onInstalled.addListener(() => {
  chrome.tabs.query({ url: ["http://*/*", "https://*/*"] }, (tabs) => {
    tabs.forEach((tab) => {
      // Inject CSS
      chrome.scripting.insertCSS({
        target: { tabId: tab.id },
        files: ["content.css"]
      }, () => {
        if (chrome.runtime.lastError) {
          // Silent catch for restricted tabs
        }
      });

      // Inject JS libraries and content script in order
      chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["lib/jspdf.umd.min.js", "lib/html2canvas.min.js", "content.js"]
      }, () => {
        if (chrome.runtime.lastError) {
          // Silent catch for restricted tabs
        }
      });
    });
  });
});

// Listen for messages from content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "captureVisibleTab") {
    // Capture the visible viewport of the active tab
    chrome.tabs.captureVisibleTab(null, { format: "png" }, (dataUrl) => {
      if (chrome.runtime.lastError) {
        console.error("Capture failed:", chrome.runtime.lastError.message);
        sendResponse({ success: false, error: chrome.runtime.lastError.message });
      } else {
        sendResponse({ success: true, dataUrl: dataUrl });
      }
    });
    return true; // Keep the message channel open for asynchronous sendResponse
  }
});

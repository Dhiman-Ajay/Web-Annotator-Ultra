// Popup script for Web Annotator Ultra

document.addEventListener("DOMContentLoaded", () => {
  const toggleInput = document.getElementById("wau-global-toggle");
  const toggleDesc = document.getElementById("wau-toggle-desc");
  const statsCard = document.getElementById("wau-current-page-card");
  const statDrawings = document.getElementById("wau-stat-drawings");
  const statNotes = document.getElementById("wau-stat-notes");
  const clearPageBtn = document.getElementById("wau-clear-page-btn");
  const clearHistoryBtn = document.getElementById("wau-clear-history-btn");
  const historyList = document.getElementById("wau-history-list");

  let currentTabUrl = "";

  // 1. Initial State Loading
  chrome.storage.local.get(["extensionActive"], (result) => {
    const isActive = !!result.extensionActive;
    toggleInput.checked = isActive;
    updateToggleStatusLabel(isActive);
  });

  // Get current tab to show page-specific stats
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs.length === 0) return;
    const tab = tabs[0];
    currentTabUrl = tab.url;

    // Check if the URL is annotatable (skip chrome://, about://, etc.)
    const isAnnotatable = currentTabUrl.startsWith("http://") || currentTabUrl.startsWith("https://") || currentTabUrl.startsWith("file://");
    if (!isAnnotatable) {
      toggleInput.disabled = true;
      toggleDesc.textContent = "Cannot annotate this system page";
      toggleDesc.style.color = "var(--text-secondary)";
      return;
    }

    // Load stats for current page
    loadCurrentPageStats();
  });

  // Load history list
  loadHistoryList();

  // 2. Toggle Switch Change Handler
  toggleInput.addEventListener("change", (e) => {
    const isActive = e.target.checked;
    chrome.storage.local.set({ extensionActive: isActive }, () => {
      updateToggleStatusLabel(isActive);
      
      // Send message to active tab to update state immediately
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs.length > 0) {
          chrome.tabs.sendMessage(tabs[0].id, { action: "toggleState", active: isActive }, () => {
            // Ignore errors (e.g. content script not loaded yet)
            if (chrome.runtime.lastError) {
              // Fail silently
            }
          });
        }
      });
    });
  });

  // 3. Clear Page Data Event
  clearPageBtn.addEventListener("click", () => {
    if (!currentTabUrl) return;
    if (confirm("Are you sure you want to clear all data for this page?")) {
      chrome.storage.local.remove([currentTabUrl], () => {
        // Send clear command to the content script of active page
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          if (tabs.length > 0) {
            chrome.tabs.sendMessage(tabs[0].id, { action: "clearAllData" }, () => {
              if (chrome.runtime.lastError) { /* Fail silently */ }
            });
          }
        });
        
        // Remove from history
        removeFromHistoryList(currentTabUrl);
        loadCurrentPageStats();
      });
    }
  });

  // 4. Clear All History Event
  clearHistoryBtn.addEventListener("click", () => {
    if (confirm("Are you sure you want to clear all annotated history and all saved drawings? This will wipe your storage.")) {
      chrome.storage.local.get(["wau_history"], (result) => {
        const history = result.wau_history || [];
        const urlsToRemove = history.map(h => h.url);
        
        // Remove history key + all page data keys
        chrome.storage.local.remove(["wau_history", ...urlsToRemove], () => {
          // Tell active tab to clear if extension is active
          chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (tabs.length > 0) {
              chrome.tabs.sendMessage(tabs[0].id, { action: "clearAllData" }, () => {
                if (chrome.runtime.lastError) { /* Fail silently */ }
              });
            }
          });
          loadHistoryList();
          loadCurrentPageStats();
        });
      });
    }
  });

  // --- HELPER FUNCTIONS ---

  function updateToggleStatusLabel(isActive) {
    if (isActive) {
      toggleDesc.textContent = "ACTIVE ON ALL SITES";
      toggleDesc.classList.add("active");
    } else {
      toggleDesc.textContent = "Disabled on pages";
      toggleDesc.classList.remove("active");
    }
  }

  function loadCurrentPageStats() {
    if (!currentTabUrl) return;
    chrome.storage.local.get([currentTabUrl], (result) => {
      const data = result[currentTabUrl];
      if (data && ((data.annotations && data.annotations.length > 0) || (data.stickyNotes && data.stickyNotes.length > 0) || (data.notes && (data.notes.content || (data.notes.takeaways && data.notes.takeaways.length > 0))))) {
        statsCard.style.display = "block";
        statDrawings.textContent = (data.annotations || []).filter(a => !a.isEraser).length;
        statNotes.textContent = (data.stickyNotes || []).length;
      } else {
        statsCard.style.display = "none";
      }
    });
  }

  function loadHistoryList() {
    chrome.storage.local.get(["wau_history"], (result) => {
      const history = result.wau_history || [];
      historyList.innerHTML = "";

      if (history.length === 0) {
        historyList.innerHTML = `<div class="wau-empty-state">No annotated pages found. Start studying websites and writing notes!</div>`;
        return;
      }

      history.forEach((item) => {
        const hostName = new URL(item.url).hostname;
        
        const historyItem = document.createElement("div");
        historyItem.className = "wau-history-item";
        historyItem.innerHTML = `
          <div class="wau-history-info">
            <span class="wau-history-title" title="${item.title}">${item.title}</span>
            <span class="wau-history-url" title="${item.url}">${hostName}</span>
          </div>
          <button class="wau-history-del" title="Delete Saved Data">
            <svg viewBox="0 0 24 24"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6"/></svg>
          </button>
        `;

        // Click info to navigate to page
        historyItem.querySelector(".wau-history-info").addEventListener("click", () => {
          chrome.tabs.create({ url: item.url });
        });

        // Click delete to clear page data
        historyItem.querySelector(".wau-history-del").addEventListener("click", (e) => {
          e.stopPropagation();
          if (confirm(`Delete annotations and notes for: ${item.title}?`)) {
            chrome.storage.local.remove([item.url], () => {
              removeFromHistoryList(item.url);
              // If active tab matches deleted history tab, send clear message
              if (currentTabUrl === item.url) {
                chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                  if (tabs.length > 0) {
                    chrome.tabs.sendMessage(tabs[0].id, { action: "clearAllData" }, () => {
                      if (chrome.runtime.lastError) { /* Fail silently */ }
                    });
                  }
                });
              }
            });
          }
        });

        historyList.appendChild(historyItem);
      });
    });
  }

  function removeFromHistoryList(url) {
    chrome.storage.local.get(["wau_history"], (result) => {
      let history = result.wau_history || [];
      history = history.filter((item) => item.url !== url);
      chrome.storage.local.set({ wau_history: history }, () => {
        loadHistoryList();
        loadCurrentPageStats();
      });
    });
  }
});

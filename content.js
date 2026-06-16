// Web Annotator Ultra - Content Script
// Handles UI injection, drawing canvas, shapes, sticky notes, notes sidebar, auto-saving, and exports.

(function () {
  // Prevent double injection
  if (window.WAU_Initialized) return;
  window.WAU_Initialized = true;

  // --- STATE MANAGEMENT ---
  let extensionActive = false;
  let activeTool = "interact"; // interact, pen, highlighter, shapes, eraser, sticky
  let strokeColor = "#ef4444";
  let strokeWidth = 4;
  let shapeType = "rect"; // rect, circle, line, arrow
  let stickyColor = "yellow";
  let annotations = []; // Canvas paths and shapes
  let redoStack = [];
  let stickyNotes = []; // Sticky note objects
  let notes = { content: "", takeaways: [] };
  let tempAnnotations = []; // Canvas temporary paths
  let animFrameId = null;   // For temporary paths animation loop
  let textBoxes = []; // Text box objects
  let textboxColor = "#000000";
  let textboxSize = 16;
  
  // Drawing states
  let isDrawing = false;
  let currentPath = null;
  let startX = 0;
  let startY = 0;
  
  // Dragging sticky notes states
  let dragNoteElement = null;
  let dragOffsetX = 0;
  let dragOffsetY = 0;

  // DOM Elements
  let rootContainer = null;
  let canvas = null;
  let ctx = null;
  let sidebar = null;
  let toolbar = null;
  let launcher = null;
  let eraserCursor = null;

  // Debounce save handle
  let saveDebounceTimeout = null;

  // --- INITIALIZATION ---
  function init() {
    // Check global state in storage
    chrome.storage.local.get(["extensionActive"], (result) => {
      extensionActive = !!result.extensionActive;
      createUIElements();
      if (extensionActive) {
        enableAnnotator();
      }
    });
  }

  // --- UI CREATION ---
  function createUIElements() {
    // Root container for all WAU elements (to easily style, hide, or clean up)
    rootContainer = document.createElement("div");
    rootContainer.id = "wau-extension-root";
    rootContainer.className = "wau-reset";
    document.body.appendChild(rootContainer);

    // 1. Create Launcher Floating Button
    launcher = document.createElement("button");
    launcher.className = "wau-launcher wau-tooltip";
    launcher.setAttribute("data-tooltip", "Toggle Web Annotator");
    launcher.innerHTML = `
      <svg viewBox="0 0 24 24">
        <path d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>
      </svg>
    `;
    launcher.addEventListener("click", toggleToolbarVisibility);
    rootContainer.appendChild(launcher);

    // 2. Create Floating Toolbar
    createToolbar();

    // 3. Create Sidebar
    createSidebar();

    // 4. Create Toast container
    const toast = document.createElement("div");
    toast.className = "wau-toast";
    rootContainer.appendChild(toast);

    // 5. Create Eraser Cursor preview
    eraserCursor = document.createElement("div");
    eraserCursor.id = "wau-eraser-cursor";
    eraserCursor.style.cssText = `
      position: absolute !important;
      border: 1px solid #374151 !important;
      background-color: rgba(255, 255, 255, 0.4) !important;
      border-radius: 50% !important;
      pointer-events: none !important;
      z-index: 2147483647 !important;
      display: none !important;
      box-shadow: 0 0 4px rgba(0, 0, 0, 0.2) !important;
      transform: translate(-50%, -50%) !important;
    `;
    rootContainer.appendChild(eraserCursor);
  }

  function createToolbar() {
    toolbar = document.createElement("div");
    toolbar.className = "wau-toolbar";
    toolbar.id = "wau-toolbar";
    toolbar.innerHTML = `
      <div class="wau-drag-handle" id="wau-drag-handle"></div>
      
      <!-- Interact / Selection Mode -->
      <button class="wau-btn wau-tooltip wau-active" id="wau-btn-interact" data-tool="interact" data-tooltip="Interact Mode">
        <svg viewBox="0 0 24 24"><path d="M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3zM13 13l6 6"/></svg>
      </button>
      
      <div class="wau-divider"></div>
      
      <!-- Pen Tool -->
      <button class="wau-btn wau-tooltip" id="wau-btn-pen" data-tool="pen" data-tooltip="Pen Tool">
        <svg viewBox="0 0 24 24"><path d="M12 19l7-7 3 3-7 7-3-3zM18 13l-1.5-1.5M11.5 15.5L10 14M17 21l-4.5-4.5M9 11l-6 6v3h3l6-6-3-3z"/></svg>
        <div class="wau-popover" id="wau-popover-pen">
          <div class="wau-popover-title">Stroke Color</div>
          <div class="wau-color-grid" data-type="stroke">
            <div class="wau-color-swatch wau-selected" style="background-color: #ef4444;" data-color="#ef4444"></div>
            <div class="wau-color-swatch" style="background-color: #3b82f6;" data-color="#3b82f6"></div>
            <div class="wau-color-swatch" style="background-color: #10b981;" data-color="#10b981"></div>
            <div class="wau-color-swatch" style="background-color: #eab308;" data-color="#eab308"></div>
            <div class="wau-color-swatch" style="background-color: #ffffff;" data-color="#ffffff"></div>
          </div>
          <div class="wau-custom-color">
            <input type="color" id="wau-stroke-custom" value="#ef4444">
            <span>Custom Color</span>
          </div>
          <div class="wau-popover-title" style="margin-top: 8px;">Pen Size</div>
          <input type="range" class="wau-size-slider" id="wau-pen-size" min="1" max="20" value="4">
        </div>
      </button>

      <!-- Temporary Pen Tool -->
      <button class="wau-btn wau-tooltip" id="wau-btn-temp-pen" data-tool="temp-pen" data-tooltip="Temporary Pen (Fades in 3s)">
        <svg viewBox="0 0 24 24">
          <path d="M12 19l7-7 3 3-7 7-3-3zM18 13l-1.5-1.5M11.5 15.5L10 14M17 21l-4.5-4.5M9 11l-6 6v3h3l6-6-3-3z" stroke-dasharray="3,2" />
          <circle cx="18" cy="6" r="4" stroke="currentColor" stroke-width="1.5" />
          <path d="M18 4v2.5h1" stroke="currentColor" stroke-width="1" stroke-linecap="round" />
        </svg>
      </button>

      <!-- Highlighter Tool -->
      <button class="wau-btn wau-tooltip" id="wau-btn-highlighter" data-tool="highlighter" data-tooltip="Highlighter Tool">
        <svg viewBox="0 0 24 24"><path d="M19 11l-8-8-8 8 8 8 8-8zM15 7l2 2M11 11L7 15"/></svg>
        <div class="wau-popover" id="wau-popover-highlighter">
          <div class="wau-popover-title">Highlight Color</div>
          <div class="wau-color-grid" data-type="highlight">
            <div class="wau-color-swatch wau-selected" style="background-color: #fef08a;" data-color="#eab308"></div>
            <div class="wau-color-swatch" style="background-color: #bbf7d0;" data-color="#10b981"></div>
            <div class="wau-color-swatch" style="background-color: #bfdbfe;" data-color="#3b82f6"></div>
            <div class="wau-color-swatch" style="background-color: #fbcfe8;" data-color="#ec4899"></div>
            <div class="wau-color-swatch" style="background-color: #c084fc;" data-color="#a855f7"></div>
          </div>
          <div class="wau-custom-color">
            <input type="color" id="wau-highlighter-custom" value="#eab308">
            <span>Custom Color</span>
          </div>
          <div class="wau-popover-title" style="margin-top: 8px;">Brush Size</div>
          <input type="range" class="wau-size-slider" id="wau-highlighter-size" min="6" max="40" value="16">
        </div>
      </button>

      <!-- Temporary Highlighter Tool -->
      <button class="wau-btn wau-tooltip" id="wau-btn-temp-highlighter" data-tool="temp-highlighter" data-tooltip="Temporary Highlighter (Fades in 3s)">
        <svg viewBox="0 0 24 24">
          <path d="M19 11l-8-8-8 8 8 8 8-8zM15 7l2 2M11 11L7 15" stroke-dasharray="3,2" />
          <circle cx="18" cy="6" r="4" stroke="currentColor" stroke-width="1.5" />
          <path d="M18 4v2.5h1" stroke="currentColor" stroke-width="1" stroke-linecap="round" />
        </svg>
      </button>

      <!-- Straight Line Highlighter Tool -->
      <button class="wau-btn wau-tooltip" id="wau-btn-line-highlighter" data-tool="line-highlighter" data-tooltip="Straight Line Highlighter">
        <svg viewBox="0 0 24 24">
          <path d="M19 11l-8-8-8 8 8 8 8-8zM15 7l2 2M11 11L7 15"/>
          <line x1="4" y1="21" x2="20" y2="21" stroke="currentColor" stroke-width="2"/>
        </svg>
        <div class="wau-popover" id="wau-popover-line-highlighter">
          <div class="wau-popover-title">Highlight Color</div>
          <div class="wau-color-grid" data-type="highlight-line">
            <div class="wau-color-swatch wau-selected" style="background-color: #fef08a;" data-color="#eab308"></div>
            <div class="wau-color-swatch" style="background-color: #bbf7d0;" data-color="#10b981"></div>
            <div class="wau-color-swatch" style="background-color: #bfdbfe;" data-color="#3b82f6"></div>
            <div class="wau-color-swatch" style="background-color: #fbcfe8;" data-color="#ec4899"></div>
            <div class="wau-color-swatch" style="background-color: #c084fc;" data-color="#a855f7"></div>
          </div>
          <div class="wau-custom-color">
            <input type="color" id="wau-line-highlighter-custom" value="#eab308">
            <span>Custom Color</span>
          </div>
          <div class="wau-popover-title" style="margin-top: 8px;">Brush Size</div>
          <input type="range" class="wau-size-slider" id="wau-line-highlighter-size" min="6" max="40" value="16">
        </div>
      </button>

      <!-- Shapes Tool -->
      <button class="wau-btn wau-tooltip" id="wau-btn-shapes" data-tool="shapes" data-tooltip="Shapes">
        <svg viewBox="0 0 24 24"><path d="M5 3h6v6H5V3zm10 0h4v4h-4V3zM5 15h6v6H5v-6zm10 2h4v4h-4v-4zM9 9l6 6"/></svg>
        <div class="wau-popover" id="wau-popover-shapes">
          <div class="wau-popover-title">Shape Type</div>
          <div class="wau-shape-grid">
            <div class="wau-shape-option wau-selected" data-shape="rect">
              <svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2"/></svg>
              <span>Rectangle</span>
            </div>
            <div class="wau-shape-option" data-shape="circle">
              <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/></svg>
              <span>Circle</span>
            </div>
            <div class="wau-shape-option" data-shape="line">
              <svg viewBox="0 0 24 24"><line x1="3" y1="21" x2="21" y2="3" stroke="currentColor" stroke-width="2"/></svg>
              <span>Line</span>
            </div>
            <div class="wau-shape-option" data-shape="arrow">
              <svg viewBox="0 0 24 24"><path d="M5 12h14M12 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2"/></svg>
              <span>Arrow</span>
            </div>
          </div>
          <div class="wau-popover-title" style="margin-top: 8px;">Border Color</div>
          <div class="wau-color-grid" data-type="shapes-color">
            <div class="wau-color-swatch wau-selected" style="background-color: #ef4444;" data-color="#ef4444"></div>
            <div class="wau-color-swatch" style="background-color: #3b82f6;" data-color="#3b82f6"></div>
            <div class="wau-color-swatch" style="background-color: #10b981;" data-color="#10b981"></div>
            <div class="wau-color-swatch" style="background-color: #eab308;" data-color="#eab308"></div>
            <div class="wau-color-swatch" style="background-color: #ffffff;" data-color="#ffffff"></div>
          </div>
          <div class="wau-custom-color">
            <input type="color" id="wau-shapes-custom" value="#ef4444">
            <span>Custom Color</span>
          </div>
        </div>
      </button>

      <!-- Sticky Note Tool -->
      <button class="wau-btn wau-tooltip" id="wau-btn-sticky" data-tool="sticky" data-tooltip="Add Sticky Note">
        <svg viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
        <div class="wau-popover" id="wau-popover-sticky">
          <div class="wau-popover-title">Default Note Color</div>
          <div class="wau-color-grid" data-type="sticky-color">
            <div class="wau-color-swatch wau-selected" style="background-color: #fef08a;" data-color="yellow"></div>
            <div class="wau-color-swatch" style="background-color: #bfdbfe;" data-color="blue"></div>
            <div class="wau-color-swatch" style="background-color: #bbf7d0;" data-color="green"></div>
            <div class="wau-color-swatch" style="background-color: #fbcfe8;" data-color="pink"></div>
          </div>
        </div>
      </button>

      <!-- Text Box Tool -->
      <button class="wau-btn wau-tooltip" id="wau-btn-textbox" data-tool="textbox" data-tooltip="Add Text Box">
        <svg viewBox="0 0 24 24">
          <rect x="3" y="3" width="18" height="18" rx="2" stroke="currentColor" fill="none" stroke-width="2"/>
          <path d="M9 8h6M12 8v8M10 16h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        </svg>
        <div class="wau-popover" id="wau-popover-textbox">
          <div class="wau-popover-title">Default Text Color</div>
          <div class="wau-color-grid" data-type="textbox-color">
            <div class="wau-color-swatch wau-selected" style="background-color: #000000; border: 1px solid rgba(255,255,255,0.2);" data-color="#000000"></div>
            <div class="wau-color-swatch" style="background-color: #ffffff; border: 1px solid rgba(255,255,255,0.2);" data-color="#ffffff"></div>
            <div class="wau-color-swatch" style="background-color: #ef4444;" data-color="#ef4444"></div>
            <div class="wau-color-swatch" style="background-color: #3b82f6;" data-color="#3b82f6"></div>
            <div class="wau-color-swatch" style="background-color: #10b981;" data-color="#10b981"></div>
            <div class="wau-color-swatch" style="background-color: #eab308;" data-color="#eab308"></div>
          </div>
          <div class="wau-custom-color">
            <input type="color" id="wau-textbox-color-custom" value="#000000">
            <span>Custom Color</span>
          </div>
          <div class="wau-popover-title" style="margin-top: 8px;">Text Size</div>
          <input type="range" class="wau-size-slider" id="wau-textbox-size" min="12" max="36" value="16">
        </div>
      </button>

      <!-- Eraser Tool -->
      <button class="wau-btn wau-tooltip" id="wau-btn-eraser" data-tool="eraser" data-tooltip="Eraser Tool">
        <svg viewBox="0 0 24 24"><path d="M20 20H7L3 16c-1-1-1-2 0-3l9-9c1-1 2-1 3 0l5 5c1 1 1 2 0 3l-8 8M18 12.5L11.5 6"/></svg>
        <div class="wau-popover" id="wau-popover-eraser">
          <div class="wau-popover-title">Eraser Size</div>
          <input type="range" class="wau-size-slider" id="wau-eraser-size" min="10" max="60" value="24">
        </div>
      </button>
      
      <div class="wau-divider"></div>
      
      <!-- Undo -->
      <button class="wau-btn wau-tooltip" id="wau-btn-undo" data-tooltip="Undo">
        <svg viewBox="0 0 24 24"><path d="M3 7v6h6M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>
      </button>

      <!-- Redo -->
      <button class="wau-btn wau-tooltip" id="wau-btn-redo" data-tooltip="Redo">
        <svg viewBox="0 0 24 24"><path d="M21 7v6h-6M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3l3 2.7"/></svg>
      </button>

      <!-- Clear All -->
      <button class="wau-btn wau-tooltip" id="wau-btn-clear" data-tooltip="Clear Annotations">
        <svg viewBox="0 0 24 24"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6"/></svg>
      </button>

      <div class="wau-divider"></div>

      <!-- Notes Panel Toggle -->
      <button class="wau-btn wau-tooltip" id="wau-btn-notes" data-tooltip="Take Notes / Summary">
        <svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/></svg>
      </button>

      <!-- Toggle Orientation (Snap Vertical) -->
      <button class="wau-btn wau-tooltip" id="wau-btn-orientation" data-tooltip="Toggle Layout (Snap Vertical)">
        <svg viewBox="0 0 24 24">
          <rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="2"/>
          <line x1="12" y1="5" x2="12" y2="19" stroke="currentColor" stroke-width="2"/>
        </svg>
      </button>

      <!-- Export Popover Button -->
      <button class="wau-btn wau-tooltip" id="wau-btn-export" data-tooltip="Export Results">
        <svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>
        <div class="wau-popover" id="wau-popover-export" style="min-width: 200px;">
          <div class="wau-popover-title">Export Options</div>
          <div class="wau-export-list">
            <div class="wau-export-item" id="wau-export-viewport">
              <svg viewBox="0 0 24 24"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
              <span>Export Viewport (PNG)</span>
            </div>
            <div class="wau-export-item" id="wau-export-fullpage">
              <svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><line x1="9" y1="3" x2="9" y2="21"/><line x1="15" y1="3" x2="15" y2="21"/></svg>
              <span>Export Full Page (PNG)</span>
            </div>
            <div class="wau-export-item" id="wau-export-page-pdf">
              <svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/></svg>
              <span>Export Page (PDF)</span>
            </div>
            <div class="wau-export-item" id="wau-export-fullpage-pdf">
              <svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/></svg>
              <span>Export Full Page (PDF)</span>
            </div>
            <div class="wau-export-item" id="wau-export-annotated-fullpage-pdf">
              <svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/></svg>
              <span>Export Annotated Full Page (PDF)</span>
            </div>
            <div class="wau-export-item" id="wau-export-pdf">
              <svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/></svg>
              <span>Export PDF Report</span>
            </div>
            <div class="wau-export-item" id="wau-export-notes-pdf">
              <svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/></svg>
              <span>Export Notes (PDF)</span>
            </div>
            <div class="wau-export-item" id="wau-export-markdown">
              <svg viewBox="0 0 24 24"><path d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
              <span>Export Notes (Markdown)</span>
            </div>
          </div>
        </div>
      </button>
    `;
    rootContainer.appendChild(toolbar);
    setupToolbarEvents();
    makeElementDraggable(toolbar, document.getElementById("wau-drag-handle"));
  }

  function createSidebar() {
    sidebar = document.createElement("div");
    sidebar.className = "wau-sidebar";
    sidebar.innerHTML = `
      <div class="wau-sidebar-header">
        <h2 class="wau-sidebar-title">Study Notes</h2>
        <div style="display: flex; align-items: center; gap: 8px;">
          <!-- Light/Dark Mode toggle button -->
          <button class="wau-sidebar-btn" id="wau-notes-theme-toggle" title="Toggle Light/Dark Mode">
            <!-- Sun icon for light mode (default/dark theme active) -->
            <svg class="wau-theme-sun" viewBox="0 0 24 24" style="width: 16px; height: 16px; display: block; fill: none; stroke: currentColor; stroke-width: 2;"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.77" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>
            <!-- Moon icon for dark mode (light theme active) -->
            <svg class="wau-theme-moon" viewBox="0 0 24 24" style="width: 16px; height: 16px; display: none; fill: none; stroke: currentColor; stroke-width: 2;"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
          </button>
          <button class="wau-sidebar-close" id="wau-sidebar-close">
            <svg viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
      </div>
      <div class="wau-sidebar-content">
        <!-- Page Metadata Card -->
        <div class="wau-meta-card">
          <div class="wau-meta-row">
            <span class="wau-meta-label">Title</span>
            <span class="wau-meta-val" id="wau-meta-title" title="${document.title}">${document.title}</span>
          </div>
          <div class="wau-meta-row">
            <span class="wau-meta-label">URL</span>
            <span class="wau-meta-val" id="wau-meta-url" title="${window.location.href}">${window.location.host}</span>
          </div>
        </div>

        <!-- Key Takeaways Bullet List -->
        <div>
          <div class="wau-section-title">
            <span>Key Takeaways</span>
            <span style="font-size: 10px; text-transform: none; font-weight: normal; color: #71717a;" id="wau-takeaway-count">0 items</span>
          </div>
          <div class="wau-bullet-list" id="wau-takeaway-list">
            <!-- Dynamic takeaway items here -->
          </div>
          <button class="wau-add-bullet-btn" id="wau-add-takeaway" style="margin-top: 8px; width: 100%;">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            Add Takeaway
          </button>
        </div>

        <!-- Detailed Notes rich text editor area -->
        <div class="wau-notes-editor-wrapper">
          <div class="wau-section-title">Detailed Annotations & Notes</div>
          <div class="wau-notes-editor-container">
            <div class="wau-editor-toolbar">
              <button class="wau-editor-btn" data-command="bold" title="Bold"><b>B</b></button>
              <button class="wau-editor-btn" data-command="italic" title="Italic"><i>I</i></button>
              <button class="wau-editor-btn" data-command="underline" title="Underline"><u>U</u></button>
              <button class="wau-editor-btn" data-command="formatBlock" data-value="h1" title="Heading 1" style="font-weight: bold;">H1</button>
              <button class="wau-editor-btn" data-command="formatBlock" data-value="h2" title="Heading 2" style="font-weight: bold;">H2</button>
              <button class="wau-editor-btn" data-command="formatBlock" data-value="h3" title="Heading 3" style="font-weight: bold;">H3</button>
              <button class="wau-editor-btn" data-command="insertHTML" data-value="code" title="Code Block" style="font-family: monospace;">&lt;/&gt;</button>
              <input type="color" class="wau-editor-color-picker" id="wau-editor-forecolor" title="Text Color" value="#e4e4e7">
            </div>
            <div class="wau-notes-editable" id="wau-notes-content" contenteditable="true" placeholder="Type page summaries, observations, questions, or paste/drag images here..."></div>
          </div>
        </div>
      </div>
      <div class="wau-sidebar-footer">
        <div class="wau-sync-indicator" id="wau-sync-indicator">
          <div class="wau-sync-dot"></div>
          <span id="wau-sync-text">Auto-saved</span>
        </div>
      </div>
    `;
    rootContainer.appendChild(sidebar);
    setupSidebarEvents();
  }

  // --- TOOLBAR VISIBILITY CONTROLS ---
  function toggleToolbarVisibility() {
    const isVisible = toolbar.classList.toggle("wau-visible");
    if (isVisible) {
      launcher.classList.add("wau-active-launcher");
    } else {
      launcher.classList.remove("wau-active-launcher");
      sidebar.classList.remove("wau-open");
      closeAllPopovers();
      setTool("interact"); // Revert to interact mode when toolbar is collapsed
    }
  }

  function enableAnnotator() {
    launcher.classList.add("wau-active-launcher");
    toolbar.classList.add("wau-visible");
    
    // Check orientation preference
    chrome.storage.local.get(["toolbarVertical"], (res) => {
      if (res.toolbarVertical) {
        toolbar.classList.add("wau-vertical");
      } else {
        toolbar.classList.remove("wau-vertical");
      }
    });

    // Inject and setup canvas overlay
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.className = "wau-canvas-overlay";
      rootContainer.appendChild(canvas);
      ctx = canvas.getContext("2d");
      
      // Canvas sizing & resize/scroll listeners
      resizeCanvas();
      window.addEventListener("resize", resizeCanvas);
      window.addEventListener("scroll", handleScroll);
      setupCanvasDrawEvents();
    }

    // Set active tool mode
    setTool(activeTool);
    
    // Listen for mouse selection highlights
    document.addEventListener("mouseup", handleTextHighlightSelection);

    // Load previously saved state for this URL
    loadPageData();
    showToast("Annotator Enabled");
  }

  function disableAnnotator() {
    launcher.classList.remove("wau-active-launcher");
    toolbar.classList.remove("wau-visible");
    sidebar.classList.remove("wau-open");
    
    // Stop listening for mouse selection highlights
    document.removeEventListener("mouseup", handleTextHighlightSelection);

    if (eraserCursor) {
      eraserCursor.style.display = "none";
    }

    // Clean up temporary anim frame if any
    tempAnnotations = [];
    if (animFrameId) {
      cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }

    // Clean up canvas
    if (canvas) {
      window.removeEventListener("resize", resizeCanvas);
      window.removeEventListener("scroll", handleScroll);
      canvas.remove();
      canvas = null;
      ctx = null;
    }

    // Clean up sticky notes DOM
    const noteElements = document.querySelectorAll(".wau-sticky-note");
    noteElements.forEach(n => n.remove());

    // Clean up text boxes DOM
    const boxElements = document.querySelectorAll(".wau-textbox-container");
    boxElements.forEach(b => b.remove());
    textBoxes = [];

    showToast("Annotator Disabled");
  }

  // --- TOOLBAR EVENTS SETUP ---
  function setupToolbarEvents() {
    // 1. Tool Selection
    const tools = ["interact", "pen", "temp-pen", "highlighter", "temp-highlighter", "line-highlighter", "shapes", "eraser", "sticky", "textbox"];
    tools.forEach((tool) => {
      const btn = document.getElementById(`wau-btn-${tool}`);
      if (!btn) return;
      btn.addEventListener("click", (e) => {
        // Toggle popovers if click is on already active tool
        if (activeTool === tool) {
          togglePopoverForTool(tool);
          e.stopPropagation();
          return;
        }
        
        closeAllPopovers();
        setTool(tool);
        
        // Auto open options popover for certain tools upon click
        if (["pen", "highlighter", "line-highlighter", "shapes", "eraser", "sticky", "textbox"].includes(tool)) {
          togglePopoverForTool(tool);
        }
        e.stopPropagation();
      });
    });

    // Handle clicks outside toolbar/popovers to close them
    document.addEventListener("click", () => {
      closeAllPopovers();
    });

    // Prevent popover clicks from bubbling and closing themselves
    const popovers = document.querySelectorAll(".wau-popover");
    popovers.forEach((p) => {
      p.addEventListener("click", (e) => e.stopPropagation());
    });

    // 2. Stroke / Highlighter Color selections
    setupColorSwatches();

    // Custom stroke color picker
    const customStroke = document.getElementById("wau-stroke-custom");
    if (customStroke) {
      customStroke.addEventListener("input", (e) => {
        strokeColor = e.target.value;
        const customShapes = document.getElementById("wau-shapes-custom");
        if (customShapes) customShapes.value = e.target.value;
        
        // Update selected swatches
        clearSwatchSelection("stroke");
        clearSwatchSelection("shapes-color");
        saveStateDebounced();
      });
    }

    // Custom highlighter color picker
    const customHighlighter = document.getElementById("wau-highlighter-custom");
    if (customHighlighter) {
      customHighlighter.addEventListener("input", (e) => {
        clearSwatchSelection("highlight");
        saveStateDebounced();
      });
    }

    // Custom line highlighter color picker
    const customLineHighlighter = document.getElementById("wau-line-highlighter-custom");
    if (customLineHighlighter) {
      customLineHighlighter.addEventListener("input", (e) => {
        clearSwatchSelection("highlight-line");
        saveStateDebounced();
      });
    }

    // Custom shapes color picker
    const customShapes = document.getElementById("wau-shapes-custom");
    if (customShapes) {
      customShapes.addEventListener("input", (e) => {
        strokeColor = e.target.value;
        const customStroke = document.getElementById("wau-stroke-custom");
        if (customStroke) customStroke.value = e.target.value;
        
        // Update selected swatches
        clearSwatchSelection("stroke");
        clearSwatchSelection("shapes-color");
        saveStateDebounced();
      });
    }

    // Custom textbox color picker
    const customTextbox = document.getElementById("wau-textbox-color-custom");
    if (customTextbox) {
      customTextbox.addEventListener("input", (e) => {
        textboxColor = e.target.value;
        clearSwatchSelection("textbox-color");
        saveStateDebounced();
      });
    }

    // 3. Size Sliders
    const penSize = document.getElementById("wau-pen-size");
    if (penSize) {
      penSize.addEventListener("input", (e) => {
        strokeWidth = parseInt(e.target.value);
      });
    }

    const highSize = document.getElementById("wau-highlighter-size");
    if (highSize) {
      highSize.addEventListener("input", (e) => {
        // We use value for brush rendering
      });
    }

    const eraserSize = document.getElementById("wau-eraser-size");
    if (eraserSize) {
      eraserSize.addEventListener("input", (e) => {
        // We use value for eraser rendering
      });
    }

    const textboxSizeSlider = document.getElementById("wau-textbox-size");
    if (textboxSizeSlider) {
      textboxSizeSlider.addEventListener("input", (e) => {
        textboxSize = parseInt(e.target.value);
      });
    }

    // 4. Shape options selection
    const shapeOptions = document.querySelectorAll(".wau-shape-option");
    shapeOptions.forEach((opt) => {
      opt.addEventListener("click", () => {
        shapeOptions.forEach((o) => o.classList.remove("wau-selected"));
        opt.classList.add("wau-selected");
        shapeType = opt.getAttribute("data-shape");
      });
    });

    // 5. Action Buttons (Undo, Redo, Clear)
    document.getElementById("wau-btn-undo").addEventListener("click", handleUndo);
    document.getElementById("wau-btn-redo").addEventListener("click", handleRedo);
    document.getElementById("wau-btn-clear").addEventListener("click", handleClear);

    // 6. Notes Panel Toggle
    document.getElementById("wau-btn-notes").addEventListener("click", () => {
      sidebar.classList.toggle("wau-open");
    });

    // 7. Export Items
    document.getElementById("wau-btn-export").addEventListener("click", (e) => {
      togglePopover("wau-popover-export");
      e.stopPropagation();
    });

    document.getElementById("wau-export-viewport").addEventListener("click", exportViewportScreenshot);
    document.getElementById("wau-export-fullpage").addEventListener("click", exportFullPageScreenshot);
    document.getElementById("wau-export-page-pdf").addEventListener("click", exportPagePDF);
    document.getElementById("wau-export-fullpage-pdf").addEventListener("click", exportFullPagePDF);
    document.getElementById("wau-export-annotated-fullpage-pdf").addEventListener("click", exportAnnotatedFullPagePDF);
    document.getElementById("wau-export-pdf").addEventListener("click", exportPDFReport);
    document.getElementById("wau-export-notes-pdf").addEventListener("click", exportNotesPDF);
    document.getElementById("wau-export-markdown").addEventListener("click", exportNotesMarkdown);

    // 8. Snap Vertical / Layout Orientation Toggle
    document.getElementById("wau-btn-orientation").addEventListener("click", (e) => {
      const isVertical = toolbar.classList.toggle("wau-vertical");
      chrome.storage.local.set({ toolbarVertical: isVertical });
      closeAllPopovers();
      e.stopPropagation();
    });
  }

  function setTool(tool) {
    activeTool = tool;
    const btns = document.querySelectorAll(".wau-toolbar .wau-btn");
    btns.forEach((btn) => btn.classList.remove("wau-active"));

    const activeBtn = document.getElementById(`wau-btn-${tool}`);
    if (activeBtn) activeBtn.classList.add("wau-active");

    if (eraserCursor) {
      eraserCursor.style.display = "none";
    }

    // Canvas pointer interaction toggle
    if (canvas) {
      if (tool === "interact" || tool === "line-highlighter") {
        canvas.style.pointerEvents = "none";
        if (tool === "line-highlighter") {
          document.body.style.cursor = "text";
        } else {
          document.body.style.cursor = "default";
        }
      } else {
        canvas.style.pointerEvents = "auto";
        if (tool === "eraser") {
          canvas.style.cursor = "none";
          document.body.style.cursor = "default";
        } else if (tool === "sticky" || tool === "textbox") {
          canvas.style.cursor = "crosshair";
          document.body.style.cursor = "copy";
        } else {
          canvas.style.cursor = "crosshair";
          document.body.style.cursor = "crosshair";
        }
      }
    }
  }

  function setupColorSwatches() {
    const swatches = document.querySelectorAll(".wau-color-swatch");
    swatches.forEach((swatch) => {
      swatch.addEventListener("click", () => {
        const parentGrid = swatch.parentElement;
        const type = parentGrid.getAttribute("data-type");
        const color = swatch.getAttribute("data-color");

        // Clear current active selection in this grid
        parentGrid.querySelectorAll(".wau-color-swatch").forEach((s) => s.classList.remove("wau-selected"));
        swatch.classList.add("wau-selected");

        if (type === "stroke") {
          strokeColor = color;
          document.getElementById("wau-stroke-custom").value = color;
          const shapesCustom = document.getElementById("wau-shapes-custom");
          if (shapesCustom) shapesCustom.value = color;
        } else if (type === "highlight") {
          const highCustom = document.getElementById("wau-highlighter-custom");
          if (highCustom) highCustom.value = color;
        } else if (type === "highlight-line") {
          const lineHighCustom = document.getElementById("wau-line-highlighter-custom");
          if (lineHighCustom) lineHighCustom.value = color;
        } else if (type === "shapes-color") {
          strokeColor = color;
          document.getElementById("wau-shapes-custom").value = color;
          const strokeCustom = document.getElementById("wau-stroke-custom");
          if (strokeCustom) strokeCustom.value = color;
        } else if (type === "sticky-color") {
          stickyColor = color;
        } else if (type === "textbox-color") {
          textboxColor = color;
          const customColorInput = document.getElementById("wau-textbox-color-custom");
          if (customColorInput) customColorInput.value = color;
        }
      });
    });
  }

  function clearSwatchSelection(type) {
    const grid = document.querySelector(`.wau-color-grid[data-type="${type}"]`);
    if (grid) {
      grid.querySelectorAll(".wau-color-swatch").forEach((s) => s.classList.remove("wau-selected"));
    }
  }

  function togglePopoverForTool(tool) {
    const popoverId = `wau-popover-${tool}`;
    togglePopover(popoverId);
  }

  function positionPopover(popover) {
    const rect = toolbar.getBoundingClientRect();
    const isVertical = toolbar.classList.contains("wau-vertical");
    
    if (isVertical) {
      // Left or Right side of screen?
      const isLeftHalf = rect.left < window.innerWidth / 2;
      if (isLeftHalf) {
        popover.style.left = "52px";
        popover.style.top = "50%";
        popover.style.right = "auto";
        popover.style.bottom = "auto";
        popover.style.transform = "translateY(-50%) translateX(10px)";
      } else {
        popover.style.right = "52px";
        popover.style.top = "50%";
        popover.style.left = "auto";
        popover.style.bottom = "auto";
        popover.style.transform = "translateY(-50%) translateX(-10px)";
      }
    } else {
      // Top or Bottom half?
      const isTopHalf = rect.top < window.innerHeight / 2;
      if (isTopHalf) {
        popover.style.top = "52px";
        popover.style.left = "50%";
        popover.style.right = "auto";
        popover.style.bottom = "auto";
        popover.style.transform = "translateX(-50%) translateY(10px)";
      } else {
        popover.style.bottom = "52px";
        popover.style.left = "50%";
        popover.style.right = "auto";
        popover.style.top = "auto";
        popover.style.transform = "translateX(-50%) translateY(-10px)";
      }
    }
  }

  function togglePopover(popoverId) {
    const p = document.getElementById(popoverId);
    if (!p) return;
    const isOpen = p.classList.contains("wau-popover-open");
    closeAllPopovers();
    if (!isOpen) {
      positionPopover(p);
      setTimeout(() => {
        p.classList.add("wau-popover-open");
        const isVertical = toolbar.classList.contains("wau-vertical");
        if (isVertical) {
          p.style.transform = "translateY(-50%) translateX(0)";
        } else {
          p.style.transform = "translateX(-50%) translateY(0)";
        }
      }, 20);
    }
  }

  function closeAllPopovers() {
    const popovers = document.querySelectorAll(".wau-popover");
    popovers.forEach((p) => {
      p.classList.remove("wau-popover-open");
      
      // Reset transform positions after transition out
      p.style.transform = "";
    });
  }

  // --- SIDEBAR EVENTS SETUP ---
  function setupSidebarEvents() {
    // Close button
    document.getElementById("wau-sidebar-close").addEventListener("click", () => {
      sidebar.classList.remove("wau-open");
    });

    // Notes rich text editable div
    const notesContent = document.getElementById("wau-notes-content");
    if (notesContent) {
      notesContent.addEventListener("input", (e) => {
        notes.content = e.currentTarget.innerHTML;
        saveStateDebounced();
      });

      // Handle copy-pasting images
      notesContent.addEventListener("paste", (e) => {
        const items = (e.clipboardData || e.originalEvent.clipboardData).items;
        for (let i = 0; i < items.length; i++) {
          if (items[i].type.indexOf("image") === 0) {
            e.preventDefault();
            const file = items[i].getAsFile();
            const reader = new FileReader();
            reader.onload = (evt) => {
              const imgHtml = `<img class="wau-notes-img" src="${evt.target.result}" style="max-width: 100%; border-radius: 8px; margin: 10px 0; display: block;" />`;
              document.execCommand("insertHTML", false, imgHtml);
              notes.content = notesContent.innerHTML;
              saveStateDebounced();
            };
            reader.readAsDataURL(file);
          }
        }
      });

      // Handle dragging and dropping images
      notesContent.addEventListener("dragover", (e) => {
        e.preventDefault();
      });

      notesContent.addEventListener("drop", (e) => {
        const files = e.dataTransfer.files;
        if (files.length > 0) {
          for (let i = 0; i < files.length; i++) {
            if (files[i].type.indexOf("image") === 0) {
              e.preventDefault();
              const reader = new FileReader();
              reader.onload = (evt) => {
                const imgHtml = `<img class="wau-notes-img" src="${evt.target.result}" style="max-width: 100%; border-radius: 8px; margin: 10px 0; display: block;" />`;
                document.execCommand("insertHTML", false, imgHtml);
                notes.content = notesContent.innerHTML;
                saveStateDebounced();
              };
              reader.readAsDataURL(files[i]);
            }
          }
        }
      });
    }

    // Formatting Toolbar Buttons
    const editorBtns = sidebar.querySelectorAll(".wau-editor-btn");
    editorBtns.forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        const command = btn.getAttribute("data-command");
        const val = btn.getAttribute("data-value");
        
        if (command === "insertHTML" && val === "code") {
          document.execCommand("insertHTML", false, "<pre class='wau-code-block'><code>\n// Code here\n</code></pre><p><br></p>");
        } else if (command === "formatBlock") {
          document.execCommand(command, false, `<${val}>`);
        } else {
          document.execCommand(command, false, null);
        }
        
        // Return focus and save
        if (notesContent) {
          notesContent.focus();
          notes.content = notesContent.innerHTML;
        }
        saveStateDebounced();
      });
    });

    // Notes theme toggle
    const themeToggle = document.getElementById("wau-notes-theme-toggle");
    if (themeToggle) {
      themeToggle.addEventListener("click", () => {
        const isLight = sidebar.classList.toggle("wau-light-mode");
        const theme = isLight ? "light" : "dark";
        
        // Update sun/moon icons visibility
        sidebar.querySelector(".wau-theme-sun").style.display = isLight ? "none" : "block";
        sidebar.querySelector(".wau-theme-moon").style.display = isLight ? "block" : "none";
        
        chrome.storage.local.set({ notesTheme: theme });
      });
    }

    // Foreground color selection
    const forecolorPicker = document.getElementById("wau-editor-forecolor");
    if (forecolorPicker) {
      forecolorPicker.addEventListener("input", (e) => {
        document.execCommand("foreColor", false, e.target.value);
        if (notesContent) {
          notesContent.focus();
          notes.content = notesContent.innerHTML;
        }
        saveStateDebounced();
      });
    }

    // Add Takeaway Point
    document.getElementById("wau-add-takeaway").addEventListener("click", () => {
      addTakeawayPoint("");
    });
  }

  function addTakeawayPoint(text = "") {
    const list = document.getElementById("wau-takeaway-list");
    const index = notes.takeaways.length;
    
    // Push empty string to state if it's a new item
    if (text === "") {
      notes.takeaways.push("");
    }

    const item = document.createElement("div");
    item.className = "wau-bullet-item";
    item.dataset.index = index;
    item.innerHTML = `
      <textarea class="wau-bullet-item-input" placeholder="Point details...">${text}</textarea>
      <button class="wau-bullet-remove-btn">
        <svg viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    `;

    // Textarea input resize & save
    const textarea = item.querySelector(".wau-bullet-item-input");
    
    // Auto-adjust height
    const adjustHeight = () => {
      textarea.style.height = "auto";
      textarea.style.height = textarea.scrollHeight + "px";
    };
    
    textarea.addEventListener("input", (e) => {
      const idx = parseInt(item.dataset.index);
      notes.takeaways[idx] = e.target.value;
      adjustHeight();
      saveStateDebounced();
    });

    // Remove item button
    item.querySelector(".wau-bullet-remove-btn").addEventListener("click", () => {
      const idx = parseInt(item.dataset.index);
      notes.takeaways.splice(idx, 1);
      item.remove();
      reindexTakeaways();
      saveStateDebounced();
    });

    list.appendChild(item);
    setTimeout(adjustHeight, 10);
    updateTakeawayCount();
  }

  function reindexTakeaways() {
    const items = document.querySelectorAll("#wau-takeaway-list .wau-bullet-item");
    items.forEach((item, idx) => {
      item.dataset.index = idx;
    });
    updateTakeawayCount();
  }

  function updateTakeawayCount() {
    const countSpan = document.getElementById("wau-takeaway-count");
    if (countSpan) {
      countSpan.textContent = `${notes.takeaways.length} item${notes.takeaways.length === 1 ? "" : "s"}`;
    }
  }

  // --- CANVAS RESIZE & DRAWING ENGINES ---
  function resizeCanvas() {
    if (!canvas) return;
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    redraw();
  }

  function handleScroll() {
    if (!canvas) return;
    // viewport scrolling requires redrawing the scroll-translated vector lines
    requestAnimationFrame(redraw);
  }

  function redraw() {
    if (!ctx || !canvas) return;
    
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    ctx.save();
    // Translate the canvas coordinate system according to window scroll offset
    // This anchors our absolute document coordinates to the matching viewport spot
    ctx.translate(-window.scrollX, -window.scrollY);

    // Draw all active vector actions
    for (let i = 0; i < annotations.length; i++) {
      const entry = annotations[i];
      if (entry.type === "path") {
        drawVectorPath(entry);
      } else if (entry.type === "shape") {
        drawVectorShape(entry);
      }
    }

    // Draw all active temporary vector actions
    for (let i = 0; i < tempAnnotations.length; i++) {
      const entry = tempAnnotations[i];
      if (entry.type === "path") {
        drawVectorPath(entry);
      }
    }

    // Draw active drawing in progress
    if (currentPath) {
      if (currentPath.type === "path") {
        drawVectorPath(currentPath);
      } else if (currentPath.type === "shape") {
        drawVectorShape(currentPath);
      }
    }

    ctx.restore();
  }

  // Animation loop to fade out and expire temporary annotations
  function animateTempAnnotations() {
    const now = Date.now();
    let hasUpdates = false;

    tempAnnotations = tempAnnotations.filter((item) => {
      const elapsed = now - item.createdAt;
      if (elapsed >= 3000) {
        return false; // Remove if expired
      }

      // First 2 seconds (0 - 2000ms): 1.0 opacity
      // Last 1 second (2000 - 3000ms): fade out linearly
      if (elapsed < 2000) {
        item.opacity = 1.0;
      } else {
        item.opacity = 1.0 - (elapsed - 2000) / 1000;
      }

      hasUpdates = true;
      return true;
    });

    redraw();

    if (hasUpdates && tempAnnotations.length > 0) {
      animFrameId = requestAnimationFrame(animateTempAnnotations);
    } else {
      animFrameId = null;
    }
  }

  function drawVectorPath(path, targetCtx = ctx) {
    if (path.points.length < 1) return;

    targetCtx.save();
    targetCtx.beginPath();
    
    if (path.points.length < 3) {
      targetCtx.moveTo(path.points[0].x, path.points[0].y);
      if (path.points.length === 2) {
        targetCtx.lineTo(path.points[1].x, path.points[1].y);
      }
    } else {
      targetCtx.moveTo(path.points[0].x, path.points[0].y);
      let i;
      for (i = 1; i < path.points.length - 2; i++) {
        const xc = (path.points[i].x + path.points[i + 1].x) / 2;
        const yc = (path.points[i].y + path.points[i + 1].y) / 2;
        targetCtx.quadraticCurveTo(path.points[i].x, path.points[i].y, xc, yc);
      }
      targetCtx.quadraticCurveTo(
        path.points[i].x,
        path.points[i].y,
        path.points[i + 1].x,
        path.points[i + 1].y
      );
    }

    targetCtx.strokeStyle = path.color;
    targetCtx.lineWidth = path.width;
    targetCtx.lineCap = "round";
    targetCtx.lineJoin = "round";

    if (path.opacity !== undefined) {
      targetCtx.globalAlpha = path.opacity;
    }

    if (path.isEraser) {
      // Clear drawings beneath the path
      targetCtx.globalCompositeOperation = "destination-out";
      targetCtx.strokeStyle = "rgba(0,0,0,1.0)";
    } else {
      targetCtx.globalCompositeOperation = "source-over";
    }

    targetCtx.stroke();
    targetCtx.restore();
  }

  function drawVectorShape(shape, targetCtx = ctx) {
    targetCtx.save();
    targetCtx.strokeStyle = shape.strokeColor;
    targetCtx.fillStyle = shape.fillColor;
    targetCtx.lineWidth = shape.width;
    targetCtx.lineCap = "round";
    targetCtx.lineJoin = "round";
    targetCtx.globalCompositeOperation = "source-over";

    const w = shape.endX - shape.startX;
    const h = shape.endY - shape.startY;

    if (shape.shapeType === "rect") {
      targetCtx.beginPath();
      targetCtx.rect(shape.startX, shape.startY, w, h);
      targetCtx.fill();
      targetCtx.stroke();
    } else if (shape.shapeType === "circle") {
      targetCtx.beginPath();
      const radius = Math.sqrt(w * w + h * h);
      targetCtx.arc(shape.startX, shape.startY, radius, 0, 2 * Math.PI);
      targetCtx.fill();
      targetCtx.stroke();
    } else if (shape.shapeType === "line") {
      targetCtx.beginPath();
      targetCtx.moveTo(shape.startX, shape.startY);
      targetCtx.lineTo(shape.endX, shape.endY);
      targetCtx.stroke();
    } else if (shape.shapeType === "line-highlighter") {
      targetCtx.beginPath();
      targetCtx.moveTo(shape.startX, shape.startY);
      targetCtx.lineTo(shape.endX, shape.endY);
      targetCtx.lineCap = "butt"; // clean rectangular line edges
      targetCtx.stroke();
    } else if (shape.shapeType === "arrow") {
      drawArrow(targetCtx, shape.startX, shape.startY, shape.endX, shape.endY, shape.strokeColor, shape.width);
    }
    targetCtx.restore();
  }

  function drawArrow(context, fromx, fromy, tox, toy, color, width) {
    const headlen = 14; // length of head in pixels
    const dx = tox - fromx;
    const dy = toy - fromy;
    const angle = Math.atan2(dy, dx);
    
    context.beginPath();
    context.moveTo(fromx, fromy);
    context.lineTo(tox, toy);
    context.strokeStyle = color;
    context.lineWidth = width;
    context.lineCap = "round";
    context.stroke();
    
    context.beginPath();
    context.moveTo(tox, toy);
    context.lineTo(tox - headlen * Math.cos(angle - Math.PI / 6), toy - headlen * Math.sin(angle - Math.PI / 6));
    context.lineTo(tox - headlen * Math.cos(angle + Math.PI / 6), toy - headlen * Math.sin(angle + Math.PI / 6));
    context.closePath();
    context.fillStyle = color;
    context.fill();
  }

  // Helper helper to convert Hex color + alpha to RGBA format for highlighter opacity
  function getRGBAColor(hex, alpha) {
    let r = 0, g = 0, b = 0;
    if (hex.startsWith("#")) {
      if (hex.length === 4) {
        r = parseInt(hex[1] + hex[1], 16);
        g = parseInt(hex[2] + hex[2], 16);
        b = parseInt(hex[3] + hex[3], 16);
      } else if (hex.length === 7) {
        r = parseInt(hex.slice(1, 3), 16);
        g = parseInt(hex.slice(3, 5), 16);
        b = parseInt(hex.slice(5, 7), 16);
      }
    }
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  // Trim leading/trailing spaces from selection Range
  function trimRange(range) {
    let startContainer = range.startContainer;
    let startOffset = range.startOffset;
    let endContainer = range.endContainer;
    let endOffset = range.endOffset;

    // Matches standard whitespaces and non-breaking space (\u00A0)
    const whitespaceRegex = /^[\s\u00A0]+$/;

    if (startContainer.nodeType === Node.TEXT_NODE) {
      const val = startContainer.textContent;
      while (startOffset < val.length && whitespaceRegex.test(val[startOffset])) {
        startOffset++;
      }
    }

    if (endContainer.nodeType === Node.TEXT_NODE) {
      const val = endContainer.textContent;
      while (endOffset > 0 && whitespaceRegex.test(val[endOffset - 1])) {
        endOffset--;
      }
    }

    try {
      const newRange = document.createRange();
      newRange.setStart(startContainer, startOffset);
      newRange.setEnd(endContainer, endOffset);
      return newRange;
    } catch (err) {
      return range;
    }
  }

  // Handle straight line highlighting by capturing page text selections
  function handleTextHighlightSelection(e) {
    if (activeTool !== "line-highlighter") return;

    const selection = window.getSelection();
    const selectedText = selection.toString();
    if (selectedText.length === 0) return;

    try {
      let range = selection.getRangeAt(0);
      range = trimRange(range);
      const rects = range.getClientRects();

      // Selected highlighter parameters or custom picker
      const swatch = document.querySelector('.wau-color-grid[data-type="highlight-line"] .wau-color-swatch.wau-selected');
      const customColorInput = document.getElementById("wau-line-highlighter-custom");
      const hexColor = swatch ? swatch.getAttribute("data-color") : (customColorInput ? customColorInput.value : "#eab308");
      const highlightColor = getRGBAColor(hexColor, 0.4);

      let addedAny = false;
      for (let i = 0; i < rects.length; i++) {
        const rect = rects[i];
        if (rect.width < 1 || rect.height < 1) continue;

        // Convert coordinates to document-absolute space
        const startX = rect.left + window.scrollX;
        const endX = rect.right + window.scrollX;
        const centerY = rect.top + rect.height / 2 + window.scrollY;

        annotations.push({
          type: "shape",
          shapeType: "line-highlighter",
          startX: startX,
          startY: centerY,
          endX: endX,
          endY: centerY,
          strokeColor: highlightColor,
          width: rect.height + 2
        });
        addedAny = true;
      }

      if (addedAny) {
        // Clear standard blue text selection overlay
        selection.removeAllRanges();
        
        // Reset redo stack
        redoStack = [];
        
        // Redraw and save
        redraw();
        saveStateDebounced();
      }
    } catch (err) {
      console.error("Selection highlight failed:", err);
    }
  }

  // --- CANVAS MOUSE / POINTER DRAW EVENTS ---
  function setupCanvasDrawEvents() {
    canvas.addEventListener("pointerdown", handlePointerDown);
    canvas.addEventListener("pointermove", handlePointerMove);
    canvas.addEventListener("pointerup", handlePointerUp);
    canvas.addEventListener("pointercancel", handlePointerUp);

    // Global pointer move listener to track eraser size circle
    document.addEventListener("pointermove", (e) => {
      if (!extensionActive || !eraserCursor) return;

      if (activeTool === "eraser" && !e.target.closest(".wau-toolbar") && !e.target.closest(".wau-popover")) {
        const sizeInput = document.getElementById("wau-eraser-size");
        const size = sizeInput ? parseInt(sizeInput.value) : 24;
        
        eraserCursor.style.width = size + "px";
        eraserCursor.style.height = size + "px";
        eraserCursor.style.left = (e.clientX + window.scrollX) + "px";
        eraserCursor.style.top = (e.clientY + window.scrollY) + "px";
        eraserCursor.style.display = "block";
      } else {
        eraserCursor.style.display = "none";
      }
    });

    document.addEventListener("pointerleave", () => {
      if (eraserCursor) eraserCursor.style.display = "none";
    });
  }

  function handlePointerDown(e) {
    if (activeTool === "interact" || e.button !== 0) return;

    isDrawing = true;
    
    // Compute absolute page coordinates (document coordinate system)
    const pageX = e.clientX + window.scrollX;
    const pageY = e.clientY + window.scrollY;

    startX = pageX;
    startY = pageY;

    if (activeTool === "pen" || activeTool === "temp-pen") {
      currentPath = {
        type: "path",
        points: [{ x: pageX, y: pageY }],
        color: strokeColor,
        width: strokeWidth,
        isEraser: false,
        isTemp: activeTool === "temp-pen"
      };
    } else if (activeTool === "highlighter" || activeTool === "temp-highlighter") {
      const brushSize = parseInt(document.getElementById("wau-highlighter-size").value);
      // Selected color in grid or custom picker
      const swatch = document.querySelector('.wau-color-grid[data-type="highlight"] .wau-color-swatch.wau-selected');
      const customColorInput = document.getElementById("wau-highlighter-custom");
      const hexColor = swatch ? swatch.getAttribute("data-color") : (customColorInput ? customColorInput.value : "#eab308");
      
      currentPath = {
        type: "path",
        points: [{ x: pageX, y: pageY }],
        color: getRGBAColor(hexColor, 0.4),
        width: brushSize,
        isEraser: false,
        isTemp: activeTool === "temp-highlighter"
      };
    } else if (activeTool === "eraser") {
      const size = parseInt(document.getElementById("wau-eraser-size").value);
      currentPath = {
        type: "path",
        points: [{ x: pageX, y: pageY }],
        color: "rgba(0,0,0,1)",
        width: size,
        isEraser: true
      };
    } else if (activeTool === "shapes") {
      currentPath = {
        type: "shape",
        shapeType: shapeType,
        startX: startX,
        startY: startY,
        endX: startX,
        endY: startY,
        strokeColor: strokeColor,
        fillColor: getRGBAColor(strokeColor, 0.12),
        width: strokeWidth
      };
    } else if (activeTool === "sticky") {
      isDrawing = false;
      const swatch = document.querySelector('.wau-color-grid[data-type="sticky-color"] .wau-color-swatch.wau-selected');
      const finalColor = swatch ? swatch.getAttribute("data-color") : stickyColor;
      
      createStickyNoteDOM({
        id: "sticky-" + Date.now(),
        x: pageX - 20, // offset slightly to put cursor near center top
        y: pageY - 10,
        text: "",
        color: finalColor,
        minimized: false
      });
      setTool("interact"); // revert to interact tool after placing note
      saveStateDebounced();
    } else if (activeTool === "textbox") {
      try {
        isDrawing = false;
        const swatch = document.querySelector('.wau-color-grid[data-type="textbox-color"] .wau-color-swatch.wau-selected');
        const customColorInput = document.getElementById("wau-textbox-color-custom");
        const finalColor = swatch ? swatch.getAttribute("data-color") : (customColorInput ? customColorInput.value : "#000000");
        const sizeVal = parseInt(document.getElementById("wau-textbox-size").value) || 16;
        
        createTextBoxDOM({
          id: "textbox-" + Date.now(),
          x: pageX - 10,
          y: pageY - 10,
          text: "",
          color: finalColor,
          size: sizeVal
        });
        setTool("interact"); // revert to interact tool after placing textbox
        saveStateDebounced();
      } catch (err) {
        showToast("Textbox placement failed: " + err.message);
        console.error(err);
      }
    }
  }

  function handlePointerMove(e) {
    if (!isDrawing || !currentPath) return;

    const pageX = e.clientX + window.scrollX;
    const pageY = e.clientY + window.scrollY;

    if (currentPath.type === "path") {
      currentPath.points.push({ x: pageX, y: pageY });
    } else if (currentPath.type === "shape") {
      currentPath.endX = pageX;
      currentPath.endY = pageY;
    }
    redraw();
  }

  function handlePointerUp() {
    if (!isDrawing) return;
    isDrawing = false;

    if (currentPath) {
      if (currentPath.isTemp) {
        currentPath.createdAt = Date.now();
        currentPath.opacity = 1.0;
        tempAnnotations.push(currentPath);
        currentPath = null;
        
        // Start animation loop if not running
        if (!animFrameId) {
          animFrameId = requestAnimationFrame(animateTempAnnotations);
        }
      } else {
        annotations.push(currentPath);
        redoStack = []; // reset redo stack on new action
        currentPath = null;
        saveStateDebounced();
      }
      redraw();
    }
  }

  // --- STICKY NOTES ENGINE ---
  function createStickyNoteDOM(noteData) {
    // Prevent duplicates
    if (document.getElementById(noteData.id)) return;

    const note = document.createElement("div");
    note.id = noteData.id;
    note.className = `wau-sticky-note wau-sticky-${noteData.color} ${noteData.minimized ? "wau-sticky-minimized" : ""}`;
    note.style.left = noteData.x + "px";
    note.style.top = noteData.y + "px";

    note.innerHTML = `
      <div class="wau-sticky-header">
        <!-- Pin icon for minimized state -->
        <svg class="wau-sticky-pin-icon" viewBox="0 0 24 24" style="display: ${noteData.minimized ? "block" : "none"};">
          <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>
        </svg>
        
        <!-- Controls -->
        <button class="wau-sticky-btn wau-sticky-min" title="Minimize/Maximize">
          <svg viewBox="0 0 24 24"><line x1="5" y1="12" x2="19" y2="12"/></svg>
        </button>
        <button class="wau-sticky-btn wau-sticky-del" title="Delete note">
          <svg viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div class="wau-sticky-body">
        <textarea class="wau-sticky-textarea" placeholder="Note...">${noteData.text}</textarea>
      </div>
      <div class="wau-sticky-footer">
        <div class="wau-sticky-colors">
          <div class="wau-sticky-color-dot" style="background-color: #fef08a;" data-color="yellow"></div>
          <div class="wau-sticky-color-dot" style="background-color: #bfdbfe;" data-color="blue"></div>
          <div class="wau-sticky-color-dot" style="background-color: #bbf7d0;" data-color="green"></div>
          <div class="wau-sticky-color-dot" style="background-color: #fbcfe8;" data-color="pink"></div>
        </div>
      </div>
    `;

    // Hook events
    const textarea = note.querySelector(".wau-sticky-textarea");
    const header = note.querySelector(".wau-sticky-header");
    const minBtn = note.querySelector(".wau-sticky-min");
    const delBtn = note.querySelector(".wau-sticky-del");
    const colorDots = note.querySelectorAll(".wau-sticky-color-dot");
    const pinIcon = note.querySelector(".wau-sticky-pin-icon");

    // Input events (saves note text changes)
    textarea.addEventListener("input", (e) => {
      const item = stickyNotes.find((n) => n.id === noteData.id);
      if (item) {
        item.text = e.target.value;
        saveStateDebounced();
      }
    });

    // Minimize event
    minBtn.addEventListener("click", () => {
      const isMin = note.classList.toggle("wau-sticky-minimized");
      const item = stickyNotes.find((n) => n.id === noteData.id);
      if (item) {
        item.minimized = isMin;
        saveStateDebounced();
      }
      pinIcon.style.display = isMin ? "block" : "none";
    });

    // Delete event
    delBtn.addEventListener("click", () => {
      note.remove();
      stickyNotes = stickyNotes.filter((n) => n.id !== noteData.id);
      saveStateDebounced();
    });

    // Set initial active color dot selection state
    colorDots.forEach((dot) => {
      if (dot.getAttribute("data-color") === noteData.color) {
        dot.classList.add("wau-selected");
      }
    });

    // Color swatches events
    colorDots.forEach((dot) => {
      dot.addEventListener("click", () => {
        const color = dot.getAttribute("data-color");
        
        // Update selected state class on dot elements
        colorDots.forEach((d) => d.classList.remove("wau-selected"));
        dot.classList.add("wau-selected");

        // Safely update background classes on the note
        note.classList.remove("wau-sticky-yellow", "wau-sticky-blue", "wau-sticky-green", "wau-sticky-pink");
        note.classList.add(`wau-sticky-${color}`);

        const item = stickyNotes.find((n) => n.id === noteData.id);
        if (item) {
          item.color = color;
          saveStateDebounced();
        }
      });
    });

    // Note dragging logic
    let isDraggingNote = false;
    let localStartX = 0, localStartY = 0;

    const dragStart = (e) => {
      if (e.target === textarea || e.target.closest(".wau-sticky-btn") || e.target.closest(".wau-sticky-color-dot")) {
        return;
      }
      isDraggingNote = true;
      note.classList.add("wau-dragging");
      
      // Store start click offsets relative to the element top-left
      const rect = note.getBoundingClientRect();
      localStartX = e.clientX - rect.left;
      localStartY = e.clientY - rect.top;
      
      document.addEventListener("mousemove", dragMove);
      document.addEventListener("mouseup", dragEnd);
      e.preventDefault();
    };

    const dragMove = (e) => {
      if (!isDraggingNote) return;
      
      // Calculate top/left in absolute page coordinates
      let left = e.clientX - localStartX + window.scrollX;
      let top = e.clientY - localStartY + window.scrollY;

      // Restrict notes within boundaries of page width
      left = Math.max(0, Math.min(left, document.documentElement.scrollWidth - 100));
      top = Math.max(0, top);

      note.style.left = left + "px";
      note.style.top = top + "px";
    };

    const dragEnd = (e) => {
      if (!isDraggingNote) return;
      isDraggingNote = false;
      note.classList.remove("wau-dragging");

      // Save position to state
      const item = stickyNotes.find((n) => n.id === noteData.id);
      if (item) {
        item.x = parseInt(note.style.left);
        item.y = parseInt(note.style.top);
        saveStateDebounced();
      }

      document.removeEventListener("mousemove", dragMove);
      document.removeEventListener("mouseup", dragEnd);
    };

    // Add drag listeners to header
    header.addEventListener("mousedown", dragStart);

    // Add note to DOM and memory list
    document.body.appendChild(note);
    if (!stickyNotes.some((n) => n.id === noteData.id)) {
      stickyNotes.push(noteData);
    }

    // Auto focus newly created sticky note textarea
    if (!noteData.text && !noteData.minimized) {
      setTimeout(() => {
        textarea.focus();
      }, 50);
    }
  }

  // --- TEXT BOX ENGINE ---
  function createTextBoxDOM(boxData) {
    try {
      // Prevent duplicates
      if (document.getElementById(boxData.id)) return;

      const container = document.createElement("div");
      container.id = boxData.id;
      container.className = "wau-textbox-container";
      container.style.left = boxData.x + "px";
      container.style.top = boxData.y + "px";

      container.innerHTML = `
        <div class="wau-textbox-toolbar">
          <div class="wau-textbox-drag-handle" title="Drag to move">
            <svg viewBox="0 0 24 24" width="12" height="12" style="fill: none; stroke: currentColor; stroke-width: 2;"><path d="M5 9h14M5 15h14" stroke-linecap="round"/></svg>
          </div>
          <select class="wau-textbox-size-select" title="Font Size">
            <option value="12">12px</option>
            <option value="14">14px</option>
            <option value="16">16px</option>
            <option value="18">18px</option>
            <option value="20">20px</option>
            <option value="24">24px</option>
            <option value="28">28px</option>
            <option value="32">32px</option>
            <option value="36">36px</option>
          </select>
          <input type="color" class="wau-textbox-color-picker" title="Text Color">
          <button class="wau-textbox-del-btn" title="Delete Text Box">
            <svg viewBox="0 0 24 24" width="12" height="12" style="fill: none; stroke: currentColor; stroke-width: 2;"><path d="M18 6L6 18M6 6l12 12" stroke-linecap="round"/></svg>
          </button>
        </div>
        <div class="wau-textbox-editor" contenteditable="true" placeholder="Type here..."></div>
      `;

      const editor = container.querySelector(".wau-textbox-editor");
      const dragHandle = container.querySelector(".wau-textbox-drag-handle");
      const sizeSelect = container.querySelector(".wau-textbox-size-select");
      const colorPicker = container.querySelector(".wau-textbox-color-picker");
      const delBtn = container.querySelector(".wau-textbox-del-btn");

      // Initialize values
      editor.innerText = boxData.text || "";
      editor.style.fontSize = boxData.size + "px";
      editor.style.color = boxData.color;
      sizeSelect.value = boxData.size.toString();
      colorPicker.value = boxData.color;

      // Focus / Blur classes to show/hide toolbar & border
      editor.addEventListener("focus", () => {
        container.classList.add("wau-focused");
      });
      editor.addEventListener("blur", () => {
        container.classList.remove("wau-focused");
        
        // Save content on blur
        const item = textBoxes.find((t) => t.id === boxData.id);
        if (item) {
          item.text = editor.innerText;
          saveStateDebounced();
        }
      });

      // Content updates
      editor.addEventListener("input", () => {
        const item = textBoxes.find((t) => t.id === boxData.id);
        if (item) {
          item.text = editor.innerText;
          saveStateDebounced();
        }
      });

      // Size changes
      sizeSelect.addEventListener("change", (e) => {
        const newSize = parseInt(e.target.value);
        editor.style.fontSize = newSize + "px";
        const item = textBoxes.find((t) => t.id === boxData.id);
        if (item) {
          item.size = newSize;
          saveStateDebounced();
        }
      });

      // Color changes
      colorPicker.addEventListener("input", (e) => {
        const newColor = e.target.value;
        editor.style.color = newColor;
        const item = textBoxes.find((t) => t.id === boxData.id);
        if (item) {
          item.color = newColor;
          saveStateDebounced();
        }
      });

      // Delete text box
      delBtn.addEventListener("click", () => {
        container.remove();
        textBoxes = textBoxes.filter((t) => t.id !== boxData.id);
        saveStateDebounced();
      });

      // Repositioning / Dragging logic
      let isDraggingBox = false;
      let localStartX = 0, localStartY = 0;

      const dragStart = (e) => {
        isDraggingBox = true;
        container.classList.add("wau-dragging");

        const rect = container.getBoundingClientRect();
        localStartX = e.clientX - rect.left;
        localStartY = e.clientY - rect.top;

        document.addEventListener("mousemove", dragMove);
        document.addEventListener("mouseup", dragEnd);
        e.preventDefault();
      };

      const dragMove = (e) => {
        if (!isDraggingBox) return;

        let left = e.clientX - localStartX + window.scrollX;
        let top = e.clientY - localStartY + window.scrollY;

        // Bound within scrollable document
        left = Math.max(0, Math.min(left, document.documentElement.scrollWidth - 100));
        top = Math.max(0, top);

        container.style.left = left + "px";
        container.style.top = top + "px";
      };

      const dragEnd = () => {
        if (!isDraggingBox) return;
        isDraggingBox = false;
        container.classList.remove("wau-dragging");

        // Save position to state
        const item = textBoxes.find((t) => t.id === boxData.id);
        if (item) {
          item.x = parseInt(container.style.left);
          item.y = parseInt(container.style.top);
          saveStateDebounced();
        }

        document.removeEventListener("mousemove", dragMove);
        document.removeEventListener("mouseup", dragEnd);
      };

      // Attach dragging listener to handle
      dragHandle.addEventListener("mousedown", dragStart);

      // Append to body and update state array
      document.body.appendChild(container);

      if (!textBoxes.some((t) => t.id === boxData.id)) {
        textBoxes.push(boxData);
      }

      // Auto focus on newly created text boxes so user can start typing right away
      if (!boxData.text) {
        setTimeout(() => {
          editor.focus();
        }, 50);
      }
    } catch (err) {
      showToast("TextBox creation failed: " + err.message);
      console.error(err);
    }
  }

  // --- ACTIONS (UNDO, REDO, CLEAR) ---
  function handleUndo() {
    if (annotations.length > 0) {
      const popped = annotations.pop();
      redoStack.push(popped);
      redraw();
      saveStateDebounced();
      showToast("Undone");
    }
  }

  function handleRedo() {
    if (redoStack.length > 0) {
      const popped = redoStack.pop();
      annotations.push(popped);
      redraw();
      saveStateDebounced();
      showToast("Redone");
    }
  }

  function handleClear() {
    if (confirm("Are you sure you want to clear all annotations and notes on this page?")) {
      annotations = [];
      redoStack = [];
      tempAnnotations = [];
      if (animFrameId) {
        cancelAnimationFrame(animFrameId);
        animFrameId = null;
      }
      
      // Remove all sticky notes DOM
      const noteElements = document.querySelectorAll(".wau-sticky-note");
      noteElements.forEach(n => n.remove());
      stickyNotes = [];

      // Remove all text boxes DOM
      const boxElements = document.querySelectorAll(".wau-textbox-container");
      boxElements.forEach(b => b.remove());
      textBoxes = [];

      // Clear Notes Panel
      notes = { content: "", takeaways: [] };
      document.getElementById("wau-notes-content").innerHTML = "";
      document.getElementById("wau-takeaway-list").innerHTML = "";
      updateTakeawayCount();

      redraw();
      saveStateDebounced();
      showToast("Cleared everything");
    }
  }

  // --- STORAGE & SYNCS ---
  function loadPageData() {
    const urlKey = window.location.href;
    chrome.storage.local.get([urlKey, "notesTheme"], (result) => {
      // Restore notes panel theme
      const theme = result.notesTheme || "dark";
      if (theme === "light" && sidebar) {
        sidebar.classList.add("wau-light-mode");
        sidebar.querySelector(".wau-theme-sun").style.display = "none";
        sidebar.querySelector(".wau-theme-moon").style.display = "block";
      }

      const savedData = result[urlKey];
      if (savedData) {
        annotations = savedData.annotations || [];
        stickyNotes = savedData.stickyNotes || [];
        textBoxes = savedData.textBoxes || [];
        notes = savedData.notes || { content: "", takeaways: [] };
        
        // Restore canvas
        redraw();

        // Restore sticky notes
        stickyNotes.forEach((note) => {
          createStickyNoteDOM(note);
        });

        // Restore text boxes
        textBoxes.forEach((box) => {
          createTextBoxDOM(box);
        });

        // Restore sidebar notes
        const notesContent = document.getElementById("wau-notes-content");
        if (notesContent) notesContent.innerHTML = notes.content || "";

        const takeawaysList = document.getElementById("wau-takeaway-list");
        if (takeawaysList) {
          takeawaysList.innerHTML = "";
          if (notes.takeaways && Array.isArray(notes.takeaways)) {
            notes.takeaways.forEach((takeaway) => {
              addTakeawayPoint(takeaway);
            });
          }
        }
        updateTakeawayCount();
      }
    });
  }

  function saveStateDebounced() {
    // Show syncing status
    const indicator = document.getElementById("wau-sync-indicator");
    const syncText = document.getElementById("wau-sync-text");
    if (indicator) {
      indicator.classList.add("wau-syncing");
      syncText.textContent = "Saving...";
    }

    if (saveDebounceTimeout) {
      clearTimeout(saveDebounceTimeout);
    }

    saveDebounceTimeout = setTimeout(() => {
      const urlKey = window.location.href;
      
      // Build clean JSON state
      const state = {
        annotations: annotations,
        stickyNotes: stickyNotes,
        textBoxes: textBoxes,
        notes: notes,
        updatedAt: Date.now(),
        title: document.title
      };

      chrome.storage.local.set({ [urlKey]: state }, () => {
        if (indicator) {
          indicator.classList.remove("wau-syncing");
          syncText.textContent = "Auto-saved";
        }
        
        // Also update popup history lists
        updateGlobalHistory(urlKey, state.title);
      });
    }, 500);
  }

  function updateGlobalHistory(url, title) {
    chrome.storage.local.get(["wau_history"], (result) => {
      let history = result.wau_history || [];
      // Remove matching URL and prepend to list to keep it as MRU
      history = history.filter((h) => h.url !== url);
      history.unshift({ url: url, title: title, timestamp: Date.now() });
      
      // Limit history to 100 entries
      if (history.length > 100) history.pop();
      chrome.storage.local.set({ wau_history: history });
    });
  }

  // --- DRAG ELEMENT HELPER ---
  function makeElementDraggable(elm, handle) {
    let pos1 = 0, pos2 = 0, pos3 = 0, pos4 = 0;
    
    const dragMouseDown = (e) => {
      e = e || window.event;
      // Get the mouse cursor position at startup:
      pos3 = e.clientX;
      pos4 = e.clientY;
      document.addEventListener("mouseup", closeDragElement);
      document.addEventListener("mousemove", elementDrag);
      e.preventDefault();
    };

    const elementDrag = (e) => {
      e = e || window.event;
      // Calculate the new cursor position:
      pos1 = pos3 - e.clientX;
      pos2 = pos4 - e.clientY;
      pos3 = e.clientX;
      pos4 = e.clientY;
      
      // Set the element's new position:
      let top = elm.offsetTop - pos2;
      let left = elm.offsetLeft - pos1;

      // Boundary locking (keep toolbar in viewport)
      const rect = elm.getBoundingClientRect();
      top = Math.max(10, Math.min(top, window.innerHeight - rect.height - 10));
      left = Math.max(10, Math.min(left, window.innerWidth - rect.width - 10));

      elm.style.top = top + "px";
      elm.style.left = left + "px";
      elm.style.bottom = "auto";
      elm.style.right = "auto";
    };

    const closeDragElement = () => {
      // Stop moving when mouse button is released:
      document.removeEventListener("mouseup", closeDragElement);
      document.removeEventListener("mousemove", elementDrag);
    };

    handle.addEventListener("mousedown", dragMouseDown);
  }

  // --- EXPORT OPERATIONS ---
  
  // Set toolbar, sidebar, and launcher display values
  function setUIElementsVisible(visible) {
    const displayVal = visible ? "" : "none";
    
    if (toolbar) toolbar.style.setProperty("display", displayVal, "important");
    if (launcher) launcher.style.setProperty("display", displayVal, "important");
    if (sidebar) sidebar.style.setProperty("display", displayVal, "important");

    // Hide close buttons/footers on sticky notes to keep exports clean!
    const stickies = document.querySelectorAll(".wau-sticky-note");
    stickies.forEach((s) => {
      const headerBtns = s.querySelectorAll(".wau-sticky-btn");
      const footer = s.querySelector(".wau-sticky-footer");
      
      headerBtns.forEach(btn => btn.style.setProperty("display", visible ? "" : "none", "important"));
      if (footer) footer.style.setProperty("display", visible ? "" : "none", "important");
    });

    // Hide inline textbox toolbars to keep exports clean!
    const textboxes = document.querySelectorAll(".wau-textbox-toolbar");
    textboxes.forEach((tb) => {
      tb.style.setProperty("display", visible ? "" : "none", "important");
    });

    // Remove borders on textbox containers during export
    const textboxContainers = document.querySelectorAll(".wau-textbox-container");
    textboxContainers.forEach((tc) => {
      if (!visible) {
        tc.style.setProperty("border-color", "transparent", "important");
        tc.style.setProperty("background", "transparent", "important");
      } else {
        tc.style.removeProperty("border-color");
        tc.style.removeProperty("background");
      }
    });
  }

  function downloadURI(uri, name) {
    const link = document.createElement("a");
    link.download = name;
    link.href = uri;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  // 1. Viewport screenshot (clean - hides toolbar/sidebar first!)
  function exportViewportScreenshot() {
    setUIElementsVisible(false);
    showToast("Capturing viewport...");
    
    // Give browser a short window to redraw the screen layout
    setTimeout(() => {
      chrome.runtime.sendMessage({ action: "captureVisibleTab" }, (response) => {
        setUIElementsVisible(true);
        closeAllPopovers();

        if (response && response.success && response.dataUrl) {
          downloadURI(response.dataUrl, `annotation_viewport_${Date.now()}.png`);
          showToast("Viewport screenshot exported!");
        } else {
          console.error("Capture failed:", response ? response.error : "No response");
          showToast("Failed to capture viewport screenshot.");
        }
      });
    }, 150);
  }

  // 1.5. Viewport page PDF (clean - hides toolbar/sidebar first, exports as PDF)
  function exportPagePDF() {
    const jsPDFClass = window.jspdf ? window.jspdf.jsPDF : null;
    if (!jsPDFClass) {
      showToast("jsPDF library loading error. Reload the page.");
      return;
    }

    setUIElementsVisible(false);
    showToast("Generating Page PDF...");

    setTimeout(() => {
      chrome.runtime.sendMessage({ action: "captureVisibleTab" }, (response) => {
        setUIElementsVisible(true);
        closeAllPopovers();

        if (!response || !response.success || !response.dataUrl) {
          showToast("Failed to compile PDF (Tab capture error).");
          return;
        }

        try {
          const imgData = response.dataUrl;
          const img = new Image();
          img.src = imgData;

          img.onload = () => {
            // Convert pixels to points (1 pixel = 0.75 point) for PDF dimensions
            const widthPt = img.width * 0.75;
            const heightPt = img.height * 0.75;

            // Initialize PDF with custom page size matching the image dimensions
            const doc = new jsPDFClass({
              orientation: widthPt > heightPt ? "l" : "p",
              unit: "pt",
              format: [widthPt, heightPt]
            });

            doc.addImage(imgData, "PNG", 0, 0, widthPt, heightPt);

            const filename = `annotation_page_${Date.now()}.pdf`;
            doc.save(filename);
            showToast("Page PDF exported!");
          };
        } catch (err) {
          console.error("Page PDF export failed:", err);
          showToast("Page PDF export failed.");
        }
      });
    }, 150);
  }

  // 2.2. Full page PDF (clean - hides toolbar/sidebar first, captures body with html2canvas, exports as PDF)
  async function exportFullPagePDF() {
    const jsPDFClass = window.jspdf ? window.jspdf.jsPDF : null;
    if (!jsPDFClass) {
      showToast("jsPDF library loading error. Reload the page.");
      return;
    }

    setUIElementsVisible(false);
    if (canvas) canvas.style.setProperty("display", "none", "important");
    closeAllPopovers();
    showToast("Generating Full Page PDF (may take a moment)...");

    await new Promise((resolve) => setTimeout(resolve, 200));

    try {
      // Capture the entire document body using html2canvas
      const pageCanvas = await html2canvas(document.body, {
        useCORS: true,
        allowTaint: true,
        scrollX: 0,
        scrollY: 0,
        x: 0,
        y: 0,
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
        scale: 1, // Prevent massive resolution on high-DPI/retina displays
        backgroundColor: "#ffffff", // Prevents transparent spots from rendering as black in JPEG
        logging: false
      });

      const imgData = pageCanvas.toDataURL("image/jpeg", 0.75); // Lossy JPEG compression (75% quality)
      
      // Convert pixels to points (1 pixel = 0.75 point) for PDF dimensions
      const widthPt = pageCanvas.width * 0.75;
      const heightPt = pageCanvas.height * 0.75;

      // Initialize PDF with custom page size matching the full page dimensions
      const doc = new jsPDFClass({
        orientation: widthPt > heightPt ? "l" : "p",
        unit: "pt",
        format: [widthPt, heightPt]
      });

      doc.addImage(imgData, "JPEG", 0, 0, widthPt, heightPt);

      const filename = `annotation_fullpage_${Date.now()}.pdf`;
      doc.save(filename);
      showToast("Full Page PDF exported!");
    } catch (err) {
      console.error("Full Page PDF export failed:", err);
      showToast("Full Page PDF export failed.");
    } finally {
      if (canvas) canvas.style.removeProperty("display");
      setUIElementsVisible(true);
    }
  }

  // 2.3. Export Annotated Full Page (PDF) - captures full page and overlays drawings/shapes
  async function exportAnnotatedFullPagePDF() {
    const jsPDFClass = window.jspdf ? window.jspdf.jsPDF : null;
    if (!jsPDFClass) {
      showToast("jsPDF library loading error. Reload the page.");
      return;
    }

    setUIElementsVisible(false);
    if (canvas) canvas.style.setProperty("display", "none", "important");
    closeAllPopovers();
    showToast("Generating Annotated Full Page PDF (may take a moment)...");

    await new Promise((resolve) => setTimeout(resolve, 200));

    try {
      // Capture the entire document body using html2canvas
      const pageCanvas = await html2canvas(document.body, {
        useCORS: true,
        allowTaint: true,
        scrollX: 0,
        scrollY: 0,
        x: 0,
        y: 0,
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
        scale: 1, // Prevent massive resolution on high-DPI/retina displays
        backgroundColor: "#ffffff", // Prevents transparent spots from rendering as black in JPEG
        logging: false
      });

      // Overlay all drawing annotations onto the pageCanvas
      const pageCtx = pageCanvas.getContext("2d");
      if (pageCtx) {
        for (let i = 0; i < annotations.length; i++) {
          const entry = annotations[i];
          if (entry.type === "path") {
            drawVectorPath(entry, pageCtx);
          } else if (entry.type === "shape") {
            drawVectorShape(entry, pageCtx);
          }
        }
      }

      const imgData = pageCanvas.toDataURL("image/jpeg", 0.75); // Lossy JPEG compression (75% quality)
      
      // Convert pixels to points (1 pixel = 0.75 point) for PDF dimensions
      const widthPt = pageCanvas.width * 0.75;
      const heightPt = pageCanvas.height * 0.75;

      // Initialize PDF with custom page size matching the full page dimensions
      const doc = new jsPDFClass({
        orientation: widthPt > heightPt ? "l" : "p",
        unit: "pt",
        format: [widthPt, heightPt]
      });

      doc.addImage(imgData, "JPEG", 0, 0, widthPt, heightPt);

      const filename = `annotation_annotated_fullpage_${Date.now()}.pdf`;
      doc.save(filename);
      showToast("Annotated Full Page PDF exported!");
    } catch (err) {
      console.error("Annotated Full Page PDF export failed:", err);
      showToast("Annotated Full Page PDF export failed.");
    } finally {
      if (canvas) canvas.style.removeProperty("display");
      setUIElementsVisible(true);
    }
  }

  // 2. Full Page screenshot (using html2canvas - clean)
  async function exportFullPageScreenshot() {
    setUIElementsVisible(false);
    if (canvas) canvas.style.setProperty("display", "none", "important");
    closeAllPopovers();
    showToast("Generating full-page capture (may take a moment)...");

    await new Promise((resolve) => setTimeout(resolve, 200));

    try {
      // Capture the entire document body using html2canvas
      const pageCanvas = await html2canvas(document.body, {
        useCORS: true,
        allowTaint: true,
        scrollX: 0,
        scrollY: 0,
        x: 0,
        y: 0,
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
        scale: 1, // Prevent massive resolution on high-DPI/retina displays
        backgroundColor: "#ffffff",
        logging: false
      });

      const dataUrl = pageCanvas.toDataURL("image/png");
      downloadURI(dataUrl, `annotation_fullpage_${Date.now()}.png`);
      showToast("Full page screenshot exported!");
    } catch (err) {
      console.error("Full page capture failed:", err);
      showToast("Export failed. Try Viewport Capture.");
    } finally {
      if (canvas) canvas.style.removeProperty("display");
      setUIElementsVisible(true);
    }
  }

  // Helper to strip HTML tags and convert simple rich formatting to plain text for PDF export
  function convertHtmlToPlainText(html) {
    if (!html) return "";
    const tempDiv = document.createElement("div");
    tempDiv.innerHTML = html;
    
    // Format headers
    tempDiv.querySelectorAll("h1, h2, h3, h4, h5, h6").forEach((heading) => {
      heading.replaceWith("\n" + heading.innerText.toUpperCase() + "\n");
    });

    // Format code blocks
    tempDiv.querySelectorAll("pre").forEach((pre) => {
      const codeText = pre.querySelector("code") ? pre.querySelector("code").innerText : pre.innerText;
      pre.replaceWith("\n[CODE BLOCK]\n" + codeText.trim() + "\n[END CODE BLOCK]\n");
    });

    // Format images
    tempDiv.querySelectorAll("img").forEach((img) => {
      img.replaceWith("\n[ATTACHED IMAGE]\n");
    });

    // Format linebreaks
    tempDiv.querySelectorAll("br").forEach((br) => {
      br.replaceWith("\n");
    });

    // Format paragraphs
    tempDiv.querySelectorAll("p").forEach((p) => {
      p.replaceWith(p.innerHTML + "\n");
    });

    return tempDiv.textContent || tempDiv.innerText || "";
  }

  // Helper to convert editor rich HTML formatting back to standard markdown syntax
  function convertHtmlToMarkdown(html) {
    if (!html) return "";
    const tempDiv = document.createElement("div");
    tempDiv.innerHTML = html;

    // Format code blocks
    tempDiv.querySelectorAll("pre").forEach((pre) => {
      const codeText = pre.querySelector("code") ? pre.querySelector("code").innerText : pre.innerText;
      pre.replaceWith("\n```\n" + codeText.trim() + "\n```\n\n");
    });

    // Format headings
    tempDiv.querySelectorAll("h1, h2, h3, h4, h5, h6").forEach((heading) => {
      const level = heading.tagName.substring(1);
      const hashes = "#".repeat(parseInt(level));
      heading.replaceWith("\n" + hashes + " " + heading.innerText.trim() + "\n\n");
    });

    // Format linebreaks
    tempDiv.querySelectorAll("br").forEach((br) => {
      br.replaceWith("\n");
    });

    // Format images
    tempDiv.querySelectorAll("img").forEach((img) => {
      const src = img.getAttribute("src") || "";
      img.replaceWith(`\n![Attached Image](${src})\n\n`);
    });

    let text = tempDiv.innerHTML;
    // Replace bold tags
    text = text.replace(/<(strong|b)>(.*?)<\/\1>/gi, "**$2**");
    // Replace italic tags
    text = text.replace(/<(em|i)>(.*?)<\/\1>/gi, "*$2*");
    // Replace underline tags
    text = text.replace(/<u>(.*?)<\/u>/gi, "_$1_");

    const finalDiv = document.createElement("div");
    finalDiv.innerHTML = text;
    
    // Return formatted markdown string with cleaned excess spacing
    return finalDiv.innerText.replace(/\n{3,}/g, "\n\n").trim();
  }

  // Helper to export ONLY notes (Takeaways + Detailed Notes) to PDF
  // Helper to sanitize note contents for PDF: removes background highlights from code and pre blocks
  function cleanHtmlContent(html) {
    if (!html) return "";
    const temp = document.createElement("div");
    temp.innerHTML = html;
    
    // Select all code, pre, and their child elements (like spans) and strip background colors
    temp.querySelectorAll("code, pre, code *, pre *").forEach((el) => {
      el.style.backgroundColor = "transparent";
      el.style.background = "transparent";
      el.style.backgroundImage = "none";
      el.style.boxShadow = "none";
      el.style.textShadow = "none";
    });
    
    return temp.innerHTML;
  }

  // Helper to render HTML content to a canvas using a clean, isolated iframe (very fast & prevents host style bleeding)
  async function renderHtmlToCanvas(htmlContent, isLight) {
    return new Promise(async (resolve, reject) => {
      try {
        const iframe = document.createElement("iframe");
        iframe.style.position = "absolute";
        iframe.style.left = "-9999px";
        iframe.style.top = "0";
        iframe.style.width = "750px";
        iframe.style.height = "1px";
        iframe.style.border = "none";
        document.body.appendChild(iframe);

        const iframeDoc = iframe.contentDocument || iframe.contentWindow.document;

        // Fetch extension content.css content
        let cssText = "";
        try {
          const cssUrl = chrome.runtime.getURL("content.css");
          const response = await fetch(cssUrl);
          cssText = await response.text();
        } catch (cssErr) {
          console.warn("Failed to fetch content.css, falling back to document.styleSheets:", cssErr);
          try {
            for (let i = 0; i < document.styleSheets.length; i++) {
              const sheet = document.styleSheets[i];
              if (sheet.href && sheet.href.includes("content.css")) {
                const rules = sheet.cssRules || sheet.rules;
                for (let j = 0; j < rules.length; j++) {
                  cssText += rules[j].cssText + "\n";
                }
                break;
              }
            }
          } catch (styleSheetsErr) {
            console.error("Failed to parse document.styleSheets:", styleSheetsErr);
          }
        }

        // Write content into iframe
        iframeDoc.open();
        iframeDoc.write(`
          <!DOCTYPE html>
          <html>
          <head>
            <style>
              ${cssText}
              body {
                margin: 0;
                padding: 0;
                background-color: ${isLight ? "#ffffff" : "#121218"};
              }
            </style>
          </head>
          <body>
            ${htmlContent}
          </body>
          </html>
        `);
        iframeDoc.close();

        // Wait for fonts/styles/images to load
        await new Promise((r) => setTimeout(r, 100));

        // Adjust iframe height to fit its contents fully
        const body = iframeDoc.body;
        const html = iframeDoc.documentElement;
        const height = Math.max(
          body.scrollHeight,
          body.offsetHeight,
          html.clientHeight,
          html.scrollHeight,
          html.offsetHeight
        );
        iframe.style.height = height + "px";

        // Render using html2canvas
        const canvas = await html2canvas(body, {
          useCORS: true,
          allowTaint: true,
          scale: 2, // High resolution
          backgroundColor: isLight ? "#ffffff" : "#121218",
          logging: false,
          width: 750,
          height: height
        });

        // Clean up
        iframe.remove();
        resolve(canvas);
      } catch (err) {
        reject(err);
      }
    });
  }

  // Helper to export ONLY notes (Takeaways + Detailed Notes) to PDF
  async function exportNotesPDF() {
    const jsPDFClass = window.jspdf ? window.jspdf.jsPDF : null;
    if (!jsPDFClass) {
      showToast("jsPDF library loading error. Reload the page.");
      return;
    }

    const isLight = sidebar.classList.contains("wau-light-mode");
    showToast("Generating notes PDF...");

    try {
      const escapeHtml = (text) => {
        return text
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;")
          .replace(/'/g, "&#039;");
      };

      const escapedTitle = escapeHtml(document.title);
      const escapedUrl = escapeHtml(window.location.href);
      const cleanedContent = cleanHtmlContent(notes.content);
      
      const themeClass = isLight ? "wau-sidebar wau-light-mode" : "wau-sidebar";
      const htmlContent = `
        <div class="wau-reset" style="padding: 40px; box-sizing: border-box; width: 750px;">
          <div class="${themeClass}" style="background: transparent !important; box-shadow: none !important; border: none !important; position: static !important; width: 100% !important; height: auto !important; padding: 0 !important; display: flex !important; flex-direction: column !important;">
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; padding: 0 10px 10px 10px;">
              <!-- Header Title -->
              <div style="font-size: 24px; font-weight: bold; color: ${isLight ? '#18181b' : '#ffffff'}; margin-bottom: 8px;">Study Notes: ${escapedTitle}</div>
              <!-- Metadata -->
              <div style="font-size: 11px; color: ${isLight ? '#71717a' : '#a1a1aa'}; line-height: 1.4; margin-bottom: 15px;">
                <div><strong>URL:</strong> ${escapedUrl}</div>
                <div><strong>Date:</strong> ${new Date().toLocaleString()}</div>
              </div>
              <hr style="border: 0; border-top: 1px solid ${isLight ? '#e4e4e7' : 'rgba(255,255,255,0.08)'}; margin: 15px 0;" />
              
              <!-- Key Takeaways -->
              ${notes.takeaways && notes.takeaways.length > 0 && notes.takeaways.some(pt => pt.trim()) ? `
                <div style="font-size: 15px; font-weight: bold; color: #6366f1; margin-bottom: 10px; text-transform: uppercase; letter-spacing: 0.05em;">Key Takeaways</div>
                <ul style="margin: 0 0 25px 0; padding-left: 20px; color: ${isLight ? '#18181b' : '#e4e4e7'}; font-size: 13px; line-height: 1.6;">
                  ${notes.takeaways.map(pt => pt.trim() ? `<li>${escapeHtml(pt)}</li>` : '').join('')}
                </ul>
              ` : ''}

              <!-- Detailed Notes -->
              ${notes.content && notes.content.trim() ? `
                <div style="font-size: 15px; font-weight: bold; color: #6366f1; margin-bottom: 10px; text-transform: uppercase; letter-spacing: 0.05em;">Detailed Notes</div>
                <div class="wau-notes-editable" style="min-height: 0 !important; max-height: none !important; padding: 0 !important; font-size: 13px !important; color: ${isLight ? '#18181b' : '#e4e4e7'} !important; background-color: transparent !important;">
                  ${cleanedContent}
                </div>
              ` : ''}
            </div>
          </div>
        </div>
      `;

      // Render container to canvas using isolated renderHtmlToCanvas
      const notesCanvas = await renderHtmlToCanvas(htmlContent, isLight);

      // Calculate pagination metrics (A4 aspect ratio: 210mm x 297mm)
      const doc = new jsPDFClass({
        orientation: "portrait",
        unit: "mm",
        format: "a4"
      });

      const pageWidth = 210;
      const pageHeight = 297;
      const canvasWidth = notesCanvas.width;
      const canvasHeight = notesCanvas.height;

      // Ratio of height to width in the PDF document space
      const pdfHeight = (canvasHeight * pageWidth) / canvasWidth;

      const usableHeightPerPage = pageHeight - 15; // 282mm
      const totalPages = Math.ceil(pdfHeight / usableHeightPerPage) || 1;

      let heightLeft = pdfHeight;
      let position = 0;
      let pageNum = 1;
      const imgData = notesCanvas.toDataURL("image/png");

      // Loop to slice canvas into A4 pages
      while (heightLeft > 0) {
        if (pageNum > 1) {
          doc.addPage();
          position = -((pageNum - 1) * usableHeightPerPage);
        }

        doc.addImage(imgData, "PNG", 0, position, pageWidth, pdfHeight, undefined, "FAST");

        // Draw cover rectangle over footer area (bottom 15mm)
        doc.setFillColor(isLight ? 255 : 18, isLight ? 255 : 18, isLight ? 255 : 24);
        doc.rect(0, pageHeight - 15, pageWidth, 15, "F");

        // Draw Footer text
        doc.setFontSize(9);
        doc.setTextColor(156, 163, 175);
        doc.text("Generated by Web Annotator Ultra", 15, pageHeight - 8);
        doc.text(`Page ${pageNum} of ${totalPages}`, pageWidth - 15 - 20, pageHeight - 8);

        heightLeft -= usableHeightPerPage;
        pageNum++;
      }

      // Save the generated PDF
      doc.save(`study_notes_${Date.now()}.pdf`);
      showToast("Notes PDF exported!");
    } catch (err) {
      console.error("Notes PDF export failed:", err);
      showToast("Notes PDF export failed.");
    }
  }

  // 3. Export PDF Report (Cover + screenshot + notes)
  function exportPDFReport() {
    const jsPDFClass = window.jspdf ? window.jspdf.jsPDF : null;
    if (!jsPDFClass) {
      showToast("jsPDF library loading error. Reload the page.");
      return;
    }

    setUIElementsVisible(false);
    closeAllPopovers();
    showToast("Compiling PDF report...");

    setTimeout(() => {
      chrome.runtime.sendMessage({ action: "captureVisibleTab" }, async (response) => {
        setUIElementsVisible(true);

        if (!response || !response.success || !response.dataUrl) {
          showToast("Failed to compile PDF (Tab capture error).");
          return;
        }

        try {
          const imgData = response.dataUrl;

          // Initialize PDF (A4 format: 210mm x 297mm)
          const doc = new jsPDFClass({
            orientation: "p",
            unit: "mm",
            format: "a4"
          });

          // Page size and spacing
          const pageWidth = 210;
          const pageHeight = 297;
          const margin = 20;
          const contentWidth = pageWidth - (margin * 2);

          // ----------------------------------------------------
          // PAGE 1: TITLE & COVER DETAILS + VIEWPORT SCREENSHOT
          // ----------------------------------------------------
          
          // Header Bar
          doc.setFillColor(99, 102, 241); // indigo
          doc.rect(0, 0, pageWidth, 40, "F");

          // Header Text
          doc.setTextColor(255, 255, 255);
          doc.setFont("helvetica", "bold");
          doc.setFontSize(22);
          doc.text("Web Study Annotation Report", margin, 26);

          // Meta Information Box
          doc.setTextColor(55, 65, 81); // charcoal
          doc.setFontSize(10);
          doc.setFont("helvetica", "normal");
          
          let curY = 55;
          doc.setFont("helvetica", "bold");
          doc.text("Page Title:", margin, curY);
          doc.setFont("helvetica", "normal");
          
          // Wrap title if long
          const splitTitle = doc.splitTextToSize(document.title, contentWidth - 30);
          doc.text(splitTitle, margin + 30, curY);
          curY += (splitTitle.length * 5) + 2;

          doc.setFont("helvetica", "bold");
          doc.text("URL:", margin, curY);
          doc.setFont("helvetica", "normal");
          doc.text(window.location.href, margin + 30, curY);
          curY += 7;

          doc.setFont("helvetica", "bold");
          doc.text("Date Taken:", margin, curY);
          doc.setFont("helvetica", "normal");
          doc.text(new Date().toLocaleString(), margin + 30, curY);
          curY += 7;

          doc.setFont("helvetica", "bold");
          doc.text("Summary:", margin, curY);
          doc.setFont("helvetica", "normal");
          doc.text(`${annotations.length} canvas annotations, ${stickyNotes.length} sticky notes, ${textBoxes.length} text boxes placed`, margin + 30, curY);
          curY += 15;

          // Draw Divider line
          doc.setDrawColor(229, 231, 235);
          doc.line(margin, curY, pageWidth - margin, curY);
          curY += 12;

          // SECTION: Screen Capture
          doc.setFont("helvetica", "bold");
          doc.setFontSize(14);
          doc.setTextColor(31, 41, 55);
          doc.text("Annotated Webpage Screenshot", margin, curY);
          curY += 8;

          // Compute Screenshot display size fitting Page 1
          const maxImgHeight = 130;
          const img = new Image();
          img.src = imgData;

          img.onload = async () => {
            const aspect = img.width / img.height;
            let displayW = contentWidth;
            let displayH = contentWidth / aspect;

            if (displayH > maxImgHeight) {
              displayH = maxImgHeight;
              displayW = maxImgHeight * aspect;
            }

            // Center image
            const imageX = margin + (contentWidth - displayW) / 2;
            doc.addImage(imgData, "PNG", imageX, curY, displayW, displayH);
            
            // Footer Page 1
            doc.setFontSize(9);
            doc.setTextColor(156, 163, 175);
            doc.text("Generated by Web Annotator Ultra", margin, pageHeight - 12);
            
            let notesImgData = null;
            let notesCanvasHeight = 0;
            let notesCanvasWidth = 0;
            const isLight = sidebar.classList.contains("wau-light-mode");

            const hasNotes = ((notes.takeaways && notes.takeaways.length > 0 && notes.takeaways.some(pt => pt.trim())) || (notes.content && notes.content.trim()));

            if (hasNotes) {
              try {
                const escapeHtml = (text) => {
                  return text
                    .replace(/&/g, "&amp;")
                    .replace(/</g, "&lt;")
                    .replace(/>/g, "&gt;")
                    .replace(/"/g, "&quot;")
                    .replace(/'/g, "&#039;");
                };

                const cleanedContent = cleanHtmlContent(notes.content);
                const themeClass = isLight ? "wau-sidebar wau-light-mode" : "wau-sidebar";
                const htmlContent = `
                  <div class="wau-reset" style="padding: 20px 40px; box-sizing: border-box; width: 750px;">
                    <div class="${themeClass}" style="background: transparent !important; box-shadow: none !important; border: none !important; position: static !important; width: 100% !important; height: auto !important; padding: 0 !important; display: flex !important; flex-direction: column !important;">
                      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
                        <!-- Key Takeaways -->
                        ${notes.takeaways && notes.takeaways.length > 0 && notes.takeaways.some(pt => pt.trim()) ? `
                          <div style="font-size: 15px; font-weight: bold; color: #6366f1; margin-bottom: 10px; text-transform: uppercase; letter-spacing: 0.05em;">Key Takeaways</div>
                          <ul style="margin: 0 0 25px 0; padding-left: 20px; color: ${isLight ? '#18181b' : '#e4e4e7'}; font-size: 13px; line-height: 1.6;">
                            ${notes.takeaways.map(pt => pt.trim() ? `<li>${escapeHtml(pt)}</li>` : '').join('')}
                          </ul>
                        ` : ''}

                        <!-- Detailed Notes -->
                        ${notes.content && notes.content.trim() ? `
                          <div style="font-size: 15px; font-weight: bold; color: #6366f1; margin-bottom: 10px; text-transform: uppercase; letter-spacing: 0.05em;">Detailed Notes</div>
                          <div class="wau-notes-editable" style="min-height: 0 !important; max-height: none !important; padding: 0 !important; font-size: 13px !important; color: ${isLight ? '#18181b' : '#e4e4e7'} !important; background-color: transparent !important;">
                            ${cleanedContent}
                          </div>
                        ` : ''}
                      </div>
                    </div>
                  </div>
                `;

                const canvas = await renderHtmlToCanvas(htmlContent, isLight);
                notesImgData = canvas.toDataURL("image/png");
                notesCanvasWidth = canvas.width;
                notesCanvasHeight = canvas.height;
              } catch (err) {
                console.error("Failed to pre-render notes canvas:", err);
              }
            }

            const pdfWidth = pageWidth - (margin * 2); // 170mm
            const firstPageMaxHeight = pageHeight - 30 - 15; // 252mm
            let totalPages = 1;
            let notesPdfHeight = 0;

            if (notesImgData) {
              notesPdfHeight = (notesCanvasHeight * pdfWidth) / notesCanvasWidth;
              const notesPages = Math.ceil(notesPdfHeight / firstPageMaxHeight);
              totalPages = 1 + (notesPages > 0 ? notesPages : 1);
            } else {
              totalPages = 2; // page 1 + page 2 (fallback "no notes")
            }

            doc.text(`Page 1 of ${totalPages}`, pageWidth - margin - 15, pageHeight - 12);

            // ----------------------------------------------------
            // PAGE 2+: USER STUDY NOTES & SUMMARY
            // ----------------------------------------------------
            doc.addPage();

            // Page 2 Header
            doc.setFillColor(31, 41, 55); // Dark Charcoal header
            doc.rect(0, 0, pageWidth, 24, "F");
            doc.setTextColor(255, 255, 255);
            doc.setFont("helvetica", "bold");
            doc.setFontSize(14);
            doc.text("Study Notes & Key Takeaways", margin, 16);

            if (notesImgData) {
              let heightLeft = notesPdfHeight;
              let position = 30; // start drawing notes at y = 30
              let pageNum = 2;
              let isFirstPageOfNotes = true;

              while (heightLeft > 0) {
                if (!isFirstPageOfNotes) {
                  doc.addPage();
                  position = 30 - (pageNum - 2) * firstPageMaxHeight;
                }

                // Draw the notes image
                doc.addImage(notesImgData, "PNG", margin, position, pdfWidth, notesPdfHeight, undefined, "FAST");

                // Draw a rectangle over the header area to cover top overflow (on pages after the first notes page)
                if (!isFirstPageOfNotes) {
                  doc.setFillColor(isLight ? 255 : 18, isLight ? 255 : 18, isLight ? 255 : 24); // theme background
                  doc.rect(0, 0, pageWidth, 30, "F");

                  // Draw Header on top of cover-up
                  doc.setFillColor(31, 41, 55);
                  doc.rect(0, 0, pageWidth, 24, "F");
                  doc.setTextColor(255, 255, 255);
                  doc.setFont("helvetica", "bold");
                  doc.setFontSize(14);
                  doc.text("Study Notes (Continued)", margin, 16);
                }

                // Draw a rectangle over the footer area to cover bottom overflow
                doc.setFillColor(isLight ? 255 : 18, isLight ? 255 : 18, isLight ? 255 : 24);
                doc.rect(0, pageHeight - 15, pageWidth, 15, "F");

                // Draw Footer text
                doc.setFontSize(9);
                doc.setTextColor(156, 163, 175);
                doc.text("Generated by Web Annotator Ultra", margin, pageHeight - 12);
                doc.text(`Page ${pageNum} of ${totalPages}`, pageWidth - margin - 15, pageHeight - 12);

                heightLeft -= firstPageMaxHeight;
                pageNum++;
                isFirstPageOfNotes = false;
              }
            } else {
              // No notes taken fallback info text
              doc.setFontSize(11);
              doc.setFont("helvetica", "italic");
              doc.setTextColor(156, 163, 175);
              doc.text("No study notes captured for this site.", margin, 38);

              // Draw a rectangle over the footer area to cover bottom overflow
              doc.setFillColor(isLight ? 255 : 18, isLight ? 255 : 18, isLight ? 255 : 24);
              doc.rect(0, pageHeight - 15, pageWidth, 15, "F");

              // Footer Page 2
              doc.setFontSize(9);
              doc.setTextColor(156, 163, 175);
              doc.text("Generated by Web Annotator Ultra", margin, pageHeight - 12);
              doc.text(`Page 2 of 2`, pageWidth - margin - 15, pageHeight - 12);
            }

            // Save the compiled PDF document
            const filename = `study_report_${document.title.substring(0, 15).replace(/[^a-zA-Z0-9]/g, "_")}_${Date.now()}.pdf`;
            doc.save(filename);
            showToast("PDF report successfully downloaded!");
          };

        } catch (err) {
          console.error("PDF generation error:", err);
          showToast("Failed to compile PDF report.");
        }
      });
    }, 150);
  }

  // 4. Export Notes as Markdown document (.md)
  function exportNotesMarkdown() {
    let md = `# Study Notes: ${document.title}\n`;
    md += `**URL:** ${window.location.href}\n`;
    md += `**Date:** ${new Date().toLocaleString()}\n\n`;

    if (notes.takeaways && notes.takeaways.length > 0) {
      md += `## Key Takeaways\n`;
      notes.takeaways.forEach((point) => {
        if (point.trim()) {
          md += `- ${point}\n`;
        }
      });
      md += `\n`;
    }

    if (notes.content && notes.content.trim()) {
      md += `## Detailed Annotations & Notes\n`;
      const markdownNotes = convertHtmlToMarkdown(notes.content);
      md += `${markdownNotes}\n\n`;
    }

    if (stickyNotes && stickyNotes.length > 0) {
      md += `## Inline Sticky Notes (${stickyNotes.length})\n`;
      stickyNotes.forEach((n, idx) => {
        md += `### Sticky Note #${idx + 1}\n`;
        md += `- **Position:** X: ${n.x}px, Y: ${n.y}px\n`;
        md += `- **Color:** ${n.color}\n`;
        md += `- **Content:** ${n.text || "(empty)"}\n\n`;
      });
    }

    if (textBoxes && textBoxes.length > 0) {
      md += `## Inline Text Boxes (${textBoxes.length})\n`;
      textBoxes.forEach((b, idx) => {
        md += `### Text Box #${idx + 1}\n`;
        md += `- **Position:** X: ${b.x}px, Y: ${b.y}px\n`;
        md += `- **Text Size:** ${b.size}px\n`;
        md += `- **Text Color:** ${b.color}\n`;
        md += `- **Content:** ${b.text || "(empty)"}\n\n`;
      });
    }

    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const blobUrl = URL.createObjectURL(blob);
    const filename = `notes_${document.title.substring(0, 15).replace(/[^a-zA-Z0-9]/g, "_")}_${Date.now()}.md`;
    downloadURI(blobUrl, filename);
    URL.revokeObjectURL(blobUrl);
    showToast("Notes exported as Markdown!");
    closeAllPopovers();
  }

  // --- TOAST NOTIFICATIONS ---
  function showToast(message) {
    const toast = document.querySelector(".wau-toast");
    if (!toast) return;
    
    toast.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
      <span>${message}</span>
    `;
    toast.classList.add("wau-toast-show");
    
    setTimeout(() => {
      toast.classList.remove("wau-toast-show");
    }, 2500);
  }

  // Listen for messages from popup
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === "toggleState") {
      extensionActive = !!message.active;
      if (extensionActive) {
        enableAnnotator();
      } else {
        disableAnnotator();
      }
      sendResponse({ success: true });
    } else if (message.action === "clearAllData") {
      annotations = [];
      redoStack = [];
      
      const noteElements = document.querySelectorAll(".wau-sticky-note");
      noteElements.forEach(n => n.remove());
      stickyNotes = [];

      const boxElements = document.querySelectorAll(".wau-textbox-container");
      boxElements.forEach(b => b.remove());
      textBoxes = [];

      notes = { content: "", takeaways: [] };
      const notesContent = document.getElementById("wau-notes-content");
      if (notesContent) notesContent.innerHTML = "";
      const takeawayList = document.getElementById("wau-takeaway-list");
      if (takeawayList) takeawayList.innerHTML = "";
      updateTakeawayCount();

      redraw();
      showToast("Data cleared");
      sendResponse({ success: true });
    }
  });

  // Listen for storage changes from other tabs/popups
  chrome.storage.onChanged.addListener((changes, namespace) => {
    if (changes.extensionActive) {
      const activeVal = !!changes.extensionActive.newValue;
      if (activeVal !== extensionActive) {
        extensionActive = activeVal;
        if (extensionActive) {
          enableAnnotator();
        } else {
          disableAnnotator();
        }
      }
    }
  });

  // Start initialization
  init();
})();

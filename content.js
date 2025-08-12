// content.js - 内容脚本

class ContentCleaner {
  constructor() {
    this.isEnabled = false; // 默认为false，等待设置加载
    this.rules = [];
    this.settings = {};
    this.stats = {
      elementsRemoved: 0,
      elementsHidden: 0,
      rulesApplied: 0,
    };
    this.observer = null;
    this.processedElements = new WeakSet(); // 记录已处理的元素
    this.domain = this.extractDomain(window.location.href);

    // 纯净复制功能相关
    this.cleanCopyEnabled = false;
    this.originalCopyHandlers = new Map();

    this.init();
  }

  async init() {
    try {
      this.log("开始初始化网站净化插件...");
      // 首先设置消息监听器，确保能接收设置变化
      this.setupMessageListener();

      // 获取设置和规则
      await this.loadSettings();
      this.log("设置加载完成:", this.settings);

      // 初始化纯净复制功能
      this.initCleanCopy();

      // 只有在插件启用时才加载规则和开始清理
      if (this.isEnabled) {
        await this.loadRules();
        this.log("规则加载完成，共", this.rules.length, "条规则");
        if (this.rules.length > 0) {
          this.startCleaning();
          this.setupMutationObserver();
          this.log("Content cleaner initialized and enabled");
        }
      } else {
        this.log("Content cleaner initialized but disabled");
      }
      this.log("网站净化插件初始化完成");
    } catch (error) {
      this.error("Failed to initialize content cleaner:", error);
    }
  }

  // 加载设置
  async loadSettings() {
    try {
      const response = await this.sendMessage({ type: "GET_SETTINGS" });
      if (response.success) {
        this.settings = response.data;
        this.isEnabled = this.settings.enabled;
      }
    } catch (error) {
      this.error("Failed to load settings:", error);
    }
  }

  // 加载规则
  async loadRules() {
    try {
      const response = await this.sendMessage({
        type: "GET_RULES",
        domain: this.domain,
      });
      if (response.success) {
        this.rules = response.data;
        this.log(
          `Loaded ${this.rules.length} rules for domain: ${this.domain}`
        );
      }
    } catch (error) {
      this.error("Failed to load rules:", error);
    }
  }

  // 设置消息监听器
  setupMessageListener() {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      this.handleMessage(message, sender, sendResponse);
      return true;
    });
  }

  // 处理消息
  async handleMessage(message, sender, sendResponse) {
    try {
      switch (message.type) {
        case "PING":
          sendResponse({ success: true, pong: true });
          break;

        case "GET_STATS":
          sendResponse({ success: true, data: this.stats });
          break;

        case "APPLY_RULES":
          await this.applyAllRules();
          sendResponse({ success: true, data: this.stats });
          break;

        case "SETTINGS_CHANGED":
          await this.handleSettingsChange(message.changes);
          sendResponse({ success: true });
          break;

        case "RELOAD_RULES":
          await this.loadRules();
          await this.applyAllRules();
          sendResponse({ success: true, data: this.stats });
          break;

        case "START_ELEMENT_PICKER":
          this.startElementPicker(message.selectedRuleIndex);
          sendResponse({ success: true });
          break;

        case "CLEAN_COPY_CHANGED":
          this.handleCleanCopyChange(message.data.enabled);
          sendResponse({ success: true });
          break;

        default:
          sendResponse({ success: false, error: "Unknown message type" });
      }
    } catch (error) {
      this.error("Error handling message:", error);
      sendResponse({ success: false, error: error.message });
    }
  }

  // 处理设置变化
  async handleSettingsChange(changes) {
    if (changes.settings) {
      const oldSettings = { ...this.settings };
      this.settings = { ...this.settings, ...changes.settings.newValue };
      this.isEnabled = this.settings.enabled;

      // 处理纯净复制设置变化
      if (oldSettings.cleanCopy !== this.settings.cleanCopy) {
        this.handleCleanCopyChange(this.settings.cleanCopy);
      }

      if (this.isEnabled) {
        await this.loadRules();
        await this.applyAllRules();
      } else {
        this.stopCleaning();
      }
    }

    if (changes.rules) {
      await this.loadRules();
      if (this.isEnabled) {
        await this.applyAllRules();
      }
    }

    // 处理白名单变化
    if (changes.whitelist) {
      try {
        const response = await this.sendMessage({ type: "GET_WHITELIST" });
        if (response.success && response.data.includes(this.domain)) {
          // 当前域名被添加到白名单，停止清理
          this.log(
            `Domain ${this.domain} added to whitelist, stopping cleaning`
          );
          this.stopCleaning();
        } else if (this.isEnabled) {
          // 当前域名从白名单移除，重新应用规则
          this.log(
            `Domain ${this.domain} removed from whitelist, applying rules`
          );
          await this.loadRules();
          await this.applyAllRules();
        }
      } catch (error) {
        this.error("Failed to handle whitelist change:", error);
      }
    }
  }

  // 开始清理
  startCleaning() {
    // 等待DOM加载完成
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => {
        this.applyAllRules();
      });
    } else {
      this.applyAllRules();
    }

    // 页面完全加载后再次清理
    if (document.readyState !== "complete") {
      window.addEventListener("load", () => {
        setTimeout(() => this.applyAllRules(), 1000);
      });
    }
  }

  // 停止清理
  stopCleaning() {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
      this.log("停止DOM观察");
    }
  } // 设置变化观察器
  setupMutationObserver() {
    if (this.observer) {
      this.observer.disconnect();
    }

    this.observer = new MutationObserver((mutations) => {
      if (!this.isEnabled) return;

      let shouldProcess = false;

      mutations.forEach((mutation) => {
        if (mutation.type === "childList" && mutation.addedNodes.length > 0) {
          // 检查是否有新的元素节点
          for (let node of mutation.addedNodes) {
            if (node.nodeType === Node.ELEMENT_NODE) {
              shouldProcess = true;
              break;
            }
          }
        }
      });

      if (shouldProcess) {
        // 防抖处理，避免频繁执行
        clearTimeout(this.debounceTimer);
        this.debounceTimer = setTimeout(() => {
          this.applyAllRules();
        }, 500);
      }
    });

    // 确保document.body存在后再开始观察
    if (document.body) {
      this.observer.observe(document.body, {
        childList: true,
        subtree: true,
      });
    } else {
      // 如果document.body不存在，等待DOM加载完成
      const waitForBody = () => {
        if (document.body) {
          this.observer.observe(document.body, {
            childList: true,
            subtree: true,
          });
        } else {
          // 继续等待
          setTimeout(waitForBody, 10);
        }
      };
      waitForBody();
    }
  }

  // 应用所有规则
  async applyAllRules() {
    if (!this.isEnabled || this.rules.length === 0) {
      this.log("插件已禁用或无规则，跳过规则应用");
      return;
    }

    // 检查当前域名是否在白名单中
    try {
      const response = await this.sendMessage({ type: "GET_WHITELIST" });
      if (response.success && response.data.includes(this.domain)) {
        this.log(
          `Domain ${this.domain} is in whitelist, skipping rules application`
        );
        return;
      }
    } catch (error) {
      this.error("Failed to check whitelist:", error);
    }

    this.log("当前域名:", this.domain);
    let totalProcessed = 0;
    let appliedRules = [];

    this.log("找到", this.rules.length, "条规则");
    for (const rule of this.rules) {
      if (rule.enabled && rule.selectors) {
        this.log("应用规则:", rule.name);
        const processed = this.applyRule(rule);
        if (processed > 0) {
          appliedRules.push(rule);
        }
        totalProcessed += processed;
      }
    }

    if (totalProcessed > 0) {
      this.stats.rulesApplied = appliedRules.map((rule) => rule.id);
      await this.updateStats();
      this.log(
        `Applied ${appliedRules.length} rules, processed ${totalProcessed} elements`,
        appliedRules
      );
    }
  }

  // 应用单个规则
  applyRule(rule) {
    let processedCount = 0;

    if (!rule.selectors || !Array.isArray(rule.selectors)) {
      this.log("规则", rule.name, "没有选择器，跳过");
      return processedCount;
    }

    try {
      let appliedCount = 0;
      for (const selector of rule.selectors) {
        // 检查选择器是否启用
        if (selector.enabled === false) {
          this.debug(`Skipping disabled selector: ${selector.cssSelector}`);
          continue;
        }

        try {
          const elements = document.querySelectorAll(selector.cssSelector);

          if (elements.length === 0) {
            this.debug("选择器", selector.cssSelector, "未找到匹配元素");
            continue;
          }

          elements.forEach((element) => {
            if (this.processedElements.has(element)) return;

            switch (selector.action) {
              case "remove":
                this.removeElement(element, rule.name);
                this.stats.elementsRemoved++;
                break;

              case "hide":
                this.hideElement(element, rule.name);
                this.stats.elementsHidden++;
                break;

              default:
                this.log(`Unknown action: ${selector.action}`);
            }

            this.processedElements.add(element);
            processedCount++;
            appliedCount++;
          });

          if (elements.length > 0) {
            this.log(
              "选择器",
              selector.cssSelector,
              "应用成功，处理了",
              elements.length,
              "个元素"
            );
          }
        } catch (selectorError) {
          this.error(
            `Invalid CSS selector in rule ${rule.name}: ${selector.cssSelector}`,
            {
              error: selectorError.message,
              selector: selector,
              rule: rule.name,
              domain: window.location.hostname,
              url: window.location.href,
            }
          );
          // 跳过无效的选择器，继续处理其他选择器
          continue;
        }
      }

      if (appliedCount > 0) {
        this.log("规则", rule.name, "应用完成，共处理", appliedCount, "个元素");
      }
    } catch (error) {
      this.error(`Error applying rule ${rule.name}:`, error);
    }

    return processedCount;
  }

  // 移除元素
  removeElement(element, ruleName) {
    try {
      if (element && element.parentNode) {
        // 添加标记以便调试
        if (this.settings.debugMode) {
          element.setAttribute("data-cleaner-removed", ruleName);
          element.style.outline = "2px solid red";
          element.style.opacity = "0.3";

          setTimeout(() => {
            if (element.parentNode) {
              element.parentNode.removeChild(element);
            }
          }, 1000);
        } else {
          element.parentNode.removeChild(element);
        }

        this.debug(`Removed element by rule: ${ruleName}`, element);
      }
    } catch (error) {
      this.error("Error removing element:", error);
    }
  }

  // 隐藏元素
  hideElement(element, ruleName) {
    try {
      if (element) {
        // 添加CSS类而不是直接设置style，避免被网站样式覆盖
        element.classList.add("website-cleaner-hidden");

        // 添加标记以便调试
        if (this.settings.debugMode) {
          element.setAttribute("data-cleaner-hidden", ruleName);
          element.style.outline = "2px solid orange";
        }

        this.debug(`Hidden element by rule: ${ruleName}`, element);
      }
    } catch (error) {
      this.error("Error hiding element:", error);
    }
  }

  // 更新统计信息
  async updateStats() {
    try {
      const blocked = this.stats.elementsRemoved + this.stats.elementsHidden;
      if (blocked > 0) {
        await this.sendMessage({
          type: "UPDATE_STATS",
          stats: { blocked },
        });
      }
    } catch (error) {
      this.error("Failed to update stats:", error);
    }
  }

  // 发送消息到后台脚本
  sendMessage(message) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(message, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(response);
        }
      });
    });
  }

  // 提取域名
  extractDomain(url) {
    try {
      const urlObj = new URL(url);
      return urlObj.hostname.replace(/^www\./, "");
    } catch (error) {
      return null;
    }
  }

  // 检查元素是否可见
  isElementVisible(element) {
    const style = window.getComputedStyle(element);
    return (
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      style.opacity !== "0" &&
      element.offsetWidth > 0 &&
      element.offsetHeight > 0
    );
  }

  // 检查元素是否在视口内
  isElementInViewport(element) {
    const rect = element.getBoundingClientRect();
    return (
      rect.top >= 0 &&
      rect.left >= 0 &&
      rect.bottom <=
        (window.innerHeight || document.documentElement.clientHeight) &&
      rect.right <= (window.innerWidth || document.documentElement.clientWidth)
    );
  }

  // 安全地获取元素文本内容
  getElementText(element) {
    try {
      return element.textContent || element.innerText || "";
    } catch (error) {
      return "";
    }
  }

  // 检查元素是否包含广告关键词
  containsAdKeywords(element) {
    const adKeywords = [
      "advertisement",
      "sponsored",
      "promotion",
      "ad-",
      "ads-",
      "广告",
      "推广",
      "赞助",
      "营销",
    ];

    const text = this.getElementText(element).toLowerCase();
    const className = element.className.toLowerCase();
    const id = element.id.toLowerCase();

    return adKeywords.some(
      (keyword) =>
        text.includes(keyword) ||
        className.includes(keyword) ||
        id.includes(keyword)
    );
  }

  // 日志记录
  log(...args) {
    if (this.settings.debugMode) {
      console.log("[Website Cleaner Content]", ...args);
    }
  }

  // 调试信息
  debug(...args) {
    if (this.settings.debugMode) {
      console.debug("[Website Cleaner Content]", ...args);
    }
  }

  // 错误记录
  error(...args) {
    console.error("[Website Cleaner Content]", ...args);
  }

  // 启动元素选择器
  startElementPicker(selectedRuleIndex) {
    if (!this.elementPicker) {
      this.elementPicker = new ElementPicker();
    }
    this.elementPicker.start(selectedRuleIndex);
  }

  // 初始化纯净复制功能
  initCleanCopy() {
    this.cleanCopyEnabled = this.settings.cleanCopy || false;
    if (this.cleanCopyEnabled) {
      this.enableCleanCopy();
    }
  }

  // 处理纯净复制设置变化
  handleCleanCopyChange(enabled) {
    this.cleanCopyEnabled = enabled;
    if (enabled) {
      this.enableCleanCopy();
    } else {
      this.disableCleanCopy();
    }
    this.log("纯净复制功能", enabled ? "已启用" : "已禁用");
  }

  // 启用纯净复制功能
  enableCleanCopy() {
    // 阻止网站的复制事件处理
    this.blockCopyEvents();

    // 移除可能的复制限制样式
    this.removeCopyRestrictions();

    // 恢复文本选择功能
    this.restoreTextSelection();
  }

  // 禁用纯净复制功能
  disableCleanCopy() {
    // 恢复原始的复制事件处理
    this.restoreCopyEvents();

    // 移除覆盖样式表
    if (this.cleanCopyStyleSheet && this.cleanCopyStyleSheet.parentNode) {
      this.cleanCopyStyleSheet.parentNode.removeChild(this.cleanCopyStyleSheet);
      this.cleanCopyStyleSheet = null;
    }
  }

  // 阻止网站的复制事件处理
  blockCopyEvents() {
    const events = ["copy", "cut", "selectstart", "contextmenu", "dragstart"];

    events.forEach((eventType) => {
      // 移除现有的事件监听器
      const existingHandlers = this.getEventHandlers(document, eventType);
      existingHandlers.forEach((handler) => {
        this.originalCopyHandlers.set(`${eventType}_${handler}`, handler);
        document.removeEventListener(eventType, handler, true);
      });

      // 添加我们的事件处理器来阻止网站的限制
      const ourHandler = (e) => {
        // 允许浏览器的默认复制行为
        e.stopImmediatePropagation();
      };

      document.addEventListener(eventType, ourHandler, true);
      this.originalCopyHandlers.set(`our_${eventType}`, ourHandler);
    });
  }

  // 恢复原始的复制事件处理
  restoreCopyEvents() {
    this.originalCopyHandlers.forEach((handler, key) => {
      if (key.startsWith("our_")) {
        const eventType = key.replace("our_", "");
        document.removeEventListener(eventType, handler, true);
      }
    });
    this.originalCopyHandlers.clear();
  }

  // 获取元素的事件处理器（简化版）
  getEventHandlers(element, eventType) {
    // 由于无法直接获取所有事件处理器，我们使用其他方法
    return [];
  }

  // 移除复制限制样式
  removeCopyRestrictions() {
    const restrictionStyles = [
      "user-select: none",
      "-webkit-user-select: none",
      "-moz-user-select: none",
      "-ms-user-select: none",
      "pointer-events: none",
    ];

    // 创建样式表来覆盖限制
    if (!this.cleanCopyStyleSheet) {
      this.cleanCopyStyleSheet = document.createElement("style");
      this.cleanCopyStyleSheet.id = "clean-copy-override";
      document.head.appendChild(this.cleanCopyStyleSheet);
    }

    const overrideCSS = `
      * {
        -webkit-user-select: text !important;
        -moz-user-select: text !important;
        -ms-user-select: text !important;
        user-select: text !important;
      }
      
      body {
        -webkit-touch-callout: default !important;
        -webkit-user-select: text !important;
        -khtml-user-select: text !important;
        -moz-user-select: text !important;
        -ms-user-select: text !important;
        user-select: text !important;
      }
    `;

    this.cleanCopyStyleSheet.textContent = overrideCSS;
  }

  // 恢复文本选择功能
  restoreTextSelection() {
    // 移除可能阻止文本选择的JavaScript
    document.onselectstart = null;
    document.ondragstart = null;
    document.oncontextmenu = null;

    // 恢复body的事件处理
    if (document.body) {
      document.body.onselectstart = null;
      document.body.ondragstart = null;
      document.body.oncontextmenu = null;
    }
  }
}

// 元素选择器类
class ElementPicker {
  constructor() {
    this.isActive = false;
    this.overlay = null;
    this.tooltip = null;
    this.currentElement = null;
    this.originalStyles = new Map();
    this.selectedRuleIndex = null;

    // 绑定事件处理函数的this上下文
    this.handleMouseMove = this.handleMouseMove.bind(this);
    this.handleMouseClick = this.handleMouseClick.bind(this);
    this.handleKeyDown = this.handleKeyDown.bind(this);
    this.handleScroll = this.handleScroll.bind(this);
  }

  // 启动元素选择器
  start(selectedRuleIndex) {
    if (this.isActive) return;

    this.isActive = true;
    this.selectedRuleIndex = selectedRuleIndex;
    this.createOverlay();
    this.createTooltip();
    this.addEventListeners();

    // 显示提示信息
    this.showInstructions();
  }

  // 停止元素选择器
  stop() {
    if (!this.isActive) return;

    this.isActive = false;
    this.removeEventListeners();
    this.removeOverlay();
    this.removeTooltip();
    this.restoreElementStyles();
    this.hideInstructions();
  }

  // 创建覆盖层
  createOverlay() {
    this.overlay = document.createElement("div");
    this.overlay.id = "element-picker-overlay";
    this.overlay.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      background: rgba(0, 123, 255, 0.1);
      z-index: 999999;
      pointer-events: none;
      border: 2px solid #007bff;
      box-sizing: border-box;
      display: none;
    `;
    document.body.appendChild(this.overlay);
  }

  // 创建提示框
  createTooltip() {
    this.tooltip = document.createElement("div");
    this.tooltip.id = "element-picker-tooltip";
    this.tooltip.style.cssText = `
      position: fixed;
      background: #333;
      color: white;
      padding: 8px 12px;
      border-radius: 4px;
      font-size: 12px;
      font-family: monospace;
      z-index: 1000000;
      pointer-events: none;
      max-width: 300px;
      word-break: break-all;
      display: none;
    `;
    document.body.appendChild(this.tooltip);
  }

  // 显示操作说明
  showInstructions() {
    const instructions = document.createElement("div");
    instructions.id = "element-picker-instructions";
    instructions.style.cssText = `
      position: fixed;
      top: 20px;
      left: 50%;
      transform: translateX(-50%);
      background: #333;
      color: white;
      padding: 12px 20px;
      border-radius: 6px;
      font-size: 14px;
      z-index: 1000001;
      box-shadow: 0 4px 12px rgba(0,0,0,0.3);
    `;
    instructions.innerHTML = `
      <div style="text-align: center;">
        <div style="margin-bottom: 8px; font-weight: bold;">🎯 元素选择模式</div>
        <div style="font-size: 12px; opacity: 0.9;">
          移动鼠标选择元素，点击确认 • 按 ESC 取消
        </div>
      </div>
    `;
    document.body.appendChild(instructions);

    // 3秒后自动隐藏说明
    setTimeout(() => {
      if (instructions.parentNode) {
        instructions.remove();
      }
    }, 3000);
  }

  // 隐藏操作说明
  hideInstructions() {
    const instructions = document.getElementById("element-picker-instructions");
    if (instructions) {
      instructions.remove();
    }
  }

  // 添加事件监听器
  addEventListeners() {
    document.addEventListener("mousemove", this.handleMouseMove, true);
    document.addEventListener("click", this.handleMouseClick, true);
    document.addEventListener("keydown", this.handleKeyDown, true);
    document.addEventListener("scroll", this.handleScroll, true);
  }

  // 移除事件监听器
  removeEventListeners() {
    document.removeEventListener("mousemove", this.handleMouseMove, true);
    document.removeEventListener("click", this.handleMouseClick, true);
    document.removeEventListener("keydown", this.handleKeyDown, true);
    document.removeEventListener("scroll", this.handleScroll, true);
  }

  // 处理鼠标移动
  handleMouseMove(event) {
    if (!this.isActive) return;

    event.preventDefault();
    event.stopPropagation();

    const element = document.elementFromPoint(event.clientX, event.clientY);
    if (element && element !== this.currentElement) {
      this.highlightElement(element);
      this.updateTooltip(element, event.clientX, event.clientY);
    }
  }

  // 处理鼠标点击
  handleMouseClick(event) {
    if (!this.isActive) return;

    event.preventDefault();
    event.stopPropagation();

    if (this.currentElement) {
      this.selectElement(this.currentElement);
    }
  }

  // 处理键盘事件
  handleKeyDown(event) {
    if (!this.isActive) return;

    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      this.cancel();
    }
  }

  // 处理滚动事件
  handleScroll(event) {
    if (!this.isActive) return;

    // 滚动时隐藏提示框
    if (this.tooltip) {
      this.tooltip.style.display = "none";
    }
  }

  // 高亮元素
  highlightElement(element) {
    // 恢复之前元素的样式
    this.restoreElementStyles();

    this.currentElement = element;

    // 保存原始样式
    this.originalStyles.set(element, {
      outline: element.style.outline,
      backgroundColor: element.style.backgroundColor,
    });

    // 应用高亮样式
    element.style.outline = "2px solid #007bff";
    element.style.backgroundColor = "rgba(0, 123, 255, 0.1)";

    // 更新覆盖层位置
    this.updateOverlayPosition(element);
  }

  // 更新覆盖层位置
  updateOverlayPosition(element) {
    if (!this.overlay) return;

    const rect = element.getBoundingClientRect();
    this.overlay.style.display = "block";
    this.overlay.style.top = rect.top + "px";
    this.overlay.style.left = rect.left + "px";
    this.overlay.style.width = rect.width + "px";
    this.overlay.style.height = rect.height + "px";
  }

  // 更新提示框
  updateTooltip(element, x, y) {
    if (!this.tooltip) return;

    const selector = this.generateSelector(element);
    const tagName = element.tagName.toLowerCase();
    const className = element.className
      ? `.${element.className.split(" ").join(".")}`
      : "";
    const id = element.id ? `#${element.id}` : "";

    this.tooltip.innerHTML = `
      <div style="margin-bottom: 4px; font-weight: bold;">${tagName}${id}${className}</div>
      <div style="font-size: 10px; opacity: 0.8;">CSS选择器: ${selector}</div>
    `;

    // 定位提示框
    this.tooltip.style.display = "block";
    this.tooltip.style.left = x + 10 + "px";
    this.tooltip.style.top = y - 40 + "px";

    // 确保提示框不超出视口
    const tooltipRect = this.tooltip.getBoundingClientRect();
    if (tooltipRect.right > window.innerWidth) {
      this.tooltip.style.left = x - tooltipRect.width - 10 + "px";
    }
    if (tooltipRect.top < 0) {
      this.tooltip.style.top = y + 20 + "px";
    }
  }

  // 选择元素
  selectElement(element) {
    const selector = this.generateSelector(element);
    const elementInfo = this.getElementInfo(element);

    // 发送选择结果到background
    chrome.runtime.sendMessage({
      type: "ELEMENT_SELECTED",
      data: {
        selector: selector,
        elementInfo: elementInfo,
        selectedRuleIndex: this.selectedRuleIndex,
      },
    });

    this.stop();
  }

  // 取消选择
  cancel() {
    chrome.runtime.sendMessage({
      type: "ELEMENT_PICKER_CANCELLED",
    });

    this.stop();
  }

  // 生成CSS选择器
  generateSelector(element) {
    // 优先使用ID
    if (element.id) {
      return `#${element.id}`;
    }

    // 使用类名组合
    if (element.className && typeof element.className === "string") {
      const classes = element.className
        .trim()
        .split(/\s+/)
        .filter((cls) => cls.length > 0);
      if (classes.length > 0) {
        const classSelector = `.${classes.join(".")}`;
        // 检查选择器的唯一性
        if (document.querySelectorAll(classSelector).length === 1) {
          return classSelector;
        }
      }
    }

    // 使用标签名 + 属性组合
    const tagName = element.tagName.toLowerCase();
    let selector = tagName;

    // 添加有意义的属性
    const meaningfulAttrs = [
      "data-id",
      "data-testid",
      "data-cy",
      "role",
      "aria-label",
    ];
    for (const attr of meaningfulAttrs) {
      const value = element.getAttribute(attr);
      if (value) {
        selector += `[${attr}="${value}"]`;
        if (document.querySelectorAll(selector).length === 1) {
          return selector;
        }
      }
    }

    // 使用nth-child
    const parent = element.parentElement;
    if (parent) {
      const siblings = Array.from(parent.children).filter(
        (child) => child.tagName === element.tagName
      );
      const index = siblings.indexOf(element) + 1;
      if (siblings.length > 1) {
        selector += `:nth-child(${index})`;
      }
    }

    return selector;
  }

  // 获取元素信息
  getElementInfo(element) {
    return {
      tagName: element.tagName.toLowerCase(),
      id: element.id || "",
      className: element.className || "",
      textContent: element.textContent
        ? element.textContent.substring(0, 100)
        : "",
      attributes: this.getElementAttributes(element),
      position: element.getBoundingClientRect(),
    };
  }

  // 获取元素属性
  getElementAttributes(element) {
    const attrs = {};
    for (const attr of element.attributes) {
      attrs[attr.name] = attr.value;
    }
    return attrs;
  }

  // 恢复元素样式
  restoreElementStyles() {
    this.originalStyles.forEach((styles, element) => {
      if (element && element.style) {
        element.style.outline = styles.outline;
        element.style.backgroundColor = styles.backgroundColor;
      }
    });
    this.originalStyles.clear();
  }

  // 移除覆盖层
  removeOverlay() {
    if (this.overlay && this.overlay.parentNode) {
      this.overlay.parentNode.removeChild(this.overlay);
      this.overlay = null;
    }
  }

  // 移除提示框
  removeTooltip() {
    if (this.tooltip && this.tooltip.parentNode) {
      this.tooltip.parentNode.removeChild(this.tooltip);
      this.tooltip = null;
    }
  }
}

// 创建清理器实例
let contentCleaner;

// 防止重复初始化
if (!window.websiteCleanerInitialized) {
  window.websiteCleanerInitialized = true;
  contentCleaner = new ContentCleaner();
}

// 导出供调试使用
if (typeof window !== "undefined") {
  window.contentCleaner = contentCleaner;
}

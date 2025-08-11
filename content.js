// content.js - 内容脚本

class ContentCleaner {
  constructor() {
    this.isEnabled = false; // 默认为false，等待设置加载
    this.rules = [];
    this.settings = {};
    this.stats = {
      elementsRemoved: 0,
      elementsHidden: 0,
      rulesApplied: 0
    };
    this.observer = null;
    this.processedElements = new WeakSet();
    this.domain = this.extractDomain(window.location.href);
    
    // 元素状态记录
    this.removedElements = new Map(); // 记录被移除的元素
    this.hiddenElements = new Set(); // 记录被隐藏的元素
    this.originalStates = new WeakMap(); // 记录元素原始状态
    
    this.init();
  }

  async init() {
    try {
      // 首先设置消息监听器，确保能接收设置变化
      this.setupMessageListener();
      
      // 获取设置和规则
      await this.loadSettings();
      
      // 只有在插件启用时才加载规则和开始清理
      if (this.isEnabled) {
        await this.loadRules();
        if (this.rules.length > 0) {
          this.startCleaning();
          this.setupMutationObserver();
          this.log('Content cleaner initialized and enabled');
        }
      } else {
        this.log('Content cleaner initialized but disabled');
      }
    } catch (error) {
      this.error('Failed to initialize content cleaner:', error);
    }
  }

  // 加载设置
  async loadSettings() {
    try {
      const response = await this.sendMessage({ type: 'GET_SETTINGS' });
      if (response.success) {
        this.settings = response.data;
        this.isEnabled = this.settings.enabled;
      }
    } catch (error) {
      this.error('Failed to load settings:', error);
    }
  }

  // 加载规则
  async loadRules() {
    try {
      const response = await this.sendMessage({ 
        type: 'GET_RULES', 
        domain: this.domain 
      });
      if (response.success) {
        this.rules = response.data;
        this.log(`Loaded ${this.rules.length} rules for domain: ${this.domain}`);
      }
    } catch (error) {
      this.error('Failed to load rules:', error);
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
        case 'PING':
          sendResponse({ success: true, pong: true });
          break;

        case 'GET_STATS':
          sendResponse({ success: true, data: this.stats });
          break;

        case 'APPLY_RULES':
          await this.applyAllRules();
          sendResponse({ success: true, data: this.stats });
          break;

        case 'SETTINGS_CHANGED':
          await this.handleSettingsChange(message.changes);
          sendResponse({ success: true });
          break;

        case 'RELOAD_RULES':
          await this.loadRules();
          await this.applyAllRules();
          sendResponse({ success: true, data: this.stats });
          break;

        default:
          sendResponse({ success: false, error: 'Unknown message type' });
      }
    } catch (error) {
      this.error('Error handling message:', error);
      sendResponse({ success: false, error: error.message });
    }
  }

  // 处理设置变化
  async handleSettingsChange(changes) {
    if (changes.settings) {
      this.settings = { ...this.settings, ...changes.settings.newValue };
      this.isEnabled = this.settings.enabled;
      
      if (this.isEnabled) {
        await this.loadRules();
        await this.applyAllRules();
      } else {
        this.stopCleaning();
        this.restoreElements();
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
        const response = await this.sendMessage({ type: 'GET_WHITELIST' });
        if (response.success && response.data.includes(this.domain)) {
          // 当前域名被添加到白名单，恢复所有元素
          this.log(`Domain ${this.domain} added to whitelist, restoring elements`);
          this.stopCleaning();
          this.restoreElements();
        } else if (this.isEnabled) {
          // 当前域名从白名单移除，重新应用规则
          this.log(`Domain ${this.domain} removed from whitelist, applying rules`);
          await this.loadRules();
          await this.applyAllRules();
        }
      } catch (error) {
        this.error('Failed to handle whitelist change:', error);
      }
    }
  }

  // 开始清理
  startCleaning() {
    // 等待DOM加载完成
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => {
        this.applyAllRules();
      });
    } else {
      this.applyAllRules();
    }
    
    // 页面完全加载后再次清理
    if (document.readyState !== 'complete') {
      window.addEventListener('load', () => {
        setTimeout(() => this.applyAllRules(), 1000);
      });
    }
  }

  // 停止清理
  stopCleaning() {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
      this.log('停止DOM观察');
    }
    
    // 恢复所有被处理的元素
    this.restoreElements();
  }// 设置变化观察器
  setupMutationObserver() {
    if (this.observer) {
      this.observer.disconnect();
    }
    
    this.observer = new MutationObserver((mutations) => {
      if (!this.isEnabled) return;
      
      let shouldProcess = false;
      
      mutations.forEach(mutation => {
        if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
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
    
    this.observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  // 应用所有规则
  async applyAllRules() {
    if (!this.isEnabled || this.rules.length === 0) return;
    
    // 检查当前域名是否在白名单中
    try {
      const response = await this.sendMessage({ type: 'GET_WHITELIST' });
      if (response.success && response.data.includes(this.domain)) {
        this.log(`Domain ${this.domain} is in whitelist, skipping rules application`);
        return;
      }
    } catch (error) {
      this.error('Failed to check whitelist:', error);
    }
    
    let totalProcessed = 0;
    
    for (const rule of this.rules) {
      if (rule.enabled && rule.selectors) {
        const processed = this.applyRule(rule);
        totalProcessed += processed;
      }
    }
    
    if (totalProcessed > 0) {
      this.stats.rulesApplied = this.rules.length;
      await this.updateStats();
      this.log(`Applied ${this.rules.length} rules, processed ${totalProcessed} elements`);
    }
  }

  // 应用单个规则
  applyRule(rule) {
    let processedCount = 0;
    
    try {
      for (const selector of rule.selectors) {
        // 检查选择器是否启用
        if (selector.enabled === false) {
          this.debug(`Skipping disabled selector: ${selector.cssSelector}`);
          continue;
        }
        
        const elements = document.querySelectorAll(selector.cssSelector);
        
        elements.forEach(element => {
          if (this.processedElements.has(element)) return;
          
          switch (selector.action) {
            case 'remove':
              this.removeElement(element, rule.name);
              this.stats.elementsRemoved++;
              break;
              
            case 'hide':
              this.hideElement(element, rule.name);
              this.stats.elementsHidden++;
              break;
              
            default:
              this.log(`Unknown action: ${selector.action}`);
          }
          
          this.processedElements.add(element);
          processedCount++;
        });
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
        // 记录元素的原始状态
        if (!this.removedElements.has(element)) {
          const parentInfo = {
            parent: element.parentNode,
            nextSibling: element.nextSibling
          };
          this.removedElements.set(element, parentInfo);
          
          // 记录原始样式
          this.originalStates.set(element, {
            display: element.style.display,
            visibility: element.style.visibility,
            opacity: element.style.opacity
          });
        }
        
        // 添加标记以便调试
        if (this.settings.debugMode) {
          element.setAttribute('data-cleaner-removed', ruleName);
          element.style.outline = '2px solid red';
          element.style.opacity = '0.3';
          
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
      this.error('Error removing element:', error);
    }
  }

  // 隐藏元素
  hideElement(element, ruleName) {
    try {
      if (element) {
        // 记录元素的原始状态
        if (!this.hiddenElements.has(element)) {
          this.hiddenElements.add(element);
          
          // 记录原始样式
          this.originalStates.set(element, {
            display: element.style.display,
            visibility: element.style.visibility,
            opacity: element.style.opacity
          });
        }
        
        // 添加CSS类而不是直接设置style，避免被网站样式覆盖
        element.classList.add('website-cleaner-hidden');
        
        // 添加标记以便调试
        if (this.settings.debugMode) {
          element.setAttribute('data-cleaner-hidden', ruleName);
          element.style.outline = '2px solid orange';
        }
        
        this.debug(`Hidden element by rule: ${ruleName}`, element);
      }
    } catch (error) {
      this.error('Error hiding element:', error);
    }
  }

  // 更新统计信息
  async updateStats() {
    try {
      const blocked = this.stats.elementsRemoved + this.stats.elementsHidden;
      if (blocked > 0) {
        await this.sendMessage({
          type: 'UPDATE_STATS',
          stats: { blocked }
        });
      }
    } catch (error) {
      this.error('Failed to update stats:', error);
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
      return urlObj.hostname.replace(/^www\./, '');
    } catch (error) {
      return null;
    }
  }

  // 检查元素是否可见
  isElementVisible(element) {
    const style = window.getComputedStyle(element);
    return style.display !== 'none' && 
           style.visibility !== 'hidden' && 
           style.opacity !== '0' &&
           element.offsetWidth > 0 && 
           element.offsetHeight > 0;
  }

  // 检查元素是否在视口内
  isElementInViewport(element) {
    const rect = element.getBoundingClientRect();
    return (
      rect.top >= 0 &&
      rect.left >= 0 &&
      rect.bottom <= (window.innerHeight || document.documentElement.clientHeight) &&
      rect.right <= (window.innerWidth || document.documentElement.clientWidth)
    );
  }

  // 安全地获取元素文本内容
  getElementText(element) {
    try {
      return element.textContent || element.innerText || '';
    } catch (error) {
      return '';
    }
  }

  // 检查元素是否包含广告关键词
  containsAdKeywords(element) {
    const adKeywords = [
      'advertisement', 'sponsored', 'promotion', 'ad-', 'ads-',
      '广告', '推广', '赞助', '营销'
    ];
    
    const text = this.getElementText(element).toLowerCase();
    const className = element.className.toLowerCase();
    const id = element.id.toLowerCase();
    
    return adKeywords.some(keyword => 
      text.includes(keyword) || 
      className.includes(keyword) || 
      id.includes(keyword)
    );
  }

  // 日志记录
  log(...args) {
    if (this.settings.debugMode) {
      console.log('[Website Cleaner Content]', ...args);
    }
  }

  // 调试信息
  debug(...args) {
    if (this.settings.debugMode) {
      console.debug('[Website Cleaner Content]', ...args);
    }
  }

  // 错误记录
  error(...args) {
    console.error('[Website Cleaner Content]', ...args);
  }

  // 恢复所有被处理的元素
  restoreElements() {
    this.log('开始恢复元素状态');
    
    // 恢复被移除的元素
    for (const [element, parentInfo] of this.removedElements) {
      try {
        if (parentInfo.parent && parentInfo.parent.isConnected) {
          if (parentInfo.nextSibling && parentInfo.nextSibling.isConnected) {
            parentInfo.parent.insertBefore(element, parentInfo.nextSibling);
          } else {
            parentInfo.parent.appendChild(element);
          }
          this.log(`恢复被移除的元素: ${element.tagName}`);
        }
      } catch (error) {
        this.log(`恢复移除元素失败: ${error.message}`, 'error');
      }
    }
    
    // 恢复被隐藏的元素
    for (const element of this.hiddenElements) {
      try {
        if (element.isConnected) {
          element.classList.remove('website-cleaner-hidden');
          // 恢复原始样式
          const originalState = this.originalStates.get(element);
          if (originalState && originalState.display !== undefined) {
            element.style.display = originalState.display;
          }
          this.log(`恢复被隐藏的元素: ${element.tagName}`);
        }
      } catch (error) {
        this.log(`恢复隐藏元素失败: ${error.message}`, 'error');
      }
    }
    
    // 清空记录
    this.removedElements.clear();
    this.hiddenElements.clear();
    this.originalStates = new WeakMap();
    
    // 重置统计
    this.stats.elementsRemoved = 0;
    this.stats.elementsHidden = 0;
    this.stats.rulesApplied = 0;
    
    this.log('元素状态恢复完成');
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
if (typeof window !== 'undefined') {
  window.contentCleaner = contentCleaner;
}
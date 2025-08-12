// background.js - 后台脚本

class BackgroundManager {
  constructor() {
    this.defaultSettings = {
      enabled: true,
      autoApply: true,
      showNotifications: false,
      debugMode: true,
      cleanCopy: false
    };
    
    this.defaultRules = [
      {
        id: 'csdn_ads',
        name: 'CSDN广告清理',
        description: '移除CSDN网站的广告和推广内容',
        enabled: true,
        type: 'preset',
        website: {
          domain: 'csdn.net',
          urlPattern: '*://*.csdn.net/*'
        },
        selectors: [
          { cssSelector: '.adsbygoogle', action: 'remove' },
          { cssSelector: '[id*="ad"]', action: 'remove' },
          { cssSelector: '.ad-wrap', action: 'remove' },
          { cssSelector: '.recommend-box', action: 'remove' },
          { cssSelector: '.side-toolbar', action: 'remove' },
          { cssSelector: '.toolbar-advert', action: 'remove' },
          { cssSelector: '.csdn-side-toolbar', action: 'remove' },
          { cssSelector: '.blog_container_aside', action: 'hide' },
          { cssSelector: '.recommend-item-box', action: 'remove' },
          { cssSelector: '.feed-Sign-weixin', action: 'remove' }
        ],
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        id: 'zhihu_ads',
        name: '知乎广告清理',
        description: '移除知乎网站的广告和推广内容',
        enabled: true,
        type: 'preset',
        website: {
          domain: 'zhihu.com',
          urlPattern: '*://*.zhihu.com/*'
        },
        selectors: [
          { cssSelector: '.AdblockBanner', action: 'remove' },
          { cssSelector: '.Pc-word', action: 'remove' },
          { cssSelector: '.Card.PromotionCard', action: 'remove' },
          { cssSelector: '.RichContent-ad', action: 'remove' },
          { cssSelector: '.Recommendations-Main', action: 'hide' },
          { cssSelector: '.Question-sideColumn', action: 'hide' }
        ],
        createdAt: Date.now(),
        updatedAt: Date.now()
      },
      {
        id: 'baidu_ads',
        name: '百度搜索广告清理',
        description: '移除百度搜索结果中的广告',
        enabled: true,
        type: 'preset',
        website: {
          domain: 'baidu.com',
          urlPattern: '*://*.baidu.com/*'
        },
        selectors: [
          { cssSelector: '.result-op[tpl="sp_info,sp_info_normal"]', action: 'remove' },
          { cssSelector: '.result[tpl="sp_info"]', action: 'remove' },
          { cssSelector: '.ec_wise_ad', action: 'remove' },
          { cssSelector: '#content_right', action: 'hide' },
          { cssSelector: '.cr-offset', action: 'remove' }
        ],
        createdAt: Date.now(),
        updatedAt: Date.now()
      }
    ];
    
    this.init();
  }

  async init() {
    await this.initializeData();
    this.setupEventListeners();
    this.log('Background script initialized');
  }

  // 初始化数据
  async initializeData() {
    try {
      const result = await chrome.storage.local.get(['rules', 'settings', 'whitelist', 'initialized']);
      
      if (!result.initialized) {
        // 首次安装，设置默认数据
        await chrome.storage.local.set({
          rules: this.defaultRules,
          settings: this.defaultSettings,
          whitelist: [],
          initialized: true,
          stats: {
            totalBlocked: 0,
            sessionsCount: 0,
            lastActive: Date.now()
          }
        });
        this.log('Default data initialized');
      } else {
        // 检查是否需要更新预设规则
        await this.updatePresetRules(result.rules || []);
      }
    } catch (error) {
      this.error('Failed to initialize data:', error);
    }
  }

  // 更新预设规则
  async updatePresetRules(existingRules) {
    try {
      const existingPresetRules = existingRules.filter(rule => rule.type === 'preset');
      const customRules = existingRules.filter(rule => rule.type === 'custom');
      
      // 智能合并预设规则，保持用户的自定义设置
      const mergedPresetRules = this.defaultRules.map(defaultRule => {
        // 查找是否存在相同ID的现有预设规则
        const existingRule = existingPresetRules.find(rule => rule.id === defaultRule.id);
        
        if (existingRule) {
          // 保持用户的自定义设置，但更新规则内容
          return {
            ...defaultRule, // 使用最新的规则内容
            enabled: existingRule.enabled, // 保持用户的启用/禁用状态
            updatedAt: Date.now() // 更新时间戳
          };
        } else {
          // 新的预设规则，使用默认设置
          return defaultRule;
        }
      });
      
      const updatedRules = [...mergedPresetRules, ...customRules];
      
      await chrome.storage.local.set({ rules: updatedRules });
      this.log('Preset rules updated with user settings preserved');
    } catch (error) {
      this.error('Failed to update preset rules:', error);
    }
  }

  // 设置事件监听器
  setupEventListeners() {
    // 监听来自content script和popup的消息
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      this.handleMessage(message, sender, sendResponse);
      return true; // 保持消息通道开放
    });

    // 监听标签页更新
    chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
      if (changeInfo.status === 'complete' && tab.url) {
        this.handleTabUpdate(tabId, tab);
      }
    });

    // 监听标签页激活
    chrome.tabs.onActivated.addListener((activeInfo) => {
      this.handleTabActivated(activeInfo.tabId);
    });

    // 监听存储变化
    chrome.storage.onChanged.addListener((changes, namespace) => {
      this.handleStorageChange(changes, namespace);
    });
  }

  // 处理消息
  async handleMessage(message, sender, sendResponse) {
    console.log('[Background] 收到消息:', message.type, message);
    
    try {
      switch (message.type) {
        case 'GET_SETTINGS':
          console.log('[Background] 处理获取设置请求');
          const settings = await this.getSettings();
          console.log('[Background] 设置获取成功:', settings);
          sendResponse({ success: true, data: settings });
          break;

        case 'SAVE_SETTINGS':
          console.log('[Background] 处理保存设置请求:', message.settings);
          await this.saveSettings(message.settings);
          console.log('[Background] 设置保存成功');
          sendResponse({ success: true });
          break;

        case 'GET_RULES':
          console.log('[Background] 处理获取规则请求');
          const rules = await this.getRulesForDomain(message.domain);
          console.log('[Background] 规则获取成功，规则数量:', rules.length);
          sendResponse({ success: true, data: rules });
          break;

        case 'SAVE_RULES':
          console.log('[Background] 处理保存规则请求，规则数量:', message.rules?.length);
          await this.saveRules(message.rules);
          console.log('[Background] 规则保存成功');
          sendResponse({ success: true });
          break;

        case 'GET_TAB_INFO':
          const tabInfo = await this.getTabInfo(sender.tab?.id || message.tabId);
          sendResponse({ success: true, data: tabInfo });
          break;

        case 'GET_WHITELIST':
          const whitelist = await this.getWhitelist();
          sendResponse({ success: true, data: whitelist });
          break;

        case 'UPDATE_STATS':
          await this.updateStats(message.stats);
          sendResponse({ success: true });
          break;

        case 'TOGGLE_ENABLED':
          await this.toggleEnabled(message.data?.enabled);
          const newSettings = await this.getSettings();
          sendResponse({ success: true, data: newSettings });
          break;

        case 'TOGGLE_WHITELIST':
          await this.toggleWhitelist(message.domain);
          sendResponse({ success: true });
          break;

        case 'REFRESH_TAB':
          if (message.tabId) {
            chrome.tabs.reload(message.tabId);
          }
          sendResponse({ success: true });
          break;

        case 'INJECT_CONTENT_SCRIPT':
          await this.injectContentScript(message.tabId);
          sendResponse({ success: true });
          break;

        case 'ELEMENT_SELECTED':
          console.log('[Background] 处理元素选择结果:', message.data);
          await this.handleElementSelected(message.data, sender.tab);
          sendResponse({ success: true });
          break;

        case 'ELEMENT_PICKER_CANCELLED':
          console.log('[Background] 元素选择器已取消');
          sendResponse({ success: true });
          break;

        default:
          console.warn('[Background] 未知的消息类型:', message.type);
          sendResponse({ success: false, error: 'Unknown message type' });
      }
    } catch (error) {
      this.error('Error handling message:', error);
      sendResponse({ success: false, error: error.message });
    }
  }

  // 处理标签页更新
  async handleTabUpdate(tabId, tab) {
    try {
      const settings = await this.getSettings();
      if (!settings.enabled) return;

      const domain = this.extractDomain(tab.url);
      if (!domain) return;

      const whitelist = await this.getWhitelist();
      if (whitelist.includes(domain)) return;

      const rules = await this.getRulesForDomain(domain);
      if (rules.length === 0) return;

      // 注入内容脚本
      await this.injectContentScript(tabId);
    } catch (error) {
      this.error('Error handling tab update:', error);
    }
  }

  // 处理标签页激活
  async handleTabActivated(tabId) {
    try {
      // 更新会话统计
      await this.updateSessionStats();
    } catch (error) {
      this.error('Error handling tab activation:', error);
    }
  }

  // 处理存储变化
  handleStorageChange(changes, namespace) {
    if (namespace === 'local') {
      // 通知所有标签页设置已更改
      chrome.tabs.query({}, (tabs) => {
        tabs.forEach(tab => {
          if (tab.id) {
            chrome.tabs.sendMessage(tab.id, {
              type: 'SETTINGS_CHANGED',
              changes: changes
            }).catch(() => {
              // 忽略无法发送消息的标签页
            });
          }
        });
      });
    }
  }

  // 注入内容脚本
  async injectContentScript(tabId) {
    try {
      // 检查是否已经注入
      const result = await chrome.tabs.sendMessage(tabId, { type: 'PING' }).catch(() => null);
      
      if (!result) {
        // 注入内容脚本
        await chrome.scripting.executeScript({
          target: { tabId: tabId },
          files: ['content.js']
        });
        
        // 注入样式
        await chrome.scripting.insertCSS({
          target: { tabId: tabId },
          files: ['content.css']
        });
        
        this.log(`Content script injected into tab ${tabId}`);
      }
    } catch (error) {
      this.error('Failed to inject content script:', error);
    }
  }

  // 获取设置
  async getSettings() {
    try {
      console.log('[Background] 从存储中获取设置...');
      const result = await chrome.storage.local.get(['settings']);
      const settings = { ...this.defaultSettings, ...(result.settings || {}) };
      console.log('[Background] 设置获取完成:', settings);
      return settings;
    } catch (error) {
      this.error('Failed to get settings:', error);
      console.log('[Background] 使用默认设置:', this.defaultSettings);
      return this.defaultSettings;
    }
  }

  // 获取白名单
  async getWhitelist() {
    try {
      const result = await chrome.storage.local.get(['whitelist']);
      return result.whitelist || [];
    } catch (error) {
      this.error('Failed to get whitelist:', error);
      return [];
    }
  }

  // 保存设置
  async saveSettings(settings) {
    try {
      console.log('[Background] 保存设置到存储:', settings);
      await chrome.storage.local.set({ settings });
      console.log('[Background] 设置已保存成功');
    } catch (error) {
      console.error('[Background] 保存设置失败:', error);
      throw error;
    }
  }

  // 获取规则
  async getRules() {
    try {
      console.log('[Background] 从存储中获取规则...');
      const result = await chrome.storage.local.get(['rules']);
      const rules = result.rules || [];
      console.log('[Background] 规则获取完成，规则数量:', rules.length);
      return rules;
    } catch (error) {
      console.error('[Background] 获取规则失败:', error);
      return [];
    }
  }

  // 保存规则
  async saveRules(rules) {
    try {
      console.log('[Background] 保存规则到存储，规则数量:', rules?.length);
      await chrome.storage.local.set({ rules });
      console.log('[Background] 规则已保存成功');
    } catch (error) {
      console.error('[Background] 保存规则失败:', error);
      throw error;
    }
  }

  // 获取指定域名的规则
  async getRulesForDomain(domain) {
    try {
      const result = await chrome.storage.local.get(['rules']);
      const rules = result.rules || [];
      
      return rules.filter(rule => {
        if (!rule.enabled) return false;
        
        const ruleDomain = rule.website?.domain;
        if (!ruleDomain) return false;
        
        // 支持通配符匹配
        if (ruleDomain.includes('*')) {
          const pattern = ruleDomain.replace(/\*/g, '.*');
          const regex = new RegExp(pattern, 'i');
          return regex.test(domain);
        }
        
        // 精确匹配或子域名匹配
        return domain === ruleDomain || domain.endsWith('.' + ruleDomain);
      });
    } catch (error) {
      this.error('Failed to get rules for domain:', error);
      return [];
    }
  }

  // 获取标签页信息
  async getTabInfo(tabId) {
    try {
      const tab = await chrome.tabs.get(tabId);
      const domain = this.extractDomain(tab.url);
      const settings = await this.getSettings();
      const whitelist = await this.getWhitelist();
      const rules = domain ? await this.getRulesForDomain(domain) : [];
      
      return {
        url: tab.url,
        title: tab.title,
        domain: domain,
        favicon: tab.favIconUrl,
        isWhitelisted: whitelist.includes(domain),
        isEnabled: settings.enabled,
        applicableRules: rules.length,
        canApplyRules: domain && !whitelist.includes(domain) && rules.length > 0
      };
    } catch (error) {
      this.error('Failed to get tab info:', error);
      return null;
    }
  }

  // 切换启用状态
  async toggleEnabled(enabled) {
    try {
      const settings = await this.getSettings();
      
      if (enabled !== undefined) {
        settings.enabled = enabled;
      } else {
        settings.enabled = !settings.enabled;
      }
      
      await chrome.storage.local.set({ settings });
      
      this.log(`Plugin ${settings.enabled ? 'enabled' : 'disabled'}`);
    } catch (error) {
      this.error('Failed to toggle enabled state:', error);
    }
  }

  // 切换白名单状态
  async toggleWhitelist(domain) {
    try {
      if (!domain) return;
      
      const whitelist = await this.getWhitelist();
      const index = whitelist.indexOf(domain);
      
      if (index > -1) {
        whitelist.splice(index, 1);
      } else {
        whitelist.push(domain);
      }
      
      await chrome.storage.local.set({ whitelist });
      this.log(`Domain ${domain} ${index > -1 ? 'removed from' : 'added to'} whitelist`);
    } catch (error) {
      this.error('Failed to toggle whitelist:', error);
    }
  }

  // 更新统计信息
  async updateStats(newStats) {
    try {
      const result = await chrome.storage.local.get(['stats']);
      const stats = result.stats || {
        totalBlocked: 0,
        sessionsCount: 0,
        lastActive: Date.now()
      };
      
      if (newStats.blocked) {
        stats.totalBlocked += newStats.blocked;
      }
      
      stats.lastActive = Date.now();
      
      await chrome.storage.local.set({ stats });
    } catch (error) {
      this.error('Failed to update stats:', error);
    }
  }

  // 更新会话统计
  async updateSessionStats() {
    try {
      const result = await chrome.storage.local.get(['stats']);
      const stats = result.stats || {
        totalBlocked: 0,
        sessionsCount: 0,
        lastActive: Date.now()
      };
      
      const now = Date.now();
      const timeDiff = now - stats.lastActive;
      
      // 如果超过30分钟没有活动，算作新会话
      if (timeDiff > 30 * 60 * 1000) {
        stats.sessionsCount += 1;
      }
      
      stats.lastActive = now;
      await chrome.storage.local.set({ stats });
    } catch (error) {
      this.error('Failed to update session stats:', error);
    }
  }

  // 提取域名
  extractDomain(url) {
    try {
      if (!url) return null;
      
      const urlObj = new URL(url);
      return urlObj.hostname.replace(/^www\./, '');
    } catch (error) {
      return null;
    }
  }

  // 日志记录
  log(...args) {
    console.log('[Website Cleaner Background]', ...args);
  }

  // 错误记录
  error(...args) {
    console.error('[Website Cleaner Background]', ...args);
  }

  // 处理元素选择结果
  async handleElementSelected(data, tab) {
    try {
      const { selector, elementInfo, selectedRuleIndex } = data;
      
      // 验证数据
      if (!selector || !elementInfo) {
        console.error('[Background] 选择器数据无效:', data);
        return;
      }
      
      if (!tab || !tab.url) {
        console.error('[Background] 无法获取标签页信息');
        return;
      }
      
      // 提取域名
      const domain = this.extractDomain(tab.url);
      if (!domain) {
        console.error('[Background] 无法提取域名:', tab.url);
        return;
      }
      
      console.log('[Background] 处理元素选择结果:', {
        selector: selector,
        domain: domain,
        elementInfo: elementInfo,
        selectedRuleIndex: selectedRuleIndex
      });
      
      // 构建options页面URL，传递选择器信息
      const optionsUrl = chrome.runtime.getURL('options.html');
      let url = `${optionsUrl}?action=add_selector&selector=${encodeURIComponent(selector)}&domain=${encodeURIComponent(domain)}&elementInfo=${encodeURIComponent(JSON.stringify(elementInfo))}`;
      
      // 如果有选中的规则索引，添加到URL中
      if (selectedRuleIndex && selectedRuleIndex !== 'null' && selectedRuleIndex !== 'undefined' && selectedRuleIndex.toString().trim() !== '') {
        url += `&selectedRuleIndex=${encodeURIComponent(selectedRuleIndex)}`;
      }
      
      console.log('[Background] 打开设置页面，传递选择器信息');
      
      // 打开设置页面
      await chrome.tabs.create({ url });
      
      console.log('[Background] 设置页面已打开');
    } catch (error) {
      console.error('[Background] 处理元素选择结果失败:', error);
    }
  }
}

// 初始化后台管理器
const backgroundManager = new BackgroundManager();
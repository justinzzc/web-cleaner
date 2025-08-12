// popup.js - 弹出页面脚本

class PopupManager {
  constructor() {
    this.currentTab = null;
    this.settings = null;
    this.rulesApplied =[];
    this.init();
  }

  async init() {
    await this.loadCurrentTab();
    await this.loadSettings();
    this.setupEventListeners();
    this.updateUI();
  }

  // 获取当前标签页信息
  async loadCurrentTab() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      this.currentTab = tab;
    } catch (error) {
      console.error('获取当前标签页失败:', error);
    }
  }

  // 加载设置
  async loadSettings() {
    try {
      const result = await chrome.storage.local.get(['enabled', 'rules', 'whitelist', 'settings']);
      const settings = result.settings || {};
      this.settings = {
        enabled: settings.enabled ?? result.enabled ?? true,
        rules: result.rules ?? [],
        whitelist: result.whitelist ?? [],
        settings: settings
      };
    } catch (error) {
      console.error('加载设置失败:', error);
      this.settings = {
        enabled: true,
        rules: [],
        whitelist: [],
        settings: {}
      };
    }
  }

  // 设置事件监听器
  setupEventListeners() {
    // 主开关
    const mainSwitch = document.getElementById('main-switch');
    if (mainSwitch) {
      mainSwitch.addEventListener('change', (e) => {
        this.toggleMainSwitch(e.target.checked);
      });
    }

    // 禁用当前网站
    const disableSiteBtn = document.getElementById('disable-site');
    if (disableSiteBtn) {
      disableSiteBtn.addEventListener('click', () => {
        this.toggleSiteWhitelist();
      });
    }

    // 刷新页面
    const refreshBtn = document.getElementById('refresh-page');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', () => {
        this.refreshCurrentPage();
      });
    }

    // 打开设置
    const optionsBtn = document.getElementById('open-options');
    if (optionsBtn) {
      optionsBtn.addEventListener('click', () => {
        this.openOptionsPage();
      });
    }

    // 元素选择器
    const elementPickerBtn = document.getElementById('element-picker');
    if (elementPickerBtn) {
      elementPickerBtn.addEventListener('click', () => {
        this.startElementPicker();
      });
    }

    // 网站图标加载失败处理
    const siteFavicon = document.getElementById('site-favicon');
    if (siteFavicon) {
      siteFavicon.addEventListener('error', () => {
        siteFavicon.style.display = 'none';
      });
    }
  }

  // 更新UI界面
  async updateUI() {
    this.updateMainSwitch();
    this.updateWebsiteInfo();
    this.updateStats();
    this.updateButtons();
    this.updateRuleSelector();
  }

  // 更新主开关状态
  updateMainSwitch() {
    const mainSwitch = document.getElementById('main-switch');
    const toggleTitle = document.getElementById('toggle-title');
    const toggleDesc = document.getElementById('toggle-desc');
    
    if (mainSwitch) {
      mainSwitch.checked = this.settings.enabled;
    }
    
    if (toggleTitle) {
      toggleTitle.textContent = this.settings.enabled ? '插件已启用' : '插件已禁用';
    }
    
    if (toggleDesc) {
      toggleDesc.textContent = this.settings.enabled 
        ? '正在为支持的网站应用净化规则' 
        : '点击开关启用净化功能';
    }
  }

  // 更新网站信息
  updateWebsiteInfo() {
    if (!this.currentTab) return;

    const siteName = document.getElementById('site-name');
    const siteStatus = document.getElementById('site-status');
    const siteFavicon = document.getElementById('site-favicon');
    const siteIconFallback = document.getElementById('site-icon-fallback');

    // 更新网站名称
    if (siteName) {
      const domain = this.extractDomain(this.currentTab.url);
      siteName.textContent = domain || '未知网站';
    }

    // 更新网站图标
    if (siteFavicon && this.currentTab.favIconUrl) {
      siteFavicon.src = this.currentTab.favIconUrl;
      siteFavicon.style.display = 'block';
      if (siteIconFallback) {
        siteIconFallback.style.display = 'none';
      }
    } else {
      if (siteFavicon) {
        siteFavicon.style.display = 'none';
      }
      if (siteIconFallback) {
        siteIconFallback.style.display = 'flex';
      }
    }

    // 更新网站状态
    if (siteStatus) {
      const status = this.getWebsiteStatus();
      siteStatus.textContent = status.text;
      siteStatus.className = `status-badge ${status.class}`;
    }
  }

  // 获取网站状态
  getWebsiteStatus() {
    if (!this.currentTab) {
      return { text: '未知', class: '' };
    }

    const domain = this.extractDomain(this.currentTab.url);
    
    // 检查是否在白名单中
    if (this.settings.whitelist.includes(domain)) {
      return { text: '已禁用', class: 'disabled' };
    }

    // 检查是否有应用的规则（使用统计数据）
    const hasAppliedRules = this.rulesApplied.length > 0;

    if (hasAppliedRules) {
      return { text: '已支持', class: 'supported' };
    } else {
      return { text: '未支持', class: 'unsupported' };
    }
  }

  // 更新统计信息
  async updateStats() {
    const removedCount = document.getElementById('removed-count');
    const rulesCount = document.getElementById('rules-count');

    if (!this.currentTab) return;

    try {
      // 向content script请求统计信息
      const response = await chrome.tabs.sendMessage(this.currentTab.id, {
        type: 'GET_STATS'
      });

      if (response && response.success && response.data) {
        const stats = response.data;
        console.log('[Popup] Received stats:', stats); // 调试日志
        
        // 保存应用规则数据供规则选择器使用
        this.rulesApplied = stats.rulesApplied || [];
        
        if (removedCount) {
          // 已移除元素 = 移除的元素 + 隐藏的元素
          const totalRemoved = (stats.elementsRemoved || 0) + (stats.elementsHidden || 0);
          removedCount.textContent = totalRemoved;
        }
        if (rulesCount) {
          // 应用的规则数量
          rulesCount.textContent = stats.rulesApplied.length || 0;
        }
      } else {
        console.warn('[Popup] Invalid stats response:', response);
        if (removedCount) removedCount.textContent = '0';
        if (rulesCount) rulesCount.textContent = '0';
      }
    } catch (error) {
      console.error('[Popup] Failed to get stats:', error);
      // 如果无法获取统计信息，显示默认值
      if (removedCount) removedCount.textContent = '0';
      if (rulesCount) rulesCount.textContent = '0';
    }
  }

  // 更新按钮状态
  updateButtons() {
    const disableSiteBtn = document.getElementById('disable-site');
    const refreshBtn = document.getElementById('refresh-page');

    if (!this.currentTab) return;

    const domain = this.extractDomain(this.currentTab.url);
    const isWhitelisted = this.settings.whitelist.includes(domain);

    if (disableSiteBtn) {
      disableSiteBtn.textContent = isWhitelisted ? '启用当前网站' : '禁用当前网站';
      disableSiteBtn.disabled = !domain;
    }

    if (refreshBtn) {
      refreshBtn.disabled = !this.currentTab.id;
    }
  }

  // 更新规则选择器
  updateRuleSelector() {
    const ruleSelector = document.getElementById('rule-selector');
    if (!ruleSelector) return;

    // 清空现有选项
    ruleSelector.innerHTML = '';

    if (!this.settings.rules || this.settings.rules.length === 0) {
      // 如果没有规则，只添加"新增规则"选项
      const newRuleOption = document.createElement('option');
      newRuleOption.value = 'new';
      newRuleOption.textContent = '新增规则';
      ruleSelector.appendChild(newRuleOption);
      return;
    }

    // 使用统计数据中的应用规则信息
    const applicableRules = [];
    const otherRules = [];

    // 分类规则：使用统计数据确定应用规则
    this.settings.rules.forEach((rule, index) => {
      if (this.rulesApplied.includes(rule.id)) {
        applicableRules.push({ rule, index });
      } else {
        otherRules.push({ rule, index });
      }
    });

    // 对应用的规则按名称排序
    applicableRules.sort((a, b) => {
      const nameA = a.rule.name || `规则 ${a.index + 1}`;
      const nameB = b.rule.name || `规则 ${b.index + 1}`;
      return nameA.localeCompare(nameB);
    });

    let defaultSelected = false;

    // 添加应用于当前页面的规则（放在最前面）
    applicableRules.forEach(({ rule, index }) => {
      const option = document.createElement('option');
      option.value = index.toString();
      option.textContent = `${rule.name || `规则 ${index + 1}`} (当前应用)`;
      ruleSelector.appendChild(option);
      
      // 默认选中第一个应用的规则
      if (!defaultSelected) {
        option.selected = true;
        defaultSelected = true;
      }
    });

    // 添加其他规则
    otherRules.forEach(({ rule, index }) => {
      const option = document.createElement('option');
      option.value = index.toString();
      option.textContent = rule.name || `规则 ${index + 1}`;
      ruleSelector.appendChild(option);
    });

    // 添加"新增规则"选项（放在最后）
    const newRuleOption = document.createElement('option');
    newRuleOption.value = 'new';
    newRuleOption.textContent = '新增规则';
    ruleSelector.appendChild(newRuleOption);

    // 如果没有应用的规则，默认选中"新增规则"
    if (!defaultSelected) {
      newRuleOption.selected = true;
    }
  }

  // 切换主开关
  async toggleMainSwitch(enabled) {
    try {
      // 更新本地设置
      const settings = { ...this.settings.settings, enabled };
      await chrome.storage.local.set({ 
        enabled, // 向后兼容
        settings 
      });
      this.settings.enabled = enabled;
      this.settings.settings = settings;
      this.updateUI();
      
      // 通知background script
      chrome.runtime.sendMessage({
        type: 'TOGGLE_ENABLED',
        data: { enabled }
      });
      
      // 只有在禁用状态时才刷新页面
      if (!enabled) {
        this.refreshCurrentPage();
      }
    } catch (error) {
      console.error('切换主开关失败:', error);
    }
  }

  // 切换网站白名单状态
  async toggleSiteWhitelist() {
    if (!this.currentTab) return;

    const domain = this.extractDomain(this.currentTab.url);
    if (!domain) return;

    try {
      const whitelist = [...this.settings.whitelist];
      const index = whitelist.indexOf(domain);
      let enabled = false;
      if (index > -1) {
        whitelist.splice(index, 1);
        enabled = true;
      } else {
        whitelist.push(domain);
        enabled = false;
      }

      await chrome.storage.local.set({ whitelist });
      this.settings.whitelist = whitelist;
      this.updateUI();
       // 只有在禁用状态时才刷新页面
      if (!enabled) {
        // 刷新页面以应用更改
        this.refreshCurrentPage();
      }
    } catch (error) {
      console.error('切换网站白名单失败:', error);
    }
  }

  // 刷新当前页面
  refreshCurrentPage() {
    if (this.currentTab && this.currentTab.id) {
      chrome.tabs.reload(this.currentTab.id);
      window.close();
    }
  }

  // 打开设置页面
  openOptionsPage() {
    chrome.runtime.openOptionsPage();
    window.close();
  }

  // 提取域名
  extractDomain(url) {
    try {
      const urlObj = new URL(url);
      return urlObj.hostname;
    } catch (error) {
      return null;
    }
  }

  // 检查URL是否匹配规则
  matchesRule(url, rule) {
    if (!rule.website || !rule.website.urlPattern) return false;
    
    try {
      const pattern = rule.website.urlPattern.replace(/\*/g, '.*');
      const regex = new RegExp(pattern);
      return regex.test(url);
    } catch (error) {
      return false;
    }
  }

  // 启动元素选择器
  async startElementPicker() {
    if (!this.currentTab) {
      console.error('无法获取当前标签页');
      return;
    }

    // 获取选中的规则
    const ruleSelector = document.getElementById('rule-selector');
    if (!ruleSelector) {
      console.error('无法找到规则选择器');
      return;
    }

    const selectedRuleValue = ruleSelector.value;
    this.selectedRuleIndex = selectedRuleValue === 'new' ? 'new' : parseInt(selectedRuleValue);

    try {
      // 更新按钮状态
      const elementPickerBtn = document.getElementById('element-picker');
      if (elementPickerBtn) {
        elementPickerBtn.disabled = true;
        elementPickerBtn.textContent = '选择中...';
      }

      // 向content script发送启动元素选择器的消息
      const response = await chrome.tabs.sendMessage(this.currentTab.id, {
        type: 'START_ELEMENT_PICKER'
      });

      if (response && response.success) {
        // 监听来自content script的消息
        this.setupElementPickerListener();
        // 关闭弹窗，让用户可以选择元素
        window.close();
      } else {
        throw new Error('启动元素选择器失败');
      }
    } catch (error) {
      console.error('启动元素选择器失败:', error);
      // 恢复按钮状态
      const elementPickerBtn = document.getElementById('element-picker');
      if (elementPickerBtn) {
        elementPickerBtn.disabled = false;
        elementPickerBtn.textContent = '选择页面元素';
      }
      alert('启动元素选择器失败，请确保页面已完全加载');
    }
  }

  // 设置元素选择器监听器
  setupElementPickerListener() {
    // 监听来自content script的元素选择结果
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message.type === 'ELEMENT_SELECTED') {
        this.handleElementSelected(message.data);
        sendResponse({ success: true });
      } else if (message.type === 'ELEMENT_PICKER_CANCELLED') {
        this.handleElementPickerCancelled();
        sendResponse({ success: true });
      }
    });
  }

  // 处理元素选择结果
  async handleElementSelected(data) {
    const { selector, elementInfo } = data;
    
    try {
      const domain = this.extractDomain(this.currentTab.url);
      const optionsUrl = chrome.runtime.getURL('options.html');
      
      let url;
      if (this.selectedRuleIndex === 'new') {
        // 创建新规则
        url = `${optionsUrl}?action=add_selector&selector=${encodeURIComponent(selector)}&domain=${encodeURIComponent(domain)}&elementInfo=${encodeURIComponent(JSON.stringify(elementInfo))}`;
      } else {
        // 添加到现有规则
        url = `${optionsUrl}?action=add_selector_to_rule&ruleIndex=${this.selectedRuleIndex}&selector=${encodeURIComponent(selector)}&domain=${encodeURIComponent(domain)}&elementInfo=${encodeURIComponent(JSON.stringify(elementInfo))}`;
      }
      
      const newTab = await chrome.tabs.create({ url });
      console.log('已打开设置页面添加选择器:', selector, '到规则:', this.selectedRuleIndex);
    } catch (error) {
      console.error('处理元素选择结果失败:', error);
    }
  }

  // 处理元素选择器取消
  handleElementPickerCancelled() {
    console.log('元素选择器已取消');
  }
}

// 初始化弹出页面
document.addEventListener('DOMContentLoaded', () => {
  new PopupManager();
});
// options.js - 选项页面脚本

class OptionsManager {
  constructor() {
    this.data = {
      rules: [],
      whitelist: [],
      settings: {
        autoApply: true,
        showNotifications: false,
        debugMode: false
      }
    };
    this.currentEditingRule = null;
    this.init();
  }

  async init() {
    await this.loadData();
    this.setupEventListeners();
    this.setupTabNavigation();
    this.renderAllTabs();
  }

  // 加载数据
  async loadData() {
    try {
      const result = await chrome.storage.local.get(['rules', 'whitelist', 'settings']);
      this.data.rules = result.rules || [];
      this.data.whitelist = result.whitelist || [];
      this.data.settings = { ...this.data.settings, ...(result.settings || {}) };
    } catch (error) {
      console.error('加载数据失败:', error);
    }
  }

  // 保存数据
  async saveData() {
    try {
      await chrome.storage.local.set({
        rules: this.data.rules,
        whitelist: this.data.whitelist,
        settings: this.data.settings
      });
    } catch (error) {
      console.error('保存数据失败:', error);
    }
  }

  // 设置事件监听器
  setupEventListeners() {
    // 规则相关
    document.getElementById('add-rule-btn').addEventListener('click', () => this.openRuleModal());
    document.getElementById('rules-search').addEventListener('input', (e) => this.filterRules(e.target.value));
    
    // 白名单相关
    document.getElementById('add-whitelist-btn').addEventListener('click', () => this.addWhitelistDomain());
    document.getElementById('whitelist-domain').addEventListener('keypress', (e) => {
      if (e.key === 'Enter') this.addWhitelistDomain();
    });
    
    // 设置相关
    document.getElementById('auto-apply').addEventListener('change', (e) => this.updateSetting('autoApply', e.target.checked));
    document.getElementById('show-notifications').addEventListener('change', (e) => this.updateSetting('showNotifications', e.target.checked));
    document.getElementById('debug-mode').addEventListener('change', (e) => this.updateSetting('debugMode', e.target.checked));
    
    // 导入导出相关
    document.getElementById('export-btn').addEventListener('click', () => this.exportConfig());
    document.getElementById('import-btn').addEventListener('click', () => document.getElementById('import-file').click());
    document.getElementById('import-file').addEventListener('change', (e) => this.importConfig(e));
    
    // 模态框相关
    document.getElementById('close-modal').addEventListener('click', () => this.closeRuleModal());
    document.getElementById('cancel-btn').addEventListener('click', () => this.closeRuleModal());
    document.getElementById('rule-form').addEventListener('submit', (e) => this.saveRule(e));
    document.getElementById('add-selector-btn').addEventListener('click', () => this.addSelectorField());
    
    // 确认删除模态框
    document.getElementById('confirm-cancel').addEventListener('click', () => this.closeConfirmModal());
    document.getElementById('confirm-delete').addEventListener('click', () => this.confirmDelete());
    
    // 点击模态框外部关闭
    document.getElementById('rule-modal').addEventListener('click', (e) => {
      if (e.target.id === 'rule-modal') this.closeRuleModal();
    });
    document.getElementById('confirm-modal').addEventListener('click', (e) => {
      if (e.target.id === 'confirm-modal') this.closeConfirmModal();
    });
  }

  // 设置标签页导航
  setupTabNavigation() {
    const navItems = document.querySelectorAll('.nav-item');
    navItems.forEach(item => {
      item.addEventListener('click', () => {
        const tabId = item.dataset.tab;
        this.switchTab(tabId);
      });
    });
  }

  // 切换标签页
  switchTab(tabId) {
    // 更新导航状态
    document.querySelectorAll('.nav-item').forEach(item => {
      item.classList.remove('active');
    });
    document.querySelector(`[data-tab="${tabId}"]`).classList.add('active');
    
    // 更新内容显示
    document.querySelectorAll('.tab-content').forEach(content => {
      content.classList.remove('active');
    });
    document.getElementById(`${tabId}-tab`).classList.add('active');
  }

  // 渲染所有标签页
  renderAllTabs() {
    this.renderRulesTable();
    this.renderWhitelistTable();
    this.renderSettings();
  }

  // 渲染规则表格
  renderRulesTable(filteredRules = null) {
    const tbody = document.getElementById('rules-tbody');
    const rules = filteredRules || this.data.rules;
    
    if (rules.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" class="empty-state">
            <div>
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" stroke="currentColor" stroke-width="2"/>
                <polyline points="14,2 14,8 20,8" stroke="currentColor" stroke-width="2"/>
              </svg>
              <h3>暂无规则</h3>
              <p>点击"添加规则"按钮创建您的第一个净化规则</p>
            </div>
          </td>
        </tr>
      `;
      return;
    }
    
    tbody.innerHTML = rules.map(rule => `
      <tr>
        <td>
          <span class="status-badge ${rule.enabled ? 'enabled' : 'disabled'}">
            ${rule.enabled ? '启用' : '禁用'}
          </span>
        </td>
        <td>
          <div>
            <strong>${this.escapeHtml(rule.name)}</strong>
            ${rule.description ? `<br><small style="color: #666;">${this.escapeHtml(rule.description)}</small>` : ''}
          </div>
        </td>
        <td>${this.escapeHtml(rule.website?.domain || '')}</td>
        <td>
          <span class="type-badge ${rule.type}">
            ${rule.type === 'preset' ? '预设' : '自定义'}
          </span>
        </td>
        <td>${rule.selectors?.length || 0}</td>
        <td>
          <div class="action-buttons">
            <button class="action-btn toggle ${rule.enabled ? '' : 'disabled'}" 
                    onclick="optionsManager.toggleRule('${rule.id}')">
              ${rule.enabled ? '禁用' : '启用'}
            </button>
            ${rule.type === 'custom' ? `
              <button class="action-btn edit" onclick="optionsManager.editRule('${rule.id}')">
                编辑
              </button>
              <button class="action-btn delete" onclick="optionsManager.deleteRule('${rule.id}')">
                删除
              </button>
            ` : ''}
          </div>
        </td>
      </tr>
    `).join('');
  }

  // 渲染白名单表格
  renderWhitelistTable() {
    const list = document.getElementById('whitelist-list');
    
    if (this.data.whitelist.length === 0) {
      list.innerHTML = `
        <li class="empty-state">
          <div>
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M18 6L6 18" stroke="currentColor" stroke-width="2"/>
              <path d="M6 6l12 12" stroke="currentColor" stroke-width="2"/>
            </svg>
            <h3>白名单为空</h3>
            <p>添加域名到白名单，这些网站将不会应用净化规则</p>
          </div>
        </li>
      `;
      return;
    }
    
    list.innerHTML = this.data.whitelist.map(domain => `
      <li class="whitelist-item">
        <span class="whitelist-domain">${this.escapeHtml(domain)}</span>
        <button class="remove-whitelist-btn" onclick="optionsManager.removeWhitelistDomain('${domain}')">
          移除
        </button>
      </li>
    `).join('');
  }

  // 渲染设置
  renderSettings() {
    document.getElementById('auto-apply').checked = this.data.settings.autoApply;
    document.getElementById('show-notifications').checked = this.data.settings.showNotifications;
    document.getElementById('debug-mode').checked = this.data.settings.debugMode;
  }

  // 过滤规则
  filterRules(searchTerm) {
    if (!searchTerm.trim()) {
      this.renderRulesTable();
      return;
    }
    
    const filtered = this.data.rules.filter(rule => 
      rule.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      rule.description?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      rule.website?.domain?.toLowerCase().includes(searchTerm.toLowerCase())
    );
    
    this.renderRulesTable(filtered);
  }

  // 切换规则状态
  async toggleRule(ruleId) {
    const rule = this.data.rules.find(r => r.id === ruleId);
    if (rule) {
      rule.enabled = !rule.enabled;
      rule.updatedAt = Date.now();
      await this.saveData();
      this.renderRulesTable();
    }
  }

  // 编辑规则
  editRule(ruleId) {
    const rule = this.data.rules.find(r => r.id === ruleId);
    if (rule) {
      this.currentEditingRule = rule;
      this.openRuleModal(rule);
    }
  }

  // 删除规则
  deleteRule(ruleId) {
    this.currentEditingRule = this.data.rules.find(r => r.id === ruleId);
    if (this.currentEditingRule) {
      document.getElementById('confirm-message').textContent = 
        `确定要删除规则
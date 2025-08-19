// options.js - 选项页面脚本

class OptionsManager {
  constructor() {
    this.data = {
      rules: [],
      whitelist: [],
      settings: {
        autoApply: true,
        showNotifications: false,
        debugMode: false,
        cleanCopy: false,
      },
    };
    this.currentEditingRule = null;
    this.init();
  }

  async init() {
    await this.loadData();
    this.setupEventListeners();
    this.setupTabNavigation();
    this.renderAllTabs();

    // 检查URL参数，处理来自元素选择器的数据
    this.handleUrlParameters();
  }

  // 加载数据
  async loadData() {
    try {
      console.log('[Options] 开始加载数据...');
      const result = await chrome.storage.local.get([
        "rules",
        "whitelist",
        "settings",
      ]);
      this.data.rules = result.rules || [];
      this.data.whitelist = result.whitelist || [];
      this.data.settings = {
        ...this.data.settings,
        ...(result.settings || {}),
      };
      
      console.log('[Options] 数据加载完成:', {
        settings: this.data.settings,
        rulesCount: this.data.rules.length,
        whitelistCount: this.data.whitelist.length
      });

      // 向后兼容性处理：为现有选择器添加默认enabled状态和name字段支持
      let needsSave = false;
      this.data.rules.forEach((rule) => {
        if (rule.selectors && Array.isArray(rule.selectors)) {
          rule.selectors.forEach((selector) => {
            if (selector.enabled === undefined) {
              selector.enabled = true;
              needsSave = true;
            }
            // name字段是可选的，不需要默认值，但确保它是字符串类型（如果存在）
            if (
              selector.name !== undefined &&
              typeof selector.name !== "string"
            ) {
              selector.name = String(selector.name);
              needsSave = true;
            }
          });
        }
      });

      // 数据清理：检查并修复损坏的选择器数据
      const cleanupResult = this.cleanupInvalidSelectors();
      if (cleanupResult.hasChanges) {
        needsSave = true;
        console.warn(
          `Cleaned up ${cleanupResult.removedCount} invalid selectors from stored data`
        );
      }

      // 如果有更新，保存数据
      if (needsSave) {
        console.log('[Options] 数据需要更新，保存中...');
        await this.saveData();
      }
    } catch (error) {
      console.error('[Options] 加载数据失败:', error);
    }
  }

  // 保存数据
  async saveData() {
    try {
      console.log('[Options] 保存数据:', {
        settings: this.data.settings,
        rulesCount: this.data.rules.length,
        whitelistCount: this.data.whitelist.length
      });
      await chrome.storage.local.set({
        rules: this.data.rules,
        whitelist: this.data.whitelist,
        settings: this.data.settings,
      });
      console.log('[Options] 数据已保存成功');
    } catch (error) {
      console.error('[Options] 保存数据失败:', error);
    }
  }

  // 设置事件监听器
  setupEventListeners() {
    // 规则相关
    document
      .getElementById("add-rule-btn")
      .addEventListener("click", () => this.openRuleModal());
    document
      .getElementById("rules-search")
      .addEventListener("input", (e) => this.filterRules(e.target.value));

    // 白名单相关
    document
      .getElementById("add-whitelist-btn")
      .addEventListener("click", () => this.addWhitelistDomain());
    document
      .getElementById("whitelist-domain")
      .addEventListener("keypress", (e) => {
        if (e.key === "Enter") this.addWhitelistDomain();
      });

    // 设置相关
    document
      .getElementById("auto-apply")
      .addEventListener("change", (e) =>
        this.updateSetting("autoApply", e.target.checked)
      );
    document
      .getElementById("show-notifications")
      .addEventListener("change", (e) =>
        this.updateSetting("showNotifications", e.target.checked)
      );
    document
      .getElementById("debug-mode")
      .addEventListener("change", (e) =>
        this.updateSetting("debugMode", e.target.checked)
      );
    document
      .getElementById("clean-copy")
      .addEventListener("change", (e) =>
        this.updateSetting("cleanCopy", e.target.checked)
      );

    // 导入导出相关
    document
      .getElementById("export-btn")
      .addEventListener("click", () => this.exportConfig());
    document
      .getElementById("import-btn")
      .addEventListener("click", () =>
        document.getElementById("import-file").click()
      );
    document
      .getElementById("import-file")
      .addEventListener("change", (e) => this.importConfig(e));

    // 模态框相关
    document
      .getElementById("close-modal")
      .addEventListener("click", () => this.closeRuleModal());
    document
      .getElementById("cancel-btn")
      .addEventListener("click", () => this.closeRuleModal());
    document
      .getElementById("rule-form")
      .addEventListener("submit", (e) => this.saveRule(e));
    document
      .getElementById("add-selector-btn")
      .addEventListener("click", () => this.addSelectorField());

    // 确认删除模态框
    document
      .getElementById("confirm-cancel")
      .addEventListener("click", () => this.closeConfirmModal());
    document
      .getElementById("confirm-delete")
      .addEventListener("click", () => this.confirmDelete());

    // 点击模态框外部关闭
    document.getElementById("rule-modal").addEventListener("click", (e) => {
      if (e.target.id === "rule-modal") this.closeRuleModal();
    });
    document.getElementById("confirm-modal").addEventListener("click", (e) => {
      if (e.target.id === "confirm-modal") this.closeConfirmModal();
    });

    // 规则表格事件委托
    document
      .getElementById("rules-tbody")
      .addEventListener("click", async (e) => {
        const button = e.target.closest("button[data-action]");
        if (!button) return;

        const action = button.dataset.action;
        const ruleId = button.dataset.ruleId;

        switch (action) {
          case "toggle":
            await this.toggleRule(ruleId);
            break;
          case "edit":
            this.editRule(ruleId);
            break;
          case "delete":
            this.deleteRule(ruleId);
            break;
          case "copy":
            await this.copyRule(ruleId);
            break;
        }
      });

    // 白名单列表事件委托
    document.getElementById("whitelist-list").addEventListener("click", (e) => {
      const button = e.target.closest('button[data-action="remove-whitelist"]');
      if (!button) return;

      const domain = button.dataset.domain;
      this.removeWhitelistDomain(domain);
    });

    // 选择器容器事件委托
    document
      .getElementById("selectors-container")
      .addEventListener("click", (e) => {
        const button = e.target.closest(
          'button[data-action="remove-selector"]'
        );
        if (!button) return;

        button.closest(".selector-item").remove();
      });

    // 选择器开关事件委托
    document
      .getElementById("selectors-container")
      .addEventListener("change", (e) => {
        if (e.target.classList.contains("selector-enabled")) {
          this.handleSelectorToggle(e.target);
        }
      });

    // 批量操作按钮
    document
      .getElementById("enable-all-selectors")
      .addEventListener("click", () => this.enableAllSelectors());
    document
      .getElementById("disable-all-selectors")
      .addEventListener("click", () => this.disableAllSelectors());
  }

  // 设置标签页导航
  setupTabNavigation() {
    const navItems = document.querySelectorAll(".nav-item");
    navItems.forEach((item) => {
      item.addEventListener("click", () => {
        const tabId = item.dataset.tab;
        this.switchTab(tabId);
      });
    });
  }

  // 切换标签页
  switchTab(tabId) {
    // 更新导航状态
    document.querySelectorAll(".nav-item").forEach((item) => {
      item.classList.remove("active");
    });
    document.querySelector(`[data-tab="${tabId}"]`).classList.add("active");

    // 更新内容显示
    document.querySelectorAll(".tab-content").forEach((content) => {
      content.classList.remove("active");
    });
    document.getElementById(`${tabId}-tab`).classList.add("active");
  }

  // 渲染所有标签页
  renderAllTabs() {
    this.renderRulesTable();
    this.renderWhitelistTable();
    this.renderSettings();
  }

  // 渲染规则表格
  renderRulesTable(filteredRules = null) {
    const tbody = document.getElementById("rules-tbody");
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

    tbody.innerHTML = rules
      .map(
        (rule) => `
      <tr>
        <td>
        <button class="action-btn toggle ${rule.enabled ? "" : "disabled"}" 
                    data-action="toggle" data-rule-id="${rule.id}">
              ${rule.enabled ? "启用" : "禁用"}
            </button>
        </td>
        <td>
          <div>
            <strong>${this.escapeHtml(rule.name)}</strong>
            ${
              rule.description
                ? `<br><small style="color: #666;">${this.escapeHtml(
                    rule.description
                  )}</small>`
                : ""
            }
          </div>
        </td>
        <td>${this.escapeHtml(rule.website?.domain || "")}</td>
        <td>
          <span class="type-badge ${rule.type}">
            ${rule.type === "preset" ? "预设" : "自定义"}
          </span>
        </td>
        <td>
          <div class="selectors-info">
            <span class="selector-count">${this.getSelectorCountDisplay(
              rule.selectors
            )}</span>
            ${
              rule.selectors && rule.selectors.length > 0
                ? `
              <div class="selector-list">
                ${this.getEnabledSelectorsDisplay(rule.selectors)}
              </div>
            `
                : ""
            }
          </div>
        </td>
        <td>
          <div class="action-buttons">
            
            ${
              rule.type === "custom"
                ? `
              <button class="action-btn edit" data-action="edit" data-rule-id="${rule.id}">
                编辑
              </button>
              <button class="action-btn delete" data-action="delete" data-rule-id="${rule.id}">
                删除
              </button>
            `
                : `
              <button class="action-btn copy" data-action="copy" data-rule-id="${rule.id}">
                复制
              </button>
            `
            }
          </div>
        </td>
      </tr>
    `
      )
      .join("");
  }

  // 渲染白名单表格
  renderWhitelistTable() {
    const list = document.getElementById("whitelist-list");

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

    list.innerHTML = this.data.whitelist
      .map(
        (domain) => `
      <li class="whitelist-item">
        <span class="whitelist-domain">${this.escapeHtml(domain)}</span>
        <button class="remove-whitelist-btn" data-action="remove-whitelist" data-domain="${this.escapeHtml(
          domain
        )}">
          移除
        </button>
      </li>
    `
      )
      .join("");
  }

  // 渲染设置
  renderSettings() {
    console.log('[Options] 渲染设置界面:', this.data.settings);
    document.getElementById("auto-apply").checked =
      this.data.settings.autoApply;
    document.getElementById("show-notifications").checked =
      this.data.settings.showNotifications;
    document.getElementById("debug-mode").checked =
      this.data.settings.debugMode;
    document.getElementById("clean-copy").checked =
      this.data.settings.cleanCopy;
    console.log('[Options] 设置界面渲染完成');
  }

  // 过滤规则
  filterRules(searchTerm) {
    if (!searchTerm.trim()) {
      this.renderRulesTable();
      return;
    }

    const filtered = this.data.rules.filter(
      (rule) =>
        rule.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        rule.description?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        rule.website?.domain?.toLowerCase().includes(searchTerm.toLowerCase())
    );

    this.renderRulesTable(filtered);
  }

  // 切换规则状态
  async toggleRule(ruleId) {
    const rule = this.data.rules.find((r) => r.id === ruleId);
    if (rule) {
      rule.enabled = !rule.enabled;
      rule.updatedAt = Date.now();
      await this.saveData();
      this.renderRulesTable();
    }
  }

  // 编辑规则
  editRule(ruleId) {
    const rule = this.data.rules.find((r) => r.id === ruleId);
    if (rule) {
      this.currentEditingRule = rule;
      this.openRuleModal(rule);
    }
  }

  // 删除规则
  deleteRule(ruleId) {
    this.currentEditingRule = this.data.rules.find((r) => r.id === ruleId);
    if (this.currentEditingRule) {
      document.getElementById(
        "confirm-message"
      ).textContent = `确定要删除规则 "${this.currentEditingRule.name}" 吗？`;
      document.getElementById("confirm-modal").style.display = "flex";
    }
  }

  // 打开规则编辑模态框
  openRuleModal(rule = null) {
    this.currentEditingRule = rule;
    const modal = document.getElementById("rule-modal");
    const title = document.getElementById("modal-title");
    const form = document.getElementById("rule-form");

    if (rule) {
      title.textContent = "编辑规则";
      document.getElementById("rule-name").value = rule.name;
      document.getElementById("rule-description").value =
        rule.description || "";
      document.getElementById("rule-domain").value = rule.website?.domain || "";
      document.getElementById("rule-url-pattern").value =
        rule.website?.urlPattern || "";

      // 清空现有选择器
      const container = document.getElementById("selectors-container");
      container.innerHTML = "";

      // 添加现有选择器
      if (rule.selectors && rule.selectors.length > 0) {
        rule.selectors.forEach((selector) => {
          this.addSelectorField(
            selector.cssSelector,
            selector.action,
            selector.enabled === true,
            selector.name || ""
          );
        });
      } else {
        this.addSelectorField();
      }
    } else {
      title.textContent = "添加规则";
      form.reset();
      const container = document.getElementById("selectors-container");
      container.innerHTML = "";
      this.addSelectorField();
    }

    modal.style.display = "flex";
  }

  // 关闭规则编辑模态框
  closeRuleModal() {
    document.getElementById("rule-modal").style.display = "none";
    this.currentEditingRule = null;
  }

  // 保存规则
  async saveRule(e) {
    e.preventDefault();

    const name = document.getElementById("rule-name").value.trim();
    const description = document
      .getElementById("rule-description")
      .value.trim();
    const domain = document.getElementById("rule-domain").value.trim();
    const urlPattern = document.getElementById("rule-url-pattern").value.trim();

    if (!name || !domain) {
      alert("请填写规则名称和域名");
      return;
    }

    // 收集选择器
    const selectorInputs = document.querySelectorAll(".selector-item");
    const selectors = [];
    const invalidSelectors = [];

    selectorInputs.forEach((item) => {
      const cssSelector = item.querySelector(".selector-input").value.trim();
      const name = item.querySelector(".selector-name").value.trim();
      // const action = item.querySelector(".action-select").value;
      const enabledCheckbox = item.querySelector(".selector-enabled");
      const enabled = enabledCheckbox ? enabledCheckbox.checked : true;

      if (cssSelector) {
        // 验证CSS选择器语法
        if (this.validateCSSSelector(cssSelector)) {
          const selectorObj = { cssSelector, /* action, */ enabled };
          if (name) {
            selectorObj.name = name;
          }
          selectors.push(selectorObj);
        } else {
          invalidSelectors.push(cssSelector);
        }
      }
    });

    if (invalidSelectors.length > 0) {
      alert(`以下选择器语法无效，请检查：\n${invalidSelectors.join("\n")}`);
      return;
    }

    if (selectors.length === 0) {
      alert("请至少添加一个选择器");
      return;
    }

    const rule = {
      id: this.currentEditingRule?.id || "custom-" + Date.now(),
      name,
      description,
      enabled: true,
      type: "custom",
      website: {
        domain,
        urlPattern: urlPattern || `*://${domain}/*`,
      },
      selectors,
      createdAt: this.currentEditingRule?.createdAt || Date.now(),
      updatedAt: Date.now(),
    };

    if (this.currentEditingRule) {
      // 编辑现有规则
      const index = this.data.rules.findIndex(
        (r) => r.id === this.currentEditingRule.id
      );
      if (index !== -1) {
        this.data.rules[index] = rule;
      }
    } else {
      // 添加新规则
      this.data.rules.push(rule);
    }

    await this.saveData();
    this.renderRulesTable();
    this.closeRuleModal();
  }

  // 添加选择器字段
  addSelectorField(
    cssSelector = "",
    action = "hide",
    enabled = true,
    name = ""
  ) {
    const container = document.getElementById("selectors-container");
    const selectorItem = document.createElement("div");
    selectorItem.className = enabled
      ? "selector-item"
      : "selector-item disabled";

    selectorItem.innerHTML = `
      <div class="selector-main">
        <label class="selector-toggle">
          <input type="checkbox" class="selector-enabled" ${
            enabled ? "checked" : ""
          }>
          <span class="toggle-slider"></span>
        </label>
        <div class="selector-inputs">
          <input type="text" class="selector-name" placeholder="选择器名称（可选）" value="${this.escapeHtml(
            name
          )}">
          <input type="text" class="selector-input" placeholder="例如：.adsbygoogle" value="${this.escapeHtml(
            cssSelector
          )}">
        </div>
      </div>
      
    `;
    /* <div class="selector-controls">
        <select class="action-select">
          <option value="remove" ${
            action === "remove" ? "selected" : ""
          }>移除</option>
          <option value="hide" ${
            action === "hide" ? "selected" : ""
          }>隐藏</option>
        </select>
        <button type="button" class="remove-selector-btn" data-action="remove-selector">&times;</button>
      </div> */

    container.appendChild(selectorItem);
  }

  // 添加白名单域名
  async addWhitelistDomain() {
    const input = document.getElementById("whitelist-domain");
    const domain = input.value.trim();

    if (!domain) {
      alert("请输入域名");
      return;
    }

    if (this.data.whitelist.includes(domain)) {
      alert("该域名已在白名单中");
      return;
    }

    this.data.whitelist.push(domain);
    await this.saveData();
    this.renderWhitelistTable();
    input.value = "";
  }

  // 移除白名单域名
  async removeWhitelistDomain(domain) {
    const index = this.data.whitelist.indexOf(domain);
    if (index !== -1) {
      this.data.whitelist.splice(index, 1);
      await this.saveData();
      this.renderWhitelistTable();
    }
  }

  // 更新设置
  async updateSetting(key, value) {
    console.log('[Options] 更新设置:', key, '=', value);
    this.data.settings[key] = value;
    await this.saveData();
  }

  // 处理选择器开关切换
  handleSelectorToggle(checkbox) {
    const selectorItem = checkbox.closest(".selector-item");
    if (checkbox.checked) {
      selectorItem.classList.remove("disabled");
    } else {
      selectorItem.classList.add("disabled");
    }
  }

  // 导出配置
  exportConfig() {
    const config = {
      rules: this.data.rules.filter((rule) => rule.type === "custom"),
      whitelist: this.data.whitelist,
      settings: this.data.settings,
      exportTime: new Date().toISOString(),
    };

    const blob = new Blob([JSON.stringify(config, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `website-cleaner-config-${
      new Date().toISOString().split("T")[0]
    }.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // 导入配置
  async importConfig(e) {
    const file = e.target.files[0];
    if (!file) return;

    try {
      const text = await file.text();
      const config = JSON.parse(text);

      if (config.rules && Array.isArray(config.rules)) {
        // 合并自定义规则
        const customRules = config.rules.filter(
          (rule) => rule.type === "custom"
        );
        customRules.forEach((rule) => {
          rule.id =
            "imported-" +
            Date.now() +
            "-" +
            Math.random().toString(36).substr(2, 9);
          rule.updatedAt = Date.now();
        });
        this.data.rules = [...this.data.rules, ...customRules];
      }

      if (config.whitelist && Array.isArray(config.whitelist)) {
        // 合并白名单
        config.whitelist.forEach((domain) => {
          if (!this.data.whitelist.includes(domain)) {
            this.data.whitelist.push(domain);
          }
        });
      }

      if (config.settings && typeof config.settings === "object") {
        this.data.settings = { ...this.data.settings, ...config.settings };
      }

      await this.saveData();
      this.renderAllTabs();
      alert("配置导入成功！");
    } catch (error) {
      console.error("导入配置失败:", error);
      alert("导入配置失败，请检查文件格式");
    }

    e.target.value = "";
  }

  // 关闭确认模态框
  closeConfirmModal() {
    document.getElementById("confirm-modal").style.display = "none";
    this.currentEditingRule = null;
  }

  // 确认删除
  async confirmDelete() {
    if (this.currentEditingRule) {
      const index = this.data.rules.findIndex(
        (r) => r.id === this.currentEditingRule.id
      );
      if (index !== -1) {
        this.data.rules.splice(index, 1);
        await this.saveData();
        this.renderRulesTable();
      }
    }
    this.closeConfirmModal();
  }

  // 复制规则
  async copyRule(ruleId) {
    const rule = this.data.rules.find((r) => r.id === ruleId);
    if (!rule) return;

    // 创建规则副本
    const copiedRule = {
      ...rule,
      id:
        "custom-" + Date.now() + "-" + Math.random().toString(36).substr(2, 9),
      name: rule.name + " (副本)",
      type: "custom",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    // 深拷贝网站和选择器信息
    if (rule.website) {
      copiedRule.website = { ...rule.website };
    }
    if (rule.selectors) {
      copiedRule.selectors = rule.selectors.map((selector) => ({
        ...selector,
      }));
    }

    // 直接添加到规则列表并保存
    this.data.rules.push(copiedRule);
    await this.saveData();
    this.renderRulesTable();

    // 显示成功提示
    alert(`规则 "${copiedRule.name}" 复制成功！`);
  }

  // 全部启用选择器
  enableAllSelectors() {
    const checkboxes = document.querySelectorAll(
      "#selectors-container .selector-enabled"
    );
    checkboxes.forEach((checkbox) => {
      if (!checkbox.checked) {
        checkbox.checked = true;
        this.handleSelectorToggle(checkbox);
      }
    });
  }

  // 全部禁用选择器
  disableAllSelectors() {
    const checkboxes = document.querySelectorAll(
      "#selectors-container .selector-enabled"
    );
    checkboxes.forEach((checkbox) => {
      if (checkbox.checked) {
        checkbox.checked = false;
        this.handleSelectorToggle(checkbox);
      }
    });
  }

  // 验证CSS选择器语法
  validateCSSSelector(selector) {
    try {
      // 创建一个临时元素来测试选择器
      const testElement = document.createElement("div");
      testElement.innerHTML = "<div></div>";
      testElement.querySelector(selector);
      return true;
    } catch (error) {
      console.error(`Invalid CSS selector: ${selector}`, error);
      return false;
    }
  }

  // 清理无效的选择器数据
  cleanupInvalidSelectors() {
    let hasChanges = false;
    let removedCount = 0;

    this.data.rules.forEach((rule) => {
      if (rule.selectors && Array.isArray(rule.selectors)) {
        const originalLength = rule.selectors.length;
        rule.selectors = rule.selectors.filter((selector) => {
          if (
            !selector.cssSelector ||
            typeof selector.cssSelector !== "string"
          ) {
            console.warn(
              `Removing invalid selector (missing cssSelector):`,
              selector
            );
            removedCount++;
            return false;
          }

          if (!this.validateCSSSelector(selector.cssSelector)) {
            console.warn(
              `Removing invalid CSS selector: ${selector.cssSelector}`
            );
            removedCount++;
            return false;
          }

          return true;
        });

        if (rule.selectors.length !== originalLength) {
          hasChanges = true;
        }
      }
    });

    return { hasChanges, removedCount };
  }

  // 获取选择器数量显示文本（启用数量/总数量）
  getSelectorCountDisplay(selectors) {
    if (!selectors || !Array.isArray(selectors) || selectors.length === 0) {
      return "0/0";
    }

    const enabledCount = selectors.filter(
      (selector) => selector.enabled !== false
    ).length;
    const totalCount = selectors.length;

    return `${enabledCount}/${totalCount}`;
  }

  // 获取启用的选择器显示内容
  getEnabledSelectorsDisplay(selectors) {
    if (!selectors || !Array.isArray(selectors) || selectors.length === 0) {
      return "";
    }

    // 只显示启用的选择器
    const enabledSelectors = selectors.filter(
      (selector) => selector.enabled !== false
    );

    if (enabledSelectors.length === 0) {
      return '<span class="no-enabled-selectors">无启用的选择器</span>';
    }

    // 显示前3个启用的选择器
    const displaySelectors = enabledSelectors.slice(0, 3);
    const selectorItems = displaySelectors
      .map((selector) => {
        const displayName = selector.name || selector.cssSelector;
        return `<span class="selector-item-preview" title="${this.escapeHtml(
          selector.cssSelector
        )}">
        ${this.escapeHtml(displayName)}
      </span>`;
      })
      .join("");

    // 如果还有更多启用的选择器，显示数量
    const moreCount = enabledSelectors.length - 3;
    const moreText =
      moreCount > 0
        ? `<span class="more-selectors">+${moreCount}个</span>`
        : "";

    return selectorItems + moreText;
  }

  // HTML转义
  escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
  }

  // 处理URL参数
  handleUrlParameters() {
    const urlParams = new URLSearchParams(window.location.search);
    const action = urlParams.get("action");
    const selector = urlParams.get("selector");
    const elementInfo = urlParams.get("elementInfo");
    const domain = urlParams.get("domain");
    const ruleIndex = urlParams.get("ruleIndex");
    const selectedRuleIndex = urlParams.get("selectedRuleIndex");

    console.log('[Options] 处理URL参数:', {
      action,
      selector,
      domain,
      ruleIndex,
      selectedRuleIndex
    });

    if (selector && domain) {
      // 解析元素信息
      let parsedElementInfo = null;
      if (elementInfo) {
        try {
          parsedElementInfo = JSON.parse(decodeURIComponent(elementInfo));
        } catch (error) {
          console.error("解析元素信息失败:", error);
        }
      }

      // 优先处理selectedRuleIndex参数（来自popup的选择）
      if (selectedRuleIndex && selectedRuleIndex !== 'null' && selectedRuleIndex !== 'undefined' && selectedRuleIndex.toString().trim() !== '') {
        if (selectedRuleIndex === 'new') {
          // 创建新规则
          console.log('[Options] 创建新规则');
          this.createRuleFromElementPicker(selector, domain, parsedElementInfo);
        } else {
          // 添加到现有规则
          console.log('[Options] 添加选择器到现有规则，规则ID:', selectedRuleIndex);
          this.addSelectorToExistingRule(
            selectedRuleIndex,
            selector,
            domain,
            parsedElementInfo
          );
        }
      } else if (action === "add_selector_to_rule" && ruleIndex !== null) {
        // 兼容旧的ruleIndex参数
        this.addSelectorToExistingRule(
          parseInt(ruleIndex),
          selector,
          domain,
          parsedElementInfo
        );
      } else {
        // 自动创建规则
        console.log('[Options] 自动创建规则');
        this.createRuleFromElementPicker(selector, domain, parsedElementInfo);
      }

      // 清除URL参数
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }

  // 添加选择器到现有规则
  async addSelectorToExistingRule(ruleId, selector, domain, elementInfo) {
    try {
      const rule = this.data.rules.find(r => r.id === ruleId);
      if (!rule) {
        alert("指定的规则不存在！");
        return;
      }

      if (!rule.selectors) {
        rule.selectors = [];
      }

      // 检查是否已存在相同的选择器
      const existingSelector = rule.selectors.find(
        (s) => s.cssSelector === selector
      );
      if (existingSelector) {
        alert("该选择器已存在于规则中！");
        return;
      }

      // 添加新选择器
      const newSelector = {
        id:
          "selector-" +
          Date.now() +
          "-" +
          Math.random().toString(36).substr(2, 9),
        cssSelector: selector,
        name: this.generateSelectorName(selector, elementInfo),
        enabled: true,
        action: "hide",
      };

      rule.selectors.push(newSelector);
      rule.updatedAt = Date.now();

      await this.saveData();
      this.renderRulesTable();

      // 切换到规则标签页并编辑该规则
      this.switchTab("rules");
      setTimeout(() => {
        this.editRule(rule.id);
      }, 100);

      alert(`选择器已添加到规则 "${rule.name}" 中！`);
    } catch (error) {
      console.error("添加选择器到规则失败:", error);
      alert("添加选择器失败，请重试！");
    }
  }

  // 从元素选择器创建规则
  async createRuleFromElementPicker(selector, domain, elementInfo) {
    try {
      // 生成规则名称
      let ruleName = `自动生成 - ${domain}`;
      if (elementInfo && elementInfo.tagName) {
        ruleName += ` (${elementInfo.tagName})`;
      }

      // 检查是否已存在相同域名的规则
      let existingRule = this.data.rules.find(
        (rule) => rule.website && rule.website.domain === domain
      );

      if (existingRule) {
        // 如果存在规则，添加选择器到现有规则
        if (!existingRule.selectors) {
          existingRule.selectors = [];
        }

        // 检查是否已存在相同的选择器
        const existingSelector = existingRule.selectors.find(
          (s) => s.cssSelector === selector
        );
        if (!existingSelector) {
          const newSelector = {
            id:
              "selector-" +
              Date.now() +
              "-" +
              Math.random().toString(36).substr(2, 9),
            cssSelector: selector,
            name: this.generateSelectorName(selector, elementInfo),
            enabled: true,
            action: "hide",
          };

          existingRule.selectors.push(newSelector);
          existingRule.updatedAt = Date.now();

          await this.saveData();
          this.renderRulesTable();

          // 切换到规则标签页并编辑该规则
          this.switchTab("rules");
          setTimeout(() => {
            this.editRule(existingRule.id);
          }, 100);

          alert(`选择器已添加到现有规则 "${existingRule.name}" 中！`);
        } else {
          alert("该选择器已存在于规则中！");
        }
      } else {
        // 创建新规则
        const newRule = {
          id:
            "custom-" +
            Date.now() +
            "-" +
            Math.random().toString(36).substr(2, 9),
          name: ruleName,
          type: "custom",
          enabled: true,
          website: {
            domain: domain,
            url: `*://*.${domain}/*`,
          },
          selectors: [
            {
              id:
                "selector-" +
                Date.now() +
                "-" +
                Math.random().toString(36).substr(2, 9),
              cssSelector: selector,
              name: this.generateSelectorName(selector, elementInfo),
              enabled: true,
              action: "hide",
            },
          ],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };

        this.data.rules.push(newRule);
        await this.saveData();
        this.renderRulesTable();

        // 切换到规则标签页并编辑新规则
        this.switchTab("rules");
        setTimeout(() => {
          this.editRule(newRule.id);
        }, 100);

        alert(`新规则 "${newRule.name}" 创建成功！`);
      }
    } catch (error) {
      console.error("创建规则失败:", error);
      alert("创建规则失败，请重试！");
    }
  }

  // 生成选择器名称
  generateSelectorName(selector, elementInfo) {
    if (elementInfo) {
      const { tagName, id, className, textContent } = elementInfo;

      // 优先使用ID
      if (id) {
        return `${tagName}#${id}`;
      }

      // 其次使用类名
      if (className) {
        const firstClass = className.split(" ")[0];
        return `${tagName}.${firstClass}`;
      }

      // 使用文本内容（截取前20个字符）
      if (textContent && textContent.trim()) {
        const shortText = textContent.trim().substring(0, 20);
        return `${tagName} (${shortText}${
          textContent.length > 20 ? "..." : ""
        })`;
      }

      // 只使用标签名
      return tagName;
    }

    // 如果没有元素信息，尝试从选择器中提取
    if (selector.includes("#")) {
      const id = selector.split("#")[1].split(/[\s>+~\[\]]/)[0];
      return `#${id}`;
    }

    if (selector.includes(".")) {
      const className = selector.split(".")[1].split(/[\s>+~\[\]]/)[0];
      return `.${className}`;
    }

    // 默认返回选择器本身（截取前30个字符）
    return selector.length > 30 ? selector.substring(0, 30) + "..." : selector;
  }
}

// 初始化选项管理器
let optionsManager;
document.addEventListener("DOMContentLoaded", () => {
  optionsManager = new OptionsManager();
});

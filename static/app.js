// ==========================================================================
// MayuFace - Client-Side App Logic
// ==========================================================================

document.addEventListener('DOMContentLoaded', () => {
    // 狀態變數
    let pollingInterval = null;
    let lastLogIndex = 0;
    let customThreshold = 0.60; // 預設閾值

    // DOM 元素 - 導覽列
    const navItems = document.querySelectorAll('.nav-item');
    const tabContents = document.querySelectorAll('.tab-content');

    // DOM 元素 - 表單與輸入
    const configForm = document.getElementById('config-form');
    const daughterInput = document.getElementById('daughter-image-path');
    const sourceInput = document.getElementById('source-dir-path');
    const targetInput = document.getElementById('target-dir-path');
    const modelSelect = document.getElementById('select-model');
    const modeSelect = document.getElementById('select-mode');
    const applyMosaicChk = document.getElementById('apply-mosaic');
    const mosaicAllChk = document.getElementById('mosaic-all-faces');
    const btnStop = document.getElementById('btn-stop');
    
    // DOM 元素 - 瀏覽按鈕
    const btnBrowseDaughter = document.getElementById('btn-browse-daughter');
    const btnBrowseSource = document.getElementById('btn-browse-source');
    const btnBrowseTarget = document.getElementById('btn-browse-target');
    const btnStart = document.getElementById('btn-start');
    const btnOpenTargetFolder = document.getElementById('btn-open-target-folder');

    // 新 UI 元素 (美化後)
    const btnResetAll = document.getElementById('btn-reset-all');
    const btnNewTask = document.getElementById('btn-new-task');
    const globalStatusPill = document.getElementById('global-status-pill');
    const globalStatusText = document.getElementById('global-status-text');
    const globalStatusMeta = document.getElementById('global-status-meta');

    // 路徑視覺顯示元素
    const daughterPathText = document.getElementById('daughter-path-text');
    const sourcePathText = document.getElementById('source-path-text');
    const targetPathText = document.getElementById('target-path-text');
    const daughterPathDisplay = document.getElementById('daughter-path-display');
    const sourcePathDisplay = document.getElementById('source-path-display');
    const targetPathDisplay = document.getElementById('target-path-display');

    const resultsSummary = document.getElementById('results-summary');
    const toastContainer = document.getElementById('toast-container');

    // DOM 元素 - 基準照片預覽
    const baseImgPreview = document.getElementById('base-image-preview');
    const baseImgPlaceholder = document.getElementById('base-image-placeholder');

    // DOM 元素 - 狀態與終端機
    const taskStatusText = document.getElementById('task-status-text');
    const taskPercentText = document.getElementById('task-percent-text');
    const taskProgressBar = document.getElementById('task-progress-bar');
    const terminalLogs = document.getElementById('terminal-logs');

    // DOM 元素 - 相簿成果區
    const resultsPanel = document.getElementById('results-panel');
    const resultsCount = document.getElementById('results-count');
    const galleryGrid = document.getElementById('gallery-grid');

    // DOM 元素 - 進階設定
    const thresholdRange = document.getElementById('threshold-range');
    const thresholdValDisplay = document.getElementById('threshold-val-display');
    const thresholdTableRows = document.querySelectorAll('.threshold-table tbody tr');
    const btnSaveSettings = document.getElementById('btn-save-settings');
    const btnResetSettingsTab = document.getElementById('btn-reset-settings-tab');

    // DOM 元素 - Modal 彈出視窗
    const imageModal = document.getElementById('image-modal');
    const modalImg = document.getElementById('modal-img');
    const modalCaption = document.getElementById('modal-caption-text');
    const modalCloseBtn = document.getElementById('modal-close-btn');
    const modalBtnOpenExplorer = document.getElementById('modal-btn-open-explorer');
    let currentModalImagePath = '';
    let currentTaskRunning = false;

    function setRunningState(running) {
        currentTaskRunning = running;
        if (btnStart) {
            btnStart.style.display = running ? 'none' : 'inline-flex';
            btnStart.disabled = running;
        }
        if (btnStop) {
            btnStop.style.display = running ? 'inline-flex' : 'none';
            btnStop.disabled = false;
        }
        if (running) {
            setFormInputsDisabled(true);
        } else {
            setFormInputsDisabled(false);
        }
    }

    // ==========================================================================
    // 儲存 / 還原最近使用的設定 (localStorage) + 路徑視覺同步
    // ==========================================================================
    const STORAGE_KEY = 'mayuface_last_config_v1';

    function saveConfigToStorage() {
        try {
            const cfg = {
                daughter: daughterInput.value,
                source: sourceInput.value,
                target: targetInput.value,
                model: modelSelect.value,
                threshold: customThreshold,
                mode: modeSelect.value,
                apply_mosaic: applyMosaicChk ? !!applyMosaicChk.checked : false,
                mosaic_all_faces: mosaicAllChk ? !!mosaicAllChk.checked : false
            };
            localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
        } catch (e) {}
    }

    function restoreConfigFromStorage() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return;
            const cfg = JSON.parse(raw);
            if (cfg.daughter) {
                updateDaughterPath(cfg.daughter);  // 會同步預覽 + class
            }
            if (cfg.source) {
                updateSourcePath(cfg.source);
            }
            if (cfg.target) {
                updateTargetPath(cfg.target);
            }
            if (cfg.model) modelSelect.value = cfg.model;
            if (typeof cfg.threshold === 'number') {
                customThreshold = cfg.threshold;
                if (thresholdRange) {
                    thresholdRange.value = cfg.threshold;
                    if (thresholdValDisplay) thresholdValDisplay.textContent = cfg.threshold.toFixed(2);
                }
            }
            if (cfg.mode) modeSelect.value = cfg.mode;
            if (typeof cfg.apply_mosaic === "boolean" && applyMosaicChk) {
                applyMosaicChk.checked = cfg.apply_mosaic;
            }
            if (typeof cfg.mosaic_all_faces === "boolean" && mosaicAllChk) {
                mosaicAllChk.checked = cfg.mosaic_all_faces;
            }
        } catch (e) {}
    }

    function clearStorage() {
        try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
    }

    function updateDaughterPath(path) {
        daughterInput.value = path || '';
        if (daughterPathText) daughterPathText.textContent = path ? path : '尚未選擇基準照片';
        if (daughterPathDisplay) daughterPathDisplay.classList.toggle('has-value', !!path);
        if (path) {
            baseImgPreview.src = `/api/image?path=${encodeURIComponent(path)}`;
            baseImgPreview.style.display = 'block';
            if (baseImgPlaceholder) baseImgPlaceholder.style.display = 'none';
        } else {
            baseImgPreview.style.display = 'none';
            if (baseImgPlaceholder) baseImgPlaceholder.style.display = 'flex';
        }
    }

    function updateSourcePath(path) {
        sourceInput.value = path || '';
        if (sourcePathText) sourcePathText.textContent = path ? path : '尚未選擇來源資料夾';
        if (sourcePathDisplay) sourcePathDisplay.classList.toggle('has-value', !!path);
    }

    function updateTargetPath(path) {
        targetInput.value = path || '';
        if (targetPathText) targetPathText.textContent = path ? path : '尚未選擇目標資料夾';
        if (targetPathDisplay) targetPathDisplay.classList.toggle('has-value', !!path);
    }

    function showToast(message, type = 'success', timeout = 2600) {
        if (!toastContainer) { alert(message); return; }
        const t = document.createElement('div');
        t.className = `toast ${type}`;
        t.innerHTML = `<span>${message}</span><button class="toast-close" aria-label="close">×</button>`;
        toastContainer.appendChild(t);
        const close = () => { t.style.transition='opacity .15s'; t.style.opacity='0'; setTimeout(()=>t.remove(),150); };
        t.querySelector('.toast-close').addEventListener('click', close);
        if (timeout > 0) setTimeout(close, timeout);
    }

    function updateGlobalStatus(status, message = '', meta = '') {
        if (!globalStatusPill || !globalStatusText) return;
        globalStatusPill.classList.remove('running', 'success', 'error');
        globalStatusText.textContent = message || getStatusLabel(status);

        if (status === 'running') globalStatusPill.classList.add('running');
        else if (status === 'success') globalStatusPill.classList.add('success');
        else if (status === 'error') globalStatusPill.classList.add('error');

        if (globalStatusMeta) globalStatusMeta.textContent = meta || '';
    }

    // ==========================================================================
    // 1. Tab 切換邏輯
    // ==========================================================================
    navItems.forEach(item => {
        item.addEventListener('click', () => {
            navItems.forEach(i => i.classList.remove('active'));
            tabContents.forEach(t => t.classList.remove('active'));

            item.classList.add('active');
            const tabId = item.getAttribute('data-tab');
            document.getElementById(tabId).classList.add('active');
        });
    });

    // ==========================================================================
    // 2. 原生檔案選擇器 API 連接
    // ==========================================================================
    async function browsePath(type) {
        try {
            const response = await fetch('/api/select-path', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ type })
            });
            const data = await response.json();
            return data.path;
        } catch (error) {
            appendLog(`[ERROR] 無法打開路徑選擇視窗: ${error.message}`, 'error-msg');
            return '';
        }
    }

    btnBrowseDaughter.addEventListener('click', async () => {
        const path = await browsePath('file');
        if (path) {
            updateDaughterPath(path);
            appendLog(`[SYSTEM] 已選擇基準照片: ${path}`);
            saveConfigToStorage();
        }
    });

    btnBrowseSource.addEventListener('click', async () => {
        const path = await browsePath('directory');
        if (path) {
            updateSourcePath(path);
            appendLog(`[SYSTEM] 已選擇來源照片資料夾: ${path}`);
            saveConfigToStorage();
        }
    });

    btnBrowseTarget.addEventListener('click', async () => {
        const path = await browsePath('directory');
        if (path) {
            updateTargetPath(path);
            appendLog(`[SYSTEM] 已選擇目標存儲資料夾: ${path}`);
            saveConfigToStorage();
        }
    });

    // 讓預覽區可直接點擊更換照片 (美化互動)
    const basePreviewWrapper = document.getElementById('base-image-preview-wrapper');
    if (basePreviewWrapper) {
        basePreviewWrapper.addEventListener('click', () => btnBrowseDaughter.click());
    }
    // 路徑顯示區點擊也可觸發對應選擇 (方便)
    if (daughterPathDisplay) daughterPathDisplay.addEventListener('click', () => btnBrowseDaughter.click());
    if (sourcePathDisplay) sourcePathDisplay.addEventListener('click', () => btnBrowseSource.click());
    if (targetPathDisplay) targetPathDisplay.addEventListener('click', () => btnBrowseTarget.click());

    // ==========================================================================
    // 3. 啟動辨識任務
    // ==========================================================================
    configForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        const daughter_image = daughterInput.value;
        const source_dir = sourceInput.value;
        const target_dir = targetInput.value;
        const model_name = modelSelect.value;
        const mode = modeSelect.value;

        if (!daughter_image || !source_dir || !target_dir) {
            showToast('請完整配置「基準照片」、「來源資料夾」與「目標資料夾」路徑！', 'error');
            return;
        }

        // 重設 UI 並進入執行狀態
        resultsPanel.style.display = 'none';
        galleryGrid.innerHTML = '';
        if (resultsSummary) resultsSummary.textContent = '';
        
        // 給 console 與全域狀態 running 樣式
        const consolePanel = document.querySelector('.console-panel');
        if (consolePanel) consolePanel.classList.add('running');
        updateGlobalStatus('running', '執行中', '正在掃描與比對人臉...');

        // 立即切換到停止按鈕
        setRunningState(true);

        // 重設後端狀態
        await fetch('/api/reset', { method: 'POST' });
        
        terminalLogs.innerHTML = '';
        lastLogIndex = 0;
        appendLog('[SYSTEM] 正在啟動後台比對任務...', 'system-msg');

        // 發送啟動請求
        try {
            const response = await fetch('/api/start', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    daughter_image,
                    source_dir,
                    target_dir,
                    model_name,
                    threshold: customThreshold,
                    mode,
                    apply_mosaic: applyMosaicChk ? !!applyMosaicChk.checked : false,
                    mosaic_all_faces: mosaicAllChk ? !!mosaicAllChk.checked : false
                })
            });

            const data = await response.json();
            if (response.ok) {
                // 儲存本次使用的設定
                saveConfigToStorage();
                // 開始輪詢狀態
                setRunningState(true);
                startPolling();
            } else {
                appendLog(`[ERROR] 啟動失敗: ${data.error}`, 'error-msg');
                resetStartButtonUI();
                setRunningState(false);
            }
        } catch (error) {
            appendLog(`[ERROR] 連線後端發生異常: ${error.message}`, 'error-msg');
            resetStartButtonUI();
            setRunningState(false);
        }
    });

    function resetStartButtonUI() {
        btnStart.disabled = false;
        btnStart.classList.remove('running');
        btnStart.innerHTML = `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18">
                <polygon points="5 3 19 12 5 21 5 3"></polygon>
            </svg>
            <span>開始辨識比對照片</span>
        `;
        const consolePanel = document.querySelector('.console-panel');
        if (consolePanel) consolePanel.classList.remove('running');
        if (taskProgressBar) taskProgressBar.classList.remove('running');
    }

    // ==========================================================================
    // 4. 輪詢後端進度與狀態
    // ==========================================================================
    function startPolling() {
        if (pollingInterval) clearInterval(pollingInterval);
        
        pollingInterval = setInterval(async () => {
            try {
                const response = await fetch('/api/status');
                const data = await response.json();

                // 更新進度條與狀態文字
                taskStatusText.textContent = data.message || getStatusLabel(data.status);
                taskPercentText.textContent = `${data.progress}%`;
                taskProgressBar.style.width = `${data.progress}%`;
                if (data.status === 'running') {
                    taskProgressBar.classList.add('running');
                } else {
                    taskProgressBar.classList.remove('running');
                }

                // 處理並新增日誌
                if (data.logs && data.logs.length > lastLogIndex) {
                    for (let i = lastLogIndex; i < data.logs.length; i++) {
                        const line = data.logs[i];
                        let cssClass = '';
                        if (line.includes('[ERROR]') || line.includes('Error')) {
                            cssClass = 'error-msg';
                        } else if (line.includes('===') || line.includes('[SYSTEM]')) {
                            cssClass = 'system-msg';
                        }
                        appendLog(line, cssClass);
                    }
                    lastLogIndex = data.logs.length;
                }

                // 檢查是否結束 (包含手動停止)
                if (data.status === 'success' || data.status === 'error' || data.status === 'idle') {
                    clearInterval(pollingInterval);
                    pollingInterval = null;
                    resetStartButtonUI();
                    setRunningState(false);

                    if (data.status === 'success') {
                        appendLog('[SYSTEM] 比對任務順利完成！', 'system-msg');
                        updateGlobalStatus('success', '完成', `篩選出 ${data.results ? data.results.length : 0} 張照片`);
                        // 載入成果相簿牆
                        renderGallery(data.results);
                    } else if (data.status === 'error') {
                        appendLog('[SYSTEM] 比對任務因錯誤終止。', 'error-msg');
                        updateGlobalStatus('error', '錯誤', '請查看日誌');
                    } else if (data.status === 'idle') {
                        appendLog('[SYSTEM] 任務已被使用者停止。', 'warn');
                        updateGlobalStatus('idle', '已停止', '');
                        if (data.results && data.results.length > 0) {
                            appendLog(`[SYSTEM] 已處理 ${data.results.length} 張照片，顯示部分成果。`, 'system-msg');
                            renderGallery(data.results);
                        }
                    }
                } else if (data.status === 'running') {
                    updateGlobalStatus('running', '執行中', `進度 ${data.progress || 0}%`);
                }
            } catch (error) {
                appendLog(`[SYSTEM ERROR] 輪詢狀態時失去連線: ${error.message}`, 'error-msg');
            }
        }, 1000);
    }

    function getStatusLabel(status) {
        switch (status) {
            case 'idle': return '就緒';
            case 'running': return '執行中';
            case 'success': return '完成';
            case 'error': return '錯誤結束';
            default: return status;
        }
    }

    function setFormInputsDisabled(disabled) {
        daughterInput.disabled = disabled;
        sourceInput.disabled = disabled;
        targetInput.disabled = disabled;
        btnBrowseDaughter.disabled = disabled;
        btnBrowseSource.disabled = disabled;
        btnBrowseTarget.disabled = disabled;
        modelSelect.disabled = disabled;
        modeSelect.disabled = disabled;
        if (applyMosaicChk) applyMosaicChk.disabled = disabled;
        if (mosaicAllChk) mosaicAllChk.disabled = disabled;
    }

    function appendLog(text, className = '') {
        const line = document.createElement('div');
        let finalClass = className;

        // 智能著色：根據內容自動套用更豐富的樣式 (美化)
        const lower = text.toLowerCase();
        if (!finalClass) {
            if (lower.includes('[符合 #') || lower.includes('已複製') || lower.includes('已移動') || lower.includes('馬賽克') || lower.includes('篩選出')) {
                finalClass = 'match-success';
            } else if (lower.includes('[error]') || lower.includes('error') || lower.includes('失敗') || lower.includes('無法')) {
                finalClass = 'error-msg';
            } else if (lower.includes('建議') || lower.includes('診斷') || lower.includes('最小距離')) {
                finalClass = 'warn';
            } else if (lower.includes('===') || lower.includes('[system]') || lower.includes('載入') || lower.includes('擷取')) {
                finalClass = 'system-msg';
            } else if (lower.includes('完成') || lower.includes('比對任務')) {
                finalClass = 'match-success';
            }
        }

        line.className = `log-line ${finalClass}`;
        line.textContent = text;
        terminalLogs.appendChild(line);
        // 自動捲動到最底部
        terminalLogs.scrollTop = terminalLogs.scrollHeight;
    }

    // ==========================================================================
    // 5. 渲染成果相簿牆
    // ==========================================================================
    function renderGallery(results) {
        if (!results || results.length === 0) {
            resultsCount.textContent = '0';
            if (resultsSummary) resultsSummary.textContent = '沒有找到符合的照片';
            resultsPanel.style.display = 'block';
            galleryGrid.innerHTML = `
                <div style="grid-column: 1/-1; text-align: center; padding: 48px 20px; color: var(--text-muted);">
                    <div style="font-size:22px; margin-bottom:8px; opacity:0.6;">🫥</div>
                    <div>此批照片中沒有篩選出符合的女兒人臉照片。</div>
                    <div style="margin-top:6px; font-size:12.5px;">建議到「進階設定」調高閾值後重新比對。</div>
                </div>
            `;
            return;
        }

        resultsCount.textContent = results.length;

        // 嘗試從日誌推斷總掃描數，計算比例
        let totalScanned = null;
        const logLines = Array.from(terminalLogs.querySelectorAll('.log-line')).map(l => l.textContent);
        for (let i = logLines.length - 1; i >= 0; i--) {
            const m = logLines[i].match(/共找到\s*(\d+)\s*張照片/);
            if (m) { totalScanned = parseInt(m[1], 10); break; }
        }
        const pct = totalScanned ? ((results.length / totalScanned) * 100).toFixed(1) : null;
        if (resultsSummary) {
            resultsSummary.textContent = totalScanned 
                ? `掃描 ${totalScanned.toLocaleString()} 張 → 匹配率 ${pct}%`
                : `成功篩選 ${results.length} 張照片`;
        }

        galleryGrid.innerHTML = '';

        results.forEach((item, index) => {
            const card = document.createElement('div');
            card.className = 'photo-card';
            card.style.animation = `fadeIn 0.4s ease forwards ${index * 0.04}s`;
            card.style.opacity = 0;

            const imgSrc = `/api/image?path=${encodeURIComponent(item.dest_path)}`;

            card.innerHTML = `
                <div class="photo-wrapper">
                    <img src="${imgSrc}" alt="${item.filename}" loading="lazy">
                    <span class="match-badge">${item.match_pct}% 相似度</span>
                </div>
                <div class="photo-info">
                    <div class="photo-filename" title="${item.filename}">${item.filename}</div>
                    <div class="photo-actions">
                        <button class="btn-link-icon btn-view-file" title="點擊檢視放大">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <circle cx="11" cy="11" r="8"></circle>
                                <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                                <line x1="11" y1="8" x2="11" y2="14"></line>
                                <line x1="8" y1="11" x2="14" y2="11"></line>
                            </svg>
                        </button>
                        <button class="btn-link-icon btn-locate-file" title="在資料夾中定位">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                            </svg>
                        </button>
                    </div>
                </div>
            `;

            const triggerPreview = () => openImageModal(item.dest_path, item.filename, item.match_pct);
            card.querySelector('.photo-wrapper').addEventListener('click', triggerPreview);
            card.querySelector('.btn-view-file').addEventListener('click', (e) => {
                e.stopPropagation();
                triggerPreview();
            });
            card.querySelector('.btn-locate-file').addEventListener('click', (e) => {
                e.stopPropagation();
                locateLocalPath(item.dest_path);
            });

            galleryGrid.appendChild(card);
        });

        resultsPanel.style.display = 'block';

        // 綁定「開始新任務」按鈕 (若尚未綁定)
        if (btnNewTask && !btnNewTask._bound) {
            btnNewTask.addEventListener('click', startNewTask);
            btnNewTask._bound = true;
        }
    }

    function startNewTask() {
        // 清除結果與狀態，準備新任務 (保留進階設定)
        resultsPanel.style.display = 'none';
        galleryGrid.innerHTML = '';
        if (resultsSummary) resultsSummary.textContent = '';
        terminalLogs.innerHTML = '';
        lastLogIndex = 0;
        taskProgressBar.style.width = '0%';
        taskPercentText.textContent = '0%';
        taskStatusText.textContent = '系統閒置中';
        updateGlobalStatus('idle', '就緒', '');

        setRunningState(false);

        // 可選：清除已選路徑以強制重新選擇 (或保留以方便微調)
        // 這裡選擇保留路徑，讓用戶可快速重跑不同閾值
        // 如要完全清空，呼叫 resetAll(false)
        showToast('已準備好開始新任務（可直接修改閾值或路徑後再次執行）', 'success', 1800);
    }

    // ==========================================================================
    // 6. 本地檔案與資料夾開啟定位
    // ==========================================================================
    async function locateLocalPath(path) {
        if (!path) return;
        try {
            await fetch('/api/open-folder', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ path })
            });
        } catch (error) {
            console.error('開啟資料夾失敗:', error);
        }
    }

    btnOpenTargetFolder.addEventListener('click', () => {
        const targetDir = targetInput.value;
        if (targetDir) {
            locateLocalPath(targetDir);
        }
    });

    // 停止任務按鈕
    if (btnStop) {
        btnStop.addEventListener('click', async () => {
            btnStop.disabled = true;
            try {
                await fetch('/api/stop', { method: 'POST' });
                appendLog('[SYSTEM] 已發送停止請求，正在等待目前照片處理完成...', 'warn');
            } catch (e) {
                appendLog(`[ERROR] 停止請求失敗: ${e.message}`, 'error-msg');
            } finally {
                // 輪詢會處理狀態更新與按鈕恢復
                setTimeout(() => { if (btnStop) btnStop.disabled = false; }, 2000);
            }
        });
    }

    // ==========================================================================
    // 7. Modal 圖片放大檢視
    // ==========================================================================
    function openImageModal(filePath, filename, matchPct) {
        currentModalImagePath = filePath;
        modalImg.src = `/api/image?path=${encodeURIComponent(filePath)}`;
        modalCaption.innerHTML = `<strong>${filename}</strong> <span style="color: var(--accent); margin-left: 10px;">${matchPct}% 相似度匹配</span>`;
        imageModal.style.display = 'block';
    }

    modalCloseBtn.addEventListener('click', () => {
        imageModal.style.display = 'none';
    });

    window.addEventListener('click', (e) => {
        if (e.target === imageModal) {
            imageModal.style.display = 'none';
        }
    });

    modalBtnOpenExplorer.addEventListener('click', () => {
        if (currentModalImagePath) {
            locateLocalPath(currentModalImagePath);
        }
    });

    // ==========================================================================
    // 8. 進階設定面板邏輯
    // ==========================================================================
    // 滑桿移動即時同步數值
    thresholdRange.addEventListener('input', (e) => {
        customThreshold = parseFloat(e.target.value);
        thresholdValDisplay.textContent = customThreshold.toFixed(2);
    });
    thresholdRange.addEventListener('change', saveConfigToStorage);

    // 點擊表格快速填入推薦閥值
    thresholdTableRows.forEach(row => {
        row.addEventListener('click', () => {
            const val = parseFloat(row.getAttribute('data-val'));
            thresholdRange.value = val;
            customThreshold = val;
            thresholdValDisplay.textContent = val.toFixed(2);
            
            // 使用 class 標示選中 (CSS 控制)
            thresholdTableRows.forEach(r => r.classList.remove('selected'));
            row.classList.add('selected');
            saveConfigToStorage();
        });
    });

    // 保存設定按鈕
    btnSaveSettings.addEventListener('click', () => {
        appendLog(`[SYSTEM] 進階設定已儲存！目前比對閾值: ${customThreshold.toFixed(2)}`);
        // 切換回主頁面
        document.querySelector('[data-tab="matching-tab"]').click();
    });

    // 重設設定按鈕
    btnResetSettingsTab.addEventListener('click', () => {
        thresholdRange.value = 0.60;
        customThreshold = 0.60;
        thresholdValDisplay.textContent = '0.60';
        thresholdTableRows.forEach(r => { r.style.backgroundColor = ''; r.classList.remove('selected'); });
        
        // 將預設的那列重新稍微標示
        const defaultRow = document.querySelector('tr[data-model="Facenet"]');
        if (defaultRow) defaultRow.classList.add('selected');
        saveConfigToStorage();
    });

    // ==========================================================================
    // 全域重設全部 (新美化功能)
    // ==========================================================================
    async function resetAll(alsoClearStorage = true) {
        if (pollingInterval) {
            clearInterval(pollingInterval);
            pollingInterval = null;
        }
        try {
            await fetch('/api/reset', { method: 'POST' });
        } catch (e) {}

        // 清 UI
        updateDaughterPath('');
        updateSourcePath('');
        updateTargetPath('');
        modelSelect.value = 'Facenet';
        modeSelect.value = 'copy';
        if (applyMosaicChk) applyMosaicChk.checked = false;
        if (mosaicAllChk) mosaicAllChk.checked = false;

        setRunningState(false);
        terminalLogs.innerHTML = '';
        lastLogIndex = 0;
        galleryGrid.innerHTML = '';
        resultsPanel.style.display = 'none';
        if (resultsSummary) resultsSummary.textContent = '';
        taskProgressBar.style.width = '0%';
        taskPercentText.textContent = '0%';
        taskStatusText.textContent = '系統就緒';
        updateGlobalStatus('idle', '就緒', '');

        resetStartButtonUI();
        setFormInputsDisabled(false);

        // 重設進階設定 UI
        thresholdRange.value = 0.60;
        customThreshold = 0.60;
        thresholdValDisplay.textContent = '0.60';
        thresholdTableRows.forEach(r => { r.style.backgroundColor = ''; r.classList.remove('selected'); });
        const defaultRow = document.querySelector('tr[data-model="Facenet"]');
        if (defaultRow) defaultRow.classList.add('selected');

        if (alsoClearStorage) clearStorage();

        appendLog('[SYSTEM] 已重設所有設定與狀態。', 'system-msg');
        showToast('已重設，歡迎開始新的辨識任務', 'success');
    }

    if (btnResetAll) {
        btnResetAll.addEventListener('click', () => resetAll(true));
    }

    // 初始載入：還原上次設定 + 預設狀態
    restoreConfigFromStorage();
    setRunningState(false);
    updateGlobalStatus('idle', '就緒', '選擇路徑後即可開始');

    // 初始在設定表格標示預設推薦值
    const initialDefaultRow = document.querySelector('tr[data-model="Facenet"]');
    if (initialDefaultRow) initialDefaultRow.classList.add('selected');

    // 當模型或模式改變時也存檔
    modelSelect.addEventListener('change', saveConfigToStorage);
    modeSelect.addEventListener('change', saveConfigToStorage);
    thresholdRange.addEventListener('change', saveConfigToStorage);
    if (applyMosaicChk) {
        applyMosaicChk.addEventListener('change', saveConfigToStorage);
    }
    if (mosaicAllChk) {
        mosaicAllChk.addEventListener('change', saveConfigToStorage);
    }

    // 開發/除錯提示 (可選)
    console.log('%c[MayuFace] UI beautified & enhanced. Ready.', 'color:#64748b');
});

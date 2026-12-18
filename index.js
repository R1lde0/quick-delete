/**
 * 快捷删除消息 - SillyTavern / TauriTavern 扩展
 *
 * 在聊天弹出菜单中添加"快捷删除消息"选项，打开面板后可以：
 * - 删除最后 N 条消息（输入数字一键删除）
 * - 删除指定范围的消息
 * - 单条删除（消息列表中每条都有删除按钮）
 * - 批量删除所有用户/AI消息
 *
 * 解决 ST/TT 内置删除功能难用的问题：
 * - 不会自动回顶，面板独立覆盖在全屏上
 * - 消息列表倒序显示（最新在最上），方便选择底部的消息
 * - 支持快捷批量删除，不需要一条条滚动选择
 *
 * 兼容 SillyTavern 桌面版和 TauriTavern 移动版。
 */

const MODULE_NAME = 'quick-delete';
const MODULE_VERSION = '1.0.0';

// ==================== 全局对象获取 ====================

function getContext() {
    if (typeof SillyTavern !== 'undefined' && SillyTavern.getContext) {
        return SillyTavern.getContext();
    }
    return null;
}

function getToastr() {
    return globalThis.toastr || window.toastr;
}

// 模块级变量
let saveChatFn = null;

// ==================== 动态加载依赖 ====================

async function loadDependencies() {
    try {
        const script = await import('../../../../script.js');
        if (script.saveChatDebounced) {
            saveChatFn = script.saveChatDebounced;
        }
    } catch (e) {
        console.warn(`[${MODULE_NAME}] script.js 加载失败:`, e.message);
        saveChatFn = globalThis.saveSettingsDebounced || function () {};
    }

    // 注册斜杠命令
    try {
        const slash = await import('../../../slash-commands.js');
        if (slash.registerSlashCommand) {
            slash.registerSlashCommand(
                'quick-delete',
                () => openDeletePanel(),
                ['qd', 'delmsg'],
                '打开快捷删除消息面板',
                true,
                true
            );
        }
    } catch (e) {
        console.warn(`[${MODULE_NAME}] 斜杠命令注册失败（不影响核心功能）:`, e.message);
    }
}

// ==================== 工具函数 ====================

function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function stripHtml(html) {
    if (!html) return '';
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    return tmp.textContent || tmp.innerText || '';
}

function getMessageDisplayName(message) {
    if (!message) return '未知';
    const ctx = getContext();
    if (message.is_system) return message.name || '系统';
    if (message.is_user) return message.name || (ctx && ctx.name1) || '用户';
    return message.name || (ctx && ctx.name2) || '角色';
}

function getMessageIcon(message) {
    if (!message) return 'fa-comment';
    if (message.is_system) return 'fa-circle-info';
    if (message.is_user) return 'fa-user';
    return 'fa-robot';
}

function truncate(text, maxLen) {
    if (!text) return '';
    text = stripHtml(text);
    if (text.length <= maxLen) return text;
    return text.substring(0, maxLen) + '...';
}

// ==================== 消息删除核心 ====================

/** 删除指定范围的消息（从 startIndex 开始，删除 count 条） */
async function deleteMessagesRange(startIndex, count) {
    const ctx = getContext();
    if (!ctx || !ctx.chat) {
        const toastr = getToastr();
        if (toastr) toastr.error('无法获取聊天记录');
        return false;
    }

    const chat = ctx.chat;
    if (startIndex < 0 || startIndex >= chat.length) {
        const toastr = getToastr();
        if (toastr) toastr.error('索引超出范围');
        return false;
    }

    count = Math.min(count, chat.length - startIndex);
    if (count <= 0) return false;

    // 从 chat 数组中删除
    chat.splice(startIndex, count);

    // 删除 DOM 元素
    for (let i = 0; i < count; i++) {
        jQuery('.mes[mesid="' + (startIndex + i) + '"]').remove();
    }

    // 重新编号所有消息的 mesid
    jQuery('.mes').each(function (index) {
        jQuery(this).attr('mesid', index);
    });

    // 更新消息计数显示
    const $countDisplay = jQuery('#chat-message-count');
    if ($countDisplay.length) {
        $countDisplay.text(chat.length);
    }

    // 保存聊天记录
    if (saveChatFn) saveChatFn();
    else if (globalThis.saveSettingsDebounced) globalThis.saveSettingsDebounced();

    return true;
}

/** 删除最后 N 条消息 */
async function deleteLastN(n) {
    const ctx = getContext();
    if (!ctx || !ctx.chat || ctx.chat.length === 0) return false;
    n = Math.min(n, ctx.chat.length);
    const startIndex = ctx.chat.length - n;
    return await deleteMessagesRange(startIndex, n);
}

/** 删除指定序号的单条消息 */
async function deleteSingleMessage(messageId) {
    return await deleteMessagesRange(messageId, 1);
}

/** 删除所有用户消息 */
async function deleteAllUserMessages() {
    const ctx = getContext();
    if (!ctx || !ctx.chat) return false;

    // 从后往前删除，避免索引变化问题
    const indices = [];
    for (let i = 0; i < ctx.chat.length; i++) {
        if (ctx.chat[i] && ctx.chat[i].is_user) {
            indices.push(i);
        }
    }

    if (indices.length === 0) {
        const toastr = getToastr();
        if (toastr) toastr.info('没有用户消息可删除');
        return false;
    }

    // 从后往前删除
    for (let i = indices.length - 1; i >= 0; i--) {
        ctx.chat.splice(indices[i], 1);
        jQuery('.mes[mesid="' + indices[i] + '"]').remove();
    }

    // 重新编号
    jQuery('.mes').each(function (index) {
        jQuery(this).attr('mesid', index);
    });

    const $countDisplay = jQuery('#chat-message-count');
    if ($countDisplay.length) $countDisplay.text(ctx.chat.length);

    if (saveChatFn) saveChatFn();
    else if (globalThis.saveSettingsDebounced) globalThis.saveSettingsDebounced();

    return true;
}

/** 删除所有 AI 消息（非用户、非系统） */
async function deleteAllAIMessages() {
    const ctx = getContext();
    if (!ctx || !ctx.chat) return false;

    const indices = [];
    for (let i = 0; i < ctx.chat.length; i++) {
        if (ctx.chat[i] && !ctx.chat[i].is_user && !ctx.chat[i].is_system) {
            indices.push(i);
        }
    }

    if (indices.length === 0) {
        const toastr = getToastr();
        if (toastr) toastr.info('没有AI消息可删除');
        return false;
    }

    for (let i = indices.length - 1; i >= 0; i--) {
        ctx.chat.splice(indices[i], 1);
        jQuery('.mes[mesid="' + indices[i] + '"]').remove();
    }

    jQuery('.mes').each(function (index) {
        jQuery(this).attr('mesid', index);
    });

    const $countDisplay = jQuery('#chat-message-count');
    if ($countDisplay.length) $countDisplay.text(ctx.chat.length);

    if (saveChatFn) saveChatFn();
    else if (globalThis.saveSettingsDebounced) globalThis.saveSettingsDebounced();

    return true;
}

// ==================== 面板控制 ====================

let panelOpen = false;

function openDeletePanel() {
    jQuery('#quick-delete-overlay').removeClass('hidden');
    panelOpen = true;
    renderMessageList();
}

function closeDeletePanel() {
    jQuery('#quick-delete-overlay').addClass('hidden');
    panelOpen = false;
}

// ==================== 消息列表渲染 ====================

function renderMessageList() {
    const $ = jQuery;
    const ctx = getContext();
    const chat = ctx ? ctx.chat : null;

    if (!chat || chat.length === 0) {
        $('#quick-delete-list').html(
            '<div class="qd-empty"><i class="fa-solid fa-inbox"></i><p>当前聊天没有消息</p></div>'
        );
        $('#quick-delete-info').text('共 0 条消息');
        return;
    }

    $('#quick-delete-info').text('共 ' + chat.length + ' 条消息');

    // 倒序排列（最新的在上面）
    let html = '';
    for (let i = chat.length - 1; i >= 0; i--) {
        const msg = chat[i];
        if (!msg) continue;

        const name = getMessageDisplayName(msg);
        const icon = getMessageIcon(msg);
        const preview = truncate(msg.mes, 80);
        const isUser = !!msg.is_user;
        const isSystem = !!msg.is_system;
        const typeClass = isUser ? 'is-user' : isSystem ? 'is-system' : 'is-ai';
        const typeLabel = isUser ? '用户' : isSystem ? '系统' : 'AI';

        html += '<div class="qd-msg-item ' + typeClass + '" data-msg-id="' + i + '">'
            + '<div class="qd-msg-info">'
            + '<span class="qd-msg-name"><i class="fa-solid ' + icon + '"></i> ' + escapeHtml(name) + '</span>'
            + '<span class="qd-msg-type">' + typeLabel + '</span>'
            + '<span class="qd-msg-pos">#' + (i + 1) + '</span>'
            + '</div>'
            + '<div class="qd-msg-preview">' + escapeHtml(preview) + '</div>'
            + '<button class="qd-msg-delete-btn" data-msg-id="' + i + '" title="删除此消息">'
            + '<i class="fa-solid fa-trash"></i></button>'
            + '</div>';
    }

    $('#quick-delete-list').html(html);
}

// ==================== 确认对话框 ====================

function showConfirm(message, onConfirm) {
    const $ = jQuery;
    const $dialog = $(
        '<div class="qd-confirm-overlay">' +
        '<div class="qd-confirm-dialog">' +
        '<div class="qd-confirm-text">' + escapeHtml(message) + '</div>' +
        '<div class="qd-confirm-btns">' +
        '<button class="qd-confirm-no">取消</button>' +
        '<button class="qd-confirm-yes">确认删除</button>' +
        '</div></div></div>'
    );

    $('body').append($dialog);

    $dialog.find('.qd-confirm-yes').on('click', function () {
        $dialog.remove();
        onConfirm();
    });

    $dialog.find('.qd-confirm-no').on('click', function () {
        $dialog.remove();
    });

    $dialog.on('click', function (e) {
        if (e.target === this) $dialog.remove();
    });
}

// ==================== UI 创建 ====================

function createDeletePanel() {
    const $ = jQuery;
    if ($('#quick-delete-overlay').length) return;

    const panel = `
        <div id="quick-delete-overlay" class="qd-overlay hidden">
            <div id="quick-delete-panel" class="qd-panel">
                <div class="qd-panel-header">
                    <h3><i class="fa-solid fa-trash"></i> 快捷删除消息</h3>
                    <button id="qd-close" class="qd-close" title="关闭 (Esc)">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>

                <div class="qd-quick-actions">
                    <div class="qd-action-row">
                        <label>删除最后</label>
                        <input type="number" id="qd-last-n" class="qd-input-num" value="1" min="1" max="9999">
                        <label>条消息</label>
                        <button id="qd-del-last" class="qd-btn qd-btn-danger">删除</button>
                    </div>

                    <div class="qd-action-row">
                        <label>删除第</label>
                        <input type="number" id="qd-range-start" class="qd-input-num" value="1" min="1">
                        <label>到第</label>
                        <input type="number" id="qd-range-end" class="qd-input-num" value="1" min="1">
                        <label>条</label>
                        <button id="qd-del-range" class="qd-btn qd-btn-danger">删除</button>
                    </div>

                    <div class="qd-action-btns">
                        <button class="qd-btn qd-btn-quick" data-action="last1">删最后1条</button>
                        <button class="qd-btn qd-btn-quick" data-action="last5">删最后5条</button>
                        <button class="qd-btn qd-btn-quick" data-action="last10">删最后10条</button>
                    </div>
                    <div class="qd-action-btns">
                        <button class="qd-btn qd-btn-warn" data-action="del-user">删除所有用户消息</button>
                        <button class="qd-btn qd-btn-warn" data-action="del-ai">删除所有AI消息</button>
                    </div>
                </div>

                <div class="qd-list-header">
                    <span id="quick-delete-info" class="qd-info">共 0 条消息</span>
                    <span class="qd-hint">最新的在最上面</span>
                </div>

                <div id="quick-delete-list" class="qd-list"></div>

                <div class="qd-footer">
                    <span><kbd>Esc</kbd> 关闭</span>
                    <span>删除后不可恢复，请谨慎操作</span>
                </div>
            </div>
        </div>`;

    $('body').append(panel);
}

/** 在弹出菜单中添加"快捷删除消息"选项 */
function createDeleteMenuItem() {
    const $ = jQuery;
    if ($('#quick-delete-menu-item').length) return true;

    function findMenuItem(texts) {
        for (const text of texts) {
            const $match = $('div, a, li, span, button').filter(function () {
                return $(this).text().trim() === text;
            }).last();
            if ($match.length) return $match;
        }
        for (const text of texts) {
            const $match = $('div, a, li, span, button').filter(function () {
                var t = $(this).text().trim();
                return t.indexOf(text) >= 0 && t.length < text.length + 15;
            }).last();
            if ($match.length) return $match;
        }
        return null;
    }

    const targetTexts = ['管理聊天文件', 'Manage chat files', 'Manage Chat Files'];
    const fallbackTexts = ['继续', 'Continue', 'AI 帮答', 'AI Help'];

    let $target = findMenuItem(targetTexts);
    if (!$target || !$target.length) {
        $target = findMenuItem(fallbackTexts);
    }

    if (!$target || !$target.length) {
        console.warn(`[${MODULE_NAME}] 未找到弹出菜单项，将在下次重试`);
        return false;
    }

    let $menuItem = $target;
    if ($menuItem.is('span') || $menuItem.children().length === 0) {
        $menuItem = $menuItem.parent();
    }
    let safety = 0;
    while ($menuItem.length && $menuItem.siblings().length === 0 && !$menuItem.is('body') && safety < 5) {
        $menuItem = $menuItem.parent();
        safety++;
    }

    const itemTag = ($menuItem.prop('tagName') || 'div').toLowerCase();
    const itemClass = $menuItem.attr('class') || '';
    const itemStyle = $menuItem.attr('style') || '';

    const newItem = `<${itemTag} class="${itemClass}" id="quick-delete-menu-item" style="cursor:pointer;${itemStyle}">
        <i class="fa-solid fa-trash"></i>
        <span>&nbsp;快捷删除消息</span>
    </${itemTag}>`;

    $menuItem.after(newItem);

    console.log(`[${MODULE_NAME}] 删除菜单项已添加到弹出菜单`);
    return true;
}

// ==================== 事件绑定 ====================

function bindEvents() {
    const $ = jQuery;

    // 菜单项点击
    $(document).on('click', '#quick-delete-menu-item', function (e) {
        e.preventDefault();
        e.stopPropagation();
        $('#dialogue_del_menu, #options, #options_sheld, .options_panel').css('display', 'none');
        openDeletePanel();
    });

    // 关闭
    $(document).on('click', '#qd-close', closeDeletePanel);
    $(document).on('click', '#quick-delete-overlay', function (e) {
        if (e.target === this) closeDeletePanel();
    });

    // Esc 关闭
    $(document).on('keydown', function (e) {
        if (e.key === 'Escape' && panelOpen) {
            closeDeletePanel();
        }
    });

    // 删除最后 N 条
    $(document).on('click', '#qd-del-last', async function () {
        const n = parseInt($('#qd-last-n').val()) || 1;
        if (n <= 0) return;
        showConfirm('确认删除最后 ' + n + ' 条消息？', async function () {
            const ok = await deleteLastN(n);
            if (ok) {
                const toastr = getToastr();
                if (toastr) toastr.success('已删除 ' + n + ' 条消息');
                renderMessageList();
            }
        });
    });

    // 删除范围
    $(document).on('click', '#qd-del-range', async function () {
        const start = parseInt($('#qd-range-start').val()) || 1;
        const end = parseInt($('#qd-range-end').val()) || 1;
        if (start < 1 || end < 1 || start > end) {
            const toastr = getToastr();
            if (toastr) toastr.error('请输入有效的范围');
            return;
        }
        const count = end - start + 1;
        showConfirm('确认删除第 ' + start + ' 到 ' + end + ' 条消息？（共 ' + count + ' 条）', async function () {
            const ok = await deleteMessagesRange(start - 1, count);
            if (ok) {
                const toastr = getToastr();
                if (toastr) toastr.success('已删除 ' + count + ' 条消息');
                renderMessageList();
            }
        });
    });

    // 快捷按钮
    $(document).on('click', '.qd-btn-quick', async function () {
        const action = $(this).data('action');
        let n = 0;
        if (action === 'last1') n = 1;
        else if (action === 'last5') n = 5;
        else if (action === 'last10') n = 10;
        if (n <= 0) return;
        showConfirm('确认删除最后 ' + n + ' 条消息？', async function () {
            const ok = await deleteLastN(n);
            if (ok) {
                const toastr = getToastr();
                if (toastr) toastr.success('已删除 ' + n + ' 条消息');
                renderMessageList();
            }
        });
    });

    // 删除所有用户消息
    $(document).on('click', '.qd-btn-warn[data-action="del-user"]', async function () {
        showConfirm('确认删除所有用户消息？此操作不可恢复！', async function () {
            const ok = await deleteAllUserMessages();
            if (ok) {
                const toastr = getToastr();
                if (toastr) toastr.success('已删除所有用户消息');
                renderMessageList();
            }
        });
    });

    // 删除所有AI消息
    $(document).on('click', '.qd-btn-warn[data-action="del-ai"]', async function () {
        showConfirm('确认删除所有AI消息？此操作不可恢复！', async function () {
            const ok = await deleteAllAIMessages();
            if (ok) {
                const toastr = getToastr();
                if (toastr) toastr.success('已删除所有AI消息');
                renderMessageList();
            }
        });
    });

    // 单条删除
    $(document).on('click', '.qd-msg-delete-btn', async function () {
        const msgId = parseInt($(this).data('msg-id'));
        if (isNaN(msgId)) return;
        showConfirm('确认删除第 ' + (msgId + 1) + ' 条消息？', async function () {
            const ok = await deleteSingleMessage(msgId);
            if (ok) {
                const toastr = getToastr();
                if (toastr) toastr.success('已删除消息');
                renderMessageList();
            }
        });
    });

    // 聊天切换时关闭面板
    const es = globalThis.eventSource;
    const et = globalThis.event_types;
    if (es && et && et.CHAT_CHANGED) {
        es.on(et.CHAT_CHANGED, function () {
            if (panelOpen) {
                renderMessageList();
            }
        });
    }
}

// ==================== 初始化 ====================

async function init() {
    await loadDependencies();
    createDeletePanel();
    bindEvents();
    console.log(`[${MODULE_NAME}] 快捷删除消息扩展已加载 v${MODULE_VERSION}`);
}

if (typeof jQuery !== 'undefined') {
    jQuery(init);
} else if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}

// 延迟重试挂载菜单项
function retryMount() {
    createDeleteMenuItem();
}

globalThis.eventSource?.on?.('app_ready', function () {
    setTimeout(retryMount, 500);
    setTimeout(retryMount, 2000);
});

[1000, 2000, 3000, 5000].forEach(function (delay) {
    setTimeout(retryMount, delay);
});

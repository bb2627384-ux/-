// Global Socket.IO client for cross-page message delivery and notifications
class GlobalChatClient {
    constructor() {
        this.socket = null;
        this.currentUserId = null;
        this.messageSound = null;
        this.isConnected = false;
        
        this.initializeSocket();
        this.setupNotificationSound();
    }
    
    initializeSocket() {
        if (typeof io === 'undefined') {
            console.warn('Socket.IO not loaded, messaging features disabled');
            return;
        }
        
        // Get current user ID from body data attribute or meta tag
        this.currentUserId = this.getCurrentUserId();
        if (!this.currentUserId) {
            console.warn('No user ID found, messaging features disabled');
            return;
        }
        
        this.socket = io();
        this.setupSocketListeners();
    }
    
    getCurrentUserId() {
        // Try to get user ID from various sources
        const bodyUserId = document.body.dataset.currentUserId;
        if (bodyUserId) return parseInt(bodyUserId);
        
        const metaUserId = document.querySelector('meta[name="current-user-id"]');
        if (metaUserId) return parseInt(metaUserId.content);
        
        // Try to extract from current URL if on profile page
        const urlMatch = window.location.pathname.match(/\/profile\/\w+/);
        if (urlMatch) {
            const userLink = document.querySelector('.user-profile [data-user-id]');
            if (userLink) return parseInt(userLink.dataset.userId);
        }
        
        return null;
    }
    
    setupSocketListeners() {
        this.socket.on('connect', () => {
            console.log('Global chat client connected');
            this.isConnected = true;
            this.updateConnectionStatus('متصل', 'success');
        });
        
        this.socket.on('disconnect', () => {
            console.log('Global chat client disconnected');
            this.isConnected = false;
            this.updateConnectionStatus('منقطع', 'error');
        });
        
        this.socket.on('connect_error', (error) => {
            console.error('Global chat connection error:', error);
            this.updateConnectionStatus('خطأ في الاتصال', 'error');
        });
        
        // Handle incoming messages (cross-page delivery)
        this.socket.on('receive_message', (data) => {
            this.handleIncomingMessage(data);
        });
        
        // Handle new notifications
        this.socket.on('new_notification', (data) => {
            this.handleNewNotification(data);
        });
        
        // Handle message read receipts
        this.socket.on('message_read', (data) => {
            this.handleMessageRead(data);
        });
        
        // Handle user online/offline status
        this.socket.on('user_online', (data) => {
            this.updateUserStatus(data.user_id, 'online');
        });
        
        this.socket.on('user_offline', (data) => {
            this.updateUserStatus(data.user_id, 'offline');
        });
    }
    
    handleIncomingMessage(data) {
        // Only process if not on chat page with the sender
        if (this.isOnChatPageWith(data.sender_id)) {
            return; // Let chat.js handle it
        }
        
        // Show toast notification for new message
        this.showMessageToast(data);
        
        // Update message badge count
        this.updateMessageBadge();
        
        // Play notification sound
        this.playNotificationSound();
        
        // Store in localStorage for persistence
        this.storeNotification({
            type: 'message',
            from_user_id: data.sender_id,
            from_user_name: data.sender_name,
            content: data.message,
            timestamp: data.timestamp,
            message_id: data.message_id
        });
    }
    
    handleNewNotification(data) {
        // Show notification toast
        this.showNotificationToast(data);
        
        // Update notification badge
        this.updateNotificationBadge();
        
        // Play notification sound
        this.playNotificationSound();
    }
    
    handleMessageRead(data) {
        // Update message status if on chat page
        if (typeof markMessageAsRead === 'function') {
            markMessageAsRead(data.messageId);
        }
    }
    
    isOnChatPageWith(userId) {
        return window.location.pathname === `/chat/${userId}`;
    }
    
    showMessageToast(data) {
        // Create toast notification for new message
        const toast = this.createToast({
            title: data.sender_name,
            message: data.message || '📷 صورة',
            type: 'message',
            avatar: data.sender_avatar,
            onclick: () => {
                window.location.href = `/chat/${data.sender_id}`;
            }
        });
        
        this.showToast(toast);
    }
    
    showNotificationToast(data) {
        // Create toast notification
        const toast = this.createToast({
            title: 'إشعار جديد',
            message: data.message,
            type: 'notification',
            onclick: () => {
                // Navigate to appropriate page based on notification type
                if (data.notification_id) {
                    this.markNotificationAsRead(data.notification_id);
                }
            }
        });
        
        this.showToast(toast);
    }
    
    createToast(options) {
        const toastId = `toast-${Date.now()}`;
        const toast = document.createElement('div');
        toast.id = toastId;
        toast.className = 'toast custom-toast';
        toast.setAttribute('role', 'alert');
        
        const avatarHtml = options.avatar ? 
            `<img src="/uploads/avatars/${options.avatar}" alt="صورة" class="toast-avatar">` :
            '<div class="toast-avatar-placeholder"><i class="fas fa-user"></i></div>';
        
        toast.innerHTML = `
            <div class="toast-header">
                ${avatarHtml}
                <strong class="me-auto">${this.escapeHtml(options.title)}</strong>
                <small class="text-muted">الآن</small>
                <button type="button" class="btn-close" data-bs-dismiss="toast"></button>
            </div>
            <div class="toast-body">
                ${this.escapeHtml(options.message)}
            </div>
        `;
        
        if (options.onclick) {
            toast.style.cursor = 'pointer';
            toast.addEventListener('click', (e) => {
                if (!e.target.classList.contains('btn-close')) {
                    options.onclick();
                }
            });
        }
        
        return toast;
    }
    
    showToast(toastElement) {
        // Get or create toast container
        let container = document.getElementById('toast-container');
        if (!container) {
            container = document.createElement('div');
            container.id = 'toast-container';
            container.className = 'toast-container position-fixed top-0 end-0 p-3';
            container.style.zIndex = '9999';
            document.body.appendChild(container);
        }
        
        container.appendChild(toastElement);
        
        // Initialize Bootstrap toast if available
        if (typeof bootstrap !== 'undefined' && bootstrap.Toast) {
            const bsToast = new bootstrap.Toast(toastElement, {
                autohide: true,
                delay: 5000
            });
            bsToast.show();
            
            // Remove toast element when hidden
            toastElement.addEventListener('hidden.bs.toast', () => {
                toastElement.remove();
            });
        } else {
            // Fallback: show/hide manually
            toastElement.style.display = 'block';
            setTimeout(() => {
                toastElement.style.opacity = '0';
                setTimeout(() => toastElement.remove(), 300);
            }, 5000);
        }
    }
    
    updateMessageBadge() {
        const badge = document.getElementById('messageCount');
        if (badge) {
            let count = parseInt(badge.textContent) || 0;
            count++;
            badge.textContent = count;
            badge.style.display = 'flex';
        }
    }
    
    updateNotificationBadge() {
        const badge = document.getElementById('notificationCount');
        if (badge) {
            let count = parseInt(badge.textContent) || 0;
            count++;
            badge.textContent = count;
            badge.style.display = 'flex';
        }
    }
    
    updateUserStatus(userId, status) {
        // Update online indicators for this user
        const indicators = document.querySelectorAll(`[data-user-id="${userId}"] .online-indicator`);
        indicators.forEach(indicator => {
            indicator.style.display = status === 'online' ? 'block' : 'none';
        });
        
        // Update status text
        const statusElements = document.querySelectorAll(`[data-user-id="${userId}"] .user-status`);
        statusElements.forEach(element => {
            element.textContent = status === 'online' ? 'متصل الآن' : 'غير متصل';
            element.className = `user-status ${status}`;
        });
    }
    
    updateConnectionStatus(message, type) {
        // Update connection status indicator if exists
        const statusElement = document.getElementById('connectionStatus');
        if (statusElement) {
            statusElement.textContent = message;
            statusElement.className = `connection-status ${type}`;
            statusElement.style.display = 'block';
            
            if (type !== 'error') {
                setTimeout(() => {
                    statusElement.style.display = 'none';
                }, 3000);
            }
        }
    }
    
    setupNotificationSound() {
        // Create notification sound
        try {
            this.messageSound = new Audio('data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQoGAACBhYqFbF1fdJivrJBhNjVgodDbq2EcBj+a2/LDciUFLIHO8tiJNwgZaLvt559NEAxQp+PwtmMcBjiR1/LMeCMFl4HT8Nd/Nwg=');
            this.messageSound.volume = 0.3;
        } catch (error) {
            console.warn('Could not create notification sound:', error);
        }
    }
    
    playNotificationSound() {
        if (this.messageSound) {
            try {
                this.messageSound.currentTime = 0;
                this.messageSound.play().catch(e => {
                    // Ignore audio play errors (browser policy)
                });
            } catch (error) {
                // Ignore audio errors
            }
        }
    }
    
    storeNotification(notification) {
        try {
            const stored = JSON.parse(localStorage.getItem('pendingNotifications') || '[]');
            stored.push(notification);
            
            // Keep only last 50 notifications
            if (stored.length > 50) {
                stored.splice(0, stored.length - 50);
            }
            
            localStorage.setItem('pendingNotifications', JSON.stringify(stored));
        } catch (error) {
            console.warn('Could not store notification:', error);
        }
    }
    
    markNotificationAsRead(notificationId) {
        if (this.socket && this.isConnected) {
            this.socket.emit('mark_notification_read', {
                notification_id: notificationId
            });
        }
    }
    
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
    
    // Public methods for other scripts to use
    sendMessage(recipientId, message, type = 'text') {
        if (this.socket && this.isConnected) {
            this.socket.emit('send_message', {
                recipient_id: recipientId,
                message: message,
                type: type
            });
        }
    }
    
    joinChat(recipientId) {
        if (this.socket && this.isConnected) {
            this.socket.emit('join', {
                recipient_id: recipientId
            });
        }
    }
    
    leaveChat() {
        if (this.socket && this.isConnected) {
            this.socket.emit('leave', {});
        }
    }
    
    startTyping(recipientId) {
        if (this.socket && this.isConnected) {
            this.socket.emit('user_typing', {
                recipient_id: recipientId
            });
        }
    }
    
    stopTyping(recipientId) {
        if (this.socket && this.isConnected) {
            this.socket.emit('user_stop_typing', {
                recipient_id: recipientId
            });
        }
    }
    
    markMessagesRead(senderId) {
        if (this.socket && this.isConnected) {
            this.socket.emit('mark_messages_read', {
                sender_id: senderId
            });
        }
    }
}

// Initialize global chat client when DOM is loaded
let globalChatClient;

document.addEventListener('DOMContentLoaded', function() {
    // Only initialize if user is authenticated
    const isAuthenticated = document.body.dataset.authenticated === 'true' || 
                          document.querySelector('meta[name="current-user-id"]') !== null;
    
    if (isAuthenticated) {
        globalChatClient = new GlobalChatClient();
        
        // Make it globally available
        window.globalChatClient = globalChatClient;
    }
});

// Export for module systems
if (typeof module !== 'undefined' && module.exports) {
    module.exports = GlobalChatClient;
}
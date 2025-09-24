// Global variables
let socket;
let currentUser;
let notifications = [];

// Initialize the app
document.addEventListener('DOMContentLoaded', function() {
    initializeApp();
    setupEventListeners();
    
    // Initialize Socket.IO if user is authenticated
    if (document.querySelector('.user-profile')) {
        initializeSocket();
    }
});

function initializeApp() {
    // Set current user info
    const userProfile = document.querySelector('.user-profile .user-name');
    if (userProfile) {
        currentUser = {
            name: userProfile.textContent.trim()
        };
    }
    
    // Load notifications
    loadNotifications();
    
    // Setup story preview
    setupStoryPreview();
    
    // Setup search functionality
    setupSearch();
}

function setupEventListeners() {
    // Image modal functionality
    setupImageModal();
    
    // Create post modal
    const createPostBtns = document.querySelectorAll('[onclick*="showCreatePost"]');
    createPostBtns.forEach(btn => {
        btn.addEventListener('click', function(e) {
            e.preventDefault();
            showCreatePost(this.getAttribute('onclick').match(/'([^']*)'/)?.[1] || 'text');
        });
    });
    
    // Create story modal
    const createStoryBtns = document.querySelectorAll('[onclick*="showCreateStory"]');
    createStoryBtns.forEach(btn => {
        btn.addEventListener('click', function(e) {
            e.preventDefault();
            showCreateStory();
        });
    });
    
    // Follow/Unfollow buttons
    document.addEventListener('click', function(e) {
        if (e.target.matches('[onclick*="followUser"]')) {
            e.preventDefault();
            const userId = e.target.getAttribute('onclick').match(/\d+/)[0];
            followUser(userId, e.target);
        }
    });
    
    // Like buttons
    document.addEventListener('click', function(e) {
        if (e.target.matches('[onclick*="toggleLike"]') || e.target.closest('[onclick*="toggleLike"]')) {
            e.preventDefault();
            const btn = e.target.closest('[onclick*="toggleLike"]');
            const postId = btn.getAttribute('onclick').match(/\d+/)[0];
            toggleLike(postId, btn);
        }
    });
    
    // Comment toggles
    document.addEventListener('click', function(e) {
        if (e.target.matches('[onclick*="toggleComments"]')) {
            e.preventDefault();
            const postId = e.target.getAttribute('onclick').match(/\d+/)[0];
            toggleComments(postId);
        }
    });
    
    // Story views
    document.addEventListener('click', function(e) {
        if (e.target.matches('[onclick*="viewStory"]') || e.target.closest('[onclick*="viewStory"]')) {
            e.preventDefault();
            const element = e.target.matches('[onclick*="viewStory"]') ? e.target : e.target.closest('[onclick*="viewStory"]');
            const storyId = element.getAttribute('onclick').match(/\d+/)[0];
            viewStory(storyId);
        }
    });
}

// Image Modal Functions
function setupImageModal() {
    // Create modal HTML if it doesn't exist
    if (!document.getElementById('imageModal')) {
        const modalHTML = `
            <div id="imageModal" class="image-modal" style="display: none;">
                <div class="image-modal-overlay" onclick="closeImageModal()"></div>
                <div class="image-modal-content">
                    <button class="image-modal-close" onclick="closeImageModal()">&times;</button>
                    <img id="imageModalImg" src="" alt="">
                    <div class="image-modal-caption" id="imageModalCaption"></div>
                    <div class="image-modal-nav">
                        <button class="image-modal-prev" onclick="previousImage()">&larr;</button>
                        <button class="image-modal-next" onclick="nextImage()">&rarr;</button>
                    </div>
                </div>
            </div>
        `;
        document.body.insertAdjacentHTML('beforeend', modalHTML);
    }
    
    // Add click handlers to all images
    document.addEventListener('click', function(e) {
        const img = e.target;
        if (img.tagName === 'IMG' && (
            img.closest('.post-image') || 
            img.closest('.story-highlight') ||
            img.closest('.post-item') ||
            img.closest('.profile-avatar-large') ||
            img.closest('.user-avatar')
        )) {
            e.preventDefault();
            openImageModal(img);
        }
    });
    
    // Close modal on escape key
    document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') {
            closeImageModal();
        }
    });
}

function openImageModal(img) {
    const modal = document.getElementById('imageModal');
    const modalImg = document.getElementById('imageModalImg');
    const caption = document.getElementById('imageModalCaption');
    
    modal.style.display = 'block';
    modalImg.src = img.src;
    caption.textContent = img.alt || '';
    
    // Store current image for navigation
    window.currentModalImage = img;
    
    // Prevent body scroll
    document.body.style.overflow = 'hidden';
}

function closeImageModal() {
    const modal = document.getElementById('imageModal');
    modal.style.display = 'none';
    document.body.style.overflow = 'auto';
}

function previousImage() {
    // Get all images in the current container
    const currentImg = window.currentModalImage;
    const container = currentImg.closest('.feed, .profile-content, .posts-grid');
    const images = container.querySelectorAll('img');
    const currentIndex = Array.from(images).indexOf(currentImg);
    
    if (currentIndex > 0) {
        openImageModal(images[currentIndex - 1]);
    }
}

function nextImage() {
    // Get all images in the current container
    const currentImg = window.currentModalImage;
    const container = currentImg.closest('.feed, .profile-content, .posts-grid');
    const images = container.querySelectorAll('img');
    const currentIndex = Array.from(images).indexOf(currentImg);
    
    if (currentIndex < images.length - 1) {
        openImageModal(images[currentIndex + 1]);
    }
}

// Search Functions
function setupSearch() {
    const searchInput = document.getElementById('searchInput');
    if (!searchInput) return;
    
    let searchTimeout;
    let searchDropdown;
    
    // Create search dropdown
    createSearchDropdown();
    
    searchInput.addEventListener('input', function(e) {
        const query = e.target.value.trim();
        
        // Clear previous timeout
        clearTimeout(searchTimeout);
        
        if (query.length === 0) {
            hideSearchDropdown();
            return;
        }
        
        // Debounce search
        searchTimeout = setTimeout(() => {
            performSearch(query);
        }, 300);
    });
    
    // Handle form submission
    searchInput.addEventListener('keypress', function(e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            const query = e.target.value.trim();
            if (query) {
                window.location.href = `/search/page?q=${encodeURIComponent(query)}`;
            }
        }
    });
    
    // Hide dropdown when clicking outside
    document.addEventListener('click', function(e) {
        if (!e.target.closest('.search-bar')) {
            hideSearchDropdown();
        }
    });
}

function createSearchDropdown() {
    const searchBar = document.querySelector('.search-bar');
    if (!searchBar) return;
    
    const dropdown = document.createElement('div');
    dropdown.id = 'searchDropdown';
    dropdown.className = 'search-dropdown';
    dropdown.style.display = 'none';
    
    searchBar.appendChild(dropdown);
}

function performSearch(query) {
    fetch(`/search?q=${encodeURIComponent(query)}&type=users`)
        .then(response => response.json())
        .then(data => {
            displaySearchResults(data);
        })
        .catch(error => {
            console.error('Search error:', error);
        });
}

function displaySearchResults(results) {
    const dropdown = document.getElementById('searchDropdown');
    if (!dropdown) return;
    
    if (results.users.length === 0) {
        hideSearchDropdown();
        return;
    }
    
    let html = '<div class="search-results-header">النتائج:</div>';
    
    // Show users
    results.users.slice(0, 5).forEach(user => {
        const avatarUrl = user.avatar && user.avatar !== 'default-avatar.png' 
            ? `/uploads/avatars/${user.avatar}` 
            : '';
        
        html += `
            <div class="search-result-item" onclick="goToProfile('${user.username}')">
                <div class="search-result-avatar">
                    ${avatarUrl ? `<img src="${avatarUrl}" alt="${user.full_name}">` : '<div class="default-avatar"><i class="fas fa-user"></i></div>'}
                </div>
                <div class="search-result-info">
                    <div class="search-result-name">${user.full_name}</div>
                    <div class="search-result-username">@${user.username}</div>
                </div>
                ${user.is_following ? '<div class="search-result-badge">متابع</div>' : ''}
            </div>
        `;
    });
    
    if (results.users.length > 5) {
        html += `<div class="search-show-more" onclick="showAllResults()">عرض جميع النتائج</div>`;
    }
    
    dropdown.innerHTML = html;
    dropdown.style.display = 'block';
}

function hideSearchDropdown() {
    const dropdown = document.getElementById('searchDropdown');
    if (dropdown) {
        dropdown.style.display = 'none';
    }
}

function goToProfile(username) {
    window.location.href = `/profile/${username}`;
    hideSearchDropdown();
}

function showAllResults() {
    const query = document.getElementById('searchInput').value.trim();
    if (query) {
        window.location.href = `/search/page?q=${encodeURIComponent(query)}`;
    }
    hideSearchDropdown();
}

function initializeSocket() {
    socket = io();
    
    socket.on('connect', function() {
        console.log('Connected to server');
    });
    
    socket.on('receive_message', function(data) {
        displayMessage(data);
        updateMessageNotification();
    });
    
    socket.on('notification', function(data) {
        addNotification(data);
        updateNotificationBadge();
    });
}

// Post Functions
function showCreatePost(type = 'text') {
    const modal = new bootstrap.Modal(document.getElementById('createPostModal'));
    setPostType(type);
    modal.show();
}

function setPostType(type) {
    document.getElementById('postType').value = type;
    
    // Hide all upload sections
    document.getElementById('imageUpload').style.display = 'none';
    document.getElementById('videoUpload').style.display = 'none';
    document.getElementById('pollOptions').style.display = 'none';
    document.getElementById('locationInput').style.display = 'none';
    
    // Show relevant section
    switch(type) {
        case 'image':
            document.getElementById('imageUpload').style.display = 'block';
            break;
        case 'video':
            document.getElementById('videoUpload').style.display = 'block';
            break;
        case 'poll':
            document.getElementById('pollOptions').style.display = 'block';
            break;
        case 'location':
            document.getElementById('locationInput').style.display = 'block';
            break;
    }
    
    // Update button states
    document.querySelectorAll('.post-type-selector .btn').forEach(btn => {
        btn.classList.remove('btn-primary');
        btn.classList.add('btn-outline-secondary');
    });
    
    const activeBtn = document.querySelector(`[onclick*="setPostType('${type}')"]`);
    if (activeBtn) {
        activeBtn.classList.remove('btn-outline-secondary');
        activeBtn.classList.add('btn-primary');
    }
}

function addPollOption() {
    const pollInputs = document.getElementById('pollInputs');
    const newInput = document.createElement('input');
    newInput.type = 'text';
    newInput.className = 'form-control mb-2';
    newInput.name = 'poll_options[]';
    newInput.placeholder = `الخيار ${pollInputs.children.length + 1}`;
    pollInputs.appendChild(newInput);
}

// Performance optimizations
const actionDebounceMap = new Map();
const DEBOUNCE_DELAY = 300;

// Debounced function factory
function debounce(func, delay) {
    let timeoutId;
    return function (...args) {
        clearTimeout(timeoutId);
        timeoutId = setTimeout(() => func.apply(this, args), delay);
    };
}

// Get CSRF token function
function getCSRFToken() {
    return document.querySelector('meta[name=csrf-token]')?.getAttribute('content') || '';
}

function toggleLike(postId, button) {
    // Prevent rapid clicking
    const actionKey = `like_${postId}`;
    if (actionDebounceMap.has(actionKey)) {
        return;
    }
    actionDebounceMap.set(actionKey, true);
    
    // Optimistic UI update
    const icon = button.querySelector('i');
    const isCurrentlyLiked = button.classList.contains('liked');
    const post = button.closest('.post');
    const likeCount = post.querySelector('.like-count');
    
    // Optimistically update UI
    if (isCurrentlyLiked) {
        button.classList.remove('liked');
        icon.classList.remove('fas');
        icon.classList.add('far');
    } else {
        button.classList.add('liked');
        icon.classList.remove('far');
        icon.classList.add('fas');
    }
    
    // Add immediate animation feedback
    button.style.transform = 'scale(0.8)';
    setTimeout(() => {
        button.style.transform = 'scale(1)';
    }, 150);
    
    fetch(`/like_post/${postId}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-CSRFToken': getCSRFToken()
        }
    })
    .then(response => response.json())
    .then(data => {
        if (data.status === 'success') {
            // Update like count with actual server data
            if (likeCount) {
                likeCount.textContent = `${data.like_count} إعجاب`;
            }
        } else {
            // Revert optimistic update on error
            if (isCurrentlyLiked) {
                button.classList.add('liked');
                icon.classList.remove('far');
                icon.classList.add('fas');
            } else {
                button.classList.remove('liked');
                icon.classList.remove('fas');
                icon.classList.add('far');
            }
            showToast('حدث خطأ أثناء تسجيل الإعجاب', 'error');
        }
    })
    .catch(error => {
        // Revert optimistic update on error
        if (isCurrentlyLiked) {
            button.classList.add('liked');
            icon.classList.remove('far');
            icon.classList.add('fas');
        } else {
            button.classList.remove('liked');
            icon.classList.remove('fas');
            icon.classList.add('far');
        }
        console.error('Error:', error);
        showToast('حدث خطأ أثناء تسجيل الإعجاب', 'error');
    })
    .finally(() => {
        // Remove debounce lock after delay
        setTimeout(() => {
            actionDebounceMap.delete(actionKey);
        }, DEBOUNCE_DELAY);
    });
}

function toggleComments(postId) {
    const commentsSection = document.getElementById(`comments-${postId}`);
    if (commentsSection) {
        if (commentsSection.style.display === 'none' || !commentsSection.style.display) {
            commentsSection.style.display = 'block';
            commentsSection.classList.add('fade-in');
        } else {
            commentsSection.style.display = 'none';
        }
    }
}

function addComment(event, postId) {
    event.preventDefault();
    
    const form = event.target;
    const contentInput = form.querySelector('input[name="content"]');
    const content = contentInput.value.trim();
    
    if (!content) {
        showToast('يرجى إدخال تعليق', 'error');
        return;
    }
    
    // Prevent spam submissions
    const actionKey = `comment_${postId}`;
    if (actionDebounceMap.has(actionKey)) {
        return;
    }
    actionDebounceMap.set(actionKey, true);
    
    const formData = new FormData(form);
    formData.append('post_id', postId);
    
    const submitBtn = form.querySelector('button[type="submit"]');
    const originalHTML = submitBtn.innerHTML;
    submitBtn.innerHTML = '<div class="loading-spinner"></div>';
    submitBtn.disabled = true;
    
    // Add CSRF token to form data
    formData.append('csrf_token', getCSRFToken());
    
    fetch('/add_comment', {
        method: 'POST',
        body: formData
    })
    .then(response => response.json())
    .then(data => {
        if (data.status === 'success') {
            // Add new comment to the list efficiently
            const commentsList = document.querySelector(`#comments-${postId} .comments-list`);
            const newComment = createCommentElement(data.comment);
            
            // Use document fragment for better performance
            const fragment = document.createDocumentFragment();
            fragment.appendChild(newComment);
            commentsList.insertBefore(fragment, commentsList.firstChild);
            
            // Clear form
            form.reset();
            
            // Update comment count (scoped to current post)
            const post = form.closest('.post');
            const commentCount = post.querySelector('.comment-count');
            if (commentCount) {
                const currentCount = parseInt(commentCount.textContent.match(/\d+/)?.[0] || '0');
                commentCount.textContent = `${currentCount + 1} تعليق`;
            }
            
            showToast('تم إضافة التعليق بنجاح', 'success');
        } else {
            showToast(data.error || 'حدث خطأ أثناء إضافة التعليق', 'error');
        }
    })
    .catch(error => {
        console.error('Error:', error);
        showToast('حدث خطأ أثناء إضافة التعليق', 'error');
    })
    .finally(() => {
        submitBtn.innerHTML = originalHTML;
        submitBtn.disabled = false;
        // Remove debounce lock
        setTimeout(() => {
            actionDebounceMap.delete(actionKey);
        }, 500);
    });
}

function createCommentElement(comment) {
    // Handle voice comments differently
    if (comment.comment_type === 'voice') {
        return createVoiceCommentElement(comment);
    }
    
    // Use DOM methods for better performance
    const commentDiv = document.createElement('div');
    commentDiv.className = 'comment fade-in';
    
    // Create avatar section
    const avatarDiv = document.createElement('div');
    avatarDiv.className = 'comment-avatar';
    
    const avatarImg = document.createElement('img');
    avatarImg.src = `/uploads/avatars/${comment.author_avatar || 'default-avatar.png'}`;
    avatarImg.alt = 'صورة المعلق';
    avatarDiv.appendChild(avatarImg);
    
    // Create content section
    const contentDiv = document.createElement('div');
    contentDiv.className = 'comment-content';
    
    const headerDiv = document.createElement('div');
    headerDiv.className = 'comment-header';
    
    const authorStrong = document.createElement('strong');
    authorStrong.textContent = comment.author;
    
    const timeSpan = document.createElement('span');
    timeSpan.className = 'comment-time';
    timeSpan.textContent = comment.created_at;
    
    headerDiv.appendChild(authorStrong);
    headerDiv.appendChild(timeSpan);
    
    const contentP = document.createElement('p');
    contentP.textContent = comment.content;
    
    contentDiv.appendChild(headerDiv);
    contentDiv.appendChild(contentP);
    
    commentDiv.appendChild(avatarDiv);
    commentDiv.appendChild(contentDiv);
    
    return commentDiv;
}

// Story Functions
function showCreateStory() {
    const modal = new bootstrap.Modal(document.getElementById('createStoryModal'));
    modal.show();
}

function setupStoryPreview() {
    const storyMedia = document.getElementById('storyMedia');
    if (storyMedia) {
        storyMedia.addEventListener('change', function(e) {
            const file = e.target.files[0];
            if (file) {
                const reader = new FileReader();
                const preview = document.getElementById('storyPreview');
                const previewImage = document.getElementById('previewImage');
                const previewVideo = document.getElementById('previewVideo');
                
                reader.onload = function(e) {
                    preview.style.display = 'block';
                    
                    if (file.type.startsWith('image/')) {
                        previewImage.src = e.target.result;
                        previewImage.style.display = 'block';
                        previewVideo.style.display = 'none';
                    } else if (file.type.startsWith('video/')) {
                        previewVideo.src = e.target.result;
                        previewVideo.style.display = 'block';
                        previewImage.style.display = 'none';
                    }
                };
                
                reader.readAsDataURL(file);
            }
        });
    }
}

function viewStory(storyId) {
    window.location.href = `/story/${storyId}`;
}

// User Functions
function followUser(userId, button) {
    const originalText = button.textContent;
    button.textContent = 'جارٍ المتابعة...';
    button.disabled = true;
    
    fetch(`/follow/${userId}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        }
    })
    .then(response => response.json())
    .then(data => {
        if (data.status === 'success') {
            if (data.action === 'follow') {
                button.textContent = 'إلغاء المتابعة';
                button.classList.remove('btn-primary');
                button.classList.add('btn-outline-primary');
                showToast('تم بدء المتابعة', 'success');
            } else {
                button.textContent = 'متابعة';
                button.classList.remove('btn-outline-primary');
                button.classList.add('btn-primary');
                showToast('تم إلغاء المتابعة', 'info');
            }
        } else {
            showToast(data.error || 'حدث خطأ', 'error');
        }
    })
    .catch(error => {
        console.error('Error:', error);
        showToast('حدث خطأ أثناء المتابعة', 'error');
    })
    .finally(() => {
        button.disabled = false;
        if (button.textContent.includes('جارٍ')) {
            button.textContent = originalText;
        }
    });
}

function dismissSuggestions() {
    const suggestions = document.querySelector('.friend-suggestions').parentElement;
    suggestions.style.display = 'none';
    showToast('تم إخفاء اقتراحات الأصدقاء', 'info');
}

// Search Functions
function setupSearch() {
    const searchInput = document.getElementById('searchInput');
    if (searchInput) {
        let searchTimeout;
        
        searchInput.addEventListener('input', function(e) {
            clearTimeout(searchTimeout);
            const query = e.target.value.trim();
            
            if (query.length > 2) {
                searchTimeout = setTimeout(() => {
                    performSearch(query);
                }, 300);
            } else {
                hideSearchResults();
            }
        });
        
        // Hide search results when clicking outside
        document.addEventListener('click', function(e) {
            if (!e.target.closest('.search-bar')) {
                hideSearchResults();
            }
        });
    }
}

function performSearch(query) {
    fetch(`/search?q=${encodeURIComponent(query)}`)
        .then(response => response.json())
        .then(data => {
            displaySearchResults(data);
        })
        .catch(error => {
            console.error('Search error:', error);
        });
}

function displaySearchResults(results) {
    let searchResultsDiv = document.getElementById('searchResults');
    
    if (!searchResultsDiv) {
        searchResultsDiv = document.createElement('div');
        searchResultsDiv.id = 'searchResults';
        searchResultsDiv.className = 'search-results';
        document.querySelector('.search-bar').appendChild(searchResultsDiv);
    }
    
    let searchResultsHtml = '';
    
    if (results.users && results.users.length > 0) {
        searchResultsHtml = results.users.map(user => `
            <div class="search-result-item" onclick="location.href='/profile/${user.username}'">
                <div class="search-result-avatar">
                    <img src="/uploads/avatars/${user.avatar || 'default-avatar.png'}" alt="${user.full_name}">
                </div>
                <div class="search-result-info">
                    <strong>${user.full_name}</strong>
                    <small>@${user.username}</small>
                    ${user.bio ? `<p class="search-bio">${user.bio.substring(0, 50)}...</p>` : ''}
                </div>
            </div>
        `).join('');
        
        // Add advanced search link
        searchResultsHtml += `
            <div class="search-advanced-link">
                <a href="/search/advanced?q=${encodeURIComponent(document.getElementById('searchInput').value)}" class="text-decoration-none">
                    <i class="fas fa-search-plus"></i> البحث المتقدم
                </a>
            </div>
        `;
        
        searchResultsDiv.innerHTML = searchResultsHtml;
        searchResultsDiv.style.display = 'block';
    } else {
        searchResultsDiv.innerHTML = `
            <div class="search-no-results">لا توجد نتائج</div>
            <div class="search-advanced-link">
                <a href="/search/advanced?q=${encodeURIComponent(document.getElementById('searchInput').value)}" class="text-decoration-none">
                    <i class="fas fa-search-plus"></i> جرب البحث المتقدم
                </a>
            </div>
        `;
        searchResultsDiv.style.display = 'block';
    }
}

function hideSearchResults() {
    const searchResults = document.getElementById('searchResults');
    if (searchResults) {
        searchResults.style.display = 'none';
    }
}

// Notification Functions
function loadNotifications() {
    fetch('/api/notifications')
        .then(response => response.json())
        .then(data => {
            notifications = data.notifications || [];
            updateNotificationBadge();
        })
        .catch(error => {
            console.error('Error loading notifications:', error);
        });
}

function toggleNotifications() {
    const dropdown = document.getElementById('notificationsDropdown');
    if (dropdown.style.display === 'none' || !dropdown.style.display) {
        displayNotifications();
        dropdown.style.display = 'block';
    } else {
        dropdown.style.display = 'none';
    }
}

function displayNotifications() {
    const notificationsList = document.getElementById('notificationsList');
    
    if (notifications.length === 0) {
        notificationsList.innerHTML = '<div class="notification-empty">لا توجد إشعارات جديدة</div>';
        return;
    }
    
    notificationsList.innerHTML = notifications.map(notification => `
        <div class="notification-item ${notification.is_read ? '' : 'unread'}" onclick="markAsRead(${notification.id})">
            <div class="notification-avatar">
                <img src="/uploads/avatars/${notification.from_user_avatar || 'default-avatar.png'}" alt="صورة المرسل">
            </div>
            <div class="notification-content">
                <strong>${notification.title}</strong>
                <p>${notification.message}</p>
            </div>
            <div class="notification-time">
                ${timeAgo(notification.created_at)}
            </div>
        </div>
    `).join('');
}

function updateNotificationBadge() {
    const badge = document.getElementById('notificationCount');
    const unreadCount = notifications.filter(n => !n.is_read).length;
    
    if (unreadCount > 0) {
        badge.textContent = unreadCount > 9 ? '9+' : unreadCount;
        badge.style.display = 'flex';
    } else {
        badge.style.display = 'none';
    }
}

function markAsRead(notificationId) {
    fetch(`/api/notifications/${notificationId}/read`, {
        method: 'POST'
    })
    .then(response => response.json())
    .then(data => {
        if (data.status === 'success') {
            const notification = notifications.find(n => n.id === notificationId);
            if (notification) {
                notification.is_read = true;
                updateNotificationBadge();
                displayNotifications();
            }
        }
    })
    .catch(error => {
        console.error('Error marking notification as read:', error);
    });
}

function markAllAsRead() {
    fetch('/api/notifications/mark_all_read', {
        method: 'POST'
    })
    .then(response => response.json())
    .then(data => {
        if (data.status === 'success') {
            notifications.forEach(n => n.is_read = true);
            updateNotificationBadge();
            displayNotifications();
            showToast('تم تحديد جميع الإشعارات كمقروءة', 'success');
        }
    })
    .catch(error => {
        console.error('Error marking all notifications as read:', error);
    });
}

function addNotification(notification) {
    notifications.unshift(notification);
    updateNotificationBadge();
    
    // Show toast for new notification
    showToast(notification.title, 'info');
}

// Utility Functions
function showToast(message, type = 'info') {
    const toastContainer = getOrCreateToastContainer();
    
    const toast = document.createElement('div');
    toast.className = `toast align-items-center text-white bg-${type === 'error' ? 'danger' : type === 'success' ? 'success' : 'primary'} border-0 fade-in`;
    toast.setAttribute('role', 'alert');
    toast.innerHTML = `
        <div class="d-flex">
            <div class="toast-body">
                ${message}
            </div>
            <button type="button" class="btn-close btn-close-white me-2 m-auto" onclick="this.parentElement.parentElement.remove()"></button>
        </div>
    `;
    
    toastContainer.appendChild(toast);
    
    // Auto remove after 5 seconds
    setTimeout(() => {
        if (toast.parentElement) {
            toast.remove();
        }
    }, 5000);
}

function getOrCreateToastContainer() {
    let container = document.getElementById('toastContainer');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toastContainer';
        container.className = 'toast-container position-fixed top-0 end-0 p-3';
        container.style.zIndex = '9999';
        document.body.appendChild(container);
    }
    return container;
}

function timeAgo(dateString) {
    const date = new Date(dateString);
    const now = new Date();
    const diffTime = Math.abs(now - date);
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    
    if (diffDays === 1) return 'منذ يوم واحد';
    if (diffDays < 7) return `منذ ${diffDays} أيام`;
    if (diffDays < 30) return `منذ ${Math.ceil(diffDays/7)} أسبوع`;
    return `منذ ${Math.ceil(diffDays/30)} شهر`;
}

function formatTime(dateString) {
    const date = new Date(dateString);
    return date.toLocaleTimeString('ar-SA', {
        hour: '2-digit',
        minute: '2-digit'
    });
}

// Message notification update
function updateMessageNotification() {
    const badge = document.getElementById('messageCount');
    // This would typically fetch unread message count from server
    // For now, just show a simple notification
    badge.style.display = 'flex';
    badge.textContent = '1';
}

// Optimized poll voting function
function voteOnPoll(optionId) {
    // Prevent multiple votes
    const actionKey = `poll_${optionId}`;
    if (actionDebounceMap.has(actionKey)) {
        return;
    }
    actionDebounceMap.set(actionKey, true);
    
    // Find the poll container
    const pollOption = document.querySelector(`[onclick*="voteOnPoll(${optionId})"]`);
    const pollContainer = pollOption.closest('.poll-container');
    
    // Disable all poll options during voting
    const allOptions = pollContainer.querySelectorAll('.poll-option');
    allOptions.forEach(option => {
        option.style.pointerEvents = 'none';
        option.style.opacity = '0.7';
    });
    
    fetch(`/vote_poll/${optionId}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-CSRFToken': getCSRFToken()
        }
    })
    .then(response => response.json())
    .then(data => {
        if (data.status === 'success') {
            // Update poll results dynamically without page reload
            updatePollResults(pollContainer, data.poll_results);
            showToast('تم تسجيل صوتك بنجاح', 'success');
        } else {
            showToast(data.error || 'حدث خطأ أثناء التصويت', 'error');
            // Re-enable options on error
            allOptions.forEach(option => {
                option.style.pointerEvents = 'auto';
                option.style.opacity = '1';
            });
        }
    })
    .catch(error => {
        console.error('Error:', error);
        showToast('حدث خطأ أثناء التصويت', 'error');
        // Re-enable options on error
        allOptions.forEach(option => {
            option.style.pointerEvents = 'auto';
            option.style.opacity = '1';
        });
    })
    .finally(() => {
        // Remove debounce lock
        setTimeout(() => {
            actionDebounceMap.delete(actionKey);
        }, 1000);
    });
}

// Function to update poll results dynamically
function updatePollResults(pollContainer, results) {
    results.forEach(result => {
        const optionElement = pollContainer.querySelector(`[onclick*="voteOnPoll(${result.id})"]`);
        if (optionElement) {
            const voteCountSpan = optionElement.querySelector('.poll-votes');
            if (voteCountSpan) {
                voteCountSpan.textContent = `${result.vote_count} صوت`;
            }
            
            // Add visual feedback for the voted option
            if (result.user_voted) {
                optionElement.classList.add('voted');
                optionElement.style.background = 'var(--primary-light)';
            }
            
            // Disable voting after user has voted
            optionElement.style.pointerEvents = 'none';
            optionElement.style.cursor = 'default';
        }
    });
}

// Optimized delete post function with confirmation
function deletePost(postId) {
    // Create custom confirmation modal for better UX
    if (confirm('هل أنت متأكد من حذف هذا المنشور؟')) {
        // Prevent multiple deletion attempts
        const actionKey = `delete_${postId}`;
        if (actionDebounceMap.has(actionKey)) {
            return;
        }
        actionDebounceMap.set(actionKey, true);
        
        // Find post element for optimistic removal
        const postElement = document.querySelector(`[data-post-id="${postId}"]`) || 
                           document.querySelector(`.post:has([onclick*="deletePost(${postId})"])`);
        
        fetch(`/delete_post/${postId}`, {
            method: 'DELETE',
            headers: {
                'Content-Type': 'application/json',
                'X-CSRFToken': getCSRFToken()
            }
        })
        .then(response => response.json())
        .then(data => {
            if (data.status === 'success') {
                if (postElement) {
                    // Add fade out animation before removal
                    postElement.style.transition = 'opacity 0.3s ease';
                    postElement.style.opacity = '0';
                    setTimeout(() => {
                        postElement.remove();
                    }, 300);
                }
                showToast('تم حذف المنشور بنجاح', 'success');
            } else {
                showToast(data.error || 'حدث خطأ أثناء حذف المنشور', 'error');
            }
        })
        .catch(error => {
            console.error('Error:', error);
            showToast('حدث خطأ أثناء حذف المنشور', 'error');
        })
        .finally(() => {
            // Remove debounce lock
            setTimeout(() => {
                actionDebounceMap.delete(actionKey);
            }, 1000);
        });
    }
}

// Delete comment function with confirmation
function deleteComment(commentId, postId) {
    if (confirm('هل أنت متأكد من حذف هذا التعليق؟')) {
        // Prevent multiple deletion attempts
        const actionKey = `delete_comment_${commentId}`;
        if (actionDebounceMap.has(actionKey)) {
            return;
        }
        actionDebounceMap.set(actionKey, true);
        
        // Find comment element for optimistic removal
        const commentElement = document.querySelector(`[data-comment-id="${commentId}"]`) || 
                              document.querySelector(`.comment:has([onclick*="deleteComment(${commentId})"])`);
        
        fetch(`/delete_comment/${commentId}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-CSRFToken': getCSRFToken()
            }
        })
        .then(response => response.json())
        .then(data => {
            if (data.status === 'success') {
                if (commentElement) {
                    // Add fade out animation before removal
                    commentElement.style.transition = 'opacity 0.3s ease';
                    commentElement.style.opacity = '0';
                    setTimeout(() => {
                        commentElement.remove();
                        
                        // Update comment count
                        const post = document.querySelector(`[data-post-id="${postId}"]`);
                        if (post) {
                            const commentCount = post.querySelector('.comment-count');
                            if (commentCount) {
                                const currentCount = parseInt(commentCount.textContent.match(/\d+/)?.[0] || '0');
                                const newCount = Math.max(0, currentCount - 1);
                                commentCount.textContent = `${newCount} تعليق`;
                            }
                        }
                    }, 300);
                }
                showToast('تم حذف التعليق بنجاح', 'success');
            } else {
                showToast(data.error || 'حدث خطأ أثناء حذف التعليق', 'error');
            }
        })
        .catch(error => {
            console.error('Error:', error);
            showToast('حدث خطأ أثناء حذف التعليق', 'error');
        })
        .finally(() => {
            // Remove debounce lock
            setTimeout(() => {
                actionDebounceMap.delete(actionKey);
            }, 1000);
        });
    }
}

// Delete message function with confirmation
function deleteMessage(messageId) {
    if (confirm('هل أنت متأكد من حذف هذه الرسالة؟')) {
        // Prevent multiple deletion attempts
        const actionKey = `delete_message_${messageId}`;
        if (actionDebounceMap.has(actionKey)) {
            return;
        }
        actionDebounceMap.set(actionKey, true);
        
        // Find message element for optimistic removal
        const messageElement = document.querySelector(`[data-message-id="${messageId}"]`) || 
                              document.querySelector(`.message:has([onclick*="deleteMessage(${messageId})"])`);
        
        fetch(`/delete_message/${messageId}`, {
            method: 'DELETE',
            headers: {
                'Content-Type': 'application/json',
                'X-CSRFToken': getCSRFToken()
            }
        })
        .then(response => response.json())
        .then(data => {
            if (data.status === 'success') {
                if (messageElement) {
                    // Add fade out animation before removal
                    messageElement.style.transition = 'opacity 0.3s ease';
                    messageElement.style.opacity = '0';
                    setTimeout(() => {
                        messageElement.remove();
                    }, 300);
                }
                showToast('تم حذف الرسالة بنجاح', 'success');
            } else {
                showToast(data.error || 'حدث خطأ أثناء حذف الرسالة', 'error');
            }
        })
        .catch(error => {
            console.error('Error:', error);
            showToast('حدث خطأ أثناء حذف الرسالة', 'error');
        })
        .finally(() => {
            // Remove debounce lock
            setTimeout(() => {
                actionDebounceMap.delete(actionKey);
            }, 1000);
        });
    }
}

// Optimized share post function
function sharePost(postId) {
    // Prevent multiple share attempts
    const actionKey = `share_${postId}`;
    if (actionDebounceMap.has(actionKey)) {
        return;
    }
    actionDebounceMap.set(actionKey, true);
    
    const shareContent = prompt('أضف تعليقاً على المشاركة (اختياري):');
    if (shareContent !== null) { // User didn't cancel
        const formData = new FormData();
        if (shareContent.trim()) {
            formData.append('content', shareContent.trim());
        }
        
        // Add CSRF token to form data
        formData.append('csrf_token', getCSRFToken());
        
        fetch(`/share_post/${postId}`, {
            method: 'POST',
            body: formData
        })
        .then(response => response.json())
        .then(data => {
            if (data.status === 'success') {
                showToast('تمت مشاركة المنشور بنجاح', 'success');
            } else {
                showToast(data.error || 'حدث خطأ أثناء مشاركة المنشور', 'error');
            }
        })
        .catch(error => {
            console.error('Error:', error);
            showToast('حدث خطأ أثناء مشاركة المنشور', 'error');
        })
        .finally(() => {
            // Remove debounce lock
            setTimeout(() => {
                actionDebounceMap.delete(actionKey);
            }, 1000);
        });
    } else {
        // User cancelled, remove debounce lock immediately
        actionDebounceMap.delete(actionKey);
    }
}

// Report post function
function reportPost(postId) {
    const reason = prompt('يرجى ذكر سبب الإبلاغ:');
    if (reason && reason.trim()) {
        fetch(`/report_post/${postId}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({reason: reason.trim()})
        })
        .then(response => response.json())
        .then(data => {
            if (data.status === 'success') {
                showToast('تم إرسال البلاغ بنجاح', 'success');
            } else {
                showToast(data.error || 'حدث خطأ أثناء إرسال البلاغ', 'error');
            }
        })
        .catch(error => {
            console.error('Error:', error);
            showToast('حدث خطأ أثناء إرسال البلاغ', 'error');
        });
    }
}

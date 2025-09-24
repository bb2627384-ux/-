// Voice Comments Module
class VoiceCommentsRecorder {
    constructor() {
        this.mediaRecorder = null;
        this.audioChunks = [];
        this.stream = null;
        this.isRecording = false;
        this.recordingStartTime = null;
        this.currentBlob = null;
    }

    async initializeRecorder() {
        try {
            // Request microphone access
            this.stream = await navigator.mediaDevices.getUserMedia({ 
                audio: {
                    sampleRate: 16000,
                    channelCount: 1,
                    volume: 1.0
                } 
            });
            
            // Create MediaRecorder instance
            this.mediaRecorder = new MediaRecorder(this.stream, {
                mimeType: this.getSupportedMimeType()
            });
            
            this.mediaRecorder.ondataavailable = (event) => {
                if (event.data.size > 0) {
                    this.audioChunks.push(event.data);
                }
            };
            
            this.mediaRecorder.onstop = () => {
                this.currentBlob = new Blob(this.audioChunks, { 
                    type: this.getSupportedMimeType() 
                });
                this.audioChunks = [];
                this.onRecordingComplete();
            };
            
            return true;
        } catch (error) {
            console.error('Error accessing microphone:', error);
            throw new Error('لا يمكن الوصول إلى الميكروفون. يرجى التأكد من الأذونات.');
        }
    }

    getSupportedMimeType() {
        const types = [
            'audio/webm;codecs=opus',
            'audio/webm',
            'audio/mp4',
            'audio/mpeg'
        ];
        
        for (let type of types) {
            if (MediaRecorder.isTypeSupported(type)) {
                return type;
            }
        }
        return 'audio/webm';
    }

    startRecording(postId, onUpdate) {
        if (this.isRecording) return;
        
        this.postId = postId;
        this.onUpdate = onUpdate;
        this.audioChunks = [];
        this.recordingStartTime = Date.now();
        this.isRecording = true;
        
        try {
            this.mediaRecorder.start(100); // Record in 100ms chunks
            this.startTimer();
        } catch (error) {
            console.error('Error starting recording:', error);
            this.isRecording = false;
            throw error;
        }
    }

    stopRecording() {
        if (!this.isRecording) return;
        
        this.isRecording = false;
        this.mediaRecorder.stop();
        this.stopTimer();
    }

    cancelRecording() {
        if (this.isRecording) {
            this.isRecording = false;
            this.mediaRecorder.stop();
            this.stopTimer();
        }
        this.audioChunks = [];
        this.currentBlob = null;
    }

    startTimer() {
        this.timer = setInterval(() => {
            if (this.onUpdate && this.isRecording) {
                const duration = Math.floor((Date.now() - this.recordingStartTime) / 1000);
                this.onUpdate(duration);
            }
        }, 1000);
    }

    stopTimer() {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
    }

    getDuration() {
        if (!this.recordingStartTime) return 0;
        return Math.floor((Date.now() - this.recordingStartTime) / 1000);
    }

    getAudioBlob() {
        return this.currentBlob;
    }

    onRecordingComplete() {
        // Override this method to handle recording completion
    }

    cleanup() {
        if (this.stream) {
            this.stream.getTracks().forEach(track => track.stop());
            this.stream = null;
        }
        this.stopTimer();
        this.isRecording = false;
        this.audioChunks = [];
        this.currentBlob = null;
    }
}

// Global recorder instance
let voiceRecorder = new VoiceCommentsRecorder();

// Voice comment UI functions
function showVoiceCommentInterface(postId) {
    const commentForm = document.querySelector(`#comment-form-${postId}`);
    if (!commentForm) return;
    
    // Hide text input interface
    const textInterface = commentForm.querySelector('.text-comment-interface');
    const voiceInterface = commentForm.querySelector('.voice-comment-interface');
    
    if (textInterface) textInterface.style.display = 'none';
    if (voiceInterface) {
        voiceInterface.style.display = 'block';
        return;
    }
    
    // Create voice interface if it doesn't exist
    const voiceInterfaceHTML = `
        <div class="voice-comment-interface" style="display: block;">
            <div class="voice-recorder-container">
                <div class="recording-status" id="recording-status-${postId}">
                    <div class="recording-controls">
                        <button type="button" id="start-recording-${postId}" class="btn btn-voice-record" onclick="startVoiceRecording(${postId})">
                            <i class="fas fa-microphone"></i>
                            بدء التسجيل
                        </button>
                        <button type="button" id="stop-recording-${postId}" class="btn btn-voice-stop" style="display: none;" onclick="stopVoiceRecording(${postId})">
                            <i class="fas fa-stop"></i>
                            إيقاف التسجيل
                        </button>
                        <button type="button" id="cancel-recording-${postId}" class="btn btn-voice-cancel" style="display: none;" onclick="cancelVoiceRecording(${postId})">
                            <i class="fas fa-times"></i>
                            إلغاء
                        </button>
                    </div>
                    <div class="recording-timer" id="recording-timer-${postId}" style="display: none;">
                        <i class="fas fa-circle text-danger recording-pulse"></i>
                        <span id="timer-display-${postId}">00:00</span>
                    </div>
                </div>
                <div class="audio-preview" id="audio-preview-${postId}" style="display: none;">
                    <audio controls id="preview-audio-${postId}"></audio>
                    <div class="preview-controls">
                        <button type="button" class="btn btn-primary" onclick="submitVoiceComment(${postId})">
                            <i class="fas fa-paper-plane"></i>
                            إرسال التعليق الصوتي
                        </button>
                        <button type="button" class="btn btn-secondary" onclick="retryVoiceRecording(${postId})">
                            <i class="fas fa-redo"></i>
                            إعادة التسجيل
                        </button>
                    </div>
                </div>
            </div>
            <div class="voice-actions">
                <button type="button" class="btn btn-outline-secondary btn-sm" onclick="switchToTextComment(${postId})">
                    <i class="fas fa-keyboard"></i>
                    التبديل إلى تعليق نصي
                </button>
            </div>
        </div>
    `;
    
    commentForm.insertAdjacentHTML('beforeend', voiceInterfaceHTML);
}

function switchToTextComment(postId) {
    const commentForm = document.querySelector(`#comment-form-${postId}`);
    if (!commentForm) return;
    
    const textInterface = commentForm.querySelector('.text-comment-interface');
    const voiceInterface = commentForm.querySelector('.voice-comment-interface');
    
    if (textInterface) textInterface.style.display = 'block';
    if (voiceInterface) voiceInterface.style.display = 'none';
    
    // Clean up any ongoing recording
    cancelVoiceRecording(postId);
}

async function startVoiceRecording(postId) {
    try {
        // Initialize recorder if needed
        if (!voiceRecorder.stream) {
            await voiceRecorder.initializeRecorder();
        }
        
        // Update UI
        const startBtn = document.getElementById(`start-recording-${postId}`);
        const stopBtn = document.getElementById(`stop-recording-${postId}`);
        const cancelBtn = document.getElementById(`cancel-recording-${postId}`);
        const timer = document.getElementById(`recording-timer-${postId}`);
        const timerDisplay = document.getElementById(`timer-display-${postId}`);
        
        if (startBtn) startBtn.style.display = 'none';
        if (stopBtn) stopBtn.style.display = 'inline-block';
        if (cancelBtn) cancelBtn.style.display = 'inline-block';
        if (timer) timer.style.display = 'block';
        
        // Start recording
        voiceRecorder.startRecording(postId, (duration) => {
            updateRecordingTimer(postId, duration);
        });
        
        // Override recording complete handler
        voiceRecorder.onRecordingComplete = () => {
            showAudioPreview(postId);
        };
        
    } catch (error) {
        console.error('Recording error:', error);
        showToast(error.message || 'حدث خطأ أثناء بدء التسجيل', 'error');
        resetVoiceInterface(postId);
    }
}

function stopVoiceRecording(postId) {
    voiceRecorder.stopRecording();
}

function cancelVoiceRecording(postId) {
    voiceRecorder.cancelRecording();
    resetVoiceInterface(postId);
    hideAudioPreview(postId);
}

function retryVoiceRecording(postId) {
    hideAudioPreview(postId);
    resetVoiceInterface(postId);
}

function updateRecordingTimer(postId, duration) {
    const timerDisplay = document.getElementById(`timer-display-${postId}`);
    if (timerDisplay) {
        const minutes = Math.floor(duration / 60);
        const seconds = duration % 60;
        timerDisplay.textContent = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
        
        // Limit recording to 1 minute
        if (duration >= 60) {
            stopVoiceRecording(postId);
            showToast('تم إيقاف التسجيل تلقائياً. الحد الأقصى للتسجيل دقيقة واحدة', 'warning');
        }
    }
}

function resetVoiceInterface(postId) {
    const startBtn = document.getElementById(`start-recording-${postId}`);
    const stopBtn = document.getElementById(`stop-recording-${postId}`);
    const cancelBtn = document.getElementById(`cancel-recording-${postId}`);
    const timer = document.getElementById(`recording-timer-${postId}`);
    
    if (startBtn) startBtn.style.display = 'inline-block';
    if (stopBtn) stopBtn.style.display = 'none';
    if (cancelBtn) cancelBtn.style.display = 'none';
    if (timer) timer.style.display = 'none';
}

function showAudioPreview(postId) {
    const audioPreview = document.getElementById(`audio-preview-${postId}`);
    const previewAudio = document.getElementById(`preview-audio-${postId}`);
    
    if (audioPreview && previewAudio) {
        const audioBlob = voiceRecorder.getAudioBlob();
        if (audioBlob) {
            const audioUrl = URL.createObjectURL(audioBlob);
            previewAudio.src = audioUrl;
            audioPreview.style.display = 'block';
            resetVoiceInterface(postId);
        }
    }
}

function hideAudioPreview(postId) {
    const audioPreview = document.getElementById(`audio-preview-${postId}`);
    const previewAudio = document.getElementById(`preview-audio-${postId}`);
    
    if (audioPreview) audioPreview.style.display = 'none';
    if (previewAudio) {
        if (previewAudio.src) {
            URL.revokeObjectURL(previewAudio.src);
        }
        previewAudio.src = '';
    }
}

async function submitVoiceComment(postId) {
    const audioBlob = voiceRecorder.getAudioBlob();
    if (!audioBlob) {
        showToast('لم يتم العثور على تسجيل صوتي', 'error');
        return;
    }
    
    try {
        const formData = new FormData();
        formData.append('post_id', postId);
        formData.append('comment_type', 'voice');
        formData.append('audio_file', audioBlob, `voice_comment_${Date.now()}.webm`);
        formData.append('duration', voiceRecorder.getDuration().toString());
        formData.append('csrf_token', getCSRFToken());
        
        // Show loading state
        const submitBtn = document.querySelector(`#audio-preview-${postId} .btn-primary`);
        if (submitBtn) {
            const originalText = submitBtn.innerHTML;
            submitBtn.innerHTML = '<div class="loading-spinner"></div>';
            submitBtn.disabled = true;
            
            const response = await fetch('/add_comment', {
                method: 'POST',
                body: formData
            });
            
            const data = await response.json();
            
            if (data.status === 'success') {
                // Add new voice comment to the list
                const commentsList = document.querySelector(`#comments-${postId} .comments-list`);
                const newComment = createVoiceCommentElement(data.comment);
                
                const fragment = document.createDocumentFragment();
                fragment.appendChild(newComment);
                commentsList.insertBefore(fragment, commentsList.firstChild);
                
                // Update comment count
                const post = document.querySelector(`[data-post-id="${postId}"]`);
                const commentCount = post.querySelector('.comment-count');
                if (commentCount) {
                    const currentCount = parseInt(commentCount.textContent.match(/\d+/)?.[0] || '0');
                    commentCount.textContent = `${currentCount + 1} تعليق`;
                }
                
                // Reset interface
                hideAudioPreview(postId);
                switchToTextComment(postId);
                voiceRecorder.cleanup();
                
                showToast('تم إرسال التعليق الصوتي بنجاح', 'success');
            } else {
                showToast(data.error || 'حدث خطأ أثناء إرسال التعليق الصوتي', 'error');
            }
            
            // Restore button
            submitBtn.innerHTML = originalText;
            submitBtn.disabled = false;
        }
        
    } catch (error) {
        console.error('Error submitting voice comment:', error);
        showToast('حدث خطأ أثناء إرسال التعليق الصوتي', 'error');
    }
}

function createVoiceCommentElement(comment) {
    const commentDiv = document.createElement('div');
    commentDiv.className = 'comment voice-comment';
    commentDiv.setAttribute('data-comment-id', comment.id);
    
    const avatarImg = comment.author_avatar ? 
        `<img src="${comment.author_avatar}" alt="${comment.author}" class="comment-avatar">` :
        `<div class="comment-avatar default-avatar">${comment.author.charAt(0).toUpperCase()}</div>`;
    
    const duration = comment.duration ? formatDuration(comment.duration) : 'غير محدد';
    
    commentDiv.innerHTML = `
        <div class="comment-content">
            ${avatarImg}
            <div class="comment-body">
                <div class="comment-header">
                    <strong class="comment-author">${comment.author}</strong>
                    <span class="comment-time">${comment.created_at}</span>
                </div>
                <div class="voice-comment-player">
                    <div class="audio-controls">
                        <button class="play-pause-btn" onclick="toggleVoicePlayback(${comment.id})" data-audio-src="${comment.audio_file_url || '/static/' + comment.audio_file_path}">
                            <i class="fas fa-play"></i>
                        </button>
                        <div class="audio-info">
                            <span class="audio-duration">${duration}</span>
                            <div class="audio-waveform">
                                <div class="waveform-bars">
                                    ${generateWaveformBars()}
                                </div>
                            </div>
                        </div>
                    </div>
                    <audio id="voice-audio-${comment.id}" preload="metadata">
                        <source src="${comment.audio_file_url || '/static/' + comment.audio_file_path}" type="audio/webm">
                        <source src="${comment.audio_file_url || '/static/' + comment.audio_file_path}" type="audio/mpeg">
                        متصفحك لا يدعم تشغيل الملفات الصوتية
                    </audio>
                </div>
            </div>
        </div>
    `;
    
    return commentDiv;
}

function toggleVoicePlayback(commentId) {
    const audio = document.getElementById(`voice-audio-${commentId}`);
    const playBtn = document.querySelector(`[onclick="toggleVoicePlayback(${commentId})"] i`);
    
    if (!audio || !playBtn) return;
    
    if (audio.paused) {
        // Pause all other voice comments
        document.querySelectorAll('.voice-comment audio').forEach(otherAudio => {
            if (otherAudio !== audio && !otherAudio.paused) {
                otherAudio.pause();
                const otherBtn = otherAudio.parentElement.querySelector('.play-pause-btn i');
                if (otherBtn) {
                    otherBtn.className = 'fas fa-play';
                }
            }
        });
        
        audio.play();
        playBtn.className = 'fas fa-pause';
    } else {
        audio.pause();
        playBtn.className = 'fas fa-play';
    }
    
    // Reset icon when audio ends
    audio.onended = () => {
        playBtn.className = 'fas fa-play';
    };
}

function formatDuration(seconds) {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
}

function generateWaveformBars() {
    let bars = '';
    for (let i = 0; i < 20; i++) {
        const height = Math.random() * 100 + 20;
        bars += `<div class="waveform-bar" style="height: ${height}%"></div>`;
    }
    return bars;
}

// Initialize voice recorder when page loads
document.addEventListener('DOMContentLoaded', function() {
    // Add voice comment button to existing comment forms
    addVoiceCommentButtons();
});

function addVoiceCommentButtons() {
    const commentForms = document.querySelectorAll('[id^="comment-form-"]');
    commentForms.forEach(form => {
        const postId = form.id.replace('comment-form-', '');
        
        // Wrap existing content in text interface
        const existingContent = form.innerHTML;
        form.innerHTML = `
            <div class="text-comment-interface">
                ${existingContent}
                <div class="comment-type-switch">
                    <button type="button" class="btn btn-outline-primary btn-sm" onclick="showVoiceCommentInterface(${postId})">
                        <i class="fas fa-microphone"></i>
                        تعليق صوتي
                    </button>
                </div>
            </div>
        `;
    });
}
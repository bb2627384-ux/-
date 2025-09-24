from flask import Blueprint, render_template, request, redirect, url_for, flash, jsonify, send_from_directory, current_app, session
from flask_login import login_required, current_user
from flask_socketio import emit, join_room, leave_room
from werkzeug.utils import secure_filename
from sqlalchemy import func
from app import db, socketio
from models import User, Post, Story, Comment, Like, Message, Notification, PollOption, PollVote, StoryView
from datetime import datetime, timedelta
import os
import time
import uuid
import secrets

main = Blueprint('main', __name__)

def allowed_file(filename, allowed_extensions):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in allowed_extensions

@main.before_request
def generate_csrf_token():
    """Generate CSRF token for each request if not present"""
    if 'csrf_token' not in session:
        session['csrf_token'] = secrets.token_urlsafe(32)

@main.context_processor
def inject_csrf_token():
    """Make CSRF token available in all templates"""
    return dict(csrf_token=lambda: session.get('csrf_token', ''))

@main.route('/')
@login_required
def index():
    posts = Post.query.order_by(Post.created_at.desc()).limit(20).all()
    stories = Story.query.filter(
        Story.created_at >= datetime.utcnow() - timedelta(hours=24)
    ).order_by(Story.created_at.desc()).limit(20).all()
    suggested_users = User.query.filter(
        User.id != current_user.id,
        ~User.id.in_([f.id for f in current_user.following.all()])
    ).order_by(func.random()).limit(5).all()
    
    return render_template('index.html', 
                         posts=posts, 
                         stories=stories, 
                         suggested_users=suggested_users,
                         Comment=Comment)

@main.route('/profile/<username>')
@login_required
def user_profile(username):
    user = User.query.filter_by(username=username).first_or_404()
    posts = Post.query.filter_by(user_id=user.id, is_active=True).order_by(Post.created_at.desc()).all()
    yesterday = datetime.utcnow() - timedelta(days=1)
    stories = Story.query.filter(
        Story.user_id == user.id,
        Story.created_at > yesterday,
        Story.is_active == True
    ).order_by(Story.created_at.desc()).all()
    is_following = current_user.is_following(user) if user.id != current_user.id else False
    
    return render_template('profile.html', 
                         user=user, 
                         posts=posts, 
                         stories=stories,
                         is_following=is_following,
                         is_own_profile=(user.id == current_user.id),
                         Comment=Comment)

# ✅ صفحة تعديل الملف الشخصي
@main.route('/edit_profile', methods=['GET', 'POST'])
@login_required
def edit_profile():
    if request.method == 'POST':
        full_name = request.form.get('full_name', '').strip()
        bio = request.form.get('bio', '').strip()
        location = request.form.get('location', '').strip()
        website = request.form.get('website', '').strip()

        current_user.full_name = full_name or current_user.full_name
        current_user.bio = bio
        current_user.location = location
        current_user.website = website

        # صورة البروفايل
        if 'avatar' in request.files:
            avatar_file = request.files['avatar']
            if avatar_file and avatar_file.filename != '' and allowed_file(avatar_file.filename, {'png','jpg','jpeg','gif','webp'}):
                avatar_name = secure_filename(f"{uuid.uuid4().hex}_{avatar_file.filename}")
                avatar_path = os.path.join(current_app.config['UPLOAD_FOLDER'], 'avatars', avatar_name)
                os.makedirs(os.path.dirname(avatar_path), exist_ok=True)
                avatar_file.save(avatar_path)
                current_user.avatar = avatar_name
            elif avatar_file and avatar_file.filename != '':
                flash('نوع ملف الصورة الشخصية غير مدعوم', 'error')
                return redirect(url_for('main.edit_profile'))

        # صورة الغلاف
        if 'cover' in request.files:
            cover_file = request.files['cover']
            if cover_file and cover_file.filename != '' and allowed_file(cover_file.filename, {'png','jpg','jpeg','gif','webp'}):
                cover_name = secure_filename(f"{uuid.uuid4().hex}_{cover_file.filename}")
                cover_path = os.path.join(current_app.config['UPLOAD_FOLDER'], 'covers', cover_name)
                os.makedirs(os.path.dirname(cover_path), exist_ok=True)
                cover_file.save(cover_path)
                current_user.cover_image = cover_name
            elif cover_file and cover_file.filename != '':
                flash('نوع ملف الغلاف غير مدعوم', 'error')
                return redirect(url_for('main.edit_profile'))

        try:
            db.session.commit()
            flash('تم تحديث الملف الشخصي بنجاح', 'success')
        except Exception as e:
            db.session.rollback()
            current_app.logger.exception('خطأ أثناء تحديث الملف الشخصي:')
            flash('حدث خطأ أثناء حفظ التغييرات', 'error')

        return redirect(url_for('main.user_profile', username=current_user.username))

    return render_template('edit_profile.html', user=current_user)

@main.route('/follow/<int:user_id>', methods=['POST'])
@login_required
def follow_user(user_id):
    # CSRF protection
    if not validate_csrf_token():
        return jsonify({'error': 'طلب غير صالح'}), 403
    
    # Rate limiting
    if not check_rate_limit(current_user.id, 'follow'):
        return jsonify({'error': 'كثرة طلبات المتابعة. يرجى المحاولة بعد قليل'}), 429
    
    user = User.query.get_or_404(user_id)
    if user.id == current_user.id:
        return jsonify({'error': 'لا يمكنك متابعة نفسك'}), 400
    if current_user.is_following(user):
        current_user.unfollow(user)
        action = 'unfollow'
    else:
        current_user.follow(user)
        action = 'follow'
        notification = Notification(
            user_id=user.id,
            from_user_id=current_user.id,
            title='متابع جديد',
            message=f'{current_user.full_name} بدأ بمتابعتك',
            notification_type='follow'
        )
        db.session.add(notification)
    try:
        db.session.commit()
        return jsonify({'status': 'success', 'action': action})
    except:
        db.session.rollback()
        return jsonify({'error': 'حدث خطأ'}), 500

@main.route('/share_post/<int:post_id>', methods=['POST'])
@login_required
def share_post(post_id):
    # CSRF protection
    if not validate_csrf_token():
        return jsonify({'error': 'طلب غير صالح'}), 403
    
    # Rate limiting
    if not check_rate_limit(current_user.id, 'share'):
        return jsonify({'error': 'كثرة طلبات المشاركة. يرجى المحاولة بعد قليل'}), 429
    
    original_post = Post.query.get_or_404(post_id)
    existing_share = Post.query.filter_by(
        user_id=current_user.id,
        original_post_id=post_id
    ).first()
    if existing_share:
        return jsonify({'error': 'لقد قمت بمشاركة هذا المنشور مسبقاً'}), 400
    share_content = request.form.get('content', '').strip()
    shared_post = Post(
        content=share_content,
        user_id=current_user.id,
        original_post_id=post_id,
        post_type='share'
    )
    try:
        db.session.add(shared_post)
        if original_post.user_id != current_user.id:
            notification = Notification(
                user_id=original_post.user_id,
                from_user_id=current_user.id,
                title='مشاركة منشور',
                message=f'{current_user.full_name} قام بمشاركة منشورك',
                notification_type='share',
                post_id=post_id
            )
            db.session.add(notification)
            socketio.emit('new_notification', {
                'user_id': original_post.user_id,
                'message': f'{current_user.full_name} قام بمشاركة منشورك',
                'timestamp': datetime.utcnow().isoformat()
            }, room=f'user_{original_post.user_id}')
        db.session.commit()
        return jsonify({'status': 'success', 'message': 'تمت مشاركة المنشور بنجاح'})
    except:
        db.session.rollback()
        return jsonify({'error': 'حدث خطأ أثناء مشاركة المنشور'}), 500

@main.route('/create_post', methods=['POST'])
@login_required
def create_post():
    # CSRF protection
    if not validate_csrf_token():
        flash('طلب غير صالح', 'error')
        return redirect(url_for('main.index'))
    
    # Rate limiting
    if not check_rate_limit(current_user.id, 'create_post'):
        flash('كثرة إنشاء المنشورات. يرجى المحاولة بعد قليل', 'error')
        return redirect(url_for('main.index'))
    
    content = request.form.get('content', '').strip()
    post_type = request.form.get('post_type', 'text')
    location_name = request.form.get('location_name')
    if not content and post_type == 'text':
        flash('يرجى إدخال محتوى المنشور', 'error')
        return redirect(url_for('main.index'))
    post = Post(
        user_id=current_user.id,
        content=content,
        post_type=post_type,
        location_name=location_name
    )
    if post_type == 'image' and 'image' in request.files:
        file = request.files['image']
        if file and allowed_file(file.filename, ['png','jpg','jpeg','gif','webp']):
            filename = secure_filename(f"{uuid.uuid4().hex}_{file.filename}")
            filepath = os.path.join(current_app.config['UPLOAD_FOLDER'], 'posts', filename)
            os.makedirs(os.path.dirname(filepath), exist_ok=True)
            file.save(filepath)
            post.image_url = filename
    elif post_type == 'video' and 'video' in request.files:
        file = request.files['video']
        if file and allowed_file(file.filename, ['mp4','webm','ogg']):
            filename = secure_filename(f"{uuid.uuid4().hex}_{file.filename}")
            filepath = os.path.join(current_app.config['UPLOAD_FOLDER'], 'posts', filename)
            os.makedirs(os.path.dirname(filepath), exist_ok=True)
            file.save(filepath)
            post.video_url = filename
    elif post_type == 'poll':
        poll_options = request.form.getlist('poll_options[]')
        if len(poll_options) < 2:
            flash('يجب إضافة خيارين على الأقل للاستطلاع', 'error')
            return redirect(url_for('main.index'))
    try:
        db.session.add(post)
        db.session.commit()
        if post_type == 'poll':
            for option_text in poll_options:
                if option_text.strip():
                    option = PollOption(post_id=post.id, text=option_text.strip())
                    db.session.add(option)
            db.session.commit()
        flash('تم نشر المنشور بنجاح', 'success')
    except:
        db.session.rollback()
        flash('حدث خطأ أثناء نشر المنشور', 'error')
    return redirect(url_for('main.index'))

@main.route('/create_story', methods=['POST'])
@login_required
def create_story():
    # CSRF protection
    if not validate_csrf_token():
        flash('طلب غير صالح', 'error')
        return redirect(url_for('main.index'))
    
    # Rate limiting
    if not check_rate_limit(current_user.id, 'create_story'):
        flash('كثرة إنشاء القصص. يرجى المحاولة بعد قليل', 'error')
        return redirect(url_for('main.index'))
    
    try:
        content = request.form.get('content', '').strip()
        filter_name = request.form.get('filter_name', '')
        
        # Check if file is provided
        if 'story_media' not in request.files:
            flash('يرجى اختيار صورة أو فيديو للقصة', 'error')
            return redirect(url_for('main.index'))
            
        file = request.files['story_media']
        if not file or file.filename == '':
            flash('يرجى اختيار ملف صحيح', 'error')
            return redirect(url_for('main.index'))
        
        # Check file size (max 50MB)
        file.seek(0, 2)  # Seek to end of file
        file_size = file.tell()
        file.seek(0)  # Reset file pointer
        
        max_size = 50 * 1024 * 1024  # 50MB
        if file_size > max_size:
            flash('حجم الملف كبير جداً. الحد الأقصى 50 ميجابايت', 'error')
            return redirect(url_for('main.index'))
        
        if file_size == 0:
            flash('الملف فارغ. يرجى اختيار ملف صحيح', 'error')
            return redirect(url_for('main.index'))
        
        # Create story object
        story = Story(
            user_id=current_user.id,
            content=content,
            filter_name=filter_name
        )
        
        # Process file based on type
        if allowed_file(file.filename, ['png','jpg','jpeg','gif','webp']):
            filename = secure_filename(f"{uuid.uuid4().hex}_{file.filename}")
            filepath = os.path.join(current_app.config['UPLOAD_FOLDER'], 'stories', filename)
            
            # Ensure directory exists
            os.makedirs(os.path.dirname(filepath), exist_ok=True)
            
            # Save file
            file.save(filepath)
            story.image_url = filename
            story.media_type = 'image'  # ✅ Set media type for images
            
        elif allowed_file(file.filename, ['mp4','webm','ogg']):
            filename = secure_filename(f"{uuid.uuid4().hex}_{file.filename}")
            filepath = os.path.join(current_app.config['UPLOAD_FOLDER'], 'stories', filename)
            
            # Ensure directory exists
            os.makedirs(os.path.dirname(filepath), exist_ok=True)
            
            # Save file
            file.save(filepath)
            story.video_url = filename
            story.media_type = 'video'  # ✅ Set media type for videos
            
        else:
            flash(f'نوع الملف غير مدعوم. الأنواع المدعومة: PNG, JPG, JPEG, GIF, WEBP, MP4, WEBM, OGG', 'error')
            return redirect(url_for('main.index'))
        
        # Save to database
        db.session.add(story)
        db.session.commit()
        flash('تم إضافة القصة بنجاح! ستظهر في أعلى الصفحة', 'success')
        
    except PermissionError:
        db.session.rollback()
        flash('خطأ في صلاحيات حفظ الملف. يرجى المحاولة مرة أخرى', 'error')
    except OSError as e:
        db.session.rollback()
        flash('خطأ في حفظ الملف. تأكد من وجود مساحة كافية', 'error')
        current_app.logger.error(f'OSError in create_story: {e}')
    except Exception as e:
        db.session.rollback()
        flash('حدث خطأ غير متوقع أثناء إضافة القصة. يرجى المحاولة مرة أخرى', 'error')
        current_app.logger.error(f'Error in create_story: {e}')
    
    return redirect(url_for('main.index'))

@main.route('/story/<int:story_id>')
@login_required
def view_story(story_id):
    story = Story.query.get_or_404(story_id)
    if story.is_expired():
        flash('هذه القصة منتهية الصلاحية', 'error')
        return redirect(url_for('main.index'))
    if not story.is_viewed_by(current_user):
        view = StoryView(user_id=current_user.id, story_id=story.id)
        db.session.add(view)
        db.session.commit()
    user_stories = Story.query.filter(
        Story.user_id == story.user_id,
        Story.created_at > datetime.utcnow() - timedelta(days=1),
        Story.is_active == True
    ).order_by(Story.created_at.asc()).all()
    return render_template('story_viewer.html', story=story, user_stories=user_stories)

# Improved rate limiting with threading support
import threading
from collections import defaultdict, deque
import time

# Thread-safe rate limiter
rate_limit_lock = threading.Lock()
user_action_limits = defaultdict(lambda: deque())
ACTION_LIMIT_PER_MINUTE = 30
MAX_RATE_LIMIT_KEYS = 10000  # Prevent memory growth

def validate_csrf_token():
    """Validate CSRF token from request headers or form data"""
    token = request.headers.get('X-CSRFToken') or request.form.get('csrf_token')
    expected_token = session.get('csrf_token')
    
    if not token or not expected_token or not secrets.compare_digest(token, expected_token):
        return False
    return True

def check_rate_limit(user_id, action_type):
    """Thread-safe rate limiting with memory bounds"""
    current_time = time.time()
    key = f"{user_id}_{action_type}"
    
    with rate_limit_lock:
        # Prevent memory growth
        if len(user_action_limits) > MAX_RATE_LIMIT_KEYS:
            # Remove oldest entries
            for _ in range(100):
                if user_action_limits:
                    oldest_key = next(iter(user_action_limits))
                    del user_action_limits[oldest_key]
        
        # Get user's action history
        actions = user_action_limits[key]
        
        # Remove actions older than 1 minute
        cutoff_time = current_time - 60
        while actions and actions[0] < cutoff_time:
            actions.popleft()
        
        # Check if limit exceeded
        if len(actions) >= ACTION_LIMIT_PER_MINUTE:
            return False
        
        # Add current action
        actions.append(current_time)
        return True

@main.route('/like_post/<int:post_id>', methods=['POST'])
@login_required
def like_post(post_id):
    # CSRF protection
    if not validate_csrf_token():
        return jsonify({'error': 'طلب غير صالح'}), 403
    
    # Rate limiting
    if not check_rate_limit(current_user.id, 'like'):
        return jsonify({'error': 'كثرة الطلبات. يرجى المحاولة بعد قليل'}), 429
    
    try:
        # Use single query with join for better performance
        post = Post.query.options(db.joinedload(Post.author)).get_or_404(post_id)
        existing_like = Like.query.filter_by(
            user_id=current_user.id, 
            post_id=post_id
        ).first()
        
        if existing_like:
            db.session.delete(existing_like)
            action = 'unliked'
        else:
            like = Like(user_id=current_user.id, post_id=post_id)
            db.session.add(like)
            action = 'liked'
            
            # Create notification only if not self-like and limit notification spam
            if (post.user_id != current_user.id and 
                check_rate_limit(current_user.id, f'notify_{post.user_id}')):
                notification = Notification(
                    user_id=post.user_id,
                    from_user_id=current_user.id,
                    post_id=post.id,
                    title='إعجاب جديد',
                    message=f'{current_user.full_name} أعجب بمنشورك',
                    notification_type='like'
                )
                db.session.add(notification)
                
                # Send real-time notification via Socket.IO
                try:
                    socketio.emit('new_notification', {
                        'user_id': post.user_id,
                        'message': f'{current_user.full_name} أعجب بمنشورك',
                        'timestamp': datetime.utcnow().isoformat(),
                        'type': 'like'
                    }, room=f'user_{post.user_id}')
                except Exception as e:
                    current_app.logger.warning(f'Failed to send socket notification: {e}')
        
        db.session.commit()
        
        # Get fresh like count efficiently
        like_count = Like.query.filter_by(post_id=post_id).count()
        
        return jsonify({
            'status': 'success', 
            'action': action, 
            'like_count': like_count
        })
        
    except Exception as e:
        db.session.rollback()
        current_app.logger.error(f'Error in like_post: {e}')
        return jsonify({'error': 'حدث خطأ في الخادم'}), 500

@main.route('/add_comment', methods=['POST'])
@login_required  
def add_comment():
    # CSRF protection
    if not validate_csrf_token():
        return jsonify({'error': 'طلب غير صالح'}), 403
    
    # Rate limiting for comments
    if not check_rate_limit(current_user.id, 'comment'):
        return jsonify({'error': 'كثرة التعليقات. يرجى المحاولة بعد قليل'}), 429
    
    post_id = request.form.get('post_id')
    content = request.form.get('content', '').strip()
    comment_type = request.form.get('comment_type', 'text')
    
    # Handle voice comments
    audio_file_path = None
    duration = None
    
    if comment_type == 'voice':
        # Check if audio file is present
        if 'audio_file' not in request.files:
            return jsonify({'error': 'لم يتم العثور على ملف صوتي'}), 400
        
        audio_file = request.files['audio_file']
        if audio_file.filename == '':
            return jsonify({'error': 'لم يتم اختيار ملف صوتي'}), 400
        
        # Enhanced file validation
        allowed_extensions = {'.mp3', '.wav', '.ogg', '.m4a', '.webm'}
        allowed_mimetypes = {'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4', 'audio/webm'}
        
        # Check file extension
        file_ext = os.path.splitext(audio_file.filename.lower())[1]
        if file_ext not in allowed_extensions:
            return jsonify({'error': 'نوع الملف الصوتي غير مدعوم'}), 400
        
        # Check MIME type
        if audio_file.mimetype not in allowed_mimetypes:
            return jsonify({'error': 'نوع المحتوى الصوتي غير مدعوم'}), 400
        
        # Check file size (max 5MB for voice comments)
        audio_file.seek(0, 2)  # Seek to end
        file_size = audio_file.tell()
        audio_file.seek(0)  # Reset to beginning
        
        if file_size > 5 * 1024 * 1024:  # 5MB limit
            return jsonify({'error': 'حجم الملف الصوتي كبير جداً. الحد الأقصى 5 ميجابايت'}), 400
        
        # Generate unique filename
        filename = secure_filename(f"{current_user.id}_{int(time.time())}_{audio_file.filename}")
        
        # Prepare file paths
        upload_path = os.path.join(current_app.root_path, 'static', 'audio', 'comments')
        os.makedirs(upload_path, exist_ok=True)
        
        file_path = os.path.join(upload_path, filename)
        audio_file_path = f'audio/comments/{filename}'
        
        # Validate and limit duration BEFORE saving file (max 60 seconds)
        duration = request.form.get('duration')
        if not duration:
            return jsonify({'error': 'مدة التسجيل مطلوبة'}), 400
        
        try:
            duration = int(float(duration))
            if duration > 60:  # 1 minute max
                return jsonify({'error': 'مدة التسجيل طويلة جداً. الحد الأقصى دقيقة واحدة'}), 400
            if duration < 1:  # Minimum 1 second
                return jsonify({'error': 'مدة التسجيل قصيرة جداً'}), 400
        except ValueError:
            return jsonify({'error': 'مدة التسجيل غير صالحة'}), 400
        
        # Now save audio file after all validations pass
        try:
            audio_file.save(file_path)
        except Exception as save_error:
            current_app.logger.error(f'Failed to save audio file: {save_error}')
            return jsonify({'error': 'فشل في حفظ الملف الصوتي'}), 500
    else:
        # Text comment validation
        if not content:
            return jsonify({'error': 'يرجى إدخال تعليق'}), 400
        
        if len(content) > 500:  # Limit comment length
            return jsonify({'error': 'التعليق طويل جداً. الحد الأقصى 500 حرف'}), 400
    
    try:
        # Use joinedload for better performance
        post = Post.query.options(db.joinedload(Post.author)).get_or_404(post_id)
        
        # Create comment with optimized query
        comment = Comment(
            user_id=current_user.id, 
            post_id=post_id, 
            content=content if comment_type == 'text' else None,
            comment_type=comment_type,
            audio_file_path=audio_file_path,
            duration=duration
        )
        db.session.add(comment)
        
        # Create notification with rate limiting
        if (post.user_id != current_user.id and 
            check_rate_limit(current_user.id, f'notify_{post.user_id}')):
            notification = Notification(
                user_id=post.user_id,
                from_user_id=current_user.id,
                post_id=post.id,
                title='تعليق جديد',
                message=f'{current_user.full_name} {"أرسل تعليقاً صوتياً على منشورك" if comment_type == "voice" else f"علق على منشورك: {content[:50]}..."}',
                notification_type='comment'
            )
            db.session.add(notification)
            
            # Send real-time notification
            try:
                socketio.emit('new_notification', {
                    'user_id': post.user_id,
                    'message': f'{current_user.full_name} {"أرسل تعليقاً صوتياً على منشورك" if comment_type == "voice" else "علق على منشورك"}',
                    'timestamp': datetime.utcnow().isoformat(),
                    'type': 'comment'
                }, room=f'user_{post.user_id}')
            except Exception as e:
                current_app.logger.warning(f'Failed to send socket notification: {e}')
        
        try:
            db.session.commit()
        except Exception as db_error:
            # Cleanup uploaded file if database commit fails
            if comment_type == 'voice' and os.path.exists(file_path):
                try:
                    os.remove(file_path)
                    current_app.logger.info(f'Cleaned up orphaned audio file after DB error: {file_path}')
                except Exception as cleanup_error:
                    current_app.logger.warning(f'Failed to cleanup audio file after DB error: {cleanup_error}')
            raise db_error
        
        # Return optimized response with user data and proper URLs
        response_data = {
            'status': 'success',
            'comment': {
                'id': comment.id,
                'content': comment.content,
                'comment_type': comment.comment_type,
                'author': current_user.full_name,
                'author_avatar': current_user.avatar,
                'created_at': comment.created_at.strftime('%Y-%m-%d %H:%M')
            }
        }
        
        # Add voice-specific fields with proper URLs
        if comment.comment_type == 'voice' and comment.audio_file_path:
            from flask import url_for
            response_data['comment']['audio_file_url'] = url_for('static', filename=comment.audio_file_path, _external=True)
            response_data['comment']['duration'] = comment.duration
        
        return jsonify(response_data)
        
    except Exception as e:
        db.session.rollback()
        current_app.logger.error(f'Error in add_comment: {e}')
        return jsonify({'error': 'حدث خطأ في الخادم'}), 500

@main.route('/delete_comment/<int:comment_id>', methods=['POST'])
@login_required
def delete_comment(comment_id):
    # CSRF protection
    if not validate_csrf_token():
        return jsonify({'error': 'طلب غير صالح'}), 403
    
    # Rate limiting
    if not check_rate_limit(current_user.id, 'delete'):
        return jsonify({'error': 'كثرة طلبات الحذف. يرجى المحاولة بعد قليل'}), 429
    
    try:
        comment = Comment.query.get_or_404(comment_id)
        
        # Check if user owns the comment or the post
        post = Post.query.get(comment.post_id)
        if comment.user_id != current_user.id and post.user_id != current_user.id:
            return jsonify({'error': 'غير مسموح لك بحذف هذا التعليق'}), 403
        
        # Clean up audio file if it's a voice comment
        if comment.comment_type == 'voice' and comment.audio_file_path:
            try:
                audio_file_full_path = os.path.join(current_app.root_path, 'static', comment.audio_file_path)
                if os.path.exists(audio_file_full_path):
                    os.remove(audio_file_full_path)
                    current_app.logger.info(f'Deleted audio file: {audio_file_full_path}')
            except Exception as e:
                current_app.logger.warning(f'Failed to delete audio file: {e}')
        
        # Delete the comment
        db.session.delete(comment)
        db.session.commit()
        
        return jsonify({'status': 'success', 'message': 'تم حذف التعليق بنجاح'})
        
    except Exception as e:
        db.session.rollback()
        current_app.logger.error(f'Error in delete_comment: {e}')
        return jsonify({'error': 'حدث خطأ في الخادم'}), 500

@main.route('/delete_post/<int:post_id>', methods=['DELETE'])
@login_required
def delete_post(post_id):
    # CSRF protection
    if not validate_csrf_token():
        return jsonify({'error': 'طلب غير صالح'}), 403
    
    # Rate limiting
    if not check_rate_limit(current_user.id, 'delete'):
        return jsonify({'error': 'كثرة طلبات الحذف. يرجى المحاولة بعد قليل'}), 429
    
    try:
        post = Post.query.get_or_404(post_id)
        
        # Check if user owns the post
        if post.user_id != current_user.id:
            return jsonify({'error': 'غير مسموح لك بحذف هذا المنشور'}), 403
        
        # Clean up associated files
        cleanup_errors = []
        
        # Delete post image if exists
        if post.image_url:
            try:
                image_file_path = os.path.join(current_app.config['UPLOAD_FOLDER'], 'posts', post.image_url)
                if os.path.exists(image_file_path):
                    os.remove(image_file_path)
                    current_app.logger.info(f'Deleted post image: {image_file_path}')
            except Exception as e:
                cleanup_errors.append(f'Failed to delete post image: {e}')
        
        # Delete post video if exists
        if post.video_url:
            try:
                video_file_path = os.path.join(current_app.config['UPLOAD_FOLDER'], 'posts', post.video_url)
                if os.path.exists(video_file_path):
                    os.remove(video_file_path)
                    current_app.logger.info(f'Deleted post video: {video_file_path}')
            except Exception as e:
                cleanup_errors.append(f'Failed to delete post video: {e}')
        
        # Delete associated voice comments audio files (if voice comments feature is enabled)
        try:
            voice_comments = Comment.query.filter_by(post_id=post_id).all()
            for comment in voice_comments:
                # Check if comment has audio_file_path attribute and it's a voice comment
                if (hasattr(comment, 'comment_type') and comment.comment_type == 'voice' and 
                    hasattr(comment, 'audio_file_path') and comment.audio_file_path):
                    try:
                        audio_file_path = os.path.join(current_app.root_path, 'static', comment.audio_file_path)
                        if os.path.exists(audio_file_path):
                            os.remove(audio_file_path)
                            current_app.logger.info(f'Deleted voice comment audio: {audio_file_path}')
                    except Exception as e:
                        cleanup_errors.append(f'Failed to delete voice comment audio: {e}')
        except Exception as e:
            cleanup_errors.append(f'Failed to query voice comments: {e}')
        
        # Log cleanup errors if any
        if cleanup_errors:
            for error in cleanup_errors:
                current_app.logger.warning(error)
        
        # Delete the post (cascade will delete comments, likes, etc.)
        db.session.delete(post)
        db.session.commit()
        
        return jsonify({'status': 'success', 'message': 'تم حذف المنشور بنجاح'})
        
    except Exception as e:
        db.session.rollback()
        current_app.logger.error(f'Error in delete_post: {e}')
        return jsonify({'error': 'حدث خطأ في الخادم'}), 500

@main.route('/delete_message/<int:message_id>', methods=['DELETE'])
@login_required
def delete_message(message_id):
    # CSRF protection
    if not validate_csrf_token():
        return jsonify({'error': 'طلب غير صالح'}), 403
    
    # Rate limiting
    if not check_rate_limit(current_user.id, 'delete'):
        return jsonify({'error': 'كثرة طلبات الحذف. يرجى المحاولة بعد قليل'}), 429
    
    try:
        message = Message.query.get_or_404(message_id)
        
        # Check if user is sender or recipient (both can delete messages)
        if message.sender_id != current_user.id and message.recipient_id != current_user.id:
            return jsonify({'error': 'غير مسموح لك بحذف هذه الرسالة'}), 403
        
        # Delete the message
        db.session.delete(message)
        db.session.commit()
        
        return jsonify({'status': 'success', 'message': 'تم حذف الرسالة بنجاح'})
        
    except Exception as e:
        db.session.rollback()
        current_app.logger.error(f'Error in delete_message: {e}')
        return jsonify({'error': 'حدث خطأ في الخادم'}), 500

@main.route('/vote_poll/<int:option_id>', methods=['POST'])
@login_required
def vote_poll(option_id):
    """Optimized poll voting with rate limiting and real-time updates"""
    # CSRF protection
    if not validate_csrf_token():
        return jsonify({'error': 'طلب غير صالح'}), 403
    
    # Rate limiting for poll votes
    if not check_rate_limit(current_user.id, 'poll_vote'):
        return jsonify({'error': 'كثرة التصويت. يرجى المحاولة بعد قليل'}), 429
    
    try:
        # Get poll option with optimized joins
        poll_option = PollOption.query.options(
            db.joinedload(PollOption.post).joinedload(Post.author)
        ).get_or_404(option_id)
        
        post = poll_option.post
        
        # Check if user already voted on this poll
        existing_vote = PollVote.query.filter_by(
            user_id=current_user.id,
            poll_option_id=option_id
        ).first()
        
        if existing_vote:
            return jsonify({'error': 'لقد قمت بالتصويت في هذا الاستطلاع مسبقاً'}), 400
        
        # Check if user voted on any option of this poll
        user_voted_on_poll = PollVote.query.join(PollOption).filter(
            PollVote.user_id == current_user.id,
            PollOption.post_id == post.id
        ).first()
        
        if user_voted_on_poll:
            return jsonify({'error': 'لقد قمت بالتصويت في هذا الاستطلاع مسبقاً'}), 400
        
        # Create vote
        vote = PollVote(
            user_id=current_user.id,
            poll_option_id=option_id
        )
        db.session.add(vote)
        
        # Create notification for post author
        if (post.user_id != current_user.id and 
            check_rate_limit(current_user.id, f'notify_{post.user_id}')):
            notification = Notification(
                user_id=post.user_id,
                from_user_id=current_user.id,
                post_id=post.id,
                title='صوت جديد في الاستطلاع',
                message=f'{current_user.full_name} صوت في استطلاعك',
                notification_type='poll_vote'
            )
            db.session.add(notification)
            
            # Send real-time notification
            try:
                socketio.emit('new_notification', {
                    'user_id': post.user_id,
                    'message': f'{current_user.full_name} صوت في استطلاعك',
                    'timestamp': datetime.utcnow().isoformat(),
                    'type': 'poll_vote'
                }, room=f'user_{post.user_id}')
            except Exception as e:
                current_app.logger.warning(f'Failed to send socket notification: {e}')
        
        db.session.commit()
        
        # Get updated poll results for all options
        poll_results = []
        all_options = PollOption.query.filter_by(post_id=post.id).all()
        
        for option in all_options:
            vote_count = PollVote.query.filter_by(poll_option_id=option.id).count()
            user_voted = option.id == option_id  # The option user just voted for
            
            poll_results.append({
                'id': option.id,
                'text': option.text,
                'vote_count': vote_count,
                'user_voted': user_voted
            })
        
        return jsonify({
            'status': 'success',
            'message': 'تم تسجيل صوتك بنجاح',
            'poll_results': poll_results
        })
        
    except Exception as e:
        db.session.rollback()
        current_app.logger.error(f'Error in vote_poll: {e}')
        return jsonify({'error': 'حدث خطأ في الخادم'}), 500

@main.route('/uploads/<path:filename>')
def uploaded_file(filename):
    """Serve uploaded files (images, videos, etc.)"""
    return send_from_directory(current_app.config['UPLOAD_FOLDER'], filename)

@main.route('/messages')
@login_required
def messages():
    conversations = db.session.query(User).join(
        Message, (Message.sender_id == User.id) | (Message.recipient_id == User.id)
    ).filter(
        (Message.sender_id == current_user.id) | (Message.recipient_id == current_user.id),
        User.id != current_user.id
    ).distinct().all()
    return render_template('messages.html', conversations=conversations)

@main.route('/chat/<int:user_id>')
@login_required
def chat(user_id):
    user = User.query.get_or_404(user_id)
    messages = Message.query.filter(
        ((Message.sender_id == current_user.id) & (Message.recipient_id == user_id)) |
        ((Message.sender_id == user_id) & (Message.recipient_id == current_user.id))
    ).order_by(Message.created_at.asc()).all()
    unread_messages = Message.query.filter(
        Message.sender_id == user_id,
        Message.recipient_id == current_user.id,
        Message.is_read == False
    ).all()
    for msg in unread_messages:
        msg.is_read = True
    db.session.commit()
    return render_template('chat.html', user=user, messages=messages)

@main.route('/search')
@login_required
def search():
    query = request.args.get('q', '').strip()
    search_type = request.args.get('type', 'all')
    
    if not query:
        return jsonify({'users': [], 'posts': []})
    
    results = {'users': [], 'posts': []}
    
    if search_type in ['all', 'users']:
        # Search users by full name and username
        users = User.query.filter(
            or_(
                User.full_name.ilike(f'%{query}%'),
                User.username.ilike(f'%{query}%')
            )
        ).filter(User.id != current_user.id).limit(10).all()
        
        results['users'] = [
            {
                'id': user.id,
                'full_name': user.full_name,
                'username': user.username,
                'avatar': user.avatar,
                'is_following': Follow.query.filter_by(
                    follower_id=current_user.id, 
                    followed_id=user.id
                ).first() is not None
            } for user in users
        ]
    
    if search_type in ['all', 'posts']:
        # Search posts by content
        posts = Post.query.filter(
            Post.content.ilike(f'%{query}%'),
            Post.is_active == True
        ).order_by(Post.created_at.desc()).limit(10).all()
        
        results['posts'] = [
            {
                'id': post.id,
                'content': post.content[:150] + '...' if len(post.content) > 150 else post.content,
                'author': {
                    'full_name': post.author.full_name,
                    'username': post.author.username,
                    'avatar': post.author.avatar
                },
                'created_at': post.created_at.strftime('%Y-%m-%d %H:%M'),
                'post_type': post.post_type,
                'image_url': post.image_url,
                'video_url': post.video_url
            } for post in posts
        ]
    
    return jsonify(results)

@main.route('/search/page')
@login_required
def search_page():
    query = request.args.get('q', '').strip()
    search_type = request.args.get('type', 'all')
    
    users = []
    posts = []
    
    if query:
        if search_type in ['all', 'users']:
            users = User.query.filter(
                or_(
                    User.full_name.ilike(f'%{query}%'),
                    User.username.ilike(f'%{query}%')
                )
            ).filter(User.id != current_user.id).limit(20).all()
        
        if search_type in ['all', 'posts']:
            posts = Post.query.filter(
                Post.content.ilike(f'%{query}%'),
                Post.is_active == True
            ).order_by(Post.created_at.desc()).limit(20).all()
    
    return render_template('search_results.html', 
                         query=query, 
                         search_type=search_type,
                         users=users, 
                         posts=posts)

# Socket.IO Event Handlers for Real-time Messaging
connected_users = {}  # Store connected users and their rooms

@socketio.on('connect')
def handle_connect():
    print(f'User {current_user.username if current_user.is_authenticated else "Anonymous"} connected')
    if current_user.is_authenticated:
        # Join user's personal notification room for cross-page message delivery
        user_room = f'user_{current_user.id}'
        join_room(user_room)
        
        connected_users[request.sid] = {
            'user_id': current_user.id,
            'username': current_user.username,
            'user_room': user_room,
            'chat_room': None
        }
        emit('status', {'msg': f'{current_user.username} متصل'})

@socketio.on('disconnect')
def handle_disconnect():
    if request.sid in connected_users:
        user_data = connected_users[request.sid]
        # Leave both user room and chat room if any
        if user_data['user_room']:
            leave_room(user_data['user_room'])
        if user_data['chat_room']:
            leave_room(user_data['chat_room'])
            # Notify others in the chat room that user is offline
            emit('user_offline', {
                'user_id': user_data['user_id'],
                'username': user_data['username']
            }, room=user_data['chat_room'])
        del connected_users[request.sid]
        print(f'User {user_data["username"]} disconnected')

@socketio.on('join')
def handle_join(data):
    if not current_user.is_authenticated:
        return
    
    recipient_id = data.get('recipient_id')
    if not recipient_id:
        return
    
    # Verify recipient exists
    recipient = User.query.get(recipient_id)
    if not recipient:
        emit('error', {'message': 'المستخدم غير موجود'})
        return
    
    # Calculate chat room server-side (security: never trust client room names)
    chat_room = f"chat_{min(current_user.id, recipient_id)}_{max(current_user.id, recipient_id)}"
    
    # Leave previous chat room if any
    if request.sid in connected_users and connected_users[request.sid]['chat_room']:
        leave_room(connected_users[request.sid]['chat_room'])
    
    # Join new chat room
    join_room(chat_room)
    connected_users[request.sid]['chat_room'] = chat_room
    
    # Notify others in the room that user is online
    emit('user_online', {
        'user_id': current_user.id,
        'username': current_user.username
    }, room=chat_room, include_self=False)
    
    emit('status', {'msg': f'{current_user.username} انضم إلى المحادثة'}, room=chat_room)

@socketio.on('leave')
def handle_leave(data):
    if current_user.is_authenticated and request.sid in connected_users:
        user_data = connected_users[request.sid]
        if user_data['chat_room']:
            leave_room(user_data['chat_room'])
            
            emit('user_offline', {
                'user_id': current_user.id,
                'username': current_user.username
            }, room=user_data['chat_room'])
            
            emit('status', {'msg': f'{current_user.username} غادر المحادثة'}, room=user_data['chat_room'])
            
            user_data['chat_room'] = None

@socketio.on('send_message')
def handle_send_message(data):
    if not current_user.is_authenticated:
        return
    
    try:
        message_content = data.get('message', '').strip()
        recipient_id = data.get('recipient_id')
        message_type = data.get('type', 'text')
        
        if not message_content or not recipient_id:
            emit('error', {'message': 'معلومات الرسالة غير مكتملة'})
            return
        
        # Verify recipient exists
        recipient = User.query.get(recipient_id)
        if not recipient:
            emit('error', {'message': 'المستخدم المستهدف غير موجود'})
            return
        
        # Calculate chat room server-side (security: never trust client room names)
        chat_room = f"chat_{min(current_user.id, recipient_id)}_{max(current_user.id, recipient_id)}"
        recipient_user_room = f'user_{recipient_id}'
        
        # Create message in database
        message = Message(
            sender_id=current_user.id,
            recipient_id=recipient_id,
            content=message_content,
            message_type=message_type
        )
        
        db.session.add(message)
        db.session.commit()
        
        message_data = {
            'message': message_content,
            'sender_id': current_user.id,
            'sender_name': current_user.full_name,
            'sender_avatar': current_user.avatar,
            'timestamp': message.created_at.strftime('%H:%M'),
            'message_id': message.id,
            'type': message_type
        }
        
        # Send message to chat room (for users currently in the chat)
        emit('receive_message', message_data, room=chat_room)
        
        # Send message to recipient's personal room (for cross-page delivery)
        emit('receive_message', message_data, room=recipient_user_room)
        
        # Send delivery confirmation to sender
        emit('message_delivered', {
            'messageId': message.id,
            'status': 'delivered'
        })
        
        # Check if recipient is in the chat room
        recipient_in_chat = False
        for sid, user_data in connected_users.items():
            if user_data['user_id'] == recipient_id and user_data['chat_room'] == chat_room:
                recipient_in_chat = True
                break
        
        # Create notification if recipient is not actively in this chat
        if not recipient_in_chat:
            notification = Notification(
                user_id=recipient_id,
                from_user_id=current_user.id,
                title='رسالة جديدة',
                message=f'{current_user.full_name} أرسل رسالة: {message_content[:50]}...',
                notification_type='message'
            )
            db.session.add(notification)
            db.session.commit()
            
            # Send notification to recipient's personal room
            emit('new_notification', {
                'user_id': recipient_id,
                'message': f'رسالة جديدة من {current_user.full_name}',
                'timestamp': datetime.utcnow().isoformat(),
                'notification_id': notification.id
            }, room=recipient_user_room)
    
    except Exception as e:
        db.session.rollback()
        current_app.logger.error(f'Error sending message: {e}')
        emit('error', {'message': 'فشل في إرسال الرسالة'})

@socketio.on('user_typing')
def handle_user_typing(data):
    if not current_user.is_authenticated:
        return
    
    recipient_id = data.get('recipient_id')
    if not recipient_id:
        return
    
    # Calculate chat room server-side for security
    chat_room = f"chat_{min(current_user.id, recipient_id)}_{max(current_user.id, recipient_id)}"
    
    emit('user_typing', {
        'username': current_user.username,
        'user_id': current_user.id
    }, room=chat_room, include_self=False)

@socketio.on('user_stop_typing')
def handle_user_stop_typing(data):
    if not current_user.is_authenticated:
        return
    
    recipient_id = data.get('recipient_id')
    if not recipient_id:
        return
    
    # Calculate chat room server-side for security
    chat_room = f"chat_{min(current_user.id, recipient_id)}_{max(current_user.id, recipient_id)}"
    
    emit('user_stop_typing', {
        'username': current_user.username,
        'user_id': current_user.id
    }, room=chat_room, include_self=False)

@socketio.on('mark_messages_read')
def handle_mark_messages_read(data):
    if not current_user.is_authenticated:
        return
    
    sender_id = data.get('sender_id')
    if not sender_id:
        return
    
    try:
        # Mark all unread messages from this sender as read
        messages = Message.query.filter(
            Message.sender_id == sender_id,
            Message.recipient_id == current_user.id,
            Message.is_read == False
        ).all()
        
        for message in messages:
            message.is_read = True
        
        db.session.commit()
        
        # Send read receipts to sender
        sender_room = f'user_{sender_id}'
        for message in messages:
            emit('message_read', {
                'messageId': message.id,
                'reader_id': current_user.id,
                'reader_name': current_user.full_name
            }, room=sender_room)
        
    except Exception as e:
        db.session.rollback()
        current_app.logger.error(f'Error marking messages as read: {e}')

# API routes for additional chat functionality
@main.route('/api/chat/<int:user_id>/mark_read', methods=['POST'])
@login_required
def mark_chat_read(user_id):
    try:
        messages = Message.query.filter(
            Message.sender_id == user_id,
            Message.recipient_id == current_user.id,
            Message.is_read == False
        ).all()
        
        for message in messages:
            message.is_read = True
        
        db.session.commit()
        
        # Send read receipts to sender
        for message in messages:
            emit('message_read', {
                'messageId': message.id,
                'reader_id': current_user.id
            }, room=f'user_{user_id}')
        
        return jsonify({'status': 'success'})
    except Exception as e:
        db.session.rollback()
        current_app.logger.error(f'Error marking messages as read: {e}')
        return jsonify({'error': 'حدث خطأ'}), 500

@main.route('/api/chat/send_image', methods=['POST'])
@login_required
def send_image_message():
    try:
        if 'image' not in request.files:
            return jsonify({'error': 'لم يتم اختيار صورة'}), 400
        
        file = request.files['image']
        recipient_id = request.form.get('recipient_id')
        
        if not file or file.filename == '':
            return jsonify({'error': 'لم يتم اختيار ملف صحيح'}), 400
        
        if not allowed_file(file.filename, ['png','jpg','jpeg','gif','webp']):
            return jsonify({'error': 'نوع الملف غير مدعوم'}), 400
        
        # Save image
        filename = secure_filename(f"{uuid.uuid4().hex}_{file.filename}")
        os.makedirs(os.path.join(current_app.config['UPLOAD_FOLDER'], 'messages'), exist_ok=True)
        filepath = os.path.join(current_app.config['UPLOAD_FOLDER'], 'messages', filename)
        file.save(filepath)
        
        # Create message
        message = Message(
            sender_id=current_user.id,
            recipient_id=recipient_id,
            content='',
            image_url=filename,
            message_type='image'
        )
        
        db.session.add(message)
        db.session.commit()
        
        # Send via Socket.IO
        room = f"chat_{min(current_user.id, int(recipient_id))}_{max(current_user.id, int(recipient_id))}"
        socketio.emit('receive_message', {
            'message': '',
            'sender_id': current_user.id,
            'sender_name': current_user.full_name,
            'sender_avatar': current_user.avatar,
            'image_url': filename,
            'timestamp': message.created_at.strftime('%H:%M'),
            'message_id': message.id,
            'type': 'image'
        }, room=room)
        
        return jsonify({'status': 'success', 'message_id': message.id})
    
    except Exception as e:
        db.session.rollback()
        current_app.logger.error(f'Error sending image: {e}')
        return jsonify({'error': 'حدث خطأ أثناء إرسال الصورة'}), 500

@main.route('/api/chat/send_voice', methods=['POST'])
@login_required
def send_voice_message():
    try:
        if 'voice' not in request.files:
            return jsonify({'error': 'لم يتم اختيار ملف صوتي'}), 400
        
        file = request.files['voice']
        recipient_id = request.form.get('recipient_id')
        
        if not file:
            return jsonify({'error': 'لم يتم اختيار ملف صحيح'}), 400
        
        # Save voice message
        filename = secure_filename(f"{uuid.uuid4().hex}.wav")
        os.makedirs(os.path.join(current_app.config['UPLOAD_FOLDER'], 'voice'), exist_ok=True)
        filepath = os.path.join(current_app.config['UPLOAD_FOLDER'], 'voice', filename)
        file.save(filepath)
        
        # Create message
        message = Message(
            sender_id=current_user.id,
            recipient_id=recipient_id,
            content='🎵 رسالة صوتية',
            audio_url=filename,
            message_type='audio'
        )
        
        db.session.add(message)
        db.session.commit()
        
        # Send via Socket.IO
        room = f"chat_{min(current_user.id, int(recipient_id))}_{max(current_user.id, int(recipient_id))}"
        socketio.emit('receive_message', {
            'message': '🎵 رسالة صوتية',
            'sender_id': current_user.id,
            'sender_name': current_user.full_name,
            'sender_avatar': current_user.avatar,
            'audio_url': filename,
            'timestamp': message.created_at.strftime('%H:%M'),
            'message_id': message.id,
            'type': 'audio'
        }, room=room)
        
        return jsonify({'status': 'success', 'message_id': message.id})
    
    except Exception as e:
        db.session.rollback()
        current_app.logger.error(f'Error sending voice message: {e}')
        return jsonify({'error': 'حدث خطأ أثناء إرسال الرسالة الصوتية'}), 500



# --- Added compatibility routes to avoid BuildError from templates ---
@main.route('/about')
def about():
    try:
        return render_template('about.html')
    except:
        return render_template('base.html')

@main.route('/help')
def help_page():
    try:
        return render_template('help.html')
    except:
        return render_template('base.html')

@main.route('/privacy_settings')
@login_required
def privacy_settings():
    try:
        return render_template('privacy_settings.html')
    except:
        return render_template('base.html')

@main.route('/notification_settings')
@login_required
def notification_settings():
    try:
        return render_template('notification_settings.html')
    except:
        return render_template('base.html')

@main.route('/change_password', methods=['GET', 'POST'])
@login_required
def change_password():
    if request.method == 'POST':
        current_pw = request.form.get('current_password')
        new_pw = request.form.get('new_password')
        # if User model has check_password and set_password methods, try to use them
        try:
            if hasattr(current_user, 'check_password'):
                if not current_user.check_password(current_pw):
                    flash('كلمة المرور الحالية خاطئة', 'error')
                    return redirect(url_for('main.change_password'))
            if hasattr(current_user, 'set_password'):
                current_user.set_password(new_pw)
                db.session.commit()
                flash('تم تغيير كلمة المرور', 'success')
                return redirect(url_for('main.user_profile', username=current_user.username))
            else:
                flash('لا يمكن تغيير كلمة المرور: الدالة غير متوفرة', 'error')
        except Exception:
            db.session.rollback()
            flash('حدث خطأ أثناء تغيير كلمة المرور', 'error')
    try:
        return render_template('change_password.html')
    except:
        return render_template('base.html')

@main.route('/user/<username>/followers')
def user_followers(username):
    user = User.query.filter_by(username=username).first_or_404()
    followers = user.followers.all() if hasattr(user, 'followers') else []
    try:
        return render_template('profile_followers.html', user=user, followers=followers)
    except:
        return render_template('profile.html', user=user)

@main.route('/user/<username>/following')
def user_following(username):
    user = User.query.filter_by(username=username).first_or_404()
    following = user.following.all() if hasattr(user, 'following') else []
    try:
        return render_template('profile_following.html', user=user, following=following)
    except:
        return render_template('profile.html', user=user)
# --- end added ---

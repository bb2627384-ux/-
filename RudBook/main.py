from app import create_app, socketio
import os
import sys

# Ensure production security - fail fast if no secure session secret
if not os.environ.get('SESSION_SECRET'):
    if os.environ.get('ENVIRONMENT') == 'production':
        print("ERROR: SESSION_SECRET environment variable must be set in production!", file=sys.stderr)
        sys.exit(1)
    else:
        # Only for development - generate a random session secret
        import secrets
        os.environ['SESSION_SECRET'] = secrets.token_urlsafe(32)
        print("WARNING: Using auto-generated SESSION_SECRET for development only!", file=sys.stderr)

os.environ.setdefault('DATABASE_URL', 'sqlite:///instance/redbook.db')

app = create_app()

if __name__ == '__main__':
    socketio.run(app, debug=True, host='0.0.0.0', port=5000, use_reloader=False, log_output=True)

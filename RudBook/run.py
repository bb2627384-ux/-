#!/usr/bin/env python3
"""
Flask application entry point
"""

import os
from app import create_app, socketio

# Create app instance
app = create_app()

if __name__ == '__main__':
    # Get port from environment or default to 3000
    port = int(os.environ.get('PORT', 3000))
    host = os.environ.get('HOST', '0.0.0.0')
    debug = os.environ.get('FLASK_DEBUG', 'True').lower() in ['true', '1', 'yes']
    
    print(f"Starting Flask application on {host}:{port}")
    socketio.run(app, debug=debug, host=host, port=port, allow_unsafe_werkzeug=True)
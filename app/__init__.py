from flask import Flask

from config import Config
from app.extensions import db, login_manager
from app.services.security import (csrf_token, FormularioCSRFInvalido,
                                   manejar_csrf_invalido, no_cache_privado)
from app.services.fecha_service import fecha_chile
from app.services.paginas_error import registrar_paginas_error


def create_app(config_class=Config):
    """Crear y configurar una instancia de EcoValdivia."""
    app = Flask(__name__)
    app.config.from_object(config_class)
    db.init_app(app)
    login_manager.init_app(app)
    app.jinja_env.globals["csrf_token"] = csrf_token
    app.jinja_env.filters["fecha_chile"] = fecha_chile

    from app import models

    from app.routes.public import public_bp
    from app.routes.auth import auth_bp
    from app.routes.admin import admin_bp
    from app.routes.operacion import operacion_bp
    from app.routes.iot_api import iot_api_bp

    app.register_error_handler(FormularioCSRFInvalido, manejar_csrf_invalido)
    registrar_paginas_error(app)
    app.after_request(no_cache_privado)
    app.register_blueprint(public_bp)
    app.register_blueprint(auth_bp)
    app.register_blueprint(admin_bp)
    app.register_blueprint(operacion_bp)
    app.register_blueprint(iot_api_bp)
    return app

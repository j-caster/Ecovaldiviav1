"""Autorización por rol y protección de formularios de sesión."""

from functools import wraps
import secrets

from flask import abort, request, session, jsonify, make_response, render_template
from werkzeug.exceptions import BadRequest
from flask_login import current_user, login_required


def roles_required(*roles):
    def decorator(view):
        @wraps(view)
        @login_required
        def wrapped(*args, **kwargs):
            if not current_user.is_active or current_user.rol not in roles:
                abort(403)
            return view(*args, **kwargs)
        return wrapped
    return decorator


def csrf_token():
    if "csrf_token" not in session:
        session["csrf_token"] = secrets.token_urlsafe(32)
    return session["csrf_token"]


class FormularioCSRFInvalido(BadRequest):
    description = "Formulario vencido o inválido. Recarga la página."


def validar_csrf():
    esperado = session.get("csrf_token")
    recibido = request.form.get("csrf_token", "")
    if (not isinstance(esperado, str) or not esperado
            or len(request.form.getlist("csrf_token")) != 1
            or not secrets.compare_digest(esperado.encode("utf-8"), recibido.encode("utf-8"))):
        raise FormularioCSRFInvalido()


def manejar_csrf_invalido(error):
    """No repetir ni ejecutar la acción rechazada; mantener HTTP 400."""
    if request.accept_mimetypes.best == "application/json":
        respuesta = jsonify(ok=False, code="csrf_invalid",
                            error="Formulario vencido o inválido. Vuelve a cargar el formulario.")
        respuesta.status_code = 400
    else:
        respuesta = make_response(render_template("errores/csrf.html"), 400)
    respuesta.headers["Cache-Control"] = "private, no-store"
    return respuesta


def no_cache_privado(respuesta):
    if request.blueprint in ("auth", "operacion", "admin"):
        respuesta.headers["Cache-Control"] = "private, no-store"
    return respuesta

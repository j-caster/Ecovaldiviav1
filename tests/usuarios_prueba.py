"""Usuarios exclusivos de las bases aisladas de las pruebas."""

from secrets import token_urlsafe

from app.extensions import db
from app.models import Usuario


CLAVE_ADMIN_PRUEBA = token_urlsafe(18)
CLAVE_OPERADOR_PRUEBA = token_urlsafe(18)


def cargar_usuarios_prueba():
    for username, rol, password in (
        ("admin", "administrador", CLAVE_ADMIN_PRUEBA),
        ("operador", "operador", CLAVE_OPERADOR_PRUEBA),
    ):
        usuario = Usuario(nombre=f"Usuario de pruebas {username}", username=username, rol=rol, activo=True)
        usuario.establecer_password(password)
        db.session.add(usuario)
    db.session.commit()

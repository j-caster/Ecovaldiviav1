"""Páginas públicas de error sin consultar datos operacionales."""
from flask import render_template, request


MENSAJES = {
    403: ("Este sendero tiene acceso restringido.",
          "No tienes permiso para acceder a esta página."),
    404: ("¡Nos perdimos en el bosque!",
          "La página que buscas no está disponible."),
    500: ("Nuestro ecosistema necesita un momento.",
          "Ocurrió un problema inesperado. Intenta nuevamente más tarde."),
}


def pagina_error(error):
    respuesta = error.get_response()
    acepta_html = any(mime == "text/html" and calidad > 0
                      for mime, calidad in request.accept_mimetypes)
    if (request.method not in {"GET", "HEAD"} or not acepta_html
            or request.accept_mimetypes["application/json"] > request.accept_mimetypes["text/html"]
            or request.blueprint == "iot_api"
            or request.path.startswith(("/api/", "/public/datos", "/panel/datos"))):
        return respuesta
    titulo, mensaje = MENSAJES[error.code]
    respuesta.set_data(render_template("errores/pagina.html", codigo=error.code,
                                      titulo=titulo, mensaje=mensaje))
    respuesta.content_type = "text/html; charset=utf-8"
    respuesta.headers["Cache-Control"] = "no-store"
    return respuesta


def registrar_paginas_error(app):
    for codigo in MENSAJES:
        app.register_error_handler(codigo, pagina_error)

import unittest
from pathlib import Path
from flask import Flask, abort
from app.services.paginas_error import registrar_paginas_error


class PaginasErrorEcoTests(unittest.TestCase):
    def setUp(self):
        plantillas = Path(__file__).resolve().parents[1] / "app" / "templates"
        app = Flask(__name__, template_folder=str(plantillas))
        app.add_url_rule("/", "public.index", lambda: "Inicio")
        app.add_url_rule("/login", "auth.login", lambda: "Login")
        app.add_url_rule("/restringido", "restringido", lambda: abort(403))
        app.add_url_rule("/fallo", "fallo", lambda: abort(500))
        app.add_url_rule("/api/prueba", "api_prueba", lambda: abort(403))
        registrar_paginas_error(app)
        self.cliente = app.test_client()

    def test_html_conserva_codigo_y_no_cache(self):
        for ruta, codigo in [("/restringido", 403), ("/ausente", 404), ("/fallo", 500)]:
            with self.subTest(ruta=ruta):
                respuesta = self.cliente.get(ruta, headers={"Accept": "text/html"})
                self.assertEqual(respuesta.status_code, codigo)
                self.assertIn(b"EcoValdivia", respuesta.data)
                self.assertIn("no-store", respuesta.headers["Cache-Control"])

    def test_api_no_usa_pagina_visual(self):
        respuesta = self.cliente.get("/api/prueba", headers={"Accept": "text/html"})
        self.assertEqual(respuesta.status_code, 403)
        self.assertNotIn(b"EcoValdivia", respuesta.data)

    def test_json_no_usa_pagina_visual(self):
        respuesta = self.cliente.get("/ausente", headers={"Accept": "application/json"})
        self.assertEqual(respuesta.status_code, 404)
        self.assertNotIn(b"EcoValdivia", respuesta.data)

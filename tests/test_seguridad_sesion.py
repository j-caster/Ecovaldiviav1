"""Seguridad V4.2.2: los tokens inválidos nunca autorizan una acción."""
import tempfile
import unittest
from pathlib import Path
from app import create_app
from app.extensions import db
from app.models import Usuario
from config import Config
from tests.usuarios_prueba import cargar_usuarios_prueba, CLAVE_OPERADOR_PRUEBA
from iniciar_v4_local import obtener_clave


class ConfigPrueba(Config):
    TESTING = True
    SECRET_KEY = "solo-pruebas-sesion-no-produccion"
    SQLALCHEMY_DATABASE_URI = "sqlite:///:memory:"
    SESSION_COOKIE_SECURE = False


class SeguridadSesionTests(unittest.TestCase):
    def setUp(self):
        self.app = create_app(ConfigPrueba)
        self.ctx = self.app.app_context(); self.ctx.push()
        db.create_all(); cargar_usuarios_prueba()
        self.client = self.app.test_client()

    def tearDown(self):
        db.session.remove(); db.drop_all(); db.engine.dispose(); self.ctx.pop()

    def token(self):
        with self.client.session_transaction() as s:
            return s["csrf_token"]

    def login(self):
        self.client.get("/login")
        r = self.client.post("/login", data={"username":"operador", "password":CLAVE_OPERADOR_PRUEBA,
                                             "csrf_token":self.token()})
        self.assertEqual(r.status_code, 302)
        # El login rota la sesión; generar token nuevo para los formularios privados.
        self.client.get("/operacion/avisos")

    def test_csrf_logout_invalido_no_cierra_sesion(self):
        self.login()
        for token in ("", "incorrecto", "áé"):
            r = self.client.post("/logout", data={"csrf_token":token})
            self.assertEqual(r.status_code, 400)
            self.assertIn("Tu formulario ha vencido", r.get_data(as_text=True))
            self.assertIn("no-store", r.headers["Cache-Control"])
            with self.client.session_transaction() as s:
                self.assertIn("_user_id", s)
        self.assertEqual(self.client.post("/logout", data={"csrf_token":self.token()}).status_code, 302)
        with self.client.session_transaction() as s:
            self.assertNotIn("_user_id", s)

    def test_csrf_ajax_rechazado(self):
        self.login()
        r = self.client.post("/operacion/avisos/1/atendido", data={"csrf_token":"incorrecto"},
                             headers={"Accept":"application/json"})
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.json["code"], "csrf_invalid")
        self.assertFalse(r.json["ok"])

    def test_permisos_y_cache(self):
        self.assertEqual(self.client.get("/operacion/avisos/actualizacion").status_code, 302)
        r = self.client.post("/logout")
        self.assertEqual(r.status_code, 400)
        self.assertIn("Iniciar sesión", r.get_data(as_text=True))
        self.login()
        r = self.client.get("/operacion/avisos/actualizacion")
        self.assertEqual(r.status_code, 200)
        self.assertIn("no-store", r.headers["Cache-Control"])
        self.assertEqual(self.client.get("/admin/usuarios").status_code, 403)

    def test_clave_local_persistente(self):
        with tempfile.TemporaryDirectory() as tmp:
            carpeta = Path(tmp) / "local"
            clave = obtener_clave(carpeta)
            self.assertEqual(len(clave), 64)
            self.assertEqual(obtener_clave(carpeta), clave)
            class ConfigLocal(ConfigPrueba):
                SECRET_KEY = clave
            primera = create_app(ConfigLocal)
            cookie = primera.session_interface.get_signing_serializer(primera).dumps({"prueba": True})
            otra = create_app(ConfigLocal)
            self.assertEqual(otra.session_interface.get_signing_serializer(otra).loads(cookie), {"prueba":True})
            archivo = carpeta / "frontend_v4.secret"
            archivo.write_text("invalida", encoding="ascii")
            with self.assertRaises(ValueError):
                obtener_clave(carpeta)
            self.assertEqual(archivo.read_text(encoding="ascii"), "invalida")

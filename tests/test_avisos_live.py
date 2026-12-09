"""Actualización privada de avisos, sin alterar el flujo anterior."""
import unittest
from app import create_app
from app.extensions import db
from app.models import AvisoCiudadano, AvisoConvencional, PuntoReciclaje
from app.services.aviso_service import restablecer_limite
from config import Config
from seed import cargar_datos
from tests.usuarios_prueba import cargar_usuarios_prueba, CLAVE_OPERADOR_PRUEBA
import json
from pathlib import Path

class ConfigPrueba(Config):
    TESTING = True
    SQLALCHEMY_DATABASE_URI = "sqlite:///:memory:"

class AvisosLiveTests(unittest.TestCase):
    def setUp(self):
        self.app = create_app(ConfigPrueba)
        self.ctx = self.app.app_context(); self.ctx.push()
        db.create_all(); cargar_datos(); cargar_usuarios_prueba(); restablecer_limite()
        self.client = self.app.test_client()

    def tearDown(self):
        db.session.remove(); db.drop_all(); db.engine.dispose(); self.ctx.pop()

    def login(self):
        self.client.get("/login")
        with self.client.session_transaction() as s: token = s["csrf_token"]
        self.assertEqual(self.client.post("/login", data={"username":"operador", "password":CLAVE_OPERADOR_PRUEBA, "csrf_token":token}).status_code, 302)

    def test_actualizacion_privada(self):
        self.assertEqual(self.client.get("/operacion/avisos/actualizacion").status_code, 302)

    def test_dos_origenes_y_atencion_ajax(self):
        punto = db.session.scalar(db.select(PuntoReciclaje).where(PuntoReciclaje.activo.is_(True)))
        catalogo = json.loads((Path(self.app.static_folder)/"puntos_reciclaje.json").read_text(encoding="utf-8"))
        for identificador in (str(punto.id), "conv:"+catalogo[0]["id_convencional"]):
            r = self.client.post("/public/avisos", data={"punto_id":identificador,"tipo":"BASURA_FUERA","comentario":"Prueba live"})
            self.assertEqual(r.status_code, 201)
        self.login()
        for vista in ("panel", "bandeja"):
            r = self.client.get("/operacion/avisos/actualizacion?vista="+vista)
            self.assertEqual(r.status_code, 200)
            self.assertIn("no-store", r.headers["Cache-Control"])
            self.assertEqual(r.json["total"], 2)
            self.assertIn("Prueba live", r.json["html"])
            self.assertIn("Convencional", r.json["html"])
        a = db.session.scalar(db.select(AvisoConvencional))
        url = f"/operacion/avisos/{a.id}/atendido?origen=convencional"
        headers = {"Accept":"application/json"}
        self.assertEqual(self.client.post(url, headers=headers).status_code, 400)
        with self.client.session_transaction() as s: token = s["csrf_token"]
        self.assertTrue(self.client.post(url, data={"csrf_token":token}, headers=headers).json["ok"])
        r = self.client.get("/operacion/avisos/actualizacion?vista=bandeja")
        self.assertEqual(r.json["total"], 1)
        self.assertIn("Atendido", r.json["html"])
        self.assertEqual(r.json["ultimos"]["convencional"], a.id)
        self.assertEqual(self.client.get("/operacion/avisos/actualizacion?vista=otro").status_code, 400)

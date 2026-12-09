"""Pruebas de integración de avisos convencionales y bandeja compartida."""
import io
import unittest
from app.extensions import db
from app.models import AvisoCiudadano, AvisoConvencional
from app.services.aviso_convencional_service import listar_compartidos
from app.services.aviso_service import restablecer_limite
from tests import test_avisos as base
import json
from pathlib import Path


class AvisosConvencionalesTests(unittest.TestCase):
    setUp = base.AvisosCiudadanosTests.setUp
    tearDown = base.AvisosCiudadanosTests.tearDown
    token = base.AvisosCiudadanosTests.token
    login = base.AvisosCiudadanosTests.login
    punto = base.AvisosCiudadanosTests.punto
    enviar = base.AvisosCiudadanosTests.enviar

    def catalogo(self):
        return json.loads((Path(self.app.static_folder)/"puntos_reciclaje.json").read_text(encoding="utf-8"))

    def reportar(self, identificador=None, tipo="UBICACION_INCORRECTA", comentario="Revisar dirección"):
        identificador = identificador or self.catalogo()[0]["id_convencional"]
        return self.client.post("/public/avisos", json={"punto_id": "conv:"+identificador,
                                 "tipo": tipo, "comentario": comentario})

    def test_catalogo_ids_unicos(self):
        datos = self.catalogo()
        self.assertGreaterEqual(len(datos), 181)
        self.assertEqual(len({p["id_convencional"] for p in datos}), len(datos))
        # Cada registro debe ser resoluble sin depender de su posición.
        from app.services.aviso_convencional_service import buscar_punto
        for p in datos:
            self.assertEqual(buscar_punto(p["id_convencional"]), p)

    def test_reporte_y_operador(self):
        self.assertEqual(self.enviar().status_code, 201)
        r = self.reportar()
        self.assertEqual(r.status_code, 201)
        aviso = db.session.get(AvisoConvencional, r.json["aviso_id"])
        self.assertEqual(aviso.punto_nombre, self.catalogo()[0]["nombre"])
        self.assertEqual(aviso.estado, "NUEVO")
        self.assertEqual(listar_compartidos(per_page=1).total, 2)
        self.assertTrue(listar_compartidos(per_page=1).has_next)
        self.assertEqual(len(listar_compartidos(page=2, per_page=1).items), 1)
        self.assertEqual(self.client.get("/operacion/avisos").status_code, 302)
        self.login("operador", base.CLAVE_OPERADOR_PRUEBA)
        pagina = self.client.get("/operacion/avisos").get_data(as_text=True)
        self.assertIn("Ubicación incorrecta", pagina)
        self.assertIn("Convencional", pagina)
        self.assertIn("Basura afuera", pagina)
        url = f"/operacion/avisos/{aviso.id}/atendido?origen=convencional"
        self.assertEqual(self.client.post(url).status_code, 400)
        self.assertEqual(self.client.post(url, data={"csrf_token": self.token()}).status_code, 302)
        self.assertEqual(db.session.get(AvisoConvencional, aviso.id).estado, "ATENDIDO")
        self.assertEqual(db.session.scalar(db.select(AvisoCiudadano)).estado, "NUEVO")

    def test_rechazos(self):
        self.assertEqual(self.reportar("00000000-0000-0000-0000-000000000000").status_code, 404)
        self.assertEqual(self.reportar(tipo="INVALIDO").status_code, 400)
        self.assertEqual(self.reportar(comentario="x"*141).status_code, 400)
        self.assertEqual(db.session.scalar(db.select(db.func.count()).select_from(AvisoConvencional)), 0)

    def test_foto_falsa_rechazada(self):
        p = self.catalogo()[0]["id_convencional"]
        r = self.client.post("/public/avisos", data={"punto_id":"conv:"+p, "tipo":"OTRO",
                             "foto":(io.BytesIO(b"no-es-una-imagen"), "foto.png")})
        self.assertEqual(r.status_code, 400)
        self.assertEqual(db.session.scalar(db.select(db.func.count()).select_from(AvisoConvencional)), 0)

    def test_foto_y_limite_compartido(self):
        p = self.catalogo()[0]["id_convencional"]
        # PNG de 1 píxel.
        import base64
        foto = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII=")
        r = self.client.post("/public/avisos", data={"punto_id":"conv:"+p, "tipo":"OTRO",
                             "foto":(io.BytesIO(foto), "foto.png")})
        self.assertEqual(r.status_code, 201)
        url = f"/operacion/avisos/{r.json['aviso_id']}/foto?origen=convencional"
        self.assertEqual(self.client.get(url).status_code, 302)
        self.login("operador", base.CLAVE_OPERADOR_PRUEBA)
        self.assertEqual(self.client.get(url).data, foto)
        restablecer_limite()
        for i in range(base.MAX_AVISOS_POR_VENTANA):
            self.assertEqual((self.enviar() if i%2 else self.reportar()).status_code, 201)
        self.assertEqual(self.reportar().status_code, 429)

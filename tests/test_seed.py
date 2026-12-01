"""Arranque y comandos del seed en procesos con una base SQLite temporal."""

import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from textwrap import dedent
import unittest


ROOT = Path(__file__).resolve().parents[1]


def comprobar_arranque():
    from app.extensions import db
    from app.models import Contenedor, DispositivoIoT, Horario, Material, PuntoMaterial, PuntoReciclaje, Usuario
    from run import app
    from seed import DISPOSITIVOS, MATERIALES, PUNTOS

    assert app.config["ECOV_ENTORNO"] == "produccion"
    assert app.config["EN_RENDER"]
    horarios = sum(len(punto.get("horarios", [])) for punto in PUNTOS)
    contenedores = sum(len(punto.get("contenedores", [])) for punto in PUNTOS)
    asociaciones = sum(len(punto["materiales"]) for punto in PUNTOS)
    esperados = (
        (PuntoReciclaje, len(PUNTOS)), (Material, len(MATERIALES)), (Horario, horarios),
        (Contenedor, contenedores), (PuntoMaterial, asociaciones),
        (DispositivoIoT, 1 + len(DISPOSITIVOS)), (Usuario, 0),
    )
    with app.app_context():
        for modelo, esperado in esperados:
            cantidad = db.session.scalar(db.select(db.func.count()).select_from(modelo))
            assert cantidad == esperado, (modelo.__name__, cantidad, esperado)
        asignaciones = {dispositivo.contenedor.codigo: dispositivo.identificador
                        for dispositivo in db.session.scalars(db.select(DispositivoIoT))}
        assert asignaciones == {"DEMO-CENTRO-01": "DEMO-IOT-01", **DISPOSITIVOS}

    cliente = app.test_client()
    assert cliente.get("/salud").json == {"estado": "ok"}
    assert b"mapa_publico_integrado.js" in cliente.get("/").data
    assert len(cliente.get("/public/datos").json["puntos"]) == len(PUNTOS)
    with cliente.get("/static/puntos_reciclaje.json") as respuesta:
        assert respuesta.status_code == 200
        assert len(respuesta.json) == 181
    assert cliente.get("/admin").status_code == 302


class SeedTests(unittest.TestCase):
    def setUp(self):
        temporal = TemporaryDirectory(prefix="ecovaldivia-pruebas-seed-")
        self.addCleanup(temporal.cleanup)
        self.archivo = Path(temporal.name) / "aislada.db"
        self.entorno = {
            **os.environ,
            "DATABASE_URL": f"sqlite:///{self.archivo.as_posix()}",
            "ECOV_ENTORNO": "produccion",
            "RENDER": "true",
            "SESSION_COOKIE_SECURE": "1",
            "PYTHONIOENCODING": "utf-8",
        }

    def ejecutar(self, *args, **variables):
        entorno = {**self.entorno, **variables}
        return subprocess.run(
            [sys.executable, "-B", *args], cwd=ROOT,
            env={clave: valor for clave, valor in entorno.items() if valor is not None},
            capture_output=True, text=True, encoding="utf-8", timeout=25,
        )

    def verificar(self, *args, **variables):
        resultado = self.ejecutar(*args, **variables)
        self.assertEqual(resultado.returncode, 0, resultado.stderr)
        return resultado.stdout

    def test_arranque_de_produccion_vacio_con_datos_y_mapa_idempotentes(self):
        codigo = "from tests.test_seed import comprobar_arranque; comprobar_arranque()"
        self.verificar("-c", codigo)
        self.verificar("-c", codigo)

    def test_arranque_conserva_cuentas_legitimas_y_autenticacion(self):
        self.verificar("-c", dedent("""
            from app import create_app
            from app.extensions import db
            from app.models import Usuario
            from tests.usuarios_prueba import CLAVE_ADMIN_PRUEBA, CLAVE_OPERADOR_PRUEBA

            def estado():
                return {u.id: (u.nombre, u.username, u.rol, u.activo, u.password_hash)
                        for u in db.session.scalars(db.select(Usuario))}

            with create_app().app_context():
                db.create_all()
                for id, username, rol, activo, password in (
                    (23, "admin", "administrador", True, CLAVE_ADMIN_PRUEBA),
                    (45, "operadora_campo", "operador", True, CLAVE_OPERADOR_PRUEBA),
                    (67, "operador", "operador", False, CLAVE_OPERADOR_PRUEBA),
                ):
                    usuario = Usuario(id=id, nombre=username, username=username, rol=rol, activo=activo)
                    usuario.establecer_password(password)
                    db.session.add(usuario)
                db.session.commit()
                anterior = estado()

            from run import _inicializar, app

            with app.app_context():
                assert estado() == anterior
            _inicializar()
            with app.app_context():
                assert estado() == anterior

            base = "https://localhost"
            for username, password, estado_admin in (
                ("admin", CLAVE_ADMIN_PRUEBA, 200),
                ("operadora_campo", CLAVE_OPERADOR_PRUEBA, 403),
            ):
                cliente = app.test_client()
                assert cliente.post("/login", base_url=base).status_code == 400
                cliente.get("/login", base_url=base)
                with cliente.session_transaction(base_url=base) as sesion:
                    token = sesion["csrf_token"]
                credenciales = {"username": username, "password": password, "csrf_token": token}
                assert cliente.post("/login", base_url=base, data=credenciales).location == "/panel"
                assert cliente.get("/panel", base_url=base).status_code == 200
                assert cliente.get("/admin", base_url=base).status_code == estado_admin

            cliente = app.test_client()
            cliente.get("/login", base_url=base)
            with cliente.session_transaction(base_url=base) as sesion:
                token = sesion["csrf_token"]
            credenciales = {"username": "operador", "password": CLAVE_OPERADOR_PRUEBA, "csrf_token": token}
            assert cliente.post("/login", base_url=base, data=credenciales).status_code == 200
            assert cliente.get("/panel", base_url=base).status_code == 302
        """))

    def test_seed_normal_de_desarrollo_y_arranque_local_no_crean_cuentas(self):
        opciones = {"ECOV_ENTORNO": "desarrollo", "RENDER": None}
        self.verificar("seed.py", **opciones)
        self.verificar("-c", dedent("""
            from app import create_app
            from app.extensions import db
            from app.models import Usuario

            def comprobar_vacio(app):
                with app.app_context():
                    assert db.session.scalar(db.select(Usuario.id)) is None

            comprobar_vacio(create_app())
            from run import app
            comprobar_vacio(app)
        """), **opciones)

    def test_rechaza_demo_en_produccion_y_en_render_antes_de_crear_la_base(self):
        casos = (
            {"ECOV_ENTORNO": None, "RENDER": None},
            {"ECOV_ENTORNO": "produccion", "RENDER": None},
            {"ECOV_ENTORNO": "desarrollo", "RENDER": "true"},
        )
        for opciones in casos:
            with self.subTest(opciones=opciones):
                resultado = self.ejecutar("seed.py", "--usuarios-demo", **opciones)
                self.assertEqual(resultado.returncode, 2, resultado.stderr)
                self.assertIn("solo se pueden crear en desarrollo local", resultado.stderr)
                self.assertFalse(self.archivo.exists())

    def test_rechaza_base_no_local_antes_de_inicializar_flask(self):
        for url in ("postgresql://127.0.0.1:1/solo_pruebas", "sqlite://///host.invalid/aislada.db",
                    "sqlite:///file:aislada.db?uri=true"):
            with self.subTest(url=url):
                self.verificar("-c", dedent("""
                    from unittest.mock import patch
                    from seed import main

                    with patch("seed.create_app") as crear:
                        try:
                            main(["--usuarios-demo"])
                        except SystemExit as error:
                            assert error.code == 2
                        else:
                            raise AssertionError("El comando debía rechazar la base.")
                        crear.assert_not_called()
                """), ECOV_ENTORNO="desarrollo", RENDER=None, DATABASE_URL=url)

    def test_alta_demo_explicita_genera_hashes_y_es_idempotente(self):
        self.verificar("-c", dedent("""
            import runpy
            import sys
            from unittest.mock import patch

            from app import create_app
            from app.extensions import db
            from app.models import PuntoReciclaje, Usuario
            from tests.usuarios_prueba import CLAVE_ADMIN_PRUEBA, CLAVE_OPERADOR_PRUEBA

            sys.argv = ["seed.py", "--usuarios-demo"]
            claves = {"admin": CLAVE_ADMIN_PRUEBA, "operador": CLAVE_OPERADOR_PRUEBA}
            with patch("getpass.getpass", side_effect=[
                CLAVE_ADMIN_PRUEBA, CLAVE_ADMIN_PRUEBA, CLAVE_OPERADOR_PRUEBA, CLAVE_OPERADOR_PRUEBA,
            ]) as leer:
                runpy.run_path("seed.py", run_name="__main__")
                assert leer.call_count == 4

            app = create_app()
            with app.app_context():
                assert db.session.scalar(db.select(PuntoReciclaje.id)) is None
                usuarios = db.session.scalars(db.select(Usuario)).all()
                assert {u.username: u.rol for u in usuarios} == {"admin": "administrador", "operador": "operador"}
                for usuario in usuarios:
                    assert usuario.activo and usuario.verificar_password(claves[usuario.username])
                    assert usuario.password_hash != claves[usuario.username]
                admin = next(u for u in usuarios if u.username == "admin")
                admin.activo = False
                admin.rol = "operador"
                db.session.commit()
                anterior = {u.id: (u.username, u.password_hash, u.rol, u.activo) for u in usuarios}

            with patch("getpass.getpass") as leer:
                runpy.run_path("seed.py", run_name="__main__")
                leer.assert_not_called()
            with app.app_context():
                actual = {u.id: (u.username, u.password_hash, u.rol, u.activo)
                          for u in db.session.scalars(db.select(Usuario))}
                assert actual == anterior
        """), ECOV_ENTORNO="desarrollo", RENDER=None)

    def test_error_al_confirmar_revierte_la_creacion_demo(self):
        self.verificar("-c", dedent("""
            from unittest.mock import patch

            from app import create_app
            from app.extensions import db
            from app.models import Usuario
            from seed import main
            from tests.usuarios_prueba import CLAVE_ADMIN_PRUEBA, CLAVE_OPERADOR_PRUEBA

            with patch("seed.getpass", side_effect=[
                CLAVE_ADMIN_PRUEBA, CLAVE_ADMIN_PRUEBA, CLAVE_OPERADOR_PRUEBA, CLAVE_ADMIN_PRUEBA,
            ]):
                try:
                    main(["--usuarios-demo"])
                except SystemExit as error:
                    assert error.code == 2
                else:
                    raise AssertionError("El comando debía rechazar la confirmación.")
            with create_app().app_context():
                assert db.session.scalar(db.select(Usuario.id)) is None
        """), ECOV_ENTORNO="desarrollo", RENDER=None)


if __name__ == "__main__":
    unittest.main()

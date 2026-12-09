"""Arranque exclusivo de la V4 local. No usar como configuración de producción."""
import argparse
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys


def obtener_clave(carpeta):
    carpeta = Path(carpeta)
    carpeta.mkdir(parents=True, exist_ok=True, mode=0o700)
    archivo = carpeta / "frontend_v4.secret"
    if archivo.is_symlink():
        raise ValueError("No se permite una clave enlazada simbólicamente.")
    try:
        fd = os.open(archivo, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        pass
    else:
        with os.fdopen(fd, "w", encoding="ascii") as salida:
            salida.write(secrets.token_hex(32) + "\n")
    if not archivo.is_file() or archivo.is_symlink():
        raise ValueError("Archivo de clave local inválido.")
    if os.name == "posix" and archivo.stat().st_mode & 0o077:
        raise ValueError("Permisos de clave demasiado amplios; deben ser 600.")
    clave = archivo.read_text(encoding="ascii").strip()
    if not re.fullmatch(r"[0-9a-f]{64}", clave):
        raise ValueError("Clave local inválida; no se reemplazará automáticamente.")
    return clave


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--lan", action="store_true", help="Permitir pruebas desde una red privada; sin debug.")
    args = parser.parse_args()
    raiz = Path(__file__).resolve().parent
    if not (raiz / "run.py").is_file():
        parser.error("Ejecuta este archivo desde EcoValdivia V4.")
    if os.name == "nt":
        local = os.environ.get("LOCALAPPDATA")
        if not local:
            parser.error("LOCALAPPDATA no está disponible.")
        carpeta = Path(local) / "EcoValdivia"
    else:
        carpeta = Path.home() / ".local" / "state" / "EcoValdivia"
    if carpeta.resolve().is_relative_to(raiz):
        parser.error("La clave debe quedar fuera del repositorio.")
    try:
        clave = obtener_clave(carpeta)
    except (OSError, ValueError) as error:
        parser.error(str(error))
    entorno = os.environ.copy()
    entorno.update(DATABASE_URL="sqlite:///frontend_v4.db", ECOV_ENTORNO="desarrollo",
                   SECRET_KEY=clave, FLASK_DEBUG="0", SESSION_COOKIE_SECURE="0", RENDER="0")
    host = "0.0.0.0" if args.lan else "127.0.0.1"
    print("EcoValdivia V4 local: base SQLite de siempre; clave persistente fuera del proyecto.", flush=True)
    if args.lan:
        print("Solo para red privada de confianza. HTTP no cifra credenciales; inicia sesión desde el notebook.", flush=True)
    try:
        return subprocess.call([sys.executable, "-m", "flask", "--app", "run:app", "run",
                                "--no-debugger", "--no-reload", "--host", host, "--port", "5002"],
                               cwd=raiz, env=entorno)
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    sys.exit(main())
